// NPCs who change sides (the living world, Dec 2026). Each chapter close the
// background goal engine (src/lib/dm/npc-agency.ts) asks every NPC whether
// they still belong where they stand, on dice and code alone. Pure, so
// scripts/test-npc-allegiance.mjs loads it directly; the stemmer is
// server-only, which is why this is apart from npc-logic.ts.
//
// Three reasons to move, in the order they are asked:
//   their faction fell   its power is spent (0): they look for a new home
//   they turn on it      they bear a grudge (-2 or worse) against someone of
//                        their own faction: they break with it
//   it no longer fits    what they want matches another faction's goal and
//                        nothing of their own faction's: they defect
// Each is a d20 against a fixed number, with the NPC's own temper added
// (boldness to break away, drive to chase a better fit), so a timid clerk
// stays put where a bold captain goes. At most MAX_SIDE_CHANGES a pass, so a
// chapter never reshuffles the whole cast.

import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { stems } from "../language/language.ts";
import { textKey, words } from "../language/text-logic.ts";

export type AllegianceFaction = { id: string; name: string; goal: string; blurb: string; tags: string[]; power: number };

export type AllegianceNpc = {
  id: string;
  name: string;
  factionId: string;
  goals: string[];
  relations: Array<{ npcName: string; score: number }>;
  boldness: number;
  drive: number;
};

export type SideChangeReason = "fallen" | "grudge" | "fit";

export type SideChange = {
  npcId: string;
  npcName: string;
  fromId: string;
  fromName: string;
  // "" for nobody: they walked away and serve no one now.
  toId: string;
  toName: string;
  reason: SideChangeReason;
  // Whom the grudge was against, for the fact.
  against?: string;
};

export const MAX_SIDE_CHANGES = 1;
// The d20 targets. A fallen faction loses people easily; a grudge takes a
// bold heart; a better fit takes real drive.
export const FALLEN_DC = 11;
export const GRUDGE_DC = 16;
export const FIT_DC = 17;
// How sour a relation must be before it is a grudge worth leaving over.
export const GRUDGE_SCORE = -2;

function termsOf(text: string, language: TableLanguage): Set<string> {
  const out = new Set<string>();
  for (const word of words(text)) {
    const [stem] = stems(word, language);
    if (stem && word.length > 3) out.add(stem);
  }
  return out;
}

// How many significant words an NPC's goals share with a faction's purpose.
function fitScore(npcTerms: Set<string>, faction: AllegianceFaction, language: TableLanguage): number {
  const factionTerms = termsOf([faction.goal, faction.blurb, ...faction.tags].join(" "), language);
  let shared = 0;
  for (const term of npcTerms) if (factionTerms.has(term)) shared += 1;
  return shared;
}

function bestFit(npcTerms: Set<string>, factions: AllegianceFaction[], exceptId: string, language: TableLanguage): AllegianceFaction | null {
  let best: AllegianceFaction | null = null;
  let bestScore = 0;
  for (const faction of factions) {
    if (faction.id === exceptId || faction.power <= 0) continue;
    const score = fitScore(npcTerms, faction, language);
    if (score > bestScore) {
      best = faction;
      bestScore = score;
    }
  }
  return best;
}

// The side changes of one pass. `d20` is the die (injected, so a test sets
// every roll); it is rolled only for an NPC who has a reason to move.
export function sideChanges(
  npcs: readonly AllegianceNpc[],
  factions: readonly AllegianceFaction[],
  language: TableLanguage,
  d20: () => number,
): SideChange[] {
  const byId = new Map(factions.map((faction) => [faction.id, faction]));
  const list = [...factions];
  const changes: SideChange[] = [];
  for (const npc of npcs) {
    if (changes.length >= MAX_SIDE_CHANGES) break;
    const own = npc.factionId ? byId.get(npc.factionId) ?? null : null;
    const npcTerms = termsOf(npc.goals.join(" "), language);
    const move = (reason: SideChangeReason, to: AllegianceFaction | null, against?: string) =>
      changes.push({
        npcId: npc.id,
        npcName: npc.name,
        fromId: own?.id ?? "",
        fromName: own?.name ?? "",
        toId: to?.id ?? "",
        toName: to?.name ?? "",
        reason,
        ...(against ? { against } : {}),
      });

    if (own && own.power <= 0) {
      if (d20() + npc.boldness >= FALLEN_DC) move("fallen", bestFit(npcTerms, list, own.id, language));
      continue;
    }
    if (own) {
      const comrades = new Set(npcs.filter((other) => other.id !== npc.id && other.factionId === own.id).map((other) => textKey(other.name)));
      const grudge = npc.relations.find((relation) => relation.score <= GRUDGE_SCORE && comrades.has(textKey(relation.npcName)));
      if (grudge) {
        if (d20() + npc.boldness >= GRUDGE_DC) move("grudge", bestFit(npcTerms, list, own.id, language), grudge.npcName);
        continue;
      }
    }
    if (!npcTerms.size) continue;
    const ownFit = own ? fitScore(npcTerms, own, language) : 0;
    const better = bestFit(npcTerms, list, own?.id ?? "", language);
    // Only a real pull: two words in common with another faction and none
    // with their own. An unaligned NPC is drawn the same way.
    if (better && ownFit === 0 && fitScore(npcTerms, better, language) >= 2) {
      if (d20() + npc.drive >= FIT_DC) move("fit", better);
    }
  }
  return changes;
}

// The DM fact for a change: plain words, the faction names as they were.
export function sideChangeFact(change: SideChange): string {
  const to = change.toName ? `joined ${change.toName}` : "serves no faction now";
  switch (change.reason) {
    case "fallen":
      return `With ${change.fromName} broken, ${change.npcName} ${change.toName ? `went over to ${change.toName}` : "walked away from it"}.`;
    case "grudge":
      return `${change.npcName} broke with ${change.fromName} over a quarrel with ${change.against ?? "one of its own"} and ${to}.`;
    case "fit":
      return change.fromName
        ? `${change.npcName} left ${change.fromName} and ${to}, whose aims are closer to their own.`
        : `${change.npcName} ${to}, whose aims are close to their own.`;
  }
}
