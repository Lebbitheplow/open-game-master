"use client";

import { LostPage } from "@/components/LostPage";
import { useT } from "@/lib/locale";

// The words of not-found.tsx, in the reader's language.
export function NotFoundPage() {
  const t = useT();
  return <LostPage title={t("There is no page here.")} hint={t("The link may be old, or the address mistyped.")} />;
}
