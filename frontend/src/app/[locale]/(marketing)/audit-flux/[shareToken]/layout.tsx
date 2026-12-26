import type { Metadata } from "next";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;

  return {
    title: locale === "en" ? "Product feed audit report" : "Rapport d’audit de flux",
    description: null,
    alternates: null,
    openGraph: null,
    twitter: null,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default function AuditReportLayout({ children }: { children: React.ReactNode }) {
  return children;
}
