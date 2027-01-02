import { seatHolds } from "@/lib/dice/held-rolls";
import type { Campaign } from "@/lib/db/campaigns";
import { cannotBeSurprised } from "@/lib/dm/surprise-guard";
import { canSurprise } from "@/lib/dm/genre-b-surprise";
import { getLastFightEndTime, type EncounterEnemy } from "@/lib/db/encounters";
import { recordRoll } from "@/lib/dm/roll-record";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import { d20Expression } from "@/lib/dice";
import { watchfulPassivePerception } from "@/lib/bestiary/enemy-numbers";
import { passiveScore } from "@/lib/dm/check-tools";
import { getClock } from "@/lib/db/clock";
import { pacePerceptionShift } from "@/lib/dm/notice-logic";
import { applyInitiativeRefills } from "@/lib/dm/feature-spends";
import { heldDieWaits, rollExtrasFor, spendRollCarriers } from "@/lib/dm/forced-save";
import { initiativeWaits, rollCharacterD20 } from "@/lib/dm/character-roll";
import { resolveRollExpression, type RollArgs } from "@/lib/dm/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { wordedDmRoll } from "@/lib/dm/roll-card";
import { getRoll, latestRoll, type StoredRoll } from "@/lib/db/rolls";
import { listRecentMessages } from "@/lib/db/messages";
import { addSheetCondition } from "@/lib/dm/action-common";
import { HIDDEN } from "@/lib/dm/combat-actions";
import { isNarration } from "@/lib/dm/ooc-question";
import { READY_FOR_THE_FIGHT } from "@/lib/srd/condition-effects";
import { checkParts, checkSaid, foeCheckParts, initiativeParts, rollDecidesSurprise, rollSkill, saidCheckParts } from "@/lib/roll-parts";

// What happens as a fight opens (SRD 5.1, Combat Step by Step): who is
// surprised, decided by the hiders' Stealth against each opponent's passive
// Perception, and the initiative rolls of every character the server rolls
// for. Split from encounter-tools.ts, which calls it; it must not import
// encounter-tools (the initiative totals go back through a callback).
//
// Inside the GM call that opens the fight, every roll here joins that call's
// turn (issue #915): a creature's Stealth through wordedDmRoll, a character's
// Stealth and initiative through the one door for a roll's record
// (roll-record.ts). No turn is handed in, so a fight opened outside a call
// (a companion turning on the party, encounter-tools.ts startFightAgainst)
// leaves them on none.

// A creature's Stealth: its block's skill, else its Dexterity.
function enemyStealth(enemy: EncounterEnemy): number {
  const skill = enemy.stats.skills?.stealth;
  return typeof skill === "number" && Number.isFinite(skill) ? skill : enemy.stats.dexMod;
}

export type Ambush = { surprisedIds: string[]; lines: string[] };

// The side lying in wait rolls Stealth, each creature once; every opponent
// whose passive Perception is below all of them notices no threat and is
// surprised (a Stealth total that meets the passive score stays hidden, as
// the Hide action reads it). A character with the Alert feat, conscious,
// is never surprised.
export function decideAmbush(
  campaign: Campaign,
  hiders: "enemies" | "party",
  enemies: EncounterEnemy[],
  sheets: CharacterSheet[],
  // Heroes the story has unnoticed as it opens (standingHide's `sure`).
  unseenIds: ReadonlySet<string> = new Set(),
): Ambush {
  const stealth: number[] = [];
  if (hiders === "enemies") {
    for (const enemy of enemies) {
      const outcome = wordedDmRoll(campaign.id, null, "skill_check", foeCheckParts(enemy, { skill: "stealth" }, checkSaid("lie_in_wait")), d20Expression(enemyStealth(enemy)));
      stealth.push(outcome.total);
    }
    const lowest = Math.min(...stealth);
    // A party jumped on a fast march watches with -5 (notice-logic.ts).
    const pace = pacePerceptionShift(getClock(campaign.id).travelPace);
    const surprised = sheets.filter((stale) => {
      const sheet = getSheetById(stale.id) ?? stale;
      if (cannotBeSurprised(sheet, enemies)) {
        return false;
      }
      const passive = passiveScore(campaign, sheet, "perception") + pace;
      // Only the hiders that can surprise this one count: Anticipate
      // Violence and Scent the Wind (src/lib/dm/genre-b-surprise.ts).
      const counted = stealth.filter((_, index) => canSurprise(sheet, enemies[index]));
      if (counted.length < stealth.length) {
        return counted.length > 0 && Math.min(...counted) >= passive;
      }
      return lowest >= passive;
    });
    return {
      surprisedIds: surprised.map((sheet) => sheet.id),
      lines: [
        `The enemies' Stealth: ${stealth.join(", ")}${pace ? " (the party marches at a fast pace: -5 to passive Perception)" : ""}.`,
        surprised.length
          ? `${surprised.map((sheet) => sheet.name).join(", ")} ${surprised.length === 1 ? "notices" : "notice"} nothing and ${surprised.length === 1 ? "is" : "are"} surprised.`
          : "Everyone in the party notices the ambush in time.",
      ],
    };
  }
  // The Stealth that stays hidden from every one of them: a held die is
  // added only to a roll it lifts to that (forced-save.ts heldDieWaits).
  const unseen = enemies.length ? Math.max(...enemies.map((enemy) => watchfulPassivePerception(enemy.stats))) : null;
  const reused: string[] = [];
  const earlier: string[] = [];
  for (const stale of sheets) {
    const sheet = getSheetById(stale.id) ?? stale;
    // The Stealth check the GM already asked of them in this same turn is the
    // one that decides the surprise: "I sneak up behind him" was rolled once
    // on the GM's request_roll, and then again here as the fight opened, a
    // second card for the same creep (issue 1109).
    const crept = stealthThisTurn(sheet.id);
    if (crept !== null) {
      stealth.push(crept);
      reused.push(sheet.name);
      continue;
    }
    // And so does the one they crept here on, a turn or two ago. A rogue who
    // beat the camp's passive Perception with a 17 and then loosed was rolled
    // again as the fight opened, and half the time that second roll gave away
    // a sneak the first had won (player report, 2026-12-31).
    const hide = standingHide(campaign, sheet.id, unseenIds.has(sheet.id));
    if (hide && !rollDecidesSurprise(hide)) {
      stealth.push(hide.total);
      earlier.push(sheet.name);
      continue;
    }
    // A character who cannot hide gives the ambush away.
    stealth.push(rollInWait(campaign, sheet, unseen) ?? 0);
  }
  const lowest = stealth.length ? Math.min(...stealth) : 0;
  // A Keen sense sharpens the watch: +5 (statblock.ts watchfulPassivePerception).
  const surprised = enemies.filter((enemy) => lowest >= watchfulPassivePerception(enemy.stats));
  return {
    surprisedIds: surprised.map((enemy) => enemy.id),
    lines: [
      `The party's Stealth: ${stealth.join(", ")}${standsLine(reused, "of this turn")}${standsLine(earlier, "from before the fight")}.`,
      surprised.length
        ? `${surprised.map((enemy) => enemy.displayName).join(", ")} ${surprised.length === 1 ? "is" : "are"} caught unaware and surprised.`
        : "The enemies spot the ambush in time; nobody is surprised.",
    ],
  };
}

// A hero's Stealth as the fight opens, against the sharpest watch there, or
// null for one who cannot hide.
function rollInWait(campaign: Campaign, sheet: CharacterSheet, unseen: number | null): number | null {
  const waits = heldDieWaits(sheet, unseen);
  const resolved = resolveRollExpression(
    { kind: "skill_check", skill: "stealth", characterId: sheet.id } as RollArgs,
    sheet,
    { ...rollExtrasFor(campaign, sheet, "skill_check"), keepHeldDie: waits },
  );
  if ("error" in resolved || "autoFail" in resolved) {
    return null;
  }
  spendRollCarriers(campaign.id, sheet.id, resolved.spendInspiration);
  // Filed as the ambush's own (`purpose`), so a call run again does not
  // take it for the GM's earlier ask (stealthThisTurn below), and said in
  // fields: "stealth, lying in wait", in the reader's language.
  const parts = saidCheckParts({ ...(resolved.parts ?? checkParts({ skill: "stealth" })), purpose: "surprise" }, checkSaid("lie_in_wait"), null);
  // The player's own Stealth (src/lib/dm/character-roll.ts): a seat on
  // physical dice rolls it before the surprise is decided, as it then
  // rolls its initiative.
  const outcome = rollCharacterD20(campaign, sheet, {
    kind: "skill_check",
    expression: resolved.expression,
    parts,
    dc: unseen,
    settleHeldDie: waits,
  });
  // Their own dice, through the door above: entered at the table, they
  // are on record and sent as theirs.
  recordRoll({
    campaignId: campaign.id,
    characterId: sheet.id,
    requestedBy: "dm",
    kind: "skill_check",
    parts,
    result: outcome,
  });
  return outcome.total;
}

// The heroes who are hiding as a fight opens: the story has them unnoticed,
// or they rolled Stealth this turn or a turn or two ago and did nothing since.
export function heroesInHiding(campaign: Campaign, heroes: CharacterSheet[], unseenIds: ReadonlySet<string>): CharacterSheet[] {
  return heroes.filter((sheet) => sheet.currentHp > 0 && (unseenIds.has(sheet.id) || stealthThisTurn(sheet.id) !== null || standingHide(campaign, sheet.id) !== null));
}

// Stealth for each of these heroes, whom the story has unnoticed, where no
// roll of theirs stands for it. carryHides reads it back once the board is set.
export function rollUnseen(campaign: Campaign, heroes: CharacterSheet[], foes: EncounterEnemy[]): void {
  const sharpest = foes.length ? Math.max(...foes.map((enemy) => watchfulPassivePerception(enemy.stats))) : null;
  for (const stale of heroes) {
    const sheet = getSheetById(stale.id) ?? stale;
    const hide = standingHide(campaign, sheet.id, true);
    if (sheet.currentHp > 0 && (!hide || rollDecidesSurprise(hide))) {
      rollInWait(campaign, sheet, sharpest);
    }
  }
}

const standsLine = (names: string[], when: string) => (names.length ? ` (${names.join(" and ")}'s Stealth check ${when} stands: it was not rolled again)` : "");

// The total of the Stealth check this character already made in the GM call's
// own turn, on a request_roll: the newest one, or null. Read from the turn
// the running call belongs to (held-call.ts), so a fight a person opens at
// the console, on no turn, rolls as before. The ambush's own roll is not one
// of these: a call run again after a player's dice landed finds its own
// rolls by their place, not here.
function stealthThisTurn(characterId: string): number | null {
  const turn = globalThis.__odmHeldCallTurn?.() ?? null;
  for (const id of [...(turn?.rollIds ?? [])].reverse()) {
    const roll = getRoll(id);
    if (roll && roll.characterId === characterId && roll.kind === "skill_check" && rollSkill(roll, ["stealth"]) && !rollDecidesSurprise(roll)) {
      return roll.total;
    }
  }
  return null;
}

// Initiative for every character whose dice the server rolls (a player who
// holds their own rolls is left to request_roll), rolled as request_roll
// would roll it: effects, Alert, Feral Instinct, the dice card, and the
// uses a roll of initiative gives back. `record` files each total with the
// fight and returns its note.
export function rollOpeningInitiative(
  campaign: Campaign,
  sheets: CharacterSheet[],
  heldUserIds: Set<string>,
  record: (characterId: string, total: number) => string | null,
): { rolled: string[]; waiting: CharacterSheet[]; note: string | null } {
  const rolled: string[] = [];
  const waiting: CharacterSheet[] = [];
  let note: string | null = null;
  for (const stale of sheets) {
    const sheet = getSheetById(stale.id) ?? stale;
    // One whose initiative would wait on what they hold (Lucky, Bardic
    // Inspiration: WAVE1 R4) is asked through request_roll with the rest the
    // opening leaves out (initiative-ask.ts), so the fight opens and their
    // card waits in it as a real-dice seat's does.
    if (seatHolds(heldUserIds, sheet.userId, "initiative") || sheet.deathSaves?.dead || initiativeWaits(campaign, sheet)) {
      waiting.push(sheet);
      continue;
    }
    const resolved = resolveRollExpression(
      { kind: "initiative", characterId: sheet.id } as RollArgs,
      sheet,
      rollExtrasFor(campaign, sheet, "initiative"),
    );
    if ("error" in resolved || "autoFail" in resolved) {
      waiting.push(sheet);
      continue;
    }
    spendRollCarriers(campaign.id, sheet.id, resolved.spendInspiration);
    // Thrown by the server, and still the player's to answer with what they
    // hold (Lucky, Bardic Inspiration: WAVE1 R4) before the order locks.
    // Its words are initiative's own, in fields (src/lib/roll-parts.ts), as
    // the resolver says them of the roll it built.
    const parts = initiativeParts();
    const outcome = rollCharacterD20(campaign, sheet, { kind: "initiative", expression: resolved.expression, parts, mayWait: false });
    const roll = recordRoll({
      campaignId: campaign.id,
      characterId: sheet.id,
      requestedBy: "dm",
      kind: "initiative",
      parts,
      result: outcome,
    });
    note = record(sheet.id, roll.total) ?? note;
    applyInitiativeRefills(campaign, sheet.id);
    rolled.push(`${sheet.name} ${roll.total}`);
  }
  return { rolled, waiting, note };
}

// ---- what a hero did before the fight ----

// How old a Stealth check from before the fight may be and still be the hide
// the hero is in: no more than this many narrations back.
const HIDE_NARRATIONS = 2;
// And when the story itself still has them unnoticed: a scene's worth, so a
// Stealth check from another place is not taken for this one's.
const SURE_NARRATIONS = 8;

// The Stealth check this character is still hiding on as a fight opens, or
// null: their latest roll of any kind, made since the last fight and at most
// HIDE_NARRATIONS narrations ago. One who rolled anything since has moved on
// from the hiding place, unless the story says they are still in it (`sure`):
// then a look about, or a longer wait in the grass, does not undo the sneak.
function standingHide(campaign: Campaign, characterId: string, sure = false): StoredRoll | null {
  const isStealth = (roll: StoredRoll) => roll.kind === "skill_check" && Boolean(rollSkill(roll, ["stealth"]));
  const last = latestRoll(campaign.id, 80, (roll) => roll.characterId === characterId && (!sure || isStealth(roll)));
  if (!last || !isStealth(last)) {
    return null;
  }
  const rolledAt = Date.parse(last.createdAt);
  // A Stealth check of an earlier fight (a contest with a foe, the Hide
  // action) is that fight's, not a hiding place taken since.
  if (rolledAt <= (Date.parse(getLastFightEndTime(campaign.id) ?? "") || 0)) {
    return null;
  }
  const since = listRecentMessages(campaign.id, 60).filter((line) => isNarration(line) && Date.parse(line.createdAt) > rolledAt);
  return since.length > (sure ? SURE_NARRATIONS : HIDE_NARRATIONS) ? null : last;
}

// The heroes among these who would open a fight on a hide made before it.
export function stillHiding(campaign: Campaign, heroes: readonly CharacterSheet[]): CharacterSheet[] {
  return heroes.filter((sheet) => standingHide(campaign, sheet.id) !== null);
}

// A hide made before the fight carries into it (arc run F41, F184): Pip hid
// behind the shelves with a Stealth of 17, the fight opened on the next
// turn, and his first shot was rolled as from plain sight, with no advantage
// and no Sneak Attack. Only the Hide action of a fight laid the `hidden`
// state the attack reads. A hero whose latest roll is a Stealth check of
// this scene that beats every foe's passive Perception starts hidden, as the
// Hide action would leave them (combat-actions.ts hide). One the foes
// surprised was not lying hidden.
// Returns a line for each, for the GM.
export function carryHides(campaign: Campaign, foes: EncounterEnemy[], sheets: CharacterSheet[], surprisedIds: readonly string[], unseenIds: ReadonlySet<string> = new Set()): string[] {
  const watchers = foes.filter((enemy) => enemy.status === "alive");
  if (!watchers.length) {
    return [];
  }
  // A Keen sense sharpens the watch: +5 (statblock.ts watchfulPassivePerception).
  const sharpest = Math.max(...watchers.map((enemy) => watchfulPassivePerception(enemy.stats)));
  const lines: string[] = [];
  for (const stale of sheets) {
    const sheet = getSheetById(stale.id) ?? stale;
    if (sheet.currentHp <= 0 || surprisedIds.includes(sheet.id) || sheet.conditions.some((entry) => entry.toLowerCase() === HIDDEN)) {
      continue;
    }
    const last = standingHide(campaign, sheet.id, unseenIds.has(sheet.id));
    if (!last || last.total < sharpest) {
      continue;
    }
    addSheetCondition(campaign, sheet, HIDDEN, { rounds: 10 }, undefined, last.total);
    lines.push(`${sheet.name} starts the fight hidden: their Stealth of ${last.total} from before it beats the foes' passive Perception (${sharpest}). Their first attack has advantage and reveals them; the server applies both.`);
  }
  return lines;
}

// A hero who was ready before the fight began (a shot readied on the door, a
// weapon aimed) rolls initiative with advantage (arc run F141; the condition's
// row in condition-effects.ts says why this and not the Ready action). Laid
// before any initiative is rolled, so the server's roll, a player's own dice
// and a roll the GM asks for later all read it, and their card says so. It
// ends as their first turn starts. Nobody surprised was ready.
// `named`: those the call names. One who took Ready before the fight
// (object-actions.ts readyAction) holds the condition already and is told
// with them. Returns everyone ready as the fight opens.
export function readyForTheFight(campaign: Campaign, named: CharacterSheet[], surprisedIds: readonly string[], party: CharacterSheet[] = named): string[] {
  const ready = new Set<string>();
  const holds = (sheet: CharacterSheet) => sheet.conditions.some((entry) => entry.toLowerCase() === READY_FOR_THE_FIGHT);
  for (const stale of named) {
    const sheet = getSheetById(stale.id) ?? stale;
    if (sheet.currentHp <= 0 || surprisedIds.includes(sheet.id)) {
      continue;
    }
    addSheetCondition(campaign, sheet, READY_FOR_THE_FIGHT, { untilTurnOf: sheet.id }, "ready before the fight began");
    ready.add(sheet.name);
  }
  for (const stale of party) {
    const sheet = getSheetById(stale.id) ?? stale;
    if (!holds(sheet)) {
      continue;
    }
    if (sheet.currentHp <= 0 || surprisedIds.includes(sheet.id)) {
      // Caught off guard after all: the readiness is gone with the surprise.
      const cleared = patchSheet(sheet.id, { conditions: sheet.conditions.filter((entry) => entry.toLowerCase() !== READY_FOR_THE_FIGHT) });
      if (cleared) {
        publishPersisted(campaign.id, "sheet_updated", { sheet: cleared });
      }
      continue;
    }
    ready.add(sheet.name);
  }
  return [...ready];
}
