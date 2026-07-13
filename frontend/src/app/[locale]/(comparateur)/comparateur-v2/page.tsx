import Link from "next/link";
import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { ArrowRight, BellRing, ChartNoAxesCombined, Eye, MailCheck, Search, ShieldCheck, Sparkles, TrendingDown } from "lucide-react";

const spotlight = {
  title: "Acer FA300 SSD Gen5 - 1 To",
  category: "Stockage",
  bestPrice: "209,90 €",
  topPrice: "249 €",
  merchantCount: 4,
  spread: "39 €",
  status: "Prix en baisse sur 30 jours",
  imageUrl: "https://static2-ecemea.acer.com/media/catalog/product/a/c/acer_fa300_gen5_ssd_packaging_and_product_bl.9bwwa.167.jpg",
  points: [78, 74, 71, 67, 62, 58, 60, 56],
};

const biggestSpreads = [
  {
    title: "Predator Manette de Jeu Sans Fil",
    brand: "Acer",
    imageUrl: "https://static2-ecemea.acer.com/media/catalog/product/p/r/predator_wireless_gaming_controller_pgr300-01-custom_gp.oth11.06g_1_gp.oth11.06g.png",
    tone: "linear-gradient(180deg, #eef4ff 0%, #dbe7ff 100%)",
    badge: "Écart 23 €",
    price: "54,90 €",
    context: "5 marchands · meilleur prix aujourd'hui",
    href: "/comparateur?q=manette&country=FR",
  },
  {
    title: "Parfum AnitaZaha",
    brand: "AnitaZaha",
    imageUrl: "https://anita-zaha.com/wp-content/uploads/2026/02/Photo-Parfum-ANITAZAHA-01-scaled.jpg",
    tone: "linear-gradient(180deg, #f8f2ef 0%, #f2e5dd 100%)",
    badge: "Écart 19 €",
    price: "59,90 €",
    context: "4 marchands · forte demande",
    href: "/comparateur?q=parfum&country=FR",
  },
  {
    title: "Sac à dos - DANA",
    brand: "MAC ALYSTER",
    imageUrl: "https://cdn.shopify.com/s/files/1/0757/8914/0300/files/MACALYSTER_MC-304-A-NOIR.jpg?v=1739198418",
    tone: "linear-gradient(180deg, #f2f4f7 0%, #e4e8ef 100%)",
    badge: "Écart 31 €",
    price: "139,90 €",
    context: "3 marchands · stock confirmé",
    href: "/comparateur?q=sac&country=FR",
  },
  {
    title: "Acer Connect M4 WiFi Mobile",
    brand: "Acer",
    imageUrl: "https://static2-ecemea.acer.com/media/catalog/product/a/c/acer-connect-m4-plus-wifi-hotspot-wp-green-01-custom_ff.g2zta.001.jpg",
    tone: "linear-gradient(180deg, #eef9f7 0%, #d9f0ea 100%)",
    badge: "Écart 27 €",
    price: "209,90 €",
    context: "4 marchands · livraison rapide",
    href: "/comparateur?q=acer&country=FR",
  },
];

const recentDrops = [
  {
    title: "Acer Webcam FHD",
    brand: "Acer",
    imageUrl: "https://static2-ecemea.acer.com/media/catalog/product/h/p/hp.expbg.019_1__hp.expbg.019.jpg",
    tone: "linear-gradient(180deg, #eef4ff 0%, #dde7fb 100%)",
    dropValue: "-12%",
    dropPeriod: "en 14 jours",
    price: "19,90 €",
    oldPrice: "22,60 €",
    save: "2,70 €",
    signal: "Sous son prix moyen récent",
    context: "4 marchands · historique stable",
    href: "/comparateur?q=webcam&country=FR",
  },
  {
    title: "Acer Nitro Souris Gamer II",
    brand: "Acer",
    imageUrl: "https://static2-ecemea.acer.com/media/catalog/product/n/i/nitro_mouse_nmw200-2_gp.mce11.039.png",
    tone: "linear-gradient(180deg, #f5f1ff 0%, #eadffd 100%)",
    dropValue: "-9%",
    dropPeriod: "cette semaine",
    price: "39,90 €",
    oldPrice: "43,90 €",
    save: "4,00 €",
    signal: "Prix proche du plus bas",
    context: "3 marchands · prix proche du plus bas",
    href: "/comparateur?q=souris&country=FR",
  },
  {
    title: "Bougie Parfumée Oud",
    brand: "AnitaZaha",
    imageUrl: "https://anita-zaha.com/wp-content/uploads/2026/02/Bougie-Parfumee-OUD-02-scaled.jpg",
    tone: "linear-gradient(180deg, #f5f0ed 0%, #ece2dc 100%)",
    dropValue: "-15%",
    dropPeriod: "en 30 jours",
    price: "34,90 €",
    oldPrice: "41,10 €",
    save: "6,20 €",
    signal: "Baisse franche confirmée",
    context: "5 marchands · forte baisse",
    href: "/comparateur?q=oud&country=FR",
  },
  {
    title: "Sac rabat - GALA",
    brand: "MAC ALYSTER",
    imageUrl: "https://cdn.shopify.com/s/files/1/0757/8914/0300/files/MACALYSTER_MC-304-A-NOIR.jpg?v=1739198418",
    tone: "linear-gradient(180deg, #f3f4f6 0%, #e7eaee 100%)",
    dropValue: "-11%",
    dropPeriod: "en 21 jours",
    price: "40,80 €",
    oldPrice: "45,90 €",
    save: "5,10 €",
    signal: "Offre active en ce moment",
    context: "4 marchands · offre active",
    href: "/comparateur?q=mac%20alyster&country=FR",
  },
];

const watchlist = [
  { title: "MacBook Air M3", state: "Alerte si < 1 099 €", note: "Dernière baisse il y a 6 jours" },
  { title: "PlayStation Portal", state: "Alerte si < 199 €", note: "Prix stable, forte demande" },
  { title: "Dyson Airwrap", state: "Alerte si < 449 €", note: "2 baisses sur les 30 derniers jours" },
];

const curatedCategories = [
  { title: "PC portables", hint: "Comparaisons utiles, écarts visibles, suivi fréquent", href: "/comparateur?q=pc%20portable&country=FR" },
  { title: "Audio", hint: "Casques, enceintes et écouteurs qui bougent souvent", href: "/comparateur?q=casque&country=FR" },
  { title: "Beauté", hint: "Appareils premium et parfums avec vraies baisses", href: "/comparateur?q=parfum&country=FR" },
  { title: "Maison", hint: "Aspirateurs, cuisine, entretien : bons plans plus lisibles", href: "/comparateur?q=aspirateur&country=FR" },
];

const mostWatched = [
  {
    title: "Acer Connect M4 WiFi Mobile",
    brand: "Acer",
    imageUrl: "https://static2-ecemea.acer.com/media/catalog/product/a/c/acer-connect-m4-plus-wifi-hotspot-wp-green-01-custom_ff.g2zta.001.jpg",
    tone: "linear-gradient(180deg, #eef9f7 0%, #d9f0ea 100%)",
    followers: "Suivi par 214 personnes",
    price: "209,90 €",
  },
  {
    title: "Parfum AnitaZaha",
    brand: "AnitaZaha",
    imageUrl: "https://anita-zaha.com/wp-content/uploads/2026/02/Photo-Parfum-ANITAZAHA-01-scaled.jpg",
    tone: "linear-gradient(180deg, #f8f2ef 0%, #f2e5dd 100%)",
    followers: "Suivi par 176 personnes",
    price: "59,90 €",
  },
  {
    title: "Sac à dos - DANA",
    brand: "MAC ALYSTER",
    imageUrl: "https://cdn.shopify.com/s/files/1/0757/8914/0300/files/MACALYSTER_MC-304-A-NOIR.jpg?v=1739198418",
    tone: "linear-gradient(180deg, #f2f4f7 0%, #e4e8ef 100%)",
    followers: "Suivi par 133 personnes",
    price: "139,90 €",
  },
  {
    title: "Bougie Parfumée Oud",
    brand: "AnitaZaha",
    imageUrl: "https://anita-zaha.com/wp-content/uploads/2026/02/Bougie-Parfumee-OUD-02-scaled.jpg",
    tone: "linear-gradient(180deg, #f5f0ed 0%, #ece2dc 100%)",
    followers: "Suivi par 121 personnes",
    price: "34,90 €",
  },
];

const accountBenefits = [
  {
    title: "Alerte de baisse",
    body: "Choisissez votre seuil et recevez un e-mail dès que le prix devient intéressant.",
    Icon: BellRing,
  },
  {
    title: "Connexion sans mot de passe",
    body: "Entrez votre e-mail, on vous envoie un lien magique. Rapide, simple, sans friction.",
    Icon: MailCheck,
  },
  {
    title: "Vos produits suivis",
    body: "Retrouvez au même endroit vos prix surveillés, vos baisses récentes et vos prochains achats.",
    Icon: Sparkles,
  },
];

export const metadata: Metadata = {
  title: "Comparateur de prix et alertes | FeedPlug",
  description: "Comparez les prix, suivez leur évolution et recevez des alertes quand ils baissent.",
  robots: { index: false, follow: false },
};

function TrendChart() {
  const width = 360;
  const height = 128;
  const max = Math.max(...spotlight.points);
  const min = Math.min(...spotlight.points);
  const stepX = width / (spotlight.points.length - 1);
  const points = spotlight.points
    .map((value, index) => {
      const x = index * stepX;
      const y = height - ((value - min) / Math.max(1, max - min)) * (height - 20) - 10;
      return `${x},${y}`;
    })
    .join(" ");

  return (
    <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true" style={{ width: "100%", height: "auto", display: "block" }}>
      <defs>
        <linearGradient id="trend-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="rgba(50, 116, 255, 0.28)" />
          <stop offset="100%" stopColor="rgba(50, 116, 255, 0.02)" />
        </linearGradient>
      </defs>
      <path
        d={`M 0 ${height} L ${points
          .split(" ")
          .join(" L ")} L ${width} ${height} Z`}
        fill="url(#trend-fill)"
      />
      <polyline
        points={points}
        fill="none"
        stroke="#3274ff"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {spotlight.points.map((value, index) => {
        const x = index * stepX;
        const y = height - ((value - min) / Math.max(1, max - min)) * (height - 20) - 10;
        return <circle key={`${value}-${index}`} cx={x} cy={y} r="4.5" fill="#ffffff" stroke="#3274ff" strokeWidth="3" />;
      })}
    </svg>
  );
}

function MetricPill({ label, value }: { label: string; value: string }) {
  return (
    <div className="cmpv2-pill">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function ProductCard({
  title,
  brand,
  imageUrl,
  tone,
  badge,
  price,
  context,
  href,
}: {
  title: string;
  brand: string;
  imageUrl: string;
  tone: string;
  badge: string;
  price: string;
  context: string;
  href: string;
}) {
  const cardStyle = { "--cmpv2-card-tone": tone } as CSSProperties;

  return (
    <article className="cmpv2-product-card" style={cardStyle}>
      <div className="cmpv2-product-media">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl} alt={title} loading="lazy" />
      </div>
      <div className="cmpv2-product-body">
        <div className="cmpv2-strip-badge">{badge}</div>
        <span className="cmpv2-product-brand">{brand}</span>
        <h3>{title}</h3>
        <p>{context}</p>
      </div>
      <div className="cmpv2-product-foot">
        <div className="cmpv2-strip-price">{price}</div>
        <Link href={href} className="cmpv2-card-link">
          Comparer
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

function DropCard({
  title,
  brand,
  imageUrl,
  tone,
  dropValue,
  dropPeriod,
  price,
  oldPrice,
  save,
  signal,
  context,
  href,
}: {
  title: string;
  brand: string;
  imageUrl: string;
  tone: string;
  dropValue: string;
  dropPeriod: string;
  price: string;
  oldPrice: string;
  save: string;
  signal: string;
  context: string;
  href: string;
}) {
  const cardStyle = { "--cmpv2-drop-tone": tone } as CSSProperties;

  return (
    <article className="cmpv2-drop-card" style={cardStyle}>
      <div className="cmpv2-drop-hero">
        <div className="cmpv2-drop-impact">
          <span className="cmpv2-drop-kicker">
            <TrendingDown size={14} aria-hidden="true" />
            Prix en baisse
          </span>
          <div className="cmpv2-drop-stats">
            <div className="cmpv2-drop-stat-main">
              <strong>{save}</strong>
              <span>économisés</span>
            </div>
            <div className="cmpv2-drop-stat-side">
              <b>{dropValue}</b>
              <span>{dropPeriod}</span>
            </div>
          </div>
          <small>contre {oldPrice} auparavant</small>
        </div>
        <div className="cmpv2-drop-media">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl} alt={title} loading="lazy" />
        </div>
      </div>

      <div className="cmpv2-drop-body">
        <div className="cmpv2-drop-meta">
          <span className="cmpv2-product-brand">{brand}</span>
          <span className="cmpv2-drop-signal">{signal}</span>
        </div>
        <h3>{title}</h3>
        <p>{context}</p>

        <div className="cmpv2-drop-price-row">
          <div>
            <div className="cmpv2-drop-price">{price}</div>
            <div className="cmpv2-drop-old">
              Avant <span>{oldPrice}</span>
            </div>
          </div>
          <div className="cmpv2-drop-save">-{save}</div>
        </div>

        <Link href={href} className="cmpv2-drop-link">
          Voir la baisse
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

export default function ComparatorV2PreviewPage() {
  return (
    <>
      <style
        dangerouslySetInnerHTML={{
          __html: `
            .cmpv2-page {
              --cmpv2-accent: #3274ff;
              --cmpv2-accent-soft: rgba(50, 116, 255, 0.1);
              --cmpv2-ink-soft: #5f6778;
              --cmpv2-line: rgba(15, 23, 42, 0.08);
              padding: 32px var(--page-padding-x) 96px;
              background:
                radial-gradient(circle at top left, rgba(50, 116, 255, 0.08), transparent 30%),
                linear-gradient(180deg, #fbfcff 0%, #ffffff 28%, #f6f8fc 100%);
            }
            .cmpv2-shell {
              max-width: 1180px;
              margin: 0 auto;
            }
            .cmpv2-kicker {
              display: inline-flex;
              align-items: center;
              gap: 10px;
              padding: 10px 14px;
              border-radius: 999px;
              background: rgba(255, 255, 255, 0.82);
              border: 1px solid var(--cmpv2-line);
              font-family: var(--font-mono);
              font-size: 12px;
              letter-spacing: 0.12em;
              text-transform: uppercase;
              color: var(--cmpv2-ink-soft);
            }
            .cmpv2-kicker::before {
              content: "";
              width: 8px;
              height: 8px;
              border-radius: 999px;
              background: var(--cmpv2-accent);
              box-shadow: 0 0 0 5px rgba(50, 116, 255, 0.12);
            }
            .cmpv2-hero {
              display: grid;
              grid-template-columns: minmax(0, 0.94fr) minmax(360px, 0.86fr);
              gap: 32px;
              align-items: end;
              min-height: calc(100svh - 168px);
              padding: 12px 0 36px;
            }
            .cmpv2-hero-copy h1 {
              margin: 24px 0 0;
              max-width: 720px;
              font-family: var(--font-display);
              font-size: clamp(52px, 7vw, 94px);
              line-height: 0.94;
              letter-spacing: -0.055em;
              color: #10131a;
            }
            .cmpv2-hero-copy h1 em {
              display: block;
              margin-top: 8px;
              font-family: var(--font-serif);
              font-style: italic;
              font-weight: 400;
              color: rgba(16, 19, 26, 0.58);
              letter-spacing: -0.03em;
            }
            .cmpv2-hero-copy p {
              max-width: 560px;
              margin: 22px 0 0;
              font-size: 19px;
              line-height: 1.65;
              color: var(--cmpv2-ink-soft);
            }
            .cmpv2-search {
              display: flex;
              gap: 10px;
              margin-top: 28px;
              padding: 8px;
              background: rgba(255, 255, 255, 0.88);
              border: 1px solid var(--cmpv2-line);
              border-radius: 24px;
              box-shadow: 0 24px 60px rgba(17, 24, 39, 0.07);
              backdrop-filter: blur(12px);
            }
            .cmpv2-search-field {
              position: relative;
              flex: 1;
              display: flex;
              align-items: center;
            }
            .cmpv2-search-field svg {
              position: absolute;
              left: 16px;
              color: rgba(16, 19, 26, 0.38);
            }
            .cmpv2-search input {
              width: 100%;
              height: 56px;
              padding: 0 18px 0 46px;
              border: none;
              background: transparent;
              font-size: 16px;
              color: #10131a;
              outline: none;
            }
            .cmpv2-search button,
            .cmpv2-button {
              display: inline-flex;
              align-items: center;
              justify-content: center;
              gap: 8px;
              height: 56px;
              padding: 0 22px;
              border-radius: 18px;
              border: none;
              text-decoration: none;
              background: #10131a;
              color: #ffffff;
              font-size: 15px;
              font-weight: 600;
              cursor: pointer;
            }
            .cmpv2-subactions {
              display: flex;
              flex-wrap: wrap;
              gap: 14px;
              margin-top: 14px;
              font-size: 13px;
              color: rgba(16, 19, 26, 0.56);
            }
            .cmpv2-benefit-grid {
              display: grid;
              grid-template-columns: repeat(3, minmax(0, 1fr));
              gap: 14px;
              margin-top: 18px;
            }
            .cmpv2-benefit-card {
              padding: 18px;
              border-radius: 22px;
              background: rgba(255,255,255,0.82);
              border: 1px solid rgba(15, 23, 42, 0.08);
              box-shadow: 0 14px 40px rgba(15, 23, 42, 0.05);
            }
            .cmpv2-benefit-card strong {
              display: block;
              margin: 14px 0 8px;
              font-size: 16px;
              line-height: 1.15;
              color: #10131a;
            }
            .cmpv2-benefit-card p {
              margin: 0;
              font-size: 14px;
              line-height: 1.65;
              color: var(--cmpv2-ink-soft);
            }
            .cmpv2-proof {
              position: relative;
              padding: 28px;
              border-radius: 28px;
              background:
                linear-gradient(180deg, rgba(255,255,255,0.96) 0%, rgba(247,250,255,0.96) 100%);
              border: 1px solid rgba(15, 23, 42, 0.08);
              box-shadow: 0 30px 80px rgba(22, 28, 45, 0.12);
              overflow: hidden;
            }
            .cmpv2-proof::after {
              content: "";
              position: absolute;
              inset: auto -15% -25% auto;
              width: 260px;
              height: 260px;
              background: radial-gradient(circle, rgba(50, 116, 255, 0.14), transparent 65%);
              pointer-events: none;
            }
            .cmpv2-proof-head {
              display: flex;
              justify-content: space-between;
              gap: 16px;
              align-items: flex-start;
              margin-bottom: 20px;
            }
            .cmpv2-proof-product {
              display: flex;
              align-items: center;
              gap: 14px;
            }
            .cmpv2-proof-media {
              width: 88px;
              height: 88px;
              border-radius: 22px;
              background: linear-gradient(180deg, #ffffff 0%, #eef4ff 100%);
              border: 1px solid rgba(15, 23, 42, 0.08);
              display: flex;
              align-items: center;
              justify-content: center;
              overflow: hidden;
              flex-shrink: 0;
            }
            .cmpv2-proof-media img {
              width: 100%;
              height: 100%;
              object-fit: contain;
            }
            .cmpv2-proof-head span {
              display: inline-flex;
              align-items: center;
              gap: 8px;
              padding: 8px 12px;
              border-radius: 999px;
              background: var(--cmpv2-accent-soft);
              color: var(--cmpv2-accent);
              font-size: 12px;
              font-weight: 700;
            }
            .cmpv2-proof-head h2 {
              margin: 10px 0 0;
              font-size: 31px;
              line-height: 1.05;
              letter-spacing: -0.04em;
              color: #10131a;
            }
            .cmpv2-proof-head p {
              margin: 6px 0 0;
              font-size: 14px;
              color: var(--cmpv2-ink-soft);
            }
            .cmpv2-proof-price {
              text-align: right;
            }
            .cmpv2-proof-price strong {
              display: block;
              font-family: var(--font-display);
              font-size: 46px;
              line-height: 0.92;
              letter-spacing: -0.05em;
              color: #10131a;
            }
            .cmpv2-proof-price small {
              display: block;
              margin-top: 8px;
              color: var(--cmpv2-ink-soft);
              font-size: 13px;
            }
            .cmpv2-pill-grid {
              display: grid;
              grid-template-columns: repeat(3, minmax(0, 1fr));
              gap: 12px;
              margin: 18px 0;
            }
            .cmpv2-pill {
              padding: 14px 16px;
              border-radius: 18px;
              background: rgba(255,255,255,0.75);
              border: 1px solid rgba(15, 23, 42, 0.08);
            }
            .cmpv2-pill span {
              display: block;
              margin-bottom: 6px;
              font-size: 12px;
              color: var(--cmpv2-ink-soft);
            }
            .cmpv2-pill strong {
              font-size: 16px;
              color: #10131a;
            }
            .cmpv2-hero-actions {
              display: flex;
              flex-wrap: wrap;
              gap: 12px;
              margin-top: 18px;
            }
            .cmpv2-button.alt {
              background: rgba(255,255,255,0.7);
              color: #10131a;
              border: 1px solid rgba(15, 23, 42, 0.08);
            }
            .cmpv2-section {
              padding-top: 72px;
            }
            .cmpv2-section-head {
              display: flex;
              justify-content: space-between;
              gap: 16px;
              align-items: end;
              margin-bottom: 22px;
            }
            .cmpv2-section-head h2 {
              margin: 0;
              max-width: 640px;
              font-family: var(--font-display);
              font-size: clamp(30px, 3.6vw, 48px);
              line-height: 1;
              letter-spacing: -0.05em;
              color: #10131a;
            }
            .cmpv2-section-head p {
              margin: 10px 0 0;
              max-width: 560px;
              color: var(--cmpv2-ink-soft);
              font-size: 15px;
              line-height: 1.65;
            }
            .cmpv2-link {
              font-size: 14px;
              font-weight: 600;
              color: var(--cmpv2-accent);
              text-decoration: none;
              white-space: nowrap;
            }
            .cmpv2-strip-grid {
              display: grid;
              grid-template-columns: repeat(2, minmax(0, 1fr));
              gap: 14px;
            }
            .cmpv2-drop-grid {
              display: grid;
              grid-template-columns: repeat(2, minmax(0, 1fr));
              gap: 18px;
            }
            .cmpv2-product-card {
              position: relative;
              isolation: isolate;
              display: flex;
              flex-direction: column;
              overflow: hidden;
              border-radius: 22px;
              background:
                linear-gradient(180deg, rgba(255,255,255,0.56) 0%, rgba(255,255,255,0.88) 42%, rgba(255,255,255,0.97) 66%),
                var(--cmpv2-card-tone, linear-gradient(180deg, #eef4ff 0%, #ffffff 100%));
              border: 1px solid rgba(255,255,255,0.62);
              box-shadow:
                0 20px 46px rgba(95, 112, 148, 0.1),
                0 2px 10px rgba(15, 23, 42, 0.04),
                inset 0 1px 0 rgba(255,255,255,0.75);
              backdrop-filter: blur(18px) saturate(140%);
              -webkit-backdrop-filter: blur(18px) saturate(140%);
              transition: transform 220ms ease, box-shadow 220ms ease, border-color 220ms ease;
            }
            .cmpv2-product-card:hover {
              transform: translateY(-4px);
              box-shadow:
                0 28px 60px rgba(93, 111, 150, 0.14),
                0 8px 18px rgba(15, 23, 42, 0.05),
                inset 0 1px 0 rgba(255,255,255,0.82);
              border-color: rgba(255,255,255,0.8);
            }
            .cmpv2-product-card::before {
              content: "";
              position: absolute;
              inset: 0;
              border-radius: inherit;
              background: linear-gradient(180deg, rgba(255,255,255,0.24) 0%, rgba(255,255,255,0) 22%, rgba(255,255,255,0.24) 100%);
              pointer-events: none;
            }
            .cmpv2-product-card > * {
              position: relative;
              z-index: 1;
            }
            .cmpv2-product-media {
              position: relative;
              isolation: isolate;
              height: 248px;
              padding: 26px 22px 8px;
              display: flex;
              align-items: center;
              justify-content: center;
              background:
                radial-gradient(circle at 50% 18%, rgba(255,255,255,0.78) 0%, rgba(255,255,255,0.22) 34%, transparent 72%),
                linear-gradient(180deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.04) 58%, transparent 100%);
            }
            .cmpv2-product-media::before {
              content: "";
              position: absolute;
              inset: 10px 10px 0;
              border-radius: 28px 28px 40px 40px;
              background: linear-gradient(180deg, rgba(255,255,255,0.3) 0%, rgba(255,255,255,0.08) 70%, rgba(255,255,255,0) 100%);
              backdrop-filter: blur(22px) saturate(145%);
              -webkit-backdrop-filter: blur(22px) saturate(145%);
              box-shadow: inset 0 1px 0 rgba(255,255,255,0.58);
            }
            .cmpv2-product-media::after {
              content: "";
              position: absolute;
              left: 50%;
              bottom: 18px;
              width: 144px;
              height: 28px;
              transform: translateX(-50%);
              border-radius: 999px;
              background: radial-gradient(circle, rgba(16, 19, 26, 0.18) 0%, rgba(16, 19, 26, 0) 72%);
              filter: blur(10px);
              opacity: 0.24;
              pointer-events: none;
            }
            .cmpv2-product-media img {
              position: relative;
              z-index: 1;
              width: 88%;
              height: 88%;
              object-fit: contain;
              transform: scale(1.02);
              filter: drop-shadow(0 10px 24px rgba(15, 23, 42, 0.12));
              transition: transform 220ms ease, filter 220ms ease;
            }
            .cmpv2-product-card:hover .cmpv2-product-media img {
              transform: scale(1.06);
              filter: drop-shadow(0 14px 28px rgba(15, 23, 42, 0.16));
            }
            .cmpv2-product-body {
              position: relative;
              padding: 18px 22px 14px;
            }
            .cmpv2-product-body::before {
              content: "";
              position: absolute;
              left: 0;
              right: 0;
              top: -34px;
              height: 46px;
              background: linear-gradient(180deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.58) 48%, rgba(255,255,255,0.92) 100%);
              pointer-events: none;
            }
            .cmpv2-strip-badge {
              display: inline-flex;
              margin-bottom: 12px;
              padding: 7px 10px;
              border-radius: 999px;
              background: rgba(255,255,255,0.58);
              border: 1px solid rgba(255,255,255,0.72);
              box-shadow: inset 0 1px 0 rgba(255,255,255,0.82);
              backdrop-filter: blur(14px) saturate(130%);
              -webkit-backdrop-filter: blur(14px) saturate(130%);
              color: #0b8a58;
              font-size: 12px;
              font-weight: 700;
            }
            .cmpv2-product-brand {
              display: block;
              margin-bottom: 8px;
              font-size: 12px;
              letter-spacing: 0.08em;
              text-transform: uppercase;
              color: var(--cmpv2-ink-soft);
            }
            .cmpv2-product-body h3 {
              margin: 0;
              font-size: 20px;
              line-height: 1.1;
              letter-spacing: -0.03em;
              color: #10131a;
            }
            .cmpv2-product-body p {
              margin: 8px 0 0;
              font-size: 14px;
              line-height: 1.55;
              color: var(--cmpv2-ink-soft);
            }
            .cmpv2-product-foot {
              display: flex;
              justify-content: space-between;
              align-items: center;
              gap: 14px;
              padding: 0 22px 22px;
              margin-top: auto;
            }
            .cmpv2-strip-price {
              font-family: var(--font-display);
              font-size: 34px;
              line-height: 0.92;
              letter-spacing: -0.05em;
              color: #10131a;
            }
            .cmpv2-card-link {
              display: inline-flex;
              align-items: center;
              gap: 6px;
              height: 42px;
              padding: 0 14px;
              border-radius: 14px;
              text-decoration: none;
              background: var(--cmpv2-accent);
              color: #ffffff;
              font-size: 14px;
              font-weight: 600;
              white-space: nowrap;
            }
            .cmpv2-card-link:hover {
              background: #245ddb;
            }
            .cmpv2-drop-card {
              padding: 22px;
              border-radius: 28px;
              background: #ffffff;
              border: 1px solid rgba(15, 23, 42, 0.08);
              box-shadow: 0 22px 54px rgba(15, 23, 42, 0.06);
            }
            .cmpv2-drop-hero {
              display: grid;
              grid-template-columns: minmax(0, 0.9fr) minmax(180px, 0.92fr);
              gap: 16px;
              align-items: stretch;
            }
            .cmpv2-drop-impact {
              display: flex;
              flex-direction: column;
              min-height: 190px;
              padding: 20px;
              border-radius: 24px;
              background: linear-gradient(180deg, #f2fcf7 0%, #e5f7ee 100%);
              border: 1px solid rgba(23, 164, 102, 0.15);
            }
            .cmpv2-drop-kicker {
              display: inline-flex;
              align-items: center;
              gap: 8px;
              width: fit-content;
              padding: 8px 12px;
              border-radius: 999px;
              background: rgba(255,255,255,0.78);
              color: #0f6f4a;
              font-size: 12px;
              font-weight: 700;
              letter-spacing: 0.04em;
              text-transform: uppercase;
            }
            .cmpv2-drop-stats {
              display: grid;
              gap: 12px;
              margin-top: 18px;
            }
            .cmpv2-drop-stat-main,
            .cmpv2-drop-stat-side {
              border-radius: 20px;
              background: rgba(255,255,255,0.68);
              border: 1px solid rgba(255,255,255,0.78);
              box-shadow: inset 0 1px 0 rgba(255,255,255,0.88);
            }
            .cmpv2-drop-stat-main {
              min-width: 0;
              padding: 18px 18px 16px;
            }
            .cmpv2-drop-stat-main strong {
              display: block;
              font-family: var(--font-display);
              max-width: 100%;
              font-size: clamp(36px, 4vw, 54px);
              line-height: 0.84;
              letter-spacing: -0.06em;
              white-space: nowrap;
              color: #0f6f4a;
            }
            .cmpv2-drop-stat-main span {
              display: block;
              margin-top: 8px;
              font-size: 16px;
              font-weight: 600;
              line-height: 1.1;
              color: #146c49;
            }
            .cmpv2-drop-stat-side {
              display: inline-flex;
              width: fit-content;
              max-width: 100%;
              flex-direction: column;
              justify-content: center;
              gap: 4px;
              padding: 14px 16px 13px;
            }
            .cmpv2-drop-stat-side b {
              display: block;
              font-family: var(--font-display);
              font-size: 30px;
              line-height: 0.9;
              letter-spacing: -0.05em;
              white-space: nowrap;
              color: #116445;
            }
            .cmpv2-drop-stat-side span {
              display: block;
              font-size: 14px;
              font-weight: 600;
              line-height: 1.2;
              color: #146c49;
            }
            .cmpv2-drop-impact small {
              display: inline-flex;
              width: fit-content;
              margin-top: 14px;
              padding: 7px 12px;
              border-radius: 999px;
              background: rgba(15, 111, 74, 0.08);
              color: #20684e;
              font-size: 12px;
              font-weight: 700;
            }
            .cmpv2-drop-media {
              position: relative;
              overflow: hidden;
              min-height: 190px;
              border-radius: 24px;
              background:
                radial-gradient(circle at 50% 28%, rgba(255,255,255,0.84) 0%, rgba(255,255,255,0.36) 42%, transparent 76%),
                var(--cmpv2-drop-tone, linear-gradient(180deg, #eef4ff 0%, #dde7fb 100%));
              border: 1px solid rgba(15, 23, 42, 0.06);
              display: flex;
              align-items: center;
              justify-content: center;
            }
            .cmpv2-drop-media::after {
              content: "";
              position: absolute;
              left: 50%;
              bottom: 18px;
              width: 122px;
              height: 22px;
              transform: translateX(-50%);
              border-radius: 999px;
              background: rgba(16, 19, 26, 0.12);
              filter: blur(14px);
              opacity: 0.3;
            }
            .cmpv2-drop-media img {
              position: relative;
              z-index: 1;
              width: 76%;
              height: 76%;
              object-fit: contain;
              filter: drop-shadow(0 12px 22px rgba(15, 23, 42, 0.14));
            }
            .cmpv2-drop-body {
              margin-top: 18px;
            }
            .cmpv2-drop-meta {
              display: flex;
              align-items: center;
              justify-content: space-between;
              gap: 12px;
            }
            .cmpv2-drop-signal {
              font-size: 13px;
              font-weight: 600;
              color: #0f6f4a;
            }
            .cmpv2-drop-body h3 {
              margin: 10px 0 0;
              font-size: 26px;
              line-height: 1.02;
              letter-spacing: -0.045em;
              color: #10131a;
            }
            .cmpv2-drop-body p {
              margin: 10px 0 0;
              color: var(--cmpv2-ink-soft);
              font-size: 15px;
              line-height: 1.5;
            }
            .cmpv2-drop-price-row {
              display: flex;
              align-items: end;
              justify-content: space-between;
              gap: 16px;
              margin-top: 18px;
              padding-top: 18px;
              border-top: 1px solid rgba(15, 23, 42, 0.08);
            }
            .cmpv2-drop-price {
              font-family: var(--font-display);
              font-size: 48px;
              line-height: 0.92;
              letter-spacing: -0.06em;
              color: #10131a;
            }
            .cmpv2-drop-old {
              margin-top: 10px;
              font-size: 14px;
              color: var(--cmpv2-ink-soft);
            }
            .cmpv2-drop-old span {
              text-decoration: line-through;
              text-decoration-thickness: 2px;
            }
            .cmpv2-drop-save {
              flex-shrink: 0;
              padding: 10px 12px;
              border-radius: 16px;
              background: #10131a;
              color: #ffffff;
              font-size: 18px;
              font-weight: 700;
            }
            .cmpv2-drop-link {
              display: inline-flex;
              align-items: center;
              justify-content: center;
              gap: 8px;
              width: 100%;
              height: 54px;
              margin-top: 18px;
              border-radius: 18px;
              text-decoration: none;
              background: #3274ff;
              color: #ffffff;
              font-size: 16px;
              font-weight: 700;
            }
            .cmpv2-drop-link:hover {
              background: #245ddb;
            }
            .cmpv2-watch {
              display: grid;
              grid-template-columns: 0.9fr 1.1fr;
              gap: 18px;
              padding: 28px;
              border-radius: 28px;
              background: #10131a;
              color: #ffffff;
              overflow: hidden;
            }
            .cmpv2-watch h2,
            .cmpv2-trust h2 {
              margin: 0;
              font-family: var(--font-display);
              font-size: clamp(30px, 3.5vw, 46px);
              line-height: 1;
              letter-spacing: -0.05em;
              color: #ffffff;
            }
            .cmpv2-watch p,
            .cmpv2-trust p {
              color: rgba(255,255,255,0.64);
              font-size: 15px;
              line-height: 1.7;
            }
            .cmpv2-watch-list {
              display: grid;
              gap: 12px;
            }
            .cmpv2-watch-item {
              padding: 16px 18px;
              border-radius: 18px;
              background: rgba(255,255,255,0.05);
              border: 1px solid rgba(255,255,255,0.08);
            }
            .cmpv2-watch-item strong {
              display: block;
              font-size: 17px;
              margin-bottom: 6px;
            }
            .cmpv2-watch-item span,
            .cmpv2-watch-item small {
              display: block;
              color: rgba(255,255,255,0.62);
            }
            .cmpv2-category-grid,
            .cmpv2-most-grid,
            .cmpv2-trust-grid {
              display: grid;
              grid-template-columns: repeat(4, minmax(0, 1fr));
              gap: 14px;
            }
            .cmpv2-category,
            .cmpv2-most,
            .cmpv2-trust-card {
              padding: 22px;
              border-radius: 22px;
              background: rgba(255,255,255,0.82);
              border: 1px solid rgba(15, 23, 42, 0.08);
              text-decoration: none;
              color: inherit;
            }
            .cmpv2-most {
              position: relative;
              isolation: isolate;
              display: flex;
              flex-direction: column;
              background:
                linear-gradient(180deg, rgba(255,255,255,0.58) 0%, rgba(255,255,255,0.9) 48%, rgba(255,255,255,0.97) 100%),
                var(--cmpv2-card-tone, linear-gradient(180deg, #eef4ff 0%, #ffffff 100%));
              border: 1px solid rgba(255,255,255,0.62);
              transition: transform 220ms ease, box-shadow 220ms ease, border-color 220ms ease;
              box-shadow:
                0 18px 38px rgba(95, 112, 148, 0.08),
                inset 0 1px 0 rgba(255,255,255,0.75);
              backdrop-filter: blur(16px) saturate(135%);
              -webkit-backdrop-filter: blur(16px) saturate(135%);
            }
            .cmpv2-most:hover {
              transform: translateY(-4px);
              border-color: rgba(255,255,255,0.84);
              box-shadow:
                0 24px 50px rgba(95, 112, 148, 0.12),
                inset 0 1px 0 rgba(255,255,255,0.82);
            }
            .cmpv2-most::before {
              content: "";
              position: absolute;
              inset: 0;
              border-radius: inherit;
              background: linear-gradient(180deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0) 24%, rgba(255,255,255,0.22) 100%);
              pointer-events: none;
            }
            .cmpv2-most > * {
              position: relative;
              z-index: 1;
            }
            .cmpv2-category h3,
            .cmpv2-most h3,
            .cmpv2-trust-card h3 {
              margin: 0;
              font-size: 20px;
              line-height: 1.08;
              letter-spacing: -0.03em;
              color: #10131a;
            }
            .cmpv2-category p,
            .cmpv2-most p,
            .cmpv2-trust-card p {
              margin: 8px 0 0;
              font-size: 14px;
              line-height: 1.6;
              color: var(--cmpv2-ink-soft);
            }
            .cmpv2-most strong {
              display: block;
              margin-top: 14px;
              font-family: var(--font-display);
              font-size: 30px;
              line-height: 0.96;
              letter-spacing: -0.04em;
              color: #10131a;
            }
            .cmpv2-most-media {
              position: relative;
              width: 100%;
              height: 152px;
              margin-bottom: 14px;
              border-radius: 20px;
              display: flex;
              align-items: center;
              justify-content: center;
              overflow: hidden;
              background:
                radial-gradient(circle at 50% 18%, rgba(255,255,255,0.78) 0%, rgba(255,255,255,0.18) 38%, transparent 72%),
                var(--cmpv2-card-tone, linear-gradient(180deg, #eef4ff 0%, #ffffff 100%));
            }
            .cmpv2-most-media::before {
              content: "";
              position: absolute;
              inset: 8px;
              border-radius: 16px;
              background: linear-gradient(180deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.08) 100%);
              box-shadow: inset 0 1px 0 rgba(255,255,255,0.62);
              backdrop-filter: blur(18px) saturate(140%);
              -webkit-backdrop-filter: blur(18px) saturate(140%);
            }
            .cmpv2-most-media img {
              position: relative;
              z-index: 1;
              width: 84%;
              height: 84%;
              object-fit: contain;
              filter: drop-shadow(0 12px 24px rgba(15, 23, 42, 0.12));
            }
            .cmpv2-most-brand {
              display: block;
              margin-top: 6px;
              font-size: 12px;
              letter-spacing: 0.08em;
              text-transform: uppercase;
              color: var(--cmpv2-ink-soft);
            }
            .cmpv2-trust {
              padding: 30px;
              border-radius: 28px;
              background:
                radial-gradient(circle at top right, rgba(50, 116, 255, 0.18), transparent 28%),
                #10131a;
            }
            .cmpv2-trust-card {
              background: rgba(255,255,255,0.04);
              border-color: rgba(255,255,255,0.08);
            }
            .cmpv2-trust-card h3 {
              color: #ffffff;
            }
            .cmpv2-trust-card p {
              color: rgba(255,255,255,0.64);
            }
            .cmpv2-preview-note {
              margin-top: 18px;
              font-size: 13px;
              color: rgba(16, 19, 26, 0.52);
            }
            @media (max-width: 960px) {
              .cmpv2-hero,
              .cmpv2-watch,
              .cmpv2-benefit-grid,
              .cmpv2-strip-grid,
              .cmpv2-drop-grid,
              .cmpv2-category-grid,
              .cmpv2-most-grid,
              .cmpv2-trust-grid {
                grid-template-columns: 1fr;
              }
              .cmpv2-proof-head,
              .cmpv2-section-head {
                display: block;
              }
              .cmpv2-proof-price {
                margin-top: 18px;
                text-align: left;
              }
              .cmpv2-pill-grid {
                grid-template-columns: 1fr;
              }
            }
            @media (max-width: 720px) {
              .cmpv2-page {
                padding-top: 20px;
              }
              .cmpv2-hero {
                min-height: auto;
                gap: 20px;
                padding-bottom: 8px;
              }
              .cmpv2-hero-copy h1 {
                font-size: clamp(42px, 14vw, 62px);
              }
              .cmpv2-search {
                flex-direction: column;
              }
              .cmpv2-search button,
              .cmpv2-button {
                width: 100%;
              }
              .cmpv2-drop-hero {
                grid-template-columns: 1fr;
              }
              .cmpv2-drop-impact,
              .cmpv2-drop-media {
                min-height: 168px;
              }
              .cmpv2-drop-stats {
                gap: 10px;
              }
              .cmpv2-drop-price-row {
                align-items: flex-start;
                flex-direction: column;
              }
              .cmpv2-drop-save {
                width: fit-content;
              }
              .cmpv2-product-foot {
                flex-direction: column;
                align-items: flex-start;
              }
              .cmpv2-card-link {
                width: 100%;
                justify-content: center;
              }
            }
          `,
        }}
      />

      <main className="cmpv2-page">
        <div className="cmpv2-shell">
          <section className="cmpv2-hero">
            <div className="cmpv2-hero-copy">
              <div className="cmpv2-kicker">Comparateur + alertes prix</div>
              <h1>
                Comparez les vrais écarts de prix
                <em>et revenez au bon moment.</em>
              </h1>
              <p>
                Cherchez un produit, comparez les marchands, suivez son historique et créez un compte gratuit
                pour recevoir les alertes de baisse sans mot de passe.
              </p>

              <form action="/comparateur" method="get" className="cmpv2-search" role="search">
                <input type="hidden" name="country" value="FR" />
                <div className="cmpv2-search-field">
                  <Search size={18} aria-hidden="true" />
                  <input
                    name="q"
                    placeholder="Rechercher un produit, une marque, une référence…"
                    aria-label="Rechercher un produit"
                  />
                </div>
                <button type="submit">
                  Rechercher
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </form>

              <div className="cmpv2-subactions">
                <span>Lien magique par e-mail</span>
                <span>Alertes de baisse</span>
                <span>Produits suivis</span>
              </div>

              <div className="cmpv2-hero-actions">
                <Link href="/compte" className="cmpv2-button">
                  Créer mon compte gratuit
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
                <Link href="/deals" className="cmpv2-button alt">
                  Voir les bons plans
                </Link>
              </div>
            </div>

            <aside className="cmpv2-proof">
              <div className="cmpv2-proof-head">
                <div className="cmpv2-proof-product">
                  <div className="cmpv2-proof-media">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={spotlight.imageUrl} alt={spotlight.title} loading="lazy" />
                  </div>
                  <div>
                  <span>
                    <ChartNoAxesCombined size={14} aria-hidden="true" />
                    Produit vedette
                  </span>
                  <h2>{spotlight.title}</h2>
                  <p>{spotlight.category}</p>
                  </div>
                </div>
                <div className="cmpv2-proof-price">
                  <strong>{spotlight.bestPrice}</strong>
                  <small>meilleur prix relevé aujourd’hui</small>
                </div>
              </div>

              <TrendChart />

              <div className="cmpv2-pill-grid">
                <MetricPill label="Marchands" value={`${spotlight.merchantCount}`} />
                <MetricPill label="Écart" value={spotlight.spread} />
                <MetricPill label="Prix haut" value={spotlight.topPrice} />
              </div>

              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--cmpv2-ink-soft)" }}>
                {spotlight.status}. Suivez ce produit et recevez une alerte dès qu’il passe sous votre seuil.
              </p>

              <div className="cmpv2-hero-actions">
                <Link href="/comparateur?q=acer%20ssd&country=FR" className="cmpv2-button">
                  Voir les offres
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
                <Link href="/compte" className="cmpv2-button alt">
                  <BellRing size={16} aria-hidden="true" />
                  Créer une alerte gratuite
                </Link>
              </div>
            </aside>
          </section>

          <section className="cmpv2-section">
            <div className="cmpv2-section-head">
              <div>
                <h2>Créez votre compte gratuit en 20 secondes</h2>
                <p>FeedPlug devient vraiment utile quand il se souvient de ce que vous surveillez.</p>
              </div>
            </div>
            <div className="cmpv2-benefit-grid">
              {accountBenefits.map(({ title, body, Icon }) => (
                <article key={title} className="cmpv2-benefit-card">
                  <Icon size={18} aria-hidden="true" style={{ color: "var(--cmpv2-accent)" }} />
                  <strong>{title}</strong>
                  <p>{body}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="cmpv2-section">
            <div className="cmpv2-section-head">
              <div>
                <h2>Les plus gros écarts du moment</h2>
                <p>Là où comparer change vraiment ce que vous payez.</p>
              </div>
              <Link href="/comparateur?country=FR" className="cmpv2-link">
                Voir le comparateur live
              </Link>
            </div>
            <div className="cmpv2-strip-grid">
              {biggestSpreads.map((item) => (
                <ProductCard key={item.title} {...item} />
              ))}
            </div>
          </section>

          <section className="cmpv2-section">
            <div className="cmpv2-section-head">
              <div>
                <h2>Prix en baisse</h2>
                <p>Des produits qui valent peut-être le coup maintenant, pas la semaine prochaine.</p>
              </div>
            </div>
            <div className="cmpv2-drop-grid">
              {recentDrops.map((item) => (
                <DropCard key={item.title} {...item} />
              ))}
            </div>
          </section>

          <section className="cmpv2-section" id="watch">
            <div className="cmpv2-watch">
              <div>
                <div className="cmpv2-kicker" style={{ background: "rgba(255,255,255,0.06)", borderColor: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.68)" }}>
                  Compte gratuit
                </div>
                <h2 style={{ marginTop: 22 }}>Créez votre compte. FeedPlug garde le prix à l’œil pour vous.</h2>
                <p>
                  Pas de mot de passe à retenir. Entrez votre e-mail, retrouvez vos produits suivis, vos alertes
                  actives et vos bons plans au même endroit.
                </p>
                <div className="cmpv2-hero-actions">
                  <Link href="/compte" className="cmpv2-button">
                    Recevoir mon lien de connexion
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </div>
              </div>
              <div className="cmpv2-watch-list">
                {watchlist.map((item) => (
                  <div key={item.title} className="cmpv2-watch-item">
                    <strong>{item.title}</strong>
                    <span>{item.state}</span>
                    <small>{item.note}</small>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="cmpv2-section">
            <div className="cmpv2-section-head">
              <div>
                <h2>Explorer par rayon</h2>
                <p>Des rayons simples pour commencer par ce que vous cherchez déjà, puis passer en veille si le prix bouge.</p>
              </div>
            </div>
            <div className="cmpv2-category-grid">
              {curatedCategories.map((item) => (
                <Link key={item.title} href={item.href} className="cmpv2-category">
                  <h3>{item.title}</h3>
                  <p>{item.hint}</p>
                </Link>
              ))}
            </div>
          </section>

          <section className="cmpv2-section">
            <div className="cmpv2-section-head">
              <div>
                <h2>Les produits les plus suivis</h2>
                <p>Les produits que les utilisateurs gardent le plus à l’œil en ce moment.</p>
              </div>
            </div>
            <div className="cmpv2-most-grid">
              {mostWatched.map((item) => (
                <article key={item.title} className="cmpv2-most" style={{ "--cmpv2-card-tone": item.tone } as CSSProperties}>
                  <div className="cmpv2-most-media">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={item.imageUrl} alt={item.title} loading="lazy" />
                  </div>
                  <h3>{item.title}</h3>
                  <span className="cmpv2-most-brand">{item.brand}</span>
                  <p>{item.followers}</p>
                  <strong>{item.price}</strong>
                </article>
              ))}
            </div>
          </section>

          <section className="cmpv2-section">
            <div className="cmpv2-trust">
              <div className="cmpv2-section-head" style={{ marginBottom: 20 }}>
                <div>
                  <h2>Pourquoi revenir sur FeedPlug plutôt qu’ailleurs.</h2>
                  <p>
                    Comparez maintenant, suivez ensuite, puis revenez quand le prix devient vraiment intéressant.
                  </p>
                </div>
              </div>
              <div className="cmpv2-trust-grid">
                <article className="cmpv2-trust-card">
                  <h3>
                    <Eye size={18} style={{ verticalAlign: "text-bottom", marginRight: 8 }} aria-hidden="true" />
                    Vraie comparaison
                  </h3>
                  <p>Voyez immédiatement s’il y a un vrai écart entre les marchands, pas juste une liste de produits.</p>
                </article>
                <article className="cmpv2-trust-card">
                  <h3>
                    <TrendingDown size={18} style={{ verticalAlign: "text-bottom", marginRight: 8 }} aria-hidden="true" />
                    Historique visible
                  </h3>
                  <p>Comprenez en un coup d’œil si le prix est bas, en hausse ou déjà en train de céder.</p>
                </article>
                <article className="cmpv2-trust-card">
                  <h3>
                    <ShieldCheck size={18} style={{ verticalAlign: "text-bottom", marginRight: 8 }} aria-hidden="true" />
                    Alertes utiles
                  </h3>
                  <p>Créez votre compte gratuit et laissez FeedPlug vous prévenir au lieu de revenir vérifier à la main.</p>
                </article>
                <article className="cmpv2-trust-card">
                  <h3>
                    <Sparkles size={18} style={{ verticalAlign: "text-bottom", marginRight: 8 }} aria-hidden="true" />
                    Espace perso simple
                  </h3>
                  <p>Un lien magique par e-mail, vos produits suivis et vos bons plans : pas de friction inutile.</p>
                </article>
              </div>
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
