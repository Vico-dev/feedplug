'use strict';

const PAGE_SIZE = 250;

// Use published catalog fields rather than raw provider data or credentials.
async function* streamAccountExport(prisma, accountId, accountExport) {
  yield JSON.stringify(accountExport).slice(0, -1) + ',"catalog":[';
  let separator = '';
  for (const feed of accountExport.feeds) {
    let lastId;
    for (;;) {
      const products = await prisma.feedItem.findMany({
        where: { feedId: feed.id, feed: { accountId }, ...(lastId && { id: { gt: lastId } }) },
        orderBy: { id: 'asc' },
        take: PAGE_SIZE,
        select: {
          id: true,
          feedId: true,
          originId: true,
          title: true,
          descriptionText: true,
          url: true,
          imageUrl: true,
          brand: true,
          sku: true,
          price: true,
          currency: true,
          inventory: true,
          gtin: true,
          mpn: true,
          condition: true,
          sourceActive: true,
        },
      });
      if (!products.length) break;
      yield separator + JSON.stringify(products).slice(1, -1);
      separator = ',';
      lastId = products[products.length - 1].id;
      if (products.length < PAGE_SIZE) break;
    }
  }
  yield ']}';
}

module.exports = { streamAccountExport };
