"use client";

import { useT } from "@/lib/locale";

// Above the first paragraph of the terms, the privacy policy and the
// licenses page, for a reader of any language but English: those words bind
// the project and whoever runs the server, so a translated page says that
// the English is the text that counts. An English reader is reading that
// text and sees nothing.
export function TranslationNotice() {
  const t = useT();
  if (t.locale === "en") return null;
  return (
    <p role="note" className="text-pretty rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm leading-6 text-amber-100">
      {t("This is a machine translation, provided to make this page easier to read. Only the original English version is authoritative.")}
    </p>
  );
}
