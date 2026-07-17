import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { getCategory, getPublicDeals, formatPrice, type SearchItem, type DealItem, type CategoryChild } from "@/lib/comparator-api";
import WatchButton from "@/components/comparateur/watch-button";
import { seo } from "@/lib/seo";

export const revalidate = 300;

type Params = Promise<{ locale: string; slug: string }>;
type Search = Promise<{ country?: string; offset?: string }>;

const PAGE_SIZE = 48;
// En dessous de ce nombre de produits, le rayon est du « thin content » :
// on le laisse crawlable (follow) mais hors index.
const MIN_INDEXABLE_PRODUCTS = 8;

function normCountry(c?: string): string {
  return c && /^[A-Za-z]{2}$/.test(c) ? c.toUpperCase() : "FR";
}
// Offset assaini et aligné sur la taille de page (évite les quasi-doublons ?offset=1, 2…).
function normOffset(o?: string): number {
  const n = Number.parseInt(o ?? "", 10);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n / PAGE_SIZE) * PAGE_SIZE;
}
function merchantLabel(count: number): string {
  return count <= 1 ? "1 marchand" : `${count} marchands`;
}

// La page rayon est une « home d'univers » : bons plans du rayon + tuiles
// sous-rayons + grille. Chaque section s'active quand ses données existent
// (≥ MIN_DEALS vraies baisses ; sous-rayons classés) — pas de section vide.
const MIN_DEALS = 3;
const DEALS_LIMIT = 6;

const clamp2: CSSProperties = { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" };
const sectionTitleStyle: CSSProperties = {
  fontFamily: "var(--font-display)",
  fontSize: "clamp(20px, 2.4vw, 26px)",
  fontWeight: 700,
  letterSpacing: "-0.025em",
  color: "var(--ink)",
  margin: 0,
};
const serifItalic: CSSProperties = {
  fontFamily: "var(--font-serif)",
  fontStyle: "italic",
  fontWeight: 400,
  color: "var(--ink-2)",
  letterSpacing: "-0.02em",
};
const dropPill: CSSProperties = {
  position: "absolute",
  left: "12px",
  top: "12px",
  padding: "4px 10px",
  borderRadius: "var(--r-pill)",
  background: "var(--success-bg)",
  color: "var(--success)",
  fontSize: "12px",
  fontWeight: 600,
};
const pageLinkStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "8px",
  padding: "10px 18px",
  border: "1px solid var(--line)",
  borderRadius: "var(--r-lg)",
  background: "var(--surface)",
  boxShadow: "var(--sh-xs)",
  fontFamily: "var(--font-sans)",
  fontSize: "14px",
  fontWeight: 600,
  color: "var(--ink)",
  textDecoration: "none",
  whiteSpace: "nowrap",
};

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: Search }): Promise<Metadata> {
  const { slug } = await params;
  const country = normCountry((await searchParams).country);
  const data = await getCategory(slug, country);
  if (!data) return { title: "Rayon introuvable", robots: { index: false } };
  const label = data.category.labelfr;
  return {
    title: `${label} — comparateur de prix | Feedplug`,
    description: `Comparez les prix de ${data.total} produits du rayon ${label} chez plusieurs marchands, avec l'historique des prix.`,
    // Canonical SANS paramètres (ni country, ni offset) : une seule URL de
    // référence par rayon.
    alternates: { canonical: `${seo.siteUrl}/rayon/${slug}` },
    robots: { index: data.total >= MIN_INDEXABLE_PRODUCTS, follow: true },
  };
}

function ProductCard({ item, country }: { item: SearchItem; country: string }) {
  const multi = item.merchantCount > 1;
  return (
    <div style={{ position: "relative", display: "flex" }}>
      <Link href={`/comparateur/produit/${item.id}?country=${country}`} className="card-hover" style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", background: "var(--surface)", borderRadius: "var(--r-xl)", boxShadow: "var(--sh-sm)", textDecoration: "none", color: "inherit" }}>
        <div style={{ position: "relative", height: "176px", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--paper-2)" }}>
          {item.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.imageUrl} alt={item.title} loading="lazy" style={{ height: "100%", width: "100%", objectFit: "contain", padding: "16px" }} />
          ) : (
            <span style={{ fontFamily: "var(--font-mono)", fontSize: "12px", color: "var(--ink-4)" }}>sans visuel</span>
          )}
          {multi && (
            <span style={{ position: "absolute", left: "12px", top: "12px", padding: "4px 10px", borderRadius: "var(--r-pill)", background: "var(--success-bg)", color: "var(--success)", fontSize: "12px", fontWeight: 600 }}>{item.merchantCount} offres</span>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "16px" }}>
          {item.brand && <p style={{ margin: 0, fontFamily: "var(--font-mono)", fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--ink-4)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.brand}</p>}
          <p style={{ ...clamp2, margin: "6px 0 0", fontFamily: "var(--font-sans)", fontSize: "15px", fontWeight: 500, lineHeight: 1.35, color: "var(--ink)" }}>{item.title}</p>
          <div style={{ marginTop: "auto", paddingTop: "16px" }}>
            <p style={{ margin: 0, fontSize: "12px", color: "var(--ink-3)" }}>à partir de</p>
            <p style={{ margin: "2px 0 0", fontFamily: "var(--font-display)", fontSize: "24px", fontWeight: 700, letterSpacing: "-0.02em", color: "var(--ink)" }}>{formatPrice(item.lowestPrice, item.currency)}</p>
            <p style={{ margin: "3px 0 0", fontSize: "12px", color: "var(--ink-3)" }}>{multi ? `chez ${merchantLabel(item.merchantCount)}` : "Vendu par 1 marchand"}</p>
          </div>
        </div>
      </Link>
      <div style={{ position: "absolute", top: "10px", right: "10px", zIndex: 2 }}>
        <WatchButton groupId={item.id} country={country} variant="compact" />
      </div>
    </div>
  );
}

/** Meilleure (plus négative) des deux baisses disponibles, sinon null. */
function bestDrop(it: DealItem): number | null {
  const vals = [it.pctVs30d, it.rrpDropPct].filter(
    (v): v is number => typeof v === "number" && v < 0,
  );
  if (vals.length === 0) return null;
  return Math.min(...vals);
}

function RayonDealCard({ item, country }: { item: DealItem; country: string }) {
  const drop = bestDrop(item);
  return (
    <Link href={`/comparateur/produit/${item.id}?country=${country}`} className="card-hover" style={{ display: "flex", flexDirection: "column", overflow: "hidden", background: "var(--surface)", borderRadius: "var(--r-xl)", boxShadow: "var(--sh-sm)", textDecoration: "none", color: "inherit" }}>
      <div style={{ position: "relative", height: "132px", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--paper-2)" }}>
        {item.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.imageUrl} alt={item.title} loading="lazy" style={{ height: "100%", width: "100%", objectFit: "contain", padding: "12px" }} />
        ) : (
          <span style={{ fontFamily: "var(--font-mono)", fontSize: "12px", color: "var(--ink-4)" }}>sans visuel</span>
        )}
        {drop != null && <span style={dropPill}>{drop}%</span>}
      </div>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "12px 14px 14px" }}>
        <p style={{ ...clamp2, margin: 0, fontFamily: "var(--font-sans)", fontSize: "14px", fontWeight: 500, lineHeight: 1.35, color: "var(--ink)" }}>{item.title}</p>
        <p style={{ margin: "auto 0 0", paddingTop: "10px", fontFamily: "var(--font-display)", fontSize: "19px", fontWeight: 700, letterSpacing: "-0.02em", color: "var(--ink)" }}>{formatPrice(item.lowestPrice, item.currency)}</p>
      </div>
    </Link>
  );
}

function SousRayonTile({ child }: { child: CategoryChild }) {
  // URL provisoire /rayon/{feuille} (id == slug, résolue par la route actuelle).
  // La migration vers /{univers}/{sous-rayon} (spec SEO §1.1) se fera avec des
  // 301 au moment du chantier taxonomie.
  return (
    <Link href={`/rayon/${child.slug}`} className="card-hover" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", padding: "16px 18px", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: "var(--r-xl)", boxShadow: "var(--sh-xs)", textDecoration: "none", color: "inherit" }}>
      <span style={{ fontFamily: "var(--font-sans)", fontSize: "15px", fontWeight: 600, color: "var(--ink)" }}>{child.labelfr}</span>
      <span style={{ fontFamily: "var(--font-mono)", fontSize: "12px", color: "var(--ink-3)", whiteSpace: "nowrap" }}>
        {child.productcount} produit{child.productcount > 1 ? "s" : ""}
      </span>
    </Link>
  );
}

export default async function RayonPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { slug } = await params;
  const sp = await searchParams;
  const country = normCountry(sp.country);
  const offset = normOffset(sp.offset);
  // Deals du rayon en parallèle du rayon lui-même ; un échec des deals ne doit
  // jamais faire tomber la page (section simplement absente).
  const [data, dealsData] = await Promise.all([
    getCategory(slug, country, { limit: PAGE_SIZE, offset }),
    getPublicDeals({ country, category: slug, limit: DEALS_LIMIT }).catch(() => null),
  ]);
  if (!data) notFound();

  const { category, items, total } = data;
  const merchants = data.merchants ?? 0;
  // Tuiles : uniquement les sous-rayons qui ont des produits classés (le
  // compteur vaut 0 tant que la reclassification n'a pas tourné → section masquée).
  const children = (data.children ?? []).filter((c) => c.productcount > 0);
  // Bandeau bons plans : seulement de VRAIES baisses, et assez pour une rangée.
  // Sur les rayons récents l'historique de prix n'a que quelques jours : la
  // section s'activera toute seule quand les données existeront.
  const deals = (dealsData?.items ?? []).filter((d) => bestDrop(d) != null).slice(0, DEALS_LIMIT);
  const showDeals = deals.length >= MIN_DEALS;
  // N'afficher les bons plans qu'en page 1 : les pages 2+ restent des listings.
  const isFirstPage = offset === 0;

  // Pagination crawlable : liens <a> classiques (?offset=) rendus côté serveur
  // pour que les robots atteignent les pages 2+ sans JavaScript.
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageIndex = Math.min(Math.floor(offset / PAGE_SIZE), pageCount - 1);
  const hasPrev = offset > 0;
  const hasNext = offset + PAGE_SIZE < total;
  const pageHref = (targetOffset: number): string => {
    const qs = new URLSearchParams();
    if (sp.country) qs.set("country", country);
    if (targetOffset > 0) qs.set("offset", String(targetOffset));
    const s = qs.toString();
    return `/rayon/${slug}${s ? `?${s}` : ""}`;
  };

  // Fil d'Ariane : Accueil → Rayon.
  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Accueil", item: `${seo.siteUrl}/` },
      { "@type": "ListItem", position: 2, name: category.labelfr, item: `${seo.siteUrl}/rayon/${slug}` },
    ],
  };

  return (
    <main style={{ maxWidth: "1120px", margin: "0 auto", padding: "48px var(--page-padding-x) 80px" }}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "14px", fontWeight: 500, color: "var(--ink-3)", textDecoration: "none" }}>
        <span aria-hidden="true">&larr;</span> Tous les rayons
      </Link>
      <h1 style={{ fontFamily: "var(--font-display)", fontSize: "clamp(32px, 4.5vw, 52px)", fontWeight: 700, letterSpacing: "-0.035em", lineHeight: 1.0, color: "var(--ink)", margin: "14px 0 0" }}>
        {category.labelfr}
      </h1>
      <p style={{ margin: "12px 0 0", fontSize: "15px", color: "var(--ink-3)" }}>
        <span style={{ fontWeight: 600, color: "var(--ink)" }}>{total}</span> produit{total > 1 ? "s" : ""} comparé{total > 1 ? "s" : ""}
        {merchants > 1 && (
          <> chez <span style={{ fontWeight: 600, color: "var(--ink)" }}>{merchants}</span> marchands</>
        )}
      </p>

      {isFirstPage && showDeals && (
        <section aria-label={`Bons plans ${category.labelfr}`} style={{ marginTop: "36px" }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: "10px" }}>
            <h2 style={sectionTitleStyle}>
              Les vraies <em style={serifItalic}>baisses</em> du rayon
            </h2>
            <Link href="/deals" style={{ fontSize: "14px", fontWeight: 600, color: "var(--accent)", textDecoration: "none" }}>
              Tous les bons plans <span aria-hidden="true">&rarr;</span>
            </Link>
          </div>
          <div className="rg6" style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(0, 1fr))", gap: "12px", marginTop: "16px" }}>
            {deals.map((d) => <RayonDealCard key={d.id} item={d} country={country} />)}
          </div>
        </section>
      )}

      {isFirstPage && children.length > 0 && (
        <section aria-label={`Sous-rayons ${category.labelfr}`} style={{ marginTop: "36px" }}>
          <h2 style={sectionTitleStyle}>
            Explorer par <em style={serifItalic}>sous-rayon</em>
          </h2>
          <div className="rg4" style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "12px", marginTop: "16px" }}>
            {children.map((c) => <SousRayonTile key={c.id} child={c} />)}
          </div>
        </section>
      )}

      {items.length > 0 ? (
        <>
          {isFirstPage && (showDeals || children.length > 0) && (
            <h2 style={{ ...sectionTitleStyle, marginTop: "44px" }}>
              Tous les <em style={serifItalic}>produits</em>
            </h2>
          )}
          <div className="rg4" style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "16px", marginTop: isFirstPage && (showDeals || children.length > 0) ? "16px" : "28px" }}>
            {items.map((it) => <ProductCard key={it.id} item={it} country={country} />)}
          </div>
          {pageCount > 1 && (
            <nav aria-label="Pagination du rayon" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: "16px", marginTop: "40px" }}>
              {hasPrev && (
                <a href={pageHref(offset - PAGE_SIZE)} className="card-hover" style={pageLinkStyle}>
                  <span aria-hidden="true">&larr;</span> Page précédente
                </a>
              )}
              <span style={{ fontFamily: "var(--font-mono)", fontSize: "13px", color: "var(--ink-3)" }}>
                Page {pageIndex + 1} sur {pageCount}
              </span>
              {hasNext && (
                <a href={pageHref(offset + PAGE_SIZE)} className="card-hover" style={pageLinkStyle}>
                  Page suivante <span aria-hidden="true">&rarr;</span>
                </a>
              )}
            </nav>
          )}
        </>
      ) : (
        <div style={{ marginTop: "28px", textAlign: "center", padding: "64px 24px", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: "var(--r-2xl)", boxShadow: "var(--sh-xs)" }}>
          <p style={{ margin: 0, fontFamily: "var(--font-display)", fontSize: "18px", fontWeight: 600, color: "var(--ink)" }}>Bientôt des produits ici</p>
          <p style={{ margin: "6px 0 0", fontSize: "14px", color: "var(--ink-3)" }}>
            Ce rayon s&apos;enrichit au fil des marchands.{" "}
            <Link href="/" style={{ color: "var(--accent)", textDecoration: "none" }}>Voir d&apos;autres rayons</Link>
          </p>
        </div>
      )}
    </main>
  );
}
