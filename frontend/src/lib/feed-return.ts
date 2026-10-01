import { appendShopifyEmbeddedParams } from "./shopify-navigation";

export function withFeedReturn(path: string, feedId?: string | null) {
  if (!feedId) return path;
  const [pathname, query = ""] = path.split("?", 2);
  const params = new URLSearchParams(query);
  params.set("fromFeed", feedId);
  return `${pathname}?${params}`;
}

/** Accept a feed identifier only, never an arbitrary return URL. */
export function getFeedReturnHref(search: string, localePrefix: string) {
  const params = new URLSearchParams(search);
  const feed = params.get("fromFeed");
  if (!feed || feed.length > 200) return null;
  return appendShopifyEmbeddedParams(`${localePrefix}/flux?feed=${encodeURIComponent(feed)}`, params);
}
