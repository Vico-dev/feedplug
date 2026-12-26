import type { Metadata } from "next";
import { seo } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const isEnglish = locale === "en";
  const title = isEnglish ? "Free product feed audit" : "Audit gratuit de flux produits";
  const description = isEnglish
    ? "Find errors and missing attributes in your product feed. Get an audit for Google Shopping and your other channels."
    : "Identifiez les erreurs et les attributs manquants de votre flux produits. Recevez un diagnostic pour Google Shopping et vos autres canaux.";
  const canonical = `${seo.marketingUrl}${isEnglish ? "/en" : ""}/audit-flux`;

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      type: "website",
      siteName: "FeedPlug",
      locale: isEnglish ? "en_GB" : "fr_FR",
      images: [seo.ogImage],
    },
    twitter: { card: "summary_large_image", title, description, images: [seo.ogImage] },
  };
}

export default function AuditLayout({ children }: { children: React.ReactNode }) {
  return children;
}
