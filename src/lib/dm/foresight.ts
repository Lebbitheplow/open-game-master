// Watching a fight for Portent or Chronal Shift, Flash of Genius or Favored
// by the Gods. Most of a fight needs no stop, so the player presses a button
// for the fight, or the part of it, where a number or a shift may matter.
// While it is on, the turn holds an attack, a check or a save before the call
// runs, and the player may put a foretold number on that call's d20, or say
// to roll it again if it goes the wrong way, or to add to a save that fails
// (src/lib/dm/chronal-shift.ts). An area's saves are many: the player picks
// whose.
//
// Nothing is paused inside an attack. The held calls run on resume by the same
// code as any other call, with the number armed on the dice
// (src/lib/db/dice-scripts.ts), and it is paid for only if a d20 took it: a
// call the rules refuse, or a roll parked for real dice, costs nothing.

import { armForetold, disarmForetold } from "@/lib/db/dice-scripts";
import type { Campaign } from "@/lib/db/campaigns";
import { createPendingRoll, getPendingRoll, publicPendingRoll, setPendingWatch, type DmTurn, type HeldCall, type WatchChoice, type WatchPower, type WatchRoll } from "@/lib/db/dm-turns";
import { getActiveEncounter, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { spellEngineName, spellMechanicsFor } from "@/lib/content";
import { boardCatch } from "@/lib/dm/area-casting";
import { canHelpSaveNow, canReactNow, canShiftNow, inShiftReach, playerAtTable, stopReaches, type SaveHelp } from "@/lib/dm/chronal-shift";
import { quarryFor } from "@/lib/dm/reaction-triggers";
import { kindOfId, sideOf } from "@/lib/dm/combatant";
import { resolveEnemyRef } from "@/lib/dm/enemy-damage";
import { attackNamed } from "@/lib/dm/enemy-profile";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { zonePlacement } from "@/lib/dm/zone-args";
import { findNamed } from "@/lib/language/text-logic";
import { holdsFeature } from "@/lib/srd/feature-names";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { heroRollTag, type RollTag } from "@/lib/dice-script-logic";
import { rollsCanWait } from "@/lib/dm/after-roll";
import { canWaitOnRoll } from "@/lib/dm/after-roll-logic";
import { afterRollRow, SAVE_HELPS, WATCH_ROWS } from "@/lib/dm/after-roll-table";
import { isFatePower } from "@/lib/dm/fate-turn-logic";
import { spendForetold } from "@/lib/dm/foretold";
import { foretoldLeft } from "@/lib/dm/foretold-logic";
import { getFoe } from "@/lib/dm/sheet-foe";
import { says, WATCH_LINES, type WatchSay } from "@/lib/dm/watch-line";
import { inPlay } from "@/lib/dm/roster";
import { publishPersisted } from "@/lib/events";
import { moreAbout } from "@/lib/dm/foresight-more";
import { attackRiderFoes, foeRoll, holdsCondition, savesAbout, savesSaid, unseen, type About, type Seen } from "@/lib/dm/foresight-saves";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { canTurnFate, inFateReach } from "@/lib/dm/fate-turn";
import type { OpenedStop } from "@/lib/dm/held-call";
import { beforeRollAt, runWithBeforeRoll, tableWatcherFor, type BeforeChoice } from "@/lib/dm/foresight-before";
import { balanceLeft, holdsWatchRow, omenLeft, TABLE_WATCH } from "@/lib/dm/before-roll-logic";
import { canLineageWatchNow, LINEAGE_WATCH, lineageWatchRolls } from "@/lib/dm/lineage-watch";

// The rolls a watch stop offers Convergent Future and Bend Luck on: the ones
// a roll site asks takeFate about.
const FATE_KINDS: readonly RollTag["kind"][] = ["save", "check", "death_save"];
// The watch rows fate-turn.ts takes, in the table's order.
const FATE_WATCH = WATCH_ROWS.flatMap((row) => (isFatePower(row.id) ? [row.id] : []));

// A stop comes before every watched roll, so it cannot ask for long.
export const WATCH_SECONDS = 20;

// Whether the sheet is watching this fight (or, out of one, the table:
// TABLE_WATCH) and could answer a stop: a number left (Portent), Cosmic
// Omen's omen or Restore Balance with a use left (before-roll-logic.ts), or a
// watch row of after-roll-table.ts it holds (Chronal Shift, Flash of Genius,
// Favored by the Gods, Convergent Future, Bend Luck). "A creature that you
// can see": a blinded or unconscious watcher sees nothing to stop. A player
// who has left the table would hold every watched roll for the stop's whole
// time (chronal-shift.ts playerAtTable), and one waiting on the bench is not
// in the fight at all (roster.ts inPlay).
function canWatch(campaignId: string, sheet: CharacterSheet, encounterId: string): boolean {
  return (
    sheet.watchingEncounterId === encounterId &&
    (foretoldLeft(sheet).length > 0 || omenLeft(sheet) !== null || balanceLeft(sheet) || WATCH_ROWS.some((row) => holdsWatchRow(sheet, row.feature))) &&
    sheet.currentHp > 0 &&
    !holdsCondition(sheet, "blinded", "unconscious") &&
    rollsCanWait(sheet) &&
    playerAtTable(campaignId, sheet) &&
    inPlay(campaignId, sheet)
  );
}

function argsOf(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// What a call is about to roll (About, foresight-saves.ts), for the player to
// read and the number to aim at. Null for a call no watch stops.
// `perCreature`: an area, where each creature caught makes its own save and
// the watcher picks whose; otherwise the rolls are one roll of the call's,
// whichever comes first. `rollerWaits`: the roller is a player whose own card
// answers the roll after it lands (after-roll.ts), so a Chronal Shift is
// offered there, not here. `riderSaves`: the saves an enemy's hit may force
// on its target, which only Flash of Genius and Favored by the Gods answer
// here.

// Who an area call catches, before it runs: the creatures it names, else
// (a player's blast laid on the board that names nobody) those standing in
// it, as aoe_damage itself reads them (src/lib/dm/aoe-damage.ts).
function areaCatch(campaign: Campaign, args: Record<string, unknown>, sheets: readonly CharacterSheet[], encounterId: string): { enemies: EncounterEnemy[]; heroes: CharacterSheet[] } {
  const ids = (value: unknown) => (Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []);
  const enemies: EncounterEnemy[] = [];
  const heroes: CharacterSheet[] = [];
  const add = (ref: string) => {
    const enemy = getFoe(ref) ?? resolveEnemyRef(encounterId, ref);
    if (enemy && enemy.status === "alive") {
      if (!enemies.some((entry) => entry.id === enemy.id)) enemies.push(enemy);
      return;
    }
    const hero = sheets.find((sheet) => sheet.id === ref) ?? findNamed(sheets, ref, (sheet) => [sheet.name]);
    if (hero && !heroes.some((entry) => entry.id === hero.id)) heroes.push(hero);
  };
  const named = [...ids(args.enemyIds), ...ids(args.characterIds), ...(typeof args.targets === "string" ? args.targets.split(",").map((part) => part.trim()).filter(Boolean) : [])];
  for (const ref of named) add(ref);
  if (named.length || typeof args.spell !== "string" || typeof args.casterCharacterId !== "string" || args.casterEnemyId) {
    return { enemies, heroes };
  }
  const caster = sheets.find((sheet) => sheet.id === args.casterCharacterId);
  if (!caster) {
    return { enemies, heroes };
  }
  const authors = spellAuthorsFor(campaign);
  const num = (value: unknown) => (typeof value === "number" ? value : typeof value === "string" && value !== "" ? Number(value) : undefined);
  // The creatures aoe_damage will catch on the board (area-casting.ts
  // boardCatch): Ice Storm's and Entangle's as well as Fireball's, never a Web's.
  const caught = boardCatch({
    authors,
    encounterId,
    caster,
    spell: args.spell,
    runsAs: spellEngineName(args.spell, authors),
    slotLevel: num(args.level) ?? null,
    placement: zonePlacement({ atX: num(args.atX), atY: num(args.atY), towardX: num(args.towardX), towardY: num(args.towardY) }),
  })?.caught;
  if (caught && !("error" in caught)) {
    for (const ref of [...caught.enemyIds, ...caught.characterIds]) add(ref);
  }
  return { enemies, heroes };
}

function rollAbout(campaign: Campaign, call: HeldCall, sheets: readonly CharacterSheet[], encounter: Encounter): About | null {
  const encounterId = encounter.id;
  const args = argsOf(call.rawArguments);
  const sheetOf = (id: unknown) => sheets.find((sheet) => sheet.id === id);
  if (call.name === "enemy_attack") {
    const enemy = typeof args.enemyId === "string" ? getFoe(args.enemyId) : null;
    if (!enemy || unseen(enemy)) {
      return null;
    }
    const victim = sheetOf(args.targetCharacterId);
    const target = victim?.name;
    // A hit whose rider forces a save (a spider's poison): the target's save
    // is thrown inside this call, too late for any card.
    // The attack named as enemy_attack itself finds it (enemy-attack.ts).
    const named = typeof args.attack === "string" ? attackNamed(enemy.stats.attacks ?? [], args.attack) : null;
    // A hit on a character holding concentration asks their Constitution
    // save to keep it (concentration.ts), inside the call as well.
    const forcesSave = Boolean(victim?.concentratingOn) || (named ? [named] : (enemy.stats.attacks ?? [])).some((attack) => attack.onHit?.save && attack.onHit.dc);
    return {
      ...(target ? says(WATCH_LINES.attackTarget, { who: enemy.displayName, target }) : says(WATCH_LINES.attack, { who: enemy.displayName })),
      rollerId: enemy.id,
      // A hit it lands is answered on the reaction card (hand-react.ts), so
      // a Chronal Shift never stops here: only Portent's number does.
      rolls: [{ tag: { roller: "enemy", kind: "attack", who: enemy.displayName }, ref: enemy.id, name: enemy.displayName }],
      perCreature: false,
      rollerWaits: true,
      ...(victim && forcesSave && !unseen(victim) ? { riderSaves: [{ tag: { roller: "hero" as const, kind: "save" as const, who: victim.name }, ref: victim.id, name: victim.name }] } : {}),
    };
  }
  if (call.name === "pc_attack") {
    const hero = sheetOf(args.characterId);
    if (!hero || unseen(hero)) {
      return null;
    }
    // The save a hit may force on the creature hit (Stunning Strike, a
    // maneuver) is thrown inside the call: the watcher picks the swing or
    // that save.
    const riders = attackRiderFoes(args, hero).map((foe) => foeRoll(foe, "save"));
    return { ...says(WATCH_LINES.attack, { who: hero.name }), rollerId: hero.id, rolls: [{ tag: { roller: "hero", kind: "attack", who: hero.name }, ref: hero.id, name: hero.name }, ...riders], perCreature: riders.length > 0, rollerWaits: rollsCanWait(hero) };
  }
  if (call.name === "cast_at_player") {
    // An enemy or a hazard forces one character's save, which the server rolls.
    const hero = sheetOf(args.characterId);
    if (!hero || unseen(hero)) {
      return null;
    }
    const source = typeof args.source === "string" && args.source.trim() ? args.source.trim().slice(0, 80) : null;
    return { ...savesSaid([hero.name], source, "heroSaves"), rollerId: hero.id, rolls: [{ tag: { roller: "hero", kind: "save", who: hero.name }, ref: hero.id, name: hero.name }], perCreature: false, rollerWaits: false };
  }
  if (call.name === "cast_at_enemy") {
    // A hero's spell at one creature: the caster's attack roll or the
    // creature's save, whichever the spell asks for. Only the ones in sight.
    // The tool sends its creatures as `targets` (cast-tools.ts); the flat
    // targetEnemyId is the older shape its handler still reads.
    const hero = sheetOf(args.characterId);
    const refs = Array.isArray(args.targets)
      ? args.targets.map((entry: unknown) => (entry && typeof entry === "object" ? (entry as Record<string, unknown>).targetEnemyId : entry))
      : [args.targetEnemyId];
    const enemies: EncounterEnemy[] = [];
    for (const ref of refs) {
      // A creature already down is refused before any roll.
      const enemy = typeof ref === "string" ? getFoe(ref) : null;
      if (enemy && enemy.status === "alive" && !enemies.some((entry) => entry.id === enemy.id)) enemies.push(enemy);
    }
    // A spell that hits without a roll (Magic Missile's darts) throws no d20
    // for a number or a shift to answer, so it never holds the turn.
    const auto = typeof args.spell === "string" ? spellMechanicsFor({ spell: args.spell, userIds: spellAuthorsFor(campaign) })?.mech : null;
    if (!hero || !enemies.length || (auto?.resolution === "auto" && !auto.save)) {
      return null;
    }
    // A cast that names no spell is rare, and stays the English line.
    const named = typeof args.spell === "string" && args.spell.trim() ? args.spell.trim().slice(0, 60) : null;
    const spell = named ?? "a spell";
    const cast = (targets: string) => (named ? says(WATCH_LINES.cast, { who: hero.name, spell: named, targets }) : { line: `${hero.name} is about to cast ${spell} at ${targets}.` });
    if (enemies.length > 1) {
      // Each creature it reaches saves on its own, as in an area: the
      // watcher picks whose save the number answers.
      const rolls = enemies.filter((enemy) => !unseen(enemy)).map((enemy) => foeRoll(enemy, "save"));
      if (!rolls.length) {
        return null;
      }
      return { ...cast(enemies.map((enemy) => enemy.displayName).join(", ")), rollerId: hero.id, rolls, perCreature: true, rollerWaits: false };
    }
    const [enemy] = enemies;
    const rolls: Seen[] = [
      ...(unseen(enemy) ? [] : [foeRoll(enemy, "save")]),
      ...(unseen(hero) ? [] : [{ tag: { roller: "hero" as const, kind: "attack" as const, who: hero.name }, ref: hero.id, name: hero.name }]),
    ];
    if (!rolls.length) {
      return null;
    }
    // A spell attack a player throws waits on their card (throwForChoice);
    // the creature's save does not, so the stop still answers that one.
    return { ...cast(enemy.displayName), rollerId: hero.id, rolls, perCreature: false, rollerWaits: false };
  }
  if (call.name === "aoe_damage") {
    // Each creature caught saves on its own: the watcher picks whose save
    // the number (or the shift) answers, from those they can see.
    const caught = areaCatch(campaign, args, sheets, encounterId);
    const rolls: Seen[] = [
      ...caught.enemies.filter((enemy) => !unseen(enemy)).map((enemy) => foeRoll(enemy, "save")),
      ...caught.heroes.filter((hero) => !unseen(hero)).map((hero) => ({ tag: { roller: "hero" as const, kind: "save" as const, who: hero.name }, ref: hero.id, name: hero.name })),
    ];
    if (!rolls.length) {
      return null;
    }
    const spell = typeof args.spell === "string" && args.spell.trim() ? args.spell.trim().slice(0, 60) : null;
    return { ...savesSaid(rolls.map((roll) => roll.name), spell, "saves"), rollerId: rolls[0].ref, rolls, perCreature: true, rollerWaits: false };
  }
  if (call.name === "request_roll") {
    return requestRollAbout(args, sheets);
  }
  return savesAbout(campaign, encounter, call.name, args, sheets) ?? moreAbout(campaign, encounter, call.name, args, sheets);
}

// A character's check or save the GM asks for (request_roll), in a fight or
// out of one.
function requestRollAbout(args: Record<string, unknown>, sheets: readonly CharacterSheet[]): About | null {
  const hero = sheets.find((sheet) => sheet.id === args.characterId);
  const kind = typeof args.kind === "string" ? args.kind : "";
  // Initiative waits on its roller's card now (after-roll-logic.ts), but no
  // watch stops for it: that is a ruling still to make.
  const tag = hero && canWaitOnRoll(kind) && kind !== "initiative" && (args.visibility ?? "public") === "public" ? heroRollTag(kind, hero.name) : undefined;
  if (!hero || !tag) {
    return null;
  }
  return { ...says(REQUEST_WORDS[kind] ?? WATCH_LINES.rollAbility, { who: hero.name }), rollerId: hero.id, rolls: [{ tag, ref: hero.id, name: hero.name }], perCreature: false, rollerWaits: rollsCanWait(hero) };
}

// A roll the GM asks for, by its kind (after-roll-logic.ts canWaitOnRoll).
const REQUEST_WORDS: Record<string, string> = { saving_throw: WATCH_LINES.rollSave, skill_check: WATCH_LINES.rollSkill, ability_check: WATCH_LINES.rollAbility };

// "Within 30 feet" and "a creature you can see", for Chronal Shift: the
// board's reach and sight (chronal-shift.ts inShiftReach).
function shiftReaches(campaignId: string, wizard: CharacterSheet, roll: Seen, sheets: readonly CharacterSheet[]): boolean {
  const creature = sheets.find((sheet) => sheet.id === roll.ref) ?? getFoe(roll.ref);
  return Boolean(creature) && inShiftReach(campaignId, wizard, creature!);
}

// The character saves a Flash of Genius (an ally's in sight within 30 feet, or
// the artificer's own) or a Favored by the Gods (the sorcerer's own) may
// answer: a player's save, which no card will offer once the call throws it.
function savesHelped(campaignId: string, encounter: Encounter, sheet: CharacterSheet, power: SaveHelp, about: About, sheets: readonly CharacterSheet[]): Seen[] {
  if (about.rollerWaits && !about.riderSaves) {
    return [];
  }
  const side = (ref: string) => sideOf(encounter, kindOfId(encounter.id, ref) ?? "enemy", ref);
  const row = afterRollRow(power);
  return [...(about.rollerWaits ? [] : about.rolls), ...(about.riderSaves ?? [])].filter((roll) => {
    // Flash of Genius answers an ability check as well as a save ("makes an
    // ability check or a saving throw"); Favored by the Gods a save only.
    // A death save is a saving throw.
    const answers = roll.tag.kind === "save" || roll.tag.kind === "death_save" || (row.kinds.includes("check") && roll.tag.kind === "check");
    const saver = roll.tag.roller === "hero" && answers ? sheets.find((entry) => entry.id === roll.ref) : null;
    if (!saver) {
      return false;
    }
    return row.whose === "own" ? saver.id === sheet.id : side(saver.id) === side(sheet.id) && inShiftReach(campaignId, sheet, saver, row.rangeFt);
  });
}

// The creature whose spell or ability a held call is, when the call names one.
export function forcerOfCall(call: Pick<HeldCall, "rawArguments">, encounterId: string | null | undefined): string | null {
  const args = argsOf(call.rawArguments);
  const ref = typeof args.casterEnemyId === "string" ? args.casterEnemyId : typeof args.enemyId === "string" ? args.enemyId : null;
  return ref && encounterId ? (resolveEnemyRef(encounterId, ref)?.id ?? null) : null;
}

// Slayer's Counter (Monster Slayer 15, src/lib/dm/slayers-counter.ts): "A
// reaction attacks your prey when it forces a save on you". Whether a save
// `forcerId` is about to force on this character stops for it: they hold it,
// their player can be asked, their reaction is theirs to take, and the
// creature is the one under their Slayer's Prey. No Watch button is asked of
// them: the stop comes only for their own save from their own prey.
export function slayersCounterStops(campaignId: string, encounter: Encounter, ranger: CharacterSheet, forcerId: string): boolean {
  return holdsFeature(ranger, "slayer's counter") && stopReaches(campaignId, ranger) && canReactNow(campaignId, ranger) && quarryFor(encounter.id, ranger, "slayer's prey") === forcerId;
}

// The watcher for this call and the choices they are offered, or null. A
// wizard holding a number is asked first, then one holding a Chronal Shift
// that reaches a roll a card will not already offer, then an artificer's
// Flash of Genius or a divine soul's Favored by the Gods on a save.
function watcherFor(campaignId: string, encounter: Encounter, about: About, ownCard: boolean, sheets: readonly CharacterSheet[]): { watcher: CharacterSheet; power: WatchPower; choices: WatchChoice[] } | null {
  // A ranger's own save, forced by their prey: Slayer's Counter is asked first,
  // since its attack comes before the roll anyone else would answer.
  for (const roll of about.forcerId ? about.rolls : []) {
    const ranger = roll.tag.roller === "hero" && roll.tag.kind === "save" ? sheets.find((sheet) => sheet.id === roll.ref) : null;
    if (ranger && slayersCounterStops(campaignId, encounter, ranger, about.forcerId!)) {
      return { watcher: ranger, power: "slayers_counter", choices: [{ name: ranger.name, rolls: [{ tag: roll.tag, reverse: "failure" }] }] };
    }
  }
  const side = (ref: string) => sideOf(encounter, kindOfId(encounter.id, ref) ?? "enemy", ref);
  const choicesOf = (rolls: Seen[], reverseFor: (roll: Seen) => WatchRoll["reverse"]): WatchChoice[] => {
    const one = (roll: Seen): WatchRoll => ({ tag: roll.tag, reverse: reverseFor(roll) });
    return about.perCreature ? rolls.map((roll) => ({ name: roll.name, rolls: [one(roll)] })) : [{ name: rolls[0].name, rolls: rolls.map(one) }];
  };
  for (const sheet of sheets) {
    if (!canWatch(campaignId, sheet, encounter.id) || (ownCard && sheet.id === about.rollerId)) {
      continue;
    }
    if (foretoldLeft(sheet).length > 0) {
      return { watcher: sheet, power: "portent", choices: choicesOf(about.rolls, () => "success") };
    }
    // Cosmic Omen and Restore Balance, before the roll as Portent is
    // (foresight-before.ts): an enemy's attack among the rolls they answer.
    const before = beforeRollAt(campaignId, sheet, about, sheets, (ref) => side(ref) === side(sheet.id));
    if (before) {
      return { watcher: sheet, power: before.power, choices: choicesOf(before.rolls, () => "success") };
    }
    // A foe's success is rolled again, an ally's failure; a roll the
    // roller's own card answers once it lands is offered there instead.
    const mine = side(sheet.id);
    const reach = about.rolls.filter(
      (roll) => !(about.rollerWaits && roll.ref === about.rollerId) && !(roll.tag.roller === "enemy" && roll.tag.kind === "attack") && shiftReaches(campaignId, sheet, roll, sheets),
    );
    if (reach.length && canShiftNow(campaignId, sheet)) {
      return { watcher: sheet, power: "chronal_shift", choices: choicesOf(reach, (roll) => (side(roll.ref) === mine ? "failure" : "success")) };
    }
    // Convergent Future and Bend Luck (fate-turn.ts) answer a save or a check
    // the call throws: a foe's success, a friend's failure. An attack roll's
    // hit is the reaction card's, and a roll that waits on its own card is
    // offered there.
    for (const power of FATE_WATCH) {
      const fated = canTurnFate(campaignId, sheet, power)
        ? about.rolls.filter((roll) => {
            const creature = sheets.find((entry) => entry.id === roll.ref) ?? getFoe(roll.ref);
            return !(about.rollerWaits && roll.ref === about.rollerId) && FATE_KINDS.includes(roll.tag.kind) && Boolean(creature) && inFateReach(campaignId, sheet, creature!, power);
          })
        : [];
      if (fated.length) {
        return { watcher: sheet, power, choices: choicesOf(fated, (roll) => (side(roll.ref) === mine ? "failure" : "success")) };
      }
    }
    for (const power of SAVE_HELPS) {
      const saves = canHelpSaveNow(campaignId, sheet, power) ? savesHelped(campaignId, encounter, sheet, power, about, sheets) : [];
      if (saves.length) {
        return { watcher: sheet, power, choices: choicesOf(saves, () => "failure") };
      }
    }
    // Saving Face, Lucky Footwork and Inspired Ingenuity on the holder's own
    // roll, Bountiful Luck on an ally's 1 (lineage-watch.ts): a roll the call
    // throws that no card of the roller's answers, as the save helps above.
    const unanswered = [...(about.rollerWaits ? about.rolls.filter((roll) => roll.ref !== about.rollerId) : about.rolls), ...(about.riderSaves ?? [])];
    for (const power of LINEAGE_WATCH) {
      const rolls = canLineageWatchNow(campaignId, sheet, power) ? lineageWatchRolls(campaignId, sheet, power, unanswered, (ref) => side(ref) === mine, sheets) : [];
      if (rolls.length) {
        return { watcher: sheet, power, choices: choicesOf(rolls, () => "failure") };
      }
    }
  }
  return null;
}

// Whether a watcher could answer what `about` says is about to roll.
export function watchFor(campaignId: string, encounter: Encounter, about: About, ownCard: boolean, sheets: readonly CharacterSheet[]): boolean {
  return watcherFor(campaignId, encounter, about, ownCard, sheets) !== null;
}

// Holds the calls and parks the turn on the watcher's choice, when someone
// watching could answer the first of them. True when it did.
export function parkForWatch(campaign: Campaign, turn: DmTurn, calls: readonly HeldCall[]): boolean {
  const [first] = calls;
  const encounter = first ? getActiveEncounter(campaign.id) : null;
  if (!first) {
    return false;
  }
  if (!encounter) {
    // Out of a fight only an ally's check or save is stopped for, and only
    // by a before-the-roll feature (foresight-before.ts tableWatcherFor).
    const sheets = listSheets(campaign.id);
    const about = first.name === "request_roll" ? requestRollAbout(argsOf(first.rawArguments), sheets) : null;
    const found = about ? tableWatcherFor(campaign.id, about, sheets, (sheet) => canWatch(campaign.id, sheet, TABLE_WATCH)) : null;
    return about && found ? Boolean(openStopFor(campaign, turn.id, calls, found, about.line, about.say)) : false;
  }
  const sheets = listSheets(campaign.id);
  const about = rollAbout(campaign, first, sheets, encounter);
  // A wizard's own check waits on its own card already (invoke-roll.ts); a
  // turn's own end is never held by its own watcher (turn-hold.ts).
  const forcerId = about ? forcerOfCall(first, encounter.id) : null;
  return about ? openWatchStop(campaign, turn.id, calls, forcerId ? { ...about, forcerId } : about, first.name === "request_roll" || first.name === "end_turn", encounter, sheets) !== null : false;
}

// Opens a stop on what `about` says is about to roll, for the first watcher
// who could answer it, with `calls` held behind it; the stop's id, or null
// when nobody could. Also the pointer move's stop (src/lib/dm/turn-hold.ts),
// whose one held call is the move. `ownCard`: the roller is not stopped for
// by their own watch.
export function openWatchStop(
  campaign: Campaign,
  turnId: string,
  calls: readonly HeldCall[],
  about: About,
  ownCard: boolean,
  encounter: Encounter,
  sheets: readonly CharacterSheet[],
): { id: string; watcher: CharacterSheet } | null {
  const found = watcherFor(campaign.id, encounter, about, ownCard, sheets);
  if (!found) {
    return null;
  }
  return { id: openStopFor(campaign, turnId, calls, found, about.line, about.say), watcher: found.watcher };
}

// The stop itself: a card for the watcher holding the calls, let go on its own
// after WATCH_SECONDS. The id of the card.
function openStopFor(
  campaign: Campaign,
  turnId: string,
  calls: readonly HeldCall[],
  found: OpenedStop,
  line: string,
  say?: WatchSay,
): string {
  const about = { line };
  const { watcher, power, choices, hit, asks } = found;
  const pending = createPendingRoll({
    campaignId: campaign.id,
    turnId,
    toolCallId: null,
    userId: watcher.userId,
    characterId: watcher.id,
    kind: "custom",
    detail: about.line,
    expression: "1d20",
    advantage: "none",
    dc: null,
    reason: about.line,
    parkedFor: "watch",
  });
  // A reaction's stop brings its own clock, or none (reaction-stop.ts).
  const deadline = found.deadline === undefined ? new Date(Date.now() + WATCH_SECONDS * 1000).toISOString() : found.deadline;
  // A reaction's stop holds no roll: its choices name none (reaction-stop.ts).
  const [lead, ...also] = choices[0]?.rolls.map((roll) => roll.tag) ?? [];
  const held = setPendingWatch(pending.id, {
    calls: [...calls],
    tag: lead ?? { roller: "enemy", kind: "attack" },
    ...(also.length ? { also } : {}),
    line: about.line,
    ...(say ? { say } : {}),
    face: null,
    ...(deadline ? { deadline } : {}),
    power,
    choices,
    ...(hit ? { hit } : {}),
    ...(asks?.length ? { asks } : {}),
  });
  publishPersisted(campaign.id, "roll_pending", { pendingRoll: publicPendingRoll(held ?? pending) });
  // Past the deadline the roll goes ahead on its own and nothing is spent.
  if (deadline) {
    const timer = setTimeout(() => {
      void import("@/lib/dm/foresight-release").then(({ releaseWatchWhenDue }) => releaseWatchWhenDue(pending.id));
    }, Math.max(0, new Date(deadline).getTime() - Date.now()));
    timer.unref?.();
  }
  return pending.id;
}

const ROLL_WORDS: Partial<Record<RollTag["kind"], string>> = { attack: WATCH_LINES.attackRoll, save: WATCH_LINES.save, check: WATCH_LINES.check };

// The stop before one d20 a held call is about to throw (src/lib/dm/held-call.ts):
// the watched tools are the ones whose rolls reach a roll site, read from the
// roll's own tag (who throws it and what it is), so a tool, an argument shape
// or a server-played turn that rollAbout above has no case for is watched all
// the same. Portent: "any attack roll, saving throw, or ability check made by
// you or a creature that you can see ... before the roll". Null when nobody
// watching can answer it.
// `open`: false only asks whether someone would be stopped for (inside the
// run that is about to be rolled back), true opens the stop.
export function watchStopForRoll(campaign: Campaign, turn: DmTurn, call: HeldCall, tag: RollTag, open = true): string | null {
  const words = ROLL_WORDS[tag.kind];
  const encounter = words ? getActiveEncounter(campaign.id) : null;
  if (!encounter || !words) {
    return words ? tableStopForRoll(campaign, turn, call, tag, words, open) : null;
  }
  const sheets = listSheets(campaign.id);
  // A group's roll names every creature it stands for: the stop is for the
  // one of them the table has.
  const names: readonly string[] = [tag.who ?? []].flat();
  const name = names.find((entry) => findNamed(sheets, entry, (sheet) => [sheet.name]) || resolveEnemyRef(encounter.id, entry));
  if (!name) {
    return null;
  }
  const hero = findNamed(sheets, name, (sheet) => [sheet.name]);
  const foe = hero ? null : (resolveEnemyRef(encounter.id, name) ?? null);
  const creature = hero ?? (foe && foe.status === "alive" ? foe : null);
  if (!creature || unseen(creature)) {
    return null;
  }
  const shown = hero ? hero.name : (foe?.displayName ?? name);
  // A player's own card answers their roll once it lands (after-roll.ts), so
  // only Portent's number is asked here, and never of the roller themselves.
  const rollerWaits = hero ? rollsCanWait(hero) : tag.kind === "attack";
  const forcerId = forcerOfCall(call, encounter.id);
  const about: About = { ...says(words, { who: shown }), rollerId: creature.id, rolls: [{ tag, ref: creature.id, name: shown }], perCreature: false, rollerWaits, ...(forcerId ? { forcerId } : {}) };
  const found = watcherFor(campaign.id, encounter, about, rollerWaits, sheets);
  if (!found) {
    return null;
  }
  return open ? openStopFor(campaign, turn.id, [call], found, about.line, about.say) : found.watcher.id;
}

// Out of a fight: the stop before a character's check or save, for a sheet
// watching the table (TABLE_WATCH). An ally's roll is thrown at once
// otherwise (invoke-roll.ts), so this is where a before-the-roll feature can
// answer it.
function tableStopForRoll(campaign: Campaign, turn: DmTurn, call: HeldCall, tag: RollTag, words: string, open: boolean): string | null {
  if (tag.roller !== "hero" || (tag.kind !== "save" && tag.kind !== "check")) {
    return null;
  }
  const sheets = listSheets(campaign.id);
  const hero = [tag.who ?? []].flat().map((name) => findNamed(sheets, name, (sheet) => [sheet.name])).find(Boolean);
  if (!hero) {
    return null;
  }
  const about: About = { ...says(words, { who: hero.name }), rollerId: hero.id, rolls: [{ tag, ref: hero.id, name: hero.name }], perCreature: false, rollerWaits: rollsCanWait(hero) };
  const found = tableWatcherFor(campaign.id, about, sheets, (sheet) => canWatch(campaign.id, sheet, TABLE_WATCH));
  if (!found) {
    return null;
  }
  return open ? openStopFor(campaign, turn.id, [call], found, about.line, about.say) : found.watcher.id;
}

// Whether anyone at the table is watching this fight at all, or the table
// out of one: read once per held call, so a call nobody watches asks nothing
// of every d20 it throws.
export function anyoneWatching(campaignId: string): boolean {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter) {
    return listSheets(campaignId).some((sheet) => sheet.watchingEncounterId === TABLE_WATCH);
  }
  // A ranger holding Slayer's Counter is asked without a Watch button (slayersCounterStops).
  return listSheets(campaignId).some((sheet) => sheet.watchingEncounterId === encounter.id || holdsFeature(sheet, "slayer's counter"));
}

globalThis.__odmWatchStop = watchStopForRoll;
// A stop made inside a call after its dice began (held-call.ts stopAfterThrow).
globalThis.__odmOpenStop = openStopFor;
globalThis.__odmAnyoneWatching = anyoneWatching;

// Runs one held call with the chosen number armed on its first matching d20,
// and pays for the number if a die took it; or with Cosmic Omen or Restore
// Balance set on it the same way (foresight-before.ts). The line is for the
// model's answer.
export async function runWithForetold<T>(
  campaign: Campaign,
  turnId: string,
  choice: BeforeChoice | null,
  run: () => Promise<T>,
): Promise<{ result: T; portent: string | null }> {
  if (choice?.power) {
    return runWithBeforeRoll(campaign, { ...choice, power: choice.power }, run);
  }
  // Spent some other way since it was chosen (the counter moved, an undo): the
  // die rolls honestly rather than show a number nobody paid for.
  const holder = choice ? getSheetById(choice.watcherId) : null;
  if (!choice || choice.face === null || !holder || !foretoldLeft(holder).includes(choice.face)) {
    return { result: await run(), portent: null };
  }
  armForetold(campaign.id, { face: choice.face, tags: choice.tags });
  let used = false;
  let result: T;
  try {
    result = await run();
  } finally {
    used = disarmForetold(campaign.id);
  }
  if (!used || !spendForetold(campaign, choice.watcherId, choice.face, turnId, choice.line)) {
    return { result, portent: null };
  }
  const name = getSheetById(choice.watcherId)?.name ?? "A wizard";
  return { result, portent: `${name} foretold this roll with Portent: its d20 shows ${choice.face}.` };
}

// The calls after the one a stop holds, held behind it in order: the AI sent
// them in one reply, and they wait for the stop as the first one does.
export function holdBehindStop(pendingId: string, calls: readonly HeldCall[]) {
  const stop = getPendingRoll(pendingId)?.watch;
  if (stop && calls.length) {
    setPendingWatch(pendingId, { ...stop, calls: [...stop.calls, ...calls] });
  }
}
