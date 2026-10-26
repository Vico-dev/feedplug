const { randomUUID } = require('node:crypto');
const { buildItemSnapshot, createRevision } = require('./revisions');
const { mergeOptimizedContent, getOptimizedContentForPlatform } = require('../utils/platform-content');

// Keep the platform version, catalogue fields and audit record in one commit.
async function applyProductOptimization(prisma, itemId, { platform, content, destination = null, applyToProduct = false, imageUrl }) {
  if (imageUrl !== undefined && (typeof imageUrl !== 'string' || !/^https?:\/\//i.test(imageUrl))) {
    throw Object.assign(new Error('Adresse du visuel invalide.'), { statusCode: 400 });
  }
  if (imageUrl !== undefined && !applyToProduct) {
    throw Object.assign(new Error('La sauvegarde du visuel nécessite une application à la fiche globale.'), { statusCode: 400 });
  }
  if (destination && (applyToProduct || imageUrl !== undefined)) {
    throw Object.assign(new Error('Une version de destination ne peut pas modifier la fiche globale.'), { statusCode: 400 });
  }
  return prisma.$transaction(async tx => {
    const [row] = await tx.$queryRawUnsafe('SELECT * FROM "FeedItem" WHERE id = $1::text FOR UPDATE', itemId);
    if (!row) throw Object.assign(new Error('Item non trouvé'), { statusCode: 404 });
    const cf = typeof row.customfields === 'string' ? JSON.parse(row.customfields) : row.customfields || {};
    const snapshot = buildItemSnapshot({ ...row, customfields: cf });
    const scope = destination ? { destinationId: destination.id, marketCode: destination.marketCode, localeCode: destination.localeCode } : {};
    const before = getOptimizedContentForPlatform({ ...row, customfields: cf }, platform, scope);
    const nextCf = mergeOptimizedContent(cf, platform, content, scope);
    let nextTitle = row.title, nextDescription = row.descriptiontext, nextImage = row.imageurl;
    if (applyToProduct) {
      if (content.title !== undefined) nextTitle = content.title || row.title;
      if (content.description !== undefined) nextDescription = content.description;
      if (imageUrl) {
        const previous = row.imageurl;
        if (previous && previous !== imageUrl) {
          const additional = nextCf.additional_image_link;
          const links = Array.isArray(additional) ? additional : typeof additional === 'string' ? additional.split(',').map(v => v.trim()).filter(Boolean) : [];
          nextCf.additional_image_link = [...new Set([...links, previous])].join(',');
          nextCf._visualOriginalImage = nextCf._visualOriginalImage || previous;
        }
        const urls = nextCf._lifestyleImageUrls || {};
        const channel = platform === 'gmc' ? 'gmc' : platform === 'meta' ? 'facebook' : 'global';
        nextCf._lifestyleImageUrls = { ...urls, global: channel === 'global' ? imageUrl : urls.global || imageUrl, [channel]: imageUrl };
        nextImage = imageUrl;
      }
    }
    const changes = Object.entries(content).filter(([key, value]) => JSON.stringify(before[key]) !== JSON.stringify(value))
      .map(([field, after]) => ({ field, before: before[field], after, scope: 'diffusion' }));
    if (applyToProduct) {
      for (const [field, oldValue, newValue] of [['title', row.title, nextTitle], ['description', row.descriptiontext, nextDescription], ['imageUrl', row.imageurl, nextImage]]) {
        if (oldValue !== newValue) changes.push({ field, before: oldValue ?? null, after: newValue ?? null, scope: 'catalogue' });
      }
    }
    if (changes.length) {
      nextCf._aiHistory = [...(Array.isArray(cf._aiHistory) ? cf._aiHistory : []), {
        id: randomUUID(), appliedAt: new Date().toISOString(), platform, destinationId: destination?.id || null, changes,
      }].slice(-30);
    }
    const revisionId = await createRevision(tx, itemId, snapshot, 'manual');
    if (!revisionId) throw new Error('Historique indisponible : aucune modification enregistrée.');
    await tx.$executeRawUnsafe('UPDATE "FeedItem" SET customfields = $1::jsonb, title = $2, descriptiontext = $3, imageurl = $4, updatedat = NOW() WHERE id = $5::text', JSON.stringify(nextCf), nextTitle, nextDescription, nextImage, itemId);
    return { revisionId };
  });
}
module.exports = { applyProductOptimization };
