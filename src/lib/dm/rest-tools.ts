import { sanctuaryShortRest, type VesselRest } from "@/lib/dm/genie-vessel";
import { hearsSong } from "@/lib/dm/mt-srd-bard";
import { holdsDestructiveWrath, spendWrath } from "@/lib/dm/destructive-wrath";
import type { SystemGlyph } from "@/lib/system-glyphs";
import { z } from "zod";
import { type Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { insertCampaignMessage } from "@/lib/db/messages";
import { publishWithSeq } from "@/lib/events";
import { computeSheetDerived } from "@/lib/srd";
import { rechargeOf, resourceDef } from "@/lib/srd/class-resources";
import {
  defaultShortRestDice,
  settleAttuning,
  shortRestResourcePatch,
} from "@/lib/dm/rest-logic";
import { resolveSheetRef } from "@/lib/dm/rolls";
import { rollDisturbance, tickWorldTimeskip, whatFinds } from "@/lib/dm/world-tick";
import { disturbanceNote } from "@/lib/dm/world-tick-logic";
import { courseOfRest, courseWords } from "@/lib/dm/rest-plan";
import { departureNote, departureOpenings } from "@/lib/dm/departure";
import { pactMoment } from "@/lib/dm/pacts";
import { readUneaseTells } from "@/lib/dm/conscience-voice";
import { advanceClock, getClock, inShortRestWindow, openShortRestWindow, recordRestEnds, setBrokenRest, setTravelPace } from "@/lib/db/clock";
import { meanwhileMinutes, spendMeanwhile } from "@/lib/dm/party-split";
import { getDmTurn } from "@/lib/db/dm-turns";
import { claimWindowRestDice, partyChefDie, partySongOfRestDie, playerChoosesHitDice, spendHitDice, windowRestDice } from "@/lib/dm/hit-dice";
import { healCeiling } from "@/lib/dm/afflictions";
import { hitDiceLeft } from "@/lib/srd/hit-dice-left";
import { aiPlaysSheet } from "@/lib/dm/companion-command";
import { declaredThisTurn, firstWordThisTurnAt, lastNarration, wordsThisTurn } from "@/lib/dm/player-word";
import { asksAboutHitDice, asksForRecovery, hitDiceInWords } from "@/lib/dm/hit-dice-words-logic";
import { playerIdOf } from "@/lib/lent-character-logic";
import { listAuditSince } from "@/lib/db/sheet-audit";
import { MEAL_PROPERTY, MEAL_REFUSAL, mealArg, mealRefused } from "@/lib/dm/supplies-logic";
import { chargeLifestyle } from "@/lib/dm/lifestyle";
import { dawnsBetween } from "@/lib/dm/item-charges";
import { refreshSky } from "@/lib/dm/sky";
import { publishTitleCard } from "@/lib/dm/scene-state";
import type { DayPart } from "@/lib/scene/state";
import { describeDuration, describeInstant, restMinutes } from "@/lib/dm/calendar";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { authoredRestTempHp } from "@/lib/dm/authored-turns";
import { auditRest, grantLongRest, longRestCountsFrom, restlessIds, whoGainsLongRest } from "@/lib/dm/rest-benefits";
import { clockTimeFrom } from "@/lib/dm/scene-time-logic";
import { NIGHTMARE_REST } from "@/lib/dm/nightmare-curse-logic";
import { argumentsRefusal, type ToolResult } from "@/lib/dm/tool-errors";
import { fittedText } from "@/lib/dm/fitted-text";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { regainedLine, slotsBackFrom } from "@/lib/dm/genre-a-slots";
import { talkingCure } from "@/lib/dm/genre-b-mystery-rest";

// The rest engine: short rests spend hit dice with real server rolls, long
// rests restore HP, slots, and half the hit dice. Every sheet write is
// audited (kinds rest_short / rest_long) so the party lead can undo it.

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const takeRestTool: ToolDef = {
  type: "function",
  function: {
    name: "take_rest",
    description:
      "The party rests; a short rest also attunes a waiting item. Not usable during combat.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        kind: { type: "string", enum: ["short", "long"] },
        spend: {
          type: "array",
          description:
            "Short rest: hit dice for a character with no player present. The server otherwise spends toward half HP for them. A connected player chooses their own: on their sheet after the rest, or, when they tell you a number, send take_rest short again with spend for them: inside the rest just taken it spends those dice with no more time passing, and their own dice roll them.",
          items: {
            type: "object",
            properties: {
              characterId: { type: "string", description: "Exact characterId from GAME STATE." },
              dice: { type: "integer", minimum: 1, maximum: 20, description: "How many hit dice they spend." },
            },
            required: ["characterId", "dice"],
          },
        },
        until: { type: "string", description: "When it ends, if the players said: 'first light', '06:00'." },
        meal: MEAL_PROPERTY,
        reason: { type: "string", description: "The rest, in a few words." },
      },
      required: ["kind"],
    },
  },
};

export const restTools: ToolDef[] = [takeRestTool];

// The card a long rest ends on, by the part of the day it ended in.
const REST_CARD_TITLE: Record<DayPart, string> = {
  dawn: "Dawn",
  morning: "Dawn",
  day: "Afternoon",
  dusk: "Dusk",
  evening: "Evening",
  night: "Night",
};

const restArgsSchema = z.object({
  kind: z.enum(["short", "long"]),
  spend: z
    .array(z.object({ characterId: z.string(), dice: z.number().int().min(1).max(20) }))
    .optional(),
  until: fittedText(40).optional(),
  meal: mealArg.optional(),
  reason: z.string().optional(),
});

// Flat fallback for the textual-salvage path (no arrays): a single
// characterId/dice pair becomes a one-entry spend list.
function parseRestArgs(rawArguments: string): z.infer<typeof restArgsSchema> | null {
  let raw: unknown;
  try {
    raw = JSON.parse(rawArguments || "{}");
  } catch {
    return null;
  }
  const nested = restArgsSchema.safeParse(raw);
  if (nested.success) {
    return nested.data;
  }
  // A spend list that was sent and cannot be read is a request that was not
  // understood. Running the rest on the server's own spending would spend
  // somebody's hit dice on it, so the whole call is refused.
  if (raw && typeof raw === "object" && "spend" in raw && (raw as { spend?: unknown }).spend != null) {
    return null;
  }
  const flat = z
    .object({
      kind: z.enum(["short", "long"]),
      characterId: z.string().optional(),
      dice: z.coerce.number().int().min(1).max(20).optional(),
      until: fittedText(40).optional(),
      meal: mealArg.optional(),
      reason: z.string().optional(),
    })
    .safeParse(raw);
  if (flat.success) {
    return {
      kind: flat.data.kind,
      spend:
        flat.data.characterId && flat.data.dice
          ? [{ characterId: flat.data.characterId, dice: flat.data.dice }]
          : undefined,
      until: flat.data.until,
      meal: flat.data.meal,
      reason: flat.data.reason,
    };
  }
  return null;
}

function tableNote(campaign: Campaign, content: string, glyph: SystemGlyph) {
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({
    campaignId: campaign.id,
    seq,
    authorType: "system",
    glyph,
    content,
  });
  publishWithSeq(campaign.id, seq, "message_added", { message });
}

// Hit dice spent inside the short rest just taken, for characters whose
// players are still choosing (the window take_rest opened). No clock moves
// and nothing refills again: it is the same rest. The count is the player's
// (SRD 5.1, Short Rest), so the AI passes on only one its player said this
// turn; the GM at the console spends as they are told. Their own dice roll
// them (mayWait), with the song's and the meal's die the rest still owes.
function spendInRestWindow(
  campaign: Campaign,
  turnId: string,
  spends: Array<{ dice: number; sheet: CharacterSheet }>,
  reason: string,
): ToolResult {
  if (getDmTurn(turnId)?.actor !== "human_dm") {
    const unasked = spends.filter(({ sheet }) => !declaredThisTurn(campaign.id, sheet.id)).map(({ sheet }) => sheet.name);
    if (unasked.length) {
      return {
        error: `${unasked.join(", ")} did not say this turn how many hit dice to spend. Ask them and wait, or let them spend on their own sheet. Nothing was spent and no time passed.`,
        retry: true,
      };
    }
  }
  const results: Array<Record<string, unknown>> = [];
  for (const { dice, sheet: stale } of spends) {
    const sheet = getSheetById(stale.id) ?? stale;
    const extra = windowRestDice(campaign.id, sheet);
    const spent = spendHitDice({ campaign, turnId, sheetId: sheet.id, requested: dice, ...extra, reason, requestedBy: "dm", mayWait: true });
    if ("error" in spent) {
      results.push({ name: sheet.name, note: spent.error });
      continue;
    }
    claimWindowRestDice(campaign.id, sheet.id, extra);
    results.push({ name: spent.name, diceSpent: spent.diceSpent, healed: spent.healed, hp: spent.hp });
  }
  return {
    ok: true,
    kind: "short",
    inTheRestJustTaken: true,
    results,
    note: "Spent inside the short rest just taken: no more time passed and nothing else came back. Narrate each one's healing exactly as reported.",
  };
}

// The hit dice each player named in their own words this turn, inside the
// short rest just taken, spent at the turn's end when nothing spent hit dice
// for that character since they spoke: not the GM's take_rest, not their own
// sheet (hit-dice-words-logic.ts says why). Returns what was spent, for the
// debug line.
//
// `began`: when the turn began. A line posted while it ran is the next
// turn's to answer, and spent here it was spent again there.
// `ownDice`: the seats whose rolls wait on the player (their own dice, or
// their hand on the button). No call holds the turn here, so nothing can
// wait on them (character-roll.ts rollAtDoor) and the server would roll a
// seat's hit dice that was told it rolls its own (issue 902): theirs are left
// to their sheet, which takes the faces they roll.
export function spendHitDiceInWords(
  campaign: Campaign,
  turn: { id: string; createdAt: string },
  ownDice: ReadonlySet<string> = new Set(),
): Array<{ name: string; diceSpent: number; hp: string }> {
  const ids = getClock(campaign.id).shortRest?.ids ?? [];
  // No hit die is spent in a fight: take_rest refuses there, and so does the
  // sheet's own spend (the hit-dice route).
  if (!ids.length || getActiveEncounter(campaign.id)) {
    return [];
  }
  const language = campaign.gameSettings.tableLanguage ?? "english";
  const narration = lastNarration(campaign.id);
  const asked = narration ? asksAboutHitDice(narration.content, language) : false;
  const party = listSheets(campaign.id);
  const spent: Array<{ name: string; diceSpent: number; hp: string }> = [];
  for (const id of ids) {
    const sheet = getSheetById(id);
    const since = firstWordThisTurnAt(campaign.id, id, turn.createdAt);
    // Whoever plays them now rolls: their stand-in while one holds them
    // (issue 997), as the dice door reads it (character-roll.ts seatParks).
    if (!sheet || !since || !inShortRestWindow(campaign.id, id) || ownDice.has(playerIdOf(sheet))) {
      continue;
    }
    // A sentence that names someone else of the party is about their dice.
    const others = party.filter((other) => other.id !== id).map((other) => other.name.trim().split(/\s+/)[0]);
    const dice = hitDiceInWords(wordsThisTurn(campaign.id, id, turn.createdAt), language, { others, asked });
    if (!dice) {
      continue;
    }
    // Spent already: by anyone since they spoke, or on their own sheet since
    // the GM last did. A player who spends there and then writes "Kara
    // spends a hit die" has told what they did, and was charged a second.
    const already = listAuditSince(campaign.id, narration && narration.createdAt < since ? narration.createdAt : since).some(
      (entry) => entry.characterId === id && entry.kind === "rest_short" && entry.delta.hitDice !== undefined && (entry.actor === "player" || entry.createdAt >= since),
    );
    if (already) {
      continue;
    }
    const extra = windowRestDice(campaign.id, sheet);
    const outcome = spendHitDice({ campaign, turnId: turn.id, sheetId: id, requested: dice, ...extra, reason: "Hit dice the player named", requestedBy: "dm", mayWait: true });
    if ("error" in outcome) {
      continue;
    }
    claimWindowRestDice(campaign.id, id, extra);
    spent.push({ name: outcome.name, diceSpent: outcome.diceSpent, hp: outcome.hp });
  }
  return spent;
}

export function handleTakeRest(
  campaign: Campaign,
  turnId: string,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  vessel: VesselRest | null = null,
  // The night's camp of a journey of days (world-tools.ts travelDays).
  camp = false,
): ToolResult {
  if (getActiveEncounter(campaign.id)) {
    return { error: "The party cannot rest during combat. End the encounter first.", refused: "rules" };
  }
  const args = parseRestArgs(rawArguments);
  if (!args) {
    // With each field zod refused and why (#875): the fixed line answered
    // a reason sent as a list with how to send kind, which it had.
    return argumentsRefusal(
      `Invalid take_rest arguments. Send {"kind":"short"} or {"kind":"long"}; a spend list is [{"characterId": "...", "dice": 1}] with whole dice of 1 or more.${mealRefused(rawArguments) ? ` ${MEAL_REFUSAL}` : ""} Nobody rested and no time passed.`,
      restArgsSchema,
      rawArguments,
    );
  }
  const reason = (args.reason ?? `${args.kind} rest`).slice(0, 200);
  const variant = campaign.gameSettings.variantRules.restVariant;
  // A spend for characters still choosing in the short rest just taken
  // (#932): their dice from that rest, with no more time passing. It used to
  // rest a second hour, drop the spend as the player's to make, and leave
  // the GM nothing but a d20 check to heal them with.
  if (args.kind === "short" && args.spend?.length) {
    const spends = args.spend.map((entry) => ({ dice: entry.dice, sheet: resolveSheetRef(entry.characterId, sheets, sheetsById) }));
    if (spends.every(({ sheet }) => sheet && inShortRestWindow(campaign.id, sheet.id))) {
      return spendInRestWindow(campaign, turnId, spends as Array<{ dice: number; sheet: CharacterSheet }>, reason);
    }
  }
  // A short rest while a Genie's Sanctuary Vessel holds someone is the
  // vessel's: ten minutes, for those inside (genie-vessel.ts).
  if (args.kind === "short" && !vessel) {
    const inVessel = sanctuaryShortRest(sheets);
    if (inVessel) {
      const inside = new Set(inVessel.inside);
      const out = handleTakeRest(campaign, turnId, rawArguments, sheets.filter((sheet) => inside.has(sheet.id)), new Map([...sheetsById].filter(([id]) => inside.has(id))), inVessel, camp);
      return "error" in out ? out : {
        ...out,
        sanctuaryVessel: `Inside the genie's vessel ten minutes give the benefit of a short rest, and each Hit Die spent there restores the warlock's proficiency bonus more.${inVessel.outside.length ? ` ${inVessel.outside.join(", ")} stayed outside: they only waited, and rest once the vessel is left.` : ""}`,
      };
    }
  }

  // Who gains from a long rest is decided from how they START it: alive, at
  // least 1 hit point, and no long rest ended in the 24 hours before this
  // one ends (SRD 5.1, Long Rest). Decided before the clock moves, because
  // the hours of the rest themselves wake a stable character. The rest
  // happens whoever gains from it: the hours pass, conditions run out and a
  // stable creature wakes, even when nobody at the table qualifies.
  const starts = getClock(campaign.id);
  // A party split up (issue 951): the scene has just come back to these
  // characters after hours with the others. A rest that fits in the time it
  // was away was taken then, so it passes none now: a night with one group
  // and then "we slept too" from the other was two nights on the one clock.
  const length = restMinutes(args.kind, variant);
  const meanwhile = !vessel && meanwhileMinutes(campaign.id) >= length;
  // When it ends: its hours from now, or the hour the players named
  // (rest-plan.ts). Refused before anything moves.
  const course = vessel || meanwhile ? { minutes: vessel ? Math.min(vessel.minutes, length) : length, waited: 0 } : courseOfRest(campaign, turnId, args, sheets, camp);
  if ("error" in course) {
    return course;
  }
  // Something may find them in the night, and it is asked first, so the clock
  // stops there: the rest used to run to its end, heal everyone and only then
  // be told of as broken (arc run 2026-12-28, #33). What had been broken once
  // is slept through to its end.
  const disturbed =
    args.kind === "long" && !meanwhile && !("goesOn" in course)
      ? rollDisturbance(campaign.id, { minutes: course.minutes, stretches: Math.min(3, Math.max(1, Math.round((course.minutes - course.waited) / 160))) + Math.floor(course.waited / 240), step: course.minutes > 180 ? 60 : 10 })
      : null;
  if (disturbed !== null) {
    return breakOffRest(campaign, sheets, course.minutes, disturbed, Boolean(args.meal));
  }
  const endsAt = meanwhile ? starts.instant : starts.instant + course.minutes;
  const { resting, unaffected, tooSoon } = args.kind === "long" ? whoGainsLongRest(campaign.id, sheets, endsAt) : { resting: [], unaffected: [], tooSoon: [] };

  // The night watch of a long rest is a companion's opening (issue 503): one
  // holding a plan to slip away, or to strike once the party is weak enough,
  // acts on it as the party settles, read against the party as it lies down.
  // Companions talk where the party does not hear (issue 503 Phase 5): a
  // pact that is ready goes first, then a wavering companion may recruit,
  // once a long rest; only what the table saw comes back.
  const pacts = args.kind === "long" ? pactMoment(campaign, turnId, "long_rest", { resting, restEndsAt: endsAt }) : [];
  // The watch is where the party reads a companion who keeps unease in
  // (issue 615), whatever the table does with pacts.
  if (args.kind === "long") {
    readUneaseTells(campaign, turnId);
  }
  const leaving = args.kind === "long" ? [...pacts, ...departureOpenings(campaign, "long_rest").map(departureNote).filter(Boolean)] : [];

  // A rest takes in-world time, and how much depends on the variant: eight
  // hours and one under the standard rules, a night and a week under gritty
  // realism, five minutes and an hour under the heroic option. Those two
  // settings existed only as a line in the prompt until there was a clock to
  // count against (src/lib/dm/calendar.ts).
  const restedMinutes = course.minutes;
  // A party at rest is no longer on the march.
  setTravelPace(campaign.id, null);
  // A long rest charges the resters' lifestyle for its dawns (below), so
  // those dawns feed them.
  const lifestyle = args.kind === "long" ? Object.fromEntries(resting.map((id) => [id, 0])) : undefined;
  const clockAfter = meanwhile
    ? { clock: starts, minutes: 0, deathSaves: [] as string[], hourSaves: [] as string[], mindsFreed: [] as string[] }
    : advanceClock(campaign.id, restedMinutes, "minutes", { meal: Boolean(args.meal), lifestyle, resting: true });
  if (meanwhile) {
    spendMeanwhile(campaign.id, restedMinutes);
  }
  setBrokenRest(campaign.id, null);
  // The death saves those hours rolled for the dying (condition-tick.ts):
  // the GM narrates the rest from this result, and without them told a
  // character who died in the night that they still lay dying at dawn.
  const deathSaves = "error" in clockAfter ? [] : clockAfter.deathSaves;
  // And the charms that ran out in them (mind-hold.ts).
  const spellsEnded = "error" in clockAfter ? [] : clockAfter.mindsFreed;
  // The rest's own hours, and the time in camp before them said apart.
  const restedFor = describeDuration(restedMinutes - course.waited);
  const why = courseWords(course, args.kind, length);
  const passed = meanwhile ? `They took the ${restedFor} while the scene was elsewhere, so no more time passed.` : `${describeDuration(restedMinutes)} passed.${why ? ` ${why}` : ""}`;
  const inCamp = course.waited > 0 ? ` after ${describeDuration(course.waited)} in camp` : "";
  const nowReads =
    "error" in clockAfter
      ? ""
      : describeInstant(clockAfter.clock.calendar, clockAfter.clock.instant);

  // Whoever rested with an item they asked to attune to is attuned now,
  // short rest or long (a long rest holds a short one).
  const attuned = settleAttunements(campaign, turnId, sheets, reason);
  // A held Destructive Wrath ends with the rest that gives the use back: a
  // long rest for those who gain from it (grantLongRest), a short one for
  // everyone standing (its uses come back below). Read from `resting` alone,
  // a short rest left the hold beside a full set of uses.
  // The rakshasa's curse: no benefit from finishing a short rest either
  // (nightmare-curse-logic.ts), so no hit dice, uses, slots or temporary hit
  // points for the cursed; a long rest's night is whoGainsLongRest's to deny.
  if (args.kind === "long") {
    // The night's benefits, shared with the days of downtime and waiting
    // (rest-benefits.ts): HP, slots, half the hit dice, a level of
    // exhaustion, features, and the disease saves the night asks.
    const { rested, omens, portents, afflictions, restTempHp: resilience } = grantLongRest(campaign, turnId, resting, endsAt, reason);
    // A lifestyle is paid for each dawn the rest crosses (lifestyle.ts).
    const living = dawnsBetween(starts.instant, endsAt)
      ? resting.map((id) => chargeLifestyle(campaign, id, dawnsBetween(starts.instant, endsAt))?.line).filter((line): line is string => Boolean(line))
      : [];
    // Hours of rest that cannot count as a long rest are a short rest all the
    // same (it is an hour of the same quiet): whoever is kept from the long
    // rest only by the one-in-24-hours rule gets the short rest's benefits.
    // Before, eight hours in bed gave them nothing at all, three nights
    // running: no feature back, no hit dice, "not resting now" (arc run
    // 2026-12-26, #28). And they are told from which hour a long rest counts.
    const early = tooSoon.length && restedMinutes >= restMinutes("short", variant) ? giveShortRest(campaign, turnId, args.spend, sheets.filter((sheet) => tooSoon.includes(sheet.id)), sheetsById, reason) : null;
    const earlyNames = (early ? sheets : []).filter((sheet) => tooSoon.includes(sheet.id)).map((sheet) => sheet.name);
    const nowAt = "error" in clockAfter ? endsAt : clockAfter.clock.instant;
    const countsFrom = early ? longRestCountsFrom(campaign.id, tooSoon, restMinutes("long", variant)) : nowAt;
    const fromWhen = countsFrom <= nowAt ? "now" : clockTimeFrom(starts.calendar, nowAt, countsFrom);
    const others = unaffected.filter((line) => !earlyNames.some((name) => line.startsWith(`${name} (`)));
    tableNote(
      campaign,
      `The party takes a long rest (${restedFor})${inCamp}${nowReads ? `. It is now ${nowReads}` : ""}.${
        others.length ? ` No benefit from it for ${others.join("; ")}.` : ""
      }${
        early
          ? ` Too soon for another long rest for ${earlyNames.join(", ")} (one in 24 hours): the hours count as a short rest for them. A long rest begun ${fromWhen === "now" ? "from now on" : `at ${fromWhen} or later`} will count.`
          : ""
      }${[...omens, ...portents].length ? ` ${[...omens, ...portents].join("; ")}.` : ""}`,
      "rest-long",
    );
    // A night passing is a timeskip: the off-screen world moves too (world
    // arcs, NPC goals), with results landing as DM-only facts and sparks.
    // A rest taken while the scene was elsewhere moved no clock: that night
    // has had its timeskip and its dawn already.
    if (!meanwhile) {
      tickWorldTimeskip(campaign.id, 3 + Math.floor(course.waited / 240));
      // A new day: the sky rolls again and the dawn card wipes the screen.
      const sky = refreshSky(campaign.id, { minutes: "error" in clockAfter ? 0 : clockAfter.minutes });
      // For a rest somebody gained from, and named for the hour it ended in:
      // the card read "Dawn" over a rest that ended at four in the afternoon,
      // and over one that had restored nobody (arc run 2026-12-26, F94, F203).
      if (rested.length) {
        publishTitleCard(campaign.id, {
          title: REST_CARD_TITLE[sky?.dayPart ?? "dawn"],
          ...(nowReads ? { subtitle: nowReads } : {}),
          tone: "dawn",
        });
      }
    }
    return {
      ok: true,
      kind: "long",
      rested,
      ...(attuned.length ? { attuned } : {}),
      ...(resilience.length ? { restTempHp: resilience } : {}),
      ...(afflictions.length ? { afflictions } : {}),
      ...(living.length ? { lifestyle: living } : {}),
      ...(leaving.length ? { companionsLeft: leaving } : {}),
      ...(unaffected.length ? { unaffected: unaffected.join("; ") } : {}),
      ...(early
        ? {
            shortRestInstead: `${earlyNames.join(", ")}: too soon for another long rest (one in 24 hours), so these ${restedFor} count as a short rest for them.`,
            ...shortRestGainsResult(early),
            longRestFrom:
              fromWhen === "now"
                ? "A long rest begun from now on will count for them: take_rest long."
                : `A long rest begun at ${fromWhen} or later will count for them (${describeDuration(countsFrom - nowAt)} from now). To wait until then and rest: pass_time {"until":"${clockTimeFrom(starts.calendar, nowAt, countsFrom, true)}"}, then take_rest long.`,
          }
        : {}),
      ...(omens.length ? { omens } : {}),
      ...(portents.length ? { portents } : {}),
      ...(deathSaves.length ? { deathSaves } : {}),
      ...(spellsEnded.length ? { spellsEnded } : {}),
      restedFor,
      ...(nowReads ? { now: nowReads } : {}),
      note: rested.length
        ? `For those who rested, HP and spell slots are fully restored, half the hit dice returned, one level of exhaustion is gone, and any spells a caster chose to prepare are now prepared. ${passed} Narrate it.`
        : early
          ? `${passed} Nobody gained a long rest's benefits: it was too soon after the last one. Those under shortRestInstead got a short rest's from it. The table has read all of that, and from when a long rest will count: tell the hours as they pass, with no word of what they count as.`
          : `${passed} Nobody gained the rest's benefits (a character needs at least 1 hit point when it begins, and gains from one long rest in 24 hours). Narrate the time passing.`,
    };
  }

  const gains = giveShortRest(campaign, turnId, args.spend, sheets, sheetsById, reason);
  const { waiting, restless } = gains;

  tableNote(
    campaign,
    `${vessel ? "Inside the genie's vessel, the party takes" : "The party takes"} a short rest (${restedFor})${inCamp}${nowReads ? `. It is now ${nowReads}` : ""}.`,
    "rest-short",
  );
  return {
    ok: true,
    kind: "short",
    restedFor,
    ...(meanwhile ? { meanwhile: passed } : {}),
    ...(deathSaves.length ? { deathSaves } : {}),
    ...(spellsEnded.length ? { spellsEnded } : {}),
    ...(nowReads ? { now: nowReads } : {}),
    results: gains.results.length ? gains.results : waiting.length ? "No hit dice spent by the server." : "Nobody needed to spend hit dice.",
    ...shortRestGainsResult(gains),
    ...(restless.size ? { noBenefit: `${sheets.filter((sheet) => restless.has(sheet.id)).map((sheet) => sheet.name).join(", ")} (${NIGHTMARE_REST})` } : {}),
    ...(attuned.length ? { attuned } : {}),
    note: `${why ? `${why} ` : ""}Narrate the breather from these real numbers.`,
  };
}

// Something finds the party in the night, `after` minutes into the rest: the
// clock stops there, nobody has the rest's benefits, and what is left of it
// waits on the clock for them to lie down again (rest-plan.ts goesOn).
function breakOffRest(campaign: Campaign, sheets: CharacterSheet[], minutes: number, after: number, meal: boolean): ToolResult {
  const before = getClock(campaign.id);
  setTravelPace(campaign.id, null);
  const lifestyle = Object.fromEntries(sheets.map((sheet) => [sheet.id, 0]));
  const moved = advanceClock(campaign.id, after, "minutes", { meal, lifestyle, resting: true });
  if ("error" in moved) {
    return moved;
  }
  const dawns = dawnsBetween(before.instant, moved.clock.instant);
  const living = dawns ? sheets.map((sheet) => chargeLifestyle(campaign, sheet.id, dawns)?.line).filter((line): line is string => Boolean(line)) : [];
  const left = describeDuration(minutes - after);
  setBrokenRest(campaign.id, { at: moved.clock.instant, left: minutes - after });
  tickWorldTimeskip(campaign.id, Math.max(1, Math.round(after / 240)));
  refreshSky(campaign.id, { before, minutes: moved.minutes });
  const now = describeInstant(moved.clock.calendar, moved.clock.instant);
  const what = whatFinds(campaign.id, "rest");
  tableNote(campaign, `The party's rest is broken after ${describeDuration(after)}, with ${left} of it left. Something finds them: ${what}. It is now ${now}.`, "rest-long");
  return {
    ok: true,
    kind: "long",
    interrupted: true,
    rested: [],
    restedFor: describeDuration(after),
    left,
    now,
    ...(living.length ? { lifestyle: living } : {}),
    ...(moved.deathSaves.length ? { deathSaves: moved.deathSaves } : {}),
    ...(moved.mindsFreed.length ? { spellsEnded: moved.mindsFreed } : {}),
    foundThem: what,
    disturbed: disturbanceNote("rest", describeDuration(after), left, what),
    note: "The rest is broken off, not over: narrate up to what found them, and stop there.",
  };
}

// What a short rest gave, as the tool's result tells it: who still chooses
// their hit dice, what came back and from which feature.
function shortRestGainsResult(gains: ShortRestGains): Record<string, unknown> {
  const { results, waiting, leftToPlayers, refilled, recovered, offered, resilience, songDie, chefDie } = gains;
  return {
    ...(waiting.length
      ? {
          choosing: waiting.map((sheet) => sheet.name),
          choosingNote: `${waiting.map((sheet) => sheet.name).join(", ")} choose${waiting.length === 1 ? "s" : ""} how many hit dice to spend: on their own sheet, or tell you a number, and then you send take_rest kind short with spend for them, which spends them inside this rest with no more time passing. Never request_roll a hit die. Wait for the spend's result before narrating their healing.`,
        }
      : {}),
    ...(leftToPlayers.length
      ? { notSpent: `${leftToPlayers.join(", ")}: the player chooses their own hit dice and has not said a number this turn, so the spend list was not used for them. Once they say how many, send take_rest kind short with spend again: it spends them inside this rest.` }
      : {}),
    // By feature (arc run 2026-12-26, F52): told only who, the storyteller
    // went on to spend the very feature the rest had just used.
    ...(refilled.length ? { resourcesRefilled: refilled } : {}),
    // Only for a rest where somebody spent a Hit Die: the song adds to that.
    ...(chefDie && results.some((row) => typeof row.diceSpent === "number")
      ? { chef: `Chef: everyone who spent a Hit Die regained an extra 1${chefDie} from the meal.` }
      : {}),
    ...(songDie && results.some((row) => typeof row.diceSpent === "number")
      ? {
          songOfRest: `Song of Rest: everyone who spent a Hit Die regained an extra 1${songDie}.`,
        }
      : {}),
    ...(recovered.length ? { slotsRecovered: recovered, slotsRecoveredNote: "The rest used these features itself: do not call use_resource for them." } : {}),
    ...(offered.length ? { recoveryOffered: offered, recoveryOfferedNote: "Once a day, and theirs to keep for later: ask whether they use it on this rest. On a yes send use_resource for it, which gives the slots back inside this rest." } : {}),
    ...(resilience.length ? { restTempHp: resilience } : {}),
  };
}

type ShortRestGains = {
  results: Array<Record<string, unknown>>;
  waiting: CharacterSheet[];
  leftToPlayers: string[];
  refilled: string[];
  recovered: string[];
  // A once-a-day recovery left to the player whose character has it.
  offered: string[];
  resilience: string[];
  restless: Set<string>;
  songDie: ReturnType<typeof partySongOfRestDie>;
  chefDie: ReturnType<typeof partyChefDie>;
};

// A short rest's benefits for `sheets`, the clock already moved: hit dice,
// the features that come back, slots recovered. take_rest short gives them to
// the party, and take_rest long to whoever it was too soon for.
function giveShortRest(
  campaign: Campaign,
  turnId: string,
  spend: z.infer<typeof restArgsSchema>["spend"],
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  reason: string,
): ShortRestGains {
  // A held Destructive Wrath ends with the rest that gives the use back
  // (its uses come back below).
  // The rakshasa's curse: no benefit from finishing a short rest either
  // (nightmare-curse-logic.ts), so no hit dice, uses, slots or temporary hit
  // points for the cursed; a long rest's night is whoGainsLongRest's to deny.
  const restless = restlessIds(sheets);
  const benefiting = sheets.filter((sheet) => !restless.has(sheet.id));
  for (const stale of benefiting) {
    const sheet = getSheetById(stale.id);
    if (sheet && !sheet.deathSaves?.dead && holdsDestructiveWrath(sheet)) {
      spendWrath(campaign.id, sheet.id);
    }
  }
  // Short rest: hit dice per character. The player chooses how many (SRD
  // 5.1, Short Rest): a character whose player is at the table spends them
  // on their own sheet once the rest is over (src/lib/dm/hit-dice.ts). The
  // DM at the console may still spend for anyone; the assistant's list and
  // the server's own choice (toward half HP) stand in for a character with
  // no player connected.
  const humanDm = getDmTurn(turnId)?.actor === "human_dm";
  // The rest's own hour rolled the dying's death saves, so a hero dying
  // when the rest was called for may be dead by its end. The sheets this
  // handler was given were read before that, so read them again: the dead
  // choose no hit dice and the server plans none for them.
  const standing = sheets
    .map((stale) => getSheetById(stale.id))
    .filter((sheet): sheet is CharacterSheet => Boolean(sheet) && !sheet?.deathSaves?.dead);
  const choosers = standing.filter((sheet) => !restless.has(sheet.id) && playerChoosesHitDice(campaign.id, sheet));
  const chooses = (id: string) => choosers.some((sheet) => sheet.id === id);
  const plan = new Map<string, number>();
  // The dice a player at the table named this turn, by character.
  const spoken = new Map<string, number>();
  const leftToPlayers: string[] = [];
  if (spend?.length) {
    for (const entry of spend) {
      const sheet = resolveSheetRef(entry.characterId, sheets, sheetsById);
      if (!sheet || restless.has(sheet.id)) {
        continue;
      }
      if (chooses(sheet.id) && !humanDm) {
        // Theirs to choose. A number their player said in this very turn is
        // spent in this call, once the rest has opened their window (below),
        // by the test a second call would apply (spendInRestWindow): the
        // storyteller's first take_rest carried the number, was told "the
        // spend list was not used", and sent the rest again (arc run
        // 2026-12-26, F151). Unsaid, it waits for them.
        if (declaredThisTurn(campaign.id, sheet.id)) {
          spoken.set(sheet.id, entry.dice);
        } else {
          leftToPlayers.push(sheet.name);
        }
        continue;
      }
      plan.set(sheet.id, entry.dice);
    }
  } else {
    for (const sheet of standing) {
      if (chooses(sheet.id) || restless.has(sheet.id)) {
        continue;
      }
      const conMod = computeSheetDerived(sheet).abilityMods.con;
      const dice = defaultShortRestDice(sheet, conMod);
      if (dice > 0) {
        plan.set(sheet.id, dice);
      }
    }
  }

  // Song of Rest: each creature that spends at least one Hit Die regains
  // ONE extra die, not one per die spent. The bard benefits too.
  const songDie = partySongOfRestDie(sheets);
  // Chef: the cook's meal adds a d8 to everyone who spends a die.
  const chefDie = partyChefDie(sheets);

  const results: Array<Record<string, unknown>> = [];
  for (const [sheetId, requested] of plan) {
    const spent = spendHitDice({
      campaign,
      turnId,
      sheetId,
      requested,
      // "who can hear your performance" (mt-srd-bard.ts).
      songDie: songDie && hearsSong(getSheetById(sheetId) ?? { conditions: [] }) ? songDie : null,
      chefDie,
      reason,
      requestedBy: "dm",
      // The GM at the console spends for a player who is at the table: the
      // dice are still that player's, and on physical dice they roll them.
      // The server rolls for one who is away, as it spends for them.
      mayWait: chooses(sheetId),
    });
    if ("error" in spent) {
      const sheet = getSheetById(sheetId);
      results.push({ name: sheet?.name ?? sheetId, note: spent.error });
      continue;
    }
    results.push({ name: spent.name, diceSpent: spent.diceSpent, healed: spent.healed, hp: spent.hp });
  }
  // The players still choosing: their window stays open until the clock
  // moves again.
  const unspent = choosers.filter((sheet) => !plan.has(sheet.id));
  openShortRestWindow(campaign.id, unspent.map((sheet) => sheet.id));
  // The dice a player named this turn, spent inside the window just opened:
  // theirs to roll, with the song's and the meal's die the rest owes them.
  for (const [sheetId, requested] of spoken) {
    const sheet = getSheetById(sheetId);
    if (!sheet) {
      continue;
    }
    const extra = windowRestDice(campaign.id, sheet);
    const spent = spendHitDice({ campaign, turnId, sheetId, requested, ...extra, reason, requestedBy: "dm", mayWait: true });
    if ("error" in spent) {
      results.push({ name: sheet.name, note: spent.error });
      continue;
    }
    claimWindowRestDice(campaign.id, sheetId, extra);
    results.push({ name: spent.name, diceSpent: spent.diceSpent, healed: spent.healed, hp: spent.hp });
  }
  // Still to choose: whoever has spent nothing yet. One who has may spend
  // more on their sheet while the window is open.
  // Nor is anyone asked who has nothing to choose: at full hit points or with
  // no die left (arc run 2026-12-28, #32: a party at full health was asked
  // how many hit dice each of them spends).
  const waiting = unspent.filter((sheet) => !spoken.has(sheet.id) && hitDiceLeft(sheet) > 0 && sheet.currentHp < healCeiling(campaign.id, sheet));
  recordRestEnds(campaign.id, standing.map((sheet) => sheet.id));
  // Short-recharge resources (Ki, Second Wind, Action Surge...) refill for
  // everyone, hit dice spent or not.
  const refilled: string[] = [];
  for (const stale of benefiting) {
    const sheet = getSheetById(stale.id);
    if (!sheet || sheet.deathSaves?.dead) {
      continue;
    }
    const resourcePatch = shortRestResourcePatch(sheet);
    if (resourcePatch) {
      auditRest(campaign, turnId, sheet, "rest_short", resourcePatch, reason);
      const back = Object.entries(resourcePatch.resources ?? {})
        .filter(([id, state]) => state.used < (sheet.resources?.[id]?.used ?? 0))
        .map(([id]) => resourceDef(id)?.displayName ?? id);
      if (resourcePatch.spellcasting) {
        back.push(sheet.spellcasting?.pact ? "pact slots" : "spell slots");
      }
      refilled.push(back.length ? `${sheet.name}: ${back.join(", ")}` : sheet.name);
    }
  }
  // Arcane Recovery / Natural Recovery: a wizard or druid gets slots back on
  // a short rest, once per day, spending the tracked use.
  const { recovered, offered } = applySlotRecovery(campaign, turnId, benefiting, reason);
  // Talking Cure: an alienist counsels a companion through the rest (genre-b-mystery-rest.ts).
  const resilience = [...authoredRestTempHp(campaign, benefiting.map((sheet) => sheet.id)), ...talkingCure(campaign, turnId, benefiting.map((sheet) => sheet.id))];

  return { results, waiting, leftToPlayers, refilled, recovered, offered, resilience, restless, songDie, chefDie };
}


// Every item waiting on the rest to be attuned becomes attuned, for each
// character who is not dead. Returns "Name: Item" lines for the result.
function settleAttunements(
  campaign: Campaign,
  turnId: string,
  sheets: CharacterSheet[],
  reason: string,
): string[] {
  const out: string[] = [];
  for (const stale of sheets) {
    const sheet = getSheetById(stale.id);
    if (!sheet || sheet.deathSaves?.dead) {
      continue;
    }
    const patch = settleAttuning(sheet);
    if (!patch?.equipment) {
      continue;
    }
    const before = new Set(sheet.equipment.filter((item) => item.attuned).map((item) => item.name));
    auditRest(campaign, turnId, sheet, "attune", patch, reason);
    for (const item of patch.equipment) {
      if (item.attuned && !before.has(item.name)) {
        out.push(`${sheet.name}: ${item.name}`);
      }
    }
  }
  return out;
}

// Arcane Recovery and Natural Recovery: returns expended slots totalling
// half the character's level, lowest slots first and never 6th or higher,
// spending the once-per-day use. "You can choose expended spell slots to
// recover" (SRD 5.1): a player at the table chooses, in their words this turn
// or afterwards by use_resource; an hour's breather used to spend the day's
// one use on a single 1st-level slot (arc run 2026-12-28, #32). The rest uses
// it by itself for a character with no player here, and always for a counter
// that comes back with every short rest, which costs them nothing.
function applySlotRecovery(
  campaign: Campaign,
  turnId: string,
  sheets: CharacterSheet[],
  reason: string,
): { recovered: string[]; offered: string[] } {
  const recovered: string[] = [];
  const offered: string[] = [];
  for (const stale of sheets) {
    const sheet = getSheetById(stale.id);
    if (!sheet?.spellcasting || sheet.deathSaves?.dead) {
      continue;
    }
    const theirs = playerChoosesHitDice(campaign.id, sheet) && !aiPlaysSheet(campaign, sheet);
    // Every counter whose effect returns slots on a short rest: Arcane and
    // Natural Recovery, The Net Remembers, Nanite Reserve (genre-a-slots.ts).
    let live = sheet;
    for (const id of Object.keys(sheet.resources ?? {})) {
      const state = live.resources?.[id];
      const def = resourceDef(id);
      if (!state || state.used >= state.max || !def || def.effect.kind !== "recover_slots" || def.effect.now || !live.spellcasting) {
        continue;
      }
      const back = slotsBackFrom(def, live);
      if (!back?.regained.length) {
        continue;
      }
      // A counter that comes back on a short rest (Psi Font's "on a short
      // rest", every one) is given back by the very rest that spends it.
      const everyRest = rechargeOf(def, live) === "short";
      if (!everyRest && theirs && !asksForRecovery(wordsThisTurn(campaign.id, live.id), def.displayName)) {
        offered.push(`${sheet.name} (${def.displayName}): would give back ${regainedLine(back.regained)}`);
        continue;
      }
      const patch = {
        spellcasting: { ...live.spellcasting, slots: back.slots },
        resources: { ...live.resources, [id]: { max: state.max, used: everyRest ? state.used : state.used + 1 } },
      };
      auditRest(campaign, turnId, live, "rest_short", patch, reason);
      live = getSheetById(live.id) ?? live;
      recovered.push(`${sheet.name} (${def.displayName}): ${regainedLine(back.regained)}`);
    }
  }
  return { recovered, offered };
}
