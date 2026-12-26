// What a turn does with the calls it refused (audit 2026-12-06, A3). A turn
// has four model calls and the last goes out with no tools: a small model
// that is refused once and sends the same call back spends the turn on it
// (issue 1226's Stealth check, three times over). Pure, for the test suite.

import { toolError, type ToolError } from "./tool-errors.ts";

type Named = { id: string; name: string };

// One call as the turn knows it again: its tool and its arguments, whatever
// order the model wrote the fields in. Arguments that are not JSON are
// compared as they came.
export function callKey(name: string, rawArguments: string): string {
  try {
    return `${name} ${JSON.stringify(ordered(JSON.parse(rawArguments || "{}")))}`;
  } catch {
    return `${name} ${rawArguments.trim()}`;
  }
}

function ordered(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(ordered);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, inner]) => [key, ordered(inner)]),
    );
  }
  return value;
}

// The answer to a call the turn already answered with an error, sent again
// with nothing changed in between: the first answer, and that it is the same
// call. A mistake in the call (retry) is told who there is to name, since a
// name where an id is asked is the commonest one; a ruling needs no list.
// Whoever the first answer already listed is not listed again.
export function sameCallAnswer(first: ToolError, there: { party: readonly Named[]; enemies: readonly Named[] }): ToolError {
  const refusal = toolError(first);
  const list = (label: string, records: readonly Named[]) => {
    const fresh = records.filter((record) => !refusal.error.includes(record.id));
    return fresh.length ? ` ${label}: ${fresh.map((record) => `${record.name} (${record.id})`).join(", ")}.` : "";
  };
  const who = "retry" in refusal ? `${list("The party", there.party)}${list("Enemies standing", there.enemies)}` : "";
  return { ...refusal, error: `${refusal.error} This is the same call as before and it gets the same answer: change the call, or narrate without it.${who}` };
}

type AnsweredCall = { name: string; args: Record<string, unknown>; result: Record<string, unknown> | null };

// Whom a call acts for, to tell one character's refused call from another's.
const SUBJECT_KEYS = ["characterId", "casterId", "healerId", "enemyId"] as const;
const subjectOf = (args: Record<string, unknown>) => {
  for (const key of SUBJECT_KEYS) {
    if (typeof args[key] === "string" && args[key]) {
      return args[key];
    }
  }
  return "";
};

// The opening of the line below. tool-text.ts SYSTEM_OPENINGS holds the same
// words, so a reply that copies the line back has it cut
// (scripts/test-card-line-echo.mjs holds the two together).
const UNDONE_OPENING = "Not done this turn";
const UNDONE_MOST = 3;
const REASON_CHARS = 200;

// Calls the story never tells as done: a refused one changes nothing the
// narration could get wrong, so naming it only spends the model's attention.
// "complete_beat (Beat 6 still has open waypoints ...)" stood in four of the
// eighteen such lines of one campaign (arc run 2026-12-26).
const NEVER_TOLD: ReadonlySet<string> = new Set([
  "complete_beat",
  "record_event",
  "story_mark",
  "write_campaign_note",
  "generate_image",
  "recall_story",
  "search_lore",
  "read_card",
]);

// The thing a refused call was about, when it names one: a feature, a
// resource or a spell.
const THING_KEYS = ["resource", "feature", "spell"] as const;
const thingOf = (args: Record<string, unknown>) => {
  for (const key of THING_KEYS) {
    if (typeof args[key] === "string" && args[key]) {
      return String(args[key]).replace(/_/g, " ").toLowerCase();
    }
  }
  return "";
};

// A tool's name as a word of the refusal ("call request_roll kind=...").
const namesTool = (error: string, tool: string) => /^\w+$/.test(tool) && new RegExp(`\\b${tool}\\b`).test(error);

// The reason is the refusal's first sentence: the rest tells the model how to
// mend a call it can no longer make. Cut at a word, and said to be cut: a
// reason that stopped in the middle of one ("... or, for loot ") read as the
// engine's own words (arc run 2026-12-26, turn e016a9).
function reasonOf(error: string): string {
  const first = (/^.*?[.!?](?=\s|$)/.exec(error)?.[0] ?? error).replace(/[.!?]$/, "");
  if (first.length <= REASON_CHARS) {
    return first;
  }
  const cut = first.slice(0, REASON_CHARS - 3);
  const space = cut.lastIndexOf(" ");
  return `${(space > REASON_CHARS / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:(]+$/, "")}...`;
}

export type UndoneCall = { name: string; who: string; whoName: string; reason: string };

// What a turn was refused and never made good: each tool whose latest answer
// for a character was an error. A call that ran and was then sent again and
// refused (a feature used, then asked for twice) did happen, and is not here.
// Nor is one made good another way (arc run 2026-12-26: three of eighteen
// lines named a thing that had been done):
// - the refusal named the tool to use instead, and that tool then ran for the
//   same character (a hide out of a fight, refused with "call request_roll",
//   then rolled: turn c12669);
// - the call named nobody the table knows (an id spliced from two), and the
//   same tool then ran (turn 51d515);
// - an earlier call of the turn already did the very thing, by its own
//   answer (a short rest that used Arcane Recovery, then use_resource for it:
//   turn e016a9).
export function undoneCalls(calls: readonly AnsweredCall[], known: readonly Named[]): UndoneCall[] {
  const latest = new Map<string, { name: string; who: string; error: string | null; at: number; args: Record<string, unknown> }>();
  const ran = new Set<string>();
  calls.forEach((call, at) => {
    if (!call.result) {
      return;
    }
    const who = subjectOf(call.args);
    const error = typeof call.result.error === "string" ? call.result.error : null;
    const key = callKey(call.name, JSON.stringify(call.args));
    if (!error) {
      ran.add(key);
    }
    latest.set(`${call.name} ${who}`, { name: call.name, who, error: error !== null && ran.has(key) ? null : error, at, args: call.args });
  });
  const done = (call: AnsweredCall) => Boolean(call.result) && typeof call.result?.error !== "string";
  const undone: UndoneCall[] = [];
  for (const entry of latest.values()) {
    if (entry.error === null || NEVER_TOLD.has(entry.name)) {
      continue;
    }
    const error = entry.error;
    const whoName = known.find((record) => record.id === entry.who)?.name ?? "";
    const later = calls.slice(entry.at + 1).filter(done);
    const sentElsewhere = Boolean(entry.who) && later.some((call) => call.name !== entry.name && subjectOf(call.args) === entry.who && namesTool(error, call.name));
    const namedNobody = Boolean(entry.who) && !whoName && later.some((call) => call.name === entry.name);
    const thing = thingOf(entry.args);
    const alreadyDone =
      Boolean(thing) &&
      Boolean(whoName) &&
      calls.slice(0, entry.at).some((call) => {
        if (!done(call) || call.name === entry.name) {
          return false;
        }
        const answer = JSON.stringify(call.result).replace(/_/g, " ").toLowerCase();
        return answer.includes(thing) && (answer.includes(whoName.toLowerCase()) || answer.includes(entry.who.toLowerCase()));
      });
    if (!sentElsewhere && !namedNobody && !alreadyDone) {
      undone.push({ name: entry.name, who: entry.who, whoName, reason: reasonOf(error) });
    }
  }
  return undone;
}

const toldAs = (entry: UndoneCall, reason = entry.reason) => `${entry.name}${entry.whoName ? ` for ${entry.whoName}` : ""} (${reason})`;

// What the turn's last call is told before it narrates with no tools: each
// call still undone, with the reason. The call before it read only the
// tool's error, and gpt-oss-20b told the refused thing as done ("feels the
// pain ebb as his second wind carries him", with no hit point gained: audit
// 2026-12-06, A3). Null when every refused call was made good by a later
// one, which is nearly every turn, so the line costs tokens only where
// something was left undone.
export function undoneLine(calls: readonly AnsweredCall[], known: readonly Named[]): string | null {
  const undone = undoneCalls(calls, known).slice(-UNDONE_MOST);
  if (!undone.length) {
    return null;
  }
  return `[System] ${UNDONE_OPENING} (the call was refused): ${undone.map((entry) => toldAs(entry)).join("; ")}. Do not narrate ${undone.length > 1 ? "any of these" : "it"} as done or as having any effect: narrate what did happen, and what stopped this if the table should know, in the story's own words. Say nothing of calls, refusals or the game's bookkeeping.`;
}

// The same, as the one note the GM reads on the next turn and in an
// out-of-character answer (refused-calls.ts): asked "why was Guidance
// refused?", a narrator with no record of the refusal reasoned that it had
// made the refusal up (arc run 2026-12-26, cap 0077). Whole within `room`
// characters (a stored fact's length): the reasons give way first.
export function refusedLastTurnNote(calls: readonly AnsweredCall[], known: readonly Named[], room: number): string | null {
  const undone = undoneCalls(calls, known).slice(-UNDONE_MOST);
  if (!undone.length) {
    return null;
  }
  const frame = (told: string) => `Last turn the engine refused, and nothing came of: ${told}. If a player asks why, this is why; do not tell ${undone.length > 1 ? "them" : "it"} as done.`;
  const bare = frame(undone.map((entry) => toldAs(entry, "")).join("; ")).length;
  const each = Math.max(0, Math.floor((room - bare) / undone.length));
  const clip = (reason: string) => (reason.length <= each ? reason : each > 12 ? `${reason.slice(0, each - 3).replace(/\s+\S*$/, "")}...` : "refused");
  return frame(undone.map((entry) => toldAs(entry, clip(entry.reason))).join("; ")).slice(0, room);
}
