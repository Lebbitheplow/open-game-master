// A spell that forces a save, cast on someone the server keeps no sheet for: a
// person of the story, or a creature met on the road. The server rolls it, with
// their own stat block or that of an ordinary person (tracked-opponent.ts),
// behind the screen, and says who failed and what the caster is told. Before
// this the slot was spent and the save was left to the storyteller, who told
// one or did not (arc run 2026-12-28, #9): a guard followed every Suggestion,
// and a Zone of Truth never said whom it held.
//
// Doors: use_spell_slot with onNpc (mutations.ts), cast_at_enemy aimed at a
// person with no fight on (cast-at-enemy.ts), and a feature that makes creatures
// save used out of a fight (counter-saves.ts). Must not import mutations.ts.
import { resolveMonster } from "@/lib/bestiary";
import { creatureTypeOf } from "@/lib/bestiary/creature-type";
import { saveModFor } from "@/lib/bestiary/enemy-numbers";
import type { EnemyStats, SaveAbility } from "@/lib/bestiary/statblock";
import { spellFactsFor, spellMechanicsFor } from "@/lib/content";
import type { Campaign } from "@/lib/db/campaigns";
import { getClock } from "@/lib/db/clock";
import { getDmTurn, type DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter, getEnemy } from "@/lib/db/encounters";
import { getNpcByName } from "@/lib/db/npcs";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { d20Expression, rollExpression } from "@/lib/dice";
import { breakConcentration } from "@/lib/dm/concentration";
import { mergeAdvantage } from "@/lib/dm/condition-logic";
import { rollCharacterCheck } from "@/lib/dm/contest-roll";
import { conditionSaveLean, rollCharacterSave, rollEnemySave } from "@/lib/dm/forced-save";
import { hasTrait } from "@/lib/dm/monster-abilities";
import { metamagicPaid } from "@/lib/dm/mt-srd-metamagic";
import { peopleHere } from "@/lib/dm/people-here";
import { playerLinesSinceDm } from "@/lib/dm/player-lines";
import { recordRoll } from "@/lib/dm/roll-record";
import { contestOpponent, rollContest, type Opponent } from "@/lib/dm/roll-gates";
import { resolveTargetFoe } from "@/lib/dm/sheet-foe";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { lastCastOf, spellDurationRounds } from "@/lib/dm/spell-effects";
import { namesListed, storyRollLine, storySaveRow, type StoryRoll, type StorySave } from "@/lib/dm/story-saves-logic";
import type { ToolError } from "@/lib/dm/tool-errors";
import { ORDINARY_PERSON_BLOCK, trackedOpponent } from "@/lib/dm/tracked-opponent";
import { textKey } from "@/lib/language/text-logic";
import { checkSaid, forcedSaveParts, saveParts, saveSaid, type RollUsed } from "@/lib/roll-parts";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { spellSaveDcFor, type CastingSheet } from "@/lib/srd";
import { castShares } from "@/lib/srd/spell-mechanics";

// The most people one casting over a place rolls for: a crowd is told, not
// thrown one by one.
const MOST_HERE = 6;

type Person = Opponent & { as?: string };

// Who a name is, with the numbers they save with: a combatant, one of the
// party, the tracked person, a creature the bestiary knows, or else an ordinary
// person.
function personNamed(campaign: Campaign, name: string): Person {
  const encounter = getActiveEncounter(campaign.id);
  const foe = encounter ? resolveTargetFoe(campaign.id, encounter, name) : null;
  const fighting = foe ? contestOpponent(campaign, { enemyId: foe.id }) : null;
  if (fighting && !("error" in fighting)) {
    return { ...fighting, own: true };
  }
  const hero = listSheets(campaign.id).find((sheet) => textKey(sheet.name) === textKey(name));
  if (hero) {
    return { name: hero.name, stats: {} as EnemyStats, conditions: hero.conditions, sheetId: hero.id };
  }
  const tracked = trackedOpponent(campaign, name);
  if (tracked) {
    return tracked;
  }
  const known = contestOpponent(campaign, { monster: name });
  if (!("error" in known)) {
    return { ...known, name, own: true };
  }
  const ordinary = resolveMonster(ORDINARY_PERSON_BLOCK, campaign.gameSettings, { userIds: spellAuthorsFor(campaign) });
  return { name, stats: (ordinary?.stats ?? {}) as EnemyStats, conditions: [], as: ORDINARY_PERSON_BLOCK };
}

// One person's save against an effect of a character's, on the GM's side of the
// screen; a companion saves off its own sheet.
export function rollStorySave(
  campaign: Campaign,
  turn: DmTurn | null,
  person: Person,
  against: { ability: SaveAbility; dc: number; from: string | RollUsed; condition?: string; magical?: boolean; disadvantage?: boolean },
): StoryRoll {
  const said = saveSaid("against", against.from);
  const sheet = person.sheetId ? getSheetById(person.sheetId) : null;
  if (sheet) {
    const save = rollCharacterSave(campaign, turn, sheet, against.ability, against.dc, saveSaid("against", against.from, { named: true }), { magical: against.magical !== false });
    return { name: person.name, saved: save.success, total: save.total, dc: against.dc };
  }
  const enemy = person.enemyId ? getEnemy(person.enemyId) : null;
  if (enemy) {
    const save = rollEnemySave(campaign.id, enemy, against.ability, against.dc, {
      magical: against.magical !== false,
      ...(against.disadvantage ? { disadvantage: true } : {}),
      ...(against.condition ? { against: against.condition } : {}),
      record: { ...(turn ? { turn } : {}), save: said },
    });
    return { name: person.name, saved: save.success, total: save.total, dc: against.dc };
  }
  const advantage = mergeAdvantage([
    ...(against.magical !== false && hasTrait(person.stats, "magicResistance") ? ["advantage" as const] : []),
    ...conditionSaveLean(person.stats, against.condition),
    ...(against.disadvantage ? ["disadvantage" as const] : []),
  ]);
  const result = rollExpression(d20Expression(saveModFor(person.stats, against.ability), advantage));
  recordRoll({
    campaignId: campaign.id,
    characterId: null,
    requestedBy: "dm",
    kind: "saving_throw",
    parts: forcedSaveParts(saveParts(against.ability), said, { kind: "enemy", name: person.name }),
    dc: against.dc,
    ...(advantage === "none" ? {} : { advantage }),
    result,
    visibility: "dm",
    turn,
    landing: null,
  });
  return { name: person.name, saved: result.total >= against.dc, total: result.total, dc: against.dc, ...(person.as ? { as: person.as } : {}) };
}

// A feature that makes creatures save, used on people of the story with no
// fight on.
export function rollStorySaves(campaign: Campaign, turnId: string | undefined, names: readonly string[], against: Parameters<typeof rollStorySave>[3]): StoryRoll[] {
  const turn = turnId ? getDmTurn(turnId) : null;
  return names.map((name) => rollStorySave(campaign, turn, personNamed(campaign, name), against));
}

// Whether an earlier casting of the spell still stands, so that naming a
// creature is a use of it and not a second casting: held by concentration, or
// cast within its duration. A card played for it since is a casting of its own.
function castingStands(campaign: Campaign, sheet: CharacterSheet, spell: string, turnId: string): boolean {
  const authors = spellAuthorsFor(campaign);
  const cast = lastCastOf(sheet.id, spell);
  const held = Boolean(sheet.concentratingOn) && textKey(sheet.concentratingOn ?? "") === textKey(spell);
  if (spellFactsFor(spell, authors)?.concentration ? !held : !lasting(campaign, spell, cast?.minute)) {
    return false;
  }
  return cast?.turnId === turnId || !playerLinesSinceDm(campaign.id).some(({ characterId, intent }) => characterId === sheet.id && intent?.card === "spell" && textKey(intent.spell ?? "") === textKey(spell));
}

// Within the spell's duration of the minute it was cast; one that lasts until
// it is dispelled or set off prints no count.
function lasting(campaign: Campaign, spell: string, minute: unknown): boolean {
  if (typeof minute !== "number") {
    return false;
  }
  const rounds = spellDurationRounds(spell, spellAuthorsFor(campaign));
  return rounds === null || getClock(campaign.id).instant - minute < Math.max(1, rounds / 10);
}

export type StoryCast = {
  spell: string;
  row: StorySave;
  ability: SaveAbility | null;
  condition: string | null;
  people: Person[];
  // An earlier casting stands: nothing is paid.
  standing: boolean;
  // The casting lands and asks nothing yet.
  waits: boolean;
  heightened: boolean;
};

// The people a casting reaches and what it asks of them, or null for a spell
// that asks nothing of anybody named. Refused before a slot is spent.
export function storyCastOf(campaign: Campaign, sheet: CharacterSheet, spell: string, onNpc: string, turnId: string, slotLevel?: number): StoryCast | ToolError | null {
  const resolved = spellMechanicsFor({ spell, userIds: spellAuthorsFor(campaign) });
  const name = resolved?.name ?? spell;
  const row = storySaveRow(name);
  const mech = resolved?.mech;
  const ability = row?.save ?? (mech?.resolution === "save" ? mech.save : undefined) ?? null;
  if ((!ability && !row?.contest) || (!onNpc && !row?.everyone)) {
    return null;
  }
  const encounter = getActiveEncounter(campaign.id);
  const tracked = onNpc ? trackedOpponent(campaign, onNpc) : null;
  const names = onNpc ? (tracked ? [onNpc] : namesListed(onNpc)) : [];
  const foes = encounter ? names.flatMap((name) => resolveTargetFoe(campaign.id, encounter, name)?.displayName ?? []) : [];
  if (foes.length && mech?.resolution === "save") {
    return { error: `${foes.join(" and ")} ${foes.length === 1 ? "is" : "are"} in the fight: cast it with cast_at_enemy, and the server rolls the save there. Nothing was spent.`, retry: true };
  }
  // The dead choose nothing and save against nothing: a spell that asks a save
  // takes a creature, and a corpse is an object (SRD 5.1).
  const dead = names.filter((name) => getNpcByName(campaign.id, name)?.state.condition === "dead");
  if (dead.length) {
    return { error: `${dead.join(" and ")} ${dead.length === 1 ? "is" : "are"} dead, and ${name} takes living creatures. Nothing was spent.`, refused: "rules" };
  }
  const people = onNpc ? names.map((name) => personNamed(campaign, name)) : everyoneHere(campaign);
  if (mech?.targetTypes?.length && onNpc) {
    const wrong = people.find((person) => person.own && !mech.targetTypes?.includes(creatureTypeOf(person.stats)));
    if (wrong) {
      return { error: `${name} works on ${mech.targetTypes.join(" or ")} creatures only, and ${wrong.name} is not one (${creatureTypeOf(wrong.stats)}). Nothing was spent.`, refused: "rules" };
    }
  }
  const standing = Boolean(row && onNpc && (row.when === "later" || row.everyone || row.again)) && castingStands(campaign, sheet, name, turnId);
  const level = spellFactsFor(name, spellAuthorsFor(campaign))?.level ?? 0;
  const most = row?.everyone || row?.when === "later" ? Infinity : castShares(mech ?? null, { spellLevel: level, slotLevel: slotLevel ?? null, casterLevel: sheet.level });
  if (people.length > most) {
    return { error: `${name} takes ${most} creature${most === 1 ? "" : "s"} from this casting and ${people.length} were named (${people.map((person) => person.name).join(", ")}): send it again naming ${most === 1 ? "one" : most}. Nothing was spent.`, retry: true };
  }
  return {
    spell: name,
    row: row ?? { when: "cast" },
    ability,
    condition: mech?.condition?.name ?? null,
    people,
    standing,
    waits: row?.when === "later" && !standing,
    heightened: metamagicPaid(sheet).heightened,
  };
}

// The people a casting over a place takes when the call names nobody. In a fight
// where each stands is the board's to say, so the call names them.
function everyoneHere(campaign: Campaign): Person[] {
  return getActiveEncounter(campaign.id) ? [] : peopleHere(campaign.id).filter((person) => person.near).slice(0, MOST_HERE).map(({ npc }) => personNamed(campaign, npc.name));
}

// Whether a spell aimed at somebody outside a fight is the story's to settle:
// one that asks a save and deals no damage. A blow starts a fight, and
// start_encounter is the way there.
export function asksStorySave(campaign: Campaign, spell: string): boolean {
  const mech = spellMechanicsFor({ spell, userIds: spellAuthorsFor(campaign) })?.mech;
  return Boolean(storySaveRow(spell)) || (mech?.resolution === "save" && !mech.dice && !mech.area);
}

// The rolls, once the casting is paid for: what the call's answer adds.
export function rollStoryCast(campaign: Campaign, turnId: string, sheet: CharacterSheet, cast: StoryCast): Record<string, unknown> {
  const { spell, row, ability, condition, people } = cast;
  if (cast.waits) {
    const who = people.map((person) => person.name).join(", ");
    return { onTarget: `${spell} is cast and asks no save yet. ${ability === "wis" && textKey(spell) === "detect thoughts" ? `${who}'s surface thoughts are read. To probe deeper` : `When it touches somebody`}, send use_spell_slot again with this spell and onNpc: no slot is spent and the server rolls.` };
  }
  if (!people.length) {
    return { onTarget: `The server cannot tell who stands in it. For each creature in it, send use_spell_slot again with this spell and onNpc naming them: no slot is spent and the server rolls the ${ability?.toUpperCase()} save.` };
  }
  const turn = getDmTurn(turnId);
  const dc = spellSaveDcFor(sheet as CastingSheet, spell);
  const thrown = row.damage ? rollExpression(row.damage.dice).total : 0;
  const rolls = people.map((person, index): StoryRoll => {
    const roll = row.contest
      ? contested(campaign, turn, sheet, person)
      : rollStorySave(campaign, turn, person, { ability: ability ?? "wis", dc, from: spell, ...(condition ? { condition } : {}), ...(cast.heightened && index === 0 ? { disadvantage: true } : {}) });
    const damage = !row.damage ? 0 : !roll.saved ? thrown : row.damage.half ? Math.floor(thrown / 2) : 0;
    return damage ? { ...roll, damage } : roll;
  });
  const oneUse = row.when === "cast" && !row.everyone && !row.again;
  const ended = rolls.every((roll) => roll.saved) && (row.ends || oneUse) && breakConcentration(campaign, turnId, sheet.id, "nobody is held by it") !== null;
  return {
    saves: rolls.map((roll) => storyRollLine(roll, ability ?? "", row, condition)),
    ...(row.learns ? { casterLearns: row.learns } : {}),
    ...(ended ? { concentrationEnded: `${spell} holds nobody, so ${sheet.name} is no longer concentrating on it.` } : {}),
    onTarget: "The server rolled this. Tell exactly this outcome; no other save is made for it.",
  };
}

// Telekinesis: the caster's spellcasting ability against the creature's
// Strength, each a check of its own.
function contested(campaign: Campaign, turn: DmTurn | null, sheet: CharacterSheet, person: Person): StoryRoll {
  const theirs = rollContest(campaign, turn, person, { ability: "str", roller: sheet });
  const mine = rollCharacterCheck(campaign, sheet, { ability: sheet.spellcasting?.ability ?? "int", dc: theirs.dc }, checkSaid("contest_ability", { named: true }), turn);
  return { name: person.name, saved: mine.total < theirs.dc, total: theirs.total, dc: mine.total, ...(person.as ? { as: person.as } : {}) };
}
