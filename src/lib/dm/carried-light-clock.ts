import { getActiveBattleMap, sheetDarkvisionTiles } from "@/lib/battlemap/view";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { patchSheetAudited } from "@/lib/dm/audited-patch";
import { burningSource, lightIn, litLight, putOutIn } from "@/lib/dm/carried-light-logic";
import { burnOutLight, shedLight } from "@/lib/dm/light-timers";
import { offBoardAmbient } from "@/lib/dm/place-light";
import { keepsToTheDark, magicLightAmong } from "@/lib/dm/posted-light";
import { elsewhereBySheet } from "@/lib/dm/party-split";
import { tableNote } from "@/lib/dm/between-io";
import { getCampaignById } from "@/lib/db/campaigns";
import { MINUTES_PER_DAY } from "@/lib/dm/calendar";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { isConditionNamed } from "@/lib/srd/feature-names";

// The game clock burns every lit carried light, on the board and off it
// alike: a rest, a road or a wait spends a torch's hour as a fight does
// (SRD 5.1, Adventuring Gear: "A torch burns for 1 hour"; a lantern "burns
// for 6 hours on a flask (1 pint) of oil"). Before, a torch burned only while
// a board was out, and the next board lit a fresh one, so a party never used
// one up (src/lib/dm/carried-light-logic.ts).
//
// Off the board the server keeps the light as the party would:
//  - put out where the place is in bright light as the time begins, keeping
//    the burn it has left;
//  - one light kept for each group in a place dark at every hour (an unlit
//    dungeon or cave), by a living, waking bearer who cannot see in the dark,
//    and the next lit as it gutters, unless the time is a rest or the road.
//    Nobody whose own post has them swimming, diving, hiding or sneaking is
//    handed one, and a light made by magic that a post tells of is the
//    group's light (posted-light.ts): a hero under water, and one scouting
//    unseen, had a torch lit in their hand (full epic run 2027-01-01).
//    Every such bearer used to light their own, and the road out of a sealed
//    chamber counted as the chamber: three torches went in one wait and more
//    on the next day's march (full arc run 2026-12-28, #87). A party walking
//    at night under the sky, or sleeping, lights nothing new; what is already
//    lit burns on.
// And the table is told what was lit for them and what burned out: the torches
// were gone from the packs with no word of it.
//
// `resting`: the time is a rest, or days waited out. `onTheRoad`: it is a
// march, which has left the place on record.
export function burnCarriedLights(campaignId: string, from: number, to: number, passing: { resting?: boolean; onTheRoad?: boolean } = {}) {
  const sheets = listSheets(campaignId).filter((sheet) => !sheet.deathSaves?.dead);
  if (getActiveBattleMap(campaignId)) {
    for (const sheet of sheets) {
      burnOutLight(campaignId, sheet.id, to);
    }
    return;
  }
  const told: Told = { lit: [], burnt: [] };
  if (offBoardAmbient(campaignId, null, from) === "bright") {
    putOutInTheLight(campaignId, sheets, from);
  }
  // Noon of the day the time began: a place dark then is dark at every hour.
  const kept = !passing.resting && !passing.onTheRoad && offBoardAmbient(campaignId, null, Math.floor(from / MINUTES_PER_DAY) * MINUTES_PER_DAY + 720) === "dark";
  const elsewhere = elsewhereBySheet(campaignId, sheets);
  for (const place of new Set(sheets.map((sheet) => elsewhere.get(sheet.id) ?? ""))) {
    const group = sheets.filter((sheet) => (elsewhere.get(sheet.id) ?? "") === place).map((sheet) => sheet.id);
    burnGroup(campaignId, group, from, to, kept, told);
  }
  tellLights(campaignId, told);
}

type Told = { lit: string[]; burnt: string[] };

function putOutInTheLight(campaignId: string, sheets: readonly CharacterSheet[], now: number) {
  for (const sheet of sheets) {
    const found = burningSource(sheet.equipment);
    const changed = putOutIn(sheet.equipment, now);
    if (found && changed) {
      patchSheetAudited(campaignId, sheet.id, { equipment: changed }, {
        kind: "use_item",
        reason: `${found.lamp.name} put out in the light`,
        delta: { item: found.lamp.name, lit: false },
      });
    }
  }
}

// One group's lights from `from` to `to`. `kept`: they stand in a dark they
// keep a light in, so when the last lit one gutters the next is lit.
function burnGroup(campaignId: string, group: readonly string[], from: number, to: number, kept: boolean, told: Told) {
  const now = (id: string) => getSheetById(id);
  // Until when the group has light: the whole time for one that never burns
  // down (a Light spell, an everburning torch).
  let lightUntil = from;
  const lit: string[] = [];
  for (const id of group) {
    const sheet = now(id);
    const burning = sheet ? litLight(sheet.equipment) : null;
    if (burning) {
      lit.push(id);
      lightUntil = Math.max(lightUntil, Math.min(to, burning.endsAt));
    } else if (sheet && shedLight(sheet).radius > 0) {
      lightUntil = to;
    }
  }
  for (const id of lit) {
    burnt(told, now(id)?.name ?? "", burnOutLight(campaignId, id, to));
  }
  if (!kept || magicLightAmong(campaignId, group)) {
    return;
  }
  // Whoever carried the last light first, then the others in turn.
  for (const id of [...lit, ...group.filter((entry) => !lit.includes(entry))]) {
    const sheet = now(id);
    if (lightUntil >= to || !sheet || !seesByTheLight(sheet) || keepsToTheDark(campaignId, id)) {
      continue;
    }
    const equipment = lightIn(sheet.equipment, lightUntil);
    const lamp = burningSource(sheet.equipment)?.lamp.name;
    if (!equipment || !lamp) {
      continue;
    }
    patchSheetAudited(campaignId, id, { equipment }, { kind: "use_item", reason: `${lamp} lit in the dark`, delta: { item: lamp, lit: true } });
    told.lit.push(`${lamp} (${sheet.name})`);
    let last = lightUntil;
    burnt(told, sheet.name, burnOutLight(campaignId, id, to, (at) => {
      last = at;
      return true;
    }));
    lightUntil = litLight(now(id)?.equipment ?? []) ? to : last;
  }
}

function burnt(told: Told, name: string, items: readonly string[]) {
  for (const item of new Set(items)) {
    const count = items.filter((entry) => entry === item).length;
    told.burnt.push(`${item}${count > 1 ? ` x${count}` : ""} (${name})`);
  }
}

function tellLights(campaignId: string, told: Told) {
  const campaign = told.lit.length || told.burnt.length ? getCampaignById(campaignId) : null;
  if (campaign) {
    tableNote(campaign, [told.lit.length ? `Lit in the dark: ${told.lit.join(", ")}.` : "", told.burnt.length ? `Burned out: ${told.burnt.join(", ")}.` : ""].filter(Boolean).join(" "), "system-party");
  }
}

// A bearer who lights a light to see by: alive, awake, and with no
// darkvision to see in the dark without one.
function seesByTheLight(sheet: CharacterSheet): boolean {
  if (sheet.currentHp <= 0 || sheet.conditions.some((entry) => isConditionNamed(entry, "unconscious"))) {
    return false;
  }
  return sheetDarkvisionTiles(sheet) <= 0;
}
