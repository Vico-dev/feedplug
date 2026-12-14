import type { ApiError } from "@/lib/api";

export type AuditTranslate = (french: string, english: string) => string;

const french: AuditTranslate = (text) => text;
const english: AuditTranslate = (_text, translation) => translation;

export function auditTranslator(locale: string): AuditTranslate {
  return locale === "en" ? english : french;
}

export function auditChannelLabel(channel: string, t: AuditTranslate): string {
  switch (channel) {
    case "google_shopping": return "Google Shopping";
    case "meta_ads": return "Meta Ads";
    case "amazon": return "Amazon";
    case "marketplaces": return "Marketplaces";
    case "chatgpt": return t("ChatGPT / IA", "ChatGPT / AI");
    default: return channel;
  }
}

export function auditErrorMessage(error: unknown, locale: string, fallback: string): string {
  const t = auditTranslator(locale);
  const failure = (typeof error === "object" && error !== null ? error : {}) as Partial<ApiError>;
  const response = failure.response as { code?: string } | undefined;
  switch (response?.code) {
    case "AUDIT_NOT_FOUND":
      return t("Audit introuvable", "Audit not found");
    case "AUDIT_EMAIL_REQUIRED":
      return t("Indiquez une adresse e-mail.", "Enter an email address.");
    case "AUDIT_EMAIL_INVALID":
      return t("Indiquez une adresse e-mail valide.", "Enter a valid email address.");
    case "AUDIT_SOURCE_REQUIRED":
      return t("Sélectionnez la source de votre catalogue.", "Select your catalog source.");
    case "AUDIT_MERCHANT_ID_REQUIRED":
      return t("Indiquez votre identifiant Merchant Center.", "Enter your Merchant Center ID.");
    case "AUDIT_URL_REQUIRED":
      return t("Indiquez l’URL de votre boutique ou de votre flux.", "Enter your store or feed URL.");
    case "AUDIT_FORM_EXPIRED":
      return t("Session expirée. Rechargez la page puis réessayez.", "Your session expired. Reload the page and try again.");
    case "AUDIT_CAPTCHA_FAILED":
      return t("Validez la vérification anti-spam puis réessayez.", "Complete the anti-spam check and try again.");
    case "AUDIT_SUBMISSION_REJECTED":
      return t("La demande a été refusée. Réessayez.", "The request was rejected. Please try again.");
  }
  if (failure.status === 429) {
    return t("Trop de demandes d’audit. Réessayez dans quelques minutes.", "Too many audit requests. Try again in a few minutes.");
  }
  if (failure.status === 404) {
    return t("Audit introuvable", "Audit not found");
  }
  if (failure.status === 503) {
    return t("Le service d’audit est temporairement indisponible.", "The audit service is temporarily unavailable.");
  }
  return fallback;
}
