"use client";

import dynamic from "next/dynamic";
import { useT } from "@/lib/locale";

// Every route ships its not-found page, so the screen itself is fetched when
// one is drawn (the server still draws it into the page). error.tsx keeps its
// own copy up front: it may be there because a file could not be fetched.
const LostPage = dynamic(() => import("@/components/LostPage").then((module) => module.LostPage));

// The words of not-found.tsx, in the reader's language.
export function NotFoundPage() {
  const t = useT();
  return <LostPage title={t("There is no page here.")} hint={t("The link may be old, or the address mistyped.")} />;
}
