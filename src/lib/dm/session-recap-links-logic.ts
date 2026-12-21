// The people and places a session recap names, linked for its reader
// (src/lib/dm/session-recap-view.ts finds them, SessionRecapReader.tsx draws
// them). Pure, so scripts/test-session-recaps.mjs reads it and the browser
// imports it.

export type RecapLink = { name: string; kind: "person" | "place"; facts: string[] };

// The people and places a reader's recap names that the table knows, each
// with the facts that reader may see about them, longest name first so
// "Old Mara" wins over "Mara". Names under three letters are left alone.
export function recapLinks(input: {
  text: string;
  people: Array<{ name: string; aliases?: string[] }>;
  places: string[];
  facts: Array<{ subject: string; fact: string }>;
}): RecapLink[] {
  const haystack = input.text.toLowerCase();
  const seen = new Set<string>();
  const links: RecapLink[] = [];
  const add = (name: string, kind: RecapLink["kind"]) => {
    const key = name.trim().toLowerCase();
    if (key.length < 3 || seen.has(key) || !containsWord(haystack, key)) return;
    seen.add(key);
    const facts = input.facts.filter((fact) => fact.subject.trim().toLowerCase() === key).map((fact) => fact.fact).slice(0, 3);
    links.push({ name: name.trim(), kind, facts });
  };
  for (const person of input.people) add(person.name, "person");
  for (const place of input.places) add(place, "place");
  return links.sort((a, b) => b.name.length - a.name.length).slice(0, 40);
}

function containsWord(haystack: string, needle: string): boolean {
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) return false;
    const before = at === 0 ? "" : haystack[at - 1];
    const after = haystack[at + needle.length] ?? "";
    if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) return true;
    from = at + 1;
  }
}

// Text cut into plain runs and the linked names inside it, for the reader to
// draw names as links. Whole words only, case kept as written.
export function splitByLinks(text: string, names: string[]): Array<{ text: string; link?: string }> {
  const sorted = [...names].filter((name) => name.trim().length >= 3).sort((a, b) => b.length - a.length);
  if (!sorted.length) return [{ text }];
  const escaped = sorted.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${escaped.join("|")})(?![\\p{L}\\p{N}])`, "giu");
  const parts: Array<{ text: string; link?: string }> = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) parts.push({ text: text.slice(last, at) });
    const name = sorted.find((entry) => entry.toLowerCase() === match[0].toLowerCase()) ?? match[0];
    parts.push({ text: match[0], link: name });
    last = at + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
