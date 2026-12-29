'use strict';

const current = require('./push-reconciled');
const { createGmcPush: createReconciledPush } = require('./push-reconciled');
const { FEED_ID, MERCHANT_ID, isTestAccount, isTestConnection } = require('./test-merchant');

const fixtureFeeds = new Set([FEED_ID, 'qa-gmc-prod-global-a', 'qa-gmc-prod-global-b']);

function createGmcPush(deps) {
  const normal = current.createGmcPush(deps);
  const test = createReconciledPush({
    ...deps,
    fetch(url, options) {
      const target = new URL(url);
      const allowedPaths = ['products', 'datasources'].map(api => '/' + api + '/v1/accounts/' + MERCHANT_ID + '/');
      if (target.origin !== 'https://merchantapi.googleapis.com' || !allowedPaths.some(path => target.pathname.startsWith(path))) {
        throw deps.createPushError('Cible Google hors du compte Merchant de test.', 403);
      }
      return deps.fetch(url, options);
    },
    async getActivePlatformConnectionForPush(accountId, platform) {
      if (!isTestAccount(accountId) || platform !== 'gmc') {
        throw deps.createPushError('Compte FeedPlug réservé au test Google.', 403);
      }
      const connection = await deps.getActivePlatformConnectionForPush(accountId, platform);
      if (!isTestConnection(connection)) {
        throw deps.createPushError('Sélectionnez uniquement le Merchant Center de test.', 409);
      }
      return connection;
    },
    refreshGMCToken() {
      throw deps.createPushError('Renouvelez la connexion Google temporaire.', 401, { reconnect: true });
    },
    async resolveDefaultDestination() { return null; },
  });

  return {
    ...normal,
    executeGmcPush(options) {
      if (!isTestAccount(options.accountId)) return normal.executeGmcPush(options);
      if (!fixtureFeeds.has(options.feedId) || options.destinationContext) {
        throw deps.createPushError('Le test Google est limité aux flux fictifs en France.', 403);
      }
      return test.executeGmcPush(options);
    },
  };
}

module.exports = { ...current, createGmcPush };
