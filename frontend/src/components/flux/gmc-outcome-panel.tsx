"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { DashboardSection, PageButtonSecondary } from "@/components/layout";
import { getGmcOutcome, type GmcOutcome } from "@/lib/services/platforms.service";

export function GmcOutcomePanel({ merchant, publicationId }: {
  merchant: string;
  publicationId?: string;
}) {
  const t = useTranslations("dashboard.gmcOutcome");
  const locale = useLocale();
  const [outcome, setOutcome] = useState<GmcOutcome | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let current = true;
    getGmcOutcome().then(
      result => {
        if (!current) return;
        setOutcome(result);
        setFailed(false);
        setLoading(false);
      },
      () => {
        if (!current) return;
        setOutcome(null);
        setFailed(true);
        setLoading(false);
      },
    );
    return () => { current = false; };
  }, [publicationId, refresh]);

  const countryNames = new Intl.DisplayNames([locale], { type: "region" });
  const countries = [...(outcome?.countries ?? [])].sort((a, b) => b.disapproved - a.disapproved);

  return (
    <DashboardSection
      title={t("googleResultsTitle")}
      description={t("accountResults", { account: merchant })}
      actions={
        <PageButtonSecondary onClick={() => { setLoading(true); setFailed(false); setRefresh(value => value + 1); }} disabled={loading}>
          {t("refresh")}
        </PageButtonSecondary>
      }
    >
      {outcome?.checkedAt && (
        <p className="mb-2 text-sm text-[var(--ink-3)]">{t("checkedAt", {
          date: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(outcome.checkedAt)),
        })}</p>
      )}
      {loading && <p role="status">{t("loadingGoogleResults")}</p>}
      {failed && <p role="alert">{t("outcomeError")}</p>}
      {!loading && !failed && !outcome?.available && <p>{t("noApprovalResults")}</p>}
      {outcome?.partial && <p className="mb-2 text-sm text-[var(--warning)]">{t("partialResults")}</p>}
      {countries.map(country => (
        <details key={country.countryCode} className="rounded-lg border border-[var(--line)] p-3">
          <summary className="cursor-pointer space-x-3">
            <strong>{/^[A-Z]{2}$/.test(country.countryCode) ? countryNames.of(country.countryCode) : t("unknownCountry")}</strong>
            <span>{t("activeCount", { count: country.active })}</span>
            <span>{t("pendingCount", { count: country.pending })}</span>
            <span>{t("disapprovedCount", { count: country.disapproved })}</span>
            {country.expiring > 0 && <span>{t("expiringCount", { count: country.expiring })}</span>}
          </summary>
          {country.issues.length ? (
            <ul className="my-2 list-disc pl-5">
              {country.issues.map(issue => (
                <li key={`${issue.code}-${issue.severity}`}>
                  {issue.description} · {t("productCount", { count: issue.productCount })}
                </li>
              ))}
            </ul>
          ) : <p className="my-2">{t("noIssueReasons")}</p>}
          <a href="https://merchants.google.com/" target="_blank" rel="noopener noreferrer" className="underline">
            {t("openMerchantCenter")}
          </a>
        </details>
      ))}
    </DashboardSection>
  );
}
