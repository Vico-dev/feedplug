import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";

vi.mock("@/config/api", () => ({
  FEEDPLUG_PROXY_PATH: "/feedplug-api",
  getBackendApiBaseUrl: () => "https://backend.example.test/api/v1",
}));

const appOrigin = "https://app.example.test";
const backend = vi.fn<typeof fetch>();

function context(path: string) {
  return { params: Promise.resolve({ path: path.split("/") }) };
}

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  const headers = new Headers(init?.headers);
  headers.set("Host", new URL(appOrigin).host);
  return new NextRequest(`${appOrigin}/feedplug-api/${path}`, { ...init, headers });
}

beforeEach(() => {
  backend.mockReset();
  vi.stubGlobal("fetch", backend);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("FeedPlug API proxy response handling", () => {
  it("sets protected, non-cacheable responses for ordinary backend JSON", async () => {
    backend.mockResolvedValueOnce(Response.json({ ready: true }));
    const response = await GET(request("health"), context("health"));
    expect(await response.json()).toEqual({ ready: true });
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("preserves PDF bytes and attachment metadata", async () => {
    const data = new Uint8Array([37, 80, 68, 70, 10, 255]);
    backend.mockResolvedValueOnce(new Response(data, { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="audit.pdf"',
    } }));
    const path = "marketing/audits/test-audit/pdf";
    const response = await GET(request(path), context(path));
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="audit.pdf"');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(data);
  });

  it("returns a JSON error when the backend answers with an HTML page", async () => {
    backend.mockResolvedValueOnce(new Response("Service unavailable", { headers: {
      "Content-Type": "text/html",
    } }));
    const response = await GET(request("health"), context("health"));
    expect(response.status).toBe(502);
    expect(response.headers.get("Content-Type")).toBe("application/json");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("preserves the redirect meant for a merchant visit", async () => {
    const merchantUrl = "https://merchant.example.test/product";
    backend.mockResolvedValueOnce(Response.redirect(merchantUrl, 302));
    const path = "comparator/visit/example";
    const response = await GET(request(path), context(path));
    expect(backend).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ redirect: "manual" }));
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(merchantUrl);
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
  });

  it("treats a redirect on a JSON route as an upstream error", async () => {
    backend.mockResolvedValueOnce(Response.redirect("https://backend.example.test/login", 302));
    const response = await GET(request("health"), context("health"));
    expect(response.status).toBe(502);
    expect(response.headers.has("Location")).toBe(false);
  });
});

describe("FeedPlug API proxy session handling", () => {
  it("stores replacement session tokens in cookies after a password change", async () => {
    backend.mockResolvedValueOnce(Response.json({ accessToken: "fixture-access", refreshToken: "fixture-refresh", success: true }));
    const path = "auth/me/password";
    const response = await POST(request(path, { method: "POST", headers: {
      "Origin": appOrigin,
      "Cookie": "fp_access_token=fixture-previous-access",
    } }), context(path));
    expect(await response.json()).toEqual({ success: true });
    for (const cookie of response.headers.getSetCookie()) expect(cookie).toContain("HttpOnly");
    expect(response.headers.getSetCookie()).toEqual([
      expect.stringContaining("fp_access_token=fixture-access"),
      expect.stringContaining("fp_refresh_token=fixture-refresh"),
    ]);
  });

  it("requires the browser origin for a logout authenticated by a session cookie", async () => {
    const path = "auth/logout";
    const response = await POST(request(path, { method: "POST", headers: {
      "Cookie": "fp_refresh_token=fixture-refresh",
    } }), context(path));
    expect(response.status).toBe(403);
    expect(backend).not.toHaveBeenCalled();
  });

  it("clears the session cookies when logout encounters a backend outage", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    backend.mockRejectedValueOnce(new Error("Local backend unavailable"));
    const path = "auth/logout";
    const response = await POST(request(path, { method: "POST", headers: {
      "Origin": appOrigin,
      "Cookie": "fp_refresh_token=fixture-refresh",
    } }), context(path));
    expect(backend).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      body: JSON.stringify({ refreshToken: "fixture-refresh" }),
    }));
    expect(response.status).toBe(204);
    expect(response.headers.getSetCookie()).toEqual([
      expect.stringMatching(/^fp_access_token=.*Max-Age=0/),
      expect.stringMatching(/^fp_refresh_token=.*Max-Age=0/),
    ]);
  });
});
