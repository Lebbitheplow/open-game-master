// What a player reads when a route's schema refuses their request. Routes
// answered with zod's first message alone, "Too big: expected array to have
// <=12 items", which names neither the list nor what was in it: a player
// pushing a workshop hero past the sheet's twelve languages could not tell
// which of their picks was refused. This names the field in plain words and
// measures what was sent against the limit. Pure, so a test reads it
// directly.

import type { ZodError } from "zod";

type Translate = (english: string, vars?: Record<string, string | number>) => string;
type Issue = ZodError["issues"][number];

// The sheet's own fields in the words its screens use; any other field is
// read from its key ("featChoices" -> "feat choices").
const FIELD_WORDS: Record<string, string> = {
  saves: "saving throws",
  skills: "skills",
  expertise: "expertise picks",
  languages: "languages",
  tools: "tool proficiencies",
  armor: "armor training",
  weapons: "weapon training",
  equipment: "equipment",
  spells: "spells",
  cantrips: "cantrips",
  features: "features",
  featChoices: "feat choices",
  hp: "hit points",
  ac: "armor class",
  backstory: "backstory",
  name: "name",
};

function valueAt(input: unknown, path: readonly PropertyKey[]): unknown {
  let at: unknown = input;
  for (const key of path) {
    if (at === null || typeof at !== "object") {
      return undefined;
    }
    at = (at as Record<PropertyKey, unknown>)[key];
  }
  return at;
}

// The last named key on the path: an entry of a list ("languages.13") is
// named by its list.
function fieldWords(path: readonly PropertyKey[], t: Translate): string {
  const key = [...path].reverse().find((part): part is string => typeof part === "string");
  if (!key) {
    return "";
  }
  return t(FIELD_WORDS[key] ?? key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase());
}

function sentence(issue: Issue, input: unknown, t: Translate): string {
  const field = fieldWords(issue.path, t);
  if (!field) {
    return issue.message;
  }
  const value = valueAt(input, issue.path);
  if (issue.code === "too_big" && "maximum" in issue) {
    const max = Number(issue.maximum);
    if (Array.isArray(value)) {
      return t("Too many {field}: {count} were sent, and the most that fits is {max}.", { field, count: value.length, max });
    }
    if (typeof value === "string") {
      return t("Too long: {field} ran to {count} characters, and the most that fits is {max}.", { field, count: value.trim().length, max });
    }
  }
  if (issue.code === "too_small" && "minimum" in issue && Array.isArray(value)) {
    return t("Too few {field}: {count} were sent, and at least {min} are needed.", { field, count: value.length, min: Number(issue.minimum) });
  }
  if (issue.code === "invalid_type" && value === undefined) {
    return t("Missing: {field}.", { field });
  }
  return t("Could not read {field}: {reason}", { field, reason: issue.message });
}

// The same refused field by its place in the request ("gameSettings.hpMethod"),
// for an app or an agent that fills the request in by key. Empty when the
// request as a whole was refused.
export function requestField(error: ZodError): { field?: string } {
  const path = error.issues[0]?.path ?? [];
  return path.length ? { field: path.map(String).join(".") } : {};
}

// The first refused field as a sentence, or `fallback` when zod gave no issue.
export function requestProblem(error: ZodError, input: unknown, t: Translate, fallback: string): string {
  const issue = error.issues[0];
  return issue ? sentence(issue, input, t) : fallback;
}
