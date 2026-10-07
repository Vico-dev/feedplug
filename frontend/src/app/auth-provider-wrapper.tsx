"use client";

import { SupportTelemetry } from "@/components/support/support-telemetry";
import { AuthProvider } from "@/hooks/use-auth";
import { GoogleOAuthProvider } from "@react-oauth/google";
import { GOOGLE_CLIENT_ID } from "@/lib/google-auth";

export function AuthProviderWrapper({ children }: { children: React.ReactNode }) {
  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <AuthProvider><SupportTelemetry />{children}</AuthProvider>
    </GoogleOAuthProvider>
  );
}



