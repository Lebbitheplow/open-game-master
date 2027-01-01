// Who a feature may move as "a willing creature" (issue 1773).
//
// Telekinetic Movement, Hidden Paths' touch, Crescent Moon's companion,
// Benign Transposition's swap and Misty Wanderer's creature brought along all
// say "a willing creature". Each asked its own part of that or none: the swap
// refused anyone at 0 hit points and took a creature of the other side, the
// companion refused the dead and took either side, and a move left for
// move_token was made with any token the call named, an enemy's too.
//
// The one test, asked by all of them (unwillingBecause): on the spender's side
// as sideOf reads it (party members, their pets, NPC allies, a dominated
// creature while the spell holds it; one only charmed stays on its own side),
// and not dead. At 0 hit points, unconscious or stable is no refusal: pulling
// a downed friend out of danger is what these are for, and the move changes
// the square and nothing else. A dead friend is a body, an object: moving one
// is the GM's narration.
//
// paidMoveRefusal is move_token's side of it: the credit a spend left
// (src/lib/dm/feature-teleport.ts) says whether it moves the spender or
// another creature, and which.
//
// The creature a spend names is a character (targetCharacterId) or one with no
// sheet, an ally the table runs or a dominated creature, by its enemyId
// (targetEnemyId): namedToMove. A foe named there used to be dropped in
// silence, the use paid, and its move then refused.
//
// Called by authored-spend-effects.ts (teleport), ar-ws-lunar-phenomenon.ts
// (companionOf), ar-ws-transposition.ts (planSwap), resource-tools.ts (a
// counter's creature brought along) and map-tools.ts (handleTeleportToken).

import { isPetToken, petRefParts } from "@/lib/battlemap/pet-ref";
import type { BattleToken } from "@/lib/battlemap/types";
import { getBattleMapForEncounter, getTokenByRef, listTokens } from "@/lib/db/battle-maps";
import { getActiveBoard, getActiveEncounter, getEnemy } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { tilesBetween } from "@/lib/dm/attack-spatial";
import { unseenBecause, unseenByConditions, withinFeet, type Looker } from "@/lib/dm/authored-saves";
import { resolveCombatant, sideOf, unknownCombatantRef, type Combatant } from "@/lib/dm/combatant";
import { featureCredits } from "@/lib/dm/feature-teleport";
import { petOfRef } from "@/lib/dm/pet-on-board";
import type { ToolError } from "@/lib/dm/tool-errors";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { authoredSpendFor } from "@/lib/srd/authored-effects";
import { sheetCounter } from "@/lib/srd/class-resources";
import { paidMoveRows } from "@/lib/srd/paid-move-rows";

// Who these features move, said in a refusal.
export function willingWords(spender: Pick<CharacterSheet, "name">): string {
  return `a willing creature other than ${spender.name}: one on their side (a party member, a pet or an ally), down or not, but not dead`;
}

// The creature other than the spender the call names, the refusal of a name
// nobody answers to, or null when it names nobody. The character wins: a call
// that names one may carry the foe it fights beside them.
export function namedToMove(campaignId: string, spender: Pick<CharacterSheet, "id">, args: { targetCharacterId?: string; targetEnemyId?: string }): Combatant | ToolError | null {
  const fight = getActiveEncounter(campaignId);
  if (args.targetCharacterId && args.targetCharacterId !== spender.id) {
    return resolveCombatant(campaignId, fight, args.targetCharacterId) ?? unknownCombatantRef(campaignId, fight, "targetCharacterId", args.targetCharacterId, "Nothing was spent.");
  }
  if (!args.targetEnemyId?.trim()) {
    return null;
  }
  const other = resolveCombatant(campaignId, fight, args.targetEnemyId);
  if (!other) {
    return unknownCombatantRef(campaignId, fight, "targetEnemyId", args.targetEnemyId, "Nothing was spent.");
  }
  return other.id === spender.id ? null : other;
}

// What the call naming no character is told when the feature moves someone:
// an ally with no sheet has an enemyId, and a pet has neither.
export function noSheetToMove(sheet: CharacterSheet, resource: string): string {
  const def = sheetCounter(resource, sheet);
  const does = authoredSpendFor(sheet, def?.displayName ?? resource)?.spend.does;
  const all = does ? [does, ...(does.kind === "variants" ? Object.values(does.options).map((option) => option.does) : [])] : [];
  const takes = (def?.effect.kind === "teleport" && Boolean(def.effect.along || def.effect.swap)) || all.some((one) => one.kind === "teleport" && Boolean(one.touched || one.companionFt));
  if (!takes) {
    return "";
  }
  const pet = all.some((one) => one.kind === "teleport" && one.touched) ? " For a pet, name nobody here, and once the use is spent move its token with move_token." : "";
  return `An ally with no sheet goes in targetEnemyId, by its enemyId.${pet} Nothing was spent.`;
}

// Why the creature `ref` is no willing creature for `spender`, or null. A
// sheet's id, a pet's ref or an enemy row's id.
export function unwillingBecause(campaignId: string, spender: Pick<CharacterSheet, "id" | "name">, kind: "sheet" | "enemy", ref: string): string | null {
  const enemy = kind === "enemy" ? getEnemy(ref) : null;
  const sheet = kind === "sheet" && !petRefParts(ref) ? getSheetById(ref) : null;
  const name = enemy?.displayName ?? sheet?.name ?? petOfRef(ref)?.pet.name ?? "That creature";
  if (enemy ? enemy.status === "dead" : sheet?.deathSaves?.dead) {
    return `${name} is dead: a body is an object, and moving one is the GM's to tell`;
  }
  if (enemy && enemy.status !== "alive") {
    return `${name} is ${enemy.status} and is not here to be moved`;
  }
  const board = getActiveBoard(campaignId);
  if (board && sideOf(board, kind, ref) !== sideOf(board, "sheet", spender.id)) {
    return `${name} is not on ${spender.name}'s side, so is not willing`;
  }
  return null;
}

// Why the feature does not reach that creature from where the two stand, or
// null: its feet, and its "that you can see". Asked by the spend that names
// the creature and by the move of one it did not. On a scene's board as in a
// fight; with no board only the conditions answer for the sight, as every
// "creatures you can see" reads them (allies-in-reach.ts). An ally hides from
// the foes, not from its friends, so hiding does not count.
export function beyondFeature(campaignId: string, spender: CharacterSheet, other: Looker, feature: string, rule: { withinFt?: number; sight?: boolean }): string | null {
  const name = other.displayName ?? other.name ?? "That creature";
  const board = getActiveBoard(campaignId);
  // A scene places whom it places: nobody is measured to a missing token.
  const measured = board && (board.kind !== "scene" || tilesBetween(board.id, spender.id, other.id) !== null) ? board : null;
  if (rule.withinFt && measured && !withinFeet(measured.id, spender.id, other.id, rule.withinFt)) {
    return rule.withinFt <= 5
      ? `${name} is beyond ${spender.name}'s touch (5 feet); ${feature} moves a creature they touch`
      : `${name} is beyond ${rule.withinFt} feet of ${spender.name}; ${feature} moves a creature within ${rule.withinFt} feet`;
  }
  if (!rule.sight) {
    return null;
  }
  const unseen = measured ? unseenBecause(measured.id, spender, other, { hidden: false }) : unseenByConditions(null, spender, other, { hidden: false });
  return unseen ? `${spender.name} cannot see ${name} (${unseen}); ${feature} moves a creature they can see` : null;
}

// Who each of the spender's features that move another creature reaches now,
// by the row's key (src/lib/srd/paid-move-rows.ts): the characters on the
// board who are willing (unwillingBecause) and within the feature's feet and
// sight (beyondFeature), the two answers a spend and a move_token are refused
// by. The Hand aims the feature's card at these and no others
// (src/lib/battlemap/hand-paid-move.ts), so the card and a typed request
// cannot disagree. Empty with no board, or no token of the spender's on it:
// the card is then what it was, and the move is the GM's to make.
//
// Characters, and the creatures on a stat block that fight beside them (an NPC
// ally, one a Dominate spell holds), whom the spend takes by enemyId. One the
// GM keeps off the board is not named. A pet has neither a sheet nor an
// enemyId, so it stays on the typed route (namedToMove, move_token).
export function movableNow(campaignId: string, spender: CharacterSheet): Record<string, string[]> {
  const rows = paidMoveRows(spender);
  const board = rows.length ? getActiveBoard(campaignId) : null;
  const map = board ? getBattleMapForEncounter(board.id) : null;
  if (!map || !getTokenByRef(map.id, spender.id)) {
    return {};
  }
  const others = listTokens(map.id)
    .filter((token) => (token.kind === "pc" && token.refId !== spender.id) || (token.kind === "enemy" && !token.hidden))
    .filter((token) => !unwillingBecause(campaignId, spender, token.kind === "enemy" ? "enemy" : "sheet", token.refId))
    .flatMap((token): Looker[] => {
      const other = token.kind === "enemy" ? getEnemy(token.refId) : getSheetById(token.refId);
      return other ? [other] : [];
    });
  // One that moves its holder alone names nobody: its card picks the square.
  return Object.fromEntries(rows.filter((row) => !row.fight || board?.kind !== "scene").map((row) => [row.key, row.alone ? [] : others.filter((other) => !beyondFeature(campaignId, spender, other, row.key, row)).map((other) => other.id)]));
}

// The table's own furniture (src/lib/battlemap/types.ts): no stat block, no
// side, and nobody to ask. A loose object a feature moves is one of these. A
// pet's figure is an npc token too, and is no furniture: it stands on its
// owner's side.
export const unaskedPiece = (token: Pick<BattleToken, "kind" | "refId">) => token.kind === "prop" || (token.kind === "npc" && !isPetToken(token));

// The creature a token stands for, as a sight check reads it: a pet by its
// own token, with its own conditions.
function creatureOf(token: BattleToken): Looker {
  const pet = petOfRef(token.refId)?.pet;
  return getEnemy(token.refId) ?? getSheetById(token.refId) ?? { id: token.refId, name: token.name, conditions: pet?.conditions ?? [], features: [], race: "" };
}

// Why the move a spend of `feature` paid for cannot be made with this token,
// or null. Asked for the GM's model alone, before the credit is taken: a
// refusal keeps it. The table's own npc and prop pieces are the GM's call.
export function paidMoveRefusal(campaignId: string, spender: CharacterSheet, feature: string, token: BattleToken): string | null {
  const waiting = featureCredits(spender.id, feature);
  if (!waiting.length || unaskedPiece(token)) {
    return null;
  }
  const others = waiting.flatMap((credit) => (credit.moves.who === "other" ? [credit.moves] : []));
  if (token.refId === spender.id) {
    return waiting.some((credit) => credit.moves.who === "spender") ? null : `${feature} does not move ${spender.name}; it moves ${willingWords(spender)}.`;
  }
  if (!others.length) {
    return `${feature} moves only ${spender.name}, who spent it: pass their token.`;
  }
  const kind = token.kind === "enemy" ? "enemy" : "sheet";
  const why = unwillingBecause(campaignId, spender, kind, token.refId);
  if (why) {
    return `${why}. ${feature} moves ${willingWords(spender)}.`;
  }
  if (others.some((moves) => moves.only === token.refId)) {
    return null;
  }
  const open = others.find((moves) => !moves.only);
  if (!open) {
    const named = others.map((moves) => (moves.only ? ((getSheetById(moves.only)?.name ?? getEnemy(moves.only)?.displayName) ?? "the creature it named") : "")).filter(Boolean).join(" or ");
    return `${feature} was spent on ${named}, not on ${token.name}: move that creature's token.`;
  }
  const beyond = beyondFeature(campaignId, spender, creatureOf(token), feature, open);
  return beyond ? `${beyond}.` : null;
}
