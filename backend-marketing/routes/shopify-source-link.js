const crypto = require('node:crypto');
const { normalizeShopifyShop } = require('../domains/shopify/config');
const { linkCredentialInTransaction, lockShopifyInstallation } = require('../domains/shopify/provisioning');
const { exchangeSessionTokenForAccessToken } = require('../domains/shopify/token-exchange');

const LINK_FLOW = 'shopify_source_link';
const LINK_TTL_MS = 15 * 60 * 1000;
const CODE_PATTERN = /^[\da-f]{32}$/i;
const INVALID_CODE = 'Ce code a expiré, a déjà été utilisé ou correspond à une autre boutique.';
const SUPPORTED_LOCALES = new Set(['fr', 'en', 'es']);

function linkId(code) {
  return crypto.createHash('sha256').update(code.toLowerCase()).digest('hex');
}

function getInstallUrl(shop, clientId, env = process.env) {
  if (env.NODE_ENV !== 'production' && env.SHOPIFY_SOURCE_LINK_DEV_SHOP) {
    if (env.SHOPIFY_SOURCE_LINK_DEV_SHOP !== shop) throw new Error('Boutique de recette non autorisée');
    const url = new URL(`https://${shop}/admin/oauth/redirect_from_cli`);
    url.searchParams.set('client_id', clientId);
    return url.toString();
  }

  const url = new URL(env.SHOPIFY_APP_LISTING_URL || 'https://apps.shopify.com/feedplug');
  if (url.origin !== 'https://apps.shopify.com' || url.username || url.password ||
      !/^\/[a-z0-9-]+\/?$/.test(url.pathname) || url.search || url.hash) {
    throw new Error('Adresse de la fiche App Store FeedPlug invalide');
  }
  return url.toString();
}

function sourceLinkUnavailable(res) {
  return res.status(503).json({
    code: 'SHOPIFY_SOURCE_LINK_UNAVAILABLE',
    message: 'La connexion depuis Sources sera disponible après validation par Shopify.',
  });
}

async function findShopifyConnections(db, shop) {
  return db.$queryRawUnsafe(
    `SELECT c.id, c.accountid,
       (c.secretjson->>'webLinked' = 'true') AS web_linked,
       EXISTS (
         SELECT 1 FROM "FeedSource" s
         JOIN "Feed" f ON f.sourceid = s.id AND f.accountid = s.accountid
         WHERE s.credentialid = c.id AND s.accountid = c.accountid AND s.connector = 'SHOPIFY'
       ) AS linked,
       EXISTS (
         SELECT 1 FROM "FeedSource" s
         WHERE s.credentialid = c.id AND s.accountid = c.accountid AND s.status <> 'ACTIVE'
       ) AS needs_reconnect
     FROM "Credential" c
     WHERE c.connector = 'SHOPIFY' AND c.accountid IS NOT NULL AND c.secretjson->>'shop' = $1::text
       AND COALESCE(c.secretjson->>'appId', 'listed') = 'listed' AND c.secretjson->>'auditId' IS NULL
     ORDER BY c.createdat DESC`,
    shop,
  );
}

function registerShopifySourceLinkRoutes(app, {
  getPrisma,
  authenticateToken,
  listedApp,
  verifyShopifySessionToken,
  storeOAuthEphemeralState,
  stringifyEncryptedJson,
  fetchImpl = fetch,
  env = process.env,
}) {
  const sourceLinkEnabled = env.NODE_ENV !== 'production' || env.SHOPIFY_SOURCE_LINK_PUBLIC_ENABLED === '1';

  function readShopifySession(req, res) {
    const token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    try {
      return { token, shop: verifyShopifySessionToken(token).shop };
    } catch {
      res.status(401).json({ message: 'Ouvrez FeedPlug depuis l’administration Shopify.' });
      return null;
    }
  }

  app.post('/api/v1/connectors/shopify/link/start', authenticateToken, async (req, res) => {
    if (!req.user?.id || !req.user.accountId || !['OWNER', 'MANAGER'].includes(req.user.role)) {
      return res.status(403).json({ message: 'Vous n’avez pas les droits de connecter une boutique.' });
    }
    if (!sourceLinkEnabled) return sourceLinkUnavailable(res);
    const shop = typeof req.body?.shop === 'string' ? normalizeShopifyShop(req.body.shop) : '';
    if (!shop) return res.status(400).json({ message: 'Nom de boutique Shopify invalide.' });
    if (!listedApp.apiKey || !listedApp.apiSecret) {
      return res.status(503).json({ message: 'La connexion à l’app Shopify FeedPlug est indisponible.' });
    }

    try {
      const url = getInstallUrl(shop, listedApp.apiKey, env);
      const code = crypto.randomBytes(16).toString('hex');
      const locale = SUPPORTED_LOCALES.has(req.body?.locale) ? req.body.locale : undefined;
      await storeOAuthEphemeralState({
        id: linkId(code),
        provider: 'shopify',
        flow: LINK_FLOW,
        payload: { shop, accountId: req.user.accountId, userId: req.user.id, ...(locale ? { locale } : {}) },
        ttlMs: LINK_TTL_MS,
      });
      return res.set('Cache-Control', 'no-store').json({ url, code });
    } catch (error) {
      console.error('Shopify source link start:', error.message);
      return res.status(503).json({ message: 'Impossible de préparer la connexion Shopify. Réessayez.' });
    }
  });

  app.get('/api/v1/connectors/shopify/link/status', async (req, res) => {
    const session = readShopifySession(req, res);
    if (!session) return;
    const prisma = getPrisma();
    if (!prisma) return res.status(503).json({ message: 'Service indisponible.' });
    try {
      const connections = await findShopifyConnections(prisma, session.shop);
      const state = connections.some(connection => connection.web_linked) ? 'feedplug'
        : connections.some(connection => connection.linked) ? 'shopify' : 'unlinked';
      return res.set('Cache-Control', 'no-store').json({ state });
    } catch (error) {
      console.error('Shopify source link status:', error.message);
      return res.status(503).json({ message: 'Impossible de vérifier la connexion Shopify.' });
    }
  });

  app.post('/api/v1/connectors/shopify/link/complete', async (req, res) => {
    const session = readShopifySession(req, res);
    if (!session) return;
    if (!sourceLinkEnabled) return sourceLinkUnavailable(res);
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!CODE_PATTERN.test(code)) return res.status(400).json({ message: INVALID_CODE });
    const prisma = getPrisma();
    if (!prisma) return res.status(503).json({ message: 'Service indisponible.' });

    const { shop, token } = session;
    try {
      const result = await prisma.$transaction(async tx => {
        const [state] = await tx.$queryRawUnsafe(
          `SELECT payload FROM oauth_ephemeral_state
           WHERE id = $1::text AND provider = 'shopify' AND flow = $2::text
             AND expiresat > NOW() AND payload->>'shop' = $3::text FOR UPDATE`,
          linkId(code), LINK_FLOW, shop,
        );
        if (!state) return { status: 400, message: INVALID_CODE };
        const { accountId, userId, locale } = state.payload;

        await lockShopifyInstallation(tx, listedApp.billingProvider, shop);
        const [member] = await tx.$queryRawUnsafe(
          `SELECT id FROM "User"
           WHERE id = $1::text AND accountid = $2::text AND status = 'ACTIVE'
             AND role IN ('OWNER', 'MANAGER') FOR UPDATE`,
          userId, accountId,
        );
        if (!member) return { status: 403, message: 'Ce compte ne peut plus connecter cette boutique.' };

        const connections = await findShopifyConnections(tx, shop);
        const [otherOwner] = await tx.$queryRawUnsafe(
          `SELECT id FROM "User" WHERE provider = 'shopify' AND providerid = $1::text
             AND accountid IS DISTINCT FROM $2::text LIMIT 1`,
          shop, accountId,
        );
        if (otherOwner || connections.some(connection => connection.accountid !== accountId)) {
          return { status: 409, message: 'Cette boutique est déjà liée à un autre compte FeedPlug.' };
        }

        const existing = connections.find(connection => connection.linked);
        if (!existing || existing.needs_reconnect) {
          let pair;
          try {
            pair = await exchangeSessionTokenForAccessToken({
              shop, sessionToken: token, clientId: listedApp.apiKey, clientSecret: listedApp.apiSecret, fetchImpl,
            });
          } catch (error) {
            console.error('Shopify source link token exchange:', error.message);
            return { status: 502, message: 'Shopify n’a pas confirmé l’autorisation. Réessayez.' };
          }
          const credentialId = existing?.id || crypto.randomUUID();
          const secret = stringifyEncryptedJson({
            ...pair, shop, appId: 'listed', webLinked: existing ? existing.web_linked === true : true,
          });
          if (existing) {
            await tx.$executeRawUnsafe(
              `UPDATE "Credential" SET secretjson = $2::jsonb, updatedat = NOW() WHERE id = $1::text`,
              credentialId, secret,
            );
          } else {
            await tx.$executeRawUnsafe(
              `INSERT INTO "Credential" (id, name, connector, secretjson, createdat, updatedat)
               VALUES ($1::text, $2::text, 'SHOPIFY', $3::jsonb, NOW(), NOW())`,
              credentialId, 'Shopify - ' + shop, secret,
            );
          }
          const { sourceId } = await linkCredentialInTransaction({ tx, accountId, credentialId, shop });
          if (existing) {
            await tx.$executeRawUnsafe(
              `UPDATE "FeedSource" SET status = 'ACTIVE', updatedat = NOW()
               WHERE id = $1::text AND accountid = $2::text`,
              sourceId, accountId,
            );
          }
        }
        await tx.$executeRawUnsafe('DELETE FROM oauth_ephemeral_state WHERE id = $1::text', linkId(code));
        return {
          state: existing && !existing.web_linked ? 'shopify' : 'feedplug',
          ...(SUPPORTED_LOCALES.has(locale) ? { locale } : {}),
        };
      }, { maxWait: 5_000, timeout: 25_000 });

      if (result.status) return res.status(result.status).json({ message: result.message });
      return res.set('Cache-Control', 'no-store').json(result);
    } catch (error) {
      console.error('Shopify source link complete:', error.message);
      return res.status(500).json({ message: 'Le rattachement Shopify a échoué. Réessayez.' });
    }
  });
}

module.exports = { registerShopifySourceLinkRoutes };
