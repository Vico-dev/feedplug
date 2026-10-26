const { inspectImportedProduct, parseImportedPrice } = require('./product-validation');
const crypto = require('crypto');
const { analyzeProduct, enrichProduct } = require('../enrichment/auto-enrichment');
const { DEFAULT_FETCH_TIMEOUT_MS } = require('../lib/resilience');
const { safeFetch } = require('../lib/safe-url');
const { preloadExistingByOriginId } = require('../lib/ingest-batch');

// Plafonds de sécurité pour le pull de flux distant : borne la taille téléchargée
// et la sortie de décompression pour empêcher un OOM (bombe gzip : quelques Ko
// compressés → plusieurs Go décompressés).
const MAX_FEED_DOWNLOAD_BYTES = 150 * 1024 * 1024; // 150 Mo compressés/bruts
const MAX_FEED_DECOMPRESSED_BYTES = 300 * 1024 * 1024; // 300 Mo après gunzip

// Lit le corps d'une Response en abandonnant si la taille dépasse le plafond.
async function readBodyCapped(res, maxBytes) {
	const body = res.body;
	if (!body || typeof body.getReader !== 'function') {
		// Pas de stream disponible : repli sur arrayBuffer avec contrôle a posteriori.
		const buf = Buffer.from(await res.arrayBuffer());
		if (buf.length > maxBytes) throw new Error('Flux distant trop volumineux');
		return buf;
	}
	const reader = body.getReader();
	const chunks = [];
	let total = 0;
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.length;
		if (total > maxBytes) {
			try { await reader.cancel(); } catch (_) {}
			throw new Error('Flux distant trop volumineux');
		}
		chunks.push(Buffer.from(value));
	}
	return Buffer.concat(chunks);
}
const {
	buildNormalizedRow,
	getFirstNonEmptyValue,
	getRowValueCaseInsensitive,
	mapRowToItem,
} = require('./csv-mapping');

// Import par lots (flux >10k) : les écritures FeedItem/FeedItemRevision sont
// accumulées puis flushées en multi-row VALUES toutes les INGEST_WRITE_BATCH
// lignes. 500 lignes × 21 colonnes = 10 500 paramètres, loin de la limite
// protocole PostgreSQL (65 535). Réduit ~4 requêtes/produit à ~4 requêtes/lot.
const INGEST_WRITE_BATCH = Math.max(1, Number(process.env.INGEST_WRITE_BATCH || 500));

// Traitement par TRANCHES (fix segfault flux 70k+, incident 18/07/2026) : le CSV
// n'est plus parsé intégralement en mémoire (records[]) — il est streamé et les
// lignes sont traitées par paquets de INGEST_ROW_CHUNK. Les lignes existantes ne
// sont plus préchargées en un `SELECT *` du feed entier : lookup batché
// (originid = ANY) borné à la tranche. Le pic mémoire devient ~O(texte brut,
// plafonné 300 Mo) + O(tranche), au lieu de O(catalogue entier).
function readRowChunkSize() {
	return Math.max(1, Number(process.env.INGEST_ROW_CHUNK || 2000));
}

const UNSAFE_CUSTOM_FIELD_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

/**
 * Conserve les colonnes source non mappées dans customfields afin qu'elles
 * restent utilisables par le moteur de règles. Les champs sémantiques déjà
 * construits par le mapping gardent la priorité.
 */
function copySourceColumnsToCustomFields(customFields, rowNorm) {
	const target = customFields && typeof customFields === 'object' ? customFields : {};
	for (const [rawKey, value] of Object.entries(rowNorm || {})) {
		const key = String(rawKey || '').trim();
		if (!key || key.startsWith('_') || key.length > 160 || UNSAFE_CUSTOM_FIELD_KEYS.has(key)) continue;
		if (value === undefined || value === null || value === '') continue;
		if (!(key in target)) target[key] = value;
	}
	return target;
}

// Colonnes préchargées par tranche : celles dont le pipeline a réellement besoin
// (comparaison contenthash/customfields + snapshot de révision du chemin
// « customFields seuls »). Pas de SELECT * : descriptions comprises, la tranche
// reste bornée.
const EXISTING_PRELOAD_COLUMNS = 'id, originid, contenthash, customfields, title, ' +
	'descriptionhtml, descriptiontext, imageurl, brand, sku, price, currency, ' +
	'inventory, url, gtin, mpn, condition';

// Colonnes (et casts) du INSERT batché FeedItem — même liste que l'INSERT
// unitaire historique, l'ordre des paramètres par ligne doit la suivre.
const FEEDITEM_INSERT_COLUMNS = [
	['id', 'text'], ['feedid', 'text'], ['originid', 'text'], ['url', 'text'], ['title', 'text'],
	['descriptionhtml', 'text'], ['descriptiontext', 'text'], ['imageurl', 'text'], ['brand', 'text'],
	['sku', 'text'], ['gtin', 'text'], ['mpn', 'text'], ['condition', 'text'], ['price', 'numeric'],
	['currency', 'text'], ['inventory', 'int'], ['publishedat', 'timestamptz'], ['updatedat', 'timestamptz'],
	['contenthash', 'text'], ['createdat', 'timestamptz'], ['customfields', 'jsonb'],
];

// Colonnes (et casts) du UPDATE batché (flux : produit existant, hash changé).
// v.id en tête pour la jointure ; les autres suivent l'UPDATE unitaire historique.
const FEEDITEM_UPDATE_COLUMNS = [
	['id', 'text'], ['url', 'text'], ['title', 'text'], ['descriptionhtml', 'text'], ['descriptiontext', 'text'],
	['imageurl', 'text'], ['brand', 'text'], ['sku', 'text'], ['gtin', 'text'], ['mpn', 'text'],
	['condition', 'text'], ['price', 'numeric'], ['currency', 'text'], ['inventory', 'int'],
	['publishedat', 'timestamptz'], ['updatedat', 'timestamptz'], ['contenthash', 'text'], ['customfields', 'jsonb'],
];

/** Construit la liste `($1::text, $2::text, …), (…)` pour un batch de lignes. */
function buildValuesPlaceholders(columns, rowCount, startAt = 1) {
	const groups = [];
	let p = startAt;
	for (let r = 0; r < rowCount; r++) {
		groups.push('(' + columns.map(([, cast]) => `$${p++}::${cast}`).join(', ') + ')');
	}
	return groups.join(', ');
}

/**
 * INSERT multi-row des nouveaux FeedItem (une requête pour tout le lot).
 * ON CONFLICT DO NOTHING sur (feedid, originid) : Cloud Tasks garantit
 * l'at-least-once — deux jobs identiques peuvent courir en même temps (double
 * delivery / retry pendant un run). Sans cette clause, le perdant de la course
 * fait échouer TOUT le run en 23505 (constaté en prod le 22/07/2026 sur
 * Pneus FR). La ligne gagnante est équivalente ; le rejeu la verra en UPDATE.
 */
async function flushFeedItemInserts(prisma, rows) {
	if (!rows.length) return;
	const cols = FEEDITEM_INSERT_COLUMNS.map(([c]) => c).join(', ');
	await prisma.$executeRawUnsafe(
		`INSERT INTO "FeedItem" (${cols}) VALUES ${buildValuesPlaceholders(FEEDITEM_INSERT_COLUMNS, rows.length)}
		 ON CONFLICT (feedid, originid) DO NOTHING`,
		...rows.flat()
	);
}

/** UPDATE multi-row des FeedItem modifiés (jointure sur VALUES). */
async function flushFeedItemUpdates(prisma, rows) {
	if (!rows.length) return;
	const colNames = FEEDITEM_UPDATE_COLUMNS.map(([c]) => c);
	const setClause = colNames.slice(1).map((c) => `${c} = v.${c}`).join(', ');
	await prisma.$executeRawUnsafe(
		`UPDATE "FeedItem" AS fi SET ${setClause}
		 FROM (VALUES ${buildValuesPlaceholders(FEEDITEM_UPDATE_COLUMNS, rows.length)}) AS v(${colNames.join(', ')})
		 WHERE fi.id = v.id`,
		...rows.flat()
	);
}

/** UPDATE multi-row customfields seuls (hash inchangé mais mapping/champs modifiés). */
async function flushCustomFieldsUpdates(prisma, rows) {
	if (!rows.length) return;
	const cols = [['id', 'text'], ['customfields', 'jsonb'], ['updatedat', 'timestamptz']];
	await prisma.$executeRawUnsafe(
		`UPDATE "FeedItem" AS fi SET customfields = v.customfields, updatedat = v.updatedat
		 FROM (VALUES ${buildValuesPlaceholders(cols, rows.length)}) AS v(id, customfields, updatedat)
		 WHERE fi.id = v.id`,
		...rows.flat()
	);
}

/**
 * INSERT multi-row des révisions d'ingestion. Best-effort comme createRevision :
 * table absente (migration non appliquée) ou erreur -> warn, jamais bloquant.
 */
async function flushRevisionInserts(prisma, rows) {
	if (!rows.length) return;
	const cols = [['id', 'text'], ['feeditemid', 'text'], ['snapshotjson', 'jsonb'], ['source', 'text']];
	try {
		await prisma.$executeRawUnsafe(
			`INSERT INTO "FeedItemRevision" (id, feeditemid, snapshotjson, source, operationid, createdat)
			 SELECT v.id, v.feeditemid, v.snapshotjson, v.source, NULL, NOW()
			 FROM (VALUES ${buildValuesPlaceholders(cols, rows.length)}) AS v(id, feeditemid, snapshotjson, source)`,
			...rows.flat()
		);
	} catch (revErr) {
		console.warn('⚠️ Révisions ingestion (lot) non créées:', revErr.message);
	}
}

function buildIngestionSnapshot(item, finalCustomFields, priceValue) {
	return {
		title: item.title || null,
		descriptionhtml: item.descriptionHtml || null,
		descriptiontext: item.descriptionText || null,
		imageurl: item.imageUrl || null,
		brand: item.brand || null,
		sku: item.sku || null,
		price: priceValue,
		currency: item.currency || null,
		inventory: item.inventory != null ? Number(item.inventory) : null,
		url: item.url || null,
		gtin: item.gtin || null,
		mpn: item.mpn || null,
		condition: item.condition || null,
		customfields: finalCustomFields || {}
	};
}

async function fetchText(url, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
	// Anti-SSRF : l'URL provient (in)directement de l'utilisateur (config de source,
	// req.body.csvUrl). safeFetch valide l'URL et chaque redirection contre les
	// adresses privées/loopback/link-local (metadata cloud). Timeout via AbortController.
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	let res;
	try {
		res = await safeFetch(url, { method: 'GET', signal: controller.signal });
	} finally {
		clearTimeout(timer);
	}
	if (!res.ok) throw new Error(`Fetch CSV failed: ${res.status}`);
	const buf = await readBodyCapped(res, MAX_FEED_DOWNLOAD_BYTES);
	// Flux gzip (ex. AWIN /compression/gzip/, redirige vers legacydatafeeds) :
	// décompresser si l'entête magic gzip (1f 8b) est présente. Sinon UTF-8 brut.
	// maxOutputLength borne la sortie pour neutraliser une bombe de décompression.
	if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
		return require('zlib').gunzipSync(buf, { maxOutputLength: MAX_FEED_DECOMPRESSED_BYTES }).toString('utf8');
	}
	return buf.toString('utf8');
}

function computeHash(obj) {
	const s = JSON.stringify(obj);
	return crypto.createHash('sha256').update(s).digest('hex');
}

function stripDescriptionHtml(value) {
	return String(value || '')
		.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
		.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&nbsp;/gi, ' ')
		.replace(/&amp;/gi, '&')
		.replace(/&lt;/gi, '<')
		.replace(/&gt;/gi, '>')
		.replace(/&quot;/gi, '"')
		.replace(/&#39;/gi, "'")
		.replace(/\s+/g, ' ')
		.trim();
}

function normalizeMappedDescription(item) {
	const mappedDescription = item.description ?? item.descriptionHtml ?? item.descriptionText;
	if (mappedDescription == null || String(mappedDescription).trim() === '') return item;
	const raw = String(mappedDescription).trim();
	if (!item.descriptionText || !String(item.descriptionText).trim()) {
		item.descriptionText = stripDescriptionHtml(raw);
	}
	if ((!item.descriptionHtml || !String(item.descriptionHtml).trim()) && /<[^>]+>/.test(raw)) {
		item.descriptionHtml = raw;
	}
	return item;
}

module.exports.normalizeMappedDescription = normalizeMappedDescription;
module.exports.stripDescriptionHtml = stripDescriptionHtml;
module.exports.copySourceColumnsToCustomFields = copySourceColumnsToCustomFields;

/** Découpe une grande chaîne en tranches pour alimenter le parser en streaming. */
function* stringChunks(s, size) {
	for (let i = 0; i < s.length; i += size) yield s.slice(i, i + size);
}

module.exports.ingestCsvFromUrl = async function ingestCsvFromUrl({ prisma, feed, csvUrl, csvText, background = false }) {
	// csvUrl OU csvText requis (csvText = contenu déjà récupéré, ex. depuis GCS)
	// `background` : appel depuis le worker de jobs (Cloud Tasks) — hors requête
	// utilisateur, le plafond synchrone est remplacé par le plafond background.
	if (!csvUrl && !csvText) throw new Error('csvUrl ou csvText requis');
	if (!feed?.id) throw new Error('feed manquant');

	// Créer l'IngestionRun avec une requête raw
	const runId = require('crypto').randomUUID();
	const now = new Date().toISOString();

	await prisma.$executeRawUnsafe(`
		INSERT INTO "IngestionRun" (id, feedid, status, startedat)
		VALUES ($1::text, $2::text, $3::text, $4::timestamptz)
	`, runId, feed.id, 'RUNNING', now);

	const run = { id: runId, feedId: feed.id, status: 'RUNNING', startedAt: new Date(now) };

	let totalFetched = 0, totalInserted = 0, totalUpdated = 0, totalSkipped = 0, totalUnchanged = 0;
	// Identifiants VUS dans le flux — y compris les produits inchangés, que l'ingestion
	// skippe (donc dont `updatedat` ne bouge pas). C'est le seul marqueur fiable de
	// « présent dans le flux », et il conditionne la purge des produits délistés.
	// Set de strings : dédupliqué, peu coûteux même sur un flux 70k+.
	const seenOriginIds = new Set();
	/** Diagnostic pour le client : colonnes détectées, raisons des lignes ignorées, échantillon première ligne */
	const diagnostic = { sampleColumns: [], skipReason: null, skipReasonMessage: null, mappingKeysCount: 0, firstRowSample: null };

	try {
		let text = csvText != null ? csvText : await fetchText(csvUrl);

		// Détecter le délimiteur : celui qui donne le plus de colonnes sur la 1ère
		// ligne (header). indexOf plutôt que split(/\r?\n/) : ne pas matérialiser
		// un tableau de toutes les lignes d'un texte de plusieurs centaines de Mo.
		const eol = text.indexOf('\n');
		const firstLine = (eol === -1 ? text : text.slice(0, eol)).replace(/\r$/, '');
		const countCols = (del) => firstLine.split(del).length;
		const byTab = countCols('\t');
		const byComma = countCols(',');
		const byPipe = countCols('|');
		const bySemicolon = countCols(';');
		let delimiter = ',';
		let maxCols = byComma;
		if (byTab > maxCols) { delimiter = '\t'; maxCols = byTab; }
		if (byPipe > maxCols) { delimiter = '|'; maxCols = byPipe; }
		if (bySemicolon > maxCols) { delimiter = ';'; maxCols = bySemicolon; }
		const delimNames = { '\t': 'TSV (tab)', ',': 'CSV (virgule)', '|': 'pipe', ';': 'point-virgule' };
		console.log(`📄 Délimiteur détecté: ${delimNames[delimiter]} (${maxCols} colonnes sur la 1ère ligne)`);

		// B5 — plafond d'ingestion synchrone : au-delà, l'import dépasserait le
		// timeout Cloud Run (300 s) ou la mémoire. En background (worker Cloud
		// Tasks, cf. PLAN_REMEDIATION_BLOQUANTS.md), le plafond passe à
		// MAX_INGEST_PRODUCTS_BACKGROUND : garde-fou volume, pas garde-fou temps.
		const MAX_INGEST_PRODUCTS = Number(process.env.MAX_INGEST_PRODUCTS || 5000);
		const MAX_INGEST_PRODUCTS_BACKGROUND = Number(process.env.MAX_INGEST_PRODUCTS_BACKGROUND || 200000);
		const ingestCap = background ? MAX_INGEST_PRODUCTS_BACKGROUND : MAX_INGEST_PRODUCTS;

		// Récupérer le mapping (peut être dans mappingJson ou mappingjson)
		// PostgreSQL peut retourner mappingjson comme string JSON ou comme objet
		let rawMapping = feed.mappingJson || feed.mappingjson || null;

		// Parser le mapping si c'est une chaîne JSON
		let mapping = {};
		if (rawMapping) {
			if (typeof rawMapping === 'string') {
				try {
					mapping = JSON.parse(rawMapping);
					console.log('✅ Mapping parsé depuis string JSON');
				} catch (e) {
					console.error('❌ Erreur parsing mapping JSON:', e.message);
					mapping = {};
				}
			} else if (typeof rawMapping === 'object') {
				mapping = rawMapping;
				console.log('✅ Mapping déjà un objet');
			}
		}

		diagnostic.mappingKeysCount = Object.keys(mapping).length;
		console.log('📋 Mapping utilisé:', JSON.stringify(mapping));
		console.log('📋 Nombre de champs dans le mapping:', diagnostic.mappingKeysCount);

		// Tampons d'écriture par lots (flushés toutes les INGEST_WRITE_BATCH lignes
		// et en fin de boucle). L'ordre du flush garantit les FK : les FeedItem
		// (insert puis update) partent AVANT leurs révisions.
		const pendingInserts = [];
		const pendingUpdates = [];
		const pendingCfUpdates = [];
		const pendingRevisions = [];
		// originIds déjà mis en file d'INSERT pendant CE run : un flux qui contient
		// deux lignes de même originid (doublon marchand) ne doit produire qu'UN
		// insert — le préchargement par tranche ne voit pas les inserts pas encore
		// flushés, et le multi-row VALUES échouerait en 23505 sur le doublon.
		const queuedInsertOriginIds = new Set();
		const pendingCount = () =>
			pendingInserts.length + pendingUpdates.length + pendingCfUpdates.length;
		async function flushPendingWrites() {
			await flushFeedItemInserts(prisma, pendingInserts.splice(0));
			await flushFeedItemUpdates(prisma, pendingUpdates.splice(0));
			await flushCustomFieldsUpdates(prisma, pendingCfUpdates.splice(0));
			await flushRevisionInserts(prisma, pendingRevisions.splice(0));
		}

		// Compteur global de lignes traitées (remplace le `i` de l'ancienne boucle
		// sur records[] — les logs de debug des 3 premières lignes en dépendent).
		let rowCounter = 0;

		// Logs de debug par produit (3 premières lignes) : sur demande uniquement
		// (INGEST_DEBUG=1). Émis depuis le contexte async du streaming, ils
		// pollueraient les logs prod et déclenchent un bug d'entrelacement du
		// test-runner Node (corruption du canal de report).
		const DEBUG_ROWS = process.env.INGEST_DEBUG === '1' ? 3 : 0;

		/**
		 * Traite UNE tranche de lignes parsées :
		 *   phase 1 — normalisation/mapping en mémoire (aucune DB) ;
		 *   phase 2 — préchargement des lignes existantes BORNÉ à la tranche
		 *             (originid = ANY, colonnes utiles seulement — plus de SELECT *
		 *             du feed entier) ;
		 *   phase 3 — upsert par produit, écritures accumulées dans les tampons.
		 */
		async function processBatch(rows) {
			if (!rows.length) return;

			// --- Phase 1 : normalisation + mapping ---
			const entries = [];
			for (const row of rows) {
				const i = rowCounter++;
				// Row normalisé : toutes les clés en minuscules, sans BOM ni espaces, pour matcher mapping et replis
				const rowNorm = buildNormalizedRow(row);
				const item = mapRowToItem(rowNorm, mapping);

				// Debug pour les premiers produits : afficher ce qui a été mappé
				if (i < DEBUG_ROWS) {
					const mappedFields = Object.keys(item).filter(k => item[k] !== undefined && item[k] !== null && item[k] !== '');
					console.log(`📦 Produit ${i+1}: ${mappedFields.length} champs mappés:`, mappedFields.slice(0, 10).join(', '));
					console.log(`📦 Produit ${i+1} - Exemple de valeurs mappées:`, JSON.stringify(Object.fromEntries(Object.entries(item).filter(([k, v]) => v !== undefined && v !== null && v !== '').slice(0, 5))));
					console.log(`📦 Produit ${i+1} - Colonnes normalisées:`, Object.keys(rowNorm).slice(0, 10).join(', '));
				}

				// Compléter item depuis le row normalisé (insensible à la casse) pour supporter les CSV GMC (Title, ID, Link, etc.)
				if (!item.title) item.title = getRowValueCaseInsensitive(rowNorm, ['title', 'name', 'product_title', 'item_title', 'titre']);
				if (!item.url) item.url = getRowValueCaseInsensitive(rowNorm, ['link', 'url', 'product_url', 'item_link']);
				if (!item.sku) item.sku = getRowValueCaseInsensitive(rowNorm, ['id', 'sku', 'item_id', 'product_id', 'reference', 'ref']);
				if (!item.price) item.price = getRowValueCaseInsensitive(rowNorm, ['price', 'prix']);
				if (!item.imageUrl) item.imageUrl = getRowValueCaseInsensitive(rowNorm, ['image_link', 'image', 'image_url', 'imageurl', 'photo']);
				if (!item.brand) item.brand = getRowValueCaseInsensitive(rowNorm, ['brand', 'marque', 'vendor']);
				if (!item.description) item.description = getRowValueCaseInsensitive(rowNorm, ['description', 'desc', 'product_description']);
				normalizeMappedDescription(item);

				if (!item.sku && item.id) item.sku = item.id;
				let originId = item.sku || item.url || item.title ||
					getRowValueCaseInsensitive(rowNorm, ['id', 'sku', 'link', 'url', 'title', 'name']);
				// Dernier recours : toute valeur non vide de la ligne (gère 1ère ligne vide ou colonnes décalées)
				if (!originId) originId = getFirstNonEmptyValue(rowNorm);
				if (!originId) {
					if (!diagnostic.skipReason) {
						diagnostic.skipReason = 'no_identifier';
						diagnostic.skipReasonMessage = 'Chaque ligne doit avoir au moins un identifiant (ID, SKU, Titre ou URL). Aucune de ces colonnes n\'a été trouvée ou n\'avait de valeur pour les lignes analysées.';
						// Échantillon première ligne (colonnes absentes = null, vides = "(vide)")
						const toSample = (v) => {
							if (v === undefined || v === null) return null;
							const s = String(v).trim();
							return s === '' ? '(vide)' : s.substring(0, 80);
						};
						diagnostic.firstRowSample = {
							id: toSample(rowNorm.id),
							title: toSample(rowNorm.title),
							link: toSample(rowNorm.link),
							url: toSample(rowNorm.url),
							sku: toSample(rowNorm.sku)
						};
						// Si toutes null, vérifier si les clés existent (rowNorm a-t-il id, title, link ?)
						if (Object.keys(rowNorm).length > 0 && !diagnostic.firstRowSample.id && !diagnostic.firstRowSample.title && !diagnostic.firstRowSample.link) {
							diagnostic.firstRowSample._keys = Object.keys(rowNorm).slice(0, 15).join(',');
						}
					}
					if (i < DEBUG_ROWS) {
						console.log(`⚠️  Produit ${i+1} ignoré (pas d'originId):`, JSON.stringify(item).substring(0, 300));
						console.log(`   Row normalisé (clés):`, Object.keys(rowNorm).slice(0, 15).join(', '));
						console.log(`   Row normalisé (id/title/link):`, rowNorm.id, rowNorm.title, rowNorm.link);
					}
					totalSkipped++;
					continue;
				}
				// Produit présent dans le flux : on le marque VU, quel que soit son sort ensuite
				// (inséré, mis à jour, ou skippé car inchangé). Tout ce qui n'est pas ici a été
				// délisté par le marchand.
				seenOriginIds.add(String(originId));

				if (!item.gtin) item.gtin = getRowValueCaseInsensitive(rowNorm, ['gtin', 'barcode', 'ean', 'ean13', 'upc']);
				if (!item.mpn) item.mpn = getRowValueCaseInsensitive(rowNorm, ['mpn', 'manufacturer_part_number', 'manufacturer_partnumber']);
				if (!item.condition) item.condition = getRowValueCaseInsensitive(rowNorm, ['condition', 'item_condition', 'state', 'etat']);

				// Normaliser link -> url pour la colonne dédiée
				if (item.link && !item.url) {
					item.url = item.link;
				}
				if (item.image_link && !item.imageUrl) {
					item.imageUrl = item.image_link;
				}

				// Séparer les champs standards des champs personnalisés
				// Champs standards qui ont des colonnes dédiées dans FeedItem
				// Note: url stocke aussi 'link', imageUrl stocke aussi 'image_link'
				const standardFieldsWithColumns = ['title', 'description', 'descriptionHtml', 'descriptionText', 'url',
					'imageUrl', 'brand', 'sku', 'price', 'currency', 'inventory',
					'gtin', 'mpn', 'condition', 'publishedAt', 'updatedAt'];

				// Extraire TOUS les champs mappés dans customFields
				// On stocke TOUS les champs du mapping dans customFields pour faciliter l'accès
				const customFields = {};

				// D'abord, parcourir TOUS les champs du mapping et les ajouter à customFields
				// IMPORTANT: Stocker TOUS les champs mappés, même s'ils sont vides, pour que le frontend puisse les afficher
				for (const [targetField, sourceColumn] of Object.entries(mapping)) {
					if (sourceColumn) {
						// Vérifier si le champ existe dans item
						if (item[targetField] !== undefined) {
							// Toujours stocker le champ dans customFields, même si la valeur est vide/null
							// Cela permet au frontend de savoir quels champs sont mappés
							customFields[targetField] = item[targetField] !== null && item[targetField] !== '' ? item[targetField] : null;
							if ((item[targetField] === null || item[targetField] === '') && i < DEBUG_ROWS) {
								console.log(`⚠️  Produit ${i+1} - Champ "${targetField}" mappé depuis "${sourceColumn}" mais valeur vide/null (stocké comme null)`);
							}
						} else {
							// Si le champ n'existe pas dans item, le stocker comme null pour indiquer qu'il est mappé mais sans valeur
							customFields[targetField] = null;
							if (i < DEBUG_ROWS) {
								console.log(`⚠️  Produit ${i+1} - Champ "${targetField}" mappé depuis "${sourceColumn}" mais non trouvé dans item (stocké comme null)`);
							}
						}
					}
				}

				// Rendre également accessibles aux règles les colonnes présentes dans
				// le fichier mais non retenues par le mapping standard.
				copySourceColumnsToCustomFields(customFields, rowNorm);

				// Ensuite, ajouter aussi tous les autres champs de item qui ne sont pas dans les colonnes standards
				for (const [key, value] of Object.entries(item)) {
					// Inclure tous les champs qui ont une valeur et qui ne sont pas dans les colonnes standards
					if (value !== null && value !== undefined && value !== '' && !standardFieldsWithColumns.includes(key)) {
						// Si le champ n'est pas déjà dans customFields, l'ajouter
						if (!(key in customFields)) {
							customFields[key] = value;
						}
					}
				}

				// Toujours inclure link et image_link même s'ils sont aussi dans url/imageUrl
				if (item.link && !customFields.link) {
					customFields.link = item.link;
				}
				if (item.image_link && !customFields.image_link) {
					customFields.image_link = item.image_link;
				}

				// Debug pour les premiers produits : afficher les customFields
				if (i < DEBUG_ROWS) {
					console.log(`📋 Produit ${i+1} customFields (${Object.keys(customFields).length}):`, Object.keys(customFields).slice(0, 15).join(', '));
					console.log(`📋 Produit ${i+1} customFields sample:`, JSON.stringify(Object.fromEntries(Object.entries(customFields).slice(0, 5))));
					console.log(`📋 Produit ${i+1} - Tous les champs de item:`, Object.keys(item).slice(0, 15).join(', '));
				}

				customFields._importIssues = inspectImportedProduct(item);
				const contentHash = computeHash(item);
				entries.push({ i, originId: String(originId), item, customFields, contentHash });
			}
			if (!entries.length) return;

			// --- Phase 2 : préchargement des existants, BORNÉ à la tranche ---
			// (fix N+1 conservé : 1 SELECT ... originid = ANY par tranche, lookup O(1)
			// ensuite ; fallback SELECT unitaire seulement si le préchargement échoue.)
			let existingByOriginId = new Map();
			let preloadFailed = false;
			try {
				existingByOriginId = await preloadExistingByOriginId(
					prisma, feed.id, entries.map((e) => e.originId),
					{ columns: EXISTING_PRELOAD_COLUMNS }
				);
			} catch (preErr) {
				preloadFailed = true;
				console.warn('⚠️ Préchargement existants échoué, fallback SELECT par produit:', preErr.message);
			}

			// --- Phase 3 : upsert par produit (écritures accumulées puis flushées) ---
			for (const entry of entries) {
				const { i, originId, item, customFields, contentHash } = entry;

				// upsert par (feedId, originId) — lookup O(1) sur le préchargement de la
				// tranche. Fallback SELECT unitaire uniquement si le préchargement a échoué.
				let existing = existingByOriginId.get(originId) || null;
				if (!existing && preloadFailed) {
					const existingResult = await prisma.$queryRawUnsafe(`
						SELECT * FROM "FeedItem" WHERE feedid = $1::text AND originid = $2::text LIMIT 1
					`, feed.id, originId).catch(() => []);
					existing = existingResult && existingResult.length > 0 ? existingResult[0] : null;
				}

                // Keep applied AI history through source refreshes, including unchanged rows.
                const previousCf = existing?.customfields ? (typeof existing.customfields === 'string' ? JSON.parse(existing.customfields) : existing.customfields) : {};
                if (Array.isArray(previousCf._aiHistory)) customFields._aiHistory = previousCf._aiHistory.slice(-30);

				if (!existing) {
					// Doublon interne au flux (même originid déjà en file d'insert) :
					// première occurrence gagne, les suivantes sont ignorées.
					if (queuedInsertOriginIds.has(originId)) {
						totalSkipped++;
						continue;
					}
					queuedInsertOriginIds.add(originId);
					const itemId = require('crypto').randomUUID();
					const itemNow = new Date().toISOString();

					// Convertir le prix en nombre si possible
					const priceValue = parseImportedPrice(item.price);

					const customFieldsJson = JSON.stringify(customFields);
					if (i < DEBUG_ROWS) {
						console.log(`💾 Produit ${i+1} INSERT customFields JSON (${customFieldsJson.length} chars):`, customFieldsJson.substring(0, 200));
					}

					// Enrichissement automatique : analyser et compléter les champs manquants
					let finalCustomFields = customFields;
					let enrichedFields = [];
					try {
						const itemForAnalysis = {
							...item,
							customFields: customFields,
							descriptionText: item.descriptionText,
							descriptionHtml: item.descriptionHtml
						};
						const analysis = analyzeProduct(itemForAnalysis);

						if (Object.keys(analysis.enrichments).length > 0) {
							const enriched = enrichProduct(itemForAnalysis, analysis.enrichments);
							finalCustomFields = enriched.customFields;
							enrichedFields = Object.keys(analysis.enrichments);

							if (i < DEBUG_ROWS) {
								console.log(`✨ Produit ${i+1} enrichi automatiquement:`, enrichedFields.join(', '));
							}
						}
					} catch (enrichError) {
						console.warn(`⚠️ Erreur enrichissement produit ${i+1}:`, enrichError.message);
						// Continuer avec les customFields originaux en cas d'erreur
					}

					const finalCustomFieldsJson = JSON.stringify(finalCustomFields);

					// Ordre = FEEDITEM_INSERT_COLUMNS. Flush par lot en fin de tour.
					pendingInserts.push([
						itemId, feed.id, originId, item.url || null, item.title || originId,
						item.descriptionHtml || null, item.descriptionText || null, item.imageUrl || null,
						item.brand || null, item.sku || null, item.gtin || null, item.mpn || null, item.condition || null,
						priceValue, item.currency || null,
						item.inventory ? Number(item.inventory) : null, item.publishedAt ? new Date(item.publishedAt).toISOString() : null,
						itemNow, contentHash, itemNow, finalCustomFieldsJson
					]);
					try {
						const snap = buildIngestionSnapshot(item, finalCustomFields, priceValue);
						snap.title = item.title || originId;
						pendingRevisions.push(['rev_' + crypto.randomBytes(12).toString('hex'), itemId, JSON.stringify(snap), 'ingestion']);
					} catch (revErr) {
						console.warn('⚠️ Révision ingestion (insert) non créée:', revErr.message);
					}
					totalInserted++;
				} else if (existing.contenthash !== contentHash) {
					const itemNow = new Date().toISOString();
					// Convertir le prix en nombre si possible
					const priceValue = parseImportedPrice(item.price);

					// Enrichissement automatique : analyser et compléter les champs manquants
					let finalCustomFields = customFields;
					let enrichedFields = [];
					try {
						const itemForAnalysis = {
							...item,
							customFields: customFields,
							descriptionText: item.descriptionText,
							descriptionHtml: item.descriptionHtml
						};
						const analysis = analyzeProduct(itemForAnalysis);

						if (Object.keys(analysis.enrichments).length > 0) {
							const enriched = enrichProduct(itemForAnalysis, analysis.enrichments);
							finalCustomFields = enriched.customFields;
							enrichedFields = Object.keys(analysis.enrichments);

							if (i < DEBUG_ROWS) {
								console.log(`✨ Produit ${i+1} mis à jour et enrichi:`, enrichedFields.join(', '));
							}
						}
					} catch (enrichError) {
						console.warn(`⚠️ Erreur enrichissement produit ${i+1}:`, enrichError.message);
						// Continuer avec les customFields originaux en cas d'erreur
					}

					// Ordre = FEEDITEM_UPDATE_COLUMNS (id en tête). Flush par lot en fin de tour.
					pendingUpdates.push([
						existing.id,
						item.url || null, item.title || originId, item.descriptionHtml || null, item.descriptionText || null,
						item.imageUrl || null, item.brand || null, item.sku || null, item.gtin || null, item.mpn || null,
						item.condition || null, priceValue, item.currency || null,
						item.inventory ? Number(item.inventory) : null, item.publishedAt ? new Date(item.publishedAt).toISOString() : null,
						itemNow, contentHash, JSON.stringify(finalCustomFields)
					]);
					try {
						const snap = buildIngestionSnapshot(item, finalCustomFields, priceValue);
						snap.title = item.title || originId;
						pendingRevisions.push(['rev_' + crypto.randomBytes(12).toString('hex'), existing.id, JSON.stringify(snap), 'ingestion']);
					} catch (revErr) {
						console.warn('⚠️ Révision ingestion (update) non créée:', revErr.message);
					}
					totalUpdated++;
				} else {
					// Même si le hash n'a pas changé, mettre à jour customfields si nécessaire
					// (pour s'assurer que les nouveaux champs mappés sont toujours stockés)
					const existingCustomFields = existing.customfields ? (typeof existing.customfields === 'string' ? JSON.parse(existing.customfields) : existing.customfields) : {};
					const customFieldsStr = JSON.stringify(customFields);
					const existingCustomFieldsStr = JSON.stringify(existingCustomFields);

					// Comparer le nombre de champs mappés pour détecter si le mapping a changé
					const mappingKeysCount = Object.keys(mapping).length;
					const existingCustomFieldsCount = Object.keys(existingCustomFields).length;

					// Forcer la mise à jour si :
					// 1. Les customFields sont différents
					// 2. Le nombre de champs mappés a augmenté (nouveau mapping avec plus de champs)
					// 3. Les customFields existants sont vides mais on a maintenant des champs mappés
					const shouldUpdate = customFieldsStr !== existingCustomFieldsStr ||
					                     mappingKeysCount > existingCustomFieldsCount ||
					                     (existingCustomFieldsCount === 0 && mappingKeysCount > 0);

					if (shouldUpdate) {
						const itemNow = new Date().toISOString();
						if (i < DEBUG_ROWS) {
							console.log(`💾 Produit ${i+1} UPDATE customFields:`, Object.keys(customFields).length, 'champs (existant:', existingCustomFieldsCount, ', mapping:', mappingKeysCount, ')');
						}
						// Ordre = (id, customfields, updatedat). Flush par lot en fin de tour.
						pendingCfUpdates.push([existing.id, customFieldsStr, itemNow]);
						try {
							const snap = {
								title: existing.title,
								descriptionhtml: existing.descriptionhtml,
								descriptiontext: existing.descriptiontext,
								imageurl: existing.imageurl,
								brand: existing.brand,
								sku: existing.sku,
								price: existing.price != null ? Number(existing.price) : null,
								currency: existing.currency,
								inventory: existing.inventory,
								url: existing.url,
								gtin: existing.gtin,
								mpn: existing.mpn,
								condition: existing.condition,
								customfields: typeof customFields === 'object' ? customFields : {}
							};
							pendingRevisions.push(['rev_' + crypto.randomBytes(12).toString('hex'), existing.id, JSON.stringify(snap), 'ingestion']);
						} catch (revErr) {
							console.warn('⚠️ Révision ingestion (customFields) non créée:', revErr.message);
						}
						totalUpdated++;
					} else {
						if (i < DEBUG_ROWS) {
							console.log(`⏭️  Produit ${i+1} SKIP (customFields identiques, ${existingCustomFieldsCount} champs)`);
						}
						totalSkipped++;
						totalUnchanged++;
					}
				}

				// Flush par lots : borne la mémoire des tampons et garde des requêtes
				// de taille constante quel que soit le volume du flux.
				if (pendingCount() >= INGEST_WRITE_BATCH) {
					await flushPendingWrites();
				}
			}
		}

		// --- Streaming du parse : le CSV n'est jamais matérialisé en records[] ---
		// Le texte brut (borné à 300 Mo par les plafonds de téléchargement) est
		// poussé par tranches dans le parser csv-parse (API stream) ; les lignes
		// sont consommées au fil de l'eau par paquets de INGEST_ROW_CHUNK.
		const { parse: parseStream } = require('csv-parse');
		const { once } = require('events');
		const rowChunk = readRowChunkSize();
		const parser = parseStream({
			columns: true,
			skip_empty_lines: true,
			bom: true,
			trim: true,
			delimiter: delimiter,
			quote: '"',
			escape: '"',
			relax_quotes: true,
			relax_column_count: true
		});
		// Filet : si le parser est détruit après l'abandon du for-await (plafond
		// dépassé), une erreur tardive sans listener ferait crasher le process.
		parser.on('error', () => {});
		// Pompe d'alimentation avec backpressure : le texte est poussé par
		// tranches de 1 Mo, en attendant 'drain' quand le buffer interne est
		// plein — le parser ne matérialise jamais tout le flux.
		(async () => {
			try {
				for (const chunk of stringChunks(text, 1 << 20)) {
					if (parser.destroyed) return;
					if (!parser.write(chunk)) await once(parser, 'drain');
				}
				parser.end();
			} catch (_) { /* parser détruit pendant l'écriture : rien à faire */ }
		})();
		// Libère la référence locale au CSV brut : seule la pompe le retient
		// encore, et elle est relâchée à la fin du parse.
		text = null;

		const buildTooLargeError = () => {
			const err = new Error(background
				? `Catalogue trop volumineux même pour l'import par lots : plus de ${ingestCap} produits (max ${MAX_INGEST_PRODUCTS_BACKGROUND}).`
				: `Catalogue trop volumineux pour l'import synchrone : plus de ${ingestCap} produits (max ${MAX_INGEST_PRODUCTS}). Contactez-nous pour activer l'import par lots.`);
			err.statusCode = 413;
			err.code = 'INGEST_TOO_LARGE';
			return err;
		};

		// Chemin synchrone : le plafond est petit (5k) — on bufferise jusqu'au
		// plafond AVANT de traiter, pour garantir zéro écriture si le flux est
		// trop gros (comportement historique du 413). En background, le plafond
		// (200k) interdit ce buffer : traitement au fil de l'eau, l'abandon en
		// cours de run est idempotent (contenthash) et le run est marqué FAILED.
		const syncBuffer = background ? null : [];
		let batch = [];
		for await (const record of parser) {
			totalFetched++;
			if (totalFetched === 1) {
				diagnostic.sampleColumns = Object.keys(record);
				if (DEBUG_ROWS > 0) {
					console.log('🔍 Premières clés du premier row:', Object.keys(record).slice(0, 10).join(', '));
					console.log('🔍 Premier row (échantillon):', JSON.stringify(Object.fromEntries(Object.entries(record).slice(0, 5))));
				}
			}
			if (totalFetched > ingestCap) throw buildTooLargeError();
			if (syncBuffer) {
				syncBuffer.push(record);
				continue;
			}
			batch.push(record);
			if (batch.length >= rowChunk) {
				const rows = batch;
				batch = [];
				await processBatch(rows);
			}
		}
		if (syncBuffer) {
			// Plafond synchrone respecté : traiter le buffer par tranches.
			for (let s = 0; s < syncBuffer.length; s += rowChunk) {
				await processBatch(syncBuffer.slice(s, s + rowChunk));
			}
			syncBuffer.length = 0;
		} else {
			await processBatch(batch);
			batch = [];
		}
		console.log(`📊 ${totalFetched} lignes parsées (streaming, tranches de ${rowChunk})`);

		// Dernier lot (reste < INGEST_WRITE_BATCH).
		await flushPendingWrites();

		const finishedAt = new Date().toISOString();
		const runSeenAt = new Date();
		const seenList = Array.from(seenOriginIds);
		let reconciliation = {
			status: 'ERROR',
			message: 'La présence des produits n’a pas pu être réconciliée. Aucun produit absent n’a été archivé.',
			archived: 0,
			reactivated: 0,
		};
		try {
			const { reconcileSourcePresence } = require('../domains/ingestion/source-presence');
			reconciliation = await reconcileSourcePresence(prisma, {
				feedId: feed.id,
				runId: run.id,
				runStartedAt: now,
				seenOriginIds: seenList,
			});
			console.log(`🗂️  Présence source: ${reconciliation.status} — archivés=${reconciliation.archived}, réactivés=${reconciliation.reactivated}. ${reconciliation.message}`);
		} catch (seenErr) {
			console.warn('⚠️  Réconciliation de présence non appliquée (migrations 072/077 ?):', seenErr.message);
			reconciliation.message = `${reconciliation.message} (${String(seenErr.message || seenErr).substring(0, 300)})`;
		}

		// Mettre à jour lastRunAt de la source associée au feed
		try {
			await prisma.$executeRawUnsafe(`
				UPDATE "FeedSource"
				SET lastrunat = $1::timestamptz
				WHERE id = (
					SELECT sourceid FROM "Feed" WHERE id = $2::text
				)
			`, finishedAt, feed.id);
			console.log(`✅ lastRunAt mis à jour pour la source du feed ${feed.id}`);
		} catch (updateError) {
			console.warn('⚠️  Erreur lors de la mise à jour de lastRunAt:', updateError.message);
			// Ne pas faire échouer l'ingestion si cette mise à jour échoue
		}

		// Recalculer les scores de qualité pour les items insérés/mis à jour (nouveau système avancé)
		try {
			const { updateAdvancedQualityScore } = require('../scoring/quality-advanced');
			const limit = Math.min(totalInserted + totalUpdated, 1000); // Limiter à 1000 pour éviter les timeouts
			const itemsToScore = await prisma.$queryRawUnsafe(`
				SELECT * FROM "FeedItem" WHERE feedid = $1::text AND sourceactive = true ORDER BY updatedat DESC LIMIT $2::int
			`, feed.id, limit);

			let scoredCount = 0;
			for (const item of itemsToScore) {
				try {
					// Normaliser les noms de colonnes (PostgreSQL retourne en minuscules)
					const normalizedItem = {
						id: item.id,
						feedId: item.feedid,
						originId: item.originid,
						url: item.url,
						title: item.title,
						descriptionHtml: item.descriptionhtml,
						descriptionText: item.descriptiontext,
						description: item.descriptiontext || item.descriptionhtml,
						imageUrl: item.imageurl,
						brand: item.brand,
						sku: item.sku,
						gtin: item.gtin,
						mpn: item.mpn,
						condition: item.condition,
						price: item.price !== null && item.price !== undefined ? Number(item.price) : null,
						currency: item.currency,
						inventory: item.inventory !== null && item.inventory !== undefined ? Number(item.inventory) : null,
						availability: item.availability || 'in stock',
						publishedAt: item.publishedat,
						updatedAt: item.updatedat,
						contentHash: item.contenthash,
						createdAt: item.createdat,
						customFields: item.customfields || {}
					};

					await updateAdvancedQualityScore(prisma, item.id, normalizedItem, []);
					scoredCount++;
				} catch (scoreError) {
					console.warn(`⚠️  Erreur calcul score avancé pour item ${item.id}:`, scoreError.message);
				}
			}
			console.log(`✅ Scores de qualité avancés calculés pour ${scoredCount}/${itemsToScore.length} produits`);
		} catch (scoreError) {
			console.warn('⚠️  Erreur lors du calcul des scores avancés après ingestion:', scoreError.message);
			// Ne pas faire échouer l'ingestion si le calcul des scores échoue
		}

		// Enregistrer le score moyen du flux après run (pour graphique évolution dashboard)
		try {
			const avgResult = await prisma.$queryRawUnsafe(`
				SELECT ROUND(AVG(ps.qualityscore))::int as avgscore
				FROM "ProductScore" ps
				JOIN "FeedItem" fi ON fi.id = ps.itemid
				WHERE fi.feedid = $1::text AND fi.sourceactive = true
			`, feed.id);
			const avgScoreAfter = avgResult?.[0]?.avgscore ?? null;
			if (avgScoreAfter != null) {
				await prisma.$executeRawUnsafe(`
					UPDATE "IngestionRun" SET avg_score_after = $1::int WHERE id = $2::text
				`, avgScoreAfter, run.id);
			}
		} catch (avgErr) {
			// Colonne avg_score_after peut ne pas exister si migration 011 non appliquée
			console.warn('⚠️  avg_score_after non mis à jour:', avgErr.message?.substring(0, 80));
		}

		await prisma.$executeRawUnsafe(`
			UPDATE "IngestionRun"
			SET status = $1::text,
				finishedat = $2::timestamptz,
				totalfetched = $3::int,
				totalinserted = $4::int,
				totalupdated = $5::int,
				totalskipped = $6::int,
				totalunchanged = $7::int,
				totalarchived = $8::int,
				totalreactivated = $9::int,
				reconciliationstatus = $10::text,
				reconciliationmessage = $11::text
			WHERE id = $12::text
		`, 'SUCCESS', finishedAt, totalFetched, totalInserted, totalUpdated, totalSkipped,
			totalUnchanged, reconciliation.archived, reconciliation.reactivated,
			reconciliation.status, reconciliation.message, run.id);

		// Comparateur CSS : réconcilier les offres avec leur produit canonique (ProductGroup).
		// Gardé par compte « comparator » (env COMPARATOR_ACCOUNT_ID) → no-op pour l'ingestion client.
		try {
			const comparatorAccountId = process.env.COMPARATOR_ACCOUNT_ID;
			if (comparatorAccountId) {
				const metaRows = await prisma.$queryRawUnsafe(`
					SELECT f.accountid AS accountid, fs.approvalstatus AS approvalstatus, a.comparatoroptin AS optin
					FROM "Feed" f JOIN "FeedSource" fs ON fs.id = f.sourceid JOIN "Account" a ON a.id = f.accountid
					WHERE f.id = $1::text
				`, feed.id);
				const meta = metaRows?.[0];
					const isComparator = meta && meta.accountid === comparatorAccountId;
					const isOptedInClient = meta && meta.optin === true && !isComparator;
				if (isComparator || isOptedInClient) {
					// Purge des produits DÉLISTÉS (retirés du flux par le marchand) : sans elle,
					// une offre disparue du catalogue marchand reste affichée à vie, figée à son
					// dernier prix — un prix mort. Garde-fou intégré : si le flux rapporte une
					// part anormalement faible du catalogue (bug/export partiel), on NE purge PAS.
					// Fait AVANT le matching et le snapshot, pour que l'historique du jour reflète
					// le catalogue réellement en vente.
					try {
						const { purgeDelistedItems } = require('../domains/comparator/delisted');
						const del = await purgeDelistedItems(prisma, feed.id, runSeenAt, { itemsSeen: seenList.length });
						if (del.purged > 0) console.log(`🧹 Produits délistés purgés: ${del.purged}/${del.checked} — ${del.reason}`);
						else console.log(`🧹 Purge délistés: aucune suppression — ${del.reason}`);
					} catch (delErr) {
						console.warn('⚠️  Purge des produits délistés échouée (non bloquant):', delErr.message);
					}

					if (isOptedInClient || (isComparator && meta.approvalstatus === 'approved')) {
						const { reconcileFeed } = require('../domains/comparator/matching');
						const res = await reconcileFeed(prisma, feed.id, comparatorAccountId);
						console.log(`🔗 Matching comparateur: ${res.matched}/${res.total} offres rattachées à un produit canonique`);
						// Classement taxonomie (catégorie principale) des produits touchés par ce flux.
						const { categorizeGroups } = require('../domains/comparator/categorization');
						const gidRows = await prisma.$queryRawUnsafe(`SELECT DISTINCT groupid FROM "FeedItem" WHERE feedid = $1::text AND groupid IS NOT NULL`, feed.id);
						const cat = await categorizeGroups(prisma, { groupIds: gidRows.map((r) => r.groupid) });
						console.log(`🏷️  Catégorisation comparateur: ${cat.classified}/${cat.total} produits classés`);
						// Rattrapage IA : les produits de CE flux restés sans catégorie après les
						// mots-clés partent en lots à Gemini (catégorie + couleur). Borné, non
						// bloquant, no-op sans GEMINI_API_KEY (le backfill du stock passe par
						// POST /internal/comparator/ai-enrich).
						try {
							const { runAiEnrichment } = require('../domains/comparator/ai-categorization');
							const ai = await runAiEnrichment(prisma, { groupIds: gidRows.map((r) => r.groupid), limit: 100 });
							if (!ai.skipped) console.log(`🤖 Enrichissement IA comparateur: ${ai.categorized} catégorisés, ${ai.colored} couleurs (${ai.processed} candidats, ${ai.failedBatches} lot(s) en échec)`);
						} catch (aiErr) {
							console.warn('⚠️  Enrichissement IA comparateur échoué:', aiErr.message);
						}
					} else {
						// Gating AWIN : source non approuvée (pending/rejected/revoked) → offres masquées.
						const { detachFeed } = require('../domains/comparator/matching');
						const det = await detachFeed(prisma, feed.id);
						console.log(`⛔ Source comparateur non approuvée (${meta.approvalstatus}) — ${det.detached} groupe(s) rafraîchi(s), offres masquées`);
					}

					// Historique de prix : fige le prix le plus bas par produit/pays pour aujourd'hui (UPSERT idempotent).
					const { snapshotGroupPrices } = require('../domains/comparator/price-history');
					const snap = await snapshotGroupPrices(prisma, comparatorAccountId);
					console.log(`📈 Historique prix comparateur: ${snap.rows} produits snapshotés (${snap.capturedOn})`);
				}
			}
		} catch (matchErr) {
			console.warn('⚠️  Matching comparateur après ingestion échoué:', matchErr.message);
			// Ne pas faire échouer l'ingestion si le matching échoue.
		}

		// Message explicite si tout a été ignoré
		if (totalInserted + totalUpdated === 0 && totalSkipped > 0 && !diagnostic.skipReasonMessage) {
			diagnostic.skipReason = 'all_skipped';
			diagnostic.skipReasonMessage = 'Toutes les lignes ont été ignorées (doublons ou règles métier). Vérifiez le mapping et qu\'au moins une colonne Titre, SKU ou URL est renseignée.';
		}
		if (totalFetched === 0) {
			diagnostic.skipReason = 'empty_or_invalid';
			diagnostic.skipReasonMessage = 'Le fichier est vide ou n\'a pas de ligne d\'en-têtes valide. Utilisez un CSV/TSV avec une première ligne contenant les noms des colonnes (ex: Title, ID, Link, Price).';
		}

		return {
			runId: run.id,
			totalFetched,
			totalInserted,
			totalUpdated,
			totalSkipped,
			totalUnchanged,
			totalArchived: reconciliation.archived,
			totalReactivated: reconciliation.reactivated,
			reconciliationStatus: reconciliation.status,
			reconciliationMessage: reconciliation.message,
			diagnostic,
		};
	} catch (e) {
		await prisma.$executeRawUnsafe(`
			UPDATE "IngestionRun"
			SET status = $1::text, finishedat = $2::timestamptz, errormessage = $3::text
			WHERE id = $4::text
		`, 'FAILED', new Date().toISOString(), (e?.message || String(e)).substring(0, 1000), run.id);
		throw e;
	}
}
