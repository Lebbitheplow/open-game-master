// Activation keys for world lore: which entries the scene names, and which
// those pull in. Pure and free of "@/" imports, so scripts/test-lore-keys.mjs
// loads it directly; src/lib/dm/lore-turn.ts hands over the entries, the
// WorldForge names and links, and the recent turns.
//
// Why keys beside lore-selection.ts. That selector reads the players' newest
// words and the scene line against every entry's title, tags and body, and
// keeps what is close. It never read an entry's other names: the guild the
// players call "the Masks" stayed out of the turn because its entry is titled
// "The Ashen Guild". It never read the GM's own narration either, so the
// Guild the narrator named last turn was forgotten the next. And an entry
// tied to what is in play (the Guild that Marla serves, when the party talks
// to Marla) rode only if its words happened to match.
//
// A key is a name, so matching one is a plain word-bounded phrase search:
// no model and no embedder, the same answer on every server. Keys need no
// work from the author: an entry's title is one, the names WorldForge keeps
// for it are more, and the author may add others there or in the Lore panel.
// Every WorldForge entry (a person, a place, a faction, other lore) the turns
// name also pulls in the lore entries linked to it, one level deep and no
// further, as does a [[link]] in a named entry's own text: a web of links
// would otherwise bring the whole world into one turn.
//
// Priority is the author's word on what goes first when the room runs out
// (renderLoreBlock lays entries in the order given and holds back from the
// end): "keep" entries before "normal", "normal" before "spare". Pinned
// entries still ride every turn; priority orders them too.

import { textKey } from "../language/text-logic.ts";

export const LORE_PRIORITIES = ["keep", "normal", "spare"] as const;
export type LorePriority = (typeof LORE_PRIORITIES)[number];

// Stored as a small integer, so a row made before priorities reads as
// normal and the order is a plain comparison.
export function priorityFromColumn(value: unknown): LorePriority {
  return value === 1 ? "keep" : value === -1 ? "spare" : "normal";
}

export function priorityToColumn(priority: LorePriority): number {
  return priority === "keep" ? 1 : priority === "spare" ? -1 : 0;
}

export function normalizeLorePriority(raw: unknown): LorePriority {
  return LORE_PRIORITIES.includes(raw as LorePriority) ? (raw as LorePriority) : "normal";
}

const PRIORITY_ORDER: Record<LorePriority, number> = { keep: 0, normal: 1, spare: 2 };

// The most names an entry carries as keys beyond its title, as WorldForge
// keeps a lore entry's aliases (src/lib/db/world-forge.ts nextEntry).
export const LORE_ALIASES_MAX = 8;
export const LORE_ALIAS_LENGTH = 80;

export function normalizeLoreAliases(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of raw) {
    const alias = typeof value === "string" ? value.trim().slice(0, LORE_ALIAS_LENGTH) : "";
    const key = textKey(alias);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(alias);
    if (out.length >= LORE_ALIASES_MAX) break;
  }
  return out;
}

// Most entries the keys alone bring into one turn, and most the links pull
// in beside them. The budget still decides what fits; these keep a turn that
// names twenty things from crowding out the close matches entirely.
export const KEYED_MAX = 8;
export const LINKED_MAX = 4;

// A name shorter than this is too easily a word ("Io", "Ra").
const KEY_MIN = 3;

// A title that opens with an article is also found without it: "The Ashen
// Guild" is named as "an Ashen Guild agent" and "Ashen Guild's". The
// languages the table speaks, by their common articles.
const ARTICLES = new Set(["the", "a", "an", "le", "la", "les", "l", "el", "los", "las", "un", "une", "der", "die", "das", "den", "dem", "ein", "eine", "il", "lo", "gli", "i", "o", "os", "as", "de", "het"]);

export function keysOfTitle(title: string): string[] {
  const clean = title.trim();
  const key = textKey(clean);
  if (!key) return [];
  const parts = key.split(" ");
  const keys = [clean];
  if (parts.length > 1 && ARTICLES.has(parts[0])) {
    keys.push(parts.slice(1).join(" "));
  }
  return keys;
}

// Where a key was found, nearest first: the newest message, the scene line,
// the turns before.
export type KeyPlace = "newest" | "scene" | "recent";
const PLACE_ORDER: Record<KeyPlace, number> = { newest: 0, scene: 1, recent: 2 };

export type KeyText = { newest: string; scene: string; recent: string };

// A one-word title found only as an ordinary word is not a name: "Magic",
// an entry about how magic works, would ride every turn that says "magic".
// It counts when the text writes it with a capital, as a name is written.
// A name of several words, and any name the author added, counts however
// it is written.
function writtenAsName(text: string, word: string): boolean {
  const wanted = textKey(word);
  for (const match of text.matchAll(/\p{L}[\p{L}\p{M}'’-]*/gu)) {
    if (textKey(match[0]) === wanted && match[0][0] !== match[0][0].toLowerCase()) {
      return true;
    }
  }
  return false;
}

function phraseIn(text: string, phrase: string, strict: boolean): boolean {
  const key = textKey(phrase);
  if (key.length < KEY_MIN || !text) return false;
  const haystack = textKey(text);
  let at = haystack.indexOf(key);
  while (at >= 0) {
    const before = at === 0 ? " " : haystack[at - 1];
    const after = haystack[at + key.length] ?? " ";
    if (before === " " && after === " ") {
      return !strict || key.includes(" ") || writtenAsName(text, phrase);
    }
    at = haystack.indexOf(key, at + 1);
  }
  return false;
}

// The first place a key is found, nearest first, with the key as written.
function findKey(text: KeyText, keys: Array<{ key: string; strict: boolean }>): { key: string; place: KeyPlace } | null {
  for (const place of ["newest", "scene", "recent"] as const) {
    for (const { key, strict } of keys) {
      if (phraseIn(text[place], key, strict)) {
        return { key, place };
      }
    }
  }
  return null;
}

export type KeyedEntry = { id: string; title: string; aliases: readonly string[]; pinned: boolean; priority: LorePriority; body: string };

// A WorldForge entry that is not lore (a person, a place, a faction): only
// its names and its ref, to find it in the text and follow its links.
export type WorldName = { ref: string; name: string; aliases: readonly string[] };
export type WorldLinkEnds = { from: string; to: string };

export type LoreActivation = {
  // Named by a key, nearest place first.
  keyed: Array<{ id: string; key: string; place: KeyPlace }>;
  // Linked one level from something named: `from` is that thing's name.
  linked: Array<{ id: string; from: string }>;
  // Over KEYED_MAX or LINKED_MAX: matched, left out by the cap.
  capped: Array<{ id: string; reason: string }>;
};

const LINK = /\[\[([^\]\n]{1,80})\]\]/g;

export function activateLore(input: {
  entries: KeyedEntry[];
  // Every other WorldForge entry, for its names and its links.
  others?: WorldName[];
  links?: WorldLinkEnds[];
  text: KeyText;
}): LoreActivation {
  const loreRef = (id: string) => `lore:${id}`;
  const byRef = new Map(input.entries.map((entry) => [loreRef(entry.id), entry]));
  const byTitle = new Map(input.entries.map((entry) => [textKey(entry.title), entry]));
  const keyed: LoreActivation["keyed"] = [];
  const named: Array<{ ref: string; name: string; place: KeyPlace }> = [];

  for (const entry of input.entries) {
    const keys = [
      ...keysOfTitle(entry.title).map((key) => ({ key, strict: !textKey(key).includes(" ") })),
      ...entry.aliases.map((key) => ({ key, strict: false })),
    ];
    const found = findKey(input.text, keys);
    if (!found) continue;
    named.push({ ref: loreRef(entry.id), name: entry.title, place: found.place });
    if (!entry.pinned) keyed.push({ id: entry.id, key: found.key, place: found.place });
  }
  for (const other of input.others ?? []) {
    const found = findKey(input.text, [other.name, ...other.aliases].map((key) => ({ key, strict: false })));
    if (found) named.push({ ref: other.ref, name: other.name, place: found.place });
  }

  // Nearest first, then the stronger author word, then the list's order.
  const order = new Map(input.entries.map((entry, index) => [entry.id, index]));
  const priorityOf = (id: string) => PRIORITY_ORDER[byRef.get(loreRef(id))?.priority ?? "normal"];
  keyed.sort((a, b) => PLACE_ORDER[a.place] - PLACE_ORDER[b.place] || priorityOf(a.id) - priorityOf(b.id) || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));

  // One level: the lore each named thing links to, and the lore a named
  // entry's own text links to. What is pulled in pulls in nothing more.
  const taken = new Set(keyed.map((entry) => entry.id));
  const linked: LoreActivation["linked"] = [];
  const pull = (id: string, from: string) => {
    const entry = byRef.get(loreRef(id));
    if (!entry || entry.pinned || taken.has(id)) return;
    taken.add(id);
    linked.push({ id, from });
  };
  named.sort((a, b) => PLACE_ORDER[a.place] - PLACE_ORDER[b.place]);
  for (const thing of named) {
    for (const link of input.links ?? []) {
      const other = link.from === thing.ref ? link.to : link.to === thing.ref ? link.from : "";
      if (other.startsWith("lore:")) pull(other.slice(5), thing.name);
    }
    const entry = byRef.get(thing.ref);
    if (entry) {
      for (const match of entry.body.matchAll(LINK)) {
        const target = byTitle.get(textKey(match[1]));
        if (target) pull(target.id, thing.name);
      }
    }
  }

  const capped: LoreActivation["capped"] = [
    ...keyed.slice(KEYED_MAX).map((entry) => ({ id: entry.id, reason: `named by "${entry.key}", over the cap of ${KEYED_MAX} named entries a turn` })),
    ...linked.slice(LINKED_MAX).map((entry) => ({ id: entry.id, reason: `linked from ${entry.from}, over the cap of ${LINKED_MAX} linked entries a turn` })),
  ];
  return { keyed: keyed.slice(0, KEYED_MAX), linked: linked.slice(0, LINKED_MAX), capped };
}

const PLACE_WORDS: Record<KeyPlace, string> = {
  newest: "the newest message",
  scene: "the scene",
  recent: "a recent turn",
};

export function keyReason(key: string, place: KeyPlace): string {
  return `named: "${key}" in ${PLACE_WORDS[place]}`;
}

export function linkReason(from: string): string {
  return `linked from ${from}`;
}

// The turn's order for the lore block: entries the keys named, then the
// close matches lore-selection.ts kept, then what the links pulled in, each
// group as it came; then every group re-ordered by the author's priority,
// so when the budget runs short the block holds back "spare" entries before
// "normal" ones and "normal" before "keep", whatever group they came from.
// An entry appears once, in its first group.
export type PlannedPick = { id: string; reason: string };

export function planLorePicks(input: {
  activation: LoreActivation;
  matched: PlannedPick[];
  priorityOf: (id: string) => LorePriority;
}): PlannedPick[] {
  const seen = new Set<string>();
  const out: Array<PlannedPick & { at: number }> = [];
  const add = (pick: PlannedPick) => {
    if (seen.has(pick.id)) {
      const known = out.find((entry) => entry.id === pick.id);
      // A close match the keys also named says both.
      if (known && !known.reason.includes(pick.reason)) known.reason = `${known.reason}; ${pick.reason}`;
      return;
    }
    seen.add(pick.id);
    out.push({ ...pick, at: out.length });
  };
  for (const entry of input.activation.keyed) add({ id: entry.id, reason: keyReason(entry.key, entry.place) });
  for (const pick of input.matched) add(pick);
  for (const entry of input.activation.linked) add({ id: entry.id, reason: linkReason(entry.from) });
  return out
    .sort((a, b) => PRIORITY_ORDER[input.priorityOf(a.id)] - PRIORITY_ORDER[input.priorityOf(b.id)] || a.at - b.at)
    .map(({ id, reason }) => ({ id, reason }));
}

// Pinned entries in the author's order of priority, the list's order within.
export function orderPinned<T extends { priority?: LorePriority }>(pinned: T[]): T[] {
  return pinned
    .map((entry, at) => ({ entry, at }))
    .sort((a, b) => PRIORITY_ORDER[a.entry.priority ?? "normal"] - PRIORITY_ORDER[b.entry.priority ?? "normal"] || a.at - b.at)
    .map(({ entry }) => entry);
}
