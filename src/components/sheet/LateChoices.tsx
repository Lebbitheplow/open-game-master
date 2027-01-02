"use client";

import { Check, Loader2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { OwedPicks } from "@/lib/characters/seat-picks";
import type { OwedSpells, SheetOwed } from "@/lib/characters/owed-on-sheet";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { replayAnimation } from "@/lib/motion/replay";
import { useT } from "@/lib/locale";
import { textKey } from "@/lib/language/text-logic";
import { EMPTY_DRAFT, type PicksDraft } from "@/app/campaigns/[campaignId]/owed-picks-draft";
import { owedRefusalWords, sendOwed } from "./owed-send";

// The choices a level earned and left open, made on the sheet at any time
// (src/lib/characters/owed-on-sheet.ts): a subclass, improvements, class
// skills, expertise, the spells a class still teaches. They were the next
// level-up's alone, and a hero who passed 3rd level without a subclass played
// an act without one. The pickers are the confirm sheet's, loaded when a
// hero owes something, since most owe nothing.
const LateFields = dynamic(() => import("./LateChoiceFields").then((module) => module.LateChoiceFields), { ssr: false });

// What makes the server's answer old: everything a pick reads or changes,
// and nothing a fight moves, so a wound does not ask again.
const owedKey = (sheet: CharacterSheet) =>
  JSON.stringify([
    sheet.id,
    sheet.level,
    sheet.subclass,
    sheet.classes,
    sheet.abilities,
    sheet.feats,
    sheet.proficiencies,
    sheet.features.map((feature) => feature.name),
    sheet.spellcasting && [sheet.spellcasting.cantrips, sheet.spellcasting.known, sheet.spellcasting.spellbook, sheet.spellcasting.casters],
  ]);

// What the hero can still pick, as the server judges it; null until it has
// answered, for a hero who owes nothing, and on a host that cannot say.
export function useSheetOwed(sheet: CharacterSheet, enabled: boolean): SheetOwed | null {
  const key = enabled ? owedKey(sheet) : "";
  const [answer, setAnswer] = useState<{ key: string; owed: SheetOwed } | null>(null);
  const { campaignId, id } = sheet;
  useEffect(() => {
    if (!key) {
      return;
    }
    const gone = new AbortController();
    void fetch(`/api/campaigns/${campaignId}/sheet/owed?characterId=${encodeURIComponent(id)}`, { signal: gone.signal })
      .then(async (response) => {
        if (response.ok) {
          setAnswer({ key, owed: (await response.json()) as SheetOwed });
        }
      })
      // Closed or out of reach: the sheet still lists what is owed.
      .catch(() => undefined);
    return () => gone.abort();
  }, [key, campaignId, id]);
  return answer?.key === key && (answer.owed.picks || answer.owed.spells.length) ? answer.owed : null;
}

// The spells picked so far, by class: each row of pickers keeps its own.
export type SpellDraft = Record<string, { cantrips: string[]; spells: string[]; arcana: Record<number, string> }>;

const NO_SPELLS = { cantrips: [], spells: [], arcana: {} };
export const spellsPicked = (draft: SpellDraft, classId: string) => draft[classId] ?? NO_SPELLS;

export type LateFieldsProps = {
  owed: OwedPicks | null;
  spells: OwedSpells[];
  sheet: CharacterSheet;
  draft: PicksDraft;
  onDraft: (draft: PicksDraft) => void;
  spellDraft: SpellDraft;
  onSpellDraft: (draft: SpellDraft) => void;
  // The picks as the server takes them, worked out where the feats' texts
  // are at hand; null while nothing is picked.
  onPicks: (picks: Record<string, unknown> | null) => void;
};

export function LateChoices({ sheet, owed }: { sheet: CharacterSheet; owed: SheetOwed }) {
  const t = useT();
  const [draft, setDraft] = useState<PicksDraft>(EMPTY_DRAFT);
  const [spellDraft, setSpellDraft] = useState<SpellDraft>({});
  const [picks, setPicks] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const refusalRef = useRef<HTMLParagraphElement>(null);

  const spells = Object.fromEntries(
    owed.spells.flatMap((row) => {
      const made = spellsPicked(spellDraft, row.classId);
      const names = [...made.cantrips, ...made.spells, ...Object.values(made.arcana)].filter(Boolean);
      return names.length ? [[row.classId, [...new Map(names.map((name) => [textKey(name), name])).values()]] as const] : [];
    }),
  );
  const wanted = picks || Object.keys(spells).length ? { ...picks, ...(Object.keys(spells).length ? { spells } : {}) } : null;

  async function keep() {
    setBusy(true);
    const error = await sendOwed(sheet, { picks: wanted });
    setBusy(false);
    setRefusal(error);
    if (error) {
      replayAnimation(refusalRef.current, "shake-x var(--dur-beat) var(--ease-snap) both");
      return;
    }
    setDraft(EMPTY_DRAFT);
    setSpellDraft({});
    setPicks(null);
  }

  return (
    <div className="reveal mt-3 space-y-3 text-sm" data-late-choices>
      <LateFields
        owed={owed.picks}
        spells={owed.spells}
        sheet={sheet}
        draft={draft}
        onDraft={(next) => {
          setRefusal(null);
          setDraft(next);
        }}
        spellDraft={spellDraft}
        onSpellDraft={(next) => {
          setRefusal(null);
          setSpellDraft(next);
        }}
        onPicks={setPicks}
      />
      {wanted ? (
        <button
          type="button"
          onClick={() => void keep()}
          disabled={busy}
          className="reveal motion-press inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-amber-500/60 bg-amber-500/15 px-4 text-amber-100 hover:bg-amber-500/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />}
          {t("Keep these picks")}
        </button>
      ) : null}
      {refusal ? (
        <p ref={refusalRef} role="alert" className="animate-fade-up text-xs text-amber-300">
          {owedRefusalWords(t, refusal)}
        </p>
      ) : null}
    </div>
  );
}
