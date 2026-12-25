"use client";

import { useT } from "@/lib/locale";
import { LANGUAGE_LIMITS } from "@/lib/homebrew/language-data";
import { TextField } from "@/app/workshop/homebrew/fields";
import type { Data } from "@/app/workshop/homebrew/draft";

// A language of the author's own (src/lib/homebrew/language-data.ts): who
// speaks it and how it sounds. Its name and its description are the
// editor's, as every kind's are.
export function LanguageFields({ data, onChange }: { data: Data; onChange: (next: Data) => void }) {
  const t = useT();
  const set = (patch: Data) => onChange({ ...data, ...patch });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField
        label={t("Who speaks it")}
        value={String(data.speakers ?? "")}
        onChange={(speakers) => set({ speakers })}
        maxLength={LANGUAGE_LIMITS.speakers}
        placeholder={t("River traders, ferry folk")}
        hint={t("Shown beside the name where a language is picked.")}
      />
      <TextField
        label={t("How it sounds")}
        value={String(data.sound ?? "")}
        onChange={(sound) => set({ sound })}
        maxLength={LANGUAGE_LIMITS.sound}
        placeholder={t("Soft and rolling: \"sela\" (water), \"oru\" (friend)")}
        hint={t("Optional. A few words the GM can voice it with. The GM reads this only when the language comes up.")}
      />
    </div>
  );
}
