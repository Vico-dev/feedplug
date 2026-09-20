import { PRODUCT_TIERS, CHANNEL_OPTIONS, type ProductTier, type ChannelCount } from '@/config/pricing-grid-v2';
import { apiClient } from '@/lib/api';

export const CHOOSE_PLAN_DRAFT_KEY = 'feedplug_choose_plan_draft_v1';
export const PLAN_SELECTION_KEY = 'feedplug_plan_selection_v1';

export interface PlanSelection {
  productTier: ProductTier;
  channelCount: ChannelCount;
  addonIA: boolean;
}

export function parsePlanSelection(value: unknown): PlanSelection | null {
  if (!value || typeof value !== 'object') return null;
  const { productTier, channelCount, addonIA } = value as Record<string, unknown>;
  if (!PRODUCT_TIERS.includes(productTier as ProductTier)
    || !CHANNEL_OPTIONS.includes(channelCount as ChannelCount)
    || typeof addonIA !== 'boolean') return null;
  return { productTier: productTier as ProductTier, channelCount: channelCount as ChannelCount, addonIA };
}

export function planSelectionFromSearch(params: { get(name: string): string | null }): PlanSelection | null {
  const addon = params.get('addonIA');
  return parsePlanSelection({
    productTier: Number(params.get('productTier')),
    channelCount: Number(params.get('channelCount')),
    addonIA: addon === '1' ? true : addon === '0' ? false : null,
  });
}

export function buildPlanRegistrationHref(selection: PlanSelection): string {
  return `/register?${new URLSearchParams({
    productTier: String(selection.productTier),
    channelCount: String(selection.channelCount),
    addonIA: selection.addonIA ? '1' : '0',
  })}`;
}

export function rememberPlanSelection(selection: PlanSelection): void {
  try {
    window.sessionStorage.setItem(PLAN_SELECTION_KEY, JSON.stringify(selection));
    // Une nouvelle sélection explicite remplace le forfait du brouillon, pas son adresse.
    const raw = window.sessionStorage.getItem(CHOOSE_PLAN_DRAFT_KEY);
    const draft = raw ? JSON.parse(raw) : {};
    window.sessionStorage.setItem(CHOOSE_PLAN_DRAFT_KEY, JSON.stringify({ ...draft, ...selection, step: 1 }));
  } catch {
    // Le stockage privé peut être indisponible ; les paramètres et le compte restent utilisables.
  }
}

/** Conserve un choix commercial, sans modifier les droits ni créer d'abonnement. */
export async function saveAccountPlanSelection(selection: PlanSelection): Promise<void> {
  const progress = await apiClient.get<{ currentStep: string; completedSteps: string[] }>('/onboarding/progress');
  await apiClient.put('/onboarding/progress', {
    currentStep: progress.data.currentStep,
    completedSteps: progress.data.completedSteps,
    collectedData: { planSelection: selection },
  });
}
