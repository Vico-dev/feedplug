"use client";

import { Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { apiClient } from "@/lib/api";
import { SESSION_API_CACHE_KEYS, readSessionApiCache, writeSessionApiCache } from "@/lib/session-api-cache";
import { ArrowRight, Building2, Phone, Mail, MapPin, Database, Sparkles, FileText, Receipt, Hash, ChevronDown } from "lucide-react";
import { COUNTRY_DIAL_CODES, buildE164 } from "@/data/country-dial-codes";
import { buildLocalizedPath, getLocalePrefixFromPathname } from "@/lib/locale-navigation";
import { appendShopifyEmbeddedParams } from "@/lib/shopify-navigation";

const COMPANY_INFO_CACHE_TTL_MS = 2 * 60 * 1000;

type CompanyInfo = {
  companyName: string;
  phoneE164: string;
  billingEmail: string;
  hasCompletedCompanyInfo: boolean;
  vatNumber?: string | null;
  siren?: string | null;
};

function OnboardingPageContent() {
  const { isAuthenticated, isLoading, user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const localePrefix = getLocalePrefixFromPathname(pathname);
  const [mounted, setMounted] = useState(false);
  const [companyInfo, setCompanyInfo] = useState<CompanyInfo | null>(null);
  const [companyInfoLoading, setCompanyInfoLoading] = useState(true);
  const [companyName, setCompanyName] = useState("");
  const [phoneCountryDial, setPhoneCountryDial] = useState("+33");
  const [phoneCustomDial, setPhoneCustomDial] = useState("");
  const [phoneNational, setPhoneNational] = useState("");
  const [billingEmail, setBillingEmail] = useState(user?.email ?? "");
  const [addressLine1, setAddressLine1] = useState("");
  const [addressLine2, setAddressLine2] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("FR");
  const [vatNumber, setVatNumber] = useState("");
  const [siren, setSiren] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showBillingDetails, setShowBillingDetails] = useState(false);
  const [autoProvisioning, setAutoProvisioning] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || isLoading) return;
    if (!isAuthenticated) {
      router.replace(appendShopifyEmbeddedParams(buildLocalizedPath("/login", localePrefix), searchParams));
    }
  }, [mounted, isLoading, isAuthenticated, localePrefix, router, searchParams]);

  useEffect(() => {
    if (!isAuthenticated || !mounted) return;
    let cancelled = false;
    (async () => {
      setCompanyInfoLoading(true);
      try {
        const cachedCompanyInfo = readSessionApiCache<CompanyInfo>(
          SESSION_API_CACHE_KEYS.companyInfo,
          COMPANY_INFO_CACHE_TTL_MS
        );
        if (cachedCompanyInfo) {
          if (!cancelled) {
            setCompanyInfo(cachedCompanyInfo);
            if (cachedCompanyInfo.vatNumber) setVatNumber(cachedCompanyInfo.vatNumber);
            if (cachedCompanyInfo.siren) setSiren(cachedCompanyInfo.siren);
            setCompanyInfoLoading(false);
          }
          return;
        }
        const res = await apiClient.get<CompanyInfo>("/account/company-info");
        if (!cancelled) {
          writeSessionApiCache(SESSION_API_CACHE_KEYS.companyInfo, res.data);
          writeSessionApiCache(SESSION_API_CACHE_KEYS.companyInfoStatus, {
            hasCompletedCompanyInfo: !!res.data.hasCompletedCompanyInfo,
          });
          setCompanyInfo(res.data);
          if (res.data.vatNumber) setVatNumber(res.data.vatNumber);
          if (res.data.siren) setSiren(res.data.siren);
        }
      } catch {
        if (!cancelled) setCompanyInfo(null);
      } finally {
        if (!cancelled) setCompanyInfoLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [isAuthenticated, mounted]);

  useEffect(() => {
    if (user?.email && !billingEmail) setBillingEmail(user.email);
  }, [user?.email, billingEmail]);

  // P0-6 — Le nom d'entreprise / de compte est déjà collecté à l'inscription
  // (accountName). On évite de le redemander dans un 2e formulaire : si l'info
  // de société n'est pas encore marquée comme complétée mais qu'on dispose d'un
  // nom de compte, on la pré-provisionne en arrière-plan pour sauter cet écran
  // et passer directement à la connexion de source. Reste un fallback : si le
  // PUT échoue, le formulaire s'affiche normalement.
  // Garde « une seule fois » par ref, PAS par état : mettre `autoProvisioning`
  // dans les dépendances de l'effet (bug 22/07/2026) le faisait s'auto-relancer
  // dès `setAutoProvisioning(true)` → la passe de nettoyage posait cancelled=true
  // sur la requête en vol → le `finally` gardé par `!cancelled` ne remettait
  // JAMAIS le drapeau à false → spinner infini pour TOUT nouveau compte.
  const autoProvisionStartedRef = useRef(false);
  useEffect(() => {
    if (companyInfoLoading) return;
    if (!companyInfo || companyInfo.hasCompletedCompanyInfo) return;
    const inferredName = (user?.account?.name || "").trim();
    if (!inferredName) return;
    if (autoProvisionStartedRef.current) return;
    autoProvisionStartedRef.current = true;
    let cancelled = false;
    setAutoProvisioning(true);
    (async () => {
      try {
        await apiClient.put("/account/company-info", { companyName: inferredName });
        if (cancelled) return;
        const provisioned: CompanyInfo = {
          companyName: inferredName,
          phoneE164: "",
          billingEmail: companyInfo.billingEmail || (user?.email ?? ""),
          hasCompletedCompanyInfo: true,
          vatNumber: companyInfo.vatNumber ?? null,
          siren: companyInfo.siren ?? null,
        };
        setCompanyInfo(provisioned);
        writeSessionApiCache(SESSION_API_CACHE_KEYS.companyInfo, provisioned);
        writeSessionApiCache(SESSION_API_CACHE_KEYS.companyInfoStatus, {
          hasCompletedCompanyInfo: true,
        });
      } catch {
        // Fallback : on laisse le formulaire s'afficher (pré-rempli ci-dessous).
        setCompanyName(inferredName);
      } finally {
        // TOUJOURS relâcher le drapeau — le laisser à true est précisément le bug.
        setAutoProvisioning(false);
      }
    })();
    return () => { cancelled = true; };
  }, [companyInfoLoading, companyInfo, user?.account?.name, user?.email]);

  const handleSubmitCompanyInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError("");
    const name = companyName.trim();
    if (!name) {
      setSubmitError("Le nom de l'entreprise est requis.");
      return;
    }
    // Téléphone, TVA, SIREN et adresse sont optionnels à l'onboarding
    // (collectés au moment du paiement). On valide seulement le format si fournis.
    let e164 = "";
    if (phoneNational.trim()) {
      const dial = phoneCountryDial === "OTHER" ? phoneCustomDial.trim() : phoneCountryDial;
      if (!dial) {
        setSubmitError("Indicatif pays requis pour « Autre ».");
        return;
      }
      e164 = buildE164(dial, phoneNational);
      if (!e164 || e164.length < 10) {
        setSubmitError("Numéro de téléphone invalide (avec indicatif pays).");
        return;
      }
    }
    const email = billingEmail.trim();
    const vat = vatNumber.trim();
    const sirenClean = siren.trim().replace(/\s/g, "");
    if (sirenClean && sirenClean.length !== 9) {
      setSubmitError("Le SIREN doit comporter 9 chiffres.");
      return;
    }
    const addr1 = addressLine1.trim();
    const postal = postalCode.trim();
    const cityVal = city.trim();
    const countryVal = country.trim() || "FR";
    setSubmitting(true);
    try {
      await apiClient.put("/account/company-info", {
        companyName: name,
        phoneE164: e164 || undefined,
        billingEmail: email || undefined,
        addressLine1: addr1 || undefined,
        addressLine2: addressLine2.trim() || undefined,
        postalCode: postal || undefined,
        city: cityVal || undefined,
        country: countryVal,
        vatNumber: vat || undefined,
        siren: sirenClean || undefined,
      });
      setCompanyInfo({
        companyName: name,
        phoneE164: e164,
        billingEmail: email,
        hasCompletedCompanyInfo: true,
        vatNumber: vat,
        siren: sirenClean,
      });
      writeSessionApiCache(SESSION_API_CACHE_KEYS.companyInfo, {
        companyName: name,
        phoneE164: e164,
        billingEmail: email,
        hasCompletedCompanyInfo: true,
        vatNumber: vat,
        siren: sirenClean,
      });
      writeSessionApiCache(SESSION_API_CACHE_KEYS.companyInfoStatus, {
        hasCompletedCompanyInfo: true,
      });
    } catch (err: unknown) {
      let msg = "Erreur lors de l'enregistrement.";
      if (err && typeof err === "object") {
        const e = err as { message?: string; response?: { message?: string } };
        msg = (e.message || e.response?.message || msg) as string;
      }
      setSubmitError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const saveOnboardingProgressAndGoTo = async (path: string) => {
    try {
      await apiClient.put("/onboarding/progress", {
        currentStep: "dashboard",
        completedSteps: ["welcome"],
        collectedData: { welcomeCompletedAt: new Date().toISOString() },
      });
    } catch {
      // Non bloquant
    }
    router.push(appendShopifyEmbeddedParams(path, searchParams));
  };

  // P0-6 — On ouvre directement le catalogue de connecteurs (modal) plutôt que
  // d'atterrir sur une page Sources vide : ?connect=1 déclenche l'ouverture côté
  // /sources.
  const handleConnectSource = () => saveOnboardingProgressAndGoTo(buildLocalizedPath("/sources?connect=1", localePrefix));
  const handleStartTour = () => saveOnboardingProgressAndGoTo(buildLocalizedPath("/dashboard?startTour=1", localePrefix));

  if (!mounted || isLoading || !isAuthenticated || companyInfoLoading || autoProvisioning) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "var(--paper-2)",
        }}
      >
        <div style={{ textAlign: "center" }}>
          <div
            style={{
              width: "40px",
              height: "40px",
              border: "4px solid var(--line)",
              borderTop: "4px solid var(--accent)",
              borderRadius: "50%",
              animation: "spin 1s linear infinite",
              margin: "0 auto 16px",
            }}
          />
          <p style={{ color: "var(--ink-3)", fontSize: "14px" }}>Chargement...</p>
        </div>
      </div>
    );
  }

  // On masque le formulaire société tant qu'on tente le pré-provisionnement
  // automatique (P0-6) : il ne s'affiche qu'en fallback si l'info reste absente.
  const showCompanyForm =
    companyInfoLoading === false &&
    !autoProvisioning &&
    !companyInfo?.hasCompletedCompanyInfo;

  if (showCompanyForm) {
    const inputStyle = {
      width: "100%" as const,
      padding: "10px 12px",
      border: "1px solid var(--line)",
      borderRadius: "6px",
      fontSize: "14px",
      color: "#0a0a0a",
      backgroundColor: "#ffffff",
    };
    const labelStyle = { display: "block" as const, fontSize: "14px", fontWeight: "500" as const, color: "var(--ink-2)", marginBottom: "6px" };

    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "var(--paper-2)", padding: "24px" }}>
        <div style={{ maxWidth: "480px", width: "100%" }}>
          <h1 style={{ fontSize: "24px", fontWeight: "600", color: "#0a0a0a", marginBottom: "8px" }}>
            Créons votre espace FeedPlug
          </h1>
          <p style={{ fontSize: "15px", color: "var(--ink-3)", marginBottom: "24px", lineHeight: 1.6 }}>
            Un nom d&apos;entreprise suffit pour démarrer — vous y êtes presque.
            Les informations de facturation s&apos;ajoutent plus tard, au moment du paiement.
          </p>

          <form onSubmit={handleSubmitCompanyInfo} style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            {submitError && (
              <div style={{ padding: "12px", backgroundColor: "var(--danger-bg)", border: "1px solid #fecaca", borderRadius: "6px", color: "var(--danger)", fontSize: "14px" }}>
                {submitError}
              </div>
            )}

            <div>
              <label style={labelStyle}>
                <Building2 style={{ width: "16px", height: "16px", display: "inline-block", verticalAlign: "middle", marginRight: "6px" }} />
                Nom de l&apos;entreprise <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                required
                placeholder="Raison sociale"
                style={inputStyle}
              />
            </div>

            <button
              type="button"
              onClick={() => setShowBillingDetails((v) => !v)}
              style={{ display: "flex", alignItems: "center", gap: "6px", alignSelf: "flex-start", background: "none", border: "none", padding: 0, fontSize: "14px", fontWeight: 500, color: "var(--accent)", cursor: "pointer" }}
            >
              <ChevronDown style={{ width: "16px", height: "16px", transition: "transform 0.15s", transform: showBillingDetails ? "rotate(180deg)" : "none" }} />
              {showBillingDetails ? "Masquer les informations de facturation" : "Ajouter mes informations de facturation (optionnel)"}
            </button>

            {showBillingDetails && (
              <>
            <div>
              <label style={labelStyle}>
                <Phone style={{ width: "16px", height: "16px", display: "inline-block", verticalAlign: "middle", marginRight: "6px" }} />
                Téléphone (avec indicatif pays){" "}
                <span style={{ color: "var(--ink-4)", fontWeight: 400 }}>(optionnel)</span>
              </label>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <select
                  value={phoneCountryDial}
                  onChange={(e) => setPhoneCountryDial(e.target.value)}
                  style={{ ...inputStyle, width: "auto", minWidth: "140px" }}
                >
                  {COUNTRY_DIAL_CODES.map((c) => (
                    <option key={c.code} value={c.dial}>{c.dial === "OTHER" ? "… " : `${c.dial} `}{c.label}</option>
                  ))}
                </select>
                {phoneCountryDial === "OTHER" && (
                  <input
                    type="text"
                    value={phoneCustomDial}
                    onChange={(e) => setPhoneCustomDial(e.target.value)}
                    placeholder="+XX"
                    style={{ ...inputStyle, width: "80px" }}
                  />
                )}
                <input
                  type="tel"
                  value={phoneNational}
                  onChange={(e) => setPhoneNational(e.target.value)}
                  placeholder="6 12 34 56 78"
                  style={{ ...inputStyle, flex: 1, minWidth: "140px" }}
                />
              </div>
              <p style={{ fontSize: "12px", color: "var(--ink-3)", marginTop: "4px" }}>Sans le 0 initial pour la France (ex. 6 12 34 56 78)</p>
            </div>

            <div>
              <label style={labelStyle}>
                <Mail style={{ width: "16px", height: "16px", display: "inline-block", verticalAlign: "middle", marginRight: "6px" }} />
                Email de facturation{" "}
                <span style={{ color: "var(--ink-4)", fontWeight: 400 }}>(optionnel)</span>
              </label>
              <input
                type="email"
                value={billingEmail}
                onChange={(e) => setBillingEmail(e.target.value)}
                placeholder="facturation@entreprise.com"
                style={inputStyle}
              />
            </div>

            <div>
              <label style={labelStyle}>
                <Receipt style={{ width: "16px", height: "16px", display: "inline-block", verticalAlign: "middle", marginRight: "6px" }} />
                N° de TVA intracommunautaire{" "}
                <span style={{ color: "var(--ink-4)", fontWeight: 400 }}>(optionnel)</span>
              </label>
              <input
                type="text"
                value={vatNumber}
                onChange={(e) => setVatNumber(e.target.value)}
                placeholder="FR12345678901"
                style={inputStyle}
              />
            </div>

            <div>
              <label style={labelStyle}>
                <Hash style={{ width: "16px", height: "16px", display: "inline-block", verticalAlign: "middle", marginRight: "6px" }} />
                SIREN <span style={{ color: "var(--ink-4)", fontWeight: 400 }}>(optionnel)</span>
              </label>
              <input
                type="text"
                value={siren}
                onChange={(e) => setSiren(e.target.value.replace(/\D/g, "").slice(0, 9))}
                placeholder="SIREN (9 chiffres)"
                style={inputStyle}
              />
              <p style={{ fontSize: "12px", color: "var(--ink-3)", marginTop: "4px" }}>Numéro SIREN à 9 chiffres.</p>
            </div>

            <div style={{ borderTop: "1px solid var(--line)", paddingTop: "16px", marginTop: "8px" }}>
              <p style={{ fontSize: "13px", fontWeight: "500", color: "var(--ink-2)", marginBottom: "12px" }}>
                <MapPin style={{ width: "14px", height: "14px", display: "inline-block", verticalAlign: "middle", marginRight: "4px" }} />
                Adresse de facturation{" "}
                <span style={{ color: "var(--ink-4)", fontWeight: 400 }}>(optionnel)</span>
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <input type="text" value={addressLine1} onChange={(e) => setAddressLine1(e.target.value)} placeholder="Adresse ligne 1" style={inputStyle} />
                <input type="text" value={addressLine2} onChange={(e) => setAddressLine2(e.target.value)} placeholder="Ligne 2" style={inputStyle} />
                <div style={{ display: "flex", gap: "8px" }}>
                  <input type="text" value={postalCode} onChange={(e) => setPostalCode(e.target.value)} placeholder="Code postal" style={{ ...inputStyle, flex: 1 }} />
                  <input type="text" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ville" style={{ ...inputStyle, flex: 2 }} />
                </div>
                <input type="text" value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Pays (ex. FR)" style={{ ...inputStyle, maxWidth: "100px" }} />
              </div>
            </div>
              </>
            )}

            <button
              type="submit"
              disabled={submitting}
              style={{
                width: "100%",
                padding: "14px 24px",
                backgroundColor: submitting ? "var(--ink-4)" : "#0a0a0a",
                color: "#ffffff",
                border: "none",
                borderRadius: "8px",
                fontSize: "16px",
                fontWeight: "500",
                cursor: submitting ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
              }}
            >
              {submitting ? "Enregistrement…" : "Continuer"}
              {!submitting && <ArrowRight style={{ width: "18px", height: "18px" }} />}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const steps = [
    {
      icon: Database,
      title: "Connectez votre catalogue",
      desc: "Shopify, PrestaShop, CSV ou flux XML — FeedPlug importe vos produits en quelques secondes.",
    },
    {
      icon: Sparkles,
      title: "FeedPlug analyse et optimise",
      desc: "Score qualité par produit, titres et descriptions retravaillés, enrichissement assisté par l'IA.",
    },
    {
      icon: FileText,
      title: "Diffusez sur tous vos canaux",
      desc: "Un flux propre et adapté pour Google Shopping, Meta, Cdiscount, TikTok, ChatGPT et plus encore.",
    },
  ];

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "var(--paper-2)",
        padding: "24px",
      }}
    >
      <div style={{ maxWidth: "560px", width: "100%" }}>
        <div
          style={{
            padding: "12px 16px",
            backgroundColor: "var(--success-bg)",
            border: "1px solid #BBF7D0",
            borderRadius: "8px",
            marginBottom: "24px",
          }}
        >
          <p style={{ margin: 0, fontSize: "14px", color: "var(--success)", fontWeight: "500" }}>
            ✓ 30 jours d&apos;essai gratuit — Sans carte bancaire
          </p>
          <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--success)", opacity: 0.9 }}>
            Testez toutes les fonctionnalités sans engagement
          </p>
        </div>

        <h1 style={{ fontSize: "28px", fontWeight: "600", color: "#0a0a0a", marginBottom: "8px" }}>
          Bienvenue{user?.firstName ? ` ${user.firstName}` : ""} !
        </h1>
        <p style={{ fontSize: "16px", color: "var(--ink-3)", marginBottom: "24px", lineHeight: 1.6 }}>
          FeedPlug transforme votre catalogue en flux produit propres et optimisés,
          prêts à diffuser sur tous vos canaux de vente.
        </p>

        <div style={{ marginBottom: "12px", fontSize: "14px", fontWeight: "600", color: "var(--ink-2)" }}>
          Comment ça marche
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "28px" }}>
          {steps.map(({ icon: Icon, title, desc }, index) => (
            <div
              key={title}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "14px",
                padding: "16px",
                border: "1px solid var(--line)",
                borderRadius: "12px",
                backgroundColor: "#ffffff",
              }}
            >
              <div style={{ position: "relative", width: "40px", height: "40px", flexShrink: 0 }}>
                <div
                  style={{
                    width: "40px",
                    height: "40px",
                    borderRadius: "10px",
                    backgroundColor: "var(--accent-bg)",
                    color: "var(--accent)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Icon style={{ width: "20px", height: "20px" }} />
                </div>
                <div
                  style={{
                    position: "absolute",
                    top: "-7px",
                    left: "-7px",
                    width: "21px",
                    height: "21px",
                    borderRadius: "999px",
                    backgroundColor: "#0a0a0a",
                    color: "#ffffff",
                    fontSize: "11px",
                    fontWeight: 700,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {index + 1}
                </div>
              </div>
              <div>
                <div style={{ fontSize: "15px", fontWeight: "600", color: "#0a0a0a" }}>{title}</div>
                <div style={{ fontSize: "13px", color: "var(--ink-3)", marginTop: "3px", lineHeight: 1.55 }}>{desc}</div>
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <button
            type="button"
            onClick={handleConnectSource}
            style={{
              width: "100%",
              padding: "14px 24px",
              backgroundColor: "var(--accent)",
              color: "#ffffff",
              border: "none",
              borderRadius: "8px",
              fontSize: "16px",
              fontWeight: "500",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
            }}
          >
            Connecter ma première source
            <ArrowRight style={{ width: "18px", height: "18px" }} />
          </button>
          {/* P1 — La visite guidée passe au rang d'option secondaire (lien discret)
              pour ne pas concurrencer l'action d'activation principale. */}
          <div style={{ textAlign: "center" }}>
            <button
              type="button"
              onClick={handleStartTour}
              style={{
                background: "none",
                border: "none",
                padding: "4px 8px",
                fontSize: "13px",
                color: "var(--ink-4)",
                textDecoration: "underline",
                cursor: "pointer",
              }}
            >
              Ou faire d&apos;abord la visite guidée (2 min)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100vh", backgroundColor: "var(--paper-2)" }} />}>
      <OnboardingPageContent />
    </Suspense>
  );
}
