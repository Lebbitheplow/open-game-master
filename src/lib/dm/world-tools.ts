import { clockTimeOf, minutesUntil } from "@/lib/dm/scene-time-logic";
import { turnLedger, writeTurnLedger } from "@/lib/dm/turn-marks";
import { authoredPaceFactor } from "@/lib/srd/authored-effects";
import { z } from "zod";
import { wordedCard } from "@/lib/dm/roll-card";
import { type Campaign } from "@/lib/db/campaigns";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { chargeLifestyle } from "@/lib/dm/lifestyle";
import { MEAL_PROPERTY, MEAL_REFUSAL, mealArg, mealRefused } from "@/lib/dm/supplies-logic";
import { dawnsBetween } from "@/lib/dm/item-charges";
import type { DmTurn } from "@/lib/db/dm-turns";
import { publishWithSeq } from "@/lib/events";
import { asSentence, textKey } from "@/lib/language/text-logic";
import { applyDmMutation } from "@/lib/dm/mutations";
import { resolveSheetRef } from "@/lib/dm/rolls";
import { dieParts, dieSaid, effectUsed, saveSaid } from "@/lib/roll-parts";
import { exhaustionDeaths, hourlyConSaves, type HourSave } from "@/lib/dm/endurance";
import {
  hoardItemCount,
  treasureGoldRoll,
  treasureTierForCr,
} from "@/lib/srd/treasure";
import type { ObjectMaterial, ObjectSize } from "@/lib/srd/objects";
import { damageObject, type ObjectOdds } from "@/lib/dm/object-damage";
import { CONVEYANCES, forcedMarchSaveDc, forcedMarchSpan, NORMAL_TRAVEL_HOURS, paceEffect, sailsThroughTheNight, travelLeg, vesselMph, type TravelPace } from "@/lib/srd/travel";
import { rollDisturbance, tickWorldTimeskip, whatFinds } from "@/lib/dm/world-tick";
import { disturbanceNote } from "@/lib/dm/world-tick-logic";
import { planRest } from "@/lib/dm/rest-until-logic";
import { skyMomentOf } from "@/lib/dm/sun-logic";
import { pactMoment } from "@/lib/dm/pacts";
import { readUneaseTells } from "@/lib/dm/conscience-voice";
import { NATURAL_TERRAINS } from "@/lib/dm/roll-about";
import { naturalExplorerGuide } from "@/lib/dm/mt-srd-ranger";
import { advanceClock, getClock, recordMarch, setTravelPace, setWaterRation } from "@/lib/db/clock";
import { getActiveEncounter } from "@/lib/db/encounters";
import { refreshSky } from "@/lib/dm/sky";
import { publishTitleCard } from "@/lib/dm/scene-state";
import { handleApplyHazard } from "@/lib/dm/hazard-tools";
import { describeWeather, weatherExposure, weatherTravelFactor } from "@/lib/srd/weather";
import type { Weather } from "@/lib/scene/state";
import { advance, ADVANCE_UNITS, describeDuration, describeInstant, MINUTES_PER_DAY, restMinutes, toldInstant } from "@/lib/dm/calendar";
import { longRestCountsFrom, passRestingDays, restingDaysLine, restingDaysResult } from "@/lib/dm/rest-benefits";
import { handleTakeRest } from "@/lib/dm/rest-tools";
import { insertCampaignMessage } from "@/lib/db/messages";
import { arrivedThisTurn, marchedOn } from "@/lib/dm/march-place";
import { partingNote, ridingHere, setsOffWith, someOfScene } from "@/lib/dm/on-the-road";
import { inTheScene } from "@/lib/dm/party-split";
import { journeyAsked } from "@/lib/dm/ways";
import { continued, rememberRest } from "@/lib/dm/journey-rest";
import { stoppedJourney } from "@/lib/dm/stopped-journey";
import { getCurrentLocation } from "@/lib/db/locations";
import { planCrossing, settleCrossing } from "@/lib/dm/realm-travel";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { badArguments, type ToolResult } from "@/lib/dm/tool-errors";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { fittedText } from "@/lib/dm/fitted-text";
import { conditionPaceCap } from "@/lib/srd/condition-effect-queries";

// The remaining DM-utility engines: CR-scaled treasure the server actually
// moves into purses, object durability read from the DMG table, and forced-
// march exhaustion rolled from the real Constitution saves. Before these,
// loot value, whether a door breaks, and whether a hard day's march wore the
// party down were all pure DM assertion. This module imports the roll engine,
// the sheet layer, and mutations; it must never be imported by them.

// "Until it breaks" as one call: an agent program's calls arrive one at a
// time, and the player who hacks at a door until it splinters was given one
// blow (src/lib/dm/action-parts-logic.ts). The blows are struck one after
// another, each the single blow it always was, and stop when the object
// breaks. Twenty blows are two minutes of hacking: SRD 5.1 sets no limit,
// and a thing that stands that long is one to find another way past. In a
// fight each blow is one of the character's attacks, so blows is refused
// there.
const MAX_BLOWS = 20;

// A journey of days in one call: the player who says "we travel for four
// days" was given one leg, and the model's next calls never came (an agent
// program's calls arrive one at a time, src/lib/dm/action-parts-logic.ts).
// Each day is the pace's day (8 hours, SRD 5.1 Travel Pace) and the camp
// after it, its night the rules' own rest through take_rest: a long rest
// when the table's rest fits a night, a short one when a long rest is longer
// than the camp (Gritty Realism's week). The last day ends on the road.
const MAX_TRAVEL_DAYS = 30;
const CAMP_MINUTES = 16 * 60;

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const WORLD_TOOL_NAMES = [
  "roll_treasure",
  "damage_object",
  "travel",
  "pass_time",
  "set_weather",
  "show_title",
] as const;

const MATERIALS: ObjectMaterial[] = [
  "cloth",
  "paper",
  "rope",
  "crystal",
  "glass",
  "ice",
  "wood",
  "bone",
  "stone",
  "iron",
  "steel",
  "mithral",
  "adamantine",
];
const SIZES: ObjectSize[] = ["tiny", "small", "medium", "large"];

// Scarce water under the `supplies` variant (src/lib/dm/supplies.ts): what
// the party can find from now on, kept until the DM says otherwise.
const WATER_PROPERTY = {
  type: "string",
  enum: ["plenty", "half", "none"],
  description:
    "Only for the supplies variant when water is scarce (a desert, a siege): half or none. With half, each day is a DC 15 CON save against a level of exhaustion; with none, each day costs a level whatever they carry. It holds until you send plenty.",
};

export const worldTools: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "roll_treasure",
      description:
        "Generate treasure scaled to a challenge from the DMG hoard tables and pay it into the named characters' purses through modify_gold.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          cr: { type: "number", description: "The challenge rating of what they overcame (or the toughest enemy's), which scales the treasure." },
          characterIds: {
            type: "array",
            items: { type: "string" },
            description: "Who shares the coin: exact characterIds from GAME STATE. Omit to split among the whole party.",
          },
          individual: {
            type: "boolean",
            description:
              "True for a single foe's pocket money (a tenth of a hoard) rather than a full hoard.",
          },
          reason: { type: "string", description: "Short note on the source of the treasure. A second hoard in the same turn needs its own." },
        },
        required: ["cr"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "damage_object",
      description:
        "Resolve blows at an inanimate object (a door, a chest, a rope, a window) against the DMG object table: give its name, material and size, or an explicit ac and hp. Out of a fight a character strikes until it breaks; the time passes. Objects are immune to poison and psychic damage. A Wall of Ice is struck a section at a time: name it 'Wall of Ice' and give the section, 10 feet each. The server uses a section's AC 12 and 30 HP, doubles fire, and when it breaks opens its squares and lays the frigid air. A net holding a creature is 'Net' (its ground id if two): 5 slashing frees it.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string", description: "What the object is ('the oak door'), or 'Wall of Ice' with its section. The server keeps its damage, and what the first call said it is made of, between blows." },
          section: { type: "integer", minimum: 1, description: "A Wall of Ice's section, numbered from the end it was laid from." },
          bound: { type: "string", description: "Manacles: the creature they bind, exact characterId or enemyId from GAME STATE. Needed when several are bound." },
          characterId: { type: "string", description: "The character striking it with a weapon: exact characterId from GAME STATE." },
          weapon: { type: "string", description: "The weapon they strike with, from their equipment." },
          improvised: { type: "boolean", description: "weapon names an object that is no weapon (a chair, a bottle): an improvised weapon." },
          damageType: { type: "string", description: "Damage type, for damage you pass yourself." },
          material: { type: "string", enum: MATERIALS, description: "What the object is made of. Default: wood." },
          size: { type: "string", enum: SIZES, description: "Its size class. Default: medium." },
          fragile: { type: "boolean", description: "True for brittle objects (fewer HP)." },
          damage: { type: "string", description: "The damage dealt by something other than a character's weapon, as dice (2d6) or a number." },
          ac: { type: "integer", description: "Override the material's AC if you know it." },
          hp: { type: "integer", description: "Override the size's HP if you know it." },
          threshold: { type: "integer", description: "Damage threshold (castle walls, ships): a blow below it does nothing." },
          blows: {
            type: "integer",
            minimum: 1,
            maximum: MAX_BLOWS,
            description: "1 for a single blow when something presses. Default: until it breaks, out of a fight.",
          },
          reason: { type: "string", description: "Short note on what is being broken." },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "travel",
      description:
        "Resolve overland travel: a journey of several days in one call (days), or one stretch (hours or miles). A day is at most 8 hours, those already walked counted, and the night's camp, a rest by take_rest's rules. Hours past 8 are a forced march (a failed save is a level of exhaustion); hours riding aboard are not. Snow or a storm slows the march; a fast pace is -5 passive Perception; only a slow pace allows stealth: Stealth checks are refused at any other. It moves no one on the map: when the leg ends somewhere the story names, that place is a move_party call.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          days: {
            type: "integer",
            minimum: 1,
            maximum: MAX_TRAVEL_DAYS,
            description: "Give this, hours or miles.",
          },
          hours: { type: "integer", description: "Hours on the road; with days, the hours walked each day. A halt is take_rest or pass_time." },
          miles: {
            type: "number",
            description: "Miles instead of hours, up to one day's leg. The server works out the hours.",
          },
          terrain: {
            type: "string",
            enum: ["normal", "difficult"],
            description: "Difficult ground (dense forest, deep swamp, steep mountains, ice) halves the distance. Default: 'normal'.",
          },
          land: { type: "string", enum: [...NATURAL_TERRAINS], description: "The kind of land crossed, for Natural Explorer." },
          pace: {
            type: "string",
            enum: ["fast", "normal", "slow"],
            description: "Default: 'normal'.",
          },
          aboard: {
            type: "string",
            enum: [...CONVEYANCES],
            description: "What the travellers ride in, if not on foot or horse. Riders aboard are not marching (no forced march); a boat makes its own speed at any pace; big ships sail on through the night.",
          },
          forcedMarch: { type: "boolean", description: "The players, told the price, chose to march past 8 hours." },
          characterIds: {
            type: "array",
            items: { type: "string" },
            description: "Who is travelling: exact characterIds from GAME STATE. Omit for the whole party.",
          },
          to: { type: "string", description: "A place in another land. The server charts the crossing, charges passage and lands the party at its end." },
          realm: { type: "string", description: "The land to lies in, when to is new." },
          water: WATER_PROPERTY,
          meal: MEAL_PROPERTY,
          reason: { type: "string", description: "Short note on the journey." },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "pass_time",
      description:
        "Move the in-world clock forward (waiting until an hour, hours of talk or work); a night's sleep is take_rest. Travel, rests and downtime move the clock themselves. Time only moves forward.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          amount: { type: "integer", minimum: 1, description: "How much time passes." },
          unit: {
            type: "string",
            enum: ["minutes", "hours", "days", "weeks"],
            description: "Unit of the amount. Default: 'hours'.",
          },
          until: { type: "string", description: "Or the clock time to wait until: '23:00'." },
          water: WATER_PROPERTY,
          meal: MEAL_PROPERTY,
          reason: { type: "string", description: "Short note on what filled the time." },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_weather",
      description:
        "Change the weather over the table. The server rolls weather on its own at each dawn and on long journeys; call this when your story changes it instead (a storm rolls in, the rain stops), so the board and the sound follow. Rain and fog cut what anyone sees and give disadvantage on Perception by sight; a gale gives disadvantage on ranged attacks past 30 feet; frigid or hot air is a hazard on a long march; the board's light follows the sky outdoors.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          sky: {
            type: "string",
            enum: ["clear", "overcast", "rain", "storm", "snow", "fog", "wind"],
          },
          temperature: { type: "string", enum: ["frigid", "cold", "mild", "warm", "hot"] },
          wind: { type: "string", enum: ["calm", "breeze", "gale"] },
          precipitation: {
            type: "integer",
            minimum: 0,
            maximum: 3,
            description: "0 none, 1 light, 2 steady, 3 heavy. Default: from the sky.",
          },
          reason: { type: "string", description: "Short in-fiction cause." },
        },
        required: ["sky"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "show_title",
      description:
        "Put a title card on every screen for a moment: a chapter name, a place the party arrives at, a dramatic reveal. Chapters, fights and dawns already show their own cards; call it for a beat that deserves one.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          title: { type: "string", description: "A few words in display type." },
          subtitle: { type: "string", description: "One line under it." },
          tone: {
            type: "string",
            enum: ["gold", "ember", "dawn", "plain"],
            description: "Gold for wonder or a chapter, ember for danger, dawn for relief.",
          },
        },
        required: ["title"],
      },
    },
  },
];

const weatherSchema = z.object({
  sky: z.enum(["clear", "overcast", "rain", "storm", "snow", "fog", "wind"]),
  temperature: z.enum(["frigid", "cold", "mild", "warm", "hot"]).optional(),
  wind: z.enum(["calm", "breeze", "gale"]).optional(),
  precipitation: z.coerce.number().int().min(0).max(3).optional(),
  reason: z.string().optional(),
});

export function handleSetWeather(campaign: Campaign, rawArguments: string): ToolResult {
  let args: z.infer<typeof weatherSchema>;
  try {
    args = weatherSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: set_weather needs a sky.", error, rawArguments);
  }
  const current = getClock(campaign.id).weather;
  const precipitation =
    args.precipitation ??
    (args.sky === "storm" ? 3 : args.sky === "rain" ? 2 : args.sky === "snow" ? 2 : 0);
  const weather: Weather = {
    sky: args.sky,
    temperature: args.temperature ?? current?.temperature ?? "mild",
    wind: args.wind ?? (args.sky === "storm" || args.sky === "wind" ? "gale" : current?.wind ?? "calm"),
    precipitation: precipitation as Weather["precipitation"],
  };
  const scene = refreshSky(campaign.id, { force: weather });
  const sentence = describeWeather(weather);
  tableNote(campaign, `${sentence}${args.reason ? ` ${args.reason}` : ""}`);
  return {
    ok: true,
    weather: sentence,
    ...(scene ? { light: scene.isDark ? "dark" : scene.dayPart === "dawn" || scene.dayPart === "dusk" ? "twilight" : "daylight" } : {}),
    note: "The board's light, Perception, ranged attacks and travel now follow this sky.",
  };
}

const titleSchema = z.object({
  title: z.string().trim().min(1).max(60),
  subtitle: fittedText(120).optional(),
  tone: z.enum(["gold", "ember", "dawn", "plain"]).optional(),
});

export function handleShowTitle(campaign: Campaign, rawArguments: string): ToolResult {
  let args: z.infer<typeof titleSchema>;
  try {
    args = titleSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: show_title needs a title.", error, rawArguments);
  }
  publishTitleCard(campaign.id, {
    title: args.title,
    ...(args.subtitle ? { subtitle: args.subtitle } : {}),
    tone: args.tone ?? "gold",
  });
  return { ok: true, shown: args.title };
}

function resolveTargets(
  ids: unknown,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): CharacterSheet[] {
  if (!Array.isArray(ids) || !ids.length) {
    return sheets;
  }
  const out: CharacterSheet[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const sheet = resolveSheetRef(typeof id === "string" ? id : undefined, sheets, sheetsById);
    if (sheet && !seen.has(sheet.id)) {
      seen.add(sheet.id);
      out.push(sheet);
    }
  }
  return out;
}

// ---- roll_treasure ----

const treasureSchema = z.object({
  cr: z.coerce.number().min(0).max(30),
  characterIds: z.array(z.string()).optional(),
  individual: z.coerce.boolean().optional(),
  reason: z.string().optional(),
});

// The hoards a turn has paid, by what its call named: the CR, whether it is
// one foe's pocket money, who shares it, and the reason. No record the
// engine keeps says which hoard a roll was for, so a later turn's call is a
// new hoard; but the same call twice in one turn is the model sending it
// again (a retry, a batch that repeated a line), and it used to roll and pay
// the coin a second time. It is answered with the first payout, from the
// turn's own ledger (turn-marks.ts), which a restart remembers.
function hoardKey(args: z.infer<typeof treasureSchema>, recipients: CharacterSheet[]): string {
  const ids = recipients.map((sheet) => sheet.id).sort().join(",");
  return [args.cr, args.individual ? "pocket" : "hoard", ids, textKey(args.reason ?? "")].join("|");
}

export function handleRollTreasure(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  let args: z.infer<typeof treasureSchema>;
  try {
    args = treasureSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: roll_treasure needs a cr.", error, rawArguments);
  }
  const recipients = resolveTargets(args.characterIds, sheets, sheetsById);
  if (!recipients.length) {
    return { error: "No characters to receive treasure; use characterIds from GAME STATE.", retry: true };
  }
  const key = hoardKey(args, recipients);
  const already = turnLedger(campaign.id, turn.id, `roll_treasure:${key}`);
  if (already) {
    return {
      ...already,
      repeat: true,
      note: `This hoard was already rolled and paid this turn (${String(already.totalGold)} gp in all); nothing more was paid. A second, different hoard needs its own reason.`,
    };
  }
  const tier = treasureTierForCr(args.cr);
  const { dice, mult } = treasureGoldRoll(tier, Boolean(args.individual));
  const gold = wordedCard(campaign, turn, null, "custom", dieParts(dieSaid(mult === 1 ? "treasure" : "treasure_times", { dice, ...(mult === 1 ? {} : { at: mult }) })), dice, null).total * mult;
  const share = Math.floor(gold / recipients.length);
  const reason = (args.reason ?? "").trim() || "treasure";
  const paid: Array<{ name: string; gold: number }> = [];
  if (share > 0) {
    for (const sheet of recipients) {
      applyDmMutation(
        campaign,
        turn.id,
        "modify_gold",
        JSON.stringify({ characterId: sheet.id, delta: share, reason }),
        sheets,
        sheetsById,
      );
      paid.push({ name: sheet.name, gold: share });
    }
  }
  // One foe's pocket is coin; the magic items are a hoard's (the reference
  // calculator says the same). A CR 5 purse used to suggest a magic item.
  const items = args.individual ? 0 : hoardItemCount(tier);
  const result = {
    ok: true,
    tier,
    totalGold: share * recipients.length,
    perCharacter: paid,
    suggestedMagicItems: items,
    note:
      (share > 0
        ? `${share} gp paid to each of ${recipients.length}; the server moved the coin.`
        : "This challenge yields no coin.") +
      (items
        ? ` A hoard this size tends to hold about ${items} magic item${items === 1 ? "" : "s"}; hand any out with grant_item.`
        : ""),
  };
  writeTurnLedger(campaign.id, turn.id, `roll_treasure:${key}`, result);
  return result;
}

// ---- damage_object ----

// A character's own attack against an object's AC, and damage the object
// keeps between blows when it is named (src/lib/dm/object-damage.ts).
//
// Out of a fight, a character at a named object works until it breaks
// (SRD 5.1, Objects: "given enough time and the right tools, characters can
// destroy any destructible object"). One blow used to be the whole attempt
// unless the call asked for more: a half-orc with a crowbar, no foe near and
// all the time in the world, missed a small brass thing once (11 against AC
// 19) and the table was told "the metal was not made to break" (arc run
// 2026-12-26, F171). Now a few blows are rolled for real, and what is left
// gives way after the time the rest of the work takes, which the clock
// moves by. It fails outright only when the weapon cannot harm the object
// at all (damage it is immune to, a threshold above the hardest blow, a net
// that only a blade cuts). `blows` is the GM's way to say something presses:
// 1 is a single blow. In a fight nothing changes: a blow a call, on a turn.

// How many blows are rolled for real before the rest is told as time: more
// than this drew a roll card each and decided nothing the time does not.
const WORKED_BLOWS = 5;
// A round a blow (SRD 5.1, The Order of Combat: a round is 6 seconds).
const BLOW_SECONDS = 6;
// The longest the work runs by itself. Past an hour it is the players'
// choice to spend the day on it, so the GM is told how long it looks and
// nothing more is struck.
const WORK_MINUTES_MOST = 60;

export function handleDamageObject(
  rawArguments: string,
  campaign: Campaign | null = null,
  turn: DmTurn | null = null,
): Record<string, unknown> {
  let raw: unknown;
  try {
    raw = JSON.parse(rawArguments || "{}");
  } catch {
    return damageObject(campaign, turn, rawArguments);
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return damageObject(campaign, turn, rawArguments);
  }
  const sent = raw as Record<string, unknown>;
  const named = typeof sent.name === "string" && Boolean(sent.name.trim());
  // With time to spare: a character, a named object, no fight, and no word
  // from the GM that it is one blow.
  const withTime = !("blows" in sent) && named && typeof sent.characterId === "string" && Boolean(sent.characterId.trim()) && campaign !== null && !getActiveEncounter(campaign.id);
  if (!("blows" in sent) && !withTime) {
    return damageObject(campaign, turn, rawArguments);
  }
  const blows = withTime ? { success: true as const, data: WORKED_BLOWS } : z.coerce.number().int().min(1).max(MAX_BLOWS).safeParse(sent.blows);
  if (!blows.success) {
    return { error: `blows is how many blows to strike, 1 to ${MAX_BLOWS}.`, retry: true };
  }
  const blow = Object.fromEntries(Object.entries(sent).filter(([key]) => key !== "blows"));
  if (blows.data === 1) {
    return damageObject(campaign, turn, JSON.stringify(blow));
  }
  if (!named) {
    return { error: "Several blows strike the same object: name it, so its damage adds up between them. Nothing was rolled.", retry: true };
  }
  if (campaign && getActiveEncounter(campaign.id)) {
    return { error: "In a fight each blow is one of the character's attacks: one blow a call, on their turn. Nothing was rolled.", retry: true };
  }
  // What the blows can do at all, asked before the first is struck: a thing
  // the weapon cannot harm is told so, with no roll card for a blow that
  // could never count.
  const odds = withTime ? damageObject(campaign, turn, JSON.stringify(blow), true) : null;
  // An answer with no odds in it is the whole answer: the call was at fault,
  // or the object is already broken and there is nothing to strike.
  if (odds && !odds.odds) {
    return odds;
  }
  const reading = (odds?.odds ?? null) as ObjectOdds | null;
  const struck: Record<string, unknown>[] = [];
  // Damage the object is immune to never adds up: one blow says so, and
  // nineteen more drew nineteen roll cards of nothing.
  let immune = false;
  for (let count = 0; count < (reading && !reading.canHarm ? 1 : blows.data); count += 1) {
    const result = damageObject(campaign, turn, JSON.stringify(blow));
    struck.push(result);
    immune = result.immune === true;
    if (typeof result.error === "string" || result.broken === true || immune || (result.damage === undefined && result.hit === undefined)) {
      break;
    }
  }
  const last = struck[struck.length - 1];
  if (typeof last.error === "string") {
    return struck.length === 1 ? last : { ...last, blows: struck };
  }
  const kept = last.damageTaken !== undefined ? { damageTaken: last.damageTaken, hpLeft: last.hpLeft } : {};
  if (!withTime || !campaign || !reading) {
    return {
      ok: true,
      blows: struck,
      broken: last.broken === true,
      ...kept,
      note:
        last.broken === true
          ? `It breaks on blow ${struck.length}. Narrate the blows and it giving way.`
          : immune
            ? "It is immune to that damage, so no blow of it can break it. Narrate it holding."
            : `${struck.length} blows and it still stands. Narrate the effort.`,
    };
  }
  if (!reading.canHarm) {
    return {
      ok: true,
      blows: struck,
      broken: false,
      ...kept,
      note: `No amount of this can break it: ${reading.why}. Narrate it holding, and that it will take another way (another tool, another kind of force, a key).`,
    };
  }
  // The blows it would still take, by what one comes to on average.
  const hpLeft = last.broken === true ? 0 : Number(last.hpLeft ?? reading.hpLeft);
  const more = hpLeft > 0 ? Math.ceil(hpLeft / Math.max(reading.perBlow, 0.01)) : 0;
  const minutes = Math.max(1, Math.ceil(((struck.length + more) * BLOW_SECONDS) / 60));
  if (minutes > WORK_MINUTES_MOST) {
    return {
      ok: true,
      blows: struck,
      broken: false,
      ...kept,
      note: `It can be broken this way, but at this rate it is about ${describeDuration(minutes)} of work. Nothing more was struck and no time passed: tell the players how long it looks, and let them choose (pass_time for the hours, then strike again).`,
    };
  }
  // What is left gives way: the same door the blows came through, so the
  // board, a wall's section or a net is settled as a last blow settles it.
  const gave = more > 0 ? damageObject(campaign, turn, JSON.stringify({ name: sent.name, section: sent.section, bound: sent.bound, damage: String(Math.max(hpLeft, Number(sent.threshold) || 0, 1) * 4), damageType: reading.type || "bludgeoning" })) : last;
  // Blows that broke it as they were rolled took a few breaths, and no clock
  // moves for those: only the work past them is time the table is told of.
  const passed = more > 0 ? handlePassTime(campaign, turn?.id ?? "", JSON.stringify({ amount: minutes, unit: "minutes", reason: String(sent.reason ?? "").trim() || `breaking ${String(sent.name).trim()}` }), listSheets(campaign.id)) : null;
  const clock = passed && typeof passed.error !== "string" ? { passed: passed.passed, now: passed.now } : {};
  return {
    ok: true,
    blows: struck,
    broken: gave.broken === true,
    damageTaken: gave.damageTaken,
    hpLeft: gave.hpLeft,
    ...(Array.isArray(gave.notes) && gave !== last ? { notes: gave.notes } : {}),
    ...clock,
    note:
      gave.broken !== true
        ? `${struck.length} blows and it still stands. Narrate the effort.`
        : more > 0
          ? `With nothing pressing they keep at it, and it breaks after about ${describeDuration(minutes)} of work. Narrate the effort and it giving way${"now" in clock ? "; the clock has moved" : ""}.`
          : `It breaks on blow ${struck.length}. Narrate the blows and it giving way.`,
  };
}

// ---- travel ----

const travelSchema = z.object({
  days: z.coerce.number().int().min(1).max(MAX_TRAVEL_DAYS).optional(),
  // At least an hour: a leg of none moved no clock and still answered as
  // time spent on the road, which the untold-time check took for travel.
  hours: z.coerce.number().int().min(1).max(48).optional(),
  miles: z.coerce.number().min(0.1).max(200).optional(),
  terrain: z.enum(["normal", "difficult"]).optional(),
  land: z.enum(NATURAL_TERRAINS).optional(),
  pace: z.enum(["fast", "normal", "slow"]).optional(),
  aboard: z.enum(CONVEYANCES).optional(),
  characterIds: z.array(z.string()).optional(),
  water: z.enum(["plenty", "half", "none"]).optional(),
  meal: mealArg.optional(),
  reason: z.string().optional(),
  to: z.string().trim().max(80).optional(),
  realm: z.string().trim().max(80).optional(),
  // Offered to nobody (the 48K tool budget): a known crossing has its own
  // kind, a new one is a sea route, and a pass or a portal is charted from
  // the realms screen. Kept for a caller that knows the way it means.
  by: z.enum(["sea", "road", "portal"]).optional(),
  // The players, told the price, chose to march on past 8 hours in a day
  // (unaskedForcedMarch below).
  forcedMarch: z.boolean().optional(),
});

// A system line in the transcript, the same shape every other engine uses to
// tell the table something happened without the model having to say it.
function tableNote(campaign: Campaign, content: string) {
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({
    campaignId: campaign.id,
    seq,
    authorType: "system",
    glyph: "cue-bell",
    content,
  });
  publishWithSeq(campaign.id, seq, "message_added", { message });
}

const passTimeSchema = z.object({
  amount: z.coerce.number().int().min(1).max(10000).optional(),
  unit: z.enum(ADVANCE_UNITS).default("hours"),
  // A clock time to wait until, in place of an amount ("23:00").
  until: fittedText(20).optional(),
  water: z.enum(["plenty", "half", "none"]).optional(),
  meal: mealArg.optional(),
  reason: fittedText(200).optional(),
});

// Moving the in-world clock without travelling anywhere: waiting out a
// storm, a night in an inn, a week of downtime. Travel and rests move it
// themselves, so this is for the time nothing else accounts for.
//
// Time only ever moves forward here: a clock that could run backwards would
// silently un-expire conditions and rests. Undoing a passage of time is
// "Revert this turn" (audit/revert-turn): the turn's moves are kept
// (src/lib/db/clock-moves.ts), and the revert puts the instant back with the
// sheet changes the time made, all audited (issue #622).
// "1 hour passes", "10 minutes pass", "3 hours 20 minutes pass": singular
// only for one of one unit.
function passVerb(minutes: number): string {
  return [1, 60, MINUTES_PER_DAY, 7 * MINUTES_PER_DAY].some((unit) => unit === Math.round(minutes)) ? "passes" : "pass";
}

export function handlePassTime(
  campaign: Campaign,
  turnId: string,
  rawArguments: string,
  sheets: CharacterSheet[],
): ToolResult {
  let args: z.infer<typeof passTimeSchema>;
  try {
    args = passTimeSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    const refused = badArguments(`Invalid arguments: pass_time needs an amount and a unit, or until with a clock time.`, error, rawArguments);
    return { ...refused, error: `${refused.error}${mealRefused(rawArguments) ? ` ${MEAL_REFUSAL}` : ""}` };
  }
  // "Wait until 11 at night" is a clock time, and the sum to it is the
  // server's: asked for hours, a storyteller told to wait until evening slept
  // the party at once instead (arc run 2026-12-26, #27).
  const untilMinute = args.until?.trim() ? clockTimeOf(args.until) : null;
  if (args.until?.trim() && untilMinute === null) {
    return { error: `pass_time's until is a clock time such as "23:00" or "6am"; "${args.until.trim()}" is not one. Send it again, or an amount and a unit. Nothing moved: the clock is as it was.`, retry: true };
  }
  if (untilMinute === null && args.amount === undefined) {
    return { error: `pass_time needs an amount (with a unit), or until with a clock time such as "23:00". Nothing moved: the clock is as it was.`, retry: true };
  }
  const span = untilMinute !== null ? advance(0, minutesUntil(getClock(campaign.id).instant, untilMinute), "minutes") : advance(0, args.amount ?? 1, args.unit);
  if ("error" in span) {
    return span;
  }
  // Mid-crossing, the days at sea are the voyage's (issue 1352): waiting
  // them out would skip its weather, its disturbances and its camp, and
  // used to be the cheaper way to cross an ocean.
  const underway = getClock(campaign.id).journey;
  if (underway && span.minutes >= 8 * 60) {
    return {
      error: `The party is crossing to ${underway.to} with ${Math.ceil(underway.milesLeft)} miles to go: days on that crossing are travel (to "${underway.to}"), not time waited out. Nothing moved: the clock is as it was.`,
      refused: "rules",
    };
  }
  if (args.water) {
    setWaterRation(campaign.id, args.water);
  }
  const before = getClock(campaign.id);
  // Whether something finds them while they wait is asked first, so the clock
  // stops where it happens and the rest of the wait is theirs to go on with
  // (arc run 2026-12-28, #33). A wait of days is not cut into pieces: what
  // comes, comes as it ends. The off-screen world moves once per four hours,
  // the same rate travel uses.
  const stretches = Math.min(24, Math.floor(span.minutes / (4 * 60)));
  const found = stretches > 0 ? rollDisturbance(campaign.id, { minutes: span.minutes, stretches, step: 60 }) : null;
  const waited = found !== null && span.minutes <= MINUTES_PER_DAY ? found : span.minutes;
  // Every character's lifestyle is charged for the dawns below, so those
  // dawns feed whoever keeps one up.
  const lifestyle = Object.fromEntries(listSheets(campaign.id).map((sheet) => [sheet.id, 0]));
  // A whole day waited out is a day slept through: each ends in the night's
  // long rest for the party (rest-benefits.ts), with no more time and no
  // second lifestyle. A night alone is take_rest.
  const what = found !== null ? whatFinds(campaign.id, "wait") : "";
  const moved = passRestingDays(campaign, turnId, sheets, waited, { meal: Boolean(args.meal), lifestyle }, args.reason?.trim() || "the days waited out");
  if ("error" in moved) {
    return moved;
  }
  // Time spent anywhere but the road ends the march and its pace.
  setTravelPace(campaign.id, null);
  // Each dawn that passes in town is a day of each character's lifestyle
  // (src/lib/dm/lifestyle.ts); a character with none chosen pays nothing.
  const dawns = dawnsBetween(before.instant, moved.clock.instant);
  const living = dawns
    ? listSheets(campaign.id).map((sheet) => chargeLifestyle(campaign, sheet.id, dawns)?.line).filter((line): line is string => Boolean(line))
    : [];
  const ticks = Math.min(24, Math.floor(moved.minutes / (4 * 60)));
  if (ticks > 0) {
    tickWorldTimeskip(campaign.id, ticks);
  }
  // The sky moves with the clock: a new day rolls new weather.
  const sky = refreshSky(campaign.id, { before, minutes: moved.minutes });
  tableNote(
    campaign,
    `${describeDuration(moved.minutes)} ${passVerb(moved.minutes)}${args.reason?.trim() ? `: ${asSentence(args.reason)}` : "."} It is now ${describeInstant(moved.clock.calendar, moved.clock.instant)}.${restingDaysLine(moved.rests)}${foundLine(what)}`,
  );
  return {
    ok: true,
    passed: describeDuration(moved.minutes),
    now: describeInstant(moved.clock.calendar, moved.clock.instant),
    ...(sky?.summary ? { weather: sky.summary } : {}),
    ...(living.length ? { lifestyle: living } : {}),
    ...restingDaysResult(moved.rests),
    // Rolled by the server as the time passed; narrate what they decided.
    ...(moved.deathSaves.length ? { deathSaves: moved.deathSaves } : {}),
    // A commanded undead's hourly save (ar-ws-command-hours.ts), rolled the same way.
    ...(moved.hourSaves.length ? { hourlySaves: moved.hourSaves } : {}),
    // A charm that ran out in it (mind-hold.ts).
    ...(moved.mindsFreed.length ? { spellsEnded: moved.mindsFreed } : {}),
    // Something found the party while the time passed (world-tick-logic.ts).
    ...(found !== null ? { disturbed: disturbanceNote("wait", describeDuration(waited), waited < span.minutes ? describeDuration(span.minutes - waited) : null, what) } : {}),
  };
}

// The journey's own line in the chronicle, as a rest and pass_time post
// theirs. It goes last, after the death saves the hours rolled (settleDying
// posts them inside advanceClock) and any forced-march saves.
function journeyNote(campaign: Campaign, minutes: number | null, reason: string | undefined, now: string, what: string) {
  const length = minutes ? ` for ${describeDuration(minutes)}` : "";
  const why = reason?.trim() ? `: ${asSentence(reason)}` : ".";
  tableNote(campaign, `The party travels${length}${why}${now ? ` It is now ${now}.` : ""}${foundLine(what)}`);
}

// What found them, where the table reads it (found-them-logic.ts): a journey
// that stopped was told as a quiet one, and nobody could know.
function foundLine(what: string): string {
  return what ? ` Something finds them: ${what}.` : "";
}

export function handleTravel(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  let args: z.infer<typeof travelSchema>;
  try {
    args = travelSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    const refused = badArguments(`Invalid arguments: travel needs hours or miles.`, error, rawArguments);
    return { ...refused, error: `${refused.error}${mealRefused(rawArguments) ? ` ${MEAL_REFUSAL}` : ""}` };
  }
  // Who travels, settled before anything moves. A forced march with no
  // traveller used to find out only after the clock, the world, the sky and
  // the water had moved, and its retry moved them all again.
  let travellers = resolveTargets(args.characterIds, sheets, sheetsById);
  if (!travellers.length) {
    return args.characterIds?.length
      ? { error: "No traveller: characterIds names nobody at this table. Use characterIds from GAME STATE, or leave it out for the whole party. Nothing moved: the clock and the march are as they were.", retry: true }
      : { error: "Nobody at this table can travel: it has no characters yet. Nothing moved: the clock and the march are as they were.", refused: "rules" };
  }
  // What is left of a journey something stopped (stopped-journey.ts): with no
  // length given the party goes on with it. What stopped it in this very reply
  // has not been played yet. A person at the console decides that themselves.
  const before = stoppedJourney(campaign.id);
  if (turn.actor === "ai" && before?.what && before.turnId === turn.id) {
    return {
      error: `The journey has just stopped for this: ${before.what}. The table has read it. Nothing moved: the clock and the march are as they were. Tell it now and give the players their turn; the way goes on in a later reply, once it is played or has passed them by.`,
      refused: "rules",
    };
  }
  const goesOn = args.days === undefined && args.hours === undefined && args.miles === undefined && !args.to && before ? before : null;
  if (goesOn) {
    args = { ...travelSchema.parse(continued(goesOn, sheets)), ...args };
    travellers = resolveTargets(args.characterIds, sheets, sheetsById);
  } else if (turn.actor === "ai") {
    const asked = journeyAsked(campaign.id, getCurrentLocation(campaign.id), args.reason ?? "", arrivedThisTurn(campaign.id) !== null);
    if (asked) {
      return asked;
    }
  }
  if (args.days !== undefined && args.miles !== undefined) {
    return { error: "travel takes days (with hours, how long they walk each day), hours or miles. Nothing moved: the clock and the march are as they were.", retry: true };
  }
  const restHours = restMinutes(nightRest(campaign), campaign.gameSettings.variantRules.restVariant) / 60;
  if (args.days !== undefined && args.hours !== undefined && args.hours + restHours > 24) {
    return { error: `${args.hours} hours on the road each day leave no ${describeDuration(restHours * 60)} for the night's rest. Send days with ${24 - restHours} hours or fewer. Nothing moved: the clock and the march are as they were.`, retry: true };
  }
  // A crossing to another realm, or the rest of one under way (issue 1352,
  // src/lib/dm/realm-travel.ts): its days run through the same day-and-camp
  // chain as any journey, and the party lands only when the miles are gone.
  const crossing = planCrossing(campaign, args, travellers);
  if (crossing && "error" in crossing) {
    return crossing;
  }
  if (crossing) {
    if (crossing.days === 0) {
      const settled = settleCrossing(campaign, crossing, 0);
      return { ok: true, crossed: true, ...(settled.arriveAt ? { arriveAt: settled.arriveAt } : {}), note: settled.note };
    }
    const { to: _to, realm: _realm, by: _by, hours: _hours, miles: _miles, ...rest } = args;
    void [_to, _realm, _by, _hours, _miles];
    const voyage = travelDays(campaign, turn, { ...rest, days: crossing.days, aboard: crossing.aboard ?? args.aboard }, travellers, sheets, sheetsById);
    // The miles of the days sailed, and of the hours of a day something cut
    // short.
    const travelled = roadHours(voyage) / dayOnTheRoad(campaign, crossing.aboard ?? args.aboard);
    const settled = settleCrossing(campaign, crossing, travelled);
    return {
      ...voyage,
      milesLeft: settled.milesLeft,
      ...(settled.arriveAt ? { arriveAt: settled.arriveAt } : {}),
      note: `${typeof voyage.note === "string" ? `${voyage.note} ` : ""}${settled.note}`,
    };
  }
  if (turn.actor === "ai" && !args.aboard) {
    const riding = ridingHere(campaign.id);
    args = riding ? { ...args, aboard: riding } : args;
  }
  const gone = args.days !== undefined ? travelDays(campaign, turn, { ...args, days: args.days }, travellers, sheets, sheetsById) : travelStretch(campaign, turn, args, travellers, sheets, sheetsById);
  const dayHours = args.days === undefined ? 0 : sailsThroughTheNight(args.aboard) ? dayOnTheRoad(campaign, args.aboard) : (args.hours ?? NORMAL_TRAVEL_HOURS);
  return rememberRest(campaign.id, turn.id, { ...args, ids: args.characterIds ?? [] }, { before, goesOn: goesOn !== null, dayHours, gone });
}

// The rest a camp of the road holds: the long one, or a short where a long
// rest is longer than the night (Gritty Realism's week).
function nightRest(campaign: Campaign): "long" | "short" {
  return restMinutes("long", campaign.gameSettings.variantRules.restVariant) <= CAMP_MINUTES ? "long" : "short";
}

// The hours of a day under way. A ship crewed to stand watches sails on
// through the evening and the night (src/lib/srd/travel.ts
// sailsThroughTheNight): each day is under way for the hours the night's rest
// leaves, and the rest is taken aboard while she sails on. A walked day, a
// wagon's or a rowboat's is 8 hours.
function dayOnTheRoad(campaign: Campaign, aboard: z.infer<typeof travelSchema>["aboard"]): number {
  const restHours = restMinutes(nightRest(campaign), campaign.gameSettings.variantRules.restVariant) / 60;
  return sailsThroughTheNight(aboard) ? Math.max(NORMAL_TRAVEL_HOURS, Math.floor(24 - restHours)) : NORMAL_TRAVEL_HOURS;
}

function roadHours(journey: ToolResult): number {
  const legs = Array.isArray(journey.legs) ? (journey.legs as ToolResult[]) : [];
  return legs.reduce((sum, leg) => sum + (typeof leg.hours === "number" ? leg.hours : 0), 0);
}

// The hours each traveller can still walk today with none of them on a
// forced march, `most` at the outside.
function hoursLeftToday(travellers: readonly CharacterSheet[], clock: ReturnType<typeof getClock>, most: number): number {
  let hours = most;
  for (const sheet of travellers) {
    const earlier = (clock.marched ?? []).filter((leg) => leg.ids.includes(sheet.id));
    while (hours > 0) {
      const span = forcedMarchSpan(earlier, clock.instant + hours * 60, hours, clock.longRests?.[sheet.id]);
      if (span.to < span.from) {
        break;
      }
      hours -= 1;
    }
  }
  return hours;
}

function travelDays(
  campaign: Campaign,
  turn: DmTurn,
  args: z.infer<typeof travelSchema> & { days: number },
  travellers: CharacterSheet[],
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  const variant = campaign.gameSettings.variantRules.restVariant;
  const night = nightRest(campaign);
  const sailing = sailsThroughTheNight(args.aboard);
  const rest = restMinutes(night, variant);
  const dayHours = sailing ? dayOnTheRoad(campaign, args.aboard) : (args.hours ?? NORMAL_TRAVEL_HOURS);
  const nightMiles = sailing ? Math.round((vesselMph(args.aboard) ?? 0) * (rest / 60) * 2) / 2 : 0;
  const legs: ToolResult[] = [];
  const nights: ToolResult[] = [];
  // The evening in camp, then the night's rest to the next morning. The world
  // and the sky move with the evening as with pass_time. A ship under sail
  // spent the evening in the day's leg. False when the journey stops there.
  const camp = (minutes: number): boolean => {
    if (!sailing && minutes > rest) {
      const dusk = getClock(campaign.id);
      const evening = advanceClock(campaign.id, minutes - rest, "minutes", { resting: true });
      if ("error" in evening) {
        return false;
      }
      tickWorldTimeskip(campaign.id, Math.max(1, Math.floor(evening.minutes / (4 * 60))));
      refreshSky(campaign.id, { before: dusk, minutes: evening.minutes });
    }
    // Only the travellers camp: whoever stayed behind rests on their own.
    const slept = handleTakeRest(campaign, turn.id, JSON.stringify({ kind: night, reason: sailing ? "the night aboard" : "the night's camp" }), travellers, sheetsById, null, true);
    nights.push(sailing && typeof slept.error !== "string" ? { ...slept, sailedOn: nightMiles } : slept);
    return typeof slept.error !== "string" && typeof slept.disturbed !== "string";
  };
  // The first day is what is left of today: a party that had walked an hour
  // that morning was sent eight more, refused as a forced march, and then
  // marched it on the call sent again (arc run 2026-12-28, #14). The camp
  // after a day cut short runs to the morning.
  const today = args.aboard || args.forcedMarch || dayHours > NORMAL_TRAVEL_HOURS ? dayHours : hoursLeftToday(travellers, getClock(campaign.id), dayHours);
  let onTheRoad = true;
  // The players chose to push on for the days this call names, at the price
  // they were told: it holds from one day to the next until a save fails.
  let chosen = false;
  if (today < 1) {
    onTheRoad = camp(minutesToMorning(campaign, travellers, rest));
  }
  for (let count = 1; onTheRoad && count <= args.days; count += 1) {
    const hours = count === 1 && today >= 1 ? today : dayHours;
    // The meal is the journey's first: it covers one dawn, not one a day.
    const leg = travelStretch(campaign, turn, { ...args, hours, meal: count === 1 ? args.meal : undefined }, travellers, sheets, sheetsById, chosen);
    legs.push(leg);
    chosen = args.forcedMarch === true && leg.forcedMarch === true && !(leg.results as Array<{ failed?: boolean }> | undefined)?.some((entry) => entry.failed);
    // Something that finds the party on the road or in camp stops the
    // journey there: the table plays it out before the road goes on.
    // So does a forced march a failed save halted: the players choose there.
    if (typeof leg.error === "string" || typeof leg.disturbed === "string" || leg.halted === true || count === args.days) {
      break;
    }
    onTheRoad = camp(hours < dayHours ? minutesToMorning(campaign, travellers, rest) : (24 - hours) * 60);
  }
  // A first day refused moved nothing: its refusal is the answer.
  if (legs.length === 1 && !nights.length && typeof legs[0].error === "string") {
    return legs[0];
  }
  // A day a failed save halted, or something cut short, was not travelled whole.
  const haltedLeg = legs.find((leg) => leg.halted === true);
  const travelled = legs.filter((leg) => typeof leg.error !== "string" && leg.halted !== true && leg.stoppedAfter === undefined).length;
  const stopped = [...legs, ...nights].find((result) => typeof result.error === "string");
  const disturbed = [...legs, ...nights].map((result) => result.disturbed).find((note): note is string => typeof note === "string");
  // "1 night", never "1 nights".
  const nightsTold = nights.length === 1 ? "1 night" : `${nights.length} nights, each`;
  const shorter =
    today < 1
      ? " They had walked their 8 hours today, so they camped first."
      : today < dayHours
        ? ` The first day was ${today} hour${today === 1 ? "" : "s"}: they had walked the rest of its 8 already.`
        : "";
  return {
    ok: true,
    days: travelled,
    legs,
    nights,
    ...(disturbed ? { disturbed } : {}),
    ...(haltedLeg ? { halted: true } : {}),
    note: `${haltedLeg && !disturbed
      ? `The journey stopped on day ${legs.length} of ${args.days}: ${typeof haltedLeg.note === "string" ? haltedLeg.note : "a failed save halted the forced march."} The rest of the road is a new travel call once the players have chosen.`
      : disturbed
      ? `The journey stopped after ${travelled} of ${args.days} whole days, ${nights.length} ${nights.length === 1 ? "night" : "nights"} in camp: something found the party (disturbed). Narrate what was travelled up to it, then play it out.`
      : typeof stopped?.error === "string"
        ? `The journey stopped after ${travelled} of ${args.days} days: ${stopped.error} Narrate what was travelled.`
        : sailing
          ? `${args.days} days aboard the ${args.aboard}, under way day and night: ${nightsTold} with a ${night} rest aboard while she sailed on ${nightMiles} miles more. Narrate the voyage from the legs and the nights.`
          : `${args.days} days on the road, ${nightsTold} in camp with a ${night} rest. Narrate the journey from the legs and the nights.`}${shorter}`,
  };
}

// The camp after a day's walk that ended early, to first light: long enough
// for the night's rest, and for it to count.
function minutesToMorning(campaign: Campaign, travellers: CharacterSheet[], rest: number): number {
  const clock = getClock(campaign.id);
  const sunrise = skyMomentOf(clock).sun.sunrise;
  const ids = travellers.map((sheet) => sheet.id);
  return planRest({ start: clock.instant, length: rest, until: { minute: sunrise * 60, daybreak: true }, countsFrom: longRestCountsFrom(campaign.id, ids, 0), helps: true }).minutes;
}

// A leg the AI sends past a traveller's 8 hours of marching today, with no
// word that the players chose it, is refused before anything moves: a
// forced march costs a Constitution save each hour and a level of
// exhaustion on each failure. Qwen3.6-35B, told "marschiert zurück" at
// 17:00 after a day's 8 hours on the road, sent another 8: seven saves,
// six failed, exhaustion 6, and the hero died with no one asked
// (play-test 2026-12-19). A person running the table is not held, nor a
// leg ridden aboard.
//
// The players' word is `forcedMarch`, and it is taken once the price has been
// put to them in an earlier turn with the clock where it stood. The call sent
// again used to be their word by itself: "Seven hours a day" was answered
// with the same refused leg, eight forced hours and two failed saves (arc run
// 2026-12-28, #14). A restart forgets the question, and it is asked once more.
//
// The answer stays on record until the clock moves: a leg held for a
// player's own dice is run again from its start (held-call.ts), and with
// the answer struck off as it passed, the march the player had just rolled
// for was refused on that second run. A march halted by a failed save
// (forcedHourSaves) is the same question put by the road itself, so it is
// recorded here too and the players' "we push on" is not asked twice.
const marchesAsked = new Map<string, { instant: number; turnId: string }>();

// Whether the question was put in this turn and nothing has moved since: the
// road is the players' to choose, and what is cast for it waits on them.
export function marchAskedIn(campaignId: string, turnId: string): boolean {
  const asked = marchesAsked.get(campaignId);
  return asked?.turnId === turnId && asked.instant === toldInstant(getClock(campaignId));
}

function unaskedForcedMarch(
  campaignId: string,
  turn: DmTurn,
  args: z.infer<typeof travelSchema>,
  travellers: readonly CharacterSheet[],
  before: ReturnType<typeof getClock>,
  legHours: number,
  legMinutes: number,
): ToolResult | null {
  if (turn.actor !== "ai" || args.aboard) {
    return null;
  }
  const end = before.instant + legMinutes;
  let past = 0;
  let marched = 0;
  for (const sheet of travellers) {
    const span = forcedMarchSpan((before.marched ?? []).filter((earlier) => earlier.ids.includes(sheet.id)), end, legHours, before.longRests?.[sheet.id]);
    if (span.to >= span.from && span.to - span.from + 1 > past) {
      past = span.to - span.from + 1;
      // The hours behind them today: those past 8 after this leg, less the leg.
      marched = Math.max(0, span.to + NORMAL_TRAVEL_HOURS - legHours);
    }
  }
  if (!past) {
    return null;
  }
  const asked = marchesAsked.get(campaignId);
  // By told time (calendar.ts toldInstant): the minutes of the scene in
  // which the players answered are not the clock having moved on.
  const told = Boolean(asked && asked.instant === toldInstant(before) && asked.turnId !== turn.id);
  if (told && args.forcedMarch === true) {
    return null;
  }
  if (told) {
    return {
      error: `This leg is a forced march: ${past} hour${past === 1 ? "" : "s"} of it past 8 today. The players were told its price last turn. If their newest posts choose to push on, send this call again with forcedMarch true; if they stop or camp, a shorter leg or take_rest. Nothing moved: the clock and the march are as they were.`,
      retry: true,
    };
  }
  marchesAsked.set(campaignId, { instant: toldInstant(before), turnId: turn.id });
  const left = Math.max(0, legHours - past);
  // With the day's 8 hours already marched there is no shorter leg to offer
  // ("stop after no more marching"). Naming a destination is not the choice,
  // which is what the play-test's "marschiert zurück" was, so a table that
  // did say it would push on is told the price once and asked to confirm,
  // as a GM would before a march that can kill.
  const choices = left ? `camp first (take_rest), stop after ${left} hour${left === 1 ? "" : "s"}, or push on` : "camp first (take_rest) or push on";
  return {
    error: `This leg is a forced march: the travellers have marched ${marched} hours today, and ${legHours} more would take ${past} hour${past === 1 ? "" : "s"} past 8, each a Constitution save that costs a level of exhaustion on a failure, and the march halts at the first one failed. Nothing moved: the clock and the march are as they were. Tell the players that price and ask whether they ${choices}; the choice is theirs, so end this reply on the question. Once they answer that they push on, send this call again with forcedMarch true.`,
    retry: true,
  };
}

// The saves of a leg's hours past 8, rolled hour by hour before the leg
// moves anything, so the march halts at the first hour anyone fails: the
// travellers stop there and the players choose again, as a table does when
// the GM calls for the ninth hour's save. Rolled all at once, one "we push
// on" was seven saves in a row, six failed, and a hero dead of exhaustion
// with no chance to stop (play-test 2026-12-19). A traveller who had
// marched less of the day rolls only for their own hours past 8, the last
// of the leg. One at 0 hit points is carried, not marching, and rolls none:
// their death saves are the road's hours to roll (clock.ts), after these.
// Null for a leg that adds no hour past 8.
function forcedHourSaves(
  campaign: Campaign,
  turn: DmTurn,
  travellers: readonly CharacterSheet[],
  before: ReturnType<typeof getClock>,
  legHours: number,
  legMinutes: number,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): { saves: Map<string, HourSave[]>; hours: number; halted: boolean } | null {
  const end = before.instant + legMinutes;
  const spans = travellers.map((sheet) => ({
    sheet,
    span: forcedMarchSpan((before.marched ?? []).filter((earlier) => earlier.ids.includes(sheet.id)), end, legHours, before.longRests?.[sheet.id]),
  }));
  const most = Math.max(0, ...spans.map(({ span }) => span.to - span.from + 1));
  if (!most) {
    return null;
  }
  const saves = new Map<string, HourSave[]>();
  for (let step = 1; step <= most; step += 1) {
    let failed = false;
    for (const { sheet: stale, span } of spans) {
      // Their own hour past 8 at this hour of the leg, if they have reached one.
      const hour = span.to - (most - step);
      const sheet = getSheetById(stale.id) ?? stale;
      if (hour < span.from || sheet.deathSaves?.dead || sheet.currentHp <= 0) {
        continue;
      }
      const [save] = hourlyConSaves({
        campaign,
        turn,
        sheet,
        hours: [{ hour, dc: forcedMarchSaveDc(hour) }],
        said: (at) => saveSaid("at_hour", effectUsed("forced_march"), { named: true, at: 8 + at }),
        reason: "forced march",
        sheets,
        sheetsById,
      });
      if (save) {
        saves.set(sheet.id, [...(saves.get(sheet.id) ?? []), save]);
        failed ||= save.failed;
      }
    }
    if (failed && step < most) {
      return { saves, hours: legHours - (most - step), halted: true };
    }
  }
  return { saves, hours: legHours, halted: false };
}

const PACES = ["none", "slow", "normal", "fast"] as const;

function paceBeyond(asked: TravelPace, most: (typeof PACES)[number]): boolean {
  return PACES.indexOf(asked) > PACES.indexOf(most);
}

// The traveller whose condition holds the party slowest, or null. One at 0
// hit points is carried, as on a forced march.
function slowestOf(travellers: CharacterSheet[]) {
  let held: { name: string; condition: string; pace: "none" | "slow" | "normal" } | null = null;
  for (const sheet of travellers) {
    const cap = sheet.currentHp > 0 ? conditionPaceCap(sheet.conditions) : null;
    if (cap && (!held || PACES.indexOf(cap.pace) < PACES.indexOf(held.pace))) {
      held = { name: sheet.name, ...cap };
    }
  }
  return held;
}

// One stretch of marching: the hours or miles of one leg.
function travelStretch(
  campaign: Campaign,
  turn: DmTurn,
  args: z.infer<typeof travelSchema>,
  travellers: CharacterSheet[],
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  // A later day of a forced march the players chose (travelDays).
  chosen = false,
): ToolResult {
  // Aboard a vessel the party makes her speed, with no fast-pace penalty
  // and no slow-pace stealth (SRD 5.1, Mounts and Vehicles): her pace is a
  // normal one's effects, and no ground or Elk changes it. A wagon or a
  // carriage chooses a pace as normal and crosses the ground as walkers do.
  const mph = vesselMph(args.aboard);
  // The worn hold the march to what they can keep (fatigue 3, 4 and 6). A
  // conveyance carries them, and a leg with no pace named takes theirs.
  const lagging = args.aboard ? null : slowestOf(travellers);
  if (lagging && (lagging.pace === "none" || (args.pace && paceBeyond(args.pace, lagging.pace)))) {
    return {
      error: lagging.pace === "none"
        ? `${lagging.name} is at ${lagging.condition} and cannot keep even a slow pace on foot. They rest, ride aboard a conveyance (aboard), or stay behind (characterIds). Nothing has moved.`
        : `${lagging.name} is at ${lagging.condition} and cannot keep a ${args.pace} pace; the party travels at a ${lagging.pace} pace with them. Nothing has moved.`,
      refused: "rules",
    };
  }
  const pace: TravelPace = mph ? "normal" : (args.pace ?? (lagging?.pace === "slow" ? "slow" : "normal"));
  const effect = paceEffect(pace);
  let terrain = mph ? "normal" : (args.terrain ?? "normal");
  // Miles or hours: whichever is given sets the other (SRD 5.1, Travel
  // Pace), at the weather the party sets out in.
  const before = getClock(campaign.id);
  const weatherFactor = !mph && before.weather ? weatherTravelFactor(before.weather) : 1;
  // The Elk's aspect doubles the pace of a party mounted or on foot
  // (authored "travel"), not a vehicle's.
  const paceFactor = args.aboard ? 1 : authoredPaceFactor(travellers);
  let leg = travelLeg({ pace, terrain, hours: args.hours, miles: args.miles, weatherFactor, paceFactor, ...(mph ? { mph } : {}) });
  // A ranger's favored terrain: its difficult ground does not slow the group
  // on a leg of an hour or more (mt-srd-ranger.ts, Natural Explorer).
  const guide = "error" in leg || mph ? null : naturalExplorerGuide(travellers, args.land, terrain, leg.hours);
  if (guide) {
    terrain = "normal";
    leg = travelLeg({ pace, terrain, hours: args.hours, miles: args.miles, weatherFactor, paceFactor });
  }
  if ("error" in leg) {
    return leg;
  }
  let legHours = leg.hours;
  // Asked before the water is set, so a refused leg moves nothing: its
  // ration stayed on the clock though the refusal said nothing had moved,
  // and "plenty" on a leg that never happened cleared a shortage.
  const asked = chosen ? null : unaskedForcedMarch(campaign.id, turn, args, travellers, before, legHours, leg.minutes);
  if (asked) {
    return asked;
  }
  // The hours past 8 are rolled before the leg moves anything, and a failed
  // save halts it there: the leg is then the hours marched up to that one.
  const hoursAsked = legHours;
  const march = args.aboard ? null : forcedHourSaves(campaign, turn, travellers, before, legHours, leg.minutes, sheets, sheetsById);
  if (march?.halted) {
    const marched = travelLeg({ pace, terrain, hours: march.hours, weatherFactor, paceFactor });
    if (!("error" in marched)) {
      leg = marched;
      legHours = marched.hours;
    }
  }
  if (args.water) {
    setWaterRation(campaign.id, args.water);
  }

  // Whether something finds them on the road is asked before the clock moves:
  // the leg ends there, with the miles walked so far (arc run 2026-12-28,
  // #33). A forced march has rolled its hours' saves by now, so what finds
  // that one waits at its end.
  const wholeLeg = leg;
  const found = rollDisturbance(campaign.id, { minutes: leg.minutes, stretches: Math.max(1, Math.round(legHours / 4)), step: 60 });
  if (found !== null && found < leg.minutes && !march) {
    const upTo = travelLeg({ pace, terrain, hours: found / 60, weatherFactor, paceFactor, ...(mph ? { mph } : {}) });
    if (!("error" in upTo)) {
      leg = upTo;
      legHours = upTo.hours;
    }
  }
  const cutShort = leg.minutes < wholeLeg.minutes && found !== null;
  const what = found === null ? "" : whatFinds(campaign.id, "journey", args.aboard);
  const disturbed = found === null ? null : disturbanceNote("journey", describeDuration(leg.minutes), cutShort ? describeDuration(wholeLeg.minutes - leg.minutes) : null, what);
  // A journey is a timeskip: the off-screen world moves roughly once per
  // four hours on the road (world arcs, NPC goals; zero model calls).
  tickWorldTimeskip(campaign.id, Math.max(1, Math.round(legHours / 4)));

  // The hours the party spent on the road are hours the world spent too, so
  // the clock moves with them. Before this the in-world date never changed
  // no matter how far anyone walked.
  const moved = advanceClock(campaign.id, leg.minutes, "minutes", { meal: Boolean(args.meal), onTheRoad: args.land !== "underdark" });
  const now = "error" in moved ? "" : describeInstant(moved.clock.calendar, moved.clock.instant);
  // The hours past 8 this leg adds to each traveller's day (SRD 5.1, Forced
  // March), counted with the legs they marched before it that day: a hero
  // who joined at noon has not marched the morning. A leg ridden aboard a
  // vehicle adds none: before this a wagon boarded after a day's walk rolled
  // its riders' Constitution saves from the ninth hour, as if they walked it.
  const end = "error" in moved ? before.instant + leg.minutes : moved.clock.instant;
  const marchers = travellers.map((sheet) => ({
    sheet,
    span: args.aboard ? { from: 1, to: 0 } : forcedMarchSpan((before.marched ?? []).filter((earlier) => earlier.ids.includes(sheet.id)), end, legHours, before.longRests?.[sheet.id]),
  }));
  const forced = marchers.reduce((longest, { span }) => (span.to > longest.to ? span : longest), { from: 1, to: 0 });
  const extra = Math.max(0, forced.to - forced.from + 1);
  recordMarch(campaign.id, end, leg.minutes, travellers.map((sheet) => sheet.id), Boolean(args.aboard));
  // A leg of four hours or more rolls the sky; the sky then has its say on
  // the march: snow and storm halve the ground covered, and frigid or hot
  // air is the extreme cold or heat hazard for every traveller.
  const sky = refreshSky(campaign.id, {
    before,
    minutes: "error" in moved ? 0 : moved.minutes,
  });
  const weatherNotes: string[] = [];
  const weatherOutcome: Record<string, unknown> = {};
  // The ground covered: the pace's Hour column, its Day column for a full
  // day, halved in difficult terrain, cut by the weather the party set out
  // in (src/lib/srd/travel.ts).
  weatherOutcome.miles = leg.miles;
  if (terrain === "difficult") {
    weatherNotes.push("Difficult terrain halves the distance.");
  }
  if (guide) {
    weatherNotes.push(guide);
  }
  if (sky?.weather) {
    const factor = mph ? 1 : weatherTravelFactor(sky.weather);
    if (factor < 1) {
      weatherNotes.push(
        `${sky.weather.sky === "snow" ? "Snow underfoot" : "The weather"} slows the march: the party covers about ${Math.round(factor * 100)} percent of the usual distance.`,
      );
      weatherOutcome.distanceFactor = factor;
    }
    const exposure = weatherExposure(sky.weather);
    // The save comes "at the end of each hour" of exposure, so every whole
    // hour on the road counts. Only legs of four hours or more once rolled
    // any, and two 3-hour legs through a frigid pass cost nothing.
    const exposedHours = Math.min(48, Math.floor(legHours));
    if (exposure && exposedHours >= 1) {
      const hazard = handleApplyHazard(
        campaign,
        turn,
        JSON.stringify({
          type: exposure,
          characterIds: travellers.map((sheet) => sheet.id),
          // One save for every hour on the road in it.
          hours: exposedHours,
          reason: exposure === "extreme_cold" ? "hours in the bitter cold" : "hours in the heat",
        }),
        sheets,
        sheetsById,
      );
      weatherOutcome.exposure = hazard;
      weatherNotes.push(
        exposure === "extreme_cold"
          ? "The cold is a hazard: the server rolled a Constitution save for each hour and applied any exhaustion."
          : "The heat is a hazard: the server rolled a Constitution save for each hour and applied any exhaustion.",
      );
    }
    weatherOutcome.weather = sky.summary;
  }

  // The road is where companions talk unobserved (issue 503 Phase 5): a
  // pact laying a false trail goes now, and a wavering companion may
  // recruit, once a long rest. Only what the table saw comes back.
  const pacts = pactMoment(campaign, turn.id, "travel");
  // And where a companion who keeps unease in is read again (issue 615).
  readUneaseTells(campaign, turn.id);
  if (pacts.length) {
    weatherOutcome.companions = pacts;
  }
  // The death saves the hours on the road rolled for the dying, already at
  // the table: the GM narrates the march from this result.
  if (!("error" in moved) && moved.deathSaves.length) {
    weatherOutcome.deathSaves = moved.deathSaves;
  }
  // A charm that ran out on the road (mind-hold.ts).
  if (!("error" in moved) && moved.mindsFreed.length) {
    weatherOutcome.spellsEnded = moved.mindsFreed;
  }

  // The pace holds until the party stops: check_notice reads it (a fast
  // pace is -5 to passive Perception) until a rest or pass_time ends the
  // march (src/lib/db/clock.ts).
  setTravelPace(campaign.id, pace);
  const paceNote = mph
    ? `Aboard the ${args.aboard}: she makes her own ${mph} mph, with no fast-pace penalty to Perception and no slow-pace stealth (Stealth checks are refused until the voyage ends).`
    : pace === "fast"
      ? "A fast pace means -5 to passive Perception: the party is likelier to be surprised. check_notice applies it by itself until the party rests or stops."
      : pace === "slow"
        ? "A slow pace lets the party travel stealthily if they wish."
        : "A normal pace carries no perception penalty, and like a fast one it allows no stealth: Stealth checks are refused until the march ends.";

  // Where the map has them after it (march-place.ts): everyone in the scene,
  // or those of them the storyteller sent. A crossing between realms lands
  // them itself, and a person at the console says who went with move_party.
  const some = someOfScene(campaign, travellers);
  const mapNote = getClock(campaign.id).journey || (some && turn.actor !== "ai") || !inTheScene(campaign).some((sheet) => !sheet.isCompanion && travellers.some((traveller) => traveller.id === sheet.id)) ? ""
    : marchedOn(campaign.id, leg.miles, leg.minutes, args.reason ?? "", { aboard: args.aboard, ...(some ? { ids: some.ids } : { setsOff: setsOffWith(campaign, args.aboard, args.reason ?? "") }) }) + (some ? partingNote(campaign, some.staying, args.aboard) : "");

  const minutesOnRoad = "error" in moved ? null : moved.minutes;
  if (extra <= 0) {
    journeyNote(campaign, minutesOnRoad, args.reason, now, what);
    return {
      ok: true,
      pace,
      ...(args.aboard ? { aboard: args.aboard } : {}),
      hours: legHours,
      ...(cutShort ? { stoppedAfter: describeDuration(leg.minutes), hoursAsked } : {}),
      forcedMarch: false,
      passivePerceptionMod: effect.passivePerceptionMod,
      ...(now ? { now } : {}),
      ...weatherOutcome,
      ...(disturbed ? { foundThem: what, disturbed } : {}),
      note: `${args.aboard ? `Riding aboard the ${args.aboard} is not marching: these hours add nothing to a forced march.` : "A day within 8 hours of marching; no exhaustion."} ${paceNote}${weatherNotes.length ? ` ${weatherNotes.join(" ")}` : ""}${mapNote}`,
    };
  }

  // Forced march: a Constitution save at the end of every hour past eight,
  // DC 10 + 1 for each hour past 8 (SRD 5.1, Travel Pace), each failure a
  // level of exhaustion through the real exhaustion track.
  const dc = forcedMarchSaveDc(forced.to);
  const results: Array<{ name: string; saves: HourSave[]; failed: boolean; exhaustion?: number }> = [];
  for (const { sheet: stale } of marchers) {
    // Rolled before the leg moved (forcedHourSaves): a traveller whose own
    // day is within 8 hours rolled none, nor one carried at 0 hit points.
    const saves = march?.saves.get(stale.id) ?? [];
    if (!saves.length) {
      continue;
    }
    const failures = saves.filter((entry) => entry.failed);
    results.push({
      name: (getSheetById(stale.id) ?? stale).name,
      saves,
      failed: failures.length > 0,
      ...(failures.length ? { exhaustion: failures[failures.length - 1].exhaustion } : {}),
    });
  }

  const worn = results.filter((entry) => entry.failed).map((entry) => entry.name);
  journeyNote(campaign, minutesOnRoad, args.reason, now, what);
  // The same account of the road a day within 8 hours gives (the clock, the
  // weather and its exposure, the companions, the death saves the hours
  // rolled), with the forced march's saves on top: the GM narrates the march
  // from this result, and a long day left a hero's death unsaid.
  const halted = Boolean(march?.halted);
  const left = hoursAsked - legHours;
  if (halted) {
    // The halt is the road asking what the refusal of an unasked march asks:
    // the players' answer in a later turn is their word (unaskedForcedMarch).
    marchesAsked.set(campaign.id, { instant: end, turnId: turn.id });
  }
  return {
    ok: true,
    pace,
    hours: legHours,
    forcedMarch: true,
    forcedMarchHours: extra,
    ...(halted ? { halted: true, hoursAsked } : {}),
    dc,
    results,
    ...(now ? { now } : {}),
    ...weatherOutcome,
    ...(disturbed ? { foundThem: what, disturbed } : {}),
    note:
      (halted
        ? `Forced march halted: at hour ${8 + forced.to} of the day's march (DC ${dc}) ${worn.join(", ")} failed the save and gained a level of exhaustion (server-applied).${exhaustionDeaths(results)} The march stopped there, after ${legHours} of the ${hoursAsked} hours asked for: ${left} hour${left === 1 ? "" : "s"} of the road ${left === 1 ? "is" : "are"} left. Narrate the march up to the halt, then ask the players whether they camp (take_rest) or push on; the choice is theirs, so end this reply on the question. Once they answer that they push on, send a new travel call with forcedMarch true.`
        : worn.length
          ? `Forced march (the day's march reaches ${8 + forced.to} hours, one save for each hour past 8, up to DC ${dc}): ${worn.join(", ")} failed and gained a level of exhaustion for each failed hour (server-applied).${exhaustionDeaths(results)}`
          : `Forced march (the day's march reaches ${8 + forced.to} hours, one save for each hour past 8, up to DC ${dc}): everyone holds up.`) + ` ${paceNote}${weatherNotes.length ? ` ${weatherNotes.join(" ")}` : ""}${mapNote}`,
  };
}
