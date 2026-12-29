'use strict';

const MERCHANT_ISSUE_RESOLUTION_BASE = 'https://merchantapi.googleapis.com/issueresolution/v1';
const DEFAULT_PAGE_SIZE = 250;
const DEFAULT_MAX_PAGES = 20;
const { AbortSignal } = globalThis;

function toSafeCount(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0;
}

function normalizeCountryCode(value) {
  const code = String(value || '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : '';
}

function normalizeIssue(issue) {
  if (!issue || typeof issue !== 'object') return null;
  const code = String(issue.code || '').trim();
  if (!code) return null;
  return {
    code,
    severity: String(issue.severity || 'SEVERITY_UNSPECIFIED'),
    resolution: String(issue.resolution || 'RESOLUTION_UNSPECIFIED'),
    attribute: String(issue.attribute || '').trim() || null,
    description: String(issue.description || '').trim() || code,
    detail: String(issue.detail || '').trim() || null,
    documentationUri: String(issue.documentationUri || '').trim() || null,
    productCount: toSafeCount(issue.productCount),
  };
}

function summarizeAggregateProductStatuses(rows) {
  const countries = (Array.isArray(rows) ? rows : [])
    .filter((row) => String(row?.reportingContext || '').toUpperCase() === 'SHOPPING_ADS')
    .map((row) => {
      const stats = row?.stats && typeof row.stats === 'object' ? row.stats : {};
      const active = toSafeCount(stats.activeCount);
      const pending = toSafeCount(stats.pendingCount);
      const disapproved = toSafeCount(stats.disapprovedCount);
      const expiring = toSafeCount(stats.expiringCount);
      const issues = (Array.isArray(row?.itemLevelIssues) ? row.itemLevelIssues : [])
        .map(normalizeIssue)
        .filter(Boolean)
        .sort((a, b) => b.productCount - a.productCount)
        .slice(0, 5);
      return {
        countryCode: normalizeCountryCode(row?.country) || String(row?.country || '').trim() || '—',
        active,
        pending,
        disapproved,
        expiring,
        total: active + pending + disapproved,
        issues,
      };
    })
    .sort((a, b) => a.countryCode.localeCompare(b.countryCode));

  return {
    available: countries.length > 0,
    reportingContext: 'SHOPPING_ADS',
    countries,
  };
}

async function fetchAggregateProductStatuses({
  fetch,
  merchantId,
  accessToken,
  pageSize = DEFAULT_PAGE_SIZE,
  maxPages = DEFAULT_MAX_PAGES,
}) {
  if (typeof fetch !== 'function') throw new TypeError('fetch requis');
  if (!merchantId || !accessToken) throw new TypeError('merchantId et accessToken requis');

  const rows = [];
  const deadline = AbortSignal.timeout(30_000);
  let pageToken = '';
  let pages = 0;

  do {
    const params = new URLSearchParams({ pageSize: String(Math.min(DEFAULT_PAGE_SIZE, Math.max(1, pageSize))) });
    if (pageToken) params.set('pageToken', pageToken);
    const url = `${MERCHANT_ISSUE_RESOLUTION_BASE}/accounts/${encodeURIComponent(merchantId)}/aggregateProductStatuses?${params}`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      redirect: 'error',
      signal: AbortSignal.any([deadline, AbortSignal.timeout(10_000)]),
    });
    if (!response.ok) {
      const error = new Error(`Merchant Center n'a pas pu fournir le statut des produits (HTTP ${response.status}).`);
      error.statusCode = response.status;
      throw error;
    }
    const payload = await response.json();
    rows.push(...(Array.isArray(payload?.aggregateProductStatuses) ? payload.aggregateProductStatuses : []));
    pageToken = String(payload?.nextPageToken || '');
    pages += 1;
  } while (pageToken && pages < Math.max(1, maxPages));

  return { rows, pages, partial: Boolean(pageToken) };
}

module.exports = {
  MERCHANT_ISSUE_RESOLUTION_BASE,
  fetchAggregateProductStatuses,
  normalizeCountryCode,
  summarizeAggregateProductStatuses,
  toSafeCount,
};
