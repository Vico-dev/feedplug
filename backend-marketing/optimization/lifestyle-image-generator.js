/**
 * 🖼️ Génération d'images "mise en situation" (lifestyle)
 *
 * Supports :
 * - vertex + Gemini : Vertex AI Gemini 2.5 Flash Image (image + texte → image)
 * - Les anciens choix Imagen sont migrés vers Gemini Image (modèles retirés).
 * - fal : Fal.ai Bria Product Shot (clé FAL_KEY)
 *
 * Variable d'environnement : LIFESTYLE_IMAGE_PROVIDER=vertex|fal (défaut: vertex)
 */

const crypto = require('crypto');
const { Storage } = require('@google-cloud/storage');
const { safeFetch } = require('../lib/safe-url');

/** Ids des modèles Imagen (edit = remplacement de fond). Génération texte→image = autre API. */
const IMAGEN_EDIT_MODEL = 'imagen-3.0-capability-001';
const DEFAULT_IMAGE_MODEL = 'gemini-2.5-flash-image';
const LEGACY_IMAGE_MODELS = new Set([
  IMAGEN_EDIT_MODEL, 'imagen-3.0-capability-002', 'imagen-4.0-capability',
  'gemini-2.5-flash-preview-05-20',
]);

function resolveImageModel(model) {
  const requested = String(model || DEFAULT_IMAGE_MODEL).trim().toLowerCase();
  return LEGACY_IMAGE_MODELS.has(requested) || !requested ? DEFAULT_IMAGE_MODEL : requested;
}

const storage = new Storage();
const bucketName = process.env.GOOGLE_CLOUD_STORAGE_BUCKET || 'feedplug-uploads';

// A4 — Cache de génération d'images. TTL long : une même source + scène +
// modèle + mannequin + ratio donne le même rendu, inutile de repayer Vertex.
const IMAGE_CACHE_TTL_DAYS = Number(process.env.IMAGE_CACHE_TTL_DAYS) || 90;

/**
 * Clé de cache déterministe d'une génération d'image.
 * sha256(imageSourceHash + scene + model + mannequin + ratio).
 * @param {{ imageSourceHash:string, sceneDescription:string, model?:string, mannequin?:string, ratio?:string }} parts
 * @returns {string} hex sha256
 */
function buildImageCacheKey({ imageSourceHash, sceneDescription, model, mannequin, ratio }) {
  const payload = [
    'product-photo-v2-no-overlays', // Invalidate images generated with the old caption-prone prompt.
    String(imageSourceHash || ''),
    String(sceneDescription || ''),
    String(model || ''),
    String(mannequin || 'none'),
    String(ratio || 'default'),
  ].join('|');
  return crypto.createHash('sha256').update(payload).digest('hex');
}

/** Hash sha256 d'un buffer/base64 d'image source (composant de la clé de cache). */
function hashImageSource(base64) {
  return crypto.createHash('sha256').update(String(base64 || '')).digest('hex');
}

/**
 * Lookup cache image : renvoie { url, contentType } si une entrée non expirée
 * existe pour la clé, sinon null. Tolérant : toute erreur DB → null (on
 * régénère plutôt que de planter).
 */
async function getCachedImage(prisma, cacheKey) {
  if (!prisma || !cacheKey) return null;
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT url, mimetype, expiresat FROM "ImageCache" WHERE cachekey = $1::text LIMIT 1`,
      cacheKey
    );
    const row = rows?.[0];
    if (!row) return null;
    if (row.expiresat && new Date(row.expiresat) <= new Date()) {
      // Entrée expirée : on la supprime et on régénère.
      try {
        await prisma.$executeRawUnsafe(`DELETE FROM "ImageCache" WHERE cachekey = $1::text`, cacheKey);
      } catch (_) {}
      return null;
    }
    return { url: row.url, contentType: row.mimetype || 'image/png' };
  } catch (e) {
    console.warn('getCachedImage error:', e?.message);
    return null;
  }
}

/** Écrit (upsert) une entrée de cache image. Best-effort. */
async function setCachedImage(prisma, cacheKey, url, mimeType, accountId = null) {
  if (!prisma || !cacheKey || !url) return;
  try {
    const expires = new Date();
    expires.setDate(expires.getDate() + IMAGE_CACHE_TTL_DAYS);
    await prisma.$executeRawUnsafe(
      `INSERT INTO "ImageCache" (cachekey, accountid, url, mimetype, expiresat, createdat)
       VALUES ($1::text, $2::text, $3::text, $4::text, $5::timestamptz, NOW())
       ON CONFLICT (cachekey) DO UPDATE SET
         url = EXCLUDED.url,
         mimetype = EXCLUDED.mimetype,
         expiresat = EXCLUDED.expiresat`,
      cacheKey, accountId, url, mimeType || 'image/png', expires.toISOString()
    );
  } catch (e) {
    console.warn('setCachedImage error:', e?.message);
  }
}

/** Scènes prédéfinies (prompts en anglais) */
const PRESET_SCENES = {
  city: 'a real quiet city street, natural daylight and restrained urban background',
  nature: 'a natural countryside setting with soft daylight and believable scale',
  equestrian: 'a clean equestrian stable or arena, realistic daylight and no additional products',
  custom: 'Use the user supplied setting; if unspecified use a simple neutral studio background',
  living_room: 'a real modern living room with daylight from a window, believable scale, subtle styling, editorial ecommerce photography',
  outdoor: 'a real outdoor terrace or garden in soft daylight, believable perspective, natural shadows, premium ecommerce photography',
  kitchen: 'a real home kitchen countertop with daylight, product placed where it would naturally be used, subtle props only if relevant',
  bathroom: 'a bright modern bathroom with realistic materials, clean styling, natural reflections and soft daylight',
  desk: 'a real desk setup with natural perspective, soft daylight, restrained props, premium ecommerce hero shot',
  neutral: 'a premium studio background with realistic contact shadows, soft gradients and clean product photography lighting',
  studio_shadow: 'a premium editorial photo studio with soft controlled shadows, realistic light falloff, elegant background gradients and luxury ecommerce styling',
  on_model_studio: 'a clean fashion studio shot with a model wearing the product naturally, realistic fabric drape, correct garment proportions, premium ecommerce photography',
  flat_lay_editorial: 'a top-down flat lay editorial composition on a refined neutral surface, realistic scale, soft light, minimal styling and premium product focus',
  folded_stack: 'a clean folded textile stack or neatly presented garment arrangement on a premium studio surface, realistic folds, soft shadows and catalogue-ready styling',
  technical_clean: 'a clean technical catalogue shot on a neutral background, front-facing, highly legible, realistic materials, no decorative props, suitable for industrial or utility products',
  in_hand_macro: 'a realistic close-up product shot held naturally in hand, sharp details, controlled studio light, premium macro ecommerce photography',
};

// ---------- Fal (Bria) ----------
let falClient = null;

function getFal() {
  if (falClient) return falClient;
  try {
    const client = require('@fal-ai/client');
    const fal = client.fal || client;
    if (process.env.FAL_KEY) {
      fal.config({ credentials: process.env.FAL_KEY });
    }
    falClient = fal;
    return falClient;
  } catch (e) {
    throw new Error('@fal-ai/client non installé. Exécuter: npm install @fal-ai/client');
  }
}

async function generateLifestyleImageFal(productImageUrl, sceneDescription, options = {}) {
  if (!process.env.FAL_KEY) {
    throw new Error('FAL_KEY manquant. Utilisez Vertex (LIFESTYLE_IMAGE_PROVIDER=vertex) ou définissez FAL_KEY.');
  }
  const fal = getFal();
  const placement = options.placement || 'bottom_center';
  const numResults = options.numResults ?? 1;

  const result = await fal.subscribe('fal-ai/bria/product-shot', {
    input: {
      image_url: productImageUrl,
      scene_description: sceneDescription,
      placement_type: 'manual_placement',
      manual_placement_selection: placement,
      num_results: numResults,
      fast: options.fast !== false,
      shot_size: [1000, 1000],
    },
    logs: false,
  });

  const images = result.data?.images;
  if (!images?.length) {
    throw new Error('Aucune image retournée par Bria Product Shot');
  }
  const first = images[0];
  return { url: first.url, contentType: first.content_type };
}

// ---------- Vertex (Gemini / Nano Banana) ----------
let vertexClient = null;

function getVertexClient() {
  if (vertexClient) return vertexClient;
  try {
    const { GoogleGenAI } = require('@google/genai');
    const projectId = process.env.GOOGLE_CLOUD_PROJECT || process.env.GCP_PROJECT || 'feedplug-prod';
    // Pour la génération d'images (Nano Banana), la doc Vertex recommande "global" ou us-central1
    const location = process.env.GOOGLE_CLOUD_LOCATION_IMAGE || process.env.GOOGLE_CLOUD_LOCATION || 'global';
    vertexClient = new GoogleGenAI({
      vertexai: true,
      project: projectId,
      location,
    });
    return vertexClient;
  } catch (e) {
    throw new Error('@google/genai non installé ou Vertex AI non configuré: ' + e.message);
  }
}

/**
 * Télécharge une image depuis une URL avec en-têtes anti-403 (Referer, User-Agent).
 * Utilisable partout où on doit récupérer une image produit (lifestyle, proxy, etc.).
 * @param {string} url - URL de l'image
 * @param {{ refererOrigin?: string }} options - refererOrigin = origine de la page produit (ex. https://www.boutique.fr) pour contourner l'anti-hotlink
 */
async function downloadImageAsBase64(url, options = {}) {
  let referer = options.refererOrigin;
  if (!referer) {
    try {
      referer = new URL(url).origin;
    } catch {
      referer = null;
    }
  }
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
    'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
    'Sec-Fetch-Dest': 'image',
    'Sec-Fetch-Site': referer ? 'same-site' : 'cross-site',
  };
  if (referer) {
    headers['Referer'] = referer.endsWith('/') ? referer : referer + '/';
    headers['Origin'] = referer.endsWith('/') ? referer.slice(0, -1) : referer;
  }
  // safeFetch : garde anti-SSRF (schéma http/https, rejet des IP internes,
  // redirections revalidées saut par saut).
  const response = await safeFetch(url, { headers });
  if (!response.ok) {
    throw new Error(`Image inaccessible (${response.status}). Vérifiez que l'URL est publique ou que le serveur autorise les téléchargements.`);
  }
  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const contentType = response.headers.get('content-type') || 'image/jpeg';
  const base64 = buffer.toString('base64');
  return { base64, mimeType: contentType.split(';')[0].trim() };
}

async function uploadGeneratedImageToGCS(imageBuffer, mimeType = 'image/png') {
  const ext = mimeType.includes('png') ? 'png' : 'jpg';
  const name = `lifestyle/${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  const bucket = storage.bucket(bucketName);
  const file = bucket.file(name);
  await file.save(imageBuffer, {
    metadata: { contentType: mimeType, cacheControl: 'public, max-age=31536000' },
    resumable: false,
  });
  // makePublic() obligatoire pour que l'URL https://storage.googleapis.com/...
  // soit accessible sans signature. Sans ça, le PDF d'audit récupère un 403
  // et l'image après ne s'affiche pas (cas observé sur audit 646fadf2 le
  // 12 juin 2026). Catch silencieux : si le bucket est passé en uniform
  // bucket-level access plus tard, makePublic throw et c'est le bucket IAM
  // qui gère la visibilité — on laisse l'upload réussir quand même.
  try {
    await file.makePublic();
  } catch (aclErr) {
    console.warn('makePublic ignoré (bucket uniform access ?):', aclErr.message);
  }
  return `https://storage.googleapis.com/${bucketName}/${name}`;
}

/**
 * Résout l'image produit : soit téléchargement depuis URL (avec Referer si fourni), soit base64 fourni.
 * @param {string} [productImageUrl] - URL de l'image (ignoré si imageData fourni)
 * @param {{ base64: string, mimeType: string }} [imageData] - Image déjà en base64 (contourne les 403 CDN)
 * @param {{ refererOrigin?: string }} [fetchOptions] - refererOrigin = origine page produit pour contourner anti-hotlink
 */
async function resolveProductImage(productImageUrl, imageData, fetchOptions = {}) {
  if (imageData?.base64) {
    return { base64: imageData.base64, mimeType: imageData.mimeType || 'image/jpeg' };
  }
  if (!productImageUrl) {
    throw new Error('imageUrl ou imageBase64 requis');
  }
  return downloadImageAsBase64(productImageUrl, fetchOptions);
}

function buildProductContextBlock(productContext, productDescription) {
  if (!productContext && !productDescription) return '';
  const parts = [];
  if (productContext) parts.push(`Product identification metadata, for understanding only; never render these words in the image: ${productContext}.`);
  if (productDescription) parts.push(`Context (helps you understand the product; do not alter the pack): ${productDescription}`);
  return parts.length ? `\n\n${parts.join(' ')}\n` : '';
}

function buildRealismRules(sceneDescription) {
  return `Scene to generate: ${sceneDescription}.

Realism rules:
- Show one single physical product hero shot, not multiple copies.
- Do not add captions, titles, text overlays, banners, borders, watermarks or promotional graphics. Preserve only text and logos physically visible on the source product; never print product metadata onto the image or garment.
- Do not add packaging, boxes, manuals, accessories or extra products unless they are clearly part of the original item.
- Keep the product proportions, materials, colors and finishes realistic.
- Follow the requested presentation: worn, mannequin, hanger or flat lay. Only place the product on a surface when appropriate for that presentation.
- Soft textiles must obey gravity: natural fabric drape and folds, never rigid, inflated or standing unsupported. Do not drape clothing on a chair unless explicitly requested.
- Match perspective, scale and lighting consistently with the environment.
- Avoid CGI look, surreal styling, floating objects, melted details or exaggerated blur.
- Keep the final result suitable for a premium ecommerce PDP image.`;
}

async function generateLifestyleImageVertex(productImageUrl, sceneDescription, imageData, fetchOptions = {}, vertexOptions = {}) {
  const { Modality } = require('@google/genai');
  const client = getVertexClient();
  const { base64, mimeType } = vertexOptions.backgroundOnly ? {} : await resolveProductImage(productImageUrl, imageData, fetchOptions);

  const productBlock = buildProductContextBlock(vertexOptions.productContext, vertexOptions.productDescription);
  const prompt = vertexOptions.backgroundOnly ? `Create an empty photographic background for an ecommerce campaign. No product, no text, no logo. Scene: ${sceneDescription}` : `You are a product photography assistant. I am providing an image of a product on a plain background. Generate a single new image that shows this exact same product placed in the following scene.
${productBlock}
Critical: Keep the product identical in every way: same shape, colors, and all details. Preserve any text, labels, logos, or branding on the product exactly as they appear in the source image—do not blur, distort, redraw, or alter any text or graphics on the product. Only the background and context around the product should change.
${buildRealismRules(sceneDescription)}

Output one image only, photorealistic, high quality.`;

  let response;
  const modelId = resolveImageModel(vertexOptions.model || process.env.LIFESTYLE_VERTEX_MODEL);
  try {
    response = await client.models.generateContent({
      model: modelId,
      contents: [
        {
          role: 'user',
          parts: [
            ...(base64 ? [{ inlineData: { mimeType, data: base64 } }] : []),
            ...(vertexOptions.backgroundImage ? [
              { text: 'This second image is the scene reference. Preserve its atmosphere and composition; place the product from the first image naturally in this scene.' },
              { inlineData: { mimeType: 'image/png', data: vertexOptions.backgroundImage } },
            ] : []),
            { text: prompt },
          ],
        },
      ],
      config: {
        httpOptions: { timeout: 120000 },
        responseModalities: [Modality.TEXT, Modality.IMAGE],
        candidateCount: 1,
      },
    });
  } catch (vertexErr) {
    const msg = vertexErr?.message || String(vertexErr);
    console.error('Vertex AI generateContent error:', msg, vertexErr?.status, vertexErr?.code);
    if (msg.includes('404') || msg.includes('NOT_FOUND')) {
      throw new Error('Le service de génération d’images est indisponible pour le moment. Contactez le support si le problème persiste.');
    }
    if (msg.includes('403') || msg.includes('PERMISSION_DENIED')) {
      throw new Error('Accès Vertex AI refusé. Vérifiez les permissions du compte de service Cloud Run.');
    }
    if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
      throw new Error('Quota Vertex AI dépassé. Réessayez plus tard.');
    }
    throw new Error(`Vertex AI : ${msg}`);
  }

  const parts = response?.candidates?.[0]?.content?.parts;
  if (!parts || !parts.length) {
    const blockReason = response?.candidates?.[0]?.finishReason || response?.promptFeedback?.blockReason;
    if (blockReason) {
      throw new Error(`Vertex a bloqué la génération (${blockReason}). Essayez une autre scène ou une image plus simple.`);
    }
    throw new Error('Vertex n\'a pas retourné d\'image. Réessayez ou utilisez un autre type de scène.');
  }

  let imageBuffer = null;
  let outMime = 'image/png';
  for (const part of parts) {
    if (part.inlineData && part.inlineData.data) {
      imageBuffer = Buffer.from(part.inlineData.data, 'base64');
      outMime = part.inlineData.mimeType || 'image/png';
      break;
    }
  }
  if (!imageBuffer) {
    throw new Error('Aucune image dans la réponse Vertex.');
  }

  const url = await uploadGeneratedImageToGCS(imageBuffer, outMime);
  return { url, contentType: outMime };
}

// Compatibilité avec les anciens appelants : Imagen edit a été retiré par Google.
async function generateLifestyleImageImagen(productImageUrl, sceneDescription, imageData, fetchOptions = {}, imagenOptions = {}) {
  return generateLifestyleImageVertex(productImageUrl, sceneDescription, imageData, fetchOptions, {
    ...imagenOptions,
    model: DEFAULT_IMAGE_MODEL,
  });
}

// ---------- Dispatcher ----------
/**
 * Génère une image lifestyle à partir d'une image produit.
 * Utilise Vertex (GCP) si LIFESTYLE_IMAGE_PROVIDER=vertex, sinon Fal (Bria).
 *
 * @param {string} [productImageUrl] - URL de l'image produit (optionnel si options.imageBase64 fourni)
 * @param {string} sceneDescription - Description de la scène (anglais)
 * @param {Object} options - Options : imageBase64, imageMimeType (contournent le téléchargement), placement, numResults pour Fal
 * @returns {Promise<{ url: string, contentType?: string }>}
 */
async function generateLifestyleImage(productImageUrl, sceneDescription, options = {}) {
  if (!sceneDescription) {
    throw new Error('sceneDescription est requis');
  }
  let imageData = options.imageBase64
    ? { base64: options.imageBase64, mimeType: options.imageMimeType || 'image/jpeg' }
    : null;
  if (!productImageUrl && !imageData?.base64) {
    throw new Error('imageUrl ou imageBase64 (dans options) requis');
  }

  const fetchOptions = options.refererOrigin ? { refererOrigin: options.refererOrigin } : {};
  const vertexOptions = {};
  if (options.productContext) vertexOptions.productContext = options.productContext;
  if (options.productDescription) vertexOptions.productDescription = options.productDescription;
  if (options.backgroundImage) vertexOptions.backgroundImage = options.backgroundImage;
  vertexOptions.model = resolveImageModel(options.model || process.env.LIFESTYLE_VERTEX_MODEL);
  const defaultProvider = (process.env.LIFESTYLE_IMAGE_PROVIDER || 'vertex').toLowerCase();
  const provider = (options.provider && String(options.provider).toLowerCase()) || defaultProvider;
  const modelId = vertexOptions.model;

  // A4 — Cache de génération d'images. On résout l'image source en base64
  // d'abord (pour pouvoir la hasher), on tente un hit cache, et on ne régénère
  // qu'en cas de miss. La clé inclut source + scène + modèle + mannequin + ratio.
  const prisma = options.prisma || null;
  let cacheKey = null;
  if (prisma) {
    try {
      if (!imageData?.base64) {
        imageData = await resolveProductImage(productImageUrl, null, fetchOptions);
        productImageUrl = null; // on a maintenant le base64, on évite un 2e download
      }
      const imageSourceHash = hashImageSource(imageData.base64);
      cacheKey = buildImageCacheKey({
        imageSourceHash,
        sceneDescription: JSON.stringify({ accountId: options.accountId || null, sceneDescription, background: options.backgroundImage ? hashImageSource(options.backgroundImage) : null, context: options.productContext || null, description: options.productDescription || null }),
        model: modelId,
        mannequin: options.mannequin || 'none',
        ratio: options.ratio || 'default',
      });
      const cached = await getCachedImage(prisma, cacheKey);
      if (cached?.url) {
        return { url: cached.url, contentType: cached.contentType, cached: true };
      }
    } catch (cacheErr) {
      // Échec de résolution/lookup : on continue sans cache (best-effort).
      console.warn('Image cache lookup ignoré:', cacheErr?.message);
      cacheKey = null;
    }
  }

  // Si on a résolu l'image pour le cache, on passe ce base64 aux providers.
  if (imageData?.base64) {
    options = { ...options, imageBase64: imageData.base64, imageMimeType: imageData.mimeType };
  }

  let result;
  if (provider === 'vertex') {
    result = await generateLifestyleImageVertex(productImageUrl, sceneDescription, imageData, fetchOptions, vertexOptions);
  } else if (imageData?.base64) {
    // Fal (désactivé si on utilise uniquement la suite Google)
    const buffer = Buffer.from(imageData.base64, 'base64');
    const tempUrl = await uploadGeneratedImageToGCS(buffer, imageData.mimeType);
    result = await generateLifestyleImageFal(tempUrl, sceneDescription, options);
  } else {
    result = await generateLifestyleImageFal(productImageUrl, sceneDescription, options);
  }

  // Écriture du cache après génération+upload réussis.
  if (prisma && cacheKey && result?.url) {
    await setCachedImage(prisma, cacheKey, result.url, result.contentType, options.accountId || null);
  }
  return result;
}

module.exports = {
  generateLifestyleImage,
  uploadGeneratedImageToGCS,
  generateLifestyleImageFal,
  generateLifestyleImageVertex,
  generateLifestyleImageImagen,
  downloadImageAsBase64,
  buildImageCacheKey,
  hashImageSource,
  getCachedImage,
  setCachedImage,
  IMAGE_CACHE_TTL_DAYS,
  PRESET_SCENES,
  IMAGEN_EDIT_MODEL,
  DEFAULT_IMAGE_MODEL,
  resolveImageModel,
};
