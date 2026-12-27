/**
 * Auto-provisioning d'un Account FeedPlug à partir d'un install Shopify.
 *
 * Pour Built for Shopify : un merchant qui installe depuis l'App Store doit
 * pouvoir utiliser FeedPlug immédiatement, sans étape de signup séparée sur
 * feedplug.com. On crée donc Account + User + Credential + Source + Feed
 * automatiquement à la fin du flow OAuth.
 *
 * Gestion des collisions :
 *  - Un User Shopify existant est réutilisé si son providerid désigne la boutique attestée.
 *  - Une adresse déjà utilisée par un autre User entraîne un compte Shopify
 *    autonome, accessible via la session App Bridge.
 */

const crypto = require('crypto');
const { buildShopifyAdminGraphqlUrl } = require('./config');
const SHOPIFY_PROVIDER = 'shopify';
const DEFAULT_PLAN = 'STARTER';
const DEFAULT_TRIAL_DAYS = Number(process.env.SHOPIFY_PROVISION_TRIAL_DAYS || 14);

const SHOP_INFO_QUERY = `
  query shopProvisioning {
    shop {
      id
      name
      email
      myshopifyDomain
      contactEmail
      currencyCode
      primaryDomain { host }
      billingAddress {
        firstName
        lastName
      }
    }
  }
`;

async function fetchShopInfo({ shop, accessToken, fetchImpl = fetch }) {
  const endpoint = buildShopifyAdminGraphqlUrl(shop);
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': accessToken,
    },
    body: JSON.stringify({ query: SHOP_INFO_QUERY }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Shopify shop info HTTP ${response.status}: ${text}`);
  }
  const data = await response.json();
  if (data.errors && data.errors.length > 0) {
    throw new Error(`Shopify shop info errors: ${JSON.stringify(data.errors)}`);
  }
  return data.data?.shop || null;
}

/**
 * Crée ou retrouve un Account associé à une boutique Shopify.
 *
 * @param {object} opts
 * @param {object} opts.prisma                 Prisma client
 * @param {string} opts.shop                   ex: "demo.myshopify.com"
 * @param {string} opts.accessToken            OAuth access_token (Shopify)
 * @param {string} [opts.credentialId]         Si fourni, link la Credential à
 *                                             la Source/Feed créés
 * @param {Function} [opts.fetchImpl]          Pour les tests
 * @returns {Promise<{ provisioned: boolean, accountId?: string, userId?: string,
 *                     existing?: boolean, reason?: string, email?: string }>}
 */
async function provisionAccountFromShopify({
  prisma,
  shop,
  accessToken,
  credentialId,
  // 'SHOPIFY' (install App Store, facturé via Managed Pricing) par défaut ;
  // 'STRIPE' pour l'app connecteur (marchand venu de feedplug.com).
  billingProvider = 'SHOPIFY',
  fetchImpl,
  transaction,
}) {
  if (!prisma || !shop || !accessToken) {
    throw new Error('provisionAccountFromShopify: prisma/shop/accessToken requis');
  }

  const db = transaction || prisma;
  // 1) Si la Credential est déjà liée à un Account, ne rien faire.
  if (credentialId) {
    const existingLink = await db.$queryRawUnsafe(
      `
        SELECT s.accountid
        FROM "FeedSource" s
        JOIN "Credential" c ON c.id = s.credentialid AND c.accountid = s.accountid
        WHERE c.id = $1::text AND c.connector = 'SHOPIFY' AND c.secretjson->>'shop' = $2::text
          AND c.secretjson->>'auditId' IS NULL
        LIMIT 1
      `,
      credentialId, shop
    );
    if (existingLink && existingLink.length > 0 && existingLink[0].accountid) {
      return {
        provisioned: false,
        existing: true,
        accountId: existingLink[0].accountid,
        reason: 'already_linked',
      };
    }
  }

  // 2) Récupère les infos de la boutique.
  const shopInfo = await fetchShopInfo({ shop, accessToken, fetchImpl });
  if (!shopInfo) {
    throw new Error('Shopify shop info vide');
  }
  const email = (shopInfo.email || shopInfo.contactEmail || '').toLowerCase().trim();
  const shopName = shopInfo.name || shop.replace(/\.myshopify\.com$/, '');

  const provision = async (tx) => {
    // Deux retours OAuth pour la même boutique peuvent arriver en même temps.
    await lockShopifyInstallation(tx, billingProvider, shop);

    let linkedShop = null;
    if (credentialId) {
      [linkedShop] = await tx.$queryRawUnsafe(
        `SELECT s.accountid
         FROM "Credential" c
         JOIN "FeedSource" s ON s.credentialid = c.id AND s.accountid = c.accountid
         JOIN "Account" a ON a.id = s.accountid AND a.billing_provider = $3::text
         JOIN "Credential" incoming ON incoming.id = $1::text
         WHERE c.connector = 'SHOPIFY' AND c.secretjson->>'shop' = $2::text
           AND c.secretjson->>'auditId' IS NULL
           AND COALESCE(c.secretjson->>'appId', 'listed') = COALESCE(incoming.secretjson->>'appId', 'listed')
         ORDER BY c.createdat DESC LIMIT 1`,
        credentialId, shop, billingProvider
      );
    }
    if (linkedShop) {
      await linkCredentialInTransaction({ tx, accountId: linkedShop.accountid, credentialId, shop, shopName });
      return { provisioned: false, existing: true, accountId: linkedShop.accountid, reason: 'shopify_shop_exists' };
    }

    const [existing] = await tx.$queryRawUnsafe(
      `SELECT id, accountid, provider, providerid FROM "User"
       WHERE (provider = 'shopify' AND providerid = $2::text) OR email = $1::text
       ORDER BY (provider = 'shopify' AND providerid = $2::text) DESC NULLS LAST LIMIT 1`,
      email || null, shop
    );
    if (existing?.provider === SHOPIFY_PROVIDER && existing.providerid === shop) {
      if (credentialId) await linkCredentialInTransaction({ tx, accountId: existing.accountid, credentialId, shop, shopName });
      return {
        provisioned: false, existing: true, accountId: existing.accountid, userId: existing.id,
        email: email || null, reason: 'shopify_user_exists',
      };
    }

    // Une adresse déjà rattachée ne permet pas de fusionner les comptes.
    // L'administration embarquée reste accessible via la session de la boutique.
    const accountId = crypto.randomUUID();
    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    const trialEndsAt = new Date(Date.now() + DEFAULT_TRIAL_DAYS * 24 * 3600 * 1000).toISOString();
    const firstName = (shopInfo.billingAddress?.firstName || '').slice(0, 100);
    const lastName = (shopInfo.billingAddress?.lastName || '').slice(0, 100);

    await tx.$executeRawUnsafe(
      `INSERT INTO "Account"
        (id, name, plan, email, trialendsat, billingstatus, billing_provider, createdat, updatedat)
       VALUES ($1::text, $2::text, $3::text, $4::text, $5::timestamptz, NULL, $7::text, $6::timestamptz, $6::timestamptz)`,
      accountId, shopName, DEFAULT_PLAN, email || null, trialEndsAt, now, billingProvider
    );

    let userCreated = false;
    if (email && !existing) {
      userCreated = Boolean(await tx.$executeRawUnsafe(
        `INSERT INTO "User" (id, email, firstname, lastname, role, accountid, provider, providerid, status, createdat, updatedat)
         VALUES ($1::text, $2::text, $3::text, $4::text, 'OWNER', $5::text, 'shopify', $6::text, 'ACTIVE', $7::timestamptz, $7::timestamptz)
         ON CONFLICT (email) DO NOTHING`,
        userId, email, firstName, lastName, accountId, shop, now
      ));
    }

    if (credentialId) await linkCredentialInTransaction({ tx, accountId, credentialId, shop, shopName });
    return {
      provisioned: true,
      accountId,
      userId: userCreated ? userId : null,
      email: email || null,
      reason: email && !userCreated ? 'orphan_account_email_conflict' : undefined,
    };
  };
  return transaction ? provision(transaction) : prisma.$transaction(provision);
}

async function lockShopifyInstallation(tx, billingProvider, shop) {
  await tx.$queryRawUnsafe(
    'SELECT 1 FROM pg_advisory_xact_lock(hashtextextended($1::text, 0))',
    'shopify-provision:' + billingProvider + ':' + shop,
  );
}

/**
 * Crée FeedSource + Feed liés à la Credential + Account donnés.
 * Idempotent : si une FeedSource existe déjà pour cette Credential, ne duplique pas.
 */
async function linkCredentialToAccount({ prisma, accountId, credentialId, shop, shopName }) {
  return prisma.$transaction(tx => linkCredentialInTransaction({ tx, accountId, credentialId, shop, shopName }));
}

async function linkCredentialInTransaction({ tx, accountId, credentialId, shop, shopName }) {
  const [account] = await tx.$queryRawUnsafe(`SELECT id FROM "Account" WHERE id = $1::text FOR UPDATE`, accountId);
  if (!account) throw new Error('Compte FeedPlug introuvable');
  const owned = await tx.$executeRawUnsafe(
    `UPDATE "Credential" c SET accountid = $2::text, updatedat = NOW()
     WHERE c.id = $1::text AND c.connector = 'SHOPIFY' AND c.secretjson->>'shop' = $3::text
       AND c.secretjson->>'auditId' IS NULL
       AND (c.accountid IS NULL OR c.accountid = $2::text)
       AND NOT EXISTS (
         SELECT 1 FROM "FeedSource" s
         WHERE s.credentialid = c.id AND s.accountid IS DISTINCT FROM $2::text
       )`,
    credentialId, accountId, shop
  );
  if (!owned) throw new Error('Connexion Shopify indisponible pour ce compte');

  const [existing] = await tx.$queryRawUnsafe(
    `SELECT s.id, s.credentialid,
       (SELECT f.id FROM "Feed" f WHERE f.sourceid = s.id AND f.accountid = $2::text LIMIT 1) AS feedid
     FROM "FeedSource" s
     JOIN "Credential" credential ON credential.id = $1::text
     LEFT JOIN "Credential" previous ON previous.id = s.credentialid
     WHERE s.accountid = $2::text AND s.connector = 'SHOPIFY'
       AND (s.credentialid = credential.id OR (
         COALESCE(s.configjson->>'shop', s.configjson->>'Shop') = $3::text
         AND previous.secretjson->>'shop' = $3::text
         AND COALESCE(previous.secretjson->>'appId', 'listed') = COALESCE(credential.secretjson->>'appId', 'listed')
       ))
     ORDER BY (s.credentialid = credential.id) DESC NULLS LAST, s.createdat DESC
     LIMIT 1 FOR UPDATE OF s`,
    credentialId, accountId, shop
  );
  if (existing && existing.credentialid !== credentialId) {
    await tx.$executeRawUnsafe(
      `UPDATE "FeedSource" SET credentialid = $1::text, updatedat = NOW()
       WHERE id = $2::text AND accountid = $3::text`,
      credentialId, existing.id, accountId
    );
  }
  if (existing?.feedid) return { sourceId: existing.id, feedId: existing.feedid, created: false };

  const sourceId = existing?.id || crypto.randomUUID();
  const feedId = crypto.randomUUID();
  const now = new Date().toISOString();
  const sourceName = `Shopify - ${shopName || shop}`;
  const configData = JSON.stringify({ shop });
  const mappingData = JSON.stringify({ id: 'id', title: 'title', link: 'handle' });

  if (!existing) await tx.$executeRawUnsafe(
    `
      INSERT INTO "FeedSource"
        (id, name, connector, configjson, defaultfreq, status, credentialid, accountid, createdat, updatedat)
      VALUES
        ($1::text, $2::text, 'SHOPIFY', $3::jsonb, 'DAILY', 'ACTIVE', $4::text, $5::text, $6::timestamptz, $6::timestamptz)
    `,
    sourceId,
    sourceName,
    configData,
    credentialId,
    accountId,
    now
  );

  await tx.$executeRawUnsafe(
    `
      INSERT INTO "Feed"
        (id, name, sourceid, frequency, status, mappingjson, dedupstrategy, createdat, updatedat, accountid)
      VALUES
        ($1::text, $2::text, $3::text, 'DAILY', 'ACTIVE', $4::jsonb, 'guid_or_url'::text, $5::timestamptz, $5::timestamptz, $6::text)
    `,
    feedId,
    `Flux principal - ${sourceName}`,
    sourceId,
    mappingData,
    now,
    accountId
  );

  return { sourceId, feedId, created: true };
}

module.exports = {
  provisionAccountFromShopify,
  linkCredentialToAccount,
  linkCredentialInTransaction,
  lockShopifyInstallation,
  fetchShopInfo,
  _internals: { SHOP_INFO_QUERY },
};
