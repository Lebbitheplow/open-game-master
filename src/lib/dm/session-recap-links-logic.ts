// The people and places a session recap names, linked for its reader
// (src/lib/dm/session-recap-view.ts finds them, SessionRecapReader.tsx draws
// them). Pure, so scripts/test-session-recaps.mjs reads it and the browser
// imports it. Names are matched the way the rest of the table matches them
// (src/lib/language/text-logic.ts): whole words, by textKey.

import { containsPhrase, namesPattern, textKey } from "../language/text-logic.ts";

export type RecapLink = { name: string; kind: "person" | "place"; facts: string[] };

// The people and places a reader's recap names that the table knows, each
// with the facts that reader may see about them, longest name first so
// "Old Mara" wins over "Mara". Names under three letters are left alone.
export function recapLinks(input: {
  text: string;
  people: Array<{ name: string }>;
  places: string[];
  facts: Array<{ subject: string; fact: string }>;
}): RecapLink[] {
  const seen = new Set<string>();
  const links: RecapLink[] = [];
  const add = (name: string, kind: RecapLink["kind"]) => {
    const key = textKey(name);
    if (key.length < 3 || seen.has(key) || !containsPhrase(input.text, name)) return;
    seen.add(key);
    const facts = input.facts.filter((fact) => textKey(fact.subject) === key).map((fact) => fact.fact).slice(0, 3);
    links.push({ name: name.trim(), kind, facts });
  };
  for (const person of input.people) add(person.name, "person");
  for (const place of input.places) add(place, "place");
  return links.sort((a, b) => b.name.length - a.name.length).slice(0, 40);
}

// Text cut into plain runs and the linked names inside it, for the reader to
// draw names as links. Whole words only, case kept as written; each run
// names the link it is by that link's key.
export function splitByLinks(text: string, names: string[]): Array<{ text: string; link?: string }> {
  const usable = names.filter((name) => textKey(name).length >= 3);
  if (!usable.length) return [{ text }];
  const byKey = new Map(usable.map((name) => [textKey(name), name]));
  const parts: Array<{ text: string; link?: string }> = [];
  let last = 0;
  for (const match of text.matchAll(namesPattern(usable, "gu"))) {
    const at = match.index ?? 0;
    if (at > last) parts.push({ text: text.slice(last, at) });
    parts.push({ text: match[0], link: byKey.get(textKey(match[0])) ?? match[0] });
    last = at + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
