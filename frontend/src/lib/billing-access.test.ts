import { describe, expect, it } from 'vitest';
import { getBillingAccessRedirect } from './billing-access';

const now = new Date('2026-09-18T12:00:00Z').getTime();

describe('restricted billing access', () => {
  it('keeps localized invoices, payment recovery and support contact accessible', () => {
    for (const billingStatus of ['pending', 'payment_failed', null]) {
      for (const path of ['/facturation', '/fr/facturation', '/en/facturation']) {
        expect(getBillingAccessRedirect({ billingStatus, trialEndsAt: '2026-01-01' }, path, now)).toBeNull();
      }
    }
  });
  it('sends an unpaid subscriber to recovery instead of a second subscription', () => {
    expect(getBillingAccessRedirect({ billingStatus: 'payment_failed', paymentGraceUntil: '2026-09-17' }, '/catalogue', now)).toBe('/facturation');
    expect(getBillingAccessRedirect({ billingStatus: 'pending' }, '/en/sources', now)).toBe('/facturation');
  });
  it('keeps access during the payment grace period or an active trial', () => {
    expect(getBillingAccessRedirect({ billingStatus: 'pending', paymentGraceUntil: '2026-09-20' }, '/catalogue', now)).toBeNull();
    expect(getBillingAccessRedirect({ trialEndsAt: '2026-09-20' }, '/catalogue', now)).toBeNull();
  });
  it('offers a subscription only after an expired trial', () => {
    expect(getBillingAccessRedirect({ trialEndsAt: '2026-09-17' }, '/catalogue', now)).toBe('/choose-plan');
    expect(getBillingAccessRedirect({ billingStatus: 'active' }, '/catalogue', now)).toBeNull();
  });
});
