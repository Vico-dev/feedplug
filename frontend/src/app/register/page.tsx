"use client";

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { authMessage, isGooglePasswordConflict } from '@/lib/auth-message';
import { useAuth } from '@/hooks/use-auth';
import { Eye, EyeOff, Mail, Lock, User, ArrowRight } from 'lucide-react';
import GoogleAuth from '@/components/auth/google-auth';
import { hasGoogleAuth } from '@/lib/google-auth';
import TurnstileWidget from '@/components/auth/turnstile-widget';
import AuthPageShell from '@/components/auth/AuthPageShell';
import { Button } from '@/components/ui/button';
import { trackEvent } from '@/components/analytics/GoogleAnalytics';
import { buildLocalizedPath, getLocalePrefixForLocale } from '@/lib/locale-navigation';
import { planSelectionFromSearch, rememberPlanSelection, saveAccountPlanSelection } from '@/lib/plan-selection';
import { ADDON_IA_PRICE_EUR, getPriceFromGrid } from '@/config/pricing-grid-v2';
import { appendShopifyEmbeddedParams } from '@/lib/shopify-navigation';

const MIN_PASSWORD_LENGTH = 8;

/** Règles mot de passe alignées avec le backend (majuscule + chiffre). */
function passwordError(pwd: string) {
  if (pwd.length < MIN_PASSWORD_LENGTH) return 'passwordTooShort';
  if (!/[A-Z]/.test(pwd)) return 'passwordUppercase';
  if (!/[0-9]/.test(pwd)) return 'passwordNumber';
  return null;
}

function parseName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' ')
  };
}

function RegisterPageContent() {
  const locale = useLocale();
  const t = useTranslations('b2bAuth.register');
  const common = useTranslations('b2bAuth.common');
  const errors = useTranslations('b2bAuth.errors');
  const router = useRouter();
  const searchParams = useSearchParams();
  const [name, setName] = useState('');
  const [email, setEmail] = useState(() => (searchParams.get('email') || '').trim());
  const [companyWebsite, setCompanyWebsite] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [googleConflict, setGoogleConflict] = useState(false);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [emailSentTo, setEmailSentTo] = useState('');
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaVersion, setCaptchaVersion] = useState(0);
  const [formStartedAt] = useState(() => Date.now());

  const { register, verifyEmail, loginWithGoogle } = useAuth();
  const isConfirming = verificationToken !== null;
  const selectedPlan = useMemo(() => planSelectionFromSearch(searchParams), [searchParams]);
  useEffect(() => {
    if (selectedPlan) rememberPlanSelection(selectedPlan);
  }, [selectedPlan]);
  const saveSelectedPlan = async () => {
    if (!selectedPlan) return;
    rememberPlanSelection(selectedPlan);
    // La création du compte reste réussie si la sauvegarde réseau échoue.
    // Le brouillon de session permet alors de retrouver le choix à la souscription.
    await saveAccountPlanSelection(selectedPlan).catch(() => {});
  };
  const localePrefix = getLocalePrefixForLocale(locale);
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '';
  const captchaEnabled = turnstileSiteKey.length > 0 && !isConfirming;
  const submitDisabled = isLoading || (captchaEnabled && !captchaToken);
  const onboardingHref = appendShopifyEmbeddedParams(buildLocalizedPath('/onboarding', localePrefix), searchParams);
  const loginHref = appendShopifyEmbeddedParams(buildLocalizedPath('/login', localePrefix), searchParams);
  const forgotPasswordHref = appendShopifyEmbeddedParams(buildLocalizedPath('/forgot-password', localePrefix), searchParams);

  const APP_URL = typeof window !== "undefined"
    ? (process.env.NEXT_PUBLIC_APP_URL || "https://app.feedplug.com").replace(/\/$/, "")
    : "https://app.feedplug.com";

  useEffect(() => {
    const readConfirmationLink = () => {
      const token = new URLSearchParams(window.location.hash.slice(1)).get('confirmation');
      if (token === null) return;
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      queueMicrotask(() => {
        setError('');
        setVerificationToken(token);
      });
    };
    readConfirmationLink();
    window.addEventListener('hashchange', readConfirmationLink);
    return () => window.removeEventListener('hashchange', readConfirmationLink);
  }, []);

  const redirectToOnboarding = () => {
    if (typeof window === "undefined") {
      router.push(onboardingHref);
      return;
    }
    const host = window.location.hostname;
    const isAppDomain = host === "app.feedplug.com" || host.endsWith(".run.app");
    if (isAppDomain) {
      router.push(onboardingHref);
    } else {
      window.location.href = `${APP_URL}${onboardingHref}`;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError('');
    setGoogleConflict(false);

    try {
      if (isConfirming) {
        const policyError = passwordError(password);
        if (policyError) {
          setError(errors(policyError, { min: MIN_PASSWORD_LENGTH }));
          return;
        }
        const { firstName, lastName } = parseName(name);
        const accountName = name.trim() || t('companyFallback');
        await verifyEmail({ token: verificationToken, locale, password, firstName, lastName, accountName });
        trackEvent('sign_up', {
          method: 'email',
          source: searchParams.get('source') || 'direct',
        });
        await saveSelectedPlan();
        redirectToOnboarding();
        return;
      }
      if (captchaEnabled && !captchaToken) {
        setError(errors('captchaRequired'));
        return;
      }
      await register({
        email,
        locale,
        captchaToken: captchaToken || undefined,
        companyWebsite,
        formStartedAt,
        planSelection: selectedPlan || undefined,
      });
      setEmailSentTo(email.trim());
    } catch (error: unknown) {
      setError(authMessage(error, isConfirming ? 'confirm' : 'register', locale, errors));
    } finally {
      if (captchaEnabled) {
        setCaptchaToken(null);
        setCaptchaVersion(version => version + 1);
      }
      setIsLoading(false);
    }
  };

  const handleGoogleSuccess = async (credential: string) => {
    setIsGoogleLoading(true);
    setError('');
    setGoogleConflict(false);
    try {
      await loginWithGoogle(credential);
      await saveSelectedPlan();
      redirectToOnboarding();
    } catch (error: unknown) {
      setGoogleConflict(isGooglePasswordConflict(error));
      setError(authMessage(error, 'google', locale, errors));
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <AuthPageShell
      title={t(isConfirming ? 'confirmationTitle' : 'title')}
      description={t(isConfirming ? 'confirmationDescription' : 'description')}
    >
      <div style={{
        width: '100%',
        maxWidth: '420px',
        margin: '0 auto',
      }}>
        {selectedPlan && (
          <div style={{ padding: '16px', marginBottom: '24px', border: '1px solid var(--line)', borderRadius: '8px', fontSize: '14px' }}>
            <strong>{t('savedPlan')}</strong>
            <p style={{ margin: '8px 0' }}>
              {t('planDetails', {
                products: selectedPlan.productTier.toLocaleString(locale === 'fr' ? 'fr-FR' : locale),
                channels: selectedPlan.channelCount,
                ai: t(selectedPlan.addonIA ? 'planWithAi' : 'planWithoutAi'),
              })}
            </p>
            <p style={{ margin: 0 }}>
              {t('planPrice', { price: (getPriceFromGrid(selectedPlan.productTier, selectedPlan.channelCount) ?? 0) + (selectedPlan.addonIA ? ADDON_IA_PRICE_EUR : 0) })}
            </p>
          </div>
        )}

        {hasGoogleAuth && !isConfirming && !emailSentTo && (
          <GoogleAuth
            onSuccess={handleGoogleSuccess}
            onError={setError}
            isLoading={isGoogleLoading}
          />
        )}

        {emailSentTo && !isConfirming && (
          <p role="status" style={{ padding: '12px', marginBottom: '20px', border: '1px solid var(--line)' }}>
            {t.rich('emailSent', { email: emailSentTo, address: chunks => <strong>{chunks}</strong> })}{' '}
            {t('checkSpam')}
          </p>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <input
            type="text"
            name="ax_check_value" autoCorrect="off" spellCheck={false}
            value={companyWebsite}
            onChange={(e) => setCompanyWebsite(e.target.value)}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: '-10000px',
              top: 'auto',
              width: '1px',
              height: '1px',
              opacity: 0,
              pointerEvents: 'none'
            }}
          />
          {error && (
            <div role="alert" style={{
              padding: '12px',
              backgroundColor: 'var(--danger-bg)',
              border: '1px solid #fecaca',
              borderRadius: '2px',
              color: 'var(--danger)',
              fontSize: '14px'
            }}>
              <div>{error}</div>
              {googleConflict && (
                <div style={{ marginTop: '8px', fontSize: '13px', color: '#7f1d1d', lineHeight: 1.5 }}>
                  {t('googleConflict')}
                  {' '}
                  <Link href={loginHref} style={{ color: 'var(--danger)', textDecoration: 'underline', fontWeight: 600 }}>
                    {t('googleLoginLink')}
                  </Link>
                  {' '}{common('or')}{' '}
                  <Link href={forgotPasswordHref} style={{ color: 'var(--danger)', textDecoration: 'underline', fontWeight: 600 }}>
                    {t('googleResetLink')}
                  </Link>
                  .
                </div>
              )}
            </div>
          )}

          {isConfirming && <div>
            <label htmlFor="register-name" style={{
              display: 'block',
              fontSize: '14px',
              fontWeight: '500',
              color: '#0a0a0a',
              marginBottom: '8px'
            }}>
              {t('fullName')}
            </label>
            <div style={{ position: 'relative' }}>
              <User style={{
                position: 'absolute',
                left: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                width: '18px',
                height: '18px',
                color: 'var(--ink-4)'
              }} />
              <input
                id="register-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                autoComplete="name"
                style={{
                  width: '100%',
                  padding: '10px 12px 10px 40px',
                  border: '1px solid var(--line)',
                  borderRadius: '2px',
                  fontSize: '14px',
                  color: '#0a0a0a',
                  backgroundColor: '#ffffff'
                }}
                placeholder="John Doe"
              />
            </div>
          </div>}

          {!isConfirming && <div>
            <label htmlFor="register-email" style={{
              display: 'block',
              fontSize: '14px',
              fontWeight: '500',
              color: '#0a0a0a',
              marginBottom: '8px'
            }}>
              {t('email')}
            </label>
            <div style={{ position: 'relative' }}>
              <Mail style={{
                position: 'absolute',
                left: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                width: '18px',
                height: '18px',
                color: 'var(--ink-4)'
              }} />
              <input
                id="register-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                style={{
                  width: '100%',
                  padding: '10px 12px 10px 40px',
                  border: '1px solid var(--line)',
                  borderRadius: '2px',
                  fontSize: '14px',
                  color: '#0a0a0a',
                  backgroundColor: '#ffffff'
                }}
                placeholder="john@example.com"
              />
            </div>
          </div>}

          {isConfirming && <div>
            <label htmlFor="register-password" style={{
              display: 'block',
              fontSize: '14px',
              fontWeight: '500',
              color: '#0a0a0a',
              marginBottom: '8px'
            }}>
              {common('password')}
            </label>
            <div style={{ position: 'relative' }}>
              <Lock style={{
                position: 'absolute',
                left: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                width: '18px',
                height: '18px',
                color: 'var(--ink-4)'
              }} />
              <input
                id="register-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={MIN_PASSWORD_LENGTH}
                autoComplete="new-password"
                style={{
                  width: '100%',
                  padding: '10px 40px 10px 40px',
                  border: '1px solid var(--line)',
                  borderRadius: '2px',
                  fontSize: '14px',
                  color: '#0a0a0a',
                  backgroundColor: '#ffffff'
                }}
                placeholder="••••••••"
              />
              <button
                type="button"
                aria-label={common(showPassword ? 'hidePassword' : 'showPassword')}
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  position: 'absolute',
                  right: '12px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '4px'
                }}
              >
                {showPassword ? (
                  <EyeOff style={{ width: '18px', height: '18px', color: 'var(--ink-4)' }} />
                ) : (
                  <Eye style={{ width: '18px', height: '18px', color: 'var(--ink-4)' }} />
                )}
              </button>
            </div>
            <p style={{ fontSize: '12px', color: 'var(--ink-3)', marginTop: '4px', marginBottom: 0 }}>
              {t('passwordHint', { min: MIN_PASSWORD_LENGTH })}
            </p>
          </div>}

          {captchaEnabled && (
            <div>
              <label style={{
                display: 'block',
                fontSize: '14px',
                fontWeight: '500',
                color: '#0a0a0a',
                marginBottom: '8px'
              }}>
                {t('antiSpam')}
              </label>
              <div style={{
                border: '1px solid var(--line)',
                borderRadius: '8px',
                padding: '12px',
                backgroundColor: '#fafafa'
              }}>
                <TurnstileWidget key={captchaVersion} siteKey={turnstileSiteKey} onTokenChange={setCaptchaToken} language={locale === 'fr' ? undefined : locale} />
              </div>
            </div>
          )}

          <Button type="submit" variant="accent" disabled={submitDisabled} className="h-11 w-full">
            {t(isLoading ? 'loading' : isConfirming ? 'create' : emailSentTo ? 'resend' : 'request')}
            {!isLoading && <ArrowRight style={{ width: '18px', height: '18px' }} />}
          </Button>
        </form>

        {isConfirming && (
          <p style={{ textAlign: 'center', marginTop: '20px' }}>
            <Link href={buildLocalizedPath('/register', localePrefix)} onClick={() => { setVerificationToken(null); setError(''); setPassword(''); }}>
              {t('newLink')}
            </Link>
          </p>
        )}
        <p style={{
          textAlign: 'center',
          marginTop: '24px',
          fontSize: '14px',
          color: 'var(--ink-3)'
        }}>
          {t('hasAccount')}{' '}
          <Link href={loginHref} style={{ color: 'var(--ink)', textDecoration: 'none', fontWeight: '600' }}>
            {common('signIn')}
          </Link>
        </p>
        <p style={{ textAlign: 'center', marginTop: '12px', fontSize: '13px', color: 'var(--ink-4)' }}>
          <Link href={buildLocalizedPath('/tarifs', localePrefix)} style={{ color: 'var(--ink-3)', textDecoration: 'underline' }}>{t('pricing')}</Link>
        </p>
      </div>
    </AuthPageShell>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100vh", background: "#ffffff" }} />}>
      <RegisterPageContent />
    </Suspense>
  );
}
