// Progress clocks: a named circle cut into segments that fills as a faction,
// a quest or a threat moves on, with a plain sentence for what happens when
// it is full. The idea is the progress clock of narrative games; here it is
// a pacing device the code holds, so the world changes for a reason anyone
// can read rather than because the storyteller felt like it.
//
// A clock is not rules text: nothing here touches the 5e engine. It is state
// the GM and the storyteller both move, kept with its history so the GM can
// see who moved it and why, and so a revert or an argument has a record.
//
// Pure by design: no "@/" imports and no I/O (the one import is the text
// helpers, themselves pure), so scripts/test-story-clocks.mjs drives every
// decision without a database. The rim is src/lib/db/story-clocks.ts.

import { findNamed, namesHolding } from "../language/text-logic.ts";
import { isPlaceStateKind, type PlaceStateKind } from "../world/place-state-logic.ts";

export const CLOCK_NAME_MAX = 80;
export const CLOCK_FILLS_MAX = 300;
export const CLOCK_REASON_MAX = 160;
// The sizes most tables use. Any whole number in range is accepted, because a
// long campaign's doom clock can want twelve.
export const CLOCK_PRESETS = [4, 6, 8] as const;
export const CLOCK_MIN_SEGMENTS = 2;
export const CLOCK_MAX_SEGMENTS = 12;
export const MAX_CLOCKS = 40;
// Enough to read back a campaign's worth of moves on one clock; older moves
// fall off the front, the clock's own count never does.
export const CLOCK_HISTORY_MAX = 40;

export const CLOCK_ATTACH_KINDS = ["faction", "quest", "threat"] as const;
export type ClockAttachKind = (typeof CLOCK_ATTACH_KINDS)[number];

// What moves a clock without anyone touching it. "day" is the default: a
// clock nobody remembers to advance is a clock that never matters, and the
// world moving a little each dawn is what a faction plotting off screen looks
// like. "week" suits a slow doom; "manual" a clock only events should move.
export const CLOCK_PACES = ["day", "week", "manual"] as const;
export type ClockPace = (typeof CLOCK_PACES)[number];
export const DEFAULT_CLOCK_PACE: ClockPace = "day";

// Who moved it, for the history line and the chronicle.
export type ClockMover = "gm" | "storyteller" | "time";

export type ClockTick = {
  at: string;
  by: ClockMover;
  // Signed: a clock can be pushed back when the party sets a plan back.
  delta: number;
  // The count after this move.
  filled: number;
  reason: string;
};

// What a clock does to a place when it fills (the living world, Dec 2026):
// the town falls, the mine is abandoned. By names, as places and factions are
// found everywhere else, so the effect survives a copy, an import and a
// bundle without remapping. The faction may be an id as well; the rim
// (src/lib/world/place-changes.ts) finds either.
export type ClockPlaceEffect = { place: string; state: PlaceStateKind; faction: string };

export type StoryClock = {
  id: string;
  name: string;
  segments: number;
  filled: number;
  attachKind: ClockAttachKind;
  // The faction or quest it belongs to; empty for a threat.
  attachId: string;
  // What happens when it fills, in one plain sentence.
  fills: string;
  pace: ClockPace;
  // What it does to a place when it fills; null for nothing.
  placeEffect: ClockPlaceEffect | null;
  // Days counted toward a weekly tick, so a week is seven dawns however the
  // days arrive (one long rest at a time, or a ten-day journey at once).
  carry: number;
  history: ClockTick[];
  filledAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ClockDraft = Pick<StoryClock, "name" | "segments" | "attachKind" | "attachId" | "fills" | "pace" | "placeEffect">;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function clampSegments(value: unknown): number {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return 6;
  return Math.min(CLOCK_MAX_SEGMENTS, Math.max(CLOCK_MIN_SEGMENTS, number));
}

export function normalizePace(raw: unknown): ClockPace {
  return (CLOCK_PACES as readonly unknown[]).includes(raw) ? (raw as ClockPace) : DEFAULT_CLOCK_PACE;
}

export function normalizeAttachKind(raw: unknown): ClockAttachKind {
  return (CLOCK_ATTACH_KINDS as readonly unknown[]).includes(raw) ? (raw as ClockAttachKind) : "threat";
}

export type ClockCheck = { clock: ClockDraft } | { error: string };

// The faction behind a filled clock's place effect: the one it names, else
// the faction the clock belongs to.
export function clockPlaceFaction(clock: Pick<StoryClock, "placeEffect" | "attachKind" | "attachId">): string {
  return clock.placeEffect?.faction || (clock.attachKind === "faction" ? clock.attachId : "");
}

// A clock's place effect as a form or a stored row sends it. A held place
// with no faction named is held by the faction the clock belongs to, read
// when it fills (clockPlaceFaction), so a copy whose faction was remapped
// still names the right one.
function readPlaceEffect(raw: unknown, attachKind: ClockAttachKind): ClockPlaceEffect | null | { error: string } {
  const source = raw as Record<string, unknown> | null;
  if (!source || typeof source !== "object") return null;
  const place = text(source.place, 80);
  if (!place) return null;
  if (!isPlaceStateKind(source.state)) return { error: "Pick what happens to the place when the clock fills." };
  const faction = text(source.faction, 80);
  if (source.state === "held" && !faction && attachKind !== "faction") return { error: "Pick who holds the place when the clock fills." };
  return { place, state: source.state, faction };
}

// A clock needs a name and something that happens when it fills: a clock
// with no consequence is a progress bar, and the storyteller has nothing to
// do with it when it is full.
export function checkClock(raw: unknown): ClockCheck {
  const source = (raw ?? {}) as Record<string, unknown>;
  const name = text(source.name, CLOCK_NAME_MAX);
  if (!name) {
    return { error: "A clock needs a name, such as \"The cult finishes the ritual\"." };
  }
  const fills = text(source.fills, CLOCK_FILLS_MAX);
  if (!fills) {
    return { error: "Say what happens when the clock fills, in one sentence." };
  }
  const attachKind = normalizeAttachKind(source.attachKind);
  const attachId = attachKind === "threat" ? "" : text(source.attachId, 64);
  if (attachKind !== "threat" && !attachId) {
    return { error: attachKind === "faction" ? "Pick the faction this clock belongs to." : "Pick the quest this clock belongs to." };
  }
  const placeEffect = readPlaceEffect(source.placeEffect, attachKind);
  if (placeEffect && "error" in placeEffect) return placeEffect;
  return {
    clock: {
      name,
      segments: clampSegments(source.segments),
      attachKind,
      attachId,
      fills,
      pace: normalizePace(source.pace),
      placeEffect,
    },
  };
}

function normalizeHistory(raw: unknown): ClockTick[] {
  if (!Array.isArray(raw)) return [];
  const movers: readonly string[] = ["gm", "storyteller", "time"];
  return raw
    .map((entry) => {
      const source = (entry ?? {}) as Record<string, unknown>;
      const delta = Math.round(Number(source.delta));
      const filled = Math.round(Number(source.filled));
      if (!Number.isFinite(delta) || !Number.isFinite(filled)) return null;
      return {
        at: text(source.at, 40),
        by: (movers.includes(source.by as string) ? source.by : "gm") as ClockMover,
        delta,
        filled: Math.max(0, filled),
        reason: text(source.reason, CLOCK_REASON_MAX),
      };
    })
    .filter((entry): entry is ClockTick => entry !== null)
    .slice(-CLOCK_HISTORY_MAX);
}

// A clock as it arrives from a bundle or an old row, every field made safe:
// the count stays inside the segments and the history inside its cap.
export function normalizeClock(raw: unknown, now: string): StoryClock | null {
  const checked = checkClock(raw);
  if ("error" in checked) return null;
  const source = (raw ?? {}) as Record<string, unknown>;
  const segments = checked.clock.segments;
  const filled = Math.min(segments, Math.max(0, Math.round(Number(source.filled)) || 0));
  return {
    id: text(source.id, 64),
    ...checked.clock,
    filled,
    carry: Math.min(6, Math.max(0, Math.round(Number(source.carry)) || 0)),
    history: normalizeHistory(source.history),
    filledAt: filled >= segments ? text(source.filledAt, 40) || now : null,
    createdAt: text(source.createdAt, 40) || now,
    updatedAt: text(source.updatedAt, 40) || now,
  };
}

export type ClockMove =
  | { clock: StoryClock; moved: number; filledNow: boolean; emptiedNow: boolean }
  | { error: string; refused: "rules" }
  | { error: string; retry: true };

// Moving a clock by a signed number of segments. The count never leaves
// 0..segments; a move that would change nothing is refused in words that
// say why, so the storyteller does not narrate a step that did not happen.
export function moveClock(clock: StoryClock, delta: number, by: ClockMover, reason: string, at: string): ClockMove {
  const step = Math.round(Number(delta));
  if (!Number.isFinite(step) || step === 0) {
    return { error: "Move the clock by at least one segment, forward or back.", retry: true };
  }
  if (step > 0 && clock.filled >= clock.segments) {
    return { error: `"${clock.name}" is already full. What it promised has come due; play that instead.`, refused: "rules" };
  }
  if (step < 0 && clock.filled <= 0) {
    return { error: `"${clock.name}" is empty, so it cannot go back any further.`, refused: "rules" };
  }
  const filled = Math.min(clock.segments, Math.max(0, clock.filled + step));
  const moved = filled - clock.filled;
  const tick: ClockTick = { at, by, delta: moved, filled, reason: text(reason, CLOCK_REASON_MAX) };
  const filledNow = filled >= clock.segments && clock.filled < clock.segments;
  return {
    clock: {
      ...clock,
      filled,
      history: [...clock.history, tick].slice(-CLOCK_HISTORY_MAX),
      filledAt: filled >= clock.segments ? clock.filledAt ?? at : null,
      updatedAt: at,
    },
    moved,
    filledNow,
    emptiedNow: filled < clock.segments && clock.filled >= clock.segments,
  };
}

// How many segments the dawns crossed are worth to one clock, and the days
// it carries toward its next weekly tick. A full clock takes nothing more,
// and its carry is dropped so a clock set back later starts a fresh week.
export function dawnTicks(clock: Pick<StoryClock, "pace" | "carry" | "filled" | "segments">, dawns: number): { ticks: number; carry: number } {
  const days = Math.max(0, Math.floor(dawns));
  if (!days || clock.pace === "manual" || clock.filled >= clock.segments) {
    return { ticks: 0, carry: clock.filled >= clock.segments ? 0 : clock.carry };
  }
  const room = clock.segments - clock.filled;
  if (clock.pace === "day") {
    return { ticks: Math.min(room, days), carry: 0 };
  }
  const total = clock.carry + days;
  return { ticks: Math.min(room, Math.floor(total / 7)), carry: total % 7 };
}

// The one line a clock reads as, for read_card, the GM's notices and the
// next-session page: what it is, how full, and what it promises.
export function clockLine(clock: Pick<StoryClock, "name" | "filled" | "segments" | "fills">): string {
  const state = clock.filled >= clock.segments ? "FULL" : `${clock.filled}/${clock.segments}`;
  return `${clock.name} [${state}]: when it fills, ${clock.fills.replace(/^when it fills,?\s*/i, "")}`;
}

// The clock the storyteller named, by id or by its whole name. A name that
// only shares words with a clock is refused with the clocks listed, never
// guessed: moving the wrong clock changes the world.
export function findClock(clocks: StoryClock[], ref: string): StoryClock | { error: string; retry: true } {
  const byId = clocks.find((clock) => clock.id === ref.trim());
  if (byId) return byId;
  const named = findNamed(clocks, ref, (clock) => [clock.name]);
  if (named) return named;
  const near = namesHolding(clocks, ref, (clock) => [clock.name]);
  const names = (near.length ? near : clocks).map((clock) => `"${clock.name}"`).join(", ");
  return {
    error: clocks.length
      ? `No clock is called "${ref}". ${near.length ? "Did you mean" : "The clocks are"} ${names}?`
      : "This campaign has no clocks.",
    retry: true,
  };
}
