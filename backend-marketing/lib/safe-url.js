const dns = require('node:dns').promises;
const { BlockList, isIP } = require('node:net');
const { Agent } = require('undici');

const blockedV4 = new BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
]) blockedV4.addSubnet(address, bits, 'ipv4');

const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const excludedV6 = new BlockList();
for (const [address, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  excludedV6.addSubnet(address, bits, 'ipv6');
}
const redirects = new Set([301, 302, 303, 307, 308]);

function isPrivateIp(ip) {
  const family = isIP(ip);
  if (family === 4) return blockedV4.check(ip, 'ipv4');
  if (family !== 6 || ip.includes('%')) return true;
  const address = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  if (address.startsWith('::ffff:')) return blockedV4.check(address, 'ipv6');
  return !globalV6.check(address, 'ipv6') || excludedV6.check(address, 'ipv6');
}

function parsePublicUrl(rawUrl) {
  let url;
  try { url = new URL(String(rawUrl)); }
  catch { throw new Error('URL invalide'); }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Schéma URL non autorisé');
  if (url.username || url.password) throw new Error('Identifiants intégrés à l’URL non autorisés');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && isPrivateIp(host)) throw new Error('Adresse IP non autorisée');
  return { url, host };
}

async function publicAddresses(host) {
  let addresses;
  try { addresses = await dns.lookup(host, { all: true }); }
  catch { throw new Error('Hôte introuvable'); }
  if (!addresses.length) throw new Error('Hôte introuvable');
  if (addresses.some(({ address, family }) => isIP(address) !== family || isPrivateIp(address))) {
    throw new Error('Hôte non autorisé (adresse interne)');
  }
  return addresses;
}

function lookupPublicHost(host, options, callback) {
  publicAddresses(host).then(addresses => {
    const matches = options.family ? addresses.filter(entry => entry.family === options.family) : addresses;
    if (!matches.length) callback(new Error('Famille d’adresse indisponible'));
    else if (options.all) callback(null, matches);
    else callback(null, matches[0].address, matches[0].family);
  }, callback);
}

const dispatcher = new Agent({
  connect: { lookup: lookupPublicHost, timeout: 10_000 },
  autoSelectFamily: true,
});

async function assertPublicHttpUrl(rawUrl) {
  const { url, host } = parsePublicUrl(rawUrl);
  if (!isIP(host)) await publicAddresses(host);
  return url;
}

async function safeFetch(rawUrl, options = {}) {
  const { maxRedirects = 5, ...fetchOptions } = options;
  const { url } = parsePublicUrl(rawUrl);
  const method = String(fetchOptions.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') throw new Error('Méthode de téléchargement non autorisée');
  const headers = new Headers(fetchOptions.headers);
  headers.delete('host');
  const signal = fetchOptions.signal || AbortSignal.timeout(60_000);
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await fetch(current, { ...fetchOptions, method, headers, signal, dispatcher, redirect: 'manual' });
    const location = response.headers.get('location');
    if (!redirects.has(response.status) || !location) return response;
    void response.body?.cancel().catch(() => undefined);
    if (hop === maxRedirects) break;
    const next = parsePublicUrl(new URL(location, current)).url;
    if (next.origin !== current.origin) {
      for (const name of ['authorization', 'cookie', 'proxy-authorization']) headers.delete(name);
    }
    current = next;
  }
  throw new Error('Trop de redirections');
}

module.exports = { assertPublicHttpUrl, safeFetch, isPrivateIp };
