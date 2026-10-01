import type { Feed } from "@/lib/services/flux.service";
import type { Market } from "@/lib/services/markets.service";
import { SUPPORTED_CHANNELS } from "@/lib/channels/catalog";
import { formatLocaleLabel, getPlatformLabel } from "@/lib/markets";

export function formatDiffusionDate(value: string | null | undefined, locale: string) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return "—";
  return new Intl.DateTimeFormat(locale, { day:"2-digit", month:"short", hour:"2-digit", minute:"2-digit" }).format(new Date(value));
}

/** Merchant Center can return an unknown country (e.g. “—”). */
export function formatDiffusionCountry(countryCode: string, locale: string) {
  if (!/^[a-z]{2}$/i.test(countryCode)) return countryCode || "Pays non précisé";
  return new Intl.DisplayNames([locale], {type:"region"}).of(countryCode.toUpperCase()) || countryCode;
}

/** Preparation is deliberately independent of platform acceptance. */
export function getFeedPreparation(feed: Feed, now = Date.now()) {
  const state = (label: string, detail: string, attention: boolean) => ({label, detail, attention});
  if (feed.status === "ERROR" || feed.latestRun?.status === "FAILED") return state("Import en erreur", feed.latestRun?.errorMessage || "Vérifiez la source avant le prochain envoi.", true);
  if (["PENDING", "RUNNING"].includes(feed.latestRun?.status || "")) return state("Import en cours", "Attendez la fin de l’import pour utiliser les nouvelles données.", false);
  if (feed.source?.status !== "ACTIVE") return state("Source en pause", "Réactivez la source pour actualiser les produits.", true);
  if (feed.status === "PENDING" || feed.status === "INACTIVE") return state("Configuration à terminer", "Vérifiez les réglages du flux dans Sources.", true);
  if (!Object.keys(feed.mappingJson || {}).length) return state("Champs à associer", "Configurez les correspondances de champs dans Sources.", true);
  const importedAt = feed.latestRun?.finishedAt || feed.source?.lastRunAt;
  if (!importedAt || !Number.isFinite(Date.parse(importedAt))) return state("Import à vérifier", "Aucune date de synchronisation disponible.", true);
  if (feed.latestRun?.totalFetched === 0) return state("Aucun produit importé", "Vérifiez le contenu de la source.", true);
  const frequency = (feed.frequency || "").toLowerCase();
  const interval = /hour/.test(frequency) ? 3600000 : /dai|day/.test(frequency) ? 86400000 : /week/.test(frequency) ? 604800000 : /month/.test(frequency) ? 2678400000 : null;
  if (interval && now - Date.parse(importedAt) > interval * 2) return state("Données à actualiser", "La dernière synchronisation remonte à plus de deux intervalles prévus.", true);
  return state("Catalogue importé", "Vérifiez le diagnostic avant l’envoi. L’acceptation dépend de la plateforme.", false);
}

export interface DiffusionTarget {
  id: string;
  label: string;
  platform: string;
  destinationId?: string;
  channelKey?: string;
  configured: boolean;
}

/** Configured destinations use the export runtime’s destination context;
 * standard formats remain available without inventing a market association. */
export function getDiffusionTargets(markets: Market[], locale: string): DiffusionTarget[] {
  const targets: DiffusionTarget[] = [];
  const platforms = new Set(SUPPORTED_CHANNELS.map((channel) => channel.key.startsWith("amazon_") ? "amazon" : channel.key));
  for (const market of markets) {
    for (const channel of market.channels) {
      if (!channel.isEnabled || !platforms.has(channel.platformKey)) continue;
      for (const destination of channel.destinations) {
        if (["INACTIVE", "DISABLED"].includes(destination.status.toUpperCase())) continue;
        const language = market.locales.find((entry) => entry.id === destination.marketLocaleId);
        targets.push({
          id: destination.id, destinationId: destination.id, platform: channel.platformKey,
          label: `${getPlatformLabel(channel.platformKey)} · ${market.name}${language ? ` · ${formatLocaleLabel(locale, language.localeCode)}` : ""}`,
          channelKey: typeof destination.config?.legacyChannelKey === "string" ? destination.config.legacyChannelKey : undefined,
          configured: true,
        });
      }
    }
  }
  for (const channel of SUPPORTED_CHANNELS) {
    targets.push({id:`format:${channel.key}`, label:channel.key === "gmc" ? "Google Shopping" : channel.label,
      platform:channel.key.startsWith("amazon_") ? "amazon" : channel.key,
      channelKey:channel.key.startsWith("amazon_") ? channel.key : undefined, configured:false});
  }
  targets.push({id:"format:lia", platform:"lia", label:"Google · Inventaire local (LIA)", configured:false});
  return targets;
}

export function errorMessage(error: unknown, fallback: string): string {
  return error && typeof error === "object" && "message" in error && typeof error.message === "string" ? error.message : fallback;
}

/** Only generated labels are normalized; user-authored names stay intact. */
export function getFeedDisplayName(feed: Feed) {
  const generated = `Flux principal - ${feed.source?.name}`;
  if (feed.name !== generated) return feed.name;
  const name = (feed.source?.name || feed.name).replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export interface FeedSendLog {
  feedid?: string; platform: string; status?: string; createdat: string;
  succeeded: number; failed: number;
}
export function getFeedSendStatus(feedId: string, logs: FeedSendLog[]) {
  const log = logs.filter(entry => entry.feedid === feedId && ["gmc", "amazon"].includes(entry.platform) && Number.isFinite(Date.parse(entry.createdat)))
    .sort((a,b) => Date.parse(b.createdat) - Date.parse(a.createdat))[0];
  if (!log) return null;
  const status = (log.status || "").toLowerCase();
  const label = ["pending","running","processing"].includes(status) ? "Envoi en cours"
    : log.failed > 0 ? (log.succeeded > 0 ? "Envoi partiel" : "Envoi échoué")
    : ["failed","error"].includes(status) ? "Envoi échoué"
    : log.succeeded > 0 ? "Envoi réussi" : "Aucun produit envoyé";
  return {log, label, platform:log.platform === "gmc" ? "Google" : "Amazon", attention:log.failed > 0 || ["failed","error"].includes(status)};
}
