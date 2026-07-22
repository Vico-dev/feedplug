const test = require('node:test');
const assert = require('node:assert/strict');

// reconcileFeed PAR LOTS (perf ×10+) — tests sans DB :
//   - réplique pg_trgm en mémoire (trigramsOf / trigramSimilarity / TitleTrigramIndex),
//     la parité numérique avec similarity() SQL est vérifiée par ailleurs en intégration ;
//   - cascade gtin -> mpn_brand -> fuzzy_title -> seed résolue en mémoire, y compris
//     la visibilité DANS LE RUN (une offre matche les groupes créés par les précédentes) ;
//   - nombre de requêtes BORNÉ (préchargements + flushes par lots), plus aucune
//     requête par offre (ni fuzzy SQL, ni refresh d'agrégats unitaire).

const {
  trigramsOf,
  trigramSimilarity,
  TitleTrigramIndex,
  reconcileFeed,
  FUZZY_SIM_THRESHOLD,
} = require('../../domains/comparator/matching');

// ---------------------------------------------------------------------------
// Helpers purs
// ---------------------------------------------------------------------------

test('trigramsOf réplique show_trgm : padding 2 espaces devant, 1 derrière, par mot, dédupliqué', () => {
  // show_trgm('abc') = {"  a"," ab","abc","bc "}
  assert.deepEqual(Array.from(trigramsOf('abc')).sort(), ['  a', ' ab', 'abc', 'bc '].sort());
  // show_trgm('a b') = {"  a"," a ","  b"," b "}
  assert.deepEqual(Array.from(trigramsOf('a b')).sort(), ['  a', ' a ', '  b', ' b '].sort());
  // Mots dupliqués => trigrammes dédupliqués (sémantique ensembliste de pg_trgm).
  assert.deepEqual(Array.from(trigramsOf('abc abc')).sort(), Array.from(trigramsOf('abc')).sort());
  assert.equal(trigramsOf('').size, 0);
  assert.equal(trigramsOf(null).size, 0);
});

test('trigramSimilarity = |∩| / |∪| (formule pg_trgm)', () => {
  const a = trigramsOf('ecran pc 27');
  assert.equal(trigramSimilarity(a, trigramsOf('ecran pc 27')), 1, 'identiques -> 1');
  assert.equal(trigramSimilarity(a, trigramsOf('zzzz')), 0, 'disjoints -> 0');
  // Valeur exacte calculable à la main : 'abc' vs 'abd'.
  // A = {'  a',' ab','abc','bc '}, B = {'  a',' ab','abd','bd '} -> ∩=2, ∪=6 -> 1/3.
  assert.equal(trigramSimilarity(trigramsOf('abc'), trigramsOf('abd')), 2 / 6);
  assert.equal(trigramSimilarity(trigramsOf(''), a), 0, 'vide -> 0');
});

test('TitleTrigramIndex : meilleur candidat au-dessus du seuil, filtre par marque', () => {
  const idx = new TitleTrigramIndex();
  idx.add('g1', 'cafetiere expresso automatique 1500w', 'brewly');
  idx.add('g2', 'grille pain inox 2 fentes', 'brewly');
  idx.add('g3', 'cafetiere expresso automatique 1500w', 'autre');

  // Même marque, titre identique -> g1 (pas g3, marque différente).
  assert.equal(idx.search('cafetiere expresso automatique 1500w', 'brewly', FUZZY_SIM_THRESHOLD), 'g1');
  // Marque inconnue -> aucun candidat de cette marque.
  assert.equal(idx.search('cafetiere expresso automatique 1500w', 'inconnue', FUZZY_SIM_THRESHOLD), null);
  // Sans marque (null) -> tous les candidats sont éligibles (sémantique $3 IS NULL du SQL).
  assert.ok(['g1', 'g3'].includes(idx.search('cafetiere expresso automatique 1500w', null, FUZZY_SIM_THRESHOLD)));
  // Titre trop éloigné -> null.
  assert.equal(idx.search('perceuse sans fil 18v', 'brewly', FUZZY_SIM_THRESHOLD), null);
  // Le buffer de comptage se remet à zéro entre les recherches.
  assert.equal(idx.search('cafetiere expresso automatique 1500w', 'brewly', FUZZY_SIM_THRESHOLD), 'g1');
});

// ---------------------------------------------------------------------------
// Stub Prisma pour reconcileFeed : routes les requêtes par motif SQL et
// journalise groupes créés / attaches / refreshes.
// ---------------------------------------------------------------------------

function createMatchingPrismaStub(items, opts = {}) {
  const state = {
    queries: [],           // toutes les SQL vues
    groupInserts: [],      // lignes ProductGroup créées [{id, gtin, brandnorm}]
    attaches: [],          // [{itemId, groupId, strategy, confidence}]
    refreshCalls: 0,       // requêtes d'agrégats (set-based)
    perOfferQueries: 0,    // requêtes "unitaires" interdites (fuzzy SQL, refresh par groupe)
  };
  const GROUP_COLS = 9; // GROUP_INSERT_COLUMNS de matching.js
  function recordGroups(args) {
    const out = [];
    for (let o = 0; o < args.length; o += GROUP_COLS) {
      out.push({ id: args[o], gtin: args[o + 2], brandnorm: args[o + 6] });
    }
    return out;
  }
  const stub = {
    state,
    async $queryRawUnsafe(sql, ...args) {
      const s = String(sql);
      state.queries.push(s);
      if (/FROM "FeedItem"\s+WHERE feedid = \$1::text\s+ORDER BY updatedat/.test(s)) return items;
      if (/ComparatorAttributeAlias/.test(s)) return opts.aliasRows || [];
      if (/FROM "ProductGroup" WHERE accountid = \$1::text AND gtin IS NOT NULL/.test(s)) return opts.gtinRows || [];
      if (/min\(fi\.groupid\)/.test(s)) return opts.mpnRows || [];
      if (/gtin IS NULL AND normtitle IS NOT NULL/.test(s)) return opts.fuzzyRows || [];
      if (/INSERT INTO "ProductGroup"/.test(s) && /ON CONFLICT \(accountid, gtin\)/.test(s)) {
        const groups = recordGroups(args);
        state.groupInserts.push(...groups);
        // Simule le RETURNING : id réservé, sauf remap forcé par le test.
        return groups.map((g) => ({ id: (opts.gtinRemap && opts.gtinRemap[g.gtin]) || g.id, gtin: g.gtin }));
      }
      if (/similarity\(/.test(s)) state.perOfferQueries++;
      return [];
    },
    async $executeRawUnsafe(sql, ...args) {
      const s = String(sql);
      state.queries.push(s);
      if (/INSERT INTO "ProductGroup"/.test(s)) {
        state.groupInserts.push(...recordGroups(args));
        return args.length / GROUP_COLS;
      }
      if (/SET groupid = v\.groupid/.test(s)) {
        for (let o = 0; o < args.length; o += 4) {
          state.attaches.push({ itemId: args[o], groupId: args[o + 1], strategy: args[o + 2], confidence: args[o + 3] });
        }
        return args.length / 4;
      }
      if (/= ANY\(\$1::text\[\]\)/.test(s)) { state.refreshCalls++; return 1; }
      if (/WHERE pg\.id = \$1::text|groupid = \$1::text$/.test(s)) state.perOfferQueries++;
      return 1;
    },
  };
  return stub;
}

function offer(id, over = {}) {
  return {
    id, originid: id, title: null, brand: null, gtin: null, mpn: null,
    imageurl: null, price: 10, currency: 'EUR', ...over,
  };
}

test('reconcileFeed (lots) : cascade complète en mémoire, visibilité intra-run', async () => {
  const items = [
    // 1+2 : même GTIN -> un seul groupe créé, les deux offres attachées dessus.
    offer('i1', { title: 'Casque Audio X', brand: 'Acme', gtin: '5452000012345' }),
    offer('i2', { title: 'Headphones X', brand: 'Acme', gtin: '05452000012345' }), // même GTIN normalisé
    // 3+4 : même MPN + marque, titres différents -> seed puis mpn_brand.
    offer('i3', { title: 'Perceuse modele A bleu', brand: 'ToolCo', mpn: 'TC-PRC-77' }),
    offer('i4', { title: 'Visseuse pack pro noir', brand: 'ToolCo', mpn: 'TC-PRC-77' }),
    // 5+6 : titres quasi identiques, même marque -> seed puis fuzzy_title.
    offer('i5', { title: 'Cafetiere Expresso Automatique 1500W', brand: 'Brewly' }),
    offer('i6', { title: 'Cafetière Expresso Automatique 1500W', brand: 'Brewly' }),
    // 7 : rien ne matche -> seed.
    offer('i7', { title: 'Produit Unique Sans Rapport ZZZ' }),
  ];
  const prisma = createMatchingPrismaStub(items);
  const res = await reconcileFeed(prisma, 'feed1', 'acct');

  assert.equal(res.total, 7);
  assert.equal(res.matched, 7);
  const byItem = Object.fromEntries(prisma.state.attaches.map((a) => [a.itemId, a]));

  assert.equal(byItem.i1.strategy, 'gtin');
  assert.equal(byItem.i2.strategy, 'gtin');
  assert.equal(byItem.i1.groupId, byItem.i2.groupId, 'même GTIN -> même groupe');

  assert.equal(byItem.i3.strategy, 'seed');
  assert.equal(byItem.i4.strategy, 'mpn_brand', 'la 2e offre voit la 1re attachée (index MPN incrémental)');
  assert.equal(byItem.i3.groupId, byItem.i4.groupId);

  assert.equal(byItem.i5.strategy, 'seed');
  assert.equal(byItem.i6.strategy, 'fuzzy_title', 'la 2e offre matche le seed du run (index trigramme incrémental)');
  assert.equal(byItem.i5.groupId, byItem.i6.groupId);

  assert.equal(byItem.i7.strategy, 'seed');

  // Un seul groupe GTIN créé pour i1+i2 (dédup en mémoire avant flush).
  const gtinGroups = prisma.state.groupInserts.filter((g) => g.gtin != null);
  assert.equal(gtinGroups.length, 1);
  assert.equal(gtinGroups[0].gtin, '05452000012345', 'GTIN aligné sur 14');
});

test('reconcileFeed (lots) : nombre de requêtes borné, aucune requête par offre', async () => {
  const items = [];
  for (let i = 0; i < 1200; i++) {
    items.push(offer('it-' + i, { title: `Produit tres specifique numero ${i} variante ${i * 7}`, brand: 'MarqueX' }));
  }
  const prisma = createMatchingPrismaStub(items);
  const res = await reconcileFeed(prisma, 'feed1', 'acct');

  assert.equal(res.matched, 1200);
  assert.equal(prisma.state.perOfferQueries, 0, 'aucune requête unitaire (fuzzy SQL ou refresh par groupe)');
  // 1 items + 1 alias + 3 préchargements + 3 cycles de flush (1200/500) × ~2 + 4 refresh set-based.
  assert.ok(prisma.state.queries.length < 25,
    `requêtes bornées par les lots, pas par le volume (vu : ${prisma.state.queries.length})`);
  // Les agrégats sont bien recalculés en set-based.
  assert.ok(prisma.state.refreshCalls >= 3, 'refresh agrégats set-based exécuté');
});

test('reconcileFeed (lots) : course ON CONFLICT gtin -> attaches remappées sur l\'id réel', async () => {
  const items = [offer('i1', { title: 'Souris Sans Fil', brand: 'Logi', gtin: '4006381333931' })];
  const prisma = createMatchingPrismaStub(items, {
    // Une autre instance a créé le groupe entre le préchargement et le flush :
    // le RETURNING renvoie SON id, pas l'id réservé localement.
    gtinRemap: { '04006381333931': 'group-gagnant' },
  });
  await reconcileFeed(prisma, 'feed1', 'acct');
  assert.equal(prisma.state.attaches.length, 1);
  assert.equal(prisma.state.attaches[0].groupId, 'group-gagnant', 'l\'offre est rattachée à l\'id réel retourné par ON CONFLICT');
});

test('reconcileFeed (lots) : les index préchargés évitent toute création en doublon', async () => {
  const items = [
    offer('i1', { title: 'Casque Audio X', brand: 'Acme', gtin: '5452000012345' }),
    offer('i2', { title: 'Perceuse pro', brand: 'ToolCo', mpn: 'TC-1' }),
    offer('i3', { title: 'Cafetiere Expresso Automatique 1500W', brand: 'Brewly' }),
  ];
  const prisma = createMatchingPrismaStub(items, {
    gtinRows: [{ id: 'g-gtin', gtin: '05452000012345', brandnorm: 'acme' }],
    mpnRows: [{ mpn: 'tc-1', brandnorm: 'toolco', groupid: 'g-mpn' }],
    fuzzyRows: [{ id: 'g-fuzzy', normtitle: 'cafetiere expresso automatique 1500w', brandnorm: 'brewly' }],
  });
  const res = await reconcileFeed(prisma, 'feed1', 'acct');

  assert.equal(res.matched, 3);
  assert.equal(prisma.state.groupInserts.length, 0, 'aucun groupe créé : tout matche l\'existant');
  const byItem = Object.fromEntries(prisma.state.attaches.map((a) => [a.itemId, a]));
  assert.equal(byItem.i1.groupId, 'g-gtin');
  assert.equal(byItem.i2.groupId, 'g-mpn');
  assert.equal(byItem.i3.groupId, 'g-fuzzy');
});
