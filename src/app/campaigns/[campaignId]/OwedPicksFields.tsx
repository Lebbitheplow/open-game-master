"use client";

import { useMemo } from "react";
import { InfoButton } from "@/components/ui/InfoDialog";
import { cn } from "@/lib/cn";
import { describeSkill } from "@/lib/help";
import { subclassBlurb } from "@/lib/srd/features";
import { authoredFeatDesc, featAbilityIncrease } from "@/lib/srd/feat-effects";
import { featGrantSpec, type FeatChoices, type FeatPicks } from "@/lib/srd/feat-grants";
import { grantsForHeldTraining, subclassGrants } from "@/lib/srd/subclass-training";
import { textKey } from "@/lib/language/text-logic";
import { featChoice, withFeatChoice, type AsiChoice } from "@/lib/schemas/sheet";
import type { OwedPicks, SeatPicks } from "@/lib/characters/seat-picks";
import { useLocale, useT } from "@/lib/locale";
import { skillLabel } from "@/lib/srd";
import { expertiseOptionsAfter } from "@/lib/srd/owed-picks-logic";
import AsiFeatEditor from "@/app/characters/builder/AsiFeatEditor";
import FeatChoicesFields from "@/app/characters/builder/FeatChoicesFields";
import { useFeatDescs } from "@/app/characters/builder/useFeatDescs";
import { LocalizedText } from "@/components/ui/LocalizedText";


// The confirm sheet's pickers for the choices a hero owes as it sits down
// (JoinConfirmDialog.tsx, src/lib/characters/seat-picks.ts): the subclass
// its level is due, the Ability Score Improvements (or feats) the level
// earned, the class skills and the expertise left open. They are the
// level-up dialog's own pieces (LevelUpDialog.tsx): the builder's
// improvement editor and the picks a feat or a subclass leaves open. Every
// pick may be left; what is left stays owed for the first level-up.

export type PicksDraft = {
  subclasses: Record<string, string>;
  asiChoices: Array<AsiChoice | null>;
  featChoices: FeatChoices;
  skills: string[];
  expertise: string[];
};

export const EMPTY_DRAFT: PicksDraft = { subclasses: {}, asiChoices: [], featChoices: {}, skills: [], expertise: [] };


// The pressable itself is the whole chip, a finger-sized target with a focus
// ring of its own; a skill's ⓘ sits beside it, never inside it.
const chip = (picked: boolean) =>
  cn(
    "inline-flex min-h-11 items-center rounded-full border px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70",
    picked ? "border-amber-600 bg-stone-900 text-amber-100" : "border-stone-700 hover:border-amber-800 hover:bg-stone-900",
  );

// The training a subclass picked here brings at the class's level (a Lore
// bard's three skills), which the server asks to be named in full.
function trainingFor(owed: OwedPicks, draft: PicksDraft) {
  return owed.subclasses.flatMap((entry) => {
    const chosen = draft.subclasses[entry.classId];
    return chosen
      ? grantsForHeldTraining(subclassGrants([{ id: entry.classId, subclass: chosen, level: entry.classLevel }]), owed.known)
      : [];
  });
}

// What the draft sends: the picks made, nothing for what was left. A
// half-feat with a choice of score raises the first it offers when the
// player left the choice, as the level-up dialog sends it.
export function picksFromDraft(owed: OwedPicks | null, draft: PicksDraft, featDescOf: (name: string) => string): SeatPicks | null {
  if (!owed) {
    return null;
  }
  const subclasses = Object.fromEntries(Object.entries(draft.subclasses).filter(([, name]) => name));
  const asiChoices = draft.asiChoices.flatMap((choice) => {
    if (!choice) {
      return [];
    }
    if (choice.mode !== "feat" || choice.ability) {
      return [choice];
    }
    const from = featAbilityIncrease(choice.feat, featDescOf(choice.feat))?.from ?? [];
    return [from.length > 1 ? { ...choice, ability: from[0] } : choice];
  });
  const named = [
    ...asiChoices.flatMap((choice) => (choice.mode === "feat" ? [choice.feat] : [])),
    ...trainingFor(owed, draft).map((grant) => grant.name),
  ];
  const featChoices = Object.fromEntries(
    named.flatMap((name) => {
      const picks = featChoice(draft.featChoices, name);
      return picks ? [[name, picks] as const] : [];
    }),
  );
  const picks: SeatPicks = {
    ...(Object.keys(subclasses).length ? { subclasses } : {}),
    ...(asiChoices.length ? { asiChoices } : {}),
    ...(Object.keys(featChoices).length ? { featChoices } : {}),
    ...(draft.skills.length ? { skills: draft.skills } : {}),
    ...(draft.expertise.length ? { expertise: draft.expertise } : {}),
  };
  return Object.keys(picks).length ? picks : null;
}

export function useFeatDescOf(draft: PicksDraft) {
  const feats = draft.asiChoices.flatMap((choice) => (choice?.mode === "feat" ? [choice.feat] : []));
  const descs = useFeatDescs(feats);
  return (name: string) => descs[textKey(name)] ?? authoredFeatDesc(name) ?? "";
}

export function OwedPicksFields({
  owed,
  name,
  draft,
  onChange,
  featDescOf,
}: {
  owed: OwedPicks;
  name: string;
  draft: PicksDraft;
  onChange: (draft: PicksDraft) => void;
  featDescOf: (name: string) => string;
}) {
  const t = useT();
  const locale = useLocale();
  const training = useMemo(() => trainingFor(owed, draft), [owed, draft]);
  const setFeatPicks = (feat: string, picks: FeatPicks) =>
    onChange({ ...draft, featChoices: withFeatChoice(draft.featChoices, feat, picks) });
  const toggle = (list: string[], id: string, cap: number) =>
    list.includes(id) ? list.filter((entry) => entry !== id) : list.length < cap ? [...list, id] : list;
  // Training a subclass picked here brings counts as held for the pickers
  // after it, as the server applies it first.
  const skillsHeld = [...owed.known.skills, ...draft.skills];
  // What the expertise may double once these picks are made: the class
  // skills, a feat's and the subclass's training picked here (a Lore bard's
  // college skills), as the server applies them before it judges the
  // expertise. The owed list read the sheet as it sat.
  const expertiseOptions = [
    ...new Set([
      ...owed.expertise.options,
      ...expertiseOptionsAfter({
        sheet: { proficiencies: { ...owed.known, saves: [], skills: skillsHeld } },
        classesAfter: [],
        feats: draft.asiChoices.flatMap((choice) => (choice?.mode === "feat" ? [{ name: choice.feat, desc: featDescOf(choice.feat) }] : [])),
        training,
        choices: draft.featChoices,
      }),
    ]),
  ];

  return (
    <div className="space-y-4" data-owed-pickers>
      {owed.subclasses.map((entry) => (
        <fieldset key={entry.classId} className="space-y-1.5" data-owed-subclass={entry.classId}>
          <legend className="text-stone-200">
            {entry.className}<LocalizedText> subclass </LocalizedText><span className="text-xs text-stone-400"><LocalizedText>{"(due at "}</LocalizedText>{entry.className}<LocalizedText> level </LocalizedText>{entry.dueAt})</span>
          </legend>
          <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
            {entry.options.map((option) => {
              const picked = textKey(draft.subclasses[entry.classId] ?? "") === textKey(option);
              return (
                <div key={option} className={cn("flex items-center gap-2 rounded-md border px-2 text-sm", picked ? "border-amber-600 bg-stone-900 text-amber-100" : "border-stone-700 hover:border-amber-800 hover:bg-stone-900")}>
                  <button
                    type="button"
                    aria-pressed={picked}
                    onClick={() => onChange({ ...draft, subclasses: { ...draft.subclasses, [entry.classId]: picked ? "" : option } })}
                    className="min-h-11 grow rounded py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
                  >
                    {option}
                  </button>
                  <InfoButton label={option} text={subclassBlurb(entry.classId, option) || undefined} />
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}

      {training.length ? (
        <div className="space-y-2" data-owed-training>
          {training.map((grant) => (
            <FeatChoicesFields
              key={grant.name}
              feat={grant.name}
              spec={grant.spec}
              picks={featChoice(draft.featChoices, grant.name)}
              known={owed.known}
              onChange={(picks) => setFeatPicks(grant.name, picks)}
              source="subclass"
            />
          ))}
        </div>
      ) : null}

      {owed.skills.count ? (
        <fieldset className="space-y-1.5" data-owed-skills>
          <legend className="text-stone-200"><LocalizedText>{"Class skills: pick "}</LocalizedText>{owed.skills.count}
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {owed.skills.options.map((id) => {
              const picked = draft.skills.includes(id);
              return (
                <span key={id} className="inline-flex items-center">
                  <button type="button" aria-pressed={picked} className={chip(picked)} onClick={() => onChange({ ...draft, skills: toggle(draft.skills, id, owed.skills.count) })}>
                    {skillLabel(id, locale)}
                  </button>
                  <InfoButton label={skillLabel(id, locale)} text={describeSkill(t, id, locale) ?? undefined} />
                </span>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      {owed.asi ? (
        <div className="space-y-1.5" data-owed-asi>
          <p className="text-stone-200">
            {owed.asi === 1 ? "An Ability Score Improvement" : `${owed.asi} Ability Score Improvements`}<LocalizedText>{": two points, or a feat, each."}</LocalizedText></p>
          <AsiFeatEditor
            slotLevels={owed.asiLevels}
            baseScores={owed.scores}
            choices={owed.asiLevels.map((_, index) => draft.asiChoices[index] ?? null)}
            onChange={(asiChoices) => onChange({ ...draft, asiChoices })}
            featSpecOf={(feat) => featGrantSpec(featDescOf(feat))}
            featDescOf={featDescOf}
            featChoices={draft.featChoices}
            onFeatPicks={setFeatPicks}
            known={owed.known}
          />
        </div>
      ) : null}

      {owed.expertise.count ? (
        <fieldset className="space-y-1.5" data-owed-expertise>
          <legend className="text-stone-200"><LocalizedText>{"Expertise: pick "}</LocalizedText>{owed.expertise.count}<LocalizedText> of </LocalizedText>{name}<LocalizedText>{"&apos;s skills to double their proficiency bonus in"}</LocalizedText></legend>
          <div className="flex flex-wrap gap-1.5">
            {expertiseOptions.map((id) => {
              const picked = draft.expertise.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={picked}
                  className={chip(picked)}
                  onClick={() => onChange({ ...draft, expertise: toggle(draft.expertise, id, owed.expertise.count) })}
                >
                  {skillLabel(id, locale)}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}
    </div>
  );
}
