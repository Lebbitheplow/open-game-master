import { tickEffectMinutes } from "@/lib/db/active-effects";
import { mummyRotClock } from "@/lib/dm/mummy-rot";
import { regenerationClock } from "@/lib/dm/regeneration-ring";
import { getCampaignById } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { gutterBurntLights } from "@/lib/dm/light-timers";
import { burnCarriedLights } from "@/lib/dm/carried-light-clock";
import { fadeBeads } from "@/lib/dm/ar-ws-bead-store";
import { dawnsBetween, rechargeAtDawn } from "@/lib/dm/item-charges";
import { mealAtTable, upkeepAtDawns } from "@/lib/dm/supplies";
import { afflictionClockTick } from "@/lib/dm/afflictions";
import { poisonClockTick } from "@/lib/dm/affliction-poisons";
import { hitDiseaseClockTick } from "@/lib/dm/hit-disease";
import { fireCalendarEvents } from "@/lib/dm/calendar-fire";
import { tickClockConditions, type ClockSpare } from "@/lib/dm/condition-tick";
import { settleMindsByClock } from "@/lib/dm/mind-hold";
import { commandedHourlySaves } from "@/lib/dm/ar-ws-command-hours";
import { settleInfusions } from "@/lib/dm/infuse-item";
import { oathsAtDawn } from "@/lib/dm/oathbow";
import { tickStoryClocksAtDawn } from "@/lib/dm/story-progress";
import { getDatabase, parseJson } from "@/lib/db/core";
import { getSheetById } from "@/lib/db/sheets";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { conscienceClockTick } from "@/lib/dm/conscience";
import { currentTurnId } from "@/lib/dm/job-control";
import { patchSheetAudited } from "@/lib/dm/audited-patch";
import { clockTurnOf, liveClockMoves, markClockMovesReverted, recordClockMove } from "@/lib/db/clock-moves";
import { rewindClock, type ClockImage, type ClockRewind } from "@/lib/dm/clock-rewind-logic";
import {
  advance,
  clampInstant,
  normalizeClock,
  toldInstant,
  type AdvanceUnit,
  type CalendarDefinition,
  type CampaignClock,
  type Instant,
} from "@/lib/dm/calendar";
import type { ToolError } from "@/lib/dm/tool-errors";
import { legsWithinDay } from "@/lib/srd/travel";

// Reading and writing the campaign's in-world clock.
//
// One column on the campaign row, hydrated onto every Campaign as `clock`, so
// the DM prompt, the status bar and every engine that wants to know what day
// it is read the same value without a second query. The functions here exist
// for the callers that MOVE it: travel, rests, and the DM saying a week goes
// by.

export function getClock(campaignId: string): CampaignClock {
  const row = getDatabase()
    .prepare(`SELECT clock_json FROM campaigns WHERE id = ?`)
    .get(campaignId) as { clock_json?: string } | undefined;
  return normalizeClock(parseJson(row?.clock_json ?? "", null));
}

export function setClock(campaignId: string, clock: CampaignClock) {
  getDatabase()
    .prepare(`UPDATE campaigns SET clock_json = ? WHERE id = ?`)
    .run(JSON.stringify(clock), campaignId);
}

// How long the choosing of hit dice after a short rest stays open while the
// clock only moves by itself.
const SHORT_REST_CHOICE_MINUTES = 30;

// Moving the clock forward, read and written in one place so two engines
// advancing it at once (a rest finishing while the world ticks) cannot both
// write from the same stale instant.
export function advanceClock(
  campaignId: string,
  amount: number,
  unit: AdvanceUnit,
  // A meal the story named as this time began (issue 793): written here, past
  // the last refusal and after `current` is read, so a clock that does not
  // move eats nothing and "Revert this turn" takes the meal back with the time.
  // `lifestyle`: whose lifestyle the caller charges for the dawns crossed, by
  // character id, with the copper a day their work covers (supplies.ts
  // upkeepAtDawns); only they are fed by it.
  // `resting`: the time is a rest (take_rest), when no new light is lit
  // (carried-light-clock.ts).
  // `automatic`: the minutes a move or a scene took, passed by the server
  // with nobody saying so (src/lib/dm/scene-time.ts). They leave the choosing
  // of hit dice after a short rest open, and do not count down what the turn
  // they belong to has only just laid (ClockSpare).
  options: { meal?: boolean; lifestyle?: Record<string, number>; resting?: boolean; onTheRoad?: boolean; automatic?: ClockSpare } = {},
): { clock: CampaignClock; minutes: number; deathSaves: string[]; hourSaves: string[]; mindsFreed: string[] } | ToolError {
  const current = getClock(campaignId);
  const moved = advance(current.instant, amount, unit);
  if ("error" in moved) {
    return moved;
  }
  const clock = { ...current, instant: moved.instant };
  // Time moving on closes the choosing of hit dice after a short rest: time
  // the story named, not the few minutes a scene takes by itself, or the
  // window shut on a player in the turn after the rest.
  if (!options.automatic) {
    delete clock.shortRest;
    delete clock.byItself;
  } else {
    // Kept apart from told time (calendar.ts toldInstant).
    clock.byItself = (current.byItself ?? 0) + moved.minutes;
    // Half an hour of scenes after the rest, and its hit dice are spent or
    // left: the choice does not stay open for the rest of the day.
    if (clock.byItself >= SHORT_REST_CHOICE_MINUTES) {
      delete clock.shortRest;
    }
  }
  const fed = options.meal ? mealAtTable(campaignId, current.supplies ?? {}, current.waterRation) : null;
  if (fed) {
    clock.supplies = fed;
    clock.mealAtDawn = true;
  }
  // A Wild Shape lasts hours, and the hours are these.
  const lapsed = Object.entries(current.shapeEnds ?? {}).filter(([, ends]) => ends <= moved.instant);
  if (lapsed.length) {
    const shapeEnds = Object.fromEntries(
      Object.entries(current.shapeEnds ?? {}).filter(([, ends]) => ends > moved.instant),
    );
    if (Object.keys(shapeEnds).length) {
      clock.shapeEnds = shapeEnds;
    } else {
      delete clock.shapeEnds;
    }
  }
  setClock(campaignId, clock);
  // Kept for the turn that moved it, so its revert can move it back
  // (issue #622). The GM's own controls move it in no turn.
  const turnId = currentTurnId();
  if (turnId) {
    recordClockMove(campaignId, turnId, current, moved.instant);
  }
  for (const [characterId] of lapsed) {
    const sheet = getSheetById(characterId);
    if (sheet?.campaignId === campaignId && sheet.wildShape?.kind === "wildshape") {
      // Audited, so the turn's revert gives the form back with the hours.
      patchSheetAudited(campaignId, sheet.id, { wildShape: null }, {
        kind: "wild_shape",
        reason: "the Wild Shape's hours ran out",
        delta: { ended: true },
      });
    }
  }
  // Timed conditions and active effects run on the same clock outside combat
  // (issue #30): a poison or a "for ten rounds" effect that outlasted the
  // fight wears off on the road or over a night's rest. Doing it here rather
  // than in each caller means travel, a rest and pass_time all expire the
  // same things. Inside an encounter the round wrap owns them
  // (condition-tick.ts), so a DM nudging the clock mid-fight does not count
  // the same time twice.
  let deathSaves: string[] = [];
  if (!getActiveEncounter(campaignId)) {
    const spare = options.automatic;
    tickEffectMinutes(campaignId, moved.minutes, spare ? (effect) => effect.createdAt >= spare.since : undefined);
    const campaign = getCampaignById(campaignId);
    if (campaign) {
      deathSaves = tickClockConditions(campaign, moved.minutes, current.instant, spare);
    }
    // A Ring of Regeneration's d6 for every ten minutes (regeneration-ring.ts).
    regenerationClock(campaignId, current.instant, moved.instant);
  }
  // Command Undead: a commanded undead of Intelligence 12 repeats its save
  // as each hour ends, in a fight or out (src/lib/dm/ar-ws-command-hours.ts).
  const hourSaves = commandedHourlySaves(campaignId, current.instant, moved.instant);
  // A charm's hour on somebody of the story (src/lib/dm/mind-hold.ts).
  const mindsFreed = settleMindsByClock(campaignId, moved.instant, options.automatic?.since);
  // An artificer's infusions outlast their death by days (infuse-item.ts).
  const infusedIn = getCampaignById(campaignId);
  if (infusedIn) {
    settleInfusions(infusedIn, current.instant, moved.instant);
  }
  // The same clock burns torches down and brings the calendar's days round
  // (docs/vtt-parity-implementation-plan.md 7.2 and 7.3): the lights the
  // party carries, on the board and off it, then the board's own.
  burnCarriedLights(campaignId, current.instant, moved.instant, options);
  gutterBurntLights(campaignId, moved.instant);
  // And ends the hour of an Arcane Abeyance bead (ar-ws-bead-store.ts).
  fadeBeads(campaignId, moved.instant);
  // Every dawn crossed refills the wands and staffs that regain at dawn,
  // and, under the supplies variant, ends a day of eating and drinking.
  rechargeAtDawn(campaignId, current.instant, moved.instant);
  const dawns = dawnsBetween(current.instant, moved.instant);
  // An Oathbow's oath ends at a dawn (oathbow.ts).
  if (dawns) {
    oathsAtDawn(campaignId);
    // The GM's progress clocks that run with time (story-progress.ts): the
    // world moves on while the party rests, travels or spends downtime.
    tickStoryClocksAtDawn(campaignId, dawns);
  }
  const hunger = upkeepAtDawns(campaignId, dawns, clock.supplies ?? {}, clock.mealAtDawn === true, options.lifestyle);
  if (hunger || (dawns && clock.mealAtDawn)) {
    // The dawn uses the meal up, with the variant since turned off as well.
    const dawned = getClock(campaignId);
    delete dawned.mealAtDawn;
    setClock(campaignId, hunger ? { ...dawned, supplies: hunger } : dawned);
  }
  fireCalendarEvents(campaignId, current.calendar, current.instant, moved.instant);
  // A disease's symptoms, a long madness ending, a poison's daily save or
  // its midnight (src/lib/dm/afflictions.ts, affliction-poisons.ts).
  afflictionClockTick(campaignId, moved.instant);
  poisonClockTick(campaignId, moved.instant);
  // A bite's disease and its save every 24 hours (hit-disease.ts).
  hitDiseaseClockTick(campaignId, moved.instant);
  // Mummy rot's 3d6 off the maximum for every 24 hours (mummy-rot.ts).
  mummyRotClock(campaignId, current.instant, moved.instant);
  // A companion's ultimatum whose deadline it passed (issue 503).
  if (conscienceClockTick(campaignId)) {
    publishEphemeral(campaignId, "relationships_updated", {});
  }
  const after = getClock(campaignId);
  // The header shows the time to every seat, so it is told in a turn and out
  // of one (armor put on from the sheet, the GM's own controls). In a turn the
  // event log lists the move and offers its revert, a clock-only turn's too
  // (issue #622).
  publishPersisted(campaignId, "clock_changed", {
    clock: after,
    ...(turnId ? { move: clockTurnOf(campaignId, turnId) } : {}),
  });
  return { clock: after, minutes: moved.minutes, deathSaves, hourSaves, mindsFreed };
}

// The whole clock as the turn found it and left it, from the campaign row
// the turn kept (src/lib/db/turn-journal.ts), or null when the turn kept
// none. A turn whose work is not sealed yet left it as it stands now.
function turnClockImage(campaignId: string, turnId: string, current: CampaignClock): ClockImage | null {
  const row = getDatabase()
    .prepare(`SELECT before_json, after_json, sealed FROM turn_rows WHERE turn_id = ? AND tbl = 'campaigns' AND row_id = ? AND reverted_at IS NULL`)
    .get(turnId, campaignId) as { before_json: string | null; after_json: string | null; sealed: number } | undefined;
  const clockOf = (json: string | null) => parseJson<{ clock_json?: string } | null>(json, null)?.clock_json;
  const before = clockOf(row?.before_json ?? null);
  if (!row || before === undefined) {
    return null;
  }
  const after = row.sealed ? clockOf(row.after_json) : undefined;
  return { before: normalizeClock(parseJson(before ?? "", null)), after: after === undefined ? current : normalizeClock(parseJson(after ?? "", null)) };
}

// What reverting this turn would do to the clock (src/lib/dm/
// clock-rewind-logic.ts), without doing it: null when the turn changed
// nothing on it, `kept` when the clock has moved on since.
export function previewTurnClockRewind(campaignId: string, turnId: string): ClockRewind | null {
  const current = getClock(campaignId);
  return rewindClock(current, liveClockMoves(campaignId, turnId), turnClockImage(campaignId, turnId, current));
}

// "Revert this turn" puts back what the turn changed on the clock, read
// after the sheets are restored so what their undo wrote to the clock (a
// long rest forgotten) stands, and before the turn's rows are marked taken
// back. Returns what it did, or null for a turn that left the clock alone
// (issue #622).
export function rewindTurnClock(campaignId: string, turnId: string): ClockRewind | null {
  const plan = previewTurnClockRewind(campaignId, turnId);
  if (!plan) {
    return null;
  }
  setClock(campaignId, "restored" in plan ? plan.restored : plan.kept);
  markClockMovesReverted(campaignId, turnId);
  return plan;
}

// Setting the date by hand, which only a DM does and only to start a campaign
// somewhere other than day one, or to correct a drift.
export function setClockInstant(campaignId: string, instant: Instant): CampaignClock {
  const { byItself: _was, ...current } = getClock(campaignId);
  void _was;
  const clock = { ...current, instant: clampInstant(instant) };
  setClock(campaignId, clock);
  return clock;
}

// Swapping the calendar keeps the instant, so the same moment is simply
// described differently. Changing what a year means would otherwise silently
// move every date the campaign has ever written down.
export function setCalendar(campaignId: string, calendar: CalendarDefinition): CampaignClock {
  const current = getClock(campaignId);
  const clock = { ...current, calendar };
  setClock(campaignId, clock);
  return clock;
}

// Writes down when a druid's beast form runs out: so many in-world hours
// from now. Taking a new form replaces the old entry.
export function recordShapeEnd(campaignId: string, characterId: string, hours: number) {
  const current = getClock(campaignId);
  setClock(campaignId, {
    ...current,
    shapeEnds: {
      ...(current.shapeEnds ?? {}),
      [characterId]: clampInstant(current.instant + Math.max(1, Math.round(hours)) * 60),
    },
  });
}

// Writes down when these characters' long rest ended, which is what the
// next one is measured from (src/lib/dm/calendar.ts longRestAllowed).
export function recordLongRests(campaignId: string, characterIds: string[], endedAt: Instant) {
  if (!characterIds.length) {
    return;
  }
  const current = getClock(campaignId);
  const longRests = { ...(current.longRests ?? {}) };
  for (const id of characterIds) {
    longRests[id] = clampInstant(endedAt);
  }
  setClock(campaignId, { ...current, longRests });
}

// Where the clock stood as each of these characters' rest ended, short or
// long (CampaignClock.restEnds).
export function recordRestEnds(campaignId: string, characterIds: string[]) {
  if (!characterIds.length) {
    return;
  }
  const current = getClock(campaignId);
  const restEnds = { ...(current.restEnds ?? {}) };
  for (const id of characterIds) {
    restEnds[id] = current.instant;
  }
  setClock(campaignId, { ...current, restEnds });
}

// Whether this character's last rest ended where the clock stands now: no
// time has been told since it (the minutes a scene takes by itself are not
// counted, or a choice made "as the rest ends" came too late a turn on).
export function justRested(campaignId: string, characterId: string): boolean {
  const clock = getClock(campaignId);
  return clock.restEnds?.[characterId] === toldInstant(clock);
}

// The pace the party travels at, until they stop (src/lib/dm/check-tools.ts
// reads it for passive Perception).
export function setTravelPace(campaignId: string, pace: CampaignClock["travelPace"] | null) {
  const current = getClock(campaignId);
  const { travelPace: _was, ...rest } = current;
  void _was;
  setClock(campaignId, pace ? { ...rest, travelPace: pace } : rest);
}

// A crossing to another realm under way, or (null) none (issue 1352,
// src/lib/dm/realm-travel.ts).
export function setJourney(campaignId: string, journey: CampaignClock["journey"] | null) {
  const { journey: _was, ...rest } = getClock(campaignId);
  void _was;
  setClock(campaignId, journey ? { ...rest, journey } : rest);
}

// The one move into another realm a finished crossing or a travel spell
// allows, or (null) none.
export function setArrival(campaignId: string, arrival: CampaignClock["arrival"] | null) {
  const { arrival: _was, ...rest } = getClock(campaignId);
  void _was;
  setClock(campaignId, arrival ? { ...rest, arrival } : rest);
}

// The long rest something broke into and what it had left, or (null) none
// (src/lib/dm/rest-plan.ts).
export function setBrokenRest(campaignId: string, broken: CampaignClock["brokenRest"] | null) {
  const { brokenRest: _was, ...rest } = getClock(campaignId);
  void _was;
  setClock(campaignId, broken ? { ...rest, brokenRest: broken } : rest);
}

// Where the march set out and how far it has come, or (null) nowhere
// (src/lib/dm/march-place.ts).
export function setMarchSetOut(campaignId: string, setOut: CampaignClock["setOut"] | null) {
  const { setOut: _was, ...rest } = getClock(campaignId);
  void _was;
  setClock(campaignId, setOut ? { ...rest, setOut } : rest);
}

// The places that are only a stretch of road, while somebody is on one
// (src/lib/dm/on-the-road.ts).
export function setRoads(campaignId: string, roads: NonNullable<CampaignClock["roads"]>) {
  const { roads: _was, ...rest } = getClock(campaignId);
  void _was;
  setClock(campaignId, roads.length ? { ...rest, roads } : rest);
}

// The ways gone between places (src/lib/dm/ways.ts).
export function setWays(campaignId: string, ways: NonNullable<CampaignClock["ways"]>) {
  setClock(campaignId, { ...getClock(campaignId), ways });
}

// What is left of a journey something stopped, or (null) none
// (src/lib/dm/stopped-journey.ts).
export function setStoppedJourney(campaignId: string, stopped: CampaignClock["stopped"] | null) {
  const { stopped: _was, ...rest } = getClock(campaignId);
  void _was;
  setClock(campaignId, stopped ? { ...rest, stopped } : rest);
}

// A stretch of travel that just ended and who travelled it, kept for the
// day after it (src/lib/srd/travel.ts forcedMarchSpan). `carried`: ridden
// aboard a vehicle, no hour of it marched.
export function recordMarch(campaignId: string, end: number, minutes: number, ids: string[], carried = false) {
  const current = getClock(campaignId);
  setClock(campaignId, { ...current, marched: [...legsWithinDay(current.marched ?? [], end), { end, minutes, ids, ...(carried ? { carried: true as const } : {}) }] });
}

// How much water the party finds each day, for the `supplies` variant
// (src/lib/dm/supplies.ts); "plenty" clears a shortage.
export function setWaterRation(campaignId: string, ration: "plenty" | "half" | "none") {
  const { waterRation: _was, ...rest } = getClock(campaignId);
  void _was;
  setClock(campaignId, ration === "plenty" ? rest : { ...rest, waterRation: ration });
}

// Undoing a long rest gives back the 24 hours it started: the character may
// take the rest again (sheet-undo.ts). Only the rest the undo reverts is
// forgotten, so a later one still counts.
export function forgetLongRest(campaignId: string, characterId: string) {
  const current = getClock(campaignId);
  if (!current.longRests?.[characterId]) {
    return;
  }
  const longRests = { ...current.longRests };
  delete longRests[characterId];
  setClock(campaignId, { ...current, longRests });
}

// After a short rest, the characters whose players choose their own hit
// dice (src/lib/dm/rest-tools.ts). Replaces any earlier window.
export function openShortRestWindow(campaignId: string, characterIds: string[]) {
  const current = getClock(campaignId);
  const { shortRest: _old, ...rest } = current;
  void _old;
  setClock(campaignId, characterIds.length ? { ...rest, shortRest: { ids: characterIds, sung: [], fed: [] } } : rest);
}

// Whether this character may still spend hit dice from the rest just taken.
export function inShortRestWindow(campaignId: string, characterId: string): boolean {
  return getClock(campaignId).shortRest?.ids.includes(characterId) ?? false;
}

// The one die a rest adds for a creature that spends hit dice, once a rest
// each: the Song of Rest's ("sung") and a Chef's meal's ("fed").
export type RestDie = "sung" | "fed";

// Whether this character's die of that kind is still unspent in the open
// window. Reads only: the sheet shows a player what their next hit die rolls
// before they roll it, and showing it must not spend it.
export function restDieLeft(campaignId: string, characterId: string, which: RestDie): boolean {
  const rest = getClock(campaignId).shortRest;
  return Boolean(rest) && !(rest?.[which] ?? []).includes(characterId);
}

// Marks this character's die of that kind as spent in the open window, and
// says whether it had been unspent.
export function claimRestDie(campaignId: string, characterId: string, which: RestDie): boolean {
  const current = getClock(campaignId);
  if (!current.shortRest || (current.shortRest[which] ?? []).includes(characterId)) {
    return false;
  }
  setClock(campaignId, {
    ...current,
    shortRest: { ...current.shortRest, [which]: [...(current.shortRest[which] ?? []), characterId] },
  });
  return true;
}
