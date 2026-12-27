/**
 * Routes du domaine "connectors" Shopify (6 routes) : probe du session token,
 * installation OAuth (install), lancement de l’autorisation (connect), callback
 * OAuth, réponse de compatibilité (claim) et vérification d'accès (verify).
 *
 * Extrait de server-minimal.js (même pattern que routes/ingestion.js et
 * routes/platforms.js) : corps de handlers copiés À L'IDENTIQUE. Seul ajout en tête
 * des handlers utilisant Prisma : `const prisma = getPrisma(); const prismaReady = getPrismaReady();`.
 * Ces routes étaient entrelacées avec les routes /api/v1/marketing/audits/.../connectors/*
 * (préfixes distincts, aucun chevauchement de chemin) ; elles sont regroupées ici dans
 * l'ordre source. Le callback vérifie la boutique et le droit du membre avant
 * d'associer une connexion à un compte FeedPlug.
 */
const { linkCredentialInTransaction, lockShopifyInstallation } = require('../domains/shopify/provisioning');
const { exchangeShopifyAuthorizationCode } = require('../domains/shopify/token-exchange');
const { resolveShopifySourceCredential } = require('../lib/shopify-source-credential');

const SHOPIFY_CALLBACK_PATH = '/api/v1/connectors/shopify/callback';

function buildShopifyCallbackUrlFromRequest(req) {
  const host = typeof req?.get === 'function' ? String(req.get('host') || '').trim() : '';
  if (!host) return '';
  const forwardedProto = String(req?.headers?.['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const protocol = forwardedProto || req?.protocol || 'https';
  return `${protocol}://${host}${SHOPIFY_CALLBACK_PATH}`;
}

function resolveShopifyCallbackUrl(req, shopifyApp) {
  const configured = typeof shopifyApp?.callbackUrl === 'string'
    ? shopifyApp.callbackUrl.trim()
    : '';
  return configured || buildShopifyCallbackUrlFromRequest(req);
}

function registerConnectorsRoutes(app, {
  getPrisma,
  getPrismaReady,
  APP_URL,
  OAUTH_EPHEMERAL_FLOW_SHOPIFY_STATE,
  OAUTH_EPHEMERAL_PROVIDER_SHOPIFY,
  SHOPIFY_ADMIN_API_VERSION,
  SHOPIFY_APPS,
  resolveShopifyApp,
  SHOPIFY_OAUTH_STATE_TTL_MS,
  authenticateToken,
  buildShopifyAdminGraphqlUrl,
  consumeOAuthEphemeralState,
  crypto,
  decryptObjectSecrets,
  normalizeShopifyShop,
  shopifyProvisioning,
  storeOAuthEphemeralState,
  stringifyEncryptedJson,
  verifyShopifyInstallHmac,
  verifyShopifySessionToken,
  fetchImpl = fetch,
}) {
app.post('/api/v1/shopify/session-token/probe', async (req, res) => {
  try {
    const authHeader = String(req.headers['authorization'] || '').trim();
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const token = bearerToken || String(req.headers['x-shopify-session-token'] || '').trim();

    if (!token) {
      return res.status(401).json({ message: 'Shopify session token requis' });
    }

    const { payload, shop } = verifyShopifySessionToken(token);
    return res.json({
      ok: true,
      shop,
      sub: payload.sub || null,
      dest: payload.dest || null,
    });
  } catch (error) {
    console.warn('Shopify session token probe failed:', error?.message || error);
    return res.status(401).json({ message: 'Shopify session token invalide' });
  }
});

// GET /install : point d'entrée pour le lien d'installation généré par Partners (Custom distribution).
// Reçoit shop, timestamp, hmac ; vérifie HMAC puis redirige vers l'écran d'autorisation.
app.get('/api/v1/connectors/shopify/install', async (req, res) => {
  try {
    const { shop, timestamp, hmac } = req.query;
    // /install = lien Partners de l'app listée (App Store) → app `listed`.
    const shopifyApp = SHOPIFY_APPS.listed;
    const callbackUrl = resolveShopifyCallbackUrl(req, shopifyApp);
    if (!shopifyApp.apiKey || !shopifyApp.apiSecret) {
      return res.status(500).send('Clés Shopify non configurées');
    }
    if (!callbackUrl) {
      return res.status(500).send('URL de callback Shopify non configurée');
    }
    if (!shop || !hmac) {
      return res.status(400).send('Paramètres shop et hmac requis');
    }
    if (!verifyShopifyInstallHmac(req.query || {}, shopifyApp.apiSecret)) {
      return res.status(400).send('Signature HMAC invalide');
    }
    const normalizedShop = normalizeShopifyShop(shop);
    if (!normalizedShop) {
      return res.status(400).send('Nom de boutique Shopify invalide');
    }
    const state = crypto.randomUUID();
    try {
      await storeOAuthEphemeralState({
        id: state,
        provider: OAUTH_EPHEMERAL_PROVIDER_SHOPIFY,
        flow: OAUTH_EPHEMERAL_FLOW_SHOPIFY_STATE,
        payload: {
          shop: normalizedShop,
          guest: true,
          appId: shopifyApp.appId,
          locale: ['fr', 'en', 'es'].includes(String(req.query?.locale || ''))
            ? String(req.query.locale)
            : 'fr',
        },
        ttlMs: SHOPIFY_OAUTH_STATE_TTL_MS,
      });
    } catch (error) {
      console.error('Shopify install state persistence error:', error);
      return res.status(503).send('Connexion Shopify temporairement indisponible');
    }
    const authUrl = `https://${normalizedShop}/admin/oauth/authorize?client_id=${encodeURIComponent(
      shopifyApp.apiKey
    )}&scope=${encodeURIComponent(shopifyApp.scopes)}&redirect_uri=${encodeURIComponent(
      callbackUrl
    )}&state=${encodeURIComponent(state)}&grant_options[]=`;
    res.redirect(302, authUrl);
  } catch (err) {
    console.error('Shopify install error:', err);
    res.status(500).send('Erreur installation Shopify');
  }
});

// Init OAuth: redirige vers l'écran d'autorisation Shopify
app.post('/api/v1/connectors/shopify/connect', authenticateToken, async (req, res) => {
  try {
    if (!req.user?.accountId || !['OWNER', 'MANAGER'].includes(req.user.role)) {
      return res.status(403).json({ message: 'Vous n’avez pas les droits de connecter une boutique.' });
    }
    const { shop, locale, host } = req.body || {};
    // /connect = marchand authentifié venu de feedplug.com → app `connector`.
    const shopifyApp = resolveShopifyApp('connector');
    const callbackUrl = resolveShopifyCallbackUrl(req, shopifyApp);
    if (!SHOPIFY_APPS.connector) {
      return res.status(503).json({ message: 'Connecteur Shopify non configuré' });
    }
    if (!shopifyApp.apiKey || !shopifyApp.apiSecret) {
      return res.status(500).json({ message: 'Clés Shopify non configurées côté serveur' });
    }
    if (!callbackUrl) {
      return res.status(500).json({ message: 'URL de callback Shopify non configurée côté serveur' });
    }
    if (!shop) {
      return res.status(400).json({ message: 'Paramètre shop requis' });
    }
    const normalizedShop = normalizeShopifyShop(shop);
    if (!normalizedShop) {
      return res.status(400).json({ message: 'Nom de boutique Shopify invalide' });
    }
    const state = crypto.randomUUID();

    // Stocker l'accountId pour l'associer au callback
    try {
      await storeOAuthEphemeralState({
        id: state,
        provider: OAUTH_EPHEMERAL_PROVIDER_SHOPIFY,
        flow: OAUTH_EPHEMERAL_FLOW_SHOPIFY_STATE,
        payload: {
          accountId: req.user.accountId,
          userId: req.user.id,
          shop: normalizedShop,
          appId: shopifyApp.appId,
          locale: ['fr', 'en', 'es'].includes(String(locale)) ? String(locale) : 'fr',
          host: typeof host === 'string' ? host.trim() : '',
        },
        ttlMs: SHOPIFY_OAUTH_STATE_TTL_MS,
      });
    } catch (error) {
      console.error('Shopify connect state persistence error:', error);
      return res.status(503).json({ message: 'Connexion Shopify temporairement indisponible' });
    }

    const authUrl = `https://${normalizedShop}/admin/oauth/authorize?client_id=${encodeURIComponent(
      shopifyApp.apiKey
    )}&scope=${encodeURIComponent(shopifyApp.scopes)}&redirect_uri=${encodeURIComponent(
      callbackUrl
    )}&state=${encodeURIComponent(state)}&grant_options[]=`;

    res.json({ url: authUrl });
  } catch (err) {
    console.error('Shopify connect error:', err);
    res.status(500).json({ message: 'Erreur lors de l\'init OAuth Shopify' });
  }
});

app.get('/api/v1/connectors/shopify/callback', async (req, res) => {
      const prisma = getPrisma(); const prismaReady = getPrismaReady();
  try {
    const { shop, code, state } = req.query;
    if (!shop || !code || !state) {
      return res.status(400).send('Requête invalide (shop/code/state manquant)');
    }
    const normalizedShop = normalizeShopifyShop(shop);
    if (!normalizedShop) {
      return res.status(400).send('Nom de boutique Shopify invalide');
    }

    // Le callback est partagé par les deux apps. On consomme d'abord le state
    // (UUID non devinable, usage unique) pour résoudre l'app, PUIS on vérifie le
    // HMAC avec le secret de cette app. Sans appId (states legacy) → `listed`.
    // Compromis assumé : une requête portant un state valide mais un HMAC
    // invalide « brûle » le state avant le rejet HMAC. Acceptable car le state
    // est un UUID v4 non devinable (pas de DoS exploitable à distance) ; au pire
    // le marchand relance l'install. L'alternative (HMAC d'abord) imposerait de
    // connaître l'app AVANT le state — impossible sur un callback mutualisé.
    let oauthContext = null;
    try {
      oauthContext = await consumeOAuthEphemeralState({
        id: String(state),
        provider: OAUTH_EPHEMERAL_PROVIDER_SHOPIFY,
        flow: OAUTH_EPHEMERAL_FLOW_SHOPIFY_STATE,
      });
    } catch (error) {
      console.error('Shopify callback state lookup error:', error);
      return res.status(503).send('Connexion Shopify temporairement indisponible');
    }
    if (!oauthContext?.shop || String(oauthContext.shop).toLowerCase() !== normalizedShop.toLowerCase()) {
      return res.status(400).send('State OAuth Shopify invalide ou expiré');
    }

    const shopifyApp = resolveShopifyApp(oauthContext.appId);
    if (!shopifyApp.apiKey || !shopifyApp.apiSecret) {
      return res.status(500).send('Clés Shopify non configurées');
    }
    if (!verifyShopifyInstallHmac(req.query || {}, shopifyApp.apiSecret)) {
      return res.status(400).send('Signature HMAC Shopify invalide');
    }

    if (!prismaReady || !prisma) return res.status(503).send('Connexion Shopify temporairement indisponible');

    const isGuestInstall = oauthContext.guest === true;
    if (!isGuestInstall && (!oauthContext.accountId || !oauthContext.userId)) {
      return res.status(400).send('Compte FeedPlug invalide');
    }

    const rejected = await prisma.$transaction(async (tx) => {
      await lockShopifyInstallation(tx, shopifyApp.billingProvider, normalizedShop);
      if (!isGuestInstall) {
        const [member] = await tx.$queryRawUnsafe(`
          SELECT id FROM "User"
          WHERE id = $1::text AND accountid = $2::text AND status = 'ACTIVE'
            AND role IN ('OWNER', 'MANAGER')
          FOR UPDATE
        `, oauthContext.userId, oauthContext.accountId);
        if (!member) return { status: 403, message: 'Vous n’avez plus les droits de connecter cette boutique' };
      }

      let audit;
      if (isGuestInstall && oauthContext.auditShareToken) {
        [audit] = await tx.$queryRawUnsafe(`
          SELECT id, inputjson FROM marketing_audits WHERE sharetoken = $1::text LIMIT 1 FOR UPDATE
        `, oauthContext.auditShareToken);
        if (!audit) return { status: 404, message: 'Audit introuvable' };
      }

      let tokens;
      try {
        tokens = await exchangeShopifyAuthorizationCode({
          shop: normalizedShop, code, clientId: shopifyApp.apiKey, clientSecret: shopifyApp.apiSecret, fetchImpl,
        });
      } catch (error) {
        console.error('Échange de jeton Shopify indisponible :', error.message);
        return { status: 502, message: 'Échec échange de token Shopify' };
      }

      const credentialId = crypto.randomUUID();
      const now = new Date().toISOString();
      const secretData = stringifyEncryptedJson({
        ...tokens, shop: normalizedShop, appId: shopifyApp.appId, auditId: audit?.id,
      });
      await tx.$executeRawUnsafe(`
        INSERT INTO "Credential" (id, name, connector, secretjson, createdat, updatedat)
        VALUES ($1::text, $2::text, 'SHOPIFY'::text, $3::jsonb, $4::timestamptz, $4::timestamptz)
      `, credentialId, 'Shopify - ' + normalizedShop, secretData, now);

      if (!isGuestInstall) {
        await linkCredentialInTransaction({ tx, accountId: oauthContext.accountId, credentialId, shop: normalizedShop });
      } else if (audit) {
        const input = decryptObjectSecrets(typeof audit.inputjson === 'string' ? JSON.parse(audit.inputjson) : (audit.inputjson || {}));
        input.shopifyConnection = { shop: normalizedShop, credentialId, connectedAt: now };
        await tx.$executeRawUnsafe(`
          UPDATE marketing_audits
          SET shopurl = COALESCE($1::text, shopurl), connectortype = 'SHOPIFY',
              inputjson = $2::jsonb, status = 'source_connected', "updatedAt" = NOW()
          WHERE id = $3::text
        `, 'https://' + normalizedShop, stringifyEncryptedJson(input), audit.id);
      } else {
        await shopifyProvisioning.provisionAccountFromShopify({
          prisma, transaction: tx, shop: normalizedShop, accessToken: tokens.accessToken, credentialId,
          billingProvider: shopifyApp.billingProvider,
        });
      }

      return null;
    }, { maxWait: 5_000, timeout: 25_000 });
    if (rejected) return res.status(rejected.status).send(rejected.message);

    const resolvedLocale = ['fr', 'en', 'es'].includes(String(oauthContext?.locale || ''))
      ? String(oauthContext.locale)
      : 'fr';
    const resolvedHost = typeof req.query?.host === 'string' && req.query.host.trim()
      ? req.query.host.trim()
      : (typeof oauthContext?.host === 'string' ? oauthContext.host.trim() : '');

    // Quand l'install vient de Shopify (App Store / lien Partners / app embedded),
    // on doit rediriger DANS Shopify Admin pour que l'app se charge dans l'iframe.
    // Une redirection vers APP_URL standalone casse l'expérience embedded et
    // déclenche un rejet "doesn't stay within the iframe" lors de la review BFS.
    //
    // Le flux audit-flux (audit public) garde un redirect direct vers APP_URL
    // car ce n'est pas un contexte embedded Shopify.
    const cameFromShopifyAdmin = isGuestInstall || Boolean(resolvedHost);
    const isAuditFlow = Boolean(oauthContext?.auditShareToken);

    let redirectUrl;
    // BRANCH A réservée aux apps embedded (listée). L'app connecteur
    // (embedded=false) ne renvoie jamais dans l'admin Shopify : un marchand venu
    // de feedplug.com doit revenir sur feedplug.com (BRANCH C).
    if (cameFromShopifyAdmin && !isAuditFlow && shopifyApp.embedded && shopifyApp.apiKey) {
      // Redirige vers l'URL canonique de l'app embedded dans Shopify Admin.
      // Format : https://{shop}/admin/apps/{api_key}
      // Shopify Admin charge alors notre iframe avec les bons paramètres host/embedded.
      const embeddedParams = new URLSearchParams({
        shopify: 'connected',
        shop: normalizedShop,
      });
      if (isGuestInstall) embeddedParams.set('guest', '1');
      redirectUrl = `https://${normalizedShop}/admin/apps/${encodeURIComponent(shopifyApp.apiKey)}?${embeddedParams.toString()}`;
    } else if (isAuditFlow) {
      redirectUrl = `${APP_URL}/${resolvedLocale}/audit-flux/${encodeURIComponent(oauthContext.auditShareToken)}?shopify=connected`;
    } else {
      // Install initié depuis feedplug.com (user déjà loggué, pas de contexte Shopify Admin) :
      // retour direct sur le dashboard FeedPlug.
      const redirectParams = new URLSearchParams({
        shopify: 'connected',
        shop: normalizedShop,
      });
      if (isGuestInstall) {
        redirectParams.set('guest', '1');
      }
      if (resolvedHost) {
        redirectParams.set('host', resolvedHost);
        redirectParams.set('embedded', '1');
      }
      redirectUrl = `${APP_URL}/${resolvedLocale}/sources?${redirectParams.toString()}`;
    }
    res.redirect(302, redirectUrl);
  } catch (err) {
    console.error('Shopify callback error:', err);
    res.status(500).send('Erreur callback Shopify');
  }
});

// Maintenu pour les clients antérieurs. Un nom de boutique ne prouve pas son contrôle.
app.post('/api/v1/connectors/shopify/claim', authenticateToken, (_req, res) => {
  res.status(410).json({
    code: 'SHOPIFY_REAUTHORIZATION_REQUIRED',
    message: 'Autorisez à nouveau l’accès à la boutique depuis Sources dans votre compte FeedPlug.',
  });
});

app.get('/api/v1/connectors/shopify/verify', authenticateToken, async (req, res) => {
      const prisma = getPrisma(); const prismaReady = getPrismaReady();
  try {
    if (!prismaReady || !prisma) {
      return res.status(503).json({ message: 'Service indisponible' });
    }
    const requestedShop = typeof req.query?.shop === 'string' ? req.query.shop.trim() : '';
    const normalizedShop = requestedShop ? normalizeShopifyShop(requestedShop) : '';
    if (requestedShop && !normalizedShop) {
      return res.status(400).json({ message: 'Nom de boutique Shopify invalide' });
    }

    const rows = normalizedShop
      ? await prisma.$queryRawUnsafe(
          `
            SELECT c.id, c.secretjson->>'shop' AS shop
            FROM "Credential" c
            JOIN "FeedSource" s ON s.credentialid = c.id AND s.accountid = c.accountid
            WHERE c.connector = 'SHOPIFY'::text
              AND s.accountid = $1::text
              AND c.secretjson->>'shop' = $2::text
            ORDER BY c.createdat DESC
            LIMIT 1
          `,
          req.user.accountId,
          normalizedShop
        )
      : await prisma.$queryRawUnsafe(
          `
            SELECT c.id, c.secretjson->>'shop' AS shop
            FROM "Credential" c
            JOIN "FeedSource" s ON s.credentialid = c.id AND s.accountid = c.accountid
            WHERE c.connector = 'SHOPIFY'::text
              AND s.accountid = $1::text
            ORDER BY c.createdat DESC
            LIMIT 1
          `,
          req.user.accountId
        );

    if (!rows?.length) {
      return res.status(404).json({ message: 'Aucune boutique Shopify connectée pour ce compte' });
    }

    const connection = await resolveShopifySourceCredential({
      prisma, accountId: req.user.accountId, credentialId: rows[0].id,
      shop: rows[0].shop, normalizeShopifyShop, shopifyApps: SHOPIFY_APPS, fetchImpl,
    });
    if (!connection) {
      return res.status(409).json({ message: 'Connexion Shopify incomplète, reconnectez la boutique' });
    }

    const { shop: resolvedShop, accessToken } = connection;
    const resp = await fetch(buildShopifyAdminGraphqlUrl(resolvedShop), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': String(accessToken),
      },
      body: JSON.stringify({ query: '{ shop { name } }' }),
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return res.status(resp.status).json({
        message: 'Erreur de verification Shopify',
        detail: json,
        shop: resolvedShop,
        apiVersion: SHOPIFY_ADMIN_API_VERSION,
      });
    }
    res.json({
      ok: true,
      shop: resolvedShop,
      apiVersion: SHOPIFY_ADMIN_API_VERSION,
      data: json.data || json,
    });
  } catch (err) {
    console.error('Shopify verify error:', err);
    res.status(500).json({ message: 'Erreur vérification Shopify' });
  }
});
}

module.exports = { registerConnectorsRoutes };
