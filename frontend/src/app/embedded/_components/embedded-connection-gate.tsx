"use client";

import { Banner, BlockStack, Button, Card, InlineStack, Page, Spinner, Text, TextField } from "@shopify/polaris";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { buildLocalizedPath, getLocalePrefixForLocale } from "@/lib/locale-navigation";
import { useEmbeddedFetch } from "./use-embedded-fetch";
import { useEmbeddedLocale, useEmbeddedT, type EmbeddedLocale } from "../_locale";

type ConnectionState = "loading" | "unlinked" | "shopify" | "feedplug" | "error";

export function EmbeddedConnectionGate({ children }: { children: ReactNode }) {
  const fetchApi = useEmbeddedFetch();
  const locale = useEmbeddedLocale();
  const [returnLocale, setReturnLocale] = useState<EmbeddedLocale>();
  const t = useEmbeddedT(returnLocale);
  const [state, setState] = useState<ConnectionState>("loading");
  const [code, setCode] = useState("");
  const [editingCode, setEditingCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const checkConnection = useCallback(async () => {
    setState("loading");
    try {
      const response = await fetchApi("/connectors/shopify/link/status", { credentials: "omit" });
      if (!response.ok) throw new Error();
      const { state } = await response.json();
      if (state !== "unlinked" && state !== "shopify" && state !== "feedplug") throw new Error();
      setState(state);
    } catch {
      setState("error");
    }
  }, [fetchApi]);

  useEffect(() => { void checkConnection(); }, [checkConnection]);

  const attachShop = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const response = await fetchApi("/connectors/shopify/link/complete", {
        method: "POST",
        credentials: "omit",
        body: JSON.stringify({ code: code.trim() }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.message || t("link.error"));
        return;
      }
      setCode("");
      setEditingCode(false);
      setReturnLocale(body.locale === "en" || body.locale === "fr" || body.locale === "es" ? body.locale : undefined);
      setState(body.state === "shopify" ? "shopify" : "feedplug");
    } catch {
      setError(t("link.error"));
    } finally {
      setSubmitting(false);
    }
  };

  if (state === "shopify") return children;
  return (
    <Page title="FeedPlug" narrowWidth>
      <Card>
        {state === "loading" && <Spinner accessibilityLabel={t("link.loading")} size="small" />}
        {state === "error" && (
          <BlockStack gap="300">
            <Banner tone="critical">{t("link.error")}</Banner>
            <Button onClick={checkConnection}>{t("error.retry")}</Button>
          </BlockStack>
        )}
        {state === "feedplug" && !editingCode && (
          <BlockStack gap="300">
            <Banner title={t("link.connected")} tone="success">{t("link.connectedBody")}</Banner>
            <InlineStack gap="300">
              <Button url={buildLocalizedPath("/sources", getLocalePrefixForLocale(returnLocale ?? locale))} external variant="primary">{t("link.openSources")}</Button>
              <Button onClick={() => setEditingCode(true)}>{t("link.enterNewCode")}</Button>
            </InlineStack>
          </BlockStack>
        )}
        {(state === "unlinked" || editingCode) && (
          <form onSubmit={attachShop}>
            <BlockStack gap="400">
              <Text as="h2" variant="headingMd">{t("link.heading")}</Text>
              <Text as="p">{t("link.instructions")}</Text>
              <TextField
                label={t("link.code")}
                name="feedplug-connection-code"
                value={code}
                onChange={setCode}
                autoComplete="off"
                spellCheck={false}
                disabled={submitting}
              />
              {error && <Banner tone="critical">{error}</Banner>}
              <InlineStack gap="300">
                <Button submit variant="primary" loading={submitting} disabled={!code.trim()}>
                  {t("link.attach")}
                </Button>
                {state === "unlinked" ? (
                  <Button disabled={submitting} onClick={() => setState("shopify")}>{t("link.startShopify")}</Button>
                ) : (
                  <Button disabled={submitting} onClick={() => {
                    setCode("");
                    setError("");
                    setEditingCode(false);
                  }}>{t("link.cancel")}</Button>
                )}
              </InlineStack>
            </BlockStack>
          </form>
        )}
      </Card>
    </Page>
  );
}
