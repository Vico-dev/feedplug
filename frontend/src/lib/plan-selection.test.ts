import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from './api';
import {
  buildPlanRegistrationHref, CHOOSE_PLAN_DRAFT_KEY, PLAN_SELECTION_KEY,
  parsePlanSelection, planSelectionFromSearch, rememberPlanSelection, saveAccountPlanSelection,
} from './plan-selection';

vi.mock('./api', () => ({ apiClient: { get: vi.fn(), put: vi.fn() } }));

describe('pricing selection across registration and checkout', () => {
  const selection = { productTier: 2500, channelCount: 3, addonIA: true } as const;
  beforeEach(() => { sessionStorage.clear(); vi.clearAllMocks(); });

  it('preserves the complete quote in a URL across marketing/app domains', () => {
    const url = new URL(buildPlanRegistrationHref(selection), 'https://app.feedplug.com');
    expect(url.pathname).toBe('/register');
    expect(planSelectionFromSearch(url.searchParams)).toEqual(selection);
  });
  it('rejects malformed or out-of-grid query values', () => {
    for (const query of ['', 'productTier=5000&channelCount=3&addonIA=1', 'productTier=2500&channelCount=1.5&addonIA=1', 'productTier=2500&channelCount=3&addonIA=invalid']) {
      expect(planSelectionFromSearch(new URLSearchParams(query))).toBeNull();
    }
    expect(parsePlanSelection({ ...selection, addonIA: 'false' })).toBeNull();
  });
  it('replaces an older quote while retaining billing details for checkout', () => {
    sessionStorage.setItem(CHOOSE_PLAN_DRAFT_KEY, JSON.stringify({ productTier: 100, channelCount: 1, addonIA: false, step: 3, billing: { companyName: 'My shop' } }));
    rememberPlanSelection(selection);
    expect(JSON.parse(sessionStorage.getItem(CHOOSE_PLAN_DRAFT_KEY)!)).toEqual({ ...selection, step: 1, billing: { companyName: 'My shop' } });
    expect(JSON.parse(sessionStorage.getItem(PLAN_SELECTION_KEY)!)).toEqual(selection);
  });
  it('saves the quote on the account without resetting onboarding or activating billing', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ status: 200, data: { currentStep: 'connect', completedSteps: ['welcome'] } });
    await saveAccountPlanSelection(selection);
    expect(apiClient.put).toHaveBeenCalledExactlyOnceWith('/onboarding/progress', {
      currentStep: 'connect', completedSteps: ['welcome'], collectedData: { planSelection: selection },
    });
  });
});
