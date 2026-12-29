// Legendary actions at the moment they may be taken: the end of a hero's turn.
//
// The rule stood in the prompt and the tool was in the kit, and in a five-act
// run no boss ever spent one: nothing said, at the moment, that the moment had
// come (arc run 2026-12-28, G09). So the pass that ends a hero's turn opens an
// offer, the GM reads it in end_turn's result and in GAME STATE, and what the
// GM leaves the server spends as the GM's turn closes: one attack, as a plain
// player of the monster would. At a person's table their Hand holds the cards
// at the same moment (enemy-actions-view.ts), and the server plays only when
// asked to ("play the rest for me").

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter, listEnemies, saveEncounter, turnKey, type Encounter, type EncounterEnemy, type OrderEntry } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { hiddenNow } from "@/lib/dm/board-hidden";
import { canEnemyAct, enemyActedThisRound } from "@/lib/dm/can-act";
import { otherSide } from "@/lib/dm/combat-sides-logic";
import { resolveCombatant, sideOf, standingOn, type Combatant } from "@/lib/dm/combatant";
import { handleEnemyAttack } from "@/lib/dm/enemy-attack";
import { settleFinding } from "@/lib/dm/enemy-found";
import { freshPool, legendaryMomentKey, legendaryProfile, legendaryPurchase, type LegendaryAction, type LegendaryProfile } from "@/lib/dm/legendary-logic";
import { closeLegendaryPurchase, refundLegendaryPurchase } from "@/lib/dm/legendary-purchase";
import { handleLegendaryAction } from "@/lib/dm/legendary-tools";
import { attackLine, tableName } from "@/lib/dm/turn-lines-logic";
import { rankFoes } from "@/lib/dm/wits-turn";

// The line's opening in the log, translated there (MessageParts.tsx).
export const LEGENDARY_NOTE = "Legendary action:";

// The option the server takes for a creature: its cheapest that is an attack,
// with what it can pay.
function plainOption(enemy: EncounterEnemy, profile: LegendaryProfile, left: number): { action: LegendaryAction; attack: string } | null {
  return profile.actions
    .filter((action) => action.cost <= left)
    .sort((a, b) => a.cost - b.cost)
    .flatMap((action) => {
      const bought = legendaryPurchase(enemy.stats, action);
      return bought.kind === "attack" ? [{ action, attack: bought.attack.name }] : [];
    })[0] ?? null;
}

function leftOf(encounter: Encounter, enemy: EncounterEnemy, profile: LegendaryProfile): number {
  const offer = encounter.legendary.offer;
  const spare = offer?.ids.includes(enemy.id) && !enemyActedThisRound(encounter, enemy.id) ? offer.spare?.[enemy.id] : undefined;
  return spare ?? (encounter.legendary.pools[enemy.id] ?? freshPool(profile)).actions;
}

// Called by the pointer's move (encounter-tools.ts advancePointer) before the
// turns it begins give the actions back: who may answer the hero's turn now
// ending. `next`: the creatures whose own turns this pass hands out, which
// spend what the round now over left them. The caller saves the encounter.
export function openLegendaryOffer(encounter: Encounter, enemies: Iterable<EncounterEnemy>, leaving: OrderEntry | undefined, next: readonly string[]): void {
  const before = encounter.legendary.offer;
  delete encounter.legendary.offer;
  if (leaving?.kind !== "pc") {
    return;
  }
  const { opportunities } = encounter.legendary;
  const key = legendaryMomentKey(turnKey(encounter), encounter.round, encounter.legendary);
  // One the GM already spent for this very turn's end, before ending it. One
  // spent on the offer of the turn before is another end's.
  const spent = new Set(opportunities?.key === key ? opportunities.ids.filter((id) => !before?.used?.includes(id)) : []);
  const ids: string[] = [];
  const spare: Record<string, number> = {};
  for (const enemy of enemies) {
    const profile = enemy.status === "alive" && !spent.has(enemy.id) ? legendaryProfile(enemy.stats) : null;
    if (!profile?.actions.length || !canEnemyAct({ enemy, encounter, kind: "legendary" }).ok) {
      continue;
    }
    const left = (encounter.legendary.pools[enemy.id] ?? freshPool(profile)).actions;
    if (!profile.actions.some((action) => action.cost <= left)) {
      continue;
    }
    ids.push(enemy.id);
    if (next.includes(enemy.id)) {
      spare[enemy.id] = left;
    }
  }
  if (ids.length) {
    encounter.legendary.offer = { after: leaving.name, ids, ...(Object.keys(spare).length ? { spare } : {}) };
  }
}

// What the GM reads while an offer is open, or null.
export function legendaryOfferLine(encounter: Encounter): string | null {
  const offer = encounter.legendary.offer;
  if (!offer?.ids.length) {
    return null;
  }
  const lines = listEnemies(encounter.id).flatMap((enemy) => {
    const profile = offer.ids.includes(enemy.id) && enemy.status === "alive" ? legendaryProfile(enemy.stats) : null;
    if (!profile) {
      return [];
    }
    const left = leftOf(encounter, enemy, profile);
    const options = profile.actions.filter((action) => action.cost <= left).map((action) => `${action.name}${action.cost > 1 ? ` (costs ${action.cost})` : ""}`);
    return options.length
      ? [`${enemy.displayName} [enemyId=${enemy.id}] may take ONE legendary action now, as ${offer.after}'s turn ends${offer.spare?.[enemy.id] ? " and before its own" : ""}: legendary_action with ${options.join(", ")} (${left} left).${plainOption(enemy, profile, left) ? " Leave it and the server makes one of its attacks after your narration: never narrate one you left." : ""}`]
      : [];
  });
  return lines.length ? lines.join(" ") : null;
}

// Spends what the GM left of the offer, one attack a creature, and closes it.
// Returns the table's lines. A creature whose options are no attack, or whose
// attack reaches nobody from where it stands, spends nothing and says nothing.
export function spendLegendaryLeft(campaign: Campaign, turn: DmTurn, sheets: CharacterSheet[], sheetsById: Map<string, CharacterSheet>): string[] {
  const encounter = getActiveEncounter(campaign.id);
  const offer = encounter?.legendary.offer;
  if (!encounter || !offer) {
    return [];
  }
  const lines = offer.ids.flatMap((enemyId) => spendOne(campaign, turn, enemyId, sheets, sheetsById) ?? []);
  const live = getActiveEncounter(campaign.id);
  if (live?.legendary.offer) {
    delete live.legendary.offer;
    saveEncounter(live);
  }
  return lines;
}

function spendOne(campaign: Campaign, turn: DmTurn, enemyId: string, sheets: CharacterSheet[], sheetsById: Map<string, CharacterSheet>): string | null {
  // Read fresh: the one before it wrote to the fight, and may have ended it.
  const encounter = getActiveEncounter(campaign.id);
  const enemy = encounter ? listEnemies(encounter.id).find((entry) => entry.id === enemyId) : undefined;
  const profile = enemy?.status === "alive" ? legendaryProfile(enemy.stats) : null;
  const option = encounter && enemy && profile ? plainOption(enemy, profile, leftOf(encounter, enemy, profile)) : null;
  if (!encounter || !enemy || !option) {
    return null;
  }
  const hidden = hiddenNow(encounter.id);
  const foes = standingOn(campaign.id, encounter, otherSide(sideOf(encounter, "enemy", enemy.id, enemy))).flatMap((foe): Combatant[] => {
    if (foe.kind !== "sheet") {
      return foe.side === "foe" && hidden.has(foe.id) ? [] : [foe];
    }
    // A hero its side has not found is not the server's to pick (enemy-found.ts).
    const sheet = settleFinding(campaign, encounter, enemy, foe.sheet).found ? getSheetById(foe.id) : null;
    return sheet ? [{ ...foe, sheet }] : [];
  });
  if (!foes.length) {
    return null;
  }
  const ranked = rankFoes(campaign, getActiveEncounter(campaign.id) ?? encounter, enemy, foes);
  const spent = handleLegendaryAction(campaign, JSON.stringify({ enemyId, action: option.action.name }), turn);
  if (spent.error) {
    return null;
  }
  for (const { id } of ranked) {
    const result = handleEnemyAttack(campaign, turn, JSON.stringify({ enemyId, targetCharacterId: id, attack: option.attack }), sheets, sheetsById, { pickAttack: true, stay: true });
    if (result.error) {
      continue;
    }
    closeLegendaryPurchase(campaign, enemyId);
    const live = getActiveEncounter(campaign.id) ?? encounter;
    return attackLine({
      name: tableName(enemy.displayName, hiddenNow(encounter.id).has(enemyId)),
      target: resolveCombatant(campaign.id, live, id)?.name ?? foes.find((foe) => foe.id === id)?.name ?? "a hero",
      attack: String(result.attack),
      swings: Array.isArray(result.swings) ? (result.swings as Array<Record<string, unknown>>) : [],
      vsAc: result.vsAc,
      fell: Boolean(result.dropped || result.dead || result.down),
      died: result.dead === true,
      note: result.note,
    });
  }
  refundLegendaryPurchase(campaign, enemyId);
  return null;
}
