import type { Campaign } from "@/lib/db/campaigns";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { ToolError, ToolResult } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { rollExpression } from "@/lib/dice";
import { getClock, setArrival, setClock } from "@/lib/db/clock";
import { getCurrentLocation, getLocationByName, insertKnownLocation, listLocations, type CampaignLocation } from "@/lib/db/locations";
import { createCrossing, createRealm, crossingsBetween, getRealm, getRealmByName, listCrossings, listRealms } from "@/lib/db/realms";
import { resolveSheetRef } from "@/lib/dm/rolls";
import { applyDmMutation } from "@/lib/dm/mutations";
import { sceneSheets } from "@/lib/dm/party-split";
import { patchSheetAudited } from "@/lib/dm/audited-patch";
import { placeTree } from "@/lib/overworld/places";
import { planeOf } from "@/lib/realms/realm-logic";
import { planeRealmNames, wardOver } from "@/lib/dm/magic-passage";
import {
  PASSAGE_RULES,
  carriesObjectFrom,
  familiarityFrom,
  holdsCircle,
  knowsSigil,
  offTarget,
  passageOpen,
  passageRuleFor,
  planeNamed,
  rollTeleport,
  sigilLine,
  type Familiarity,
  type PassageRule,
} from "@/lib/realms/passage-logic";

// The landing half of travel by spell (issue 1352, Phase 3). A travel spell
// cast through the slot path left a passage on the clock
// (src/lib/dm/magic-passage.ts); the AI's next move_party names where the
// party goes, and this settles it before the move is made: the plane the
// spell may reach, how many may go with it, a Forbiddance in the way, and for
// Teleport the familiarity table's d100, rolled by the server, with a
// mishap's 3d10 force dealt through the damage path and the table rolled
// again, as written. The move itself is the ordinary one (src/lib/dm/turn-location.ts
// handleLocationCall), to the place the spell lands at, with the one
// crossing credit another realm asks for.

type Sheets = { sheets: CharacterSheet[]; sheetsById: Map<string, CharacterSheet> };
// Deals damage through the engine's own path (apply_damage), so resistance,
// temporary hit points, concentration and dying all hold.
export type Hurt = (sheet: CharacterSheet, amount: number, reason: string) => { error?: unknown };

export function hurtBy(campaign: Campaign, turnId: string, sheets: CharacterSheet[], sheetsById: Map<string, CharacterSheet>): Hurt {
  return (sheet, amount, reason) =>
    applyDmMutation(campaign, turnId, "apply_damage", JSON.stringify({ characterId: sheet.id, amount, type: "force", magical: true, reason }), sheets, sheetsById).result;
}

export type PassageMove = { rawArguments: string; note: string; credited: boolean } | { refusal: ToolError } | null;

const linesOf = (sheet: CharacterSheet) => [...(sheet.features ?? []).map((feature) => feature.name), ...(sheet.equipment ?? []).map((item) => item.name)];
const die = (sides: number) => (sides > 1 ? rollExpression(`1d${sides}`).total : 1);

function clearPassage(campaignId: string) {
  const { passage: _was, ...rest } = getClock(campaignId);
  void _was;
  setClock(campaignId, rest);
}

// Arrivals at a place and at every place it is part of.
function visitsAt(campaignId: string, place: CampaignLocation): number {
  const visits = getClock(campaignId).visits ?? {};
  const places = listLocations(campaignId);
  const tree = placeTree(places);
  const ids = [place.id, ...tree.descendantsOf(place.id)];
  return ids.reduce((sum, id) => sum + (visits[id] ?? 0), 0);
}

// Who goes: the characters the move names, else everyone in the scene.
function moversOf(campaignId: string, ids: unknown, { sheets, sheetsById }: Sheets): CharacterSheet[] {
  const named = Array.isArray(ids) ? ids.map((id) => resolveSheetRef(String(id), sheets, sheetsById)).filter((sheet): sheet is CharacterSheet => sheet !== null) : [];
  return named.length ? named : sceneSheets(campaignId, sheets);
}

// Somewhere else in the realm the spell went astray to: for "off target" a
// place beside the destination, for "similar area" one of its kind, else any
// other place of the realm; a realm with none gets one beside the target.
function elsewhereIn(campaignId: string, realmId: string, target: string, kind: "off" | "similar", leftFrom: string): string {
  const dest = getLocationByName(campaignId, target);
  const others = listLocations(campaignId).filter((place) => place.realmId === realmId && ![textKey(target), textKey(leftFrom)].includes(textKey(place.name)));
  const near =
    kind === "similar"
      ? others.filter((place) => dest?.ambience?.bed && place.ambience?.bed === dest.ambience.bed)
      : others.filter((place) => dest && (dest.connections.some((name) => textKey(name) === textKey(place.name)) || textKey(dest.parentName ?? "") === textKey(place.name)));
  const pool = near.length ? near : others;
  if (pool.length) {
    return pool[die(pool.length) - 1].name;
  }
  const made = insertKnownLocation({ campaignId, name: `${kind === "off" ? "Wilds near" : "A place like"} ${target}`, realmId, connections: dest ? [dest.name] : [] });
  return made?.name ?? target;
}

// The realm of a plane by name, made (kind plane, known to the table) the
// first time a spell reaches it.
function planeRealm(campaignId: string, plane: string): string | null {
  const known = getRealmByName(campaignId, plane);
  if (known) {
    return known.id;
  }
  const made = createRealm(campaignId, { name: plane, kind: "plane", discovered: true });
  return "error" in made ? null : made.id;
}

// The sigil a circle at a place asks for: the requirement of a circle
// crossing that ends there, or the place's own name.
function circleSigil(campaignId: string, place: string): string {
  const crossing = listCrossings(campaignId).find(
    (entry) => entry.kind === "circle" && (textKey(entry.toPlace) === textKey(place) || textKey(entry.fromPlace) === textKey(place)),
  );
  return crossing?.requirement ?? "";
}

// How well the travellers know a place, by Teleport's table, from what play
// recorded (src/lib/realms/passage-logic.ts familiarityFrom).
export function teleportFamiliarity(campaignId: string, casterLines: readonly string[], movers: readonly CharacterSheet[], destName: string, circle?: boolean): Familiarity {
  const dest = getLocationByName(campaignId, destName);
  const glimpsed = Boolean(dest) && listLocations(campaignId).some((place) => place.visited && place.connections.some((link) => textKey(link) === textKey(destName)));
  return familiarityFrom({
    circle: circle ?? (dest ? knowsSigil(casterLines, dest.name, circleSigil(campaignId, dest.name)) : false),
    object: movers.some((sheet) => carriesObjectFrom((sheet.equipment ?? []).map((item) => item.name), destName)),
    visits: dest ? visitsAt(campaignId, dest) : 0,
    visited: Boolean(dest?.visited),
    glimpsed,
  });
}

function refuse(error: string, retry: boolean): { refusal: ToolError } {
  return { refusal: retry ? { error, retry: true } : { error, refused: "rules" } };
}

// Settles a passage for the AI's move_party, or null when none is waiting
// (the move is an ordinary one). A refusal of a destination the spell cannot
// reach keeps the passage for another; a ward in the way spends it.
export function passageMove(campaign: Campaign, rawArguments: string, party: Sheets, hurt: Hurt): PassageMove {
  const clock = getClock(campaign.id);
  const passage = clock.passage;
  const rule: PassageRule | null = passage ? passageRuleFor(passage.spell) : null;
  if (!passage || !rule) {
    return null;
  }
  const here = getCurrentLocation(campaign.id);
  // A passage the clock or the party has moved on from lapsed unused.
  if (!passageOpen(passage.at, clock.instant) || textKey(here?.name ?? "") !== textKey(passage.from)) {
    clearPassage(campaign.id);
    return null;
  }
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(rawArguments || "{}");
  } catch {
    return null;
  }
  const name = typeof args.name === "string" ? args.name.trim().slice(0, 80) : "";
  if (!name) {
    return null;
  }
  const label = rule.label;
  const caster = party.sheetsById.get(passage.casterId) ?? party.sheets.find((sheet) => sheet.id === passage.casterId) ?? null;
  const movers = moversOf(campaign.id, args.characterIds, party);
  if (rule.casterGoes && caster && !movers.some((sheet) => sheet.id === caster.id)) {
    return refuse(`${label} carries its caster, ${passage.caster}, with those who go: name them among characterIds. Nothing moved.`, true);
  }
  const others = movers.filter((sheet) => sheet.id !== passage.casterId).length;
  if (rule.others !== null && others > rule.others) {
    return refuse(`${label} carries ${passage.caster} and up to ${rule.others} others, and ${others} would go: name who goes in characterIds; the rest stay. Nothing moved.`, true);
  }
  const realms = listRealms(campaign.id);
  const hereRealm = here?.realmId ?? "";
  const herePlane = planeOf(realms, hereRealm);
  const known = planeRealmNames(campaign.id);
  let dest = getLocationByName(campaign.id, name);
  // Word of Recall goes to its sanctuary and nowhere else.
  if (rule.spell === "word of recall" && passage.to) {
    const sanctuary = getLocationByName(campaign.id, passage.to);
    const within = dest && sanctuary && (dest.id === sanctuary.id || placeTree(listLocations(campaign.id)).topOf(dest.id) === sanctuary.id);
    if (!within && textKey(name) !== textKey(passage.to)) {
      return refuse(`Word of Recall goes only to ${passage.caster}'s sanctuary, ${passage.to}: move_party there. Nothing moved.`, true);
    }
    dest = sanctuary ?? dest;
  }
  const destName = dest?.name ?? name;
  // The realm the destination lies in: its own, else for a spell that crosses
  // planes the plane the rod, the reason or the place's words name.
  let destRealm = dest?.realmId ?? hereRealm;
  let planeWord = passage.plane ?? null;
  if (!dest && rule.plane === "other") {
    planeWord = planeWord ?? planeNamed(`${name} ${typeof args.layoutDescription === "string" ? args.layoutDescription : ""}`, known);
    if (!planeWord) {
      return refuse(`${label} reaches another plane: name a place of that plane on record, or say the plane in the place's description. Nothing moved.`, true);
    }
    const realm = planeRealm(campaign.id, planeWord);
    if (!realm) {
      return refuse(`${planeWord} could not be made a realm of this campaign. Nothing moved.`, true);
    }
    destRealm = realm;
  }
  const destPlane = planeOf(listRealms(campaign.id), destRealm);
  if (rule.plane === "same" && destPlane !== herePlane) {
    return refuse(`${label} reaches only a place on the plane the party stands on, and ${destName} lies on another. Nothing moved; the spell still waits for a destination on this plane.`, true);
  }
  if (rule.plane === "other" && destPlane === herePlane) {
    return refuse(`${label} goes to a different plane of existence, and ${destName} lies on this one. Nothing moved; the spell still waits for a destination on another plane.`, true);
  }
  if (rule.spell === "plane shift" && dest && passage.plane) {
    const realmName = getRealm(campaign.id, destRealm)?.name ?? "";
    if (planeNamed(realmName, known) !== passage.plane && textKey(realmName) !== textKey(passage.plane)) {
      return refuse(`${passage.caster}'s rod is attuned to the ${passage.plane.replace(/^the /i, "")}, and ${destName} lies elsewhere. Nothing moved.`, true);
    }
  }
  const lines = caster ? linesOf(caster) : [];
  const circleAt = dest ? knowsSigil(lines, dest.name, circleSigil(campaign.id, dest.name)) : false;
  if (rule.spell === "teleportation circle" && !circleAt) {
    return refuse(`Teleportation Circle reaches only a permanent circle whose sigil sequence ${passage.caster} knows, and they know none at ${destName}. Nothing moved; the spell still waits for a circle they know.`, true);
  }
  if (rule.spell === "transport via plants" && !(dest && (dest.visited || visitsAt(campaign.id, dest) > 0))) {
    return refuse(`Transport via Plants reaches a plant ${passage.caster} has seen or touched, and they have never been to ${destName}. Nothing moved; the spell still waits for a place they have been.`, true);
  }
  const warded = wardOver(campaign.id, dest, destName);
  if (warded) {
    clearPassage(campaign.id);
    return refuse(`Forbiddance wards ${warded} against magical travel: ${label} cannot bring anyone into it. The spell is spent and the party stays at ${here?.name ?? "where it was"}.`, false);
  }
  const notes: string[] = [];
  let landing = destName;
  if (rule.spell === "teleport") {
    const familiarity = teleportFamiliarity(campaign.id, lines, movers, destName, circleAt);
    const roll = rollTeleport(familiarity, () => die(100));
    notes.push(`Teleport to ${destName}: familiarity "${familiarity}", d100 ${roll.rolls.join(", then ")}.`);
    for (let mishap = 0; mishap < roll.mishaps; mishap += 1) {
      const dealt = rollExpression("3d10").total;
      for (const sheet of movers) {
        hurt(sheet, dealt, `Teleport mishap: ${dealt} force`);
      }
      notes.push(`A mishap: each traveller takes ${dealt} force damage (3d10), and the table is rolled again.`);
    }
    if (roll.outcome === "off") {
      const off = offTarget(die(10), die(10), die(8));
      landing = elsewhereIn(campaign.id, destRealm, destName, "off", here?.name ?? "");
      notes.push(`Off target: they land ${off.percent} percent of the way's length to the ${off.direction} of ${destName}, at ${landing}. Narrate how far that is.`);
    } else if (roll.outcome === "similar") {
      landing = elsewhereIn(campaign.id, destRealm, destName, "similar", here?.name ?? "");
      notes.push(`Similar area: they wind up at ${landing}, a place that looks or feels like ${destName}.`);
    } else {
      notes.push("On target.");
    }
  } else if (rule.spell === "teleportation circle") {
    notes.push(`The portal opens on the circle at ${destName}.`);
  } else if (rule.plane === "other") {
    notes.push(dest && circleAt ? `${label} lands at the circle at ${destName}.` : dest ? `${label} lands in or near ${destName}, as the GM narrates.` : `${label} lands in or near the place the GM names, on the ${(planeWord ?? "far plane").replace(/^the /i, "")}.`);
  } else {
    notes.push(`${label} lands them at ${destName}.`);
  }
  // Another realm is reached with the one credit a crossing gives; a new
  // place on another plane is made in its realm.
  const landed = getLocationByName(campaign.id, landing);
  const credited = destRealm !== hereRealm;
  if (credited) {
    setArrival(campaign.id, { realm: destRealm, place: landed ? landed.name : "" });
  }
  // A circle reached in another realm is a way the table knows from now on.
  if (rule.spell === "teleportation circle" && credited && here && !crossingsBetween(campaign.id, hereRealm, destRealm, "circle").length) {
    createCrossing(campaign.id, { kind: "circle", fromRealm: hereRealm, toRealm: destRealm, fromPlace: here.name, toPlace: destName, known: true });
  }
  clearPassage(campaign.id);
  return { rawArguments: JSON.stringify({ ...args, name: landing }), note: notes.join(" "), credited };
}

// After any move: the arrival counted (Teleport's familiarity reads it), and
// a caster of Teleportation Circle who stands at a permanent circle commits
// its sigil sequence to memory, as a line on their sheet ("You can commit a
// new sigil sequence to memory after studying it for 1 minute"). Returns a
// line for the move's result, or "".
export function afterArrival(campaign: Campaign, placeName: string, sheets: CharacterSheet[]): string {
  const place = getLocationByName(campaign.id, placeName);
  if (!place) {
    return "";
  }
  const clock = getClock(campaign.id);
  const visits = { ...(clock.visits ?? {}) };
  visits[place.id] = (visits[place.id] ?? 0) + 1;
  setClock(campaign.id, { ...clock, visits });
  const circle = holdsCircle(`${place.name} ${place.layoutDescription}`) || listCrossings(campaign.id).some(
    (entry) => entry.kind === "circle" && (textKey(entry.toPlace) === textKey(place.name) || textKey(entry.fromPlace) === textKey(place.name)),
  );
  if (!circle) {
    return "";
  }
  const learned: string[] = [];
  for (const sheet of sceneSheets(campaign.id, sheets)) {
    const casting = sheet.spellcasting;
    const lists = [casting, ...(casting?.casters ?? [])].flatMap((entry) => [...(entry?.known ?? []), ...(entry?.prepared ?? []), ...(entry?.spellbook ?? [])]);
    if (!lists.some((spell) => textKey(spell) === textKey(PASSAGE_RULES["teleportation circle"].label)) || knowsSigil(linesOf(sheet), place.name)) {
      continue;
    }
    patchSheetAudited(campaign.id, sheet.id, { features: [...(sheet.features ?? []), { name: sigilLine(place.name), source: "story" as const }] }, {
      kind: "learn_sigil",
      reason: `studied the teleportation circle at ${place.name}`,
    });
    learned.push(sheet.name);
  }
  return learned.length ? ` ${learned.join(" and ")} commit${learned.length === 1 ? "s" : ""} the sigil sequence of the circle at ${place.name} to memory.` : "";
}

// A move_party made with whatever travel spell waits for it: the AI's move
// is settled by the passage first (a person at the console moves the party
// where they say), the credit is taken back if the move itself fails, and
// every arrival is counted. `move` is the ordinary move
// (src/lib/dm/turn-location.ts handleLocationCall), handed in so this module does not
// reach back into the turn loop.
export function moveWithSpell(campaign: Campaign, rawArguments: string, party: Sheets, byAi: boolean, move: (raw: string) => ToolResult, hurt: Hurt): ToolResult {
  const passage = byAi ? passageMove(campaign, rawArguments, party, hurt) : null;
  if (passage && "refusal" in passage) {
    return passage.refusal;
  }
  const result = move(passage ? passage.rawArguments : rawArguments);
  if (passage) {
    if (typeof result.error === "string" && passage.credited) {
      setArrival(campaign.id, null);
    }
    result.note = `${passage.note} ${typeof result.note === "string" ? result.note : ""}`.trim();
  }
  if (result.movedToNewLocation === true && typeof result.location === "string") {
    const learned = afterArrival(campaign, result.location, party.sheets);
    if (learned) {
      result.note = `${typeof result.note === "string" ? result.note : ""}${learned}`;
    }
  }
  return result;
}

// A move sent in the same reply as the travel spell that is to carry it: the
// turn runs its moves before its casts, so the move would be made on foot
// and the spell cast after it. It waits for the spell's result instead.
export function moveBesideSpell(calls: ReadonlyArray<{ name: string; rawArguments: string }>): ToolError | null {
  const cast = calls.find((call) => {
    if (call.name !== "use_spell_slot") {
      return false;
    }
    try {
      const spell = (JSON.parse(call.rawArguments || "{}") as { spell?: unknown }).spell;
      return typeof spell === "string" && passageRuleFor(spell) !== null;
    } catch {
      return false;
    }
  });
  return cast
    ? { error: "This move waits for the travel spell sent beside it: nothing moved. Once the spell's result is back, call move_party again with where it takes them, and the server lands them there.", retry: true }
    : null;
}
