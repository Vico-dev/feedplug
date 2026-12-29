"use client";

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { authMessage, isGooglePasswordConflict } from '@/lib/auth-message';
import { useAuth } from '@/hooks/use-auth';
import { Eye, EyeOff, Mail, Lock, ArrowRight } from 'lucide-react';
import GoogleAuth from '@/components/auth/google-auth';
import { hasGoogleAuth } from '@/lib/google-auth';
import AuthPageShell from '@/components/auth/AuthPageShell';
import { Button } from '@/components/ui/button';
import { buildLocalizedPath, getLocalePrefixForLocale } from '@/lib/locale-navigation';
import { appendShopifyEmbeddedParams } from '@/lib/shopify-navigation';

function requiresGoogleLink(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('response' in error)) return false;
  const response = error.response;
  return Boolean(response && typeof response === 'object' && 'code' in response && response.code === 'GOOGLE_LINK_REQUIRED');
}

function LoginPageContent() {
  const locale = useLocale();
  const t = useTranslations('b2bAuth.login');
  const common = useTranslations('b2bAuth.common');
  const errors = useTranslations('b2bAuth.errors');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [googleConflict, setGoogleConflict] = useState(false);
  const [pendingGoogleCredential, setPendingGoogleCredential] = useState<string | null>(null);
  
  const { login, loginWithGoogle } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const localePrefix = getLocalePrefixForLocale(locale);
  const dashboardHref = appendShopifyEmbeddedParams(buildLocalizedPath('/dashboard', localePrefix), searchParams);
  const registerHref = appendShopifyEmbeddedParams(buildLocalizedPath('/register', localePrefix), searchParams);
  const forgotPasswordHref = appendShopifyEmbeddedParams(buildLocalizedPath('/forgot-password', localePrefix), searchParams);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError('');
    setGoogleConflict(false);

    try {
      if (pendingGoogleCredential) {
        await loginWithGoogle(pendingGoogleCredential, password);
      } else {
        await login({ email, password });
      }
      setPendingGoogleCredential(null);
      router.push(dashboardHref);
    } catch (error: unknown) {
      setGoogleConflict(isGooglePasswordConflict(error));
      setError(authMessage(error, 'login', locale, errors));
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSuccess = async (credential: string) => {
    setIsGoogleLoading(true);
    setError('');
    setGoogleConflict(false);
    try {
      await loginWithGoogle(credential);
      router.push(dashboardHref);
    } catch (error: unknown) {
      if (requiresGoogleLink(error)) {
        setPendingGoogleCredential(credential);
        setPassword('');
      } else {
        setGoogleConflict(isGooglePasswordConflict(error));
        setError(authMessage(error, 'google', locale, errors));
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  // Styles uniformes pour les champs (Notion-like)
  const inputStyles = {
    width: '100%',
    padding: '10px 12px 10px 40px',
    border: '1px solid var(--line)',
    borderRadius: '8px',
    fontSize: '14px',
    transition: 'all 0.2s ease',
    backgroundColor: '#ffffff',
    boxSizing: 'border-box' as const,
    fontFamily: 'var(--font-sans)',
  };

  const inputFocusStyles = {
    borderColor: '#0a0a0a',
    boxShadow: 'none',
  };

  const iconStyles = {
    position: 'absolute' as const,
    left: '12px',
    top: '50%',
    transform: 'translateY(-50%)',
    width: '18px',
    height: '18px',
    color: 'var(--ink-4)',
    pointerEvents: 'none' as const,
  };

  return (
    <AuthPageShell
      title={t('title')}
      description={t('description')}
    >
      <div style={{ width: '100%', maxWidth: '400px', margin: '0 auto' }}>
        {/* Error Message */}
        {error && (
          <div role="alert" style={{
            backgroundColor: 'var(--danger-bg)',
            border: '1px solid #fecaca',
            borderRadius: '8px',
            padding: '16px',
            marginBottom: '24px',
          }}>
            <p style={{
              fontSize: '14px',
              color: 'var(--danger)',
              margin: 0,
            }}>
              {error}
            </p>
            {googleConflict && (
              <div style={{ marginTop: '10px', fontSize: '13px', color: '#7f1d1d', lineHeight: 1.5 }}>
                {t('googleConflict')}
                {' '}
                <Link href={forgotPasswordHref} style={{ color: 'var(--danger)', textDecoration: 'underline', fontWeight: 600 }}>
                  {t('forgotPassword')}
                </Link>
              </div>
            )}
          </div>
        )}

        {hasGoogleAuth && !pendingGoogleCredential && (
          <GoogleAuth
            onSuccess={handleGoogleSuccess}
            onError={setError}
            isLoading={isGoogleLoading}
          />
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {pendingGoogleCredential && (
            <p role="status" style={{ margin: 0 }}>
              {t('googleConfirmation')}
            </p>
          )}
          {!pendingGoogleCredential && <div>
            <label htmlFor="login-email" style={{
              display: 'block',
              fontSize: '14px',
              fontWeight: '400',
              color: '#0a0a0a',
              marginBottom: '8px',
            }}>
              {t('email')}
            </label>
            <div style={{ position: 'relative' }}>
              <Mail style={iconStyles} />
              <input
                id="login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                style={inputStyles}
                onFocus={(e) => Object.assign(e.target.style, inputFocusStyles)}
                onBlur={(e) => {
                  e.target.style.borderColor = 'var(--line)';
                  e.target.style.boxShadow = 'none';
                }}
                placeholder={t('emailPlaceholder')}
              />
            </div>
          </div>}

          {/* Password */}
          <div>
            <label htmlFor="login-password" style={{
              display: 'block',
              fontSize: '14px',
              fontWeight: '400',
              color: '#0a0a0a',
              marginBottom: '8px',
            }}>
              {common('password')}
            </label>
            <div style={{ position: 'relative' }}>
              <Lock style={iconStyles} />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                style={inputStyles}
                onFocus={(e) => Object.assign(e.target.style, inputFocusStyles)}
                onBlur={(e) => {
                  e.target.style.borderColor = 'var(--line)';
                  e.target.style.boxShadow = 'none';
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
                  backgroundColor: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--ink-4)',
                  padding: '4px',
                  borderRadius: '8px',
                  transition: 'color 0.2s ease',
                }}
                onMouseEnter={(e) => e.currentTarget.style.color = 'var(--ink-3)'}
                onMouseLeave={(e) => e.currentTarget.style.color = 'var(--ink-4)'}
              >
                {showPassword ? (
                  <EyeOff style={{ width: '18px', height: '18px' }} />
                ) : (
                  <Eye style={{ width: '18px', height: '18px' }} />
                )}
              </button>
            </div>
          </div>

          {/* Forgot password link */}
          <div style={{ textAlign: 'right', marginBottom: '16px' }}>
            <Link href={forgotPasswordHref} style={{ fontSize: '13px', color: 'var(--ink-3)', textDecoration: 'none' }}>
              {t('forgotPassword')}
            </Link>
          </div>

          {/* Submit Button */}
          <Button type="submit" variant="accent" disabled={isLoading} className="h-11 w-full">
            {isLoading ? (
              t('signingIn')
            ) : (
              <>
                {pendingGoogleCredential ? t('linkGoogle') : common('signIn')}
                <ArrowRight style={{ width: '16px', height: '16px' }} />
              </>
            )}
          </Button>
          {pendingGoogleCredential && (
            <button type="button" disabled={isLoading} onClick={() => {
              setPendingGoogleCredential(null);
              setPassword('');
              setError('');
            }}>
              {t('cancelLink')}
            </button>
          )}
        </form>

        {/* Footer */}
        <div style={{
          textAlign: 'center',
          marginTop: '32px',
          paddingTop: '24px',
          borderTop: '1px solid var(--line)',
        }}>
          <p style={{
            fontSize: '14px',
            color: 'var(--ink-3)',
            margin: 0,
          }}>
            {t('noAccount')}{' '}
            <Link
              href={registerHref}
              style={{
                color: '#0a0a0a',
                textDecoration: 'none',
                fontWeight: '400',
                transition: 'color 0.2s ease',
              }}
            >
              {t('createAccount')}
            </Link>
          </p>
        </div>
      </div>
    </AuthPageShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: '100vh', background: '#ffffff' }} />}>
      <LoginPageContent />
    </Suspense>
  );
}
