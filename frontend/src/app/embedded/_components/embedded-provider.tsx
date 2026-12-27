"use client";

import { AppProvider } from "@shopify/polaris";
import enTranslations from "@shopify/polaris/locales/en.json";
import frTranslations from "@shopify/polaris/locales/fr.json";
import esTranslations from "@shopify/polaris/locales/es.json";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import * as Sentry from "@sentry/nextjs";
import type { LinkLikeComponentProps } from "@shopify/polaris/build/ts/src/utilities/link";
import { EmbeddedWebVitals } from "./embedded-web-vitals";
import { EmbeddedLocaleContext, pickLocale } from "../_locale";

const translations = { en: enTranslations, fr: frTranslations, es: esTranslations };

/**
 * Adapter pour que les composants Polaris (Link, Button as a link) utilisent
 * next/link, ce qui permet la navigation App Bridge-friendly (sans recharger
 * l'iframe) tout en respectant les conventions Polaris.
 */
function PolarisLink({
  children,
  url,
  external,
  target,
  ref: _ref,
  ...rest
}: LinkLikeComponentProps) {
  void _ref;
  if (external || /^https?:\/\//.test(url)) {
    return (
      <a {...rest} href={url} target={external ? "_blank" : target} rel={external ? "noopener noreferrer" : rest.rel}>
        {children}
      </a>
    );
  }
  return (
    <Link href={url} target={target} {...rest}>
      {children}
    </Link>
  );
}

export function EmbeddedProvider({ children }: { children: React.ReactNode }) {
  const searchParams = useSearchParams();
  const requestedLocale = searchParams.get("locale");
  const [lastLocale, setLastLocale] = useState(() => pickLocale(requestedLocale));
  const locale = requestedLocale ? pickLocale(requestedLocale) : lastLocale;
  // The embedded layout stays mounted when an in-app link drops the query.
  if (locale !== lastLocale) setLastLocale(locale);

  // Enrichit le scope Sentry avec le shop Shopify pour faciliter le debug
  // des erreurs embedded ("quel merchant a vu ce crash ?").
  const shop = searchParams.get("shop") || "";
  useEffect(() => {
    if (!shop) return;
    Sentry.setTag("shopify.shop", shop);
    Sentry.setContext("shopify_embedded", { shop, locale });
    return () => {
      Sentry.setTag("shopify.shop", undefined);
    };
  }, [shop, locale]);

  return (
    <EmbeddedLocaleContext.Provider value={locale}>
      <AppProvider i18n={translations[locale]} linkComponent={PolarisLink}>
        <EmbeddedWebVitals />
        {children}
      </AppProvider>
    </EmbeddedLocaleContext.Provider>
  );
}
