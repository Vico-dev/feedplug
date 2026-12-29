type AuthStage = "login" | "register" | "confirm" | "google";

type AuthFailure = {
  message?: unknown;
  status?: number;
  response?: { code?: string; message?: unknown; data?: { message?: unknown } };
};

const errorKeys = {
  REGISTRATION_INVALID_EMAIL: "invalidEmail",
  REGISTRATION_REFUSED: "signupRefused",
  REGISTRATION_EXPIRED: "signupExpired",
  REGISTRATION_RESERVED_EMAIL: "reservedEmail",
  REGISTRATION_CAPTCHA: "captchaInvalid",
  REGISTRATION_DELIVERY: "deliveryFailed",
  CONFIRMATION_INVALID_LINK: "invalidConfirmation",
  CONFIRMATION_INVALID_PASSWORD: "passwordInvalid",
  CONFIRMATION_EXISTING_ACCOUNT: "existingAccount",
  GOOGLE_LINK_REQUIRED: "googleAccount",
  GOOGLE_CONFIRM_MAILBOX: "googleAccount",
} as const;

function failureDetails(error: unknown): AuthFailure {
  return error && typeof error === "object" ? error as AuthFailure : {};
}

function originalMessage(error: unknown, details: AuthFailure) {
  const message = typeof error === "string" ? error : details.message ?? details.response?.data?.message;
  return Array.isArray(message) ? message.join(" ") : typeof message === "string" ? message : "";
}

export function isGooglePasswordConflict(error: unknown) {
  const details = failureDetails(error);
  const code = details.response?.code;
  if (code === "GOOGLE_LINK_REQUIRED" || code === "GOOGLE_CONFIRM_MAILBOX") return true;
  const message = originalMessage(error, details).toLowerCase();
  return message.includes("un compte existe déjà avec cet email") && message.includes("mot de passe");
}

export function authMessage(error: unknown, stage: AuthStage, locale: string, t: (key: string) => string) {
  const details = failureDetails(error);
  if (locale === "fr") return originalMessage(error, details) || t(stage);

  const code = details.response?.code;
  if (code && Object.hasOwn(errorKeys, code)) return t(errorKeys[code as keyof typeof errorKeys]);
  if (details.status === 429) return t("rateLimited");
  if (details.status === 503) return t("serviceUnavailable");
  if (details.status === 401 && stage === "login") return t("invalidCredentials");
  if (details.status === 400 && stage === "confirm") return t("invalidConfirmation");
  if (details.status === 409 && stage === "confirm") return t("existingAccount");
  if (stage === "google" && isGooglePasswordConflict(error)) return t("googleAccount");
  return t(stage);
}
