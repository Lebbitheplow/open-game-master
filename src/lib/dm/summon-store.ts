// The creatures spells and features make, as the table keeps them: each one
// a guest companion sheet whose numbers are its SRD stat block, with a
// summon record (src/lib/schemas/summon.ts), a "summoned" condition carrying
// the spell's duration, a token beside its maker and an initiative entry.
// This module spawns them, sends them away (0 hit points, the end of the
// spell, the end of its duration) and turns Conjure Elemental's elemental on
// the party when concentration breaks: the same sheet, moved to the foes'
// side (issue 503).
//
// Database-level only: concentration.ts and pc-damage.ts call into it, so it
// must not import mutations.ts, enemy-damage.ts, map-tools.ts or
// companion-tools.ts (each of them reaches those two).

import { houndsWithoutQuarry } from "@/lib/dm/ar-ws-hound-quarry";
import { wordedCard } from "@/lib/dm/roll-card";
import { initiativeParts, nameTarget, sheetTarget } from "@/lib/roll-parts";
import type { Campaign } from "@/lib/db/campaigns";
import {
  createSheet,
  getSheetById,
  listSheets,
  markSheetAsCompanion,
  patchSheet,
  setSheetSummon,
} from "@/lib/db/sheets";
import { createCompanionUser, deleteCompanionUser } from "@/lib/db/users";
import { getActiveEncounter, saveEncounter, setEncounterAway, type Encounter, type OrderEntry } from "@/lib/db/encounters";
import {
  getBattleMapForEncounter,
  insertToken,
  listStandings, listTokens,
  removeTokenByRef,
  type BattleMap,
} from "@/lib/db/battle-maps";
import { activePublicEncounter } from "@/lib/db/encounter-view";
import { findSpawnTiles } from "@/lib/battlemap/tactics";
import { occupiedTiles } from "@/lib/battlemap/view";
import { characterFootprint, tokenFootprint } from "@/lib/dm/board-reach";
import { nameArrivals } from "@/lib/dm/encounter-logic";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { recordTurnChange } from "@/lib/db/turn-changes";
import { keepNew, keepWithCascade } from "@/lib/db/turn-rows";
import { currentTurnId } from "@/lib/dm/job-control";
import { d20Expression } from "@/lib/dice";
import { createSheetSchema, type CharacterSheet } from "@/lib/schemas/sheet";
import type { SheetSummon } from "@/lib/schemas/summon";
import type { SummonForm } from "@/lib/srd/summon-forms";
import { SUMMONED } from "@/lib/dm/summon-rules";
import { squaresAsked, type SummonPlace } from "@/lib/dm/summon-place";
import { textKey } from "@/lib/language/text-logic";
import { moveToSide } from "@/lib/dm/combat-sides";
import type { ConditionMetaMap } from "@/lib/dm/condition-logic";
import { unseatRidersOf } from "@/lib/dm/mount-link";

const mod = (score: number) => Math.floor((score - 10) / 2);

// The sheet level whose proficiency bonus is the creature's own (SRD 5.1:
// a challenge rating's proficiency bonus), so its saves come out as printed.
function levelForCr(cr: number): number {
  if (cr >= 17) return 17;
  if (cr >= 13) return 13;
  if (cr >= 9) return 9;
  if (cr >= 5) return 5;
  return 1;
}

function publishEncounterState(campaignId: string) {
  publishPersisted(campaignId, "encounter_updated", { encounter: activePublicEncounter(campaignId) });
}

export type SpawnInput = {
  form: SummonForm;
  count: number;
  record: SheetSummon;
  // Rounds the "summoned" condition lasts; null for a creature that stays
  // until it is dismissed or destroyed (Find Steed).
  rounds: number | null;
  slotLevel: number | null;
  // "before": right before its maker (Faithful Hound bites at the start of
  // its caster's turn).
  initiative: "group" | "caster" | "before";
  // Conditions it arrives with (the invisible hound).
  conditions?: string[];
  // Durable Summons.
  tempHp?: number;
  // Overrides a spell writes onto the block (Find Steed's Intelligence 6,
  // Phantom Steed's speed, the Arcane Hand's hit points).
  overrides?: { int?: number; speed?: number; hp?: number; ac?: number; level?: number };
  // The name the caster gives it, instead of its form's.
  name?: string;
  // Where the caster called them to (summon-place.ts); beside the caster
  // when nobody said.
  place?: SummonPlace | null;
};

// Spawns the creatures: sheets, tokens beside the maker, one initiative
// entry each. Returns the new sheets.
export function spawnSummons(campaign: Campaign, caster: CharacterSheet, input: SpawnInput): CharacterSheet[] {
  const { form, record } = input;
  const existingNames = listSheets(campaign.id).map((sheet) => sheet.name);
  const wanted = Array.from({ length: input.count }, () => input.name ?? form.name);
  // Numbered on from whatever of its kind is already at the table, so a
  // third wolf called up later is Wolf 3 and not a second "Wolf" (issue 98).
  const { names } = nameArrivals(existingNames, wanted);
  const abilities = { ...form.abilities, ...(input.overrides?.int ? { int: Math.max(form.abilities.int, input.overrides.int) } : {}) };
  const hp = input.overrides?.hp ?? form.hp;
  const level = input.overrides?.level ?? levelForCr(form.cr);
  const created: CharacterSheet[] = [];
  names.forEach((rawName) => {
    const name = rawName;
    const draft = createSheetSchema.parse({
      name: name.slice(0, 60),
      race: "human",
      class: "fighter",
      abilities,
      maxHp: Math.max(1, Math.min(500, hp)),
      ac: input.overrides?.ac ?? form.ac,
      acOverride: true,
      speed: Math.min(120, input.overrides?.speed ?? (form.speed || form.fly || form.swim || 0)),
      hitDice: { die: "d8", total: level, spent: 0 },
      proficiencies: {
        saves: form.saves ?? [],
        skills: [],
        expertise: [],
        languages: [],
        tools: [],
        armor: [],
        weapons: [],
      },
      backstory: `${form.name} made by ${caster.name}'s ${record.spell}.`,
    });
    const user = createCompanionUser(name);
    const sheet = createSheet(campaign.id, user.id, level, draft, undefined, { companion: true });
    // A creature a GM turn called up goes with the turn's revert (issue 685,
    // src/lib/dm/turn-revert.ts); sent away in the same turn, it is not
    // brought back by it either.
    keepNew("users", user.id, campaign.id);
    keepNew("character_sheets", sheet.id, campaign.id);
    noteUnderTurn(campaign.id, { sheetId: sheet.id, userId: user.id, name: sheet.name, line: "" });
    markSheetAsCompanion(sheet.id, "guest", `${form.name}, obeying ${caster.name}. ${record.traits}`.slice(0, 500));
    setSheetSummon(sheet.id, record);
    // A creature is its stat block: no class features or counters of the
    // sheet class that carries it, its own hit points, the spell's clock.
    const meta = {
      [SUMMONED]: {
        source: caster.id,
        spell: record.spell,
        ...(input.rounds ? { rounds: input.rounds } : {}),
        ...(input.slotLevel ? { slotLevel: input.slotLevel } : {}),
      },
    };
    const shaped = patchSheet(sheet.id, {
      features: [],
      resources: {},
      conditions: [SUMMONED, ...(input.conditions ?? [])],
      conditionMeta: meta,
      ...(input.tempHp ? { tempHp: input.tempHp } : {}),
    });
    const final = shaped ?? getSheetById(sheet.id) ?? sheet;
    created.push(final);
    publishPersisted(campaign.id, "sheet_updated", { sheet: final });
  });
  placeInFight(campaign, caster, created, form, input.initiative, input.place);
  return created;
}

function placeInFight(
  campaign: Campaign,
  caster: CharacterSheet,
  created: CharacterSheet[],
  form: Pick<SummonForm, "name" | "abilities">,
  mode: "group" | "caster" | "before",
  place: SummonPlace | null = null,
) {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || !created.length) {
    return;
  }
  // Called up by a caster the fight goes on without (issue 740), it is with
  // them, not here: it arrives with its maker's initiative roll
  // (encounter-tools.ts recordInitiativeRoll). Placed here, it took a slot
  // and stood on the board for someone who was not there.
  if (encounter.awayIds.includes(caster.id)) {
    setEncounterAway(encounter.id, [...encounter.awayIds, ...created.map((sheet) => sheet.id)]);
    publishEncounterState(campaign.id);
    return;
  }
  if (encounter.orderReady) {
    const casterAt = encounter.order.findIndex((entry) => entry.kind === "pc" && entry.characterId === caster.id);
    const casterInitiative = casterAt >= 0 ? encounter.order[casterAt].initiative : 0;
    // One roll for the group (SRD 5.1, Conjure Animals); a creature that
    // acts on its maker's turn goes right after the maker.
    // The roll is filed under the first of them. One that came alone rolls
    // under its own name, by its id, so its card names it once; several roll
    // under the name of their kind, with how many roll as one, as a group of
    // creatures does (encounter-spawn.ts).
    const rolls = created.length > 1 ? initiativeParts(nameTarget("sheet", form.name), created.length) : initiativeParts(sheetTarget(created[0]));
    const initiative =
      mode !== "group" && casterAt >= 0
        ? casterInitiative
        : wordedCard(campaign, null, created[0].id, "initiative", rolls, d20Expression(mod(form.abilities.dex)), null).total;
    const entries: OrderEntry[] = created.map((sheet) => ({
      kind: "pc",
      characterId: sheet.id,
      userId: sheet.userId,
      name: sheet.name,
      initiative,
    }));
    if (mode !== "group" && casterAt >= 0) {
      const at = mode === "before" ? casterAt : casterAt + 1;
      encounter.order.splice(at, 0, ...entries);
      if (at <= encounter.turnIndex) {
        encounter.turnIndex += entries.length;
      }
    } else {
      let order = [...encounter.order];
      let pointer = encounter.turnIndex;
      for (const entry of entries) {
        let at = order.length;
        for (let index = 0; index < order.length; index += 1) {
          if (order[index].initiative < entry.initiative) {
            at = index;
            break;
          }
        }
        order = [...order.slice(0, at), entry, ...order.slice(at)];
        if (at <= pointer) {
          pointer += 1;
        }
      }
      encounter.order = order;
      encounter.turnIndex = pointer;
    }
    saveEncounter(encounter);
    publishEncounterState(campaign.id);
  }
  const map = getBattleMapForEncounter(encounter.id);
  if (!map) {
    return;
  }
  standOnBoard(campaign, map, caster, created, place);
}

// A token for each creature in a free square beside `caster`, or where the
// casting called it (`place`).
function standOnBoard(campaign: Campaign, map: BattleMap, caster: Pick<CharacterSheet, "id">, created: CharacterSheet[], place: SummonPlace | null = null) {
  const tokens = listStandings(map.id);
  const anchor = tokens.find((token) => token.refId === caster.id);
  const near = (sizes: number[]) => findSpawnTiles(
    map.terrain,
    map.width,
    map.height,
    // Whole spaces: by their corners, a summon came in inside an ogre or
    // a rider on a Large mount beside its caster.
    occupiedTiles(map, tokens, null, tokenFootprint),
    created.length,
    anchor ? [{ x: anchor.x, y: anchor.y }] : tokens.filter((token) => token.kind === "pc").map((token) => ({ x: token.x, y: token.y })),
    tokens.filter((token) => token.kind === "enemy").map((token) => ({ x: token.x, y: token.y })),
    sizes,
  );
  // A Large creature arrives on four squares (board-reach.ts), and squeezed
  // in on one where the board has no such room left.
  const whole = (place && squaresAsked(map, caster, created, place)) ?? near(created.map((sheet) => characterFootprint(sheet.id)));
  const spots = whole.length < created.length ? near([]) : whole;
  created.forEach((sheet, index) => {
    const spot = spots[index];
    if (spot) {
      insertToken({ mapId: map.id, campaignId: campaign.id, kind: "pc", refId: sheet.id, name: sheet.name, x: spot.x, y: spot.y });
    }
  });
  publishEphemeral(campaign.id, "battle_map_updated", {});
}

// Takes a summoned creature off the table: its initiative entry, its token,
// its sheet and the bot user behind it.
// A summon's coming, under the GM turn it happened in.
function noteUnderTurn(campaignId: string, payload: Record<string, unknown>) {
  const turnId = currentTurnId();
  if (turnId) {
    recordTurnChange(campaignId, turnId, "summon", payload);
  }
}

export function removeSummon(
  campaign: Campaign,
  sheet: Pick<CharacterSheet, "id" | "userId" | "name">,
  replaceWith?: OrderEntry,
) {
  // Sent away in a GM turn, the creature is kept whole as the turn found it:
  // its bot user and every row the user's delete takes with it (its sheet),
  // so the turn's revert brings it back as it was (src/lib/db/turn-rows.ts).
  keepWithCascade("users", sheet.userId, campaign.id);
  // Whoever rode it rides nothing (mount-link.ts).
  unseatRidersOf(campaign.id, sheet.id);
  const encounter = getActiveEncounter(campaign.id);
  if (encounter) {
    const index = encounter.order.findIndex((entry) => entry.kind === "pc" && entry.characterId === sheet.id);
    if (index !== -1 && replaceWith) {
      encounter.order[index] = replaceWith;
      saveEncounter(encounter);
      publishEncounterState(campaign.id);
    } else if (index !== -1) {
      dropFromOrder(campaign.id, encounter, index);
    }
    const map = getBattleMapForEncounter(encounter.id);
    if (map) {
      removeTokenByRef(map.id, sheet.id);
      publishEphemeral(campaign.id, "battle_map_updated", {});
    }
  }
  // Its name goes with it, so a call that still names it is told (summon-gone.ts).
  publishPersisted(campaign.id, "sheet_deleted", { sheetId: sheet.id, userId: sheet.userId, summon: sheet.name });
  deleteCompanionUser(sheet.userId);
}

// One entry out of the order, the pointer kept on whoever is acting.
function dropFromOrder(campaignId: string, encounter: Encounter, index: number) {
  encounter.order.splice(index, 1);
  if (index < encounter.turnIndex) {
    encounter.turnIndex -= 1;
  } else if (index === encounter.turnIndex) {
    encounter.turnIndex = Math.max(0, Math.min(encounter.turnIndex, encounter.order.length - 1));
  }
  saveEncounter(encounter);
  publishEncounterState(campaignId);
}

// A creature takes a rider (mount-link.ts): it shares its rider's square and
// initiative, so its own token and its own slot in the order go. Its sheet
// stays, with its hit points and whatever is on it.
//
// An independent mount (`keepsTurn`) "retains its place in the initiative
// order" (SRD 5.1, Controlling a Mount): only its token goes, and the pair
// stands on its rider's (issue 1036, ruling 2).
export function leaveFightAsMount(campaign: Campaign, sheetId: string, keepsTurn = false) {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return;
  }
  const index = encounter.order.findIndex((entry) => entry.kind === "pc" && entry.characterId === sheetId);
  if (index !== -1 && !keepsTurn) {
    dropFromOrder(campaign.id, encounter, index);
  }
  const map = getBattleMapForEncounter(encounter.id);
  if (map) {
    removeTokenByRef(map.id, sheetId);
    publishEphemeral(campaign.id, "battle_map_updated", {});
  }
}

// Its rider got down: the creature stands on the board again, in a free
// square beside them, and acts right after them, as it did when it was made.
export function standBesideRider(campaign: Campaign, rider: CharacterSheet, steed: CharacterSheet) {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return;
  }
  // An independent mount kept its place in the order while it carried them
  // (leaveFightAsMount): it needs only its square back, beside its rider.
  if (encounter.order.some((entry) => entry.kind === "pc" && entry.characterId === steed.id)) {
    const map = getBattleMapForEncounter(encounter.id);
    if (map && !listTokens(map.id).some((token) => token.refId === steed.id)) {
      standOnBoard(campaign, map, rider, [steed]);
    }
    return;
  }
  placeInFight(campaign, rider, [steed], { name: steed.name, abilities: steed.abilities }, "caster");
}

// A conjured creature that turns on the party when its maker's concentration
// breaks (Conjure Elemental, Conjure Fey), or whose maker's hold runs out
// (Animate Dead): the same sheet fights on, on the foes' side
// (src/lib/dm/combat-sides.ts), with its stat block, its wounds, its place
// in the order and its token. It is unbound from its maker: no spell of the
// maker's ends it, and its "summoned" clock no longer names the spell (an
// uncontrolled elemental "disappears 1 hour after you summoned it"; an
// undead whose control ran out stays). The DM plays it. Null with no fight
// running: there is no side to join, and the caller sends it away.
function turnHostile(campaign: Campaign, sheet: CharacterSheet): string | null {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || !sheet.summon) {
    return null;
  }
  const moved = moveToSide(campaign, sheet.id, "foe", { quiet: true });
  if ("error" in moved) {
    return null;
  }
  setSheetSummon(sheet.id, { ...sheet.summon, unbound: true });
  const fresh = getSheetById(sheet.id) ?? sheet;
  const meta = fresh.conditionMeta as ConditionMetaMap;
  const clock = meta[SUMMONED];
  if (clock) {
    const kept = { ...clock, source: fresh.id };
    delete kept.spell;
    const updated = patchSheet(fresh.id, { conditionMeta: { ...meta, [SUMMONED]: kept } });
    if (updated) {
      publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
    }
  }
  return sheet.name;
}

// The creatures `spell` made (by `casterId` when given): gone when the
// spell ends, or turned hostile where the spell says so. Returns a line for
// each for the table.
export function endSpellSummons(campaign: Campaign, spell: string, casterId?: string): string[] {
  const wanted = textKey(spell);
  const lines: string[] = [];
  for (const stale of listSheets(campaign.id)) {
    const sheet = getSheetById(stale.id) ?? stale;
    const summon = sheet.summon;
    if (!summon || summon.unbound || textKey(summon.spell) !== wanted || (casterId && summon.casterId !== casterId)) {
      continue;
    }
    if (summon.hostileOnBreak && summon.concentration) {
      const hostile = turnHostile(campaign, sheet);
      if (hostile) {
        lines.push(`${sheet.name} breaks free of ${summon.casterName || "its caster"}'s control and turns hostile.`);
        continue;
      }
    }
    removeSummon(campaign, sheet);
    lines.push(`${sheet.name} vanishes as ${summon.spell} ends.`);
  }
  return lines;
}

// The creatures whose spell has run its course (the "summoned" condition
// ran out on the clock or at the round wrap) go, and an initiative entry
// left behind by one that went while the pointer was moving (the move saves
// the order it read before) is taken out. Called after the pointer's move is
// saved and after time passes.
export function sweepSummons(campaign: Campaign): string[] {
  const lines: string[] = [];
  const sheets = listSheets(campaign.id);
  // A Hound of Ill Omen whose quarry has fallen is gone (ar-ws-hound-quarry.ts).
  for (const hound of houndsWithoutQuarry(sheets, getActiveEncounter(campaign.id)?.id ?? null)) {
    removeSummon(campaign, hound);
    lines.push(`${hound.name} fades into shadow: its quarry has fallen.`);
  }
  for (const stale of sheets) {
    const sheet = getSheetById(stale.id) ?? stale;
    if (!sheet.summon || sheet.conditions.some((name) => name.toLowerCase() === SUMMONED)) {
      continue;
    }
    // Unbound, its own time run out: an elemental goes; an undead whose
    // control already ran out stays for good.
    if (sheet.summon.unbound) {
      if (!sheet.summon.controlExpires) {
        removeSummon(campaign, sheet);
        lines.push(`${sheet.name} fades as ${sheet.summon.spell} runs its course.`);
      }
      continue;
    }
    // Animate Dead, Create Undead: the control ends, not the creature.
    if (sheet.summon.controlExpires) {
      const hostile = turnHostile(campaign, sheet);
      if (hostile) {
        lines.push(`${sheet.name} slips out of ${sheet.summon.casterName || "its maker"}'s control as ${sheet.summon.spell}'s hold runs out, and turns on the party.`);
        continue;
      }
      removeSummon(campaign, sheet);
      lines.push(`${sheet.name} slips out of ${sheet.summon.casterName || "its maker"}'s control as ${sheet.summon.spell}'s hold runs out. It still stands, no longer the party's to command; the GM places it.`);
      continue;
    }
    removeSummon(campaign, sheet);
    lines.push(`${sheet.name} fades as ${sheet.summon.spell} runs its course.`);
  }
  const encounter = getActiveEncounter(campaign.id);
  if (encounter) {
    const kept = encounter.order.filter((entry) => entry.kind !== "pc" || getSheetById(entry.characterId));
    if (kept.length !== encounter.order.length) {
      const current = encounter.order[encounter.turnIndex];
      const before = encounter.order.slice(0, encounter.turnIndex).filter((entry) => !kept.includes(entry)).length;
      encounter.order = kept;
      encounter.turnIndex = current && kept.includes(current) ? kept.indexOf(current) : Math.max(0, Math.min(encounter.turnIndex - before, kept.length - 1));
      saveEncounter(encounter);
      publishEncounterState(campaign.id);
    }
  }
  return lines;
}

// Phantom Steed's horse, which goes at any damage and fades as it goes:
// "the steed gradually fades, giving the rider 1 minute to dismount".
export function fadesAway(sheet: Pick<CharacterSheet, "summon">): boolean {
  return sheet.summon?.spell === "Phantom Steed";
}

// A summoned creature at 0 hit points disappears (SRD 5.1: "disappears
// when it drops to 0 hit points"), and Phantom Steed's horse at any damage;
// the death engine never sees it.
export function summonAfterDamage(campaign: Campaign, sheet: CharacterSheet, dropped: boolean, taken: number): string | null {
  if (!sheet.summon) {
    return null;
  }
  const fragile = fadesAway(sheet) && taken > 0;
  if (!dropped && !fragile) {
    return null;
  }
  // One fighting against the party disappears from the board, and its sheet
  // waits, dead, for the fight's end, which counts it beaten (its XP) and
  // sends it away with the other guests.
  if (sheet.summon.unbound && getActiveEncounter(campaign.id)) {
    const gone = patchSheet(sheet.id, { currentHp: 0, deathSaves: { successes: 0, failures: 3, stable: false, dead: true } });
    if (gone) {
      publishPersisted(campaign.id, "sheet_updated", { sheet: gone });
    }
    const encounter = getActiveEncounter(campaign.id);
    const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
    if (map) {
      removeTokenByRef(map.id, sheet.id);
      publishEphemeral(campaign.id, "battle_map_updated", {});
    }
    return `${sheet.name} drops to 0 hit points and disappears.`;
  }
  removeSummon(campaign, sheet);
  return fragile && !dropped
    ? `${sheet.name} takes damage and disappears (Phantom Steed).`
    : `${sheet.name} drops to 0 hit points and disappears.`;
}

export function summonsOf(campaignId: string, casterId: string, spell?: string): CharacterSheet[] {
  return listSheets(campaignId).filter(
    (sheet) =>
      sheet.summon?.casterId === casterId &&
      (!spell || textKey(sheet.summon.spell) === textKey(spell)),
  );
}
