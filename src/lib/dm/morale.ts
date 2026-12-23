// Morale, run by the engine (issue 1501, step 1). The damage code calls in
// here after a blow has landed on an enemy: the rules say whether the blow
// tests the side's nerve (src/lib/dm/morale-logic.ts), each survivor's
// Wisdom save is rolled here as every enemy save is (forced-save.ts), and a
// creature that fails is marked broken on its own row.
//
// The model is asked nothing and offered nothing new. It reads what
// happened in the result of the call that dealt the damage, one word on the
// creature's line of the fight state afterwards, and a refusal if it swings
// with a creature that broke.
//
// Imported by enemy-damage, so it must not import encounter-tools or the
// tools that end a fight; the turn a broken creature takes when nobody
// plays it is src/lib/dm/morale-turn.ts.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getEncounter, getEnemy, listEnemies, setEnemyBroken, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { normalizeCreatureType } from "@/lib/bestiary/creature-type";
import { sideOf, standingOn } from "@/lib/dm/combatant";
import { immuneToCondition } from "@/lib/dm/damage-logic";
import { rollEnemySave } from "@/lib/dm/forced-save";
import { isDefeated } from "@/lib/dm/knockout";
import { moraleReport, moraleTest, sideBroken, type MoraleCreature } from "@/lib/dm/morale-logic";
import { rallyLeader } from "@/lib/dm/rally-logic";
import { saveSaid } from "@/lib/roll-parts";
import { serverEnv } from "@/lib/server-env";
import { isConditionNamed } from "@/lib/srd/feature-names";
import type { ToolError } from "@/lib/dm/tool-errors";

// ENEMY_MORALE=steady: nobody's nerve is tested, as before this rule. For
// the test harnesses, which queue their dice in the order the engine throws
// them and script what each enemy does next: a save rolled whenever a leader
// falls or half a side is down would take faces meant for other rolls, and a
// goblin that ran would not make the attack a suite waits for. A suite about
// morale leaves it unset. Not a table's setting: morale is how fights work.
export function moraleOn(): boolean {
  return serverEnv("ENEMY_MORALE") !== "steady";
}

const asCreature = (enemy: EncounterEnemy): MoraleCreature => ({
  id: enemy.id,
  name: enemy.displayName,
  cr: enemy.cr,
  currentHp: enemy.currentHp,
  maxHp: enemy.maxHp,
  standing: !isDefeated(enemy),
  broken: enemy.broken === true,
  kind: normalizeCreatureType(enemy.stats.type),
  intelligence: enemy.stats.abilities?.int ?? null,
  fearless: immuneToCondition(enemy, "frightened"),
  asleep: enemy.conditions.some((entry) => isConditionNamed(entry, "unconscious")),
});

// The side whose nerve is tested together: every enemy row fighting against
// the party, fallen ones included. Not the ones fighting for the party (a
// creature it dominates, an NPC at its side), and not a mount its rider
// steers, which has no turn and no will of its own in the fight.
export function moraleSide(encounter: Pick<Encounter, "id" | "sides">): EncounterEnemy[] {
  return listEnemies(encounter.id).filter((enemy) => !enemy.ledBy && sideOf(encounter, "enemy", enemy.id, enemy) === "foe");
}

// After a blow has landed on `struck` (each creature as it stood before): the
// saves it forces, rolled and kept, and the sentence the damage call's result
// carries. Null when the blow tested nobody. An area hands in everyone it
// caught once it has landed on them all (applyEnemyDamage holdMorale):
// tested creature by creature, a fireball rolled the nerve of goblins it was
// about to kill, and told the GM they held and fought on.
export function moraleAfterBlow(campaign: Campaign, turn: DmTurn, encounter: Encounter, struck: readonly EncounterEnemy[]): string | null {
  if (!moraleOn() || !struck.length) {
    return null;
  }
  const rows = moraleSide(encounter);
  const test = moraleTest(rows.map(asCreature), struck.map((before) => ({ id: before.id, hpBefore: before.currentHp, stoodBefore: !isDefeated(before) })));
  if (!test) {
    return null;
  }
  const rolled = test.rollers.flatMap((id) => {
    const enemy = rows.find((row) => row.id === id);
    if (!enemy) {
      return [];
    }
    // A save like any other (forced-save.ts): its conditions, a spell on its
    // saves, its roll row for the GM. A legendary creature spends a
    // Legendary Resistance to hold, as a GM running it would.
    const save = rollEnemySave(campaign.id, enemy, "wis", test.dc, { resist: true, record: { turn, save: saveSaid("morale") } });
    if (!save.success) {
      setEnemyBroken(enemy.id, true);
    }
    return [{ name: enemy.displayName, total: save.total, broke: !save.success }];
  });
  // Read again: the leader may be one of those who just rolled. One asleep
  // calls nobody back, so it is not named.
  const side = moraleSide(encounter).map(asCreature);
  const leaderId = rallyLeader(side);
  const rallier = side.find((creature) => creature.id === leaderId && !creature.asleep);
  return moraleReport(test, rolled, everyFoeBroken(encounter), rallier?.name ?? null);
}

// Whether every enemy still standing against the party has broken. Not while
// a character fights beside them (a companion turned on the party): it has no
// nerve the engine tests, and the GM was told to end a fight it was still in.
export function everyFoeBroken(encounter: Encounter): boolean {
  return !standingOn(encounter.campaignId, encounter, "foe").some((foe) => foe.kind === "sheet") && sideBroken(moraleSide(encounter).map(asCreature));
}

// Whether a creature runs for its broken nerve. One a spell has since turned
// to the party's side does as its new master bids: it was refused every
// attack ordered of it, and ran from its own allies' enemies.
export function nerveBroken(encounter: Pick<Encounter, "id" | "sides"> | null, enemy: EncounterEnemy): boolean {
  return enemy.broken === true && Boolean(encounter) && sideOf(encounter!, "enemy", enemy.id, enemy) === "foe";
}

// The refusal of an attack, a spell or an ability by a creature whose nerve
// broke: it runs or yields. The AI's calls only: a person running the table
// keeps a free hand at the console, as with every rule the engine holds the
// model to (src/lib/dm/ai-boundary.ts).
export function brokenRefusal(enemy: Pick<EncounterEnemy, "id" | "displayName" | "status">, turn: Pick<DmTurn, "actor">, act: string): ToolError | null {
  const row = turn.actor === "ai" && enemy.status === "alive" ? getEnemy(enemy.id) : null;
  if (!row || !nerveBroken(getEncounter(row.encounterId), row)) {
    return null;
  }
  return {
    error: `${enemy.displayName} is broken: its nerve failed, so it makes no ${act}. It runs (take_action dash or disengage, move_token away, enemy_flees to leave the fight) or yields.`,
    refused: "rules",
  };
}
