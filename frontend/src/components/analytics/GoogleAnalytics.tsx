"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { useState, useEffect, useCallback } from "react";
import CookieConsent from "./CookieConsent";

const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID || "GTM-KTF5X89N";
const CONSUMER_ROUTE_SEGMENTS = new Set([
  "comparateur",
  "comparateur-v2",
  "compte",
  "deals",
  "rayon",
  "cookies",
  "confidentialite",
  "transparence",
  "mentions-legales",
  "cgu",
]);

// Clé du consentement CONSO, persistée par la bannière du comparateur
// (components/comparateur/cookie-consent.tsx) : 'all' | 'essential' en
// localStorage + cookie 1st-party, avec un CustomEvent 'cmp-consent' au choix.
const CMP_CONSENT_KEY = "cmp_cookie_consent";

// Hôtes conso (apex) : la bannière du comparateur y est montée par le layout
// (comparateur) et pilote seule le consentement. On n'y affiche donc PAS la
// bannière marketing (sinon double bannière). Sur pro./app./run.app/localhost,
// la bannière marketing reste le mécanisme existant (clé feedplug_cookie_consent).
function isConsumerHostname(hostname: string) {
  return hostname === "feedplug.com" || hostname === "www.feedplug.com";
}

function isLocaleSegment(segment: string) {
  return /^[a-z]{2}(?:-[A-Z]{2})?$/.test(segment);
}

function isConsumerPath(pathname: string | null) {
  if (!pathname) return false;

  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 0) return false;

  const rootSegment =
    segments.length > 1 && isLocaleSegment(segments[0]) ? segments[1] : segments[0];

  return CONSUMER_ROUTE_SEGMENTS.has(rootSegment);
}

export default function GoogleAnalytics() {
  const pathname = usePathname();
  const [consentGiven, setConsentGiven] = useState(false);
  const [consumerHost, setConsumerHost] = useState(false);
  const consumerPath = isConsumerPath(pathname);

  // Deux signaux de consentement cohabitent (OU logique) :
  //  - marketing B2B : bannière ./CookieConsent (callbacks onAccept/onRefuse,
  //    clé feedplug_cookie_consent) — mécanisme historique, inchangé ;
  //  - conso comparateur : clé cmp_cookie_consent ('all' = accepté) lue au
  //    montage + event 'cmp-consent' dispatché en live par la bannière conso.
  useEffect(() => {
    let cancelled = false;
    let shouldEnableConsent = false;

    try {
      shouldEnableConsent = localStorage.getItem(CMP_CONSENT_KEY) === "all";
    } catch {
      /* stockage indisponible : on reste sur "pas de consentement" */
    }

    const shouldUseConsumerHost = isConsumerHostname(window.location.hostname);
    queueMicrotask(() => {
      if (cancelled) return;
      if (shouldEnableConsent) setConsentGiven(true);
      if (shouldUseConsumerHost) setConsumerHost(true);
    });

    const onCmpConsent = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail === "all") setConsentGiven(true);
      else if (detail === "essential") setConsentGiven(false);
    };
    window.addEventListener("cmp-consent", onCmpConsent);
    return () => {
      cancelled = true;
      window.removeEventListener("cmp-consent", onCmpConsent);
    };
  }, []);

  const handleAccept = useCallback(() => {
    setConsentGiven(true);
  }, []);

  const handleRefuse = useCallback(() => {
    setConsentGiven(false);
  }, []);

  // Pas de GTM ni de bannière cookies dans l'iframe Shopify embarquée
  // (contexte admin Shopify, consentement géré hors de notre périmètre).
  if (pathname?.startsWith("/embedded")) return null;

  return (
    <>
      {/* GTM only loads after cookie consent (bannière marketing OU conso) */}
      {consentGiven && GTM_ID && (
        <>
          <Script id="gtm-init" strategy="afterInteractive">
            {`
              (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
              new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
              j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
              'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
              })(window,document,'script','dataLayer','${GTM_ID}');
            `}
          </Script>
          <noscript>
            <iframe
              src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`}
              height="0"
              width="0"
              style={{ display: "none", visibility: "hidden" }}
            />
          </noscript>
        </>
      )}
      {!(consumerHost || consumerPath) && (
        <CookieConsent onAccept={handleAccept} onRefuse={handleRefuse} />
      )}
    </>
  );
}

// Push custom events to dataLayer
export function trackEvent(event: string, params?: Record<string, string | number | boolean>) {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event, ...params });
}
