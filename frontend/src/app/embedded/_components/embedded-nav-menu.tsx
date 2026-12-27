"use client";

import { NavMenu } from "@shopify/app-bridge-react";
import Link from "next/link";
import { useEmbeddedLocale, useEmbeddedT } from "../_locale";

/**
 * Menu de navigation App Bridge — affiché dans la barre latérale gauche de
 * Shopify Admin quand l'app est ouverte.
 *
 * Convention Shopify : la 1re entrée (sans rel="home" explicite) est traitée
 * comme l'accueil par App Bridge. Les autres entrées sont des liens classiques
 * vers les sous-pages /embedded/*.
 *
 * Remarque : on utilise `next/link` pour garder le routing client-side dans
 * l'iframe et éviter un reload complet à chaque navigation (important pour
 * les Web Vitals BFS).
 */
export function EmbeddedNavMenu() {
  const locale = useEmbeddedLocale();
  const t = useEmbeddedT();
  // Shopify can open these links in a fresh iframe.
  const href = (path: string) => `/embedded${path}?locale=${locale}`;
  return (
    <NavMenu>
      <Link href={href("")} rel="home">
        {t("nav.home")}
      </Link>
      <Link href={href("/billing")}>{t("nav.billing")}</Link>
      <Link href={href("/channels")}>{t("nav.channels")}</Link>
      <Link href={href("/sources")}>{t("nav.catalog")}</Link>
      <Link href={href("/diagnostic")}>{t("nav.diagnostic")}</Link>
      <Link href={href("/lia")}>{t("nav.lia")}</Link>
      <Link href={href("/performance")}>{t("nav.performance")}</Link>
    </NavMenu>
  );
}
