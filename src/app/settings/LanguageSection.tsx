"use client";

import { PageSection } from "@/components/PageShell";
import { GameIcon } from "@/components/ui/GameIcon";
import { LocaleFlag } from "@/components/ui/LanguageFlag";
import { useLocaleChoice, useT, writeLocaleChoice, type LocaleChoice } from "@/lib/locale";

// Language, beside Appearance and on the same contract: the reader's own
// choice, kept on this device, "auto" following a server whose language the
// menus have (French, Spanish, German, Turkish, Russian), else the browser. The language names stay in
// their own tongue ("Français", never "French") so someone facing a language
// they cannot read can still find their own.
const CHOICES: Array<{ id: LocaleChoice; label: string; glyph: string }> = [
  { id: "auto", label: "auto", glyph: "sense-darkvision" },
  { id: "en", label: "English", glyph: "daypart-dusk" },
  { id: "fr", label: "Français", glyph: "daypart-night" },
  { id: "es", label: "Español", glyph: "daypart-dawn" },
  { id: "de", label: "Deutsch", glyph: "daypart-day" },
  { id: "zh", label: "简体中文", glyph: "system-lore" },
  { id: "tr", label: "Türkçe", glyph: "system-lore" },
  { id: "ru", label: "Русский", glyph: "system-lore" },
];

export function LanguageSection() {
  const choice = useLocaleChoice();
  const t = useT();
  return (
    <PageSection
      heading={t("Language")}
      glyph="system-lore"
      intro={t("The language of the menus and screens, kept on this device. Automatic follows the server where the menus have its language, else the browser. The Game Master narrates in whatever language the table speaks.")}
    >
      <div data-pill-group="" role="group" aria-label={t("Language")} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {CHOICES.map((entry) => {
          const automatic = entry.id === "auto";
          const label = automatic ? t("Automatic") : entry.label;
          return (
            <button
              data-on={choice === entry.id ? "" : undefined}
              key={entry.id}
              type="button"
              aria-pressed={choice === entry.id}
              onClick={() => writeLocaleChoice(entry.id)}
              className="theme-card motion-press"
            >
              {/* Each language wears its flag, at the glyph's place; Automatic,
                  which has no one country, keeps its glyph. */}
              {automatic ? (
                <GameIcon icon={{ kind: "glyph", key: entry.glyph }} size="size-8" />
              ) : (
                <span className="grid size-8 shrink-0 place-items-center" aria-hidden="true">
                  <LocaleFlag locale={entry.id} className="h-5 w-[1.875rem]" />
                </span>
              )}{" "}
              {label}
            </button>
          );
        })}
      </div>
    </PageSection>
  );
}
