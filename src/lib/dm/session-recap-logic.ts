// Session recaps, the pure half: the three-part shape a recap is stored in,
// how a model's reply is read into it, the recap a table gets with no model
// at all, how a long session is cut so a 48K local model reads it in parts,
// and what each seat's own recap may be built from. src/lib/dm/session-recap.ts
// gathers the rows and calls the model; nothing here touches either, so
// scripts/test-session-recaps.mjs reads it whole.

import { clipLine, estimateTokens } from "./context-budget.ts";
import { SAID_IS_NOT_SHOWN, factVisibleTo, isSecretFact, type FactKnownBy } from "./fact-logic.ts";

// ---- the shape ----

// The party's recap: read at every seat, so it is written from what the whole
// party saw and nothing else.
export type PartyRecap = {
  // Two or three sentences: the exact situation and the open choice at the end.
  leftOff: string;
  // Five to eight bullets.
  inShort: string[];
  // The scenes in order, one paragraph each.
  story: string[];
};

// One seat's own recap: what their character did, then the rest of the table.
export type SeatRecap = { did: string[]; rest: string[] };

// The GM's track: what the party does not know and where the world stands.
export type GmRecap = { secrets: string[]; arcs: string[]; quests: string[] };

export type RecapStatus = "queued" | "writing" | "ready" | "failed" | "cancelled";
export type RecapSource = "model" | "record";
export type RecapProgress = { done: number; total: number; step: string };

export const MAX_BULLETS = 8;
const BULLET_CHARS = 280;
const PARAGRAPH_CHARS = 1_600;
const LEFT_OFF_CHARS = 700;
const MAX_PARAGRAPHS = 24;

// Cut for the screen at the last word that fits, with an ellipsis.
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = text.slice(0, Math.max(0, max - 1));
  const space = room.lastIndexOf(" ");
  return `${(space > max / 2 ? room.slice(0, space) : room).trimEnd()}…`;
}

function cleanLine(text: string, max: number): string {
  return clip(
    text
      .replace(/\[\[([^\]|]*)(?:\|[^\]]*)?\]\]/g, "$1")
      .replace(/\[(?:roll|dice|check|save|attack)[^\]]*\]/gi, "")
      .replace(/\s+/g, " ")
      .trim(),
    max,
  );
}

// Whatever was stored or sent, held to the shape: trimmed, bounded, no empty
// entries. A recap the GM edited goes through here too.
export function normalizeParty(input: Partial<PartyRecap> | null | undefined): PartyRecap {
  const list = (value: unknown, max: number, chars: number) =>
    (Array.isArray(value) ? value : [])
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => cleanLine(entry, chars))
      .filter(Boolean)
      .slice(0, max);
  return {
    leftOff: typeof input?.leftOff === "string" ? cleanLine(input.leftOff, LEFT_OFF_CHARS) : "",
    inShort: list(input?.inShort, MAX_BULLETS, BULLET_CHARS),
    story: list(input?.story, MAX_PARAGRAPHS, PARAGRAPH_CHARS),
  };
}

export function normalizeSeat(input: Partial<SeatRecap> | null | undefined): SeatRecap {
  const list = (value: unknown) =>
    (Array.isArray(value) ? value : [])
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => cleanLine(entry, BULLET_CHARS))
      .filter(Boolean)
      .slice(0, MAX_BULLETS);
  return { did: list(input?.did), rest: list(input?.rest) };
}

export function partyIsEmpty(recap: PartyRecap): boolean {
  return !recap.leftOff && !recap.inShort.length && !recap.story.length;
}

// ---- reading a model's reply ----

// The headings the model is asked to keep in English whatever language it
// writes in, so the reply is read the same way at every table. Matched
// loosely: a small model adds "##", bold, a colon or a translation beside it.
const HEADINGS: Array<{ key: "leftOff" | "inShort" | "story" | "did" | "rest"; pattern: RegExp }> = [
  { key: "leftOff", pattern: /where\s+we\s+left\s+off/i },
  { key: "inShort", pattern: /in\s+short/i },
  { key: "story", pattern: /the\s+full\s+story|full\s+story/i },
  { key: "did", pattern: /what\s+you\s+did/i },
  { key: "rest", pattern: /the\s+rest\s+of\s+the\s+table|rest\s+of\s+the\s+table/i },
];

function headingOf(line: string): (typeof HEADINGS)[number]["key"] | null {
  const bare = line.replace(/[#*_>`]/g, "").trim();
  // A heading is a short line: a sentence that happens to say "in short" is prose.
  if (!bare || bare.length > 60) {
    return null;
  }
  return HEADINGS.find((heading) => heading.pattern.test(bare))?.key ?? null;
}

function sectionsOf(reply: string): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let current: string | null = null;
  for (const raw of reply.replace(/\r/g, "").split("\n")) {
    const heading = headingOf(raw);
    if (heading) {
      current = heading;
      sections.set(heading, sections.get(heading) ?? []);
      // "In short: the party won." keeps what follows the colon.
      const after = raw.replace(/[#*_>`]/g, "").split(/[:：]/).slice(1).join(":").trim();
      if (after) sections.get(heading)!.push(after);
      continue;
    }
    if (current) {
      sections.get(current)!.push(raw);
    }
  }
  return sections;
}

function bulletsOf(lines: string[]): string[] {
  const bullets: string[] = [];
  for (const line of lines) {
    const text = line.trim();
    if (!text) continue;
    const bullet = text.replace(/^(?:[-*•·]|\d+[.)])\s*/, "");
    bullets.push(bullet);
  }
  return bullets;
}

function paragraphsOf(lines: string[]): string[] {
  return lines
    .join("\n")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/^(?:[-*•·])\s+/gm, "").replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean);
}

// The party recap out of a reply written under the three headings. A reply
// with no headings at all is taken as the story, and the first sentences of
// it stand for where the party left off, so a model that ignored the shape
// still gives the table a recap rather than nothing.
export function parsePartyReply(reply: string): PartyRecap {
  const text = reply.trim();
  if (!text) {
    return normalizeParty(null);
  }
  const sections = sectionsOf(text);
  if (!sections.size) {
    const story = paragraphsOf(text.split("\n"));
    return normalizeParty({ leftOff: lastSentences(story.at(-1) ?? "", 2), inShort: [], story });
  }
  return normalizeParty({
    leftOff: paragraphsOf(sections.get("leftOff") ?? []).join(" "),
    inShort: bulletsOf(sections.get("inShort") ?? []),
    story: paragraphsOf(sections.get("story") ?? []),
  });
}

export function parseSeatReply(reply: string): SeatRecap {
  const sections = sectionsOf(reply.trim());
  if (!sections.size) {
    return normalizeSeat({ did: bulletsOf(reply.split("\n")), rest: [] });
  }
  return normalizeSeat({ did: bulletsOf(sections.get("did") ?? []), rest: bulletsOf(sections.get("rest") ?? []) });
}

export function lastSentences(text: string, count: number): string {
  const sentences = text.replace(/\s+/g, " ").trim().match(/[^.!?…]+[.!?…]+["'”’)\]]*|[^.!?…]+$/g) ?? [];
  return sentences.slice(-count).join(" ").trim();
}

function firstSentences(text: string, count: number): string {
  const sentences = text.replace(/\s+/g, " ").trim().match(/[^.!?…]+[.!?…]+["'”’)\]]*|[^.!?…]+$/g) ?? [];
  return sentences.slice(0, count).join(" ").trim();
}

// ---- what the model is asked ----

export const PART_SYSTEM =
  "You condense one part of a tabletop RPG session into notes for its recap. In order, one line per scene: where it happened, who did what to whom, what was found, won, lost or promised, and every person and place by name. At most 220 words. " +
  SAID_IS_NOT_SHOWN +
  " Only what the players saw at the table: no secrets, nothing the Game Master kept from them. Output only the notes.";
export const PART_REPLY_TOKENS = 500;

export function partyRecapSystem(sessionNumber: number): string {
  return [
    `Write the recap of session ${sessionNumber} of a tabletop RPG campaign, for its players.`,
    "Use exactly these three headings, in English, each on its own line, whatever language you write in:",
    "WHERE WE LEFT OFF: two or three sentences, the exact situation at the very end of the session and the choice still open.",
    "IN SHORT: five to eight bullets starting with '- ', the session's main events in order.",
    "THE FULL STORY: the scenes in order, one paragraph each, past tense: who did what to whom. Name every person and place.",
    SAID_IS_NOT_SHOWN,
    "Only what the players saw at the table: no secrets, no hidden plans, nothing the Game Master kept from them, and no dice numbers.",
  ].join(" ");
}
export const PARTY_REPLY_TOKENS = 2_400;

export function seatRecapSystem(characterName: string): string {
  return [
    `Write ${characterName}'s own recap of a tabletop RPG session, for the player of ${characterName}, in the second person ("you").`,
    "Use exactly these two headings, in English, each on its own line, whatever language you write in:",
    `WHAT YOU DID: three to six bullets starting with '- ': what ${characterName} did, the rolls that mattered, what they learned, gained or lost.`,
    "THE REST OF THE TABLE: two to four bullets starting with '- ': what the rest of the party got up to.",
    SAID_IS_NOT_SHOWN,
    "Use only the material given. No dice numbers. Output only the two sections.",
  ].join(" ");
}
export const SEAT_REPLY_TOKENS = 700;

// ---- cutting a long session ----

// The parts a session is read in. The chapters the session closed are read
// as their summaries, and only the play outside them is read line by line,
// cut to spans that fit the utility model's window with room for the reply
// and the instructions. Each span is condensed first; the recap call reads
// the condensed parts, never the whole session at once.
export type SessionPlan = { chapterSummaries: string[]; spans: string[][] };

export const RECAP_SPAN_TOKENS = 6_000;
export const MIN_RECAP_SPAN_TOKENS = 1_500;

export function recapSpanTokens(windowTokens: number): number {
  // A quarter of the window, so a span, the instructions and the reply sit
  // in a 48K window with half of it to spare.
  return Math.max(MIN_RECAP_SPAN_TOKENS, Math.min(RECAP_SPAN_TOKENS, Math.floor(windowTokens / 4)));
}

export function planSession(input: {
  lines: Array<{ seq: number; text: string }>;
  chapters: Array<{ title: string; summary: string; seqStart: number; seqEnd: number | null; status: string }>;
  fromSeq: number;
  toSeq: number;
  spanTokens: number;
}): SessionPlan {
  const covered = input.chapters.filter(
    (chapter) =>
      chapter.status === "closed" &&
      chapter.seqEnd !== null &&
      chapter.summary.trim() &&
      chapter.seqStart >= input.fromSeq &&
      chapter.seqEnd <= input.toSeq,
  );
  const inside = (seq: number) => covered.some((chapter) => seq >= chapter.seqStart && seq <= (chapter.seqEnd ?? -1));
  const rest = input.lines.filter((line) => !inside(line.seq)).map((line) => line.text);
  return {
    chapterSummaries: covered.map((chapter) => (chapter.title.trim() ? `${chapter.title.trim()}: ${chapter.summary.trim()}` : chapter.summary.trim())),
    spans: chunkSpans(rest, input.spanTokens),
  };
}

function chunkSpans(lines: readonly string[], maxTokens: number): string[][] {
  const spans: string[][] = [];
  let current: string[] = [];
  let tokens = 0;
  const limit = Math.max(1, maxTokens);
  for (const raw of lines) {
    const line = estimateTokens(raw) > limit ? clipLine(raw, limit * 4) : raw;
    const cost = estimateTokens(line) + 1;
    if (current.length && tokens + cost > limit) {
      spans.push(current);
      current = [];
      tokens = 0;
    }
    current.push(line);
    tokens += cost;
  }
  if (current.length) spans.push(current);
  return spans;
}

// The notes the recap call reads, kept inside its budget: when a very long
// session's notes would not fit, they are merged in groups first
// (groupNotes says how), so the call never overflows a small window.
export function notesFit(notes: string[], budgetTokens: number): boolean {
  return notes.reduce((sum, note) => sum + estimateTokens(note) + 1, 0) <= budgetTokens;
}

export function groupNotes(notes: string[], budgetTokens: number): string[][] {
  const groups: string[][] = [];
  let current: string[] = [];
  let tokens = 0;
  for (const note of notes) {
    const cost = estimateTokens(note) + 1;
    if (current.length && tokens + cost > budgetTokens) {
      groups.push(current);
      current = [];
      tokens = 0;
    }
    current.push(note);
    tokens += cost;
  }
  if (current.length) groups.push(current);
  return groups;
}

// How many model calls a recap takes, for the progress the table reads.
export function recapSteps(plan: SessionPlan, seats: number): number {
  return plan.spans.length + 1 + seats;
}

export function progressWords(progress: RecapProgress): string {
  return progress.total > 0 ? `${progress.step} (${Math.min(progress.done, progress.total)} of ${progress.total})` : progress.step;
}

// ---- the recap with no model ----

export type RecordMaterial = {
  chapterSummaries: string[];
  highlights: Array<{ name: string; lines: string[] }>;
  partyFacts: string[];
  narration: string[];
  location: string;
};

// A recap from the record alone, for a table with no model or a call that
// failed, still in the three parts: the last narration says where the party
// left off, the session's highlights and new facts say it in short, and the
// chapters it closed (or the opening lines of its narration) tell the story.
export function recordRecap(material: RecordMaterial): PartyRecap {
  const lastNarration = material.narration.at(-1) ?? "";
  const leftOffParts = [lastSentences(lastNarration, 3)];
  if (material.location) leftOffParts.push(`The party is at ${material.location}.`);
  const inShort = [
    ...material.highlights.flatMap((highlight) => highlight.lines.map((line) => `${highlight.name}: ${line}`)),
    ...material.partyFacts,
  ];
  const story = material.chapterSummaries.length
    ? material.chapterSummaries
    : sampleEvenly(material.narration, 12).map((line) => firstSentences(line, 2));
  if (!inShort.length) {
    inShort.push(...story.slice(0, 5).map((paragraph) => firstSentences(paragraph, 1)));
  }
  return normalizeParty({ leftOff: leftOffParts.filter(Boolean).join(" "), inShort, story });
}

function sampleEvenly<T>(items: T[], count: number): T[] {
  if (items.length <= count) return items;
  const step = items.length / count;
  return Array.from({ length: count }, (_, index) => items[Math.floor(index * step)]);
}

// One seat's recap from the record: their deeds, the rolls that mattered and
// the facts only they learned, then the party's own short list.
export function recordSeatRecap(input: { deeds: string[]; rolls: string[]; facts: string[]; partyInShort: string[] }): SeatRecap {
  return normalizeSeat({
    did: [...input.deeds, ...input.rolls, ...input.facts.map((fact) => `You learned: ${fact}`)],
    rest: input.partyInShort.slice(0, 4),
  });
}

// ---- what each seat may be told ----

export type ScopedFact = { subject: string; fact: string; knownBy: FactKnownBy; sourceSeq: number | null };

function factLine(fact: ScopedFact): string {
  return `${fact.subject ? `${fact.subject}: ` : ""}${fact.fact}`;
}

function inSpan(fact: ScopedFact, span: { fromSeq: number; toSeq: number }): boolean {
  return fact.sourceSeq !== null && fact.sourceSeq >= span.fromSeq && fact.sourceSeq <= span.toSeq;
}

// The facts the whole party learned this session: the party recap's.
export function partyFactsIn(facts: ScopedFact[], span: { fromSeq: number; toSeq: number }): string[] {
  return facts.filter((fact) => fact.knownBy === "party" && inSpan(fact, span)).map(factLine);
}

// The facts one character learned apart from the rest this session: theirs
// alone, never a GM secret and never another character's.
export function ownFactsIn(facts: ScopedFact[], characterId: string, span: { fromSeq: number; toSeq: number }): string[] {
  return facts
    .filter((fact) => Array.isArray(fact.knownBy) && inSpan(fact, span) && factVisibleTo(fact.knownBy, [characterId], false))
    .map(factLine);
}

// The GM's track for the session: the secrets established in it, the world's
// arcs as they stand, and the quests the party does not know of. Never the
// storyteller's own secrets: the lead who steers an AI table reads this.
export function gmRecap(input: {
  facts: ScopedFact[];
  span: { fromSeq: number; toSeq: number };
  arcs: Array<{ name: string; rung: number; rungs: string[]; status: string }>;
  quests: Array<{ title: string; visibility: string }>;
}): GmRecap {
  const secrets = input.facts
    .filter((fact) => inSpan(fact, input.span) && fact.knownBy !== "party" && fact.knownBy !== "storyteller")
    .map((fact) => `${factLine(fact)}${fact.knownBy === "dm" ? " (the party does not know this)" : " (only some of the party know this)"}`)
    .slice(0, 12);
  const arcs = input.arcs
    .filter((arc) => arc.rung >= 0 && arc.status !== "done")
    .map((arc) => `${arc.name}: ${arc.rungs[arc.rung] ?? "underway"}`)
    .slice(0, 8);
  const quests = input.quests.filter((quest) => quest.visibility === "dm").map((quest) => quest.title).slice(0, 8);
  return { secrets, arcs, quests };
}

export function gmIsEmpty(recap: GmRecap): boolean {
  return !recap.secrets.length && !recap.arcs.length && !recap.quests.length;
}

// Whether a fact is one no player view may carry. Re-exported so the module
// that gathers rows filters with the same rule the Facts panel uses.
export { isSecretFact };

// A roll worth a line in its roller's recap: a critical, a natural 1, or a
// save or check against a DC, said without its numbers.
export function rollWorthALine(roll: { kind: string; detail: string; breakdown: unknown; success: boolean | null; dc: number | null }): string | null {
  const crit = (roll.breakdown as { crit?: string } | null)?.crit;
  const what = (roll.detail.trim() || roll.kind.replace(/_/g, " ")).replace(/[.!]+$/, "");
  const d20 = roll.kind === "attack" || roll.kind === "saving_throw" || roll.kind === "skill_check" || roll.kind === "ability_check";
  if (d20 && crit === "nat20") return roll.kind === "attack" ? `A critical hit: ${what}.` : `A natural 20 on ${what}.`;
  if (d20 && crit === "nat1") return `A natural 1 on ${what}.`;
  if (roll.kind === "saving_throw" && roll.dc !== null && roll.success !== null) {
    return `${roll.success ? "Made" : "Failed"} ${what}.`;
  }
  return null;
}

// ---- reading it back ----

// "Previously, on..." from a stored recap: where the party left off, then
// the session in short. Cheaper than writing one again, and the same words
// the table read in its recap.
export function previouslyFromRecap(recap: PartyRecap): string {
  const bullets = recap.inShort.slice(0, 6).map((line) => `• ${line}`);
  return [recap.leftOff, bullets.join("\n")].filter(Boolean).join("\n\n").slice(0, 2_000);
}

// The dated entry a character's notes get from their seat's recap.
export function highlightNote(input: { number: number; dateLabel: string; recap: SeatRecap }): { title: string; body: string } {
  const title = `Session ${input.number}${input.dateLabel ? ` · ${input.dateLabel}` : ""}`;
  const body = input.recap.did.map((line) => `• ${line}`).join("\n");
  return { title: title.slice(0, 120), body: body.slice(0, 2_000) };
}

// ---- sessions ----

export type SessionEventRow = { seq: number; type: string; createdAt: string; number: number };

export type SessionSpan = { number: number; fromSeq: number; toSeq: number; startedAt: string; endedAt: string };

// Every ended session's span, from the start that opened it (the campaign's
// first line, for the first) to the end that closed it, out of the table's
// session events in order. A start with no end yet is the session in play
// and has no span.
export function sessionSpans(events: SessionEventRow[], firstAt: string): SessionSpan[] {
  const spans: SessionSpan[] = [];
  let openedSeq = 0;
  let openedAt = firstAt;
  for (const event of [...events].sort((a, b) => a.seq - b.seq)) {
    if (event.type === "session_started") {
      openedSeq = event.seq;
      openedAt = event.createdAt;
    } else if (event.type === "session_ended") {
      spans.push({ number: event.number, fromSeq: openedSeq + 1, toSeq: event.seq, startedAt: openedAt, endedAt: event.createdAt });
    }
  }
  return spans;
}

// "3 h 10 min", "45 min": how long a session ran, from its two ends.
export function sessionLength(startedAt: string, endedAt: string): string {
  const ms = Date.parse(endedAt) - Date.parse(startedAt);
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "";
  // A table that ended a week after it started played between: the length
  // is not the time between the two presses.
  if (minutes > 16 * 60) return "";
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}` : `${minutes} min`;
}

// ---- names in the recap ----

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
