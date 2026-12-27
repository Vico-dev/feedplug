import type { Metadata } from "next";
import { Bricolage_Grotesque, Hanken_Grotesk, Instrument_Serif, JetBrains_Mono } from "next/font/google";
import { getLocale } from "next-intl/server";
import { Suspense } from "react";
import "./globals.css";
import { AuthProviderWrapper } from "./auth-provider-wrapper";
import { ShopifyEmbeddedBridge } from "@/components/shopify/shopify-embedded-bridge";
import GoogleAnalytics from "@/components/analytics/GoogleAnalytics";

const SHOPIFY_API_KEY = process.env.NEXT_PUBLIC_SHOPIFY_API_KEY || "";

const fontDisplay = Bricolage_Grotesque({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  display: "swap",
});

const fontSans = Hanken_Grotesk({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const fontSerif = Instrument_Serif({
  variable: "--font-serif",
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
  display: "swap",
});

const fontMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://feedplug.com"),
  title: {
    default: "FeedPlug - Multi-channel Product Synchronization",
    template: "%s | FeedPlug",
  },
  description: "Centralize and synchronize your product catalogs across all channels",
  // Pas de `icons:` explicite → Next.js auto-détecte :
  //  - src/app/favicon.ico (ICO multi-res 16/32/48, square mark officiel dark)
  //  - src/app/icon.png (PNG 512×512, coins arrondis transparents)
  //  - src/app/apple-icon.png (180×180 full-bleed, iOS applique son propre masque)
  // Source : FeedPlug Design System — feedplug-mark-1200 (dark primary).
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  let locale = "fr";
  try {
    locale = await getLocale();
  } catch {
    // Fallback pour les routes sans contexte i18n (ex: /login)
  }
  return (
    <html lang={locale} suppressHydrationWarning className="light">
      <head>
        {/* En production, start.cjs insère la balise avant le bootstrap Next.js.
            Ce chargement reste disponible quand on utilise directement next dev. */}
        {process.env.NODE_ENV === "development" && SHOPIFY_API_KEY ? (
          <>
            <meta name="shopify-api-key" content={SHOPIFY_API_KEY} />
            <script
              dangerouslySetInnerHTML={{
                __html: `if(/^\\/embedded(?:\\/|$)/.test(location.pathname)){document.write('<script src="https://cdn.shopify.com/shopifycloud/app-bridge.js"><\\/script>');}`,
              }}
            />
          </>
        ) : null}
      </head>
      <body
        suppressHydrationWarning
        className={`${fontDisplay.variable} ${fontSans.variable} ${fontSerif.variable} ${fontMono.variable} antialiased`}
      >
        <AuthProviderWrapper>
          <Suspense fallback={null}>
            <ShopifyEmbeddedBridge />
          </Suspense>
          {/* GTM + bannière cookies montés globalement : couvre tout le funnel
              (register, choose-plan, dashboard…), pas seulement le marketing.
              Exclut /embedded via un garde interne. GTM ne charge qu'après consentement. */}
          <Suspense fallback={null}>
            <GoogleAnalytics />
          </Suspense>
          {children}
        </AuthProviderWrapper>
      </body>
    </html>
  );
}
