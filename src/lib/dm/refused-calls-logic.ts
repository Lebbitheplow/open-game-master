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
