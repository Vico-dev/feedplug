'use strict';

const { AbortSignal } = globalThis;

const FEEDPLUG_ACCOUNT = 'qa-gmc-prod-1128';
const FEED_ID = 'qa-gmc-prod-feed-1128';
const MERCHANT_ID = '5917487822';
const STATE_PREFIX = 'gmc-test-';
const STATE_FLOW = 'gmc_oauth_state_test_5917487822';

function isTestAccount(accountId) {
  return accountId === FEEDPLUG_ACCOUNT;
}

function isTestConnection(connection) {
  return String(connection?.merchantid || '') === MERCHANT_ID;
}

function getTestGoogleEmail() {
  return String(process.env.GMC_TEST_GOOGLE_EMAIL || '').trim().toLowerCase();
}

async function getTestMerchant(fetch, accessToken, email) {
  const expectedEmail = getTestGoogleEmail();
  if (!expectedEmail || String(email || '').trim().toLowerCase() !== expectedEmail) {
    throw new Error('Utilisez l’adresse Google autorisée pour le compte Merchant de test.');
  }
  const name = 'accounts/' + MERCHANT_ID;
  const response = await fetch('https://merchantapi.googleapis.com/accounts/v1/' + name, {
    headers: { Authorization: 'Bearer ' + accessToken },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error('Le compte Merchant de test est inaccessible (HTTP ' + response.status + ').');
  const account = await response.json();
  if (account?.name !== name || account?.testAccount !== true) {
    throw new Error('Google n’a pas confirmé le compte Merchant de test attendu.');
  }
  return { merchantId: MERCHANT_ID, merchantName: account.accountName || 'FeedPlug Recette Test', aggregatorId: '' };
}

module.exports = { FEED_ID, MERCHANT_ID, getTestGoogleEmail, STATE_FLOW, STATE_PREFIX, getTestMerchant, isTestAccount, isTestConnection };
