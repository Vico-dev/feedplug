"use client";
import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import * as Sentry from '@sentry/nextjs';
import { useAuth } from '@/hooks/use-auth';
import { apiClient } from '@/lib/api';

export function SupportTelemetry() {
  const { user } = useAuth();
  const pathname = usePathname();
  const lastActivity = useRef(0);
  const lastIncident = useRef(0);
  useEffect(() => {
    if (!user) return;
    Sentry.setUser({ id: user.id });
    Sentry.setTag('account_id', user.accountId);
    return () => { Sentry.setUser(null); Sentry.setTag('account_id', undefined); };
  }, [user]);
  useEffect(() => { lastActivity.current = 0; lastIncident.current = 0; }, [user?.id]);
  useEffect(() => {
    if (!user || user.isStaff) return;
    const section = (pathname || '').split('/').filter(Boolean).find(part => !['fr', 'en', 'es'].includes(part)) || 'application';
    const activity = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastActivity.current < 300000) return;
      lastActivity.current = Date.now();
      void apiClient.post('/accounts/activity', {}).catch(() => {});
    };
    const incident = (event: Event) => {
      if (Date.now() - lastIncident.current < 60000) return;
      lastIncident.current = Date.now();
      // Do not send error messages, stack traces, URLs, form values or rejection reasons.
      void apiClient.post('/accounts/client-incident', { kind: event.type, section }).catch(() => {});
    };
    activity();
    window.addEventListener('pointerdown', activity, { passive: true });
    window.addEventListener('keydown', activity);
    window.addEventListener('error', incident);
    window.addEventListener('unhandledrejection', incident);
    return () => {
      window.removeEventListener('pointerdown', activity); window.removeEventListener('keydown', activity);
      window.removeEventListener('error', incident); window.removeEventListener('unhandledrejection', incident);
    };
  }, [user, pathname]);
  return null;
}
