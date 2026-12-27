/**
 * Les prix ci-dessous sont les prix de référence configurés dans Shopify
 * Partners. Shopify affiche la conversion éventuelle et confirme le montant
 * facturé sur sa page de sélection.
 */

export const SHOPIFY_PLAN_CURRENCY = "USD";
export type ShopifyPlanHandle = "starter" | "pro" | "business" | "premium";

export type ShopifyPlan = {
  handle: ShopifyPlanHandle;
  name: string;
  tagline: string;
  priceAmount: number;
  trialDays: number;
  productsLimit: number;
  channelsLimit: number;
  includesAI: boolean;
  features: string[];
  recommended?: boolean;
};

export const SHOPIFY_PLANS: readonly ShopifyPlan[] = [
  {
    handle: "starter",
    name: "Starter",
    tagline: "Pour commencer Google Shopping",
    priceAmount: 29,
    trialDays: 14,
    productsLimit: 100,
    channelsLimit: 1,
    includesAI: false,
    features: [
      "Jusqu'à 100 produits",
      "1 canal d'export (Google Shopping)",
      "Synchronisation continue",
      "Diagnostic qualité automatique",
    ],
  },
  {
    handle: "pro",
    name: "Pro",
    tagline: "La majorité des boutiques",
    priceAmount: 79,
    trialDays: 14,
    productsLimit: 1000,
    channelsLimit: 2,
    includesAI: false,
    features: [
      "Jusqu'à 1 000 produits",
      "2 canaux d'export (Google + Bing ou Amazon)",
      "Synchronisation continue",
      "Diagnostic qualité + corrections suggérées",
      "Support email prioritaire",
    ],
    recommended: true,
  },
  {
    handle: "business",
    name: "Business",
    tagline: "Catalogues larges + IA",
    priceAmount: 199,
    trialDays: 14,
    productsLimit: 10000,
    channelsLimit: 3,
    includesAI: true,
    features: [
      "Jusqu'à 10 000 produits",
      "3 canaux d'export",
      "Pack IA inclus : optimisation titres + génération images",
      "Diagnostic qualité avancé",
      "Support email prioritaire",
    ],
  },
  {
    handle: "premium",
    name: "Premium",
    tagline: "Catalogues massifs, marketplaces multiples",
    priceAmount: 499,
    trialDays: 0,
    productsLimit: 50000,
    channelsLimit: 5,
    includesAI: true,
    features: [
      "Jusqu'à 50 000 produits",
      "5 canaux d'export",
      "Pack IA inclus",
      "Diagnostic + audit qualité avancé",
      "Support dédié",
    ],
  },
] as const;

export function findShopifyPlan(handle: string): ShopifyPlan | null {
  return SHOPIFY_PLANS.find((p) => p.handle === handle) ?? null;
}
