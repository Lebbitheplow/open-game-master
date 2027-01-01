// The traits a stat block prints that give its attacks advantage, judged by
// the server from the fight's own record, and what a claim that names one is
// worth. The server wrote "Ambusher: advantage on attack rolls against any
// creature that has not yet taken a turn in the fight" onto a boss and never
// read it again: the GM claimed the advantage by the trait's name against a
// hero who had just ended his turn, and it was granted (arc run 2026-12-28,
// G179). Pack Tactics is judged beside it (enemy-swing-odds.ts);
// a claim that names any of them is settled by what the server finds.
//
//   unacted    Ambusher (the server's own wording) and Assassinate (SRD 5.1
//              assassin): advantage against a creature with no turn yet
//   surprised  Ambusher (SRD 5.1 doppelganger): advantage against a creature
//              it has surprised
//   crit       Assassinate: "any hit the assassin scores against a surprised
//              creature is a critical hit"
//
// Pure: the fight and the block in, the answer out.

import type { Encounter } from "@/lib/db/encounters";
import type { Advantage } from "@/lib/dice";
import { hasTrait } from "@/lib/dm/monster-abilities";
import { claimedAdvantage, type AdvantageSource } from "@/lib/dm/pc-attack-options";

type Fight = Pick<Encounter, "orderReady" | "order" | "round" | "turnIndex" | "surprisedIds" | "legendary"> & Partial<Pick<Encounter, "turnBudget">>;
type Block = { traits?: string[]; fullTraits?: string[] };

const linesOf = (stats: Block | undefined) => [...(stats?.fullTraits ?? []), ...(stats?.traits ?? [])].map((line) => line.trim());

const ADVANTAGE = /\badvantage on (?:an? |its |all |any )?(?:weapon )?attack rolls?\b[^.]*/i;
const NO_TURN_YET = /\b(?:has|have|had)(?:n['’]t| not)(?: yet)? (?:taken|had) (?:a|its|their) (?:first )?turn\b/i;
const IT_SURPRISED = /\bsurprised\b/i;
const CRIT_ON_SURPRISED = /\bhits?\b[^.]*\bsurprised creature\b[^.]*\bcritical hit\b/i;
const FIRST_STRIKE_NAME = /^(ambusher|assassinate)\b/i;

export type FirstStrike = { name: string; against: "unacted" | "surprised"; crit: boolean };

// The trait of this block that rewards striking first, or null.
export function firstStrikeTrait(stats: Block | undefined): FirstStrike | null {
  for (const line of linesOf(stats)) {
    const gives = ADVANTAGE.exec(line)?.[0];
    const name = /^([^.:(]{2,40}?)\s*(?:\([^)]*\))?\s*[.:]/.exec(line)?.[1]?.trim() ?? line.slice(0, 40);
    // A block that keeps the trait's name and none of its words.
    const bare = !gives && FIRST_STRIKE_NAME.test(line) && line.length <= name.length + 2;
    if (bare || (gives && NO_TURN_YET.test(gives))) {
      return { name, against: "unacted", crit: CRIT_ON_SURPRISED.test(line) };
    }
    if (gives && IT_SURPRISED.test(gives)) {
      return { name, against: "surprised", crit: CRIT_ON_SURPRISED.test(line) };
    }
  }
  return null;
}

// The round a wholly surprised party lost, which its ambushers play after the
// order has opened on round 2 (encounter-tools.ts openAfterAmbush): over for
// this one once its own action of round 2 is in the ledger.
function playsTheAmbush(fight: Fight, attackerId: string): boolean {
  const acted = fight.legendary.acted;
  return fight.round === 2 && Boolean(fight.legendary.ambushed?.length) && !(acted?.round === 2 && acted.ids.includes(attackerId));
}

// Whether the attacker catches this target surprised.
export function catchesSurprised(fight: Fight, attackerId: string, targetId: string): boolean {
  return fight.round <= 1 ? fight.surprisedIds.includes(targetId) : playsTheAmbush(fight, attackerId) && Boolean(fight.legendary.ambushed?.includes(targetId));
}

// Whether this combatant has had no turn in the fight yet. The surprised have
// none until the round they lose is over, as for a hero's own Assassinate
// (genre-a-strikes.ts enemyNotActed).
export function noTurnYet(fight: Fight, attackerId: string, targetId: string): boolean {
  if (!fight.orderReady || catchesSurprised(fight, attackerId, targetId)) {
    return true;
  }
  if (fight.round > 1 || fight.legendary.acted?.ids.includes(targetId)) {
    return false;
  }
  const place = fight.order.findIndex((entry) => (entry.kind === "pc" ? entry.characterId : entry.kind === "enemy" ? entry.enemyId : entry.npcId) === targetId);
  // A pass that has reached the end of the order went by everyone in it.
  const passed = place >= 0 && (Boolean(fight.legendary.rest?.wrap) || place < fight.turnIndex);
  if (passed) {
    // A creature the pointer went by whose turn is still to be played.
    return [...(fight.legendary.due ?? []), ...(fight.legendary.handoff?.enemyIds ?? [])].includes(targetId);
  }
  const budget = fight.turnBudget?.ownerId === targetId ? fight.turnBudget : null;
  // Their first turn is under way.
  return !(place === fight.turnIndex && budget && (budget.actionUsed || budget.bonusUsed || budget.attacksMade > 0));
}

// What the block's own traits give this attack.
export function firstStrike(fight: Fight | null, attacker: { id: string; stats: Block }, target: { id: string; name: string }): { advantage: boolean; crit: boolean; notes: string[] } {
  const trait = fight ? firstStrikeTrait(attacker.stats) : null;
  if (!fight || !trait) {
    return { advantage: false, crit: false, notes: [] };
  }
  const surprised = catchesSurprised(fight, attacker.id, target.id);
  const advantage = trait.against === "surprised" ? surprised : noTurnYet(fight, attacker.id, target.id);
  const crit = trait.crit && surprised;
  return {
    advantage,
    crit,
    notes: advantage
      ? [`${trait.name}: ${target.name} ${surprised ? "is surprised" : "has not taken a turn yet"}, advantage${crit ? ", and a hit is a critical hit" : ""}`]
      : [],
  };
}

// The words by which a claim names one of these, or restates it.
const CLAIMS: Array<{ says: RegExp; pack: boolean }> = [
  { says: /\b(?:ambusher|assassinate)\b/i, pack: false },
  { says: NO_TURN_YET, pack: false },
  { says: /\bpack (?:tactics|hunter)\b/i, pack: true },
];

// A claim that names nothing the server reads gives a creature nothing. Every
// SRD 5.1 source of advantage on its attack is read from the board, the sheets
// and its stat block (enemy-swing-odds.ts), so what is left was the narrator's
// own reason for hitting a hero more often: "the fighter with a crowbar
// standing in the open" rolled two dice at them (arc run 2027-01-01).
export const UNREAD_ADVANTAGE =
  "the advantage claimed was set aside: a creature has it only from what the server reads itself: conditions on either side, sight and hiding, its own traits, Help from another creature. A real circumstance goes on record first: set_condition (restrained, prone, blinded), then attack";

// The AI's advantage claim on a creature's attack (pc-attack-options.ts
// claimedAdvantage), and past it the claim that names a trait the server
// judges itself: it counts for nothing beside the server's own answer, and one
// that does not hold is set aside with the reason said back.
export function creatureClaim(input: {
  requested: Advantage | undefined;
  source: AdvantageSource | undefined;
  reason: string | undefined;
  byAi: boolean;
  attacker: { displayName: string; stats: Block };
  targetName: string;
  // What the server found: the first strike, and an ally beside the target.
  first: boolean;
  pack: boolean;
}): { requested: Advantage; note: string | null } {
  const claim = claimedAdvantage(input);
  if (!input.byAi || claim.requested !== "advantage") {
    return claim;
  }
  const named = CLAIMS.find((entry) => entry.says.test(input.reason ?? ""));
  if (!named) {
    return { requested: "none", note: UNREAD_ADVANTAGE };
  }
  if (named.pack ? input.pack : input.first) {
    return { requested: "none", note: null };
  }
  const trait = named.pack ? (hasTrait(input.attacker.stats, "packTactics") ? "Pack Tactics" : null) : (firstStrikeTrait(input.attacker.stats)?.name ?? null);
  const against = firstStrikeTrait(input.attacker.stats)?.against;
  const why = !trait
    ? `${input.attacker.displayName}'s stat block has no such trait`
    : named.pack
      ? `no ally of ${input.attacker.displayName}, up and able, is within 5 feet of ${input.targetName}`
      : against === "surprised"
        ? `${input.targetName} is not surprised`
        : `${input.targetName} has already taken a turn in this fight`;
  return { requested: "none", note: `the advantage claimed${trait ? ` from ${trait}` : ""} was set aside: ${why}. The server reads a creature's traits itself` };
}
