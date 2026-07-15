import { describe, expect, it } from "vitest";

import {
  buildLocalizedPath,
  getLocalePrefixForLocale,
  getLocalePrefixFromPathname,
  localizeAppHref,
} from "@/lib/locale-navigation";

describe("locale-navigation", () => {
  it("omits the prefix for the default locale and keeps it for active secondary locales", () => {
    expect(getLocalePrefixForLocale("fr")).toBe("");
    expect(getLocalePrefixForLocale("en")).toBe("/en");
    expect(getLocalePrefixForLocale("es")).toBe("/es");
  });

  it("builds localized app paths without double slashes", () => {
    expect(buildLocalizedPath("/flux", "")).toBe("/flux");
    expect(buildLocalizedPath("/flux", "/en")).toBe("/en/flux");
    expect(buildLocalizedPath("notifications", "/es")).toBe("/es/notifications");
  });

  it("detects the locale prefix from the current pathname", () => {
    expect(getLocalePrefixFromPathname("/en/flux")).toBe("/en");
    expect(getLocalePrefixFromPathname("/es/notifications")).toBe("/es");
    expect(getLocalePrefixFromPathname("/flux")).toBe("");
  });

  it("localizes internal hrefs but leaves absolute and anchor links untouched", () => {
    expect(localizeAppHref("/flux", "/en")).toBe("/en/flux");
    expect(localizeAppHref("notifications", "/es")).toBe("/es/notifications");
    expect(localizeAppHref("https://feedplug.com/demo", "/en")).toBe("https://feedplug.com/demo");
    expect(localizeAppHref("mailto:support@feedplug.com", "/en")).toBe("mailto:support@feedplug.com");
    expect(localizeAppHref("#section-pricing", "/en")).toBe("#section-pricing");
  });
});
