"use client";

import { AccountSupportPanel } from "@/components/admin/account-support-panel";
import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { apiClient } from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";
import {
  Search,
  Building2,
  Users,
  Database,
  FileText,
  Calendar,
  Mail,
  ChevronLeft,
  ChevronRight,
  Pencil,
  UserPlus,
  X,
} from "lucide-react";
import {
  PageLayout,
  PageHeader,
  PageLoading,
  PageError,
} from "@/components/layout";

interface Account {
  id: string;
  name: string;
  plan: string;
  email: string | null;
  trialEndsAt: string | null;
  addonIA?: boolean;
  createdAt: string;
  updatedAt: string;
  usersCount: number;
  sourcesCount: number;
  feedsCount: number;
}

interface AdminAccountsResponse {
  accounts: Account[];
  total: number;
  totalPages: number;
}

interface AdminMessageResponse {
  message?: string;
}

interface AdminAccountUpdateResponse extends AdminMessageResponse {
  account: Pick<Account, "id" | "plan" | "trialEndsAt" | "addonIA" | "updatedAt">;
}

interface ProspectInvitationResponse extends AdminMessageResponse {
  account: Pick<Account, "id" | "name" | "email" | "plan" | "trialEndsAt" | "addonIA">;
}

interface AdminApiError {
  message?: string;
  response?: {
    data?: AdminMessageResponse;
  };
}

function getAdminErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null) {
    const apiError = error as AdminApiError;
    return apiError.response?.data?.message || apiError.message || fallback;
  }
  return fallback;
}

export default function AdminAccountsPage() {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const [supportAccount, setSupportAccount] = useState<Account | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [limit] = useState(25);
  const [totalPages, setTotalPages] = useState(0);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [modalPlan, setModalPlan] = useState<string>("STARTER");
  const [modalAddonIA, setModalAddonIA] = useState<boolean>(false);
  const [extendTrialMonths, setExtendTrialMonths] = useState<number>(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteSending, setInviteSending] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteForm, setInviteForm] = useState({
    email: "",
    firstName: "",
    lastName: "",
    accountName: "",
    plan: "PROFESSIONAL",
    trialMonths: 2,
    addonIA: true,
  });

  useEffect(() => {
    if (!authLoading && !user?.isStaff) {
      router.replace("/dashboard");
    }
  }, [authLoading, user?.isStaff, router]);

  const fetchAccounts = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      });
      if (searchTerm) params.set("search", searchTerm);
      const response = await apiClient.get<AdminAccountsResponse>(`/admin/accounts?${params}`);
      setAccounts(response.data.accounts || []);
      setTotal(response.data.total || 0);
      setTotalPages(response.data.totalPages || 1);
    } catch (err: unknown) {
      console.error("Error fetching accounts:", err);
      setError(getAdminErrorMessage(err, "Erreur lors du chargement des comptes"));
    } finally {
      setLoading(false);
    }
  }, [limit, page, searchTerm]);

  useEffect(() => {
    if (user?.isStaff) {
      void fetchAccounts();
    }
  }, [fetchAccounts, user?.isStaff]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchTerm(searchInput.trim());
    setPage(1);
  };

  const handleProspectInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteSending(true);
    setInviteError(null);
    setSaveMessage(null);
    try {
      const response = await apiClient.post<ProspectInvitationResponse>("/admin/prospect-invitations", inviteForm);
      const invited = response.data.account;
      setSaveMessage(
        `Invitation envoyée à ${invited.email} · ${planLabels[invited.plan] || invited.plan} offert jusqu’au ${new Date(invited.trialEndsAt || "").toLocaleDateString("fr-FR")}.`,
      );
      setInviteOpen(false);
      setInviteForm({ email: "", firstName: "", lastName: "", accountName: "", plan: "PROFESSIONAL", trialMonths: 2, addonIA: true });
      await fetchAccounts();
    } catch (err: unknown) {
      setInviteError(getAdminErrorMessage(err, "Impossible d’envoyer l’invitation."));
    } finally {
      setInviteSending(false);
    }
  };

  const planLabels: Record<string, string> = {
    STARTER: "Starter",
    PROFESSIONAL: "Pro",
    ENTERPRISE: "Enterprise",
  };

  const PLAN_IDS = ["STARTER", "PROFESSIONAL", "ENTERPRISE"] as const;

  const openPlanModal = (account: Account) => {
    setEditingAccount(account);
    setModalPlan(account.plan || "STARTER");
    setModalAddonIA(!!account.addonIA);
    setExtendTrialMonths(0);
    setSaveError(null);
  };

  const closePlanModal = () => {
    setEditingAccount(null);
    setSaveError(null);
  };

  const handleSavePlan = async () => {
    if (!editingAccount) return;
    setSaving(true);
    setSaveError(null);
    setSaveMessage(null);
    try {
      const body: { plan?: string; trialEndsAt?: string | null; addonIA?: boolean } = {};
      body.plan = modalPlan;
      body.addonIA = modalAddonIA;
      if (extendTrialMonths > 0) {
        const base = editingAccount.trialEndsAt
          ? new Date(editingAccount.trialEndsAt)
          : new Date();
        if (base.getTime() < Date.now()) base.setTime(Date.now());
        base.setMonth(base.getMonth() + extendTrialMonths);
        body.trialEndsAt = base.toISOString();
      }
      const response = await apiClient.patch<AdminAccountUpdateResponse>(`/admin/accounts/${editingAccount.id}`, body);
      const savedAccount = response.data.account;
      setAccounts((prev) =>
        prev.map((a) =>
          a.id === editingAccount.id
            ? {
                ...a,
                plan: savedAccount.plan,
                addonIA: savedAccount.addonIA,
                trialEndsAt: savedAccount.trialEndsAt,
                updatedAt: savedAccount.updatedAt,
              }
            : a
        )
      );
      setSaveMessage(
        `${editingAccount.name} : ${savedAccount.plan}${savedAccount.addonIA ? " · Pack IA actif" : " · Pack IA inactif"}`,
      );
      closePlanModal();
    } catch (err: unknown) {
      setSaveError(getAdminErrorMessage(err, "Erreur lors de la mise à jour"));
    } finally {
      setSaving(false);
    }
  };

  if (!authLoading && !user?.isStaff) {
    return null;
  }

  if (loading && accounts.length === 0) {
    return (
      <PageLayout>
        <PageLoading message="Chargement des comptes…" style={{ minHeight: "50vh" }} />
      </PageLayout>
    );
  }

  if (error && accounts.length === 0) {
    return (
      <PageLayout>
        <PageError message={error} onRetry={fetchAccounts} />
      </PageLayout>
    );
  }

  return (
    <PageLayout>
      <PageHeader
        title="Tous les comptes"
        subtitle={`${total} compte${total !== 1 ? "s" : ""} au total`}
      />

      {/* Barre de recherche */}
      <form
        onSubmit={handleSearch}
        style={{
          display: "flex",
          gap: "12px",
          marginBottom: "24px",
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <div style={{ position: "relative", flex: "1", minWidth: "280px" }}>
          <Search
            style={{
              position: "absolute",
              left: "12px",
              top: "50%",
              transform: "translateY(-50%)",
              width: "18px",
              height: "18px",
              color: "var(--ink-4)",
            }}
          />
          <input
            type="text"
            placeholder="Rechercher par nom ou email..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            style={{
              width: "100%",
              padding: "10px 12px 10px 40px",
              border: "1px solid var(--line)",
              borderRadius: "2px",
              fontSize: "14px",
              outline: "none",
            }}
          />
        </div>
        <button
          type="submit"
          style={{
            padding: "10px 20px",
            backgroundColor: "#0a0a0a",
            color: "#ffffff",
            border: "none",
            borderRadius: "2px",
            fontSize: "14px",
            fontWeight: "500",
            cursor: "pointer",
          }}
        >
          Rechercher
        </button>
        <button
          type="button"
          onClick={() => { setInviteError(null); setInviteOpen(true); }}
          style={{
            padding: "10px 16px",
            backgroundColor: "var(--ink)",
            color: "var(--surface, #fff)",
            border: "1px solid var(--ink)",
            borderRadius: "2px",
            fontSize: "14px",
            fontWeight: "600",
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <UserPlus size={16} />
          Inviter un prospect
        </button>
        {searchTerm && (
          <button
            type="button"
            onClick={() => {
              setSearchInput("");
              setSearchTerm("");
              setPage(1);
            }}
            style={{
              padding: "10px 16px",
              backgroundColor: "transparent",
              color: "var(--ink-3)",
              border: "1px solid var(--line)",
              borderRadius: "2px",
              fontSize: "14px",
              cursor: "pointer",
            }}
          >
            Réinitialiser
          </button>
        )}
      </form>

      {saveMessage ? (
        <div className="mb-4 border-l-2 border-emerald-500 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          {saveMessage}
        </div>
      ) : null}

      {/* Tableau des comptes */}
      <div
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid var(--line)",
          borderRadius: "2px",
          overflow: "hidden",
          boxShadow: "none",
        }}
      >
        {accounts.length === 0 ? (
          <div
            style={{
              padding: "48px",
              textAlign: "center",
              color: "var(--ink-3)",
            }}
          >
            <Building2
              style={{
                width: "48px",
                height: "48px",
                margin: "0 auto 16px",
                opacity: 0.5,
              }}
            />
            <p>Aucun compte trouvé</p>
          </div>
        ) : (
          <>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr
                    style={{
                      backgroundColor: "var(--paper-2)",
                      borderBottom: "1px solid var(--line)",
                    }}
                  >
                    <th
                      style={{
                        padding: "12px 16px",
                        textAlign: "left",
                        fontSize: "12px",
                        fontWeight: "600",
                        color: "var(--ink-3)",
                        textTransform: "uppercase",
                      }}
                    >
                      Compte
                    </th>
                    <th
                      style={{
                        padding: "12px 16px",
                        textAlign: "left",
                        fontSize: "12px",
                        fontWeight: "600",
                        color: "var(--ink-3)",
                        textTransform: "uppercase",
                      }}
                    >
                      Plan
                    </th>
                    <th
                      style={{
                        padding: "12px 16px",
                        textAlign: "center",
                        fontSize: "12px",
                        fontWeight: "600",
                        color: "var(--ink-3)",
                        textTransform: "uppercase",
                      }}
                    >
                      Utilisateurs
                    </th>
                    <th
                      style={{
                        padding: "12px 16px",
                        textAlign: "center",
                        fontSize: "12px",
                        fontWeight: "600",
                        color: "var(--ink-3)",
                        textTransform: "uppercase",
                      }}
                    >
                      Sources
                    </th>
                    <th
                      style={{
                        padding: "12px 16px",
                        textAlign: "center",
                        fontSize: "12px",
                        fontWeight: "600",
                        color: "var(--ink-3)",
                        textTransform: "uppercase",
                      }}
                    >
                      Flux
                    </th>
                    <th
                      style={{
                        padding: "12px 16px",
                        textAlign: "left",
                        fontSize: "12px",
                        fontWeight: "600",
                        color: "var(--ink-3)",
                        textTransform: "uppercase",
                      }}
                    >
                      Créé le
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((account) => (
                    <tr
                      key={account.id}
                      style={{ borderBottom: "1px solid var(--paper-2)" }}
                    >
                      <td style={{ padding: "16px" }}>
                        <div>
                          <div
                            style={{
                              fontWeight: "500",
                              color: "#0a0a0a",
                              marginBottom: "4px",
                            }}
                          >
                            {account.name}
                          </div>
                          <div
                            style={{
                              fontSize: "12px",
                              color: "var(--ink-3)",
                              display: "flex",
                              alignItems: "center",
                              gap: "6px",
                            }}
                          >
                            <Mail size={12} />
                            {account.email || (
                              <span style={{ fontStyle: "italic" }}>
                                —
                              </span>
                            )}
                          </div>
                          <div
                            style={{
                              fontSize: "11px",
                              color: "var(--ink-4)",
                              marginTop: "4px",
                              fontFamily: "monospace",
                            }}
                          >
                            {account.id}
                            <button type="button" onClick={() => setSupportAccount(account)} className="mt-2 block font-sans text-sm text-blue-600 underline underline-offset-4">Activité et incidents</button>
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: "16px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <span
                            style={{
                              padding: "4px 10px",
                              borderRadius: "2px",
                              fontSize: "12px",
                              fontWeight: "500",
                              backgroundColor: "#fafafa",
                              color: "var(--ink-2)",
                              border: "1px solid var(--line)",
                            }}
                          >
                            {planLabels[account.plan] || account.plan}
                          </span>
                          <button
                            type="button"
                            onClick={() => openPlanModal(account)}
                            title="Changer le plan"
                            style={{
                              padding: "4px 8px",
                              border: "1px solid var(--line)",
                              borderRadius: "2px",
                              background: "#fff",
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              fontSize: "12px",
                              color: "var(--ink-3)",
                            }}
                          >
                            <Pencil size={14} />
                            Changer
                          </button>
                        </div>
                        {account.trialEndsAt && (
                          <div style={{ fontSize: "11px", color: "var(--ink-3)", marginTop: "4px" }}>
                            Essai jusqu&apos;au {new Date(account.trialEndsAt).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" })}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: "16px", textAlign: "center" }}>
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "4px 10px",
                            backgroundColor: "var(--success-bg)",
                            borderRadius: "2px",
                          }}
                        >
                          <Users size={14} style={{ color: "var(--success)" }} />
                          <span style={{ fontWeight: "500" }}>
                            {account.usersCount}
                          </span>
                        </div>
                      </td>
                      <td style={{ padding: "16px", textAlign: "center" }}>
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "4px 10px",
                            backgroundColor: "var(--accent-bg)",
                            borderRadius: "2px",
                          }}
                        >
                          <Database size={14} style={{ color: "var(--accent)" }} />
                          <span style={{ fontWeight: "500" }}>
                            {account.sourcesCount}
                          </span>
                        </div>
                      </td>
                      <td style={{ padding: "16px", textAlign: "center" }}>
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "4px 10px",
                            backgroundColor: "var(--accent-bg)",
                            borderRadius: "2px",
                          }}
                        >
                          <FileText size={14} style={{ color: "var(--accent)" }} />
                          <span style={{ fontWeight: "500" }}>
                            {account.feedsCount}
                          </span>
                        </div>
                      </td>
                      <td style={{ padding: "16px", color: "var(--ink-3)", fontSize: "14px" }}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                          }}
                        >
                          <Calendar size={14} />
                          {new Date(account.createdAt).toLocaleDateString(
                            "fr-FR",
                            {
                              day: "2-digit",
                              month: "2-digit",
                              year: "numeric",
                            }
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "16px",
                  borderTop: "1px solid var(--line)",
                  backgroundColor: "#fafafa",
                }}
              >
                <span style={{ fontSize: "14px", color: "var(--ink-3)" }}>
                  Page {page} sur {totalPages} • {total} compte
                  {total !== 1 ? "s" : ""}
                </span>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1}
                    style={{
                      padding: "8px 12px",
                      border: "1px solid var(--line)",
                      borderRadius: "2px",
                      backgroundColor: "#ffffff",
                      cursor: page <= 1 ? "not-allowed" : "pointer",
                      opacity: page <= 1 ? 0.5 : 1,
                    }}
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page >= totalPages}
                    style={{
                      padding: "8px 12px",
                      border: "1px solid var(--line)",
                      borderRadius: "2px",
                      backgroundColor: "#ffffff",
                      cursor: page >= totalPages ? "not-allowed" : "pointer",
                      opacity: page >= totalPages ? 0.5 : 1,
                    }}
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {inviteOpen && (
        <div
          style={{ position: "fixed", inset: 0, backgroundColor: "rgba(0,0,0,0.48)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60 }}
          onClick={() => setInviteOpen(false)}
        >
          <form
            onSubmit={handleProspectInvite}
            style={{ backgroundColor: "var(--surface, #fff)", color: "var(--ink, #111)", borderRadius: "8px", padding: "24px", maxWidth: "560px", width: "92%", boxShadow: "0 24px 60px rgba(0,0,0,0.24)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <h3 style={{ margin: 0, fontSize: "20px", fontWeight: 700 }}>Inviter un nouveau client</h3>
              <button type="button" onClick={() => setInviteOpen(false)} aria-label="Fermer" style={{ border: 0, background: "transparent", color: "inherit", cursor: "pointer" }}><X size={20} /></button>
            </div>
            <p style={{ margin: "0 0 20px", color: "var(--ink-3)", fontSize: "14px" }}>
              FeedPlug crée un espace indépendant et envoie au prospect un lien pour définir son mot de passe.
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <label style={{ fontSize: "13px", fontWeight: 600 }}>Prénom
                <input value={inviteForm.firstName} onChange={(e) => setInviteForm((v) => ({ ...v, firstName: e.target.value }))} style={{ width: "100%", marginTop: "6px", padding: "10px", border: "1px solid var(--line)", borderRadius: "4px", background: "var(--surface, #fff)", color: "var(--ink, #111)" }} />
              </label>
              <label style={{ fontSize: "13px", fontWeight: 600 }}>Nom
                <input value={inviteForm.lastName} onChange={(e) => setInviteForm((v) => ({ ...v, lastName: e.target.value }))} style={{ width: "100%", marginTop: "6px", padding: "10px", border: "1px solid var(--line)", borderRadius: "4px", background: "var(--surface, #fff)", color: "var(--ink, #111)" }} />
              </label>
            </div>
            <label style={{ display: "block", marginTop: "12px", fontSize: "13px", fontWeight: 600 }}>Email professionnel
              <input type="email" required value={inviteForm.email} onChange={(e) => setInviteForm((v) => ({ ...v, email: e.target.value }))} style={{ width: "100%", marginTop: "6px", padding: "10px", border: "1px solid var(--line)", borderRadius: "4px", background: "var(--surface, #fff)", color: "var(--ink, #111)" }} />
            </label>
            <label style={{ display: "block", marginTop: "12px", fontSize: "13px", fontWeight: 600 }}>Entreprise / nom de l’espace
              <input required value={inviteForm.accountName} onChange={(e) => setInviteForm((v) => ({ ...v, accountName: e.target.value }))} style={{ width: "100%", marginTop: "6px", padding: "10px", border: "1px solid var(--line)", borderRadius: "4px", background: "var(--surface, #fff)", color: "var(--ink, #111)" }} />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginTop: "12px" }}>
              <label style={{ fontSize: "13px", fontWeight: 600 }}>Plan offert
                <select value={inviteForm.plan} onChange={(e) => setInviteForm((v) => ({ ...v, plan: e.target.value }))} style={{ width: "100%", marginTop: "6px", padding: "10px", border: "1px solid var(--line)", borderRadius: "4px", background: "var(--surface, #fff)", color: "var(--ink, #111)" }}>
                  {PLAN_IDS.map((id) => <option key={id} value={id}>{planLabels[id]}</option>)}
                </select>
              </label>
              <label style={{ fontSize: "13px", fontWeight: 600 }}>Période offerte
                <select value={inviteForm.trialMonths} onChange={(e) => setInviteForm((v) => ({ ...v, trialMonths: Number(e.target.value) }))} style={{ width: "100%", marginTop: "6px", padding: "10px", border: "1px solid var(--line)", borderRadius: "4px", background: "var(--surface, #fff)", color: "var(--ink, #111)" }}>
                  {[1, 2, 3, 4, 5, 6].map((months) => <option key={months} value={months}>{months} mois</option>)}
                </select>
              </label>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "16px", fontSize: "14px", fontWeight: 600 }}>
              <input type="checkbox" checked={inviteForm.addonIA} onChange={(e) => setInviteForm((v) => ({ ...v, addonIA: e.target.checked }))} />
              Inclure le Pack IA pendant l’essai
            </label>
            {inviteError && <p style={{ color: "var(--danger)", fontSize: "14px", margin: "14px 0 0" }}>{inviteError}</p>}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "22px" }}>
              <button type="button" onClick={() => setInviteOpen(false)} style={{ padding: "10px 16px", border: "1px solid var(--line)", borderRadius: "4px", background: "transparent", color: "inherit", cursor: "pointer" }}>Annuler</button>
              <button type="submit" disabled={inviteSending} style={{ padding: "10px 16px", border: 0, borderRadius: "4px", background: "var(--ink, #111)", color: "var(--surface, #fff)", cursor: inviteSending ? "wait" : "pointer", fontWeight: 700 }}>
                {inviteSending ? "Création et envoi…" : "Créer et envoyer l’invitation"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Changer le plan */}
      {editingAccount && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(0,0,0,0.4)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 50,
          }}
          onClick={closePlanModal}
        >
          <div
            style={{
              backgroundColor: "#fff",
              borderRadius: "8px",
              padding: "24px",
              maxWidth: "420px",
              width: "90%",
              boxShadow: "0 20px 25px -5px rgba(0,0,0,0.1), 0 8px 10px -6px rgba(0,0,0,0.1)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
              <h3 style={{ margin: 0, fontSize: "18px", fontWeight: "600" }}>
                Changer le plan — {editingAccount.name}
              </h3>
              <button
                type="button"
                onClick={closePlanModal}
                style={{
                  border: "none",
                  background: "none",
                  cursor: "pointer",
                  padding: "4px",
                  color: "var(--ink-3)",
                }}
              >
                <X size={20} />
              </button>
            </div>
            <div style={{ marginBottom: "16px" }}>
              <label style={{ display: "block", fontSize: "14px", fontWeight: "500", marginBottom: "6px" }}>
                Plan
              </label>
              <select
                value={modalPlan}
                onChange={(e) => setModalPlan(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  border: "1px solid var(--line)",
                  borderRadius: "4px",
                  fontSize: "14px",
                }}
              >
                {PLAN_IDS.map((id) => (
                  <option key={id} value={id}>
                    {planLabels[id]}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ marginBottom: "16px", display: "flex", alignItems: "center", gap: "8px" }}>
              <input
                type="checkbox"
                id="modal-addon-ia"
                checked={modalAddonIA}
                onChange={(e) => setModalAddonIA(e.target.checked)}
                style={{ width: "18px", height: "18px", cursor: "pointer" }}
              />
              <label htmlFor="modal-addon-ia" style={{ fontSize: "14px", fontWeight: "500", cursor: "pointer" }}>
                Pack IA (génération titres + images)
              </label>
            </div>
            <div style={{ marginBottom: "20px" }}>
              <label style={{ display: "block", fontSize: "14px", fontWeight: "500", marginBottom: "6px" }}>
                Prolonger l&apos;essai
              </label>
              <select
                value={extendTrialMonths}
                onChange={(e) => setExtendTrialMonths(Number(e.target.value))}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  border: "1px solid var(--line)",
                  borderRadius: "4px",
                  fontSize: "14px",
                }}
              >
                <option value={0}>Ne pas modifier la date d&apos;essai</option>
                <option value={1}>+ 1 mois à partir de maintenant (ou fin d&apos;essai actuelle)</option>
                <option value={2}>+ 2 mois</option>
                <option value={3}>+ 3 mois</option>
              </select>
            </div>
            {saveError && (
              <p style={{ color: "var(--danger)", fontSize: "14px", marginBottom: "12px" }}>{saveError}</p>
            )}
            <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={closePlanModal}
                style={{
                  padding: "8px 16px",
                  border: "1px solid var(--line)",
                  borderRadius: "4px",
                  background: "#fff",
                  cursor: "pointer",
                  fontSize: "14px",
                }}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleSavePlan}
                disabled={saving}
                style={{
                  padding: "8px 16px",
                  border: "none",
                  borderRadius: "4px",
                  background: saving ? "var(--ink-4)" : "#0a0a0a",
                  color: "#fff",
                  cursor: saving ? "not-allowed" : "pointer",
                  fontSize: "14px",
                }}
              >
                {saving ? "Enregistrement…" : "Enregistrer"}
              </button>
            </div>
          </div>
        </div>
      )}
      <AccountSupportPanel account={supportAccount} onClose={() => setSupportAccount(null)} />
    </PageLayout>
  );
}
