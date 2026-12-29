import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { buildLocalizedPath, getLocalePrefixForLocale } from "@/lib/locale-navigation";

export default async function AuthPageHeader() {
  const localePrefix = getLocalePrefixForLocale(await getLocale());
  const t = await getTranslations("b2bAuth.header");
  const links = [
    { href: buildLocalizedPath("/tarifs", localePrefix), label: t("pricing") },
    { href: "/docs", label: t("documentation") },
    { href: buildLocalizedPath("/login", localePrefix), label: t("login") },
  ];

  return (
    <header className="border-b border-[var(--line)] bg-white">
      <nav aria-label="FeedPlug" className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 sm:px-6">
        <Link href={localePrefix || "/"} className="feedplug-focus-ring inline-flex min-h-11 items-center rounded-lg font-[family-name:var(--font-display)] text-lg font-bold tracking-tight text-[var(--ink)]">
          feedplug
        </Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:gap-x-5">
          {links.map(({ href, label }) => (
            <Link key={href} href={href} className="feedplug-focus-ring inline-flex min-h-11 items-center rounded text-sm font-medium text-[var(--ink-2)] hover:underline">
              {label}
            </Link>
          ))}
        </div>
      </nav>
    </header>
  );
}
