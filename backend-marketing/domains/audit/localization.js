'use strict';

function getMarketingAuditLocale(value) {
  const language = typeof value === 'string' ? value.trim().toLowerCase().split('-')[0] : '';
  return language === 'en' || language === 'es' ? language : 'fr';
}

function getMarketingAuditShareUrl(locale, shareToken) {
  const origin = (process.env.MARKETING_URL || 'https://pro.feedplug.com').replace(/\/+$/, '');
  const language = getMarketingAuditLocale(locale);
  const prefix = language === 'fr' ? '' : `/${language}`;
  return `${origin}${prefix}/audit-flux/${encodeURIComponent(shareToken)}`;
}

function getMarketingAuditChannelLabel(channel, locale) {
  switch (channel) {
    case 'google_shopping': return 'Google Shopping';
    case 'meta_ads': return 'Meta Ads';
    case 'amazon': return 'Amazon';
    case 'marketplaces': return 'Marketplaces';
    case 'chatgpt': return locale === 'en' ? 'ChatGPT / AI' : 'ChatGPT / IA';
    default: return channel;
  }
}

module.exports = { getMarketingAuditLocale, getMarketingAuditShareUrl, getMarketingAuditChannelLabel };
