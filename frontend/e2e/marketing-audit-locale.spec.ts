import { expect, test } from "@playwright/test";

const paths = [
  {
    locale: "en", home: "/en", audit: "/en/audit-flux",
    entry: /audit my feed for free/i, heading: "Get a free audit of your product feed.",
    next: "Continue", missing: /Enter your feed source/, shop: "Store URL",
    email: "Email address for your audit", stepTwo: "What should we audit first?",
    submit: "Get my audit", rejected: "Your session expired. Reload the page and try again.",
    confirmed: /Your audit request is confirmed/, connection: "Source connection required",
    unavailable: "Audit not found",
  },
  {
    locale: "fr", home: "/fr", audit: "/audit-flux",
    entry: /auditer mon flux gratuitement/i, heading: "Recevez le diagnostic de votre flux produit, gratuitement.",
    next: "Continuer", missing: /Indiquez votre source de flux/, shop: "URL de la boutique",
    email: "Email (pour recevoir le diagnostic)", stepTwo: "Que faut-il auditer en priorite ?",
    submit: "Recevoir mon diagnostic", rejected: "Session expirée. Rechargez la page puis réessayez.",
    confirmed: /Votre demande d’audit est confirmée/, connection: "Connexion source requise",
    unavailable: "Audit introuvable",
  },
] as const;

for (const copy of paths) {
  test.describe(copy.locale, () => {
    test.use({ locale: copy.locale });
    test(`keeps the audit journey in ${copy.locale} from the home page to confirmation`, async ({ page, baseURL }) => {
      if (!baseURL) throw new Error("Missing local Playwright URL");
      const origin = new URL(baseURL).origin;
      const shareToken = "fixture-audit";
      const submitted: Array<{ locale: string; email: string; shopUrl: string }> = [];
      await page.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.hostname === "challenges.cloudflare.com" && url.pathname === "/turnstile/v0/api.js") {
          return route.fulfill({ contentType: "application/javascript", body: `
            window.turnstile = {
              render(container, options) {
                container.dataset.auditTestLanguage = options.language;
                queueMicrotask(() => options.callback('fake-test-token'));
                return 'synthetic-widget';
              },
              remove() {}
            };` });
        }
        if (url.origin !== origin) return route.abort();
        if (url.pathname === "/feedplug-api/marketing/audits" && request.method() === "POST") {
          submitted.push(request.postDataJSON());
          return route.fulfill(submitted.length === 1
            ? { status: 400, json: { code: "AUDIT_FORM_EXPIRED", message: "Session expirée." } }
            : { status: 201, json: { audit: { shareToken } } });
        }
        if (url.pathname === `/feedplug-api/marketing/audits/${shareToken}`) {
          return route.fulfill({ json: { audit: {
            shareToken, status: "pending_connection", company: "Synthetic Store",
            email: "audit@example.test", locale: copy.locale, connectorType: "SHOPIFY", cmsUsed: "Shopify",
            shopUrl: "https://shop.example.test", catalogSize: 750, targetChannels: ["google_shopping"], report: null,
          } } });
        }
        if (url.pathname === "/feedplug-api/marketing/audits/fixture-missing") {
          return route.fulfill({ status: 404, json: { code: "AUDIT_NOT_FOUND", message: "Audit introuvable" } });
        }
        if (url.pathname.startsWith("/feedplug-api/")) return route.fulfill({ status: 404, json: {} });
        if (url.pathname === copy.audit || url.pathname.startsWith(`${copy.audit}/`)) {
          return route.continue({ headers: { ...request.headers(), "accept-language": copy.locale === "en" ? "fr" : "en" } });
        }
        return route.continue();
      });

      await page.goto(copy.home);
      await expect(page.locator("html")).toHaveAttribute("lang", copy.locale);
      const entry = page.getByRole("link", { name: copy.entry }).first();
      await expect(entry).toHaveAttribute("href", new RegExp(`^${copy.audit}(?:\\?|$)`));
      await entry.click();
      await expect(page.getByRole("heading", { name: copy.heading })).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("lang", copy.locale);
      if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) {
        await expect(page.locator("[data-audit-test-language]")).toHaveAttribute("data-audit-test-language", copy.locale);
      }
      await page.getByRole("button", { name: copy.next, exact: true }).click();
      await expect(page.getByText(copy.missing)).toBeVisible();
      await page.getByLabel(copy.shop, { exact: true }).fill("https://shop.example.test");
      await page.getByLabel(copy.email, { exact: true }).fill("audit@example.test");
      await page.getByRole("button", { name: copy.next, exact: true }).click();
      await expect(page.getByRole("heading", { name: copy.stepTwo })).toBeVisible();
      expect(submitted).toHaveLength(0);
      await page.getByRole("button", { name: copy.submit, exact: true }).click();
      await expect(page.getByText(copy.rejected)).toBeVisible();
      expect(submitted).toHaveLength(1);
      await page.getByRole("button", { name: copy.submit, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${copy.audit}/${shareToken}\\?new=1$`));
      await expect(page.locator("html")).toHaveAttribute("lang", copy.locale);
      await expect(page.getByText(copy.confirmed)).toBeVisible();
      await expect(page.getByText(copy.connection, { exact: true })).toBeVisible();
      expect(submitted).toHaveLength(2);
      for (const request of submitted) {
        expect(request).toMatchObject({ locale: copy.locale, email: "audit@example.test", shopUrl: "https://shop.example.test" });
      }
      await page.goto(`${copy.audit}/fixture-missing`);
      await expect(page.getByText(copy.unavailable, { exact: true })).toBeVisible();
    });
  });
}
