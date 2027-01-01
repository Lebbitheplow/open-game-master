"use client";

import { useEffect, useState } from "react";
import { OwedPicksFields, useFeatDescOf } from "@/app/campaigns/[campaignId]/OwedPicksFields";
import { picksFromDraft } from "@/app/campaigns/[campaignId]/owed-picks-draft";
import ContentPicker, { type PickerEntry } from "@/app/characters/builder/ContentPicker";
import { PickPill } from "@/app/characters/builder/steps/shared";
import type { OwedSpells } from "@/lib/characters/owed-on-sheet";
import { contentName } from "@/lib/content/names";
import { useLocale, useT } from "@/lib/locale";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { MaterialNote } from "./MaterialNote";
import { textKey } from "@/lib/language/text-logic";
import { spellsPicked, type LateFieldsProps, type SpellDraft } from "./LateChoices";

// The pickers of LateChoices.tsx, loaded when a hero owes a choice: the
// confirm sheet's own (OwedPicksFields.tsx), and a search per spell the
// class still teaches, held to its list and the level it casts.
export function LateChoiceFields({ owed, spells, sheet, draft, onDraft, spellDraft, onSpellDraft, onPicks }: LateFieldsProps) {
  const featDescOf = useFeatDescOf(draft);
  const made = picksFromDraft(owed, draft, featDescOf);
  const key = JSON.stringify(made);
  useEffect(() => {
    onPicks(JSON.parse(key) as Record<string, unknown> | null);
  }, [key, onPicks]);
  const casting = sheet.spellcasting;
  const held = new Set(
    [casting, ...(casting?.casters ?? [])]
      .flatMap((lists) => (lists ? [...lists.cantrips, ...lists.known, ...lists.prepared, ...(lists.spellbook ?? [])] : []))
      .map(textKey),
  );
  return (
    <>
      {owed ? <OwedPicksFields owed={owed} name={sheet.name} draft={draft} onChange={onDraft} featDescOf={featDescOf} /> : null}
      {spells.map((row) => (
        <ClassSpells key={row.classId} sheet={sheet} row={row} held={held} draft={spellDraft} onDraft={onSpellDraft} />
      ))}
    </>
  );
}

function ClassSpells({ sheet, row, held, draft, onDraft }: { sheet: CharacterSheet; row: OwedSpells; held: Set<string>; draft: SpellDraft; onDraft: (draft: SpellDraft) => void }) {
  const t = useT();
  const mine = spellsPicked(draft, row.classId);
  const set = (next: Partial<typeof mine>) => onDraft({ ...draft, [row.classId]: { ...mine, ...next } });
  // The rows picked from, for what a spell's material takes.
  const [rows, setRows] = useState<Record<string, PickerEntry>>({});
  const seen = (entry: PickerEntry) => setRows((current) => ({ ...current, [textKey(entry.name)]: entry }));
  const names = [...mine.cantrips, ...mine.spells, ...Object.values(mine.arcana)].filter(Boolean);
  return (
    <fieldset className="space-y-2" data-owed-spells={row.classId}>
      <legend className="text-stone-200">
        {row.style === "spellbook" ? t("{class} spells to write in the book", { class: row.className }) : t("{class} spells to learn", { class: row.className })}
      </legend>
      {row.cantrips ? (
        <SpellRow label={t("Cantrips: pick {count}", { count: row.cantrips })} row={row} level={0} count={row.cantrips} held={held} picked={mine.cantrips} onPick={(cantrips) => set({ cantrips })} onRow={seen} />
      ) : null}
      {row.spells ? (
        <SpellRow
          label={t("Spells up to level {level}: pick {count}", { level: row.maxLevel, count: row.spells })}
          row={row}
          level={row.maxLevel}
          upTo
          count={row.spells}
          held={held}
          picked={mine.spells}
          onPick={(spells) => set({ spells })}
          onRow={seen}
        />
      ) : null}
      {row.arcana.map((level) => (
        <SpellRow
          key={level}
          label={t("Mystic Arcanum, level {level}: pick 1", { level })}
          row={row}
          level={level}
          count={1}
          held={held}
          picked={mine.arcana[level] ? [mine.arcana[level]] : []}
          onPick={([name]) => set({ arcana: { ...mine.arcana, [level]: name ?? "" } })}
          onRow={seen}
        />
      ))}
      <MaterialNote hero={{ ...sheet, class: row.classId, classes: [], spellcasting: null }} spells={names.map((name) => rows[textKey(name)] ?? { name })} />
    </fieldset>
  );
}

function SpellRow({
  label,
  row,
  level,
  upTo = false,
  count,
  held,
  picked,
  onPick,
  onRow,
}: {
  label: string;
  row: OwedSpells;
  level: number;
  upTo?: boolean;
  count: number;
  held: Set<string>;
  picked: string[];
  onPick: (names: string[]) => void;
  onRow: (entry: PickerEntry) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const taken = new Set(picked.map(textKey));
  return (
    <div className="space-y-1.5" role="group" aria-label={label}>
      <p className="text-xs text-stone-400">{label}</p>
      {picked.length ? (
        <div className="flex flex-wrap gap-1.5">
          {picked.map((name) => (
            <PickPill key={name} label={name} selected onClick={() => onPick(picked.filter((entry) => entry !== name))}>
              {contentName("spells", name, locale)}
            </PickPill>
          ))}
        </div>
      ) : null}
      {picked.length < count ? (
        <ContentPicker
          kind="spells"
          extraParams={{ level: String(level), ...(upTo ? {} : { exact: "1" }), ...(row.anyList ? {} : { class: row.list }) }}
          placeholder={t("Search {kind}...", { kind: level === 0 ? t("cantrips") : t("spells") })}
          hide={(entry) => (upTo && entry.level === 0) || held.has(textKey(entry.name)) || taken.has(textKey(entry.name))}
          onPick={(entry) => {
            onRow(entry);
            onPick([...picked, entry.name]);
          }}
        />
      ) : null}
    </div>
  );
}
