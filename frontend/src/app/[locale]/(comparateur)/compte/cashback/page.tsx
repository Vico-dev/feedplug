"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getCashback, type CashbackResponse, type CashbackUnlock, type ReferralInfo } from "@/lib/comparator-api";

const eyebrowStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "9px",
  fontFamily: "var(--font-mono)",
  fontSize: "12px",
  fontWeight: 500,
  letterSpacing: "0.14em",
  textTransform: "uppercase",
  color: "var(--ink-3)",
};
const dotStyle: CSSProperties = {
  width: "7px",
  height: "7px",
  borderRadius: "999px",
  backgroundColor: "var(--accent)",
  boxShadow: "0 0 0 4px var(--accent-bg)",
  display: "inline-block",
};

const STATUS: Record<string, { label: string; bg: string; color: string }> = {
  pending: { label: "En attente", bg: "var(--paper-2)", color: "var(--ink-3)" },
  validated: { label: "Validé", bg: "var(--success-bg)", color: "var(--success)" },
  payable: { label: "Disponible", bg: "var(--success-bg)", color: "var(--success)" },
  paid: { label: "Payé", bg: "var(--accent-bg)", color: "var(--accent-2)" },
  rejected: { label: "Annulé", bg: "var(--danger-bg)", color: "var(--danger)" },
};

function euro(n: number | null | undefined) {
  return `${(Number(n) || 0).toFixed(2).replace(".", ",")} €`;
}

function StatCard({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div style={{ background: "var(--surface)", border: "1px solid var(--line)", borderRadius: "var(--r-xl)", padding: "20px", boxShadow: "var(--sh-xs)" }}>
      <p style={{ margin: 0, fontSize: "13px", color: "var(--ink-3)" }}>{label}</p>
      <p style={{ margin: "6px 0 0", fontFamily: "var(--font-display)", fontSize: strong ? "34px" : "24px", fontWeight: 700, letterSpacing: "-0.03em", color: strong ? "var(--ink)" : "var(--ink-2)" }}>
        {value}
      </p>
    </div>
  );
}

function UnlockedBanner({ reason, withdrawable }: { reason: CashbackUnlock["reason"]; withdrawable: number }) {
  return (
    <div style={{ margin: "16px 0 0", padding: "18px 22px", background: "var(--success-bg)", border: "1px solid var(--success)", borderRadius: "var(--r-xl)" }}>
      <p style={{ margin: 0, fontFamily: "var(--font-display)", fontSize: "16px", fontWeight: 700, color: "var(--ink)" }}>
        Retrait débloqué 🎉
      </p>
      <p style={{ margin: "4px 0 0", fontSize: "13px", lineHeight: 1.5, color: "var(--ink-2)" }}>
        {reason === "referrals"
          ? "Bravo — tes parrainages t'ont ouvert le retrait en avant-première. "
          : "Les retraits sont ouverts. "}
        Tu as <strong>{euro(withdrawable)}</strong> de cashback retirable dès que tu atteins le seuil.
      </p>
    </div>
  );
}

function ReferralCard({
  referral, shareUrl, copied, onCopy,
}: { referral: ReferralInfo; shareUrl: string; copied: boolean; onCopy: () => void }) {
  const done = Math.min(referral.confirmedCount, referral.required);
  const pct = Math.round((done / referral.required) * 100);
  return (
    <div style={{ margin: "16px 0 0", padding: "22px 24px", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: "var(--r-xl)", boxShadow: "var(--sh-xs)" }}>
      <p style={{ margin: 0, fontFamily: "var(--font-display)", fontSize: "17px", fontWeight: 700, letterSpacing: "-0.02em", color: "var(--ink)" }}>
        Débloque ton retrait,{" "}
        <em style={{ fontFamily: "var(--font-serif)", fontStyle: "italic", fontWeight: 400, color: "var(--ink-2)" }}>ensemble.</em>
      </p>
      <p style={{ margin: "6px 0 0", fontSize: "13px", lineHeight: 1.55, color: "var(--ink-2)" }}>
        Ton cashback s&apos;accumule dès maintenant. Pour ouvrir le retrait en avant-première, invite{" "}
        <strong>{referral.required} amis qui utilisent vraiment Feedplug</strong> — ou attends l&apos;ouverture
        officielle, garantie pour tout le monde.
      </p>

      {/* Progression (comptent les amis "activés" : inscrits ET ayant cliqué une offre) */}
      <div style={{ margin: "16px 0 0" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: "6px" }}>
          <span style={{ fontFamily: "var(--font-mono)", fontSize: "12px", letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--ink-3)" }}>
            {done}/{referral.required} amis activés
          </span>
          <span style={{ fontSize: "12px", color: "var(--ink-4)" }}>
            {referral.remaining > 0 ? `Encore ${referral.remaining}` : "Objectif atteint"}
          </span>
        </div>
        <div style={{ height: "8px", borderRadius: "var(--r-pill)", background: "var(--paper-2)", overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${pct}%`, background: "var(--accent)", borderRadius: "var(--r-pill)", transition: "width .3s ease" }} />
        </div>
        {referral.signedUpCount > referral.confirmedCount && (
          <p style={{ margin: "8px 0 0", fontSize: "12px", lineHeight: 1.5, color: "var(--ink-4)" }}>
            {referral.signedUpCount - referral.confirmedCount} ami(s) inscrit(s) mais pas encore activé(s) — ils comptent
            dès qu&apos;ils cliquent une première offre.
          </p>
        )}
      </div>

      {/* Partage */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", margin: "16px 0 0" }}>
        <input
          readOnly
          value={shareUrl}
          aria-label="Ton lien de parrainage"
          onFocus={(e) => e.currentTarget.select()}
          style={{ flex: 1, minWidth: "200px", padding: "11px 14px", border: "1px solid var(--line)", borderRadius: "var(--r-md)", background: "var(--paper-2)", color: "var(--ink-2)", fontFamily: "var(--font-mono)", fontSize: "13px", outline: "none" }}
        />
        <button
          type="button"
          onClick={onCopy}
          className="cta-btn"
          style={{ padding: "11px 20px", borderRadius: "var(--r-md)", fontFamily: "var(--font-sans)", fontSize: "14px", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}
        >
          {copied ? "Lien copié ✓" : "Copier mon lien"}
        </button>
      </div>
    </div>
  );
}

export default function CashbackPage() {
  const router = useRouter();
  const [data, setData] = useState<CashbackResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const shareUrl =
    data && typeof window !== "undefined"
      ? `${window.location.origin}/compte?ref=${encodeURIComponent(data.referral.code)}`
      : "";

  async function copyShare() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard indisponible : l'utilisateur peut copier manuellement le champ */
    }
  }

  useEffect(() => {
    let active = true;
    getCashback()
      .then((d) => { if (active) setData(d); })
      .catch((e) => {
        if ((e as { status?: number }).status === 401) { router.push("/compte"); return; }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [router]);

  const w = data?.wallet;

  return (
    <main style={{ maxWidth: "880px", margin: "0 auto", padding: "40px var(--page-padding-x) 80px" }}>
      <div style={eyebrowStyle}><span style={dotStyle} /> Cashback</div>
      <h1 style={{ fontFamily: "var(--font-display)", fontSize: "clamp(30px, 4vw, 44px)", fontWeight: 700, letterSpacing: "-0.035em", lineHeight: 1.0, color: "var(--ink)", margin: "16px 0 0" }}>
        Ton cashback,{" "}
        <em style={{ fontFamily: "var(--font-serif)", fontStyle: "italic", fontWeight: 400, color: "var(--ink-2)" }}>en vrai.</em>
      </h1>
      <p style={{ margin: "14px 0 0", fontSize: "16px", lineHeight: 1.55, color: "var(--ink-2)", maxWidth: "560px" }}>
        Tu gagnes du cashback en achetant via une offre du comparateur. Il s&apos;accumule dès maintenant et se
        «&nbsp;valide&nbsp;» une fois la commande confirmée par le marchand (sous 30 à 90&nbsp;jours). Le retrait
        s&apos;ouvre au lancement officiel — ou plus tôt, si tu parraines des amis.
      </p>

      {loading ? (
        <p style={{ margin: "32px 0", fontSize: "14px", color: "var(--ink-3)" }}>Chargement…</p>
      ) : (
        <>
          {/* Soldes */}
          <div className="rg3" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "12px", margin: "28px 0 0" }}>
            <StatCard label={w?.unlocked ? "Retirable" : "Validé"} value={euro(w?.unlocked ? w?.withdrawable : w?.available)} strong />
            <StatCard label="En attente" value={euro(w?.pending)} />
            <StatCard label="Gagné au total" value={euro(w?.lifetime)} />
          </div>

          {/* Déblocage : bandeau si ouvert, carte parrainage sinon */}
          {data && (data.unlock.unlocked
            ? <UnlockedBanner reason={data.unlock.reason} withdrawable={data.wallet.withdrawable} />
            : <ReferralCard referral={data.referral} shareUrl={shareUrl} copied={copied} onCopy={copyShare} />)}

          {/* Retrait */}
          <div style={{ margin: "16px 0 0", padding: "20px 24px", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: "var(--r-xl)", boxShadow: "var(--sh-xs)", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
            <div>
              <p style={{ margin: 0, fontFamily: "var(--font-display)", fontSize: "16px", fontWeight: 700, color: "var(--ink)" }}>Retirer en bon d&apos;achat</p>
              <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--ink-3)" }}>
                {!data || !data.wallet.unlocked
                  ? "Débloque d'abord le retrait (parrainage ci-dessus, ou ouverture au lancement)."
                  : data.wallet.withdrawable >= data.payoutThreshold
                    ? "Tu as atteint le seuil — le retrait arrive très bientôt."
                    : `Atteins ${euro(data?.payoutThreshold)} de retirable pour retirer (Amazon, Fnac…).`}
              </p>
            </div>
            <button
              type="button"
              disabled
              className="card-hover"
              style={{ height: "40px", padding: "0 18px", borderRadius: "var(--r-lg)", background: "var(--paper-2)", color: "var(--ink-4)", border: "1px solid var(--line)", fontFamily: "var(--font-sans)", fontSize: "14px", fontWeight: 600, cursor: "not-allowed", whiteSpace: "nowrap" }}
            >
              Bientôt
            </button>
          </div>

          {/* Historique */}
          <h2 style={{ margin: "36px 0 14px", fontFamily: "var(--font-display)", fontSize: "18px", fontWeight: 600, color: "var(--ink)" }}>Historique</h2>
          {data && data.transactions.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {data.transactions.map((t) => {
                const s = STATUS[t.status] || STATUS.pending;
                return (
                  <div key={t.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", padding: "14px 18px", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: "var(--r-xl)", boxShadow: "var(--sh-xs)" }}>
                    <div style={{ minWidth: 0 }}>
                      <p style={{ margin: 0, fontSize: "15px", fontWeight: 600, color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.merchantname || "Marchand"}</p>
                      <p style={{ margin: "2px 0 0", fontSize: "12px", color: "var(--ink-4)" }}>{(t.occurredat || t.createdat || "").slice(0, 10)}</p>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                      <span style={{ padding: "3px 10px", borderRadius: "var(--r-pill)", background: s.bg, color: s.color, fontSize: "12px", fontWeight: 600 }}>{s.label}</span>
                      <span style={{ fontFamily: "var(--font-display)", fontSize: "16px", fontWeight: 700, color: "var(--ink)" }}>{euro(t.cashbackamount)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ textAlign: "center", padding: "48px 24px", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: "var(--r-2xl)", boxShadow: "var(--sh-xs)" }}>
              <p style={{ margin: 0, fontFamily: "var(--font-display)", fontSize: "16px", fontWeight: 600, color: "var(--ink)" }}>Pas encore de cashback</p>
              <p style={{ margin: "6px 0 0", fontSize: "14px", color: "var(--ink-3)" }}>
                Tes achats validés via le comparateur apparaîtront ici.{" "}
                <Link href="/" style={{ color: "var(--accent)", textDecoration: "none" }}>Commencer à comparer</Link>
              </p>
            </div>
          )}
        </>
      )}
    </main>
  );
}
