// Keep the dashboard's historical scoring formula. Read only the custom fields
// it uses, and seek by ID instead of rescanning an ever-growing OFFSET.
async function getDashboardAverageScore(prisma, accountId, { calculateTitleScore, calculateDescriptionScore }) {
  const batchSize = 2000;
  let cursor = null;
  let totalScore = 0;
  let totalCount = 0;
  while (true) {
    const items = await prisma.$queryRawUnsafe(`
      SELECT i.id, i.title, i.descriptiontext, i.imageurl, i.brand, i.gtin, i.mpn,
        jsonb_build_object(
          'brand', i.customfields->'brand', 'color', i.customfields->'color',
          'size', i.customfields->'size', 'material', i.customfields->'material',
          'gender', i.customfields->'gender', 'product_type', i.customfields->'product_type',
          'gtin', i.customfields->'gtin', 'mpn', i.customfields->'mpn',
          'google_product_category', i.customfields->'google_product_category'
        ) as customfields
      FROM "FeedItem" i JOIN "Feed" f ON i.feedid = f.id
      WHERE f.accountid = $1::text AND i.sourceactive = true
        AND ($2::text IS NULL OR i.id > $2::text)
      ORDER BY i.id ASC LIMIT $3::int
    `, accountId, cursor, batchSize);
    for (const item of items || []) {
      const titleScore = calculateTitleScore(item.title || '', item);
      const descScore = calculateDescriptionScore((item.descriptionText ?? item.descriptiontext) || '', item);
      const imageScore = (item.imageUrl ?? item.imageurl) ? 60 : 0;
      const cf = item.customfields && typeof item.customfields === 'object' ? item.customfields : {};
      let techScore = 0;
      if (item.gtin || cf.gtin) techScore += 30;
      if (item.mpn || cf.mpn) techScore += 20;
      if (cf.google_product_category) techScore += 30;
      if (item.brand) techScore += 20;
      totalScore += Math.round(titleScore * 0.30 + descScore * 0.25 + imageScore * 0.25 + techScore * 0.20);
      totalCount++;
    }
    if (!items || items.length < batchSize) break;
    cursor = items[items.length - 1].id;
  }
  return totalCount ? Math.round(totalScore / totalCount) : 0;
}

module.exports = { getDashboardAverageScore };
