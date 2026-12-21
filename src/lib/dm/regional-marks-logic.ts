import { textKey } from "@/lib/language/text-logic";
import type { RegionalEffects } from "@/lib/bestiary/regional-logic";

// A great creature's mark on the land (src/lib/bestiary/regional-logic.ts):
// while a Cast member whose stat block has regional effects lives at a place,
// each effect is a world fact of that place; when they die the effects fade
// over the days their block gives, on the in-world clock, and then the facts
// are retired. Settled by code at the start of each turn
// (src/lib/dm/regional-marks.ts), with no model call.
//
// The facts are the GM's until the party stands in the region, when they
// become the party's: they can see the springs running hot. Away from the
// region they are kept out of the prompt altogether, so a table whose
// villain marks a far valley pays nothing for it until it goes there.
//
// Pure: the plan for one settling, and the region test.

export type RegionalHolder = {
  npcId: string;
  name: string;
  place: string;
  dead: boolean;
  regional: RegionalEffects;
};

export type RegionalMark = {
  id: string;
  npcId: string;
  place: string;
  effects: string[];
  factIds: string[];
  // The in-world instant the fading ends; null while the creature lives.
  fadesAt: number | null;
  // The party has stood in the region: its facts are theirs.
  seen: boolean;
};

export type RegionalPlan = {
  // Holders whose effects become facts now.
  open: RegionalHolder[];
  // Marks whose facts are retired now: the creature is gone from the Cast,
  // moved, its block changed, or the fading is over.
  close: RegionalMark[];
  // Marks whose creature has just died: their fading starts.
  fade: Array<{ mark: RegionalMark; fadeDays: string }>;
  // Marks whose creature is up again before the fading ended.
  revive: RegionalMark[];
};

const sameEffects = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((line, index) => line === b[index]);

export function planRegionalMarks(holders: readonly RegionalHolder[], marks: readonly RegionalMark[], now: number): RegionalPlan {
  const plan: RegionalPlan = { open: [], close: [], fade: [], revive: [] };
  const byNpc = new Map(holders.map((holder) => [holder.npcId, holder]));
  const kept = new Set<string>();
  for (const mark of marks) {
    const holder = byNpc.get(mark.npcId);
    const changed = !holder || textKey(holder.place) !== textKey(mark.place) || !sameEffects(holder.regional.effects, mark.effects);
    if (changed) {
      plan.close.push(mark);
      continue;
    }
    kept.add(mark.npcId);
    if (mark.fadesAt !== null && now >= mark.fadesAt) {
      // Faded out, unless the creature is somehow up again, when it marks
      // the land afresh below.
      plan.close.push(mark);
      kept.delete(mark.npcId);
      continue;
    }
    if (holder.dead && mark.fadesAt === null) {
      plan.fade.push({ mark, fadeDays: holder.regional.fadeDays });
    } else if (!holder.dead && mark.fadesAt !== null) {
      plan.revive.push(mark);
    }
  }
  for (const holder of holders) {
    if (!holder.dead && !kept.has(holder.npcId)) {
      plan.open.push(holder);
    }
  }
  return plan;
}

// Whether the party, standing at the place whose chain of bigger places is
// `here` (the place first), is in the region a creature living at `place`
// marks: at the place, inside it, or anywhere in the bigger place it is part
// of. A lair's effects reach the land around it, which is the place its lair
// is filed under (issue 548's "part of").
export function standsIn(place: string, here: readonly string[], parentOf: (name: string) => string | null): boolean {
  if (!here.length || !place.trim()) {
    return false;
  }
  const chain = new Set(here.map(textKey));
  const parent = parentOf(place);
  return chain.has(textKey(place)) || (parent !== null && parent.trim() !== "" && chain.has(textKey(parent)));
}

// The fact one effect is, as the table may read it once it is seen. The
// creature behind it is not named: the party learns the cause by playing.
export function regionalFactText(effect: string, fading: boolean): string {
  return fading ? `${effect} (fading now)` : effect;
}
