"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import * as Icons from "lucide-react";
import {
  getCategories,
  getInterests,
  setInterests,
  getFavoriteBrands,
  setFavoriteBrands,
  getDemographics,
  setDemographics,
  type ComparatorCategory,
} from "@/lib/comparator-api";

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

const STEP_COUNT = 3;

// 13 régions métropolitaines + Outre-mer. Select propre (fini le texte libre → données sales).
const FR_REGIONS = [
  "Auvergne-Rhône-Alpes",
  "Bourgogne-Franche-Comté",
  "Bretagne",
  "Centre-Val de Loire",
  "Corse",
  "Grand Est",
  "Hauts-de-France",
  "Île-de-France",
  "Normandie",
  "Nouvelle-Aquitaine",
  "Occitanie",
  "Pays de la Loire",
  "Provence-Alpes-Côte d'Azur",
  "Outre-mer",
];

function CategoryIcon({ name }: { name: string | null }) {
  const lib = Icons as unknown as Record<string, React.ComponentType<{ style?: CSSProperties; "aria-hidden"?: boolean }>>;
  const Cmp = (name && lib[name]) || Icons.Tag;
  return <Cmp style={{ width: "22px", height: "22px" }} aria-hidden={true} />;
}

const titleStyle: CSSProperties = {
  fontFamily: "var(--font-display)",
  fontSize: "clamp(28px, 4.2vw, 44px)",
  fontWeight: 700,
  letterSpacing: "-0.035em",
  lineHeight: 1.02,
  color: "var(--ink)",
  margin: "22px 0 0",
  maxWidth: "640px",
  textWrap: "balance",
};
const emStyle: CSSProperties = {
  fontFamily: "var(--font-serif)",
  fontStyle: "italic",
  fontWeight: 400,
  color: "var(--ink-2)",
  letterSpacing: "-0.02em",
};
const subStyle: CSSProperties = {
  fontFamily: "var(--font-sans)",
  fontSize: "17px",
  lineHeight: 1.55,
  color: "var(--ink-2)",
  margin: "16px 0 0",
  maxWidth: "560px",
};

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [authError, setAuthError] = useState(false);

  // Étape 1 — catégories.
  const [categories, setCategories] = useState<ComparatorCategory[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Étape 2 — marques favorites.
  const [brands, setBrands] = useState<string[]>([]);
  const [brandInput, setBrandInput] = useState("");

  // Étape 3 — région (light + désirable). Le socio-démo lourd est déféré au profil.
  const [region, setRegion] = useState<string | undefined>(undefined);
  // Écran de récompense en fin de parcours.
  const [done, setDone] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [cats, mine, myBrands, myDemo] = await Promise.all([
          getCategories(),
          getInterests(),
          getFavoriteBrands(),
          getDemographics(),
        ]);
        if (!active) return;
        setCategories(cats.categories || []);
        setSelected(new Set(mine.categoryIds || []));
        setBrands(myBrands.brands || []);
        setRegion(myDemo.demographics.region ?? undefined);
      } catch (e) {
        if (!active) return;
        if ((e as { status?: number }).status === 401) setAuthError(true);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  function toggleCategory(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function addBrand() {
    const b = brandInput.trim();
    if (!b) return;
    setBrands((prev) => (prev.some((x) => x.toLowerCase() === b.toLowerCase()) ? prev : [...prev, b].slice(0, 30)));
    setBrandInput("");
  }
  function removeBrand(b: string) {
    setBrands((prev) => prev.filter((x) => x !== b));
  }

  // Persiste l'étape courante puis avance. `skip` n'enregistre pas l'étape (on passe outre).
  async function next(skip = false) {
    if (saving) return;
    setSaving(true);
    try {
      if (!skip) {
        if (step === 0) await setInterests(Array.from(selected));
        else if (step === 1) await setFavoriteBrands(brands);
        // Consentement PAR L'ACTION : fournir sa région = autoriser la perso (pas de case-piège).
        else if (step === 2) await setDemographics({ region, consent: !!region });
      }
      if (step >= STEP_COUNT - 1) {
        setDone(true); // écran de récompense, au lieu d'une redirection sèche
        return;
      }
      setStep((s) => s + 1);
    } catch (e) {
      if ((e as { status?: number }).status === 401) setAuthError(true);
    } finally {
      setSaving(false);
    }
  }

  if (authError) {
    return (
      <main style={{ maxWidth: "520px", margin: "0 auto", padding: "96px var(--page-padding-x)", textAlign: "center" }}>
        <p style={{ fontFamily: "var(--font-display)", fontSize: "22px", fontWeight: 700, color: "var(--ink)", margin: 0 }}>
          Connexion requise
        </p>
        <p style={{ margin: "10px 0 22px", fontSize: "15px", color: "var(--ink-3)" }}>
          Connectez-vous pour personnaliser vos recommandations.
        </p>
        <Link href="/compte" className="cta-btn" style={{ display: "inline-flex", padding: "13px 22px", borderRadius: "var(--r-lg)", fontWeight: 600, textDecoration: "none" }}>
          Se connecter
        </Link>
      </main>
    );
  }

  if (done) {
    return <RewardScreen categoriesCount={selected.size} region={region} onGo={() => router.replace("/compte/feed")} />;
  }

  const isLast = step === STEP_COUNT - 1;

  return (
    <main style={{ maxWidth: "880px", margin: "0 auto", padding: "56px var(--page-padding-x) 96px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
        <div style={eyebrowStyle}>
          <span style={dotStyle} />
          Personnalisation — étape {step + 1}/{STEP_COUNT}
        </div>
        {/* Stepper visuel. */}
        <div style={{ display: "flex", gap: "6px" }} aria-hidden={true}>
          {Array.from({ length: STEP_COUNT }).map((_, i) => (
            <span
              key={i}
              style={{
                width: i === step ? "28px" : "16px",
                height: "6px",
                borderRadius: "999px",
                background: i <= step ? "var(--accent)" : "var(--line)",
                transition: "width 160ms ease, background 160ms ease",
              }}
            />
          ))}
        </div>
      </div>

      {loading ? (
        <p style={{ margin: "40px 0 0", fontSize: "15px", color: "var(--ink-3)" }}>Chargement…</p>
      ) : (
        <>
          {step === 0 && (
            <StepCategories categories={categories} selected={selected} toggle={toggleCategory} />
          )}
          {step === 1 && (
            <StepBrands
              brands={brands}
              brandInput={brandInput}
              setBrandInput={setBrandInput}
              addBrand={addBrand}
              removeBrand={removeBrand}
            />
          )}
          {step === 2 && (
            <StepRegion region={region} setRegion={setRegion} />
          )}

          <div style={{ display: "flex", alignItems: "center", gap: "16px", margin: "36px 0 0", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => next(false)}
              disabled={saving}
              className="cta-btn"
              style={{
                display: "inline-flex",
                alignItems: "center",
                padding: "14px 24px",
                fontFamily: "var(--font-sans)",
                fontSize: "15px",
                fontWeight: 600,
                borderRadius: "var(--r-lg)",
                cursor: saving ? "default" : "pointer",
                opacity: saving ? 0.6 : 1,
              }}
            >
              {saving ? "Enregistrement…" : isLast ? "Terminer" : "Continuer"}
            </button>
            <button
              type="button"
              onClick={() => next(true)}
              disabled={saving}
              style={{
                background: "none",
                border: "none",
                cursor: saving ? "default" : "pointer",
                fontFamily: "var(--font-sans)",
                fontSize: "14px",
                fontWeight: 500,
                color: "var(--ink-3)",
                textDecoration: "underline",
                textUnderlineOffset: "3px",
                padding: "8px 4px",
              }}
            >
              {isLast ? "Passer et voir mon feed" : "Passer cette étape"}
            </button>
          </div>
        </>
      )}
    </main>
  );
}

function StepCategories({
  categories,
  selected,
  toggle,
}: {
  categories: ComparatorCategory[];
  selected: Set<string>;
  toggle: (id: string) => void;
}) {
  return (
    <>
      <h1 className="hero-h" style={titleStyle}>
        Qu&apos;est-ce qui vous <em style={emStyle}>intéresse ?</em>
      </h1>
      <p style={subStyle}>
        Choisissez vos catégories. On vous remontera les meilleures baisses de prix dans votre feed.
      </p>
      <div
        className="rg3"
        style={{ margin: "36px 0 0", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "12px" }}
      >
        {categories.map((c) => {
          const active = selected.has(c.id);
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => toggle(c.id)}
              aria-pressed={active}
              className="card-hover"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "14px",
                padding: "18px 20px",
                textAlign: "left",
                cursor: "pointer",
                background: active ? "var(--accent-bg)" : "var(--surface)",
                border: `1.5px solid ${active ? "var(--accent)" : "var(--line)"}`,
                borderRadius: "var(--r-xl)",
                boxShadow: "var(--sh-xs)",
                color: "inherit",
                transition: "background 120ms ease, border-color 120ms ease",
              }}
            >
              <span
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: "44px",
                  height: "44px",
                  borderRadius: "var(--r-lg)",
                  background: active ? "var(--accent)" : "var(--accent-bg)",
                  color: active ? "var(--paper)" : "var(--accent-2)",
                  flexShrink: 0,
                }}
              >
                <CategoryIcon name={c.icon} />
              </span>
              <span style={{ fontFamily: "var(--font-sans)", fontSize: "16px", fontWeight: 600, color: "var(--ink)" }}>
                {c.labelfr}
              </span>
            </button>
          );
        })}
      </div>
      <p style={{ fontSize: "13px", color: "var(--ink-4)", margin: "18px 0 0" }}>
        {selected.size} catégorie{selected.size > 1 ? "s" : ""} sélectionnée{selected.size > 1 ? "s" : ""}
      </p>
    </>
  );
}

function StepBrands({
  brands,
  brandInput,
  setBrandInput,
  addBrand,
  removeBrand,
}: {
  brands: string[];
  brandInput: string;
  setBrandInput: (v: string) => void;
  addBrand: () => void;
  removeBrand: (b: string) => void;
}) {
  return (
    <>
      <h1 className="hero-h" style={titleStyle}>
        Vos marques <em style={emStyle}>préférées ?</em>
      </h1>
      <p style={subStyle}>
        Ajoutez les marques que vous suivez. On les fera remonter dans vos recommandations.{" "}
        <span style={{ color: "var(--ink-4)" }}>Facultatif.</span>
      </p>
      <div style={{ display: "flex", gap: "10px", margin: "32px 0 0", maxWidth: "440px" }}>
        <input
          type="text"
          value={brandInput}
          onChange={(e) => setBrandInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addBrand();
            }
          }}
          placeholder="Ex. Apple, Nike, Dyson…"
          className="input-field"
          style={{ flex: 1, padding: "12px 14px", borderRadius: "var(--r-lg)", fontSize: "15px" }}
        />
        <button
          type="button"
          onClick={addBrand}
          className="card-hover"
          style={{
            padding: "12px 18px",
            borderRadius: "var(--r-lg)",
            border: "1.5px solid var(--line)",
            background: "var(--surface)",
            fontFamily: "var(--font-sans)",
            fontSize: "15px",
            fontWeight: 600,
            color: "var(--ink)",
            cursor: "pointer",
          }}
        >
          Ajouter
        </button>
      </div>
      {brands.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", margin: "20px 0 0" }}>
          {brands.map((b) => (
            <span
              key={b}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 12px 8px 14px",
                borderRadius: "var(--r-pill)",
                background: "var(--accent-bg)",
                color: "var(--accent-2)",
                fontSize: "14px",
                fontWeight: 600,
              }}
            >
              {b}
              <button
                type="button"
                onClick={() => removeBrand(b)}
                aria-label={`Retirer ${b}`}
                style={{ display: "inline-flex", background: "none", border: "none", cursor: "pointer", color: "inherit", padding: 0 }}
              >
                <Icons.X style={{ width: "15px", height: "15px" }} aria-hidden={true} />
              </button>
            </span>
          ))}
        </div>
      )}
    </>
  );
}

function StepRegion({
  region,
  setRegion,
}: {
  region: string | undefined;
  setRegion: (r: string | undefined) => void;
}) {
  return (
    <>
      <h1 className="hero-h" style={titleStyle}>
        Vous êtes <em style={emStyle}>où ?</em>
      </h1>
      <p style={subStyle}>
        On calibre vos alertes et fait remonter les bons plans{" "}
        <strong style={{ fontWeight: 600, color: "var(--ink)" }}>près de chez vous</strong>. Un clic, et c&apos;est réglé.
      </p>
      <div
        className="rg3"
        style={{ margin: "32px 0 0", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "10px" }}
      >
        {FR_REGIONS.map((r) => {
          const active = region === r;
          return (
            <button
              key={r}
              type="button"
              onClick={() => setRegion(active ? undefined : r)}
              aria-pressed={active}
              className="card-hover"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                padding: "14px 16px",
                textAlign: "left",
                cursor: "pointer",
                background: active ? "var(--accent-bg)" : "var(--surface)",
                border: `1.5px solid ${active ? "var(--accent)" : "var(--line)"}`,
                borderRadius: "var(--r-xl)",
                boxShadow: "var(--sh-xs)",
                color: "inherit",
                transition: "background 120ms ease, border-color 120ms ease",
              }}
            >
              <Icons.MapPin
                style={{ width: "18px", height: "18px", color: active ? "var(--accent-2)" : "var(--ink-4)", flexShrink: 0 }}
                aria-hidden={true}
              />
              <span style={{ fontFamily: "var(--font-sans)", fontSize: "14px", fontWeight: 600, color: "var(--ink)" }}>{r}</span>
            </button>
          );
        })}
      </div>
      <p style={{ fontSize: "13px", lineHeight: 1.5, color: "var(--ink-4)", margin: "18px 0 0", maxWidth: "560px" }}>
        En choisissant votre région, vous autorisez Feedplug à personnaliser votre feed et vos alertes. Facultatif,
        supprimable à tout moment — voir la{" "}
        <Link href="/confidentialite" style={{ color: "var(--accent)", textDecoration: "underline" }}>
          politique de confidentialité
        </Link>
        .
      </p>
    </>
  );
}

function RewardScreen({
  categoriesCount,
  region,
  onGo,
}: {
  categoriesCount: number;
  region: string | undefined;
  onGo: () => void;
}) {
  return (
    <main style={{ maxWidth: "560px", margin: "0 auto", padding: "80px var(--page-padding-x) 96px", textAlign: "center" }}>
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: "64px",
          height: "64px",
          borderRadius: "999px",
          background: "var(--accent-bg)",
          color: "var(--accent-2)",
        }}
      >
        <Icons.Sparkles style={{ width: "30px", height: "30px" }} aria-hidden={true} />
      </span>
      <h1 className="hero-h" style={{ ...titleStyle, margin: "24px 0 0", maxWidth: "none" }}>
        Votre feed est <em style={emStyle}>prêt.</em>
      </h1>
      <p style={{ ...subStyle, margin: "16px auto 0" }}>
        {categoriesCount > 0
          ? `On a calé vos recommandations sur ${categoriesCount} catégorie${categoriesCount > 1 ? "s" : ""}${region ? ` en ${region}` : ""}. Plus vous suivrez de prix, plus il s'affinera.`
          : "On vous montre les meilleures baisses de prix. Suivez des produits pour affiner votre feed."}
      </p>
      <button
        type="button"
        onClick={onGo}
        className="cta-btn"
        style={{
          display: "inline-flex",
          alignItems: "center",
          margin: "32px 0 0",
          padding: "14px 28px",
          fontFamily: "var(--font-sans)",
          fontSize: "15px",
          fontWeight: 600,
          borderRadius: "var(--r-lg)",
          cursor: "pointer",
        }}
      >
        Voir mon feed
      </button>
      <p style={{ margin: "18px 0 0", fontSize: "13px", color: "var(--ink-4)" }}>
        Vous pourrez compléter votre profil quand vous voulez depuis{" "}
        <Link href="/compte/profil" style={{ color: "var(--ink-3)", textDecoration: "underline" }}>
          Mon profil
        </Link>
        .
      </p>
    </main>
  );
}
