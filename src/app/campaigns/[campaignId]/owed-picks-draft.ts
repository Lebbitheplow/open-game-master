import type { OwedPicks, SeatPicks } from "@/lib/characters/seat-picks";
import { featChoice, type AsiChoice } from "@/lib/schemas/sheet";
import { featAbilityIncrease } from "@/lib/srd/feat-effects";
import type { FeatChoices } from "@/lib/srd/feat-grants";
import { grantsForHeldTraining, subclassGrants } from "@/lib/srd/subclass-training";

// What the owed pickers hold while a player picks (OwedPicksFields.tsx), on
// the confirm sheet and on the character sheet, and what it sends. Pure, and
// apart from the pickers so a sheet that owes nothing does not load them.
export type PicksDraft = {
  subclasses: Record<string, string>;
  asiChoices: Array<AsiChoice | null>;
  featChoices: FeatChoices;
  skills: string[];
  expertise: string[];
};

export const EMPTY_DRAFT: PicksDraft = { subclasses: {}, asiChoices: [], featChoices: {}, skills: [], expertise: [] };

// The training a subclass picked here brings at the class's level (a Lore
// bard's three skills), which the server asks to be named in full.
export function trainingFor(owed: OwedPicks, draft: PicksDraft) {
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
