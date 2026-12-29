import type { Metadata } from "next";
import AuthPageHeader from "@/components/auth/AuthPageHeader";
import AuthTranslations from "@/components/auth/AuthTranslations";
import { getTranslations } from "next-intl/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("b2bAuth.register");
  return { title: { absolute: t("title") + " | FeedPlug" }, description: t("metaDescription"),
    referrer: "no-referrer", robots: { index: false, follow: false } };
}

export default function RegisterLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div style={{ minHeight: "100vh", backgroundColor: "#ffffff", fontFamily: "var(--font-sans)" }}>
      <AuthPageHeader />
      <AuthTranslations>{children}</AuthTranslations>
    </div>
  );
}
