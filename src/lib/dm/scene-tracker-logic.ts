// Exploration and social encounter trackers: structure for the scenes that
// are not fights.
//
// Combat has an encounter row, an initiative order, a round counter and a
// win condition. A chase, a negotiation, a ritual and a skill challenge have
// exactly the same shape and had none of it: they were prose, and whether
// the party was winning was a thing the DM held in their head.
//
// A tracker is a clock with participants: N successes before M failures,
// counted in rounds, with each round's checks recorded. That is the 4e skill
// challenge, the Blades progress clock and the 5e chase all at once, because
// they are the same object.
//
// Pure by design: no imports beyond types, so scripts/test-scene-tracker.mjs can
// load it and the console can preview a clock before starting it.

import type { ToolError } from "@/lib/dm/tool-errors";

export const TRACKER_KINDS = ["exploration", "social", "chase", "ritual"] as const;
export type TrackerKind = (typeof TRACKER_KINDS)[number];

export const TRACKER_KIND_LABELS: Record<TrackerKind, string> = {
  exploration: "Exploration",
  social: "Negotiation",
  chase: "Chase",
  ritual: "Ritual or task",
};

export const TRACKER_KIND_HINTS: Record<TrackerKind, string> = {
  exploration: "Crossing something dangerous: a swamp, a collapsing ruin, a blizzard.",
  social: "Talking someone round. Each round is one approach, and a failure hardens them.",
  chase: "Running someone down, or away. Failures are ground lost.",
  ritual: "A long working under pressure. Failures are the thing going wrong.",
};

export const TRACKER_TITLE_MAX = 80;
export const MAX_CLOCK = 12;
export const MAX_ROUNDS_RECORDED = 40;

export type TrackerEntry = {
  round: number;
  characterId: string;
  characterName: string;
  // What they tried, in the DM's or the player's words.
  approach: string;
  skill: string;
  dc: number;
  total: number;
  success: boolean;
};

export type SceneTracker = {
  id: string;
  campaignId: string;
  kind: TrackerKind;
  title: string;
  // What winning looks like and what losing looks like, in the DM's words.
  // Written down at the start so the outcome is not renegotiated at the end.
  onSuccess: string;
  onFailure: string;
  successesNeeded: number;
  failuresAllowed: number;
  successes: number;
  failures: number;
  round: number;
  // Every check that has counted, newest last.
  log: TrackerEntry[];
  // "running" until it resolves; then it stays for the record.
  status: TrackerStatus;
  // Which characters are in it. Empty means the whole party.
  characterIds: string[];
  createdAt: string;
  // A goal inside a fight (arc run 2026-12-26, F187: a rite spoken line by
  // line while the fight went on, with nobody knowing how many lines were
  // left): the fight it belongs to. Its rounds are the fight's, it may have
  // no failure limit (failuresAllowed 0: the fight is the pressure), and it
  // ends with the fight.
  encounterId?: string;
  // The words the goal's checks are told in, so a check rolled with another
  // tool is counted toward it (src/lib/dm/scene-goal.ts).
  stems?: string[];
};

export const TRACKER_STATUSES = ["running", "won", "lost", "abandoned"] as const;
export type TrackerStatus = (typeof TRACKER_STATUSES)[number];

export type TrackerInput = {
  kind: unknown;
  title: unknown;
  successesNeeded?: unknown;
  failuresAllowed?: unknown;
  onSuccess?: unknown;
  onFailure?: unknown;
  characterIds?: unknown;
  // Begun inside this fight: a goal with no failure limit unless one is given.
  encounterId?: string;
};

// The 4e default and still the best starting shape: three failures ends it,
// and the successes needed scale with how hard the DM wants it to be.
export const DEFAULT_SUCCESSES = 4;
export const DEFAULT_FAILURES = 3;

export function checkTracker(
  input: TrackerInput,
): { tracker: Omit<SceneTracker, "id" | "campaignId" | "createdAt"> } | ToolError {
  const kind = String(input.kind ?? "") as TrackerKind;
  if (!TRACKER_KINDS.includes(kind)) {
    return { error: `"${input.kind}" is not a kind of scene this tracks.`, retry: true };
  }
  const title = String(input.title ?? "").trim().slice(0, TRACKER_TITLE_MAX);
  if (!title) {
    return { error: "Name the scene.", retry: true };
  }
  const successesNeeded = clampClock(input.successesNeeded, input.encounterId ? DEFAULT_GOAL_SUCCESSES : DEFAULT_SUCCESSES);
  const failuresAllowed = input.encounterId ? clampFailures(input.failuresAllowed) : clampClock(input.failuresAllowed, DEFAULT_FAILURES);
  return {
    tracker: {
      ...(input.encounterId ? { encounterId: input.encounterId } : {}),
      kind,
      title,
      onSuccess: String(input.onSuccess ?? "").trim().slice(0, 300),
      onFailure: String(input.onFailure ?? "").trim().slice(0, 300),
      successesNeeded,
      failuresAllowed,
      successes: 0,
      failures: 0,
      round: 1,
      log: [],
      status: "running",
      characterIds: Array.isArray(input.characterIds)
        ? (input.characterIds as unknown[]).slice(0, 12).map((id) => String(id))
        : [],
    },
  };
}

// A goal in a fight: three successes unless the GM says how many.
export const DEFAULT_GOAL_SUCCESSES = 3;

// A fight's goal may have no failure limit: 0 unless a number is given.
function clampFailures(raw: unknown): number {
  const value = Math.round(Number(raw));
  return Number.isFinite(value) && value >= 1 ? Math.min(MAX_CLOCK, value) : 0;
}

function clampClock(raw: unknown, fallback: number): number {
  const value = Math.round(Number(raw));
  if (!Number.isFinite(value) || value < 1) {
    return fallback;
  }
  return Math.min(MAX_CLOCK, value);
}

// Recording one check against the clock. Returns the tracker as it now
// stands, plus whether this check ended the scene, so the caller can narrate
// the outcome in the same breath as the roll.
export type TrackerAdvance = {
  tracker: SceneTracker;
  resolved: boolean;
  outcome: TrackerStatus;
};

// The handler calls this before rolling; recordCheck calls it again so a
// different caller cannot move the clock with an ineligible attempt.
export function checkSceneAttempt(tracker: SceneTracker, characterId: string): ToolError | null {
  if (tracker.status !== "running") {
    return { error: `"${tracker.title}" already finished.`, retry: true };
  }
  if (tracker.characterIds.length > 0 && !tracker.characterIds.includes(characterId)) {
    return { error: "That character is not a participant in this scene.", retry: true };
  }
  if (tracker.log.some((entry) => entry.round === tracker.round && entry.characterId === characterId)) {
    return { error: "That character already made a check this round.", refused: "rules" };
  }
  return null;
}

export function recordCheck(
  tracker: SceneTracker,
  entry: Omit<TrackerEntry, "round">,
): TrackerAdvance | ToolError {
  const invalid = checkSceneAttempt(tracker, entry.characterId);
  if (invalid) {
    return invalid;
  }
  return countCheck(tracker, entry);
}

// One check counted against the clock, whoever made it and with whichever
// tool: what recordCheck does once the attempt is allowed, and all a goal's
// tick from another tool's roll does (a fight's own turns already say who
// acts when).
export function countCheck(tracker: SceneTracker, entry: Omit<TrackerEntry, "round">): TrackerAdvance {
  const successes = tracker.successes + (entry.success ? 1 : 0);
  const failures = tracker.failures + (entry.success ? 0 : 1);
  // Failure is checked first: a check that fills both clocks at once is a
  // loss, because the failure that ended it happened. A clock with no
  // failure limit (a goal in a fight) is never lost by its checks.
  const status: TrackerStatus =
    tracker.failuresAllowed > 0 && failures >= tracker.failuresAllowed
      ? "lost"
      : successes >= tracker.successesNeeded
        ? "won"
        : "running";
  const next: SceneTracker = {
    ...tracker,
    successes,
    failures,
    status,
    // A round is everyone having had a go; the caller decides when that is,
    // and calls advanceRound. Recording a check does not move it, so two
    // players acting in the same round both land on that round.
    log: [...tracker.log, { ...entry, round: tracker.round }].slice(-MAX_ROUNDS_RECORDED),
  };
  return { tracker: next, resolved: status !== "running", outcome: status };
}

// The count as the table reads it after every check that moved it: "The
// rite: 1 of 3." The table saw a line when a scene began and when it ended,
// and nothing in between.
export function progressLine(tracker: SceneTracker): string {
  const count = `${tracker.title}: ${tracker.successes} of ${tracker.successesNeeded}`;
  const failures = tracker.failuresAllowed > 0 && tracker.failures > 0 ? `, ${tracker.failures} of ${tracker.failuresAllowed} failures` : "";
  if (tracker.status === "won") {
    return `${count}${failures}. Done${tracker.onSuccess ? `: ${tracker.onSuccess.replace(/[.\s]+$/u, "")}` : ""}.`;
  }
  if (tracker.status === "lost") {
    return `${count}${failures}. It fails${tracker.onFailure ? `: ${tracker.onFailure.replace(/[.\s]+$/u, "")}` : ""}.`;
  }
  return `${count}${failures}.`;
}

// A goal and its count as a GM writes them in a roll's reason: "The rite: 1
// of 3", "Binding the Tidefather, line 2 of 3". The words before the count
// name the goal; the count says which success this would be and how many it
// takes. Null for a reason with no such count, or one that counts nothing
// (a goal of one, a step past the end).
export function goalFromReason(reason: string): { title: string; step: number; of: number } | null {
  const found = /^([\s\S]*?)[\s,:;(-]*(?<![\p{L}\p{N}])(\d{1,2})\s+of\s+(\d{1,2})(?![\p{N}])/u.exec(reason);
  if (!found) {
    return null;
  }
  const step = Number(found[2]);
  const of = Number(found[3]);
  const title = found[1].replace(/[\s,:;(-]*(?<![\p{L}])(?:line|step|part|stage|try|attempt)$/iu, "").trim();
  return title.length >= 3 && of >= 2 && of <= MAX_CLOCK && step >= 1 && step <= of ? { title: title.slice(0, TRACKER_TITLE_MAX), step, of } : null;
}

// Whether a check told in these words is a try at the goal: it shares the
// goal's main words (every word of a short title, or three of them).
export function goalMatches(goal: readonly string[], task: readonly string[]): boolean {
  if (!goal.length) {
    return false;
  }
  const told = new Set(task);
  const shared = goal.filter((stem) => told.has(stem)).length;
  return shared === goal.length || shared >= 3;
}

export function advanceRound(tracker: SceneTracker): SceneTracker {
  return tracker.status === "running" ? { ...tracker, round: tracker.round + 1 } : tracker;
}

export function abandonTracker(tracker: SceneTracker): SceneTracker {
  return tracker.status === "running" ? { ...tracker, status: "abandoned" } : tracker;
}

// ---- reading the clock ----

// How close the scene is to going either way, as a fraction, for a progress
// bar. Reported for both directions because a scene at 3 of 4 successes and
// 2 of 3 failures is tense in a way one number cannot say.
export function trackerProgress(tracker: SceneTracker): {
  success: number;
  failure: number;
} {
  return {
    success: Math.min(1, tracker.successes / Math.max(1, tracker.successesNeeded)),
    failure: Math.min(1, tracker.failures / Math.max(1, tracker.failuresAllowed)),
  };
}

// One line for the DM prompt and the players' banner. Says the count rather
// than the odds: a table that can see "2 of 4, one failure left" plays the
// scene, and a table shown a percentage plays the percentage.
export function describeTracker(tracker: SceneTracker): string {
  if (tracker.status === "won") {
    return `${tracker.title}: succeeded${tracker.onSuccess ? ` (${tracker.onSuccess})` : ""}.`;
  }
  if (tracker.status === "lost") {
    return `${tracker.title}: failed${tracker.onFailure ? ` (${tracker.onFailure})` : ""}.`;
  }
  if (tracker.status === "abandoned") {
    return `${tracker.title}: called off.`;
  }
  if (tracker.encounterId) {
    return `A goal in this fight, "${tracker.title}": ${tracker.successes} of ${tracker.successesNeeded}${tracker.failuresAllowed > 0 ? `, ${tracker.failures} of ${tracker.failuresAllowed} failures` : ""}.`;
  }
  return `${TRACKER_KIND_LABELS[tracker.kind]} in progress, "${tracker.title}", round ${tracker.round}: ${tracker.successes} of ${tracker.successesNeeded} successes, ${tracker.failures} of ${tracker.failuresAllowed} failures.`;
}

// The block the DM prompt carries while a tracker runs. It states the stakes
// as well as the count, because a model that knows only the numbers narrates
// arithmetic.
export function trackerPromptBlock(tracker: SceneTracker | null): string {
  if (!tracker || tracker.status !== "running") {
    return "";
  }
  if (tracker.encounterId) {
    // Short, since it rides a fight's prompt: the count, and who keeps it.
    return [
      `A goal in this fight: "${tracker.title}", ${tracker.successes} of ${tracker.successesNeeded}${tracker.failuresAllowed > 0 ? ` (${tracker.failures} of ${tracker.failuresAllowed} failures)` : ""}. The server counts each successful check at it and tells the table the count: narrate the step, never the number.`,
      ...(tracker.onSuccess ? [`When it is reached: ${tracker.onSuccess}`] : []),
    ].join("\n");
  }
  const lines = [
    `A structured scene is running: ${TRACKER_KIND_LABELS[tracker.kind].toLowerCase()}, "${tracker.title}".`,
    `Round ${tracker.round}. ${tracker.successes} of ${tracker.successesNeeded} successes, ${tracker.failures} of ${tracker.failuresAllowed} failures allowed.`,
    "Each player's action is one approach. Call for the check their approach actually calls for rather than the same skill every round, and narrate the scene shifting with each result: a success moves them closer, a failure costs them something now.",
  ];
  if (tracker.onSuccess) {
    lines.push(`If they succeed: ${tracker.onSuccess}`);
  }
  if (tracker.onFailure) {
    lines.push(`If they fail: ${tracker.onFailure}`);
  }
  if (tracker.log.length) {
    const recent = tracker.log.slice(-4).map(
      (entry) =>
        `round ${entry.round}, ${entry.characterName} ${entry.approach ? `(${entry.approach}) ` : ""}${entry.skill} ${entry.total} vs DC ${entry.dc}: ${entry.success ? "success" : "failure"}`,
    );
    lines.push(`So far: ${recent.join("; ")}.`);
  }
  return lines.join("\n");
}

// Anything unreadable reads as no tracker, rather than throwing: a corrupt
// clock should cost a scene its structure, not the session.
export function normalizeTracker(raw: unknown): SceneTracker | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const kind = String(record.kind ?? "") as TrackerKind;
  const status = String(record.status ?? "running") as TrackerStatus;
  if (!TRACKER_KINDS.includes(kind) || !TRACKER_STATUSES.includes(status)) {
    return null;
  }
  return {
    id: String(record.id ?? ""),
    campaignId: String(record.campaignId ?? ""),
    kind,
    title: String(record.title ?? "").slice(0, TRACKER_TITLE_MAX),
    onSuccess: String(record.onSuccess ?? "").slice(0, 300),
    onFailure: String(record.onFailure ?? "").slice(0, 300),
    ...(typeof record.encounterId === "string" && record.encounterId ? { encounterId: record.encounterId } : {}),
    ...(Array.isArray(record.stems) ? { stems: record.stems.filter((stem): stem is string => typeof stem === "string").slice(0, 40) } : {}),
    successesNeeded: clampClock(record.successesNeeded, DEFAULT_SUCCESSES),
    failuresAllowed: typeof record.encounterId === "string" && record.encounterId ? clampFailures(record.failuresAllowed) : clampClock(record.failuresAllowed, DEFAULT_FAILURES),
    successes: Math.max(0, Math.round(Number(record.successes) || 0)),
    failures: Math.max(0, Math.round(Number(record.failures) || 0)),
    round: Math.max(1, Math.round(Number(record.round) || 1)),
    log: Array.isArray(record.log)
      ? (record.log as Array<Record<string, unknown>>)
          .slice(-MAX_ROUNDS_RECORDED)
          .map((entry) => ({
            round: Math.max(1, Math.round(Number(entry?.round) || 1)),
            characterId: String(entry?.characterId ?? ""),
            characterName: String(entry?.characterName ?? "someone").slice(0, 60),
            approach: String(entry?.approach ?? "").slice(0, 120),
            skill: String(entry?.skill ?? "").slice(0, 40),
            dc: Math.round(Number(entry?.dc) || 0),
            total: Math.round(Number(entry?.total) || 0),
            success: entry?.success === true,
          }))
      : [],
    status,
    characterIds: Array.isArray(record.characterIds)
      ? (record.characterIds as unknown[]).slice(0, 12).map((id) => String(id))
      : [],
    createdAt: String(record.createdAt ?? new Date(0).toISOString()),
  };
}
