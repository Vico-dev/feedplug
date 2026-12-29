"use client";

import { useState } from "react";
import { ArrowLeft, Cable } from "lucide-react";
import { PageButtonPrimary, PageButtonSecondary } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/api";

type Reason = "missing_connector" | "missing_feature" | "too_expensive" | "not_using" | "technical_issue" | "other";

const reasons: Array<{ value: Reason; label: string; detail: string }> = [
  { value: "missing_connector", label: "Un connecteur me manque", detail: "Canal, marketplace ou plateforme non disponible" },
  { value: "missing_feature", label: "Une fonctionnalité me manque", detail: "Le produit ne répond pas encore à mon besoin" },
  { value: "too_expensive", label: "Le prix ne me convient pas", detail: "Budget ou valeur perçue" },
  { value: "not_using", label: "Je n’utilise plus FeedPlug", detail: "Projet arrêté ou besoin ponctuel" },
  { value: "technical_issue", label: "J’ai rencontré un problème", detail: "Une difficulté technique bloque mon usage" },
  { value: "other", label: "Autre raison", detail: "Dites-nous ce qui motive votre décision" },
];

export function SubscriptionRetentionDialog({
  open,
  onClose,
  onComplete,
  effectiveAt,
}: {
  open: boolean;
  onClose: () => void;
  onComplete: (message: string, cancelled: boolean) => void;
  effectiveAt?: string | null;
}) {
  const [reason, setReason] = useState<Reason | "">("");
  const [connectorName, setConnectorName] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState<"pause" | "cancel" | null>(null);
  const [step, setStep] = useState<"reason" | "confirm">("reason");
  const [plannedAction, setPlannedAction] = useState<"pause" | "cancel" | null>(null);

  const connectorReason = reason === "missing_connector";
  const canContinue = !connectorReason || connectorName.trim().length >= 2;
  const selectedReason = reasons.find((item) => item.value === reason);
  const formattedEffectiveAt = effectiveAt ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(new Date(effectiveAt)) : null;

  function close() {
    if (submitting) return;
    setStep("reason");
    setPlannedAction(null);
    setError("");
    onClose();
  }

  function continueToConfirmation(action: "pause" | "cancel") {
    if (!canContinue) return;
    setError("");
    setPlannedAction(action);
    setStep("confirm");
  }

  async function submit(action: "pause" | "cancel") {
    if (!canContinue) return;
    setError("");
    setSubmitting(action);
    try {
      const response = await apiClient.post<{ action: string; message: string }>("/billing/retention-request", {
        reason,
        connectorName,
        comment,
        action,
      });
      setStep("reason");
      setPlannedAction(null);
      onComplete(response.data.message, response.data.action === "cancel");
    } catch (requestError) {
      setError((requestError as { response?: { data?: { message?: string } } })?.response?.data?.message || "Impossible de mettre à jour votre abonnement. Réessayez dans quelques instants.");
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) close(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl p-4 sm:p-6">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>Qu’est-ce qui pourrait être amélioré ?</DialogTitle>
          <DialogDescription>Votre réponse est facultative. Elle nous aide à améliorer FeedPlug et à vous proposer la solution la plus adaptée.</DialogDescription>
        </DialogHeader>

        {step === "reason" ? (
          <div className="grid gap-3">
            <div className="grid gap-2 sm:grid-cols-2">
              {reasons.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={reason === item.value}
                  onClick={() => { setReason(item.value); setError(""); }}
                  className="grid gap-1 rounded-lg border border-[var(--line)] px-3 py-2.5 text-left hover:bg-[var(--paper-2)] focus-visible:ring-2 focus-visible:ring-[var(--accent-2)] aria-pressed:border-[var(--accent-2)] aria-pressed:bg-[#edf4ff]"
                >
                  <span className="text-sm font-semibold text-[var(--ink)]">{item.label}</span>
                  <span className="text-xs text-[var(--ink-3)]">{item.detail}</span>
                </button>
              ))}
            </div>

            {connectorReason && (
              <div className="grid gap-2 rounded-lg border border-[#d6e5fa] bg-[#edf4ff] p-3">
                <p className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]"><Cable size={17} /> Gardons votre espace prêt</p>
                <p className="text-sm text-[var(--ink-3)]">Nous arrêtons les prochains prélèvements à la fin de votre période en cours. Vos données restent conservées, mais la diffusion sera suspendue jusqu’à la reprise.</p>
                <label className="grid gap-1.5 text-sm font-semibold text-[var(--ink)]">
                  Quel connecteur vous manque ?
                  <Input value={connectorName} onChange={(event) => setConnectorName(event.target.value)} placeholder="Ex. Lengow, Mirakl, Pinterest…" className="h-11 rounded-lg bg-white" />
                </label>
              </div>
            )}

            {reason && (
              <label className="grid gap-1.5 text-sm font-semibold text-[var(--ink)]">
                <span>Un détail à partager ? <span className="font-normal text-[var(--ink-3)]">(facultatif)</span></span>
                <textarea value={comment} maxLength={1000} onChange={(event) => setComment(event.target.value)} rows={3} placeholder="Votre contexte nous aidera à prioriser." className="rounded-lg border border-[var(--line)] bg-white p-3 text-sm font-normal focus-visible:ring-2 focus-visible:ring-[var(--accent-2)]" />
              </label>
            )}
          </div>
        ) : (
          <div className="grid gap-3 rounded-lg border border-[var(--line)] bg-[var(--paper-2)] p-4">
            <h3 className="text-base font-semibold tracking-normal text-[var(--ink)]">{plannedAction === "pause" ? "Confirmer la pause commerciale" : "Confirmer la résiliation"}</h3>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-xs text-[var(--ink-3)]">Motif</dt><dd className="mt-1 font-semibold">{selectedReason?.label || "Non communiqué"}</dd></div>
              {formattedEffectiveAt && <div><dt className="text-xs text-[var(--ink-3)]">Date d’effet</dt><dd className="mt-1 font-semibold">{formattedEffectiveAt}</dd></div>}
            </dl>
            {plannedAction === "pause" ? (
              <p className="text-sm text-[var(--ink-2)]">La diffusion sera suspendue à la fin de la période. Vos données seront conservées et nous reviendrons vers vous concernant <strong>{connectorName}</strong>.</p>
            ) : (
              <p className="text-sm text-[var(--ink-2)]">La diffusion s’arrêtera à la fin de la période en cours. Aucun nouveau prélèvement ne sera effectué après cette date.</p>
            )}
            <p className="text-sm text-[var(--ink-3)]">Vous recevrez une confirmation par e-mail.</p>
          </div>
        )}

        {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
        <DialogFooter className="flex-row flex-wrap justify-end gap-2 space-x-0 border-t border-[var(--line)] pt-3">
          {step === "confirm" ? (
            <>
              <PageButtonSecondary disabled={!!submitting} onClick={() => { setStep("reason"); setPlannedAction(null); setError(""); }}><ArrowLeft size={16} /> Modifier mon choix</PageButtonSecondary>
              <Button variant={plannedAction === "cancel" ? "destructive" : "accent"} className="h-11" disabled={!plannedAction || !!submitting} onClick={() => plannedAction && submit(plannedAction)}>
                {submitting ? "Confirmation…" : plannedAction === "pause" ? "Confirmer la pause" : "Confirmer la résiliation"}
              </Button>
            </>
          ) : (
            <>
              <PageButtonSecondary onClick={close}>Garder mon abonnement</PageButtonSecondary>
              {connectorReason ? (
                <>
                  <PageButtonSecondary disabled={!canContinue} onClick={() => continueToConfirmation("cancel")}>Continuer la résiliation</PageButtonSecondary>
                  <PageButtonPrimary disabled={!canContinue} onClick={() => continueToConfirmation("pause")}>Mettre mon abonnement en pause</PageButtonPrimary>
                </>
              ) : (
                <Button variant="destructive" className="h-11" disabled={!canContinue} onClick={() => continueToConfirmation("cancel")}>{reason ? "Continuer" : "Continuer sans répondre"}</Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
