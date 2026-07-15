import type { NextConfig } from "next";
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n.ts');

// Durcissement audit 04/07/2026 (non-bloquants) : CSP + HSTS + headers de base.
// Surfaces externes autorisées : GTM/GA (analytics sous consentement), Turnstile
// (anti-bot register/login), Google Sign-In, Shopify app-bridge (/embedded).
// img-src https: est volontairement large : les images produit du comparateur
// viennent des domaines arbitraires des marchands.
// 'unsafe-inline' requis par les scripts inline Next/GTM — pas de nonce à ce stade.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com https://challenges.cloudflare.com https://accounts.google.com https://cdn.shopify.com",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://api.feedplug.com https://feedplug-backend-marketing-771607738477.europe-west1.run.app https://www.google-analytics.com https://region1.google-analytics.com https://stats.g.doubleclick.net https://www.googletagmanager.com https://challenges.cloudflare.com https://accounts.google.com",
  "frame-src https://challenges.cloudflare.com https://accounts.google.com https://www.googletagmanager.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com",
].join('; ');

const SECURITY_HEADERS = [
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        // Tout le site SAUF /embedded : personne ne peut nous mettre en iframe.
        source: '/((?!embedded).*)',
        headers: [
          ...SECURITY_HEADERS,
          { key: 'Content-Security-Policy', value: `${CSP}; frame-ancestors 'self'` },
        ],
      },
      {
        // /embedded vit DANS l'admin Shopify : frame-ancestors doit l'autoriser.
        source: '/embedded/:path*',
        headers: [
          ...SECURITY_HEADERS,
          { key: 'Content-Security-Policy', value: `${CSP}; frame-ancestors https://admin.shopify.com https://*.myshopify.com` },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'cdn.worldvectorlogo.com',
        port: '',
        pathname: '/logos/**',
      },
    ],
  },
  turbopack: {
    root: process.cwd(),
  },
};

export default withNextIntl(nextConfig);
