"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { InfoButton } from "@/components/ui/InfoDialog";
import { SectionHead } from "@/components/ui/SectionHead";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { LORE_ALIASES_MAX, LORE_ALIAS_LENGTH, type LorePriority } from "@/lib/dm/lore-keys-logic";
import { textKey } from "@/lib/language/text-logic";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// How an entry reaches the storyteller (src/lib/dm/lore-keys-logic.ts): the
// other names it is found by, and what goes first when the lore runs out of
// room. Both have a default that needs nothing from the author (the title
// is a name already; every entry is normal), so they sit at the end of the
// form, under one heading.

const PRIORITY_LABELS: Record<LorePriority, string> = {
  keep: "Keep it in",
  normal: "Normal",
  spare: "Leave it out first",
};

export function LoreKeyFields({
  aliases,
  priority,
  onAliases,
  onPriority,
}: {
  aliases: string[];
  priority: LorePriority;
  onAliases: (aliases: string[]) => void;
  onPriority: (priority: LorePriority) => void;
}) {
  const t = useT();
  const offered = hostOffers(useCapabilities(), "loreKeys");
  const [typed, setTyped] = useState("");
  if (!offered) return null;

  const add = () => {
    const name = typed.trim().slice(0, LORE_ALIAS_LENGTH);
    if (!name || aliases.some((alias) => textKey(alias) === textKey(name)) || aliases.length >= LORE_ALIASES_MAX) {
      setTyped("");
      return;
    }
    onAliases([...aliases, name]);
    setTyped("");
  };

  return (
    <div className="space-y-1.5" data-testid="lore-key-fields">
      <SectionHead title={t("How the storyteller finds it")} glyph="tab-story" className="mb-0 pt-1" />
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <label htmlFor="lore-alias-input" className="text-stone-300">
          {t("Also called")}
        </label>
        <InfoButton
          label={t("Also called")}
          text={t(
            "When the players or the story say an entry's name, the storyteller is handed that entry on its next turn. The title already counts; add the other names people use for it (a nickname, a shorter name, what the locals call it). A person, place or faction from WorldForge that is named also brings the lore linked to it.",
          )}
        />
        {aliases.map((alias) => (
          <span key={alias} className="fx-pop inline-flex items-center gap-1 rounded-full border border-stone-700 bg-stone-900/70 py-0.5 pl-2.5 pr-1 text-stone-200">
            {alias}
            <button
              type="button"
              onClick={() => onAliases(aliases.filter((other) => other !== alias))}
              aria-label={t("Remove the name {name}", { name: alias })}
              className="inline-flex size-7 items-center justify-center rounded-full text-stone-400 hover:text-stone-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </span>
        ))}
      </div>
      {aliases.length < LORE_ALIASES_MAX ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            id="lore-alias-input"
            value={typed}
            maxLength={LORE_ALIAS_LENGTH}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              }
            }}
            placeholder={t("Another name (the Masks, the old keep...)")}
            className={cn(ui.input, "min-w-40 flex-1")}
          />
          <button type="button" onClick={add} disabled={!typed.trim()} className={cn(ui.btnSmall, "min-h-10")}>
            <Plus className="size-3.5" aria-hidden="true" /> {t("Add the name")}
          </button>
        </div>
      ) : (
        <p className="text-[11px] text-stone-500">{t("{count} names at most.", { count: LORE_ALIASES_MAX })}</p>
      )}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-stone-300" id="lore-priority-label">
          {t("When room is short")}
        </span>
        <InfoButton
          label={t("When room is short")}
          text={t(
            "The storyteller is handed only as much lore as its prompt has room for. When more entries matter than fit, the ones marked Leave it out first are left out before the others, and Keep it in entries are kept longest. Pinned entries ride every turn whatever this says.",
          )}
        />
      </div>
      <SegmentedControl<LorePriority>
        label={t("When room is short")}
        value={priority}
        onChange={onPriority}
        size="sm"
        optionClassName="min-h-10"
        options={(["keep", "normal", "spare"] as const).map((value) => ({ value, label: t(PRIORITY_LABELS[value]) }))}
      />
    </div>
  );
}
