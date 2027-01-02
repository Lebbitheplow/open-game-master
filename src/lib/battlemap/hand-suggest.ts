// Suggest in a fight, the Hand's half (issue 1410; the server's half is
// src/lib/dm/suggest.ts). The Hand already knows what can be played: every
// card it deals, the reason a card is held, the creatures a card is offered.
// So a suggestion is not a sentence somebody types. The Hand sends the cards
// that can be played now with the creatures each is offered, the server keeps
// the pairs the engine would take and asks the coach to choose among them,
// and a pick comes back as a card id and a creature id: a card to raise and
// aim, played through the same checks as any card.
//
// Pure; scripts/test-suggest.mjs drives it.
import type { HandCard } from "@/lib/battlemap/hand-core";
import { END_TURN_ID } from "@/lib/battlemap/hand-layout";
import { previewAdvantage } from "@/lib/battlemap/hand-odds";
import { handReady, intentBody, seenChips, type HandAim, type HandIntentBody } from "@/lib/battlemap/hand-play";
import { reactionPicks } from "@/lib/battlemap/hand-react";

// The server's limits (src/lib/dm/suggest-logic.ts), kept here too so the
// Hand never sends a request the route would refuse whole.
const MOVES_MAX = 24;
const TARGETS_MAX = 12;
const DETAIL_MAX = 260;

// The creatures a card may be aimed at, out of everyone in the fight.
export type AimPools<T extends HandAim> = {
  enemies: T[];
  party: T[];
  // The dead of the holder's side, the only creatures some cards take.
  dead: T[];
  // Every creature on a stat block, whichever side it is on: a feature that
  // moves another creature takes an ally of the table's too.
  rows?: T[];
  // Feet from the holder to each creature, where the board measures them.
  feet?: Record<string, number>;
};

// The creatures the aim bar offers a raised card: the living on the other
// side it can see, its own side for a card that helps, the dead for one that
// takes them. One function for the aim bar and for Suggest, so a suggestion
// never names a creature the card would not be offered.
export function cardTargets<T extends HandAim>(card: HandCard, pools: AimPools<T>): T[] {
  if (card.target === "enemy") {
    // A redirect's creature may be friend or foe (hand-react.ts reactionPicks).
    const pickable = card.pickWithin !== undefined || card.pickOf ? [...pools.enemies, ...pools.party] : pools.enemies;
    return seenChips(card, reactionPicks(card, pickable, card.actor ? undefined : pools.feet));
  }
  if (card.target === "ally") {
    // A feature that moves another creature reaches those the server named,
    // never its holder (hand-paid-move.ts): characters, and allies on a stat
    // block.
    if (card.moves) {
      const among = card.moves.among;
      return [...pools.party.filter((target) => target.kind !== "self"), ...(pools.rows ?? [])].filter((target) => among.includes(target.id));
    }
    return card.takesTheDead ? pools.dead : card.othersOnly ? pools.party.filter((target) => target.kind !== "self") : card.eitherSide ? [...pools.party, ...seenChips(card, pools.enemies)] : pools.party;
  }
  return [];
}

// A card worth coaching: one its holder can play now on their own turn. A
// rider goes with an attack, a reaction answers a hit, and another hero's
// card is theirs. End turn is among them: with the action spent and nothing
// left worth playing, it is the suggestion.
export function coachable(card: HandCard): boolean {
  return !card.disabled && card.type !== "rider" && card.cost !== "reaction" && card.intent.card !== "reaction" && !card.actor;
}

const COST_WORDS: Partial<Record<HandCard["cost"], string>> = { action: "action", bonus: "bonus action", free: "free" };

// The card's headline as its face shows it, for the coach to read: what it
// costs, what it rolls, what it has left, and its rule line while there is room.
function detailOf(card: HandCard): string {
  const flat = [COST_WORDS[card.cost] ?? card.cost, card.dice, card.roll, card.resource, card.condition, card.rules]
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("; ");
  return flat.length > DETAIL_MAX ? `${flat.slice(0, DETAIL_MAX - 1).trimEnd()}…` : flat;
}

export type SuggestMove = {
  id: string;
  name: string;
  detail: string;
  intent: HandIntentBody;
  aim: HandCard["target"];
  targets: string[];
  // What the card's face says it does to a creature: hurts, heals, neither.
  effect: "damage" | "heal" | "none";
  // The offered creatures its attack roll meets with advantage, and at a
  // disadvantage, as the aim bar would preview each (hand-odds.ts).
  easy: string[];
  hard: string[];
};

// What the Hand asks about: each card that can be played now, with the
// creatures it is offered. A card that needs a creature and is offered none
// is left out, since nothing could be suggested for it. `conditions` are the
// holder's own, which the roll's advantage reads. End turn goes last and
// always goes, whatever the limit: it is the answer when nothing else is.
export function suggestMoves<T extends HandAim>(cards: HandCard[], pools: AimPools<T>, conditions: string[] = []): SuggestMove[] {
  const moves: SuggestMove[] = [];
  const end = cards.find((card) => card.id === END_TURN_ID && coachable(card));
  for (const card of cards) {
    if (card === end || !coachable(card) || !card.name.trim()) continue;
    const takesCreature = card.target === "enemy" || card.target === "ally";
    const offered = takesCreature ? cardTargets(card, pools).slice(0, TARGETS_MAX) : [];
    if (takesCreature && !offered.length) continue;
    // Only a card that rolls to hit has odds to tell of.
    const rolled = card.toHit !== null && card.target === "enemy" ? offered.map((target) => ({ id: target.id, advantage: previewAdvantage(card, target, conditions).advantage })) : [];
    moves.push({
      id: card.id,
      name: card.name.trim().slice(0, 80),
      detail: detailOf(card),
      intent: intentBody(card, null),
      aim: card.target,
      targets: offered.map((target) => target.id),
      effect: card.heals ? "heal" : card.damage ? "damage" : "none",
      easy: rolled.filter((entry) => entry.advantage === "advantage").map((entry) => entry.id),
      hard: rolled.filter((entry) => entry.advantage === "disadvantage").map((entry) => entry.id),
    });
    if (moves.length >= MOVES_MAX - 1) break;
  }
  if (end) {
    moves.push({ id: end.id, name: end.name.trim().slice(0, 80), detail: "", intent: intentBody(end, null), aim: "none", targets: [], effect: "none", easy: [], hard: [] });
  }
  return moves;
}

export type SuggestPick = { cardId: string; targetId: string | null; why: string };

// A pick as the Hand shows it: the card to raise, the creature to aim it at,
// and whether it can go as it stands. A card that still needs something from
// the player (a square for its area, a creature to summon, a sentence of
// their own) is raised for them to finish instead of being sent. End turn is
// raised too, never sent: it cannot be taken back, it gives up whatever
// movement is left, and its reason may say where to step first.
export type SuggestedCard<T extends HandAim> = { card: HandCard; target: T | null; why: string; ready: boolean };

// The picks still true of the hand as it is now. The fight may have moved
// since they were asked for: a card since spent or a creature since fallen
// takes its pick with it.
export function resolvePicks<T extends HandAim>(picks: SuggestPick[], cards: HandCard[], pools: AimPools<T>): SuggestedCard<T>[] {
  const resolved: SuggestedCard<T>[] = [];
  for (const pick of picks) {
    const card = cards.find((entry) => entry.id === pick.cardId);
    if (!card || !coachable(card)) continue;
    const takesCreature = card.target === "enemy" || card.target === "ally";
    const target = takesCreature ? (cardTargets(card, pools).find((entry) => entry.id === pick.targetId) ?? null) : null;
    if (takesCreature && !target) continue;
    const aim = card.target === "self" ? (pools.party.find((entry) => entry.kind === "self") ?? null) : target;
    resolved.push({ card, target, why: pick.why, ready: card.id !== END_TURN_ID && !card.compose && handReady(card, aim, {}) });
  }
  return resolved;
}

// What a suggested card wears in the hand: its place among the picks (1 is
// the first), the creature it was picked for, and why. A card picked twice,
// for two creatures, is marked once, for the better of the two.
export type SuggestionMark = { rank: number; targetId: string | null; why: string };

export function suggestionMarks<T extends HandAim>(suggested: SuggestedCard<T>[]): Map<string, SuggestionMark> {
  const marks = new Map<string, SuggestionMark>();
  suggested.forEach((entry, index) => {
    if (!marks.has(entry.card.id)) {
      marks.set(entry.card.id, { rank: index + 1, targetId: entry.target?.id ?? null, why: entry.why });
    }
  });
  return marks;
}
