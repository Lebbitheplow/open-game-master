// The GM's table timer: a turn timer that starts over each time the turn
// passes, or a countdown the GM sets for a scene ("the bridge burns through
// in five minutes"). Nothing runs until the GM starts one, so a table that
// never wants a timer never meets one, and there is no setting for it.
//
// The timer is one record, published whole as a persisted `table_timer` event
// (src/lib/dm/table-timer.ts) and read back by every screen. Nothing ticks on
// the server: each screen reads the time left from the record, the clock and
// the fight's own turnSince (encounters.ts timedTurnKey), so a reload, a late
// joiner and the TV view all show the same second.
//
// Pure, so the browser and the tests import it directly.

export type TimerKind = "turn" | "countdown";

export type TableTimer = {
  id: string;
  kind: TimerKind;
  // The length the GM picked, in seconds.
  seconds: number;
  // A countdown's words, shown with it ("The ritual completes").
  label?: string;
  // A turn timer belongs to the fight it was started in, and is gone when
  // that fight ends: the next fight starts without one.
  fightId?: string;
  // The instant counted from, in ms. A turn timer counts from the later of
  // this and the turn's own start, so a timer started mid-turn gives the
  // player its whole length.
  from: number;
  // Frozen at this instant while the GM holds it.
  pausedAt: number | null;
  // Time the GM added, and the turn it was added for (its turnSince; 0 for a
  // countdown): a turn's extra time is not carried into the next turn.
  bonus: { since: number; ms: number } | null;
  // Held by a table break rather than by the GM: Resume lets it run on.
  heldByBreak?: true;
};

// Drops the break's mark: whatever the GM does next is theirs.
function own(timer: TableTimer): TableTimer {
  const mine = { ...timer };
  delete mine.heldByBreak;
  return mine;
}

// What the screens are given about the fight; null with no fight running.
export type TimerTurn = {
  fightId: string;
  // When the turn under way began, in ms (PublicEncounter.turnSince).
  since?: number;
  // The floor is held for the enemies before the next player: the GM's own
  // time, which a turn timer does not count.
  enemies: boolean;
};

export type TimerReading = {
  kind: TimerKind;
  // held: a turn timer waiting out the enemies' turns.
  state: "running" | "paused" | "held" | "done";
  remainingMs: number;
  totalMs: number;
  // What is left, from 1 down to 0, for the hourglass and the ring.
  fraction: number;
  label?: string;
  // How long ago it reached zero; 0 while it still runs.
  overMs: number;
};

// The lengths offered as one tap each. A turn of thirty seconds is a lively
// table; a countdown is for a scene, so its lengths are minutes.
export const TURN_LENGTHS = [30, 60, 90, 120, 180] as const;
export const COUNTDOWN_LENGTHS = [60, 180, 300, 600, 900] as const;
export const DEFAULT_TURN_SECONDS = 60;
export const DEFAULT_COUNTDOWN_SECONDS = 300;
export const MIN_TIMER_SECONDS = 10;
export const MAX_TIMER_SECONDS = 3600;
export const TIMER_LABEL_MAX = 60;
export const BONUS_SECONDS = 30;
// Added time stops here: past it the GM wants a new timer, not a longer one.
const MAX_BONUS_MS = 10 * 60_000;
// A countdown that ran out stays on the screens this long, then steps aside
// by itself; the GM's console keeps it until they clear it.
export const DONE_SHOWN_MS = 60_000;

function turnKeyOf(timer: TableTimer, turn: TimerTurn | null): number {
  return timer.kind === "countdown" ? 0 : (turn?.since ?? 0);
}

// The instant this timer counts from now.
function startOf(timer: TableTimer, turn: TimerTurn | null): number {
  if (timer.kind === "countdown") {
    return timer.from;
  }
  return Math.max(timer.from, turn?.since ?? timer.from);
}

function bonusOf(timer: TableTimer, turn: TimerTurn | null): number {
  if (!timer.bonus) {
    return 0;
  }
  return timer.bonus.since === turnKeyOf(timer, turn) ? timer.bonus.ms : 0;
}

// The time left on the timer at `now`, or null when it shows nowhere: a turn
// timer outside the fight it was started in.
export function readTimer(timer: TableTimer | null, now: number, turn: TimerTurn | null): TimerReading | null {
  if (!timer) {
    return null;
  }
  if (timer.kind === "turn" && (!turn || turn.fightId !== timer.fightId)) {
    return null;
  }
  const totalMs = timer.seconds * 1000 + bonusOf(timer, turn);
  if (timer.kind === "turn" && turn?.enemies) {
    return { kind: timer.kind, state: "held", remainingMs: totalMs, totalMs, fraction: 1, overMs: 0 };
  }
  const clock = timer.pausedAt ?? now;
  const elapsed = Math.max(0, clock - startOf(timer, turn));
  const remainingMs = Math.max(0, totalMs - elapsed);
  const state = remainingMs === 0 ? "done" : timer.pausedAt !== null ? "paused" : "running";
  return {
    kind: timer.kind,
    state,
    remainingMs,
    totalMs,
    fraction: totalMs > 0 ? remainingMs / totalMs : 0,
    ...(timer.label ? { label: timer.label } : {}),
    overMs: state === "done" ? Math.max(0, clock - startOf(timer, turn) - totalMs) : 0,
  };
}

// Whether the players' screens and the TV still show it. A countdown that ran
// out a minute ago has said what it had to.
export function timerShown(reading: TimerReading | null): reading is TimerReading {
  return reading !== null && !(reading.kind === "countdown" && reading.state === "done" && reading.overMs > DONE_SHOWN_MS);
}

// "1:05", "0:09".
export function formatTimer(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export type TimerEdit =
  | { op: "start"; kind: TimerKind; seconds: number; label?: string }
  | { op: "pause" }
  | { op: "resume" }
  | { op: "add" }
  | { op: "restart" }
  | { op: "stop" };

// The timer after the GM's edit, or an error in plain words. `id` is minted
// by the caller so this stays deterministic.
export function editTimer(
  current: TableTimer | null,
  edit: TimerEdit,
  context: { now: number; id: string; turn: TimerTurn | null },
): { timer: TableTimer | null } | { error: string } {
  const { now, turn } = context;
  if (edit.op === "start") {
    if (edit.kind === "turn" && !turn) {
      return { error: "A turn timer runs in a fight. Start a countdown instead, or start it once the fight is on." };
    }
    const seconds = Math.round(edit.seconds);
    if (!Number.isFinite(seconds) || seconds < MIN_TIMER_SECONDS || seconds > MAX_TIMER_SECONDS) {
      return { error: `A timer runs from ${MIN_TIMER_SECONDS} seconds to an hour.` };
    }
    const label = edit.kind === "countdown" ? edit.label?.trim().slice(0, TIMER_LABEL_MAX) : undefined;
    return {
      timer: {
        id: context.id,
        kind: edit.kind,
        seconds,
        ...(label ? { label } : {}),
        ...(edit.kind === "turn" && turn ? { fightId: turn.fightId } : {}),
        from: now,
        pausedAt: null,
        bonus: null,
      },
    };
  }
  if (edit.op === "stop") {
    return { timer: null };
  }
  if (!current || readTimer(current, now, turn) === null) {
    return { error: "There is no timer running to change." };
  }
  if (edit.op === "pause") {
    // Held by the GM now, so the break's Resume leaves it held.
    return { timer: { ...own(current), pausedAt: current.pausedAt ?? now } };
  }
  if (edit.op === "resume") {
    if (current.pausedAt === null) {
      return { timer: current };
    }
    // Picks up where it stood: the time already run is counted from now. A
    // turn that passed while it was held starts its own time in full.
    const ran = Math.max(0, current.pausedAt - startOf(current, turn));
    return { timer: { ...own(current), from: now - ran, pausedAt: null } };
  }
  if (edit.op === "restart") {
    return { timer: { ...own(current), from: now, pausedAt: null, bonus: null } };
  }
  // add: thirty seconds more for this turn (or the countdown).
  const since = turnKeyOf(current, turn);
  const had = current.bonus && current.bonus.since === since ? current.bonus.ms : 0;
  return { timer: { ...current, bonus: { since, ms: Math.min(MAX_BONUS_MS, had + BONUS_SECONDS * 1000) } } };
}

// A stored payload read back defensively: the event log is old data.
export function timerFrom(payload: unknown): TableTimer | null {
  const value = (payload as { timer?: unknown } | null)?.timer as Partial<TableTimer> | null | undefined;
  if (!value || typeof value !== "object" || typeof value.id !== "string") {
    return null;
  }
  const kind = value.kind === "countdown" ? "countdown" : value.kind === "turn" ? "turn" : null;
  const seconds = Number(value.seconds);
  const from = Number(value.from);
  if (!kind || !Number.isFinite(seconds) || !Number.isFinite(from)) {
    return null;
  }
  const pausedAt = value.pausedAt === null || value.pausedAt === undefined ? null : Number(value.pausedAt);
  const bonus = value.bonus && Number.isFinite(Number(value.bonus.since)) && Number.isFinite(Number(value.bonus.ms))
    ? { since: Number(value.bonus.since), ms: Number(value.bonus.ms) }
    : null;
  return {
    id: value.id,
    kind,
    seconds,
    ...(typeof value.label === "string" && value.label ? { label: value.label } : {}),
    ...(typeof value.fightId === "string" ? { fightId: value.fightId } : {}),
    from,
    pausedAt: pausedAt !== null && Number.isFinite(pausedAt) ? pausedAt : null,
    bonus,
    ...(value.heldByBreak === true && pausedAt !== null ? { heldByBreak: true as const } : {}),
  };
}

// What a screen needs of the fight for its timer, from the public encounter.
export function timerTurnOf(encounter: { id: string; status?: string; orderReady: boolean; turnSince?: number; enemyTurns?: boolean } | null | undefined): TimerTurn | null {
  if (!encounter || encounter.status === "ended" || !encounter.orderReady) {
    return null;
  }
  return {
    fightId: encounter.id,
    ...(encounter.turnSince !== undefined ? { since: encounter.turnSince } : {}),
    enemies: encounter.enemyTurns === true,
  };
}

// The TV's timer face follows the table's setting, as its art does: sand for
// a fantasy or a mystery, a candle burning down for horror, a lit ring where
// the setting runs on machines. No setting picks it.
export type TimerFace = "hourglass" | "candle" | "ring";

export function timerFace(genre: string | null | undefined): TimerFace {
  if (genre === "horror" || genre === "dark_fantasy") {
    return "candle";
  }
  if (genre === "cyberpunk" || genre === "steampunk" || genre === "post_apocalyptic") {
    return "ring";
  }
  return "hourglass";
}

// The last stretch reads as urgent: the final fifth, or the final ten
// seconds of a long timer.
export function timerUrgent(reading: TimerReading): boolean {
  return reading.state === "running" && (reading.fraction <= 0.2 || reading.remainingMs <= 10_000);
}
