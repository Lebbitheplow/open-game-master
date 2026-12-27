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

// What the turn's last call is told before it narrates with no tools: each
// tool whose latest answer for a character was an error, with the reason.
// The call before it read only the tool's error, and gpt-oss-20b told the
// refused thing as done ("feels the pain ebb as his second wind carries him",
// with no hit point gained: audit 2026-12-06, A3). Null when every refused
// call was made good by a later one, which is nearly every turn, so the line
// costs tokens only where something was left undone. A call that ran and was
// then sent again and refused (a feature used, then asked for twice) did
// happen, and is not listed.
export function undoneLine(calls: readonly AnsweredCall[], known: readonly Named[]): string | null {
  const latest = new Map<string, { name: string; who: string; error: string | null; fault: boolean }>();
  const ran = new Set<string>();
  for (const call of calls) {
    if (!call.result) {
      continue;
    }
    const who = subjectOf(call.args);
    const error = typeof call.result.error === "string" ? call.result.error : null;
    const key = callKey(call.name, JSON.stringify(call.args));
    if (!error) {
      ran.add(key);
    }
    latest.set(`${call.name} ${who}`, { name: call.name, who, error: error !== null && ran.has(key) ? null : error, fault: call.result.retry === true });
  }
  const undone = [...latest.values()].filter((entry) => entry.error !== null).slice(-UNDONE_MOST);
  if (!undone.length) {
    return null;
  }
  const told = undone.map((entry) => {
    const name = known.find((record) => record.id === entry.who)?.name;
    // The reason is the refusal's first sentence: the rest tells the model
    // how to mend a call it can no longer make.
    const reason = (/^.*?[.!?](?=\s|$)/.exec(entry.error ?? "")?.[0] ?? entry.error ?? "").slice(0, 200).replace(/[.!?]$/, "");
    return `${entry.name}${name ? ` for ${name}` : ""} (${reason})`;
  });
  const these = undone.length > 1 ? "any of these" : "it";
  // A call at fault (retry) decided nothing in the story: the character
  // never tried, and nothing was spent. Told only "narrate what stopped
  // this", the model made the stop up: a relic set on an altar mark, refused
  // for the call's own wording, was told as a kneeling drop that "catches him
  // at the shin", a failure no die had rolled (arc run 2026-12-26). A ruling
  // of the game's (refused) is a real stop, and is told as one.
  const faults = undone.filter((entry) => entry.fault).length;
  const how =
    faults === undone.length
      ? `Nothing of it was tried in the story: the call was at fault, not the character, and nothing was spent. Never tell ${these} as an attempt that failed, and invent no reason it did not work. Narrate what did happen in the story's own words, and leave this for the character still to do.`
      : `${faults ? "A call that was only at fault was never tried: never tell it as an attempt that failed. " : ""}Narrate what did happen, and what stopped this if the table should know, in the story's own words.`;
  return `[System] ${UNDONE_OPENING} (the call was refused): ${told.join("; ")}. Do not narrate ${these} as done or as having any effect. ${how} Say nothing of calls, refusals or the game's bookkeeping.`;
}
