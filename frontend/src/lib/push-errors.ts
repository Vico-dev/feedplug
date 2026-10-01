/** Historical exports retain at most ten product errors, never a full breakdown. */
export interface PushErrorSample { productId?: string; message: string }
export interface ExportErrorLog {
  id?: string; platform: string; status?: string; createdat: string; feedid?: string; feedname?: string;
  succeeded: number; failed: number; errormessage?: unknown;
}
export function findPushLog(logs: ExportErrorLog[], push: {createdAt?: string; succeeded: number; failed: number}) {
  const time = Date.parse(push.createdAt || "");
  if (!Number.isFinite(time)) return undefined;
  return logs.find(log => log.platform === "gmc" && Date.parse(log.createdat) === time && log.succeeded === push.succeeded && log.failed === push.failed);
}
export function parsePushErrors(raw: unknown): PushErrorSample[] {
  if (!raw) return [];
  let value = raw;
  if (typeof raw === "string") {
    try { value = JSON.parse(raw); } catch { return [{message: raw.slice(0, 2000)}]; }
  }
  if (!Array.isArray(value)) return typeof value === "string" ? [{message:value.slice(0, 2000)}] : [];
  return value.slice(0, 10).flatMap(entry => {
    if (!entry || typeof entry !== "object") return [];
    let message = typeof entry.error === "string" ? entry.error : Array.isArray(entry.errors) ? entry.errors.filter((value:unknown) => typeof value === "string").join(" · ") : "";
    if (!message) return [];
    try {
      const parsed = JSON.parse(message);
      if (typeof parsed.error?.message === "string") message = parsed.error.message;
    } catch { /* Older messages may have been truncated before storage. */ }
    return [{productId: typeof entry.productId === "string" ? entry.productId : undefined, message:message.slice(0, 2000)}];
  });
}
export function describePushError(message: string) {
  if (/RESOURCE_EXHAUSTED|quota|rate.?limit|HTTP 429|"code"\s*:\s*429/i.test(message)) return {
    key:"quota", title:"Limite d’envoi atteinte", action:"Vérifiez le quota du compte dans Merchant Center avant de relancer l’envoi.", target:"merchant" as const,
  };
  if (/UNAUTHENTICATED|unauthorized|invalid_grant|token.*expir|HTTP 401|"code"\s*:\s*401/i.test(message)) return {
    key:"auth", title:"Connexion Google à vérifier", action:"Vérifiez la connexion Google dans Canaux et reconnectez le compte si nécessaire.", target:"channels" as const,
  };
  if (/PERMISSION_DENIED|forbidden|HTTP 403|"code"\s*:\s*403/i.test(message)) return {
    key:"access", title:"Accès au compte refusé", action:"Vérifiez que le compte Google connecté dispose des droits sur le Merchant Center de destination.", target:"channels" as const,
  };
  if (/INVALID_ARGUMENT|invalid value|missing required|required attribute/i.test(message)) return {
    key:"data", title:"Données produit à corriger", action:"Ouvrez les produits ci-dessous et corrigez les champs indiqués dans le message Google, puis relancez l’envoi depuis le flux.", target:"products" as const,
  };
  if (/UNAVAILABLE|INTERNAL|timeout|timed out|ECONNRESET|fetch failed|HTTP 50[0234]/i.test(message)) return {
    key:"temporary", title:"Envoi interrompu ou service indisponible", action:"Réessayez l’envoi depuis le flux. Si le problème persiste, conservez le message détaillé pour le support.", target:"products" as const,
  };
  return {key:"other", title:"Autre erreur d’envoi", action:"Consultez le message détaillé pour identifier la correction. Ouvrez le produit associé si le message concerne ses données.", target:"products" as const};
}


/** One retained failure per platform, strictly tied to the requested feed. */
export function getFeedFailures(feedId: string, logs: ExportErrorLog[]) {
  const feedLogs = logs.filter(log => log.feedid === feedId && ["gmc", "amazon"].includes(log.platform) && Number.isFinite(Date.parse(log.createdat)))
    .sort((a,b) => Date.parse(b.createdat) - Date.parse(a.createdat) || (b.id || "").localeCompare(a.id || ""));
  return ["gmc", "amazon"].flatMap(platform => {
    const platformLogs = feedLogs.filter(log => log.platform === platform);
    const failure = platformLogs.find(log => log.failed > 0 || ["failed","error","partial"].includes((log.status || "").toLowerCase()));
    return failure ? [{log:failure, historical:platformLogs[0] !== failure}] : [];
  });
}
