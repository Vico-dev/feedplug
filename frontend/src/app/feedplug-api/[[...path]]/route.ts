import { NextRequest } from "next/server";
import { FEEDPLUG_PROXY_PATH, getBackendApiBaseUrl } from "@/config/api";

/**
 * Proxy API FeedPlug — même origine, plus de CORS.
 * Chemin /feedplug-api (PAS sous /api/) pour éviter que le load balancer
 * n'envoie les requêtes au backend (qui n'a que /api/v1/* → 404).
 */
const BACKEND_BASE = getBackendApiBaseUrl();
const PROXY_PREFIX = FEEDPLUG_PROXY_PATH;
const ACCESS_COOKIE = "fp_access_token";
const REFRESH_COOKIE = "fp_refresh_token";
const PUBLIC_AUTH_TOKEN_PATHS = new Set([
  "auth/login",
  "auth/register",
  "auth/verify-email",
  "auth/google",
  "auth/accept-invitation",
  "auth/refresh",
]);
const AUTH_TOKEN_PATHS = new Set([...PUBLIC_AUTH_TOKEN_PATHS, "auth/me/password"]);
const LOGOUT_PATH = "auth/logout";
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const API_CONTENT_TYPES = new Set([
  "application/octet-stream",
  "application/pdf",
  "text/csv",
  "text/plain",
  "text/tab-separated-values",
]);

// Méthodes qui modifient l'état → soumises à la protection CSRF.
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// Origines autorisées à effectuer des mutations via le proxy cookie→bearer.
// L'embedded Shopify utilise `Authorization: Bearer <session_token>` explicite
// (pas le cookie), donc ne passe pas par ce contrôle.
const ALLOWED_ORIGIN_HOSTS = new Set([
  "feedplug.com",
  "www.feedplug.com",
  "app.feedplug.com",
]);

function isAllowedOrigin(origin: string | null, requestHost: string | null): boolean {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (requestHost && u.host === requestHost) return true;
    if (ALLOWED_ORIGIN_HOSTS.has(u.host)) return true;
    if (process.env.NODE_ENV !== "production" && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(u.host)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export const dynamic = "force-dynamic";

function applyNoStore(headers: Headers): Headers {
  headers.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  headers.set("Pragma", "no-cache");
  headers.set("Expires", "0");
  headers.set("X-Content-Type-Options", "nosniff");
  return headers;
}

function upstreamError(message: string): Response {
  return new Response(JSON.stringify({ message }), {
    status: 502,
    headers: applyNoStore(new Headers({ "Content-Type": "application/json" })),
  });
}

function discardResponseBody(response: Response): void {
  void response.body?.cancel().catch(() => undefined);
}

function getNavigationLocation(path: string, method: string, location: string | null): string | null {
  if ((method !== "GET" && method !== "HEAD") || !/^comparator\/visit\/[^/]+$/.test(path) || !location) {
    return null;
  }
  try {
    const destination = new URL(location);
    if ((destination.protocol === "https:" || destination.protocol === "http:") && !destination.username && !destination.password) {
      return destination.href;
    }
  } catch {
    return null;
  }
  return null;
}

function isSecureRequest(request: Request): boolean {
  try {
    const url = new URL(request.url, "http://localhost");
    return url.protocol === "https:";
  } catch {
    return process.env.NODE_ENV === "production";
  }
}

function getCookieValue(request: Request, name: string): string | null {
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(new RegExp(`(?:^|; )${name}=([^;]+)`));
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function buildAuthCookie(name: string, value: string, request: Request): string {
  const secure = isSecureRequest(request);
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    secure ? "SameSite=None" : "SameSite=Lax",
    "Max-Age=2592000",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

function buildExpiredCookie(name: string, request: Request): string {
  const secure = isSecureRequest(request);
  const parts = [
    `${name}=`,
    "Path=/",
    "HttpOnly",
    secure ? "SameSite=None" : "SameSite=Lax",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "Max-Age=0",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

function stripTokensFromPayload(payload: unknown): unknown {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return payload;
  }
  const clone = { ...(payload as Record<string, unknown>) };
  delete clone.accessToken;
  delete clone.refreshToken;
  delete clone.token;
  return clone;
}

function getPathFromUrl(request: Request): string | null {
  try {
    const url = new URL(request.url, "http://localhost");
    const pathname = url.pathname || "";
    if (!pathname.startsWith(PROXY_PREFIX)) return null;
    const rest = pathname.slice(PROXY_PREFIX.length).replace(/^\/+/, "").trim();
    return rest || null;
  } catch {
    return null;
  }
}

type RouteContext = { params: Promise<{ path?: string[] }> };

async function proxyRequest(
  request: NextRequest,
  pathSegments: string[] | undefined
): Promise<Response> {
  let path: string | null = pathSegments?.length ? pathSegments.join("/") : null;
  if (!path) path = getPathFromUrl(request);
  if (!path) {
    return new Response(JSON.stringify({ message: "Proxy path required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Anti-traversal : un segment `..` (ou sa forme encodée) laisserait l'URL finale
  // s'échapper du préfixe /api/v1 et atteindre n'importe quel chemin du backend
  // (ex. /internal/*, /api/docs). On rejette avant de construire l'URL, puis on
  // vérifie que le pathname résolu reste bien sous BACKEND_BASE.
  if (/(?:^|\/)\.\.(?:\/|$)/.test(path) || /%2e%2e/i.test(path)) {
    return new Response(JSON.stringify({ message: "Invalid proxy path" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const url = new URL(request.url, "http://localhost");
  const search = url.searchParams.toString();
  const backendUrl = `${BACKEND_BASE}/${path}${search ? `?${search}` : ""}`;

  // Défense en profondeur : après normalisation par URL(), le chemin final doit
  // toujours commencer par le pathname de BACKEND_BASE (+ "/").
  try {
    const resolved = new URL(backendUrl);
    const base = new URL(BACKEND_BASE);
    const basePath = base.pathname.replace(/\/+$/, "");
    if (resolved.origin !== base.origin || !resolved.pathname.startsWith(`${basePath}/`)) {
      return new Response(JSON.stringify({ message: "Invalid proxy path" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
  } catch {
    return new Response(JSON.stringify({ message: "Invalid proxy path" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
  const method = request.method;
  const headers = new Headers();

  const forwardHeaders = ["authorization", "content-type", "accept", "x-forwarded-for", "x-real-ip"];
  request.headers.forEach((value, key) => {
    if (forwardHeaders.includes(key.toLowerCase())) {
      headers.set(key, value);
    }
  });

  const explicitBearer = headers.has("authorization");
  if (!explicitBearer) {
    const accessToken = getCookieValue(request, ACCESS_COOKIE);
    if (accessToken) {
      headers.set("authorization", `Bearer ${accessToken}`);
    }
  }

  // Protection CSRF : le proxy convertit le cookie en Authorization Bearer.
  // Cookie fp_access_token est SameSite=None (requis pour iframe Shopify),
  // donc un POST cross-origin l'envoie. Sans cette garde, un site tiers peut
  // déclencher des mutations (delete feed, change plan…).
  // Règle : sur une mutation où l'auth provient du cookie (pas d'un Bearer
  // explicite), on exige une Origin dans la liste blanche FeedPlug.
  const origin = request.headers.get("origin");
  const requestHost = request.headers.get("host");
  const refreshToken = getCookieValue(request, REFRESH_COOKIE);
  const sessionMutation = !PUBLIC_AUTH_TOKEN_PATHS.has(path)
    && (headers.has("authorization") || (path === LOGOUT_PATH && Boolean(refreshToken)));
  if (
    MUTATING_METHODS.has(method) &&
    !explicitBearer &&
    (sessionMutation || (Boolean(origin) && PUBLIC_AUTH_TOKEN_PATHS.has(path))) &&
    !isAllowedOrigin(origin, requestHost)
  ) {
    return new Response(
      JSON.stringify({ message: "Origine non autorisée" }),
      { status: 403, headers: { "Content-Type": "application/json" } },
    );
  }

  let body: string | undefined;
  if (method !== "GET" && method !== "HEAD") {
    try {
      body = await request.text();
    } catch {
      body = undefined;
    }
  }

  if (path === "auth/refresh" || path === LOGOUT_PATH) {
    let parsedBody: Record<string, unknown> = {};
    if (body && body.length > 0) {
      try {
        parsedBody = JSON.parse(body);
      } catch {
        parsedBody = {};
      }
    }
    if (refreshToken && !parsedBody?.refreshToken) {
      body = JSON.stringify({ ...parsedBody, refreshToken });
      headers.set("content-type", "application/json");
    }
  }

  const init: RequestInit = {
    method,
    headers,
    body: body && body.length > 0 ? body : undefined,
    cache: "no-store",
    redirect: "manual",
  };

  try {
    const res = await fetch(backendUrl, init);
    if (path === LOGOUT_PATH) {
      discardResponseBody(res);
      return expireSessionCookies(request);
    }

    if (REDIRECT_STATUSES.has(res.status)) {
      const location = getNavigationLocation(path, method, res.headers.get("location"));
      discardResponseBody(res);
      if (!location) return upstreamError("Redirection backend non autorisée");
      return new Response(null, {
        status: res.status,
        headers: applyNoStore(new Headers({ Location: location, "Referrer-Policy": "no-referrer" })),
      });
    }

    const contentType = res.headers.get("content-type") || "";
    const mimeType = contentType.split(";", 1)[0].trim().toLowerCase();
    const isJson = mimeType === "application/json" || /^application\/[\w.+-]+\+json$/.test(mimeType);
    if ((res.body || contentType) && !isJson && !API_CONTENT_TYPES.has(mimeType)) {
      discardResponseBody(res);
      return upstreamError("Type de réponse backend non autorisé");
    }
    // Lire en arrayBuffer (pas text()) pour préserver les bytes binaires :
    // res.text() décode en UTF-8 et corrompt les PDF / images / CSV avec accents.
    // Bug historique : PDF audit-flux retourné comme texte UTF-8 → bytes massacrés
    // → Chrome affichait une page blanche malgré un content-type application/pdf.
    const responseBuffer = await res.arrayBuffer();
    const responseHeaders = applyNoStore(new Headers());
    if (contentType) responseHeaders.set("Content-Type", contentType);
    // Preserve Content-Disposition pour les téléchargements (attachments).
    const disposition = res.headers.get("content-disposition") || (mimeType === "application/octet-stream" ? "attachment" : null);
    if (disposition) responseHeaders.set("Content-Disposition", disposition);

    if (AUTH_TOKEN_PATHS.has(path) && isJson && res.body) {
      const responseText = new TextDecoder().decode(responseBuffer);
      let payload: unknown;
      try {
        payload = responseText ? JSON.parse(responseText) : {};
      } catch {
        payload = {};
      }

      if (res.ok && payload && typeof payload === "object") {
        const authPayload = payload as Record<string, unknown>;
        if (typeof authPayload.accessToken === "string") {
          responseHeaders.append("Set-Cookie", buildAuthCookie(ACCESS_COOKIE, authPayload.accessToken, request));
        }
        if (typeof authPayload.refreshToken === "string") {
          responseHeaders.append("Set-Cookie", buildAuthCookie(REFRESH_COOKIE, authPayload.refreshToken, request));
        }
      }

      const sanitized = stripTokensFromPayload(payload);
      return new Response(JSON.stringify(sanitized), {
        status: res.status,
        statusText: res.statusText,
        headers: responseHeaders,
      });
    }

    return new Response(responseBuffer.byteLength > 0 ? responseBuffer : null, {
      status: res.status,
      statusText: res.statusText,
      headers: responseHeaders,
    });
  } catch (err) {
    console.error("[feedplug-proxy] Backend request failed:", err);
    if (path === LOGOUT_PATH) return expireSessionCookies(request);
    return upstreamError("Impossible de joindre le serveur. Réessayez dans quelques instants.");
  }
}

function expireSessionCookies(request: NextRequest): Response {
  const headers = new Headers();
  headers.append("Set-Cookie", buildExpiredCookie(ACCESS_COOKIE, request));
  headers.append("Set-Cookie", buildExpiredCookie(REFRESH_COOKIE, request));
  applyNoStore(headers);
  return new Response(null, { status: 204, headers });
}

async function getPathSegments(context: RouteContext | undefined): Promise<string[] | undefined> {
  if (!context?.params) return undefined;
  const params = await context.params;
  const p = params?.path;
  return Array.isArray(p) && p.length > 0 ? p : undefined;
}

export async function GET(request: NextRequest, context: RouteContext) {
  return proxyRequest(request, await getPathSegments(context));
}
export async function POST(request: NextRequest, context: RouteContext) {
  return proxyRequest(request, await getPathSegments(context));
}
export async function PUT(request: NextRequest, context: RouteContext) {
  return proxyRequest(request, await getPathSegments(context));
}
export async function PATCH(request: NextRequest, context: RouteContext) {
  return proxyRequest(request, await getPathSegments(context));
}
export async function DELETE(request: NextRequest, context: RouteContext) {
  return proxyRequest(request, await getPathSegments(context));
}
export async function OPTIONS() {
  return new Response(null, { status: 204 });
}
