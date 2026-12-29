"use client";

import { useT } from "@/lib/locale";
import type { TableLanguage } from "@/components/useTableLanguages";

// What the author of a table's own language wrote of it, under the picker it
// was picked in: nobody has met it before, as they have Dwarvish. Nothing for
// a published language, or one its author said nothing about.
export function OwnLanguageNotes({ names, own }: { names: string[]; own: (name: string) => TableLanguage | null }) {
  const t = useT();
  const picked = names.flatMap((name) => own(name) ?? []).filter((language, index, all) => (language.speakers || language.desc) && all.indexOf(language) === index);
  if (!picked.length) return null;
  return (
    <ul className="live-in col-span-full w-full space-y-1 text-xs text-stone-400" data-testid="own-languages">
      {picked.map((language) => (
        <li key={language.name}>
          <span className="text-stone-200">{language.name}</span>
          {language.speakers ? <> · {t("spoken by {speakers}", { speakers: language.speakers })}</> : null}
          {language.desc ? <span className="mt-0.5 line-clamp-3 block">{language.desc}</span> : null}
        </li>
      ))}
    </ul>
  );
}
