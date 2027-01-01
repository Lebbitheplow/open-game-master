import { pickFound, type FoundWhere } from "@/lib/dm/found-them-logic";
import { placeLight } from "@/lib/dm/place-light";
import { sceneHoldsSettlement } from "@/lib/overworld/settlement";
import { vesselMph, type Conveyance } from "@/lib/srd/travel";
import type { TimeskipKind } from "@/lib/dm/world-tick-logic";
import {
  getCampaignById,
  getWorldTickJson,
  setStoryArc,
  setWorldTickJson,
} from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getCurrentLocation, getLocationByName, listLocations } from "@/lib/db/locations";
import { recordExtractedFacts } from "@/lib/db/facts";
import { publishEphemeral } from "@/lib/events";
import { advanceNpcAgency } from "@/lib/dm/npc-agency";
import { settleDriverless } from "@/lib/dm/story-settled";
import { listFactions } from "@/lib/db/factions";
import { clampPower, factionsNamedBy } from "@/lib/dm/faction-logic";
import { shiftFactionPower } from "@/lib/dm/faction-tools";
import { dangerHere } from "@/lib/realms/realm-here";
import { partsAhead } from "@/lib/dm/main-quest-logic";
import { rungPlaceEffects, rungWhy, standsAtBrink, type WorldArc } from "@/lib/dm/world-arc-logic";
import { sharesWord } from "@/lib/dm/npc-goal-logic";
import type { Campaign } from "@/lib/db/campaigns";
import { changePlace, partyIsAt, revealPlace } from "@/lib/world/place-changes";
import { wordReachesParty } from "@/lib/world/news";
import {
  DEFAULT_TICK_CONFIG,
  dangerTickConfig,
  pacedTickConfig,
  parseTickState,
  takeSparks,
  tickWorld,
  tickWorldQuietly,
  disturbedAfter,
  timeskipDisturbance,
  type Spark,
  type StoryMark,
  type TickConfig,
  type TickResult,
} from "@/lib/dm/world-tick-logic";

// The impure rim around world-tick-logic.ts: reads/writes the per-campaign
// counters, persists advanced world arcs back into the story arc, records
// reached rungs as DM-only facts, and hands pending sparks to the prompt.
// Runs on the post-narration heartbeat (turn.ts), so it is already
// serialized on the DM queue. Zero model calls.

function envNumber(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

// DM_TICK_* env knobs, read per tick so tuning needs no restart discipline.
function tickConfig(): TickConfig {
  const defaults = DEFAULT_TICK_CONFIG;
  return {
    surprise: {
      base: envNumber("DM_TICK_SURPRISE_BASE", defaults.surprise.base),
      slope: envNumber("DM_TICK_SURPRISE_SLOPE", defaults.surprise.slope),
      cap: envNumber("DM_TICK_SURPRISE_CAP", defaults.surprise.cap),
    },
    encounter: {
      grace: envNumber("DM_TICK_ENCOUNTER_GRACE", defaults.encounter.grace),
      slope: envNumber("DM_TICK_ENCOUNTER_SLOPE", defaults.encounter.slope),
      cap: envNumber("DM_TICK_ENCOUNTER_CAP", defaults.encounter.cap),
    },
    worldArcSlope: envNumber("DM_TICK_ARC_SLOPE", defaults.worldArcSlope),
    worldArcCap: envNumber("DM_TICK_ARC_CAP", defaults.worldArcCap),
    stallTurns: envNumber("DM_TICK_STALL_TURNS", defaults.stallTurns),
  };
}

// Where the story stands now, for the stall clock (world-tick-logic.ts
// storyMoved): taken when a turn starts and again when it ends.
export function storyMarkFor(campaignId: string): StoryMark {
  const arc = getCampaignById(campaignId)?.storyArc ?? null;
  const beat = arc ? arc.beats.findIndex((entry) => entry.status === "active") : -1;
  return {
    beat,
    ticked: beat >= 0 ? (arc!.beats[beat].waypoints ?? []).filter((waypoint) => waypoint.done).length : 0,
    settled: arc ? arc.beats.filter((entry) => entry.status === "done" || entry.status === "skipped").length : 0,
    place: getCurrentLocation(campaignId)?.id ?? "",
    fight: getActiveEncounter(campaignId)?.id ?? "",
  };
}

// Which world arcs hold at the brink (world-arc-logic.ts standsAtBrink): one
// the party opposes, and the antagonist's own while the played story still
// has a beat open. An arc is the antagonist's when its name or its driver
// shares a word with the story arc's antagonist.
function brinkHold(campaign: Campaign): (arc: WorldArc) => boolean {
  const story = campaign.storyArc;
  const against = `${story?.antagonist ?? ""} ${story?.villain?.name ?? ""}`;
  // A main quest's villain is still at it between two of its parts.
  const open = Boolean(story && partsAhead(story).length) || Boolean(story?.beats.some((beat) => beat.status !== "done" && beat.status !== "skipped"));
  return (arc) => standsAtBrink(arc, open && sharesWord(`${arc.name} ${arc.driver}`, against, campaign.gameSettings.tableLanguage));
}

// The threads as they stand before the dice: one whose driver is dead is over
// and stored so (story-settled.ts), and climbs no further.
function runningThreads(campaign: Campaign): WorldArc[] {
  const story = campaign.storyArc;
  if (!story) {
    return [];
  }
  const threads = settleDriverless(campaign.id, story.worldArcs);
  if (threads.some((thread, at) => thread.status !== story.worldArcs[at].status)) {
    setStoryArc(campaign.id, { ...story, worldArcs: threads });
  }
  return threads;
}

function persistTickResult(campaignId: string, result: TickResult) {
  const campaign = getCampaignById(campaignId);
  if (campaign?.storyArc && result.reachedRungs.length) {
    setStoryArc(campaignId, {
      ...campaign.storyArc,
      worldArcs: campaign.storyArc.worldArcs.map(
        (worldArc) =>
          result.worldArcs.find((advanced) => advanced.id === worldArc.id) ?? worldArc,
      ),
    });
    // A rung written with a place effect changes that place, or brings it
    // onto the map, as it is reached: by code, from what the arc's one
    // generation call wrote (src/lib/dm/world-arc-logic.ts RungPlace).
    // The news of it tells the rung in its own words, so the rung is no second
    // piece of news beside it: one notice read the same sentence twice.
    const names = listLocations(campaignId).map((location) => location.name);
    const told = new Set<string>();
    for (const reached of result.reachedRungs) {
      for (const effect of rungPlaceEffects(reached.arc)) {
        if (effect.reveal) {
          revealPlace(campaignId, effect.place);
        }
        // Not under the party's feet: what becomes of the place they stand in
        // is the played scene's to say.
        const there = getLocationByName(campaignId, effect.place);
        if (effect.state && !(there && partyIsAt(campaignId, there))) {
          const why = rungWhy(reached.rung, effect.place, names);
          const changed = changePlace(campaignId, { place: effect.place, kind: effect.state, faction: effect.faction, why, by: "arc" });
          if (why && "news" in changed && changed.news) {
            told.add(reached.arc.id);
          }
        }
      }
    }
    const inserted = [false, true].flatMap((news) =>
      recordExtractedFacts(
        campaignId,
        result.reachedRungs
          .filter((reached) => told.has(reached.arc.id) !== news)
          .map((reached) => ({
            category: "world" as const,
            subject: reached.arc.name,
            fact: `Off-screen, "${reached.arc.name}" advanced: ${reached.rung}`,
          })),
        "simulation",
        { knownBy: "dm", news },
      ),
    );
    if (inserted.length) {
      publishEphemeral(campaignId, "facts_updated", {});
    }
    // An arc that names a faction moves that faction's power when a rung
    // is reached (docs/vtt-parity-implementation-plan.md section 6).
    const factions = listFactions(campaignId);
    for (const reached of result.reachedRungs) {
      for (const faction of factionsNamedBy(`${reached.arc.name} ${reached.arc.driver}`, factions)) {
        shiftFactionPower(campaignId, faction.id, clampPower(faction.power + 1), `${faction.name} grew stronger as "${reached.arc.name}" advanced.`);
      }
    }
  }
  setWorldTickJson(campaignId, JSON.stringify(result.state));
}

// The per-turn tick: one d1000 roll per engine, sparks queued for the next
// player-driven turn. `moved` is whether the turn moved the story, which
// restarts the stall clock; `peaked` whether it ended a fight or settled a
// beat, which rolls no trouble on top of the win. Never throws (heartbeat
// callers must not wedge).
export function tickWorldState(campaignId: string, options: { moved?: boolean; peaked?: boolean } = {}) {
  try {
    const campaign = getCampaignById(campaignId);
    if (!campaign?.gameSettings.worldSimulation) {
      return;
    }
    const result = tickWorld(
      parseTickState(getWorldTickJson(campaignId)),
      runningThreads(campaign),
      { inEncounter: Boolean(getActiveEncounter(campaignId)), moved: options.moved, peaked: options.peaked, holds: brinkHold(campaign) },
      Math.random,
      // The table's combat pace moves the encounter dice (issue #432), and
      // the realm the party is in scales them (issue 1352).
      dangerTickConfig(pacedTickConfig(tickConfig(), campaign.gameSettings.combatPace), dangerHere(campaignId)),
    );
    persistTickResult(campaignId, result);
  } catch (error) {
    console.error("[world-tick] turn tick failed", error);
  }
}

// Timeskips (long rest, travel): several quiet world ticks at once plus a
// round of NPC goal advancement, so time passing means the world moved.
export function tickWorldTimeskip(campaignId: string, ticks: number): void {
  try {
    const campaign = getCampaignById(campaignId);
    if (!campaign?.gameSettings.worldSimulation) {
      return;
    }
    const result = tickWorldQuietly(
      parseTickState(getWorldTickJson(campaignId)),
      runningThreads(campaign),
      ticks,
      Math.random,
      pacedTickConfig(tickConfig(), campaign.gameSettings.combatPace),
      brinkHold(campaign),
    );
    persistTickResult(campaignId, result);
    advanceNpcAgency(campaignId, "", { rounds: 1, tickPressureCounters: false });
  } catch (error) {
    console.error("[world-tick] timeskip failed", error);
  }
}

// Whether something finds the party in the time it is about to spend (a rest,
// a leg on the road, a wait), and after how many of those minutes. Asked
// before the clock moves, so the clock stops where it happens. Null for a
// quiet stretch, in a fight, and at a table without the living world.
export function rollDisturbance(campaignId: string, input: { minutes: number; stretches: number; step?: number }): number | null {
  const campaign = getCampaignById(campaignId);
  if (!campaign?.gameSettings.worldSimulation || getActiveEncounter(campaignId) || (process.env.TIMESKIP_ENCOUNTERS ?? "").trim().toLowerCase() === "none") {
    return null;
  }
  const index = timeskipDisturbance(input.stretches, campaign.gameSettings.combatPace, Math.random, dangerHere(campaignId));
  return index === null ? null : disturbedAfter({ index, stretches: input.stretches, minutes: input.minutes, step: input.step ?? 10, rng: Math.random });
}

// What it is that finds them (found-them-logic.ts), by where they are:
// afloat, on the road, under ground, among people, or in the wild by day or
// by night.
export function whatFinds(campaignId: string, kind: TimeskipKind, aboard?: Conveyance): string {
  const here = getCurrentLocation(campaignId);
  const { kind: place, light } = placeLight(campaignId);
  const scene = here?.ambience?.bed;
  const where: FoundWhere =
    vesselMph(aboard) || scene === "ship" ? "water"
    : kind === "journey" ? "road"
    : place === "underground" ? "underground"
    : place === "indoors" || (scene && sceneHoldsSettlement(scene)) ? "settled"
    : light === "dark" ? "wild_night" : "wild_day";
  return pickFound(where, Math.random);
}

// Pending sparks are consumed on read: the caller is about to put them in a
// prompt, and a spark lost to a failed turn simply re-rolls later.
// They wait out a fight where they are, unread: "work a small surprise into
// the next scene" stood in the prompt of an ally's turn, and the model made
// the surprise of her ("her body lunges on strings not her own", arc run
// 2026-12-26, F79). The scene after the fight is the next scene.
export function consumePendingSparks(campaignId: string): Spark[] {
  try {
    const fight = getActiveEncounter(campaignId);
    if (fight && fight.kind !== "scene") {
      return [];
    }
    const campaign = getCampaignById(campaignId);
    if (!campaign?.gameSettings.worldSimulation) {
      return [];
    }
    const state = parseTickState(getWorldTickJson(campaignId));
    if (!state.sparks.length) {
      return [];
    }
    const taken = takeSparks(state, wordReachesParty(campaignId));
    if (taken.sparks.length) {
      setWorldTickJson(campaignId, JSON.stringify(taken.state));
    }
    return taken.sparks;
  } catch {
    return [];
  }
}
