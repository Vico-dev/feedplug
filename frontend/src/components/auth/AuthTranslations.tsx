import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import type { ReactNode } from "react";

export default async function AuthTranslations({ children }: { children: ReactNode }) {
  const { b2bAuth } = await getMessages();
  return <NextIntlClientProvider messages={{ b2bAuth }}>{children}</NextIntlClientProvider>;
}
