// The extra feats being given and taken back in an editor (issue 1542),
// before Save sends them: the lead's Adjust dialog and the owner's library
// page draw the same draft (src/app/characters/builder/ExtraFeatEditor.tsx)
// and the server makes the change (src/lib/srd/extra-feats.ts).
//
// Pure.
import type { Ability, ExtraFeat } from "@/lib/schemas/sheet";
import { ABILITY_SCORE_CAP } from "@/lib/srd/asi";
import {
  changeExtraFeats,
  findExtra,
  giveExtraFeat,
  type ExtraFeatContext,
  type FeatHolder,
  type GiftChange,
} from "@/lib/srd/extra-feats";
import { featAbilityIncrease } from "@/lib/srd/feat-effects";
import type { FeatPicks } from "@/lib/srd/feat-grants";
import { checkPrerequisite, type PrerequisiteCheck } from "@/lib/srd/legality/features";

// One feat about to be given. The id holds its card's place in the list
// while its neighbours come and go.
export type GiveDraft = { id: string; feat: string; ability?: Ability; picks?: FeatPicks };

export type GiftDraft = {
  give: GiveDraft[];
  // Entries already on the sheet that go when this is saved.
  take: ExtraFeat[];
  // The word on the ones the hero brought.
  allow: ExtraFeat[];
  leaveOut: ExtraFeat[];
};

export const NO_GIFTS: GiftDraft = { give: [], take: [], allow: [], leaveOut: [] };

export const giftRef = (entry: Pick<ExtraFeat, "feat" | "picks">) => ({
  feat: entry.feat,
  ...(entry.picks?.damageType ? { damageType: entry.picks.damageType } : {}),
});

// A pick left blank is not a pick: the fields hold an empty place for a
// second language chosen before the first.
function madePicks(picks: FeatPicks | undefined): FeatPicks | undefined {
  const made = Object.entries(picks ?? {}).flatMap(([kind, value]) => {
    const kept = Array.isArray(value) ? value.filter((entry) => entry.trim()) : value;
    return (Array.isArray(kept) ? kept.length : kept) ? [[kind, kept] as const] : [];
  });
  return made.length ? (Object.fromEntries(made) as FeatPicks) : undefined;
}

// What Save sends, or null where nothing changes.
export function giftChangeOf(draft: GiftDraft): GiftChange | null {
  const change: GiftChange = {
    ...(draft.give.length
      ? {
          give: draft.give.map(({ feat, ability, picks }) => {
            const made = madePicks(picks);
            return { feat, ...(ability ? { ability } : {}), ...(made ? { picks: made } : {}) };
          }),
        }
      : {}),
    ...(draft.take.length ? { take: draft.take.map(giftRef) } : {}),
    ...(draft.allow.length ? { allow: draft.allow.map(giftRef) } : {}),
    ...(draft.leaveOut.length ? { leaveOut: draft.leaveOut.map(giftRef) } : {}),
  };
  return Object.keys(change).length ? change : null;
}

export type GiftList = "take" | "allow" | "leaveOut";

// Marks one entry of the sheet, or takes the mark off. Allow and leave out
// answer one question, so one mark lifts the other.
export function markExtra(draft: GiftDraft, list: GiftList, entry: ExtraFeat, on: boolean): GiftDraft {
  const off = (entries: ExtraFeat[]) => entries.filter((held) => !findExtra([held], entry));
  const lifted: GiftDraft = {
    ...draft,
    [list]: off(draft[list]),
    ...(list === "allow" ? { leaveOut: off(draft.leaveOut) } : {}),
    ...(list === "leaveOut" ? { allow: off(draft.allow) } : {}),
  };
  return on ? { ...lifted, [list]: [...lifted[list], entry] } : lifted;
}

export const isMarked = (draft: GiftDraft, list: GiftList, entry: ExtraFeat): boolean => Boolean(findExtra(draft[list], entry));

// A feat picked from the list, with the first score a choosing half-feat
// could still raise set, so the choice is never left blank.
export function giveDraftOf(id: string, feat: string, abilities: FeatHolder["abilities"], desc: string): GiveDraft {
  const from = featAbilityIncrease(feat, desc)?.from ?? [];
  if (from.length < 2) {
    return { id, feat };
  }
  return { id, feat, ability: from.find((ability) => abilities[ability] < ABILITY_SCORE_CAP) ?? from[0] };
}

// The character before and after each new feat: what is taken back, what is
// allowed and the feats above it in the list come first. The pickers offer
// only what it does not already have, and the scores shown are the ones the
// feat raises. The last sheet is the character once Save has gone through.
export function sheetsMet<T extends FeatHolder>(sheet: T, level: number, draft: GiftDraft, context: ExtraFeatContext): { steps: Array<{ met: T; after: T }>; last: T } {
  const { take, allow, leaveOut } = giftChangeOf({ ...draft, give: [] }) ?? {};
  const cleared = changeExtraFeats(sheet, level, { take, allow, leaveOut }, { by: "", campaignId: "here" }, context);
  let last = cleared.ok ? cleared.sheet : sheet;
  const steps = draft.give.map(({ feat, ability, picks }) => {
    const met = last;
    const given = giveExtraFeat(met, level, { feat, ability, picks: madePicks(picks), by: "" }, context, "lenient");
    last = given.ok ? given.sheet : met;
    return { met, after: last };
  });
  return { steps, last };
}

// The feat's prerequisite against the sheet as it stands. It is shown and
// never blocks: a gift is the giver's to weigh.
export function giftPrerequisite(sheet: FeatHolder, level: number, prerequisite: string): PrerequisiteCheck {
  const casting = sheet.spellcasting;
  return checkPrerequisite(prerequisite, {
    abilities: sheet.abilities,
    armor: sheet.proficiencies.armor,
    casts: Boolean(casting && (casting.cantrips.length || casting.known.length || casting.prepared.length || Object.keys(casting.slots).length)),
    raceId: sheet.race,
    raceName: sheet.race,
    skills: sheet.proficiencies.skills,
    tools: sheet.proficiencies.tools,
    weapons: sheet.proficiencies.weapons,
    level,
  });
}
