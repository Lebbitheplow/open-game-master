// What proves that a thing in the plan has happened.
//
// A model asked "which of these steps have happened" answered with numbers,
// and the server took them. A table was credited with a tower it had only
// seen, with the inside of a building it stood outside of, and with quests
// nobody had finished; its saga was closed on the line that put the last
// choice to the players, and their decision came in the posts after it (full
// campaign of 2026-12-28). A claim now carries the words of the story that
// show it, and the server looks them up: they must stand in the play itself,
// say something of the step they are given for, and be told rather than
// asked. Where the engine keeps a record (the place the party is recorded
// at, the people it has met, what a sheet holds, who fell in a fight) the
// record decides.
//
// Read from the engine's own step kinds, from where words stand and from
// stems in the table's language, never from verbs, so it is the same rule at
// every table language. Pure: story-evidence.ts reads the records.

import { stems, withoutLeadingStopWords } from "../language/language.ts";
import { containsPhrase, textKey, words } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import type { WaypointKind } from "./arc-logic.ts";
import { parseJsonLeniently } from "./lenient-json.ts";
import { closingQuestion } from "./narration-tidy-logic.ts";
import { saysAbsent } from "./story-words.ts";
import { lexicalMatch } from "./waypoint-logic.ts";

// `at`: when it was written, for a claim that only counts from a moment on.
export type PlayLine = { seq: number; who: "GM" | "Player"; content: string; at?: string };

// ---- what a model claims ----

// A listed step (by its place in the list, from 0) and the words given for it.
// `answer`: what the story gave for everything the step asks, where the judge
// was asked for it; absent from a reply that left the field out.
export type StepClaim = { at: number; quote: string; answer?: string };

const NUMBER_KEYS = ["step", "number", "n", "id"];
const QUOTE_KEYS = ["quote", "evidence", "words"];
const ANSWER_KEY = "answer";

function claimsIn(value: unknown, count: number): StepClaim[] {
  const claim = (number: unknown, quote: unknown, answer?: unknown): StepClaim[] => {
    const at = typeof number === "string" && /^\d+$/.test(number.trim()) ? Number(number) : number;
    return typeof at === "number" && Number.isInteger(at) && at >= 1 && at <= count
      ? [{ at: at - 1, quote: typeof quote === "string" ? quote.trim() : "", ...(answer !== undefined ? { answer: typeof answer === "string" ? answer.trim() : "" } : {}) }]
      : [];
  };
  if (Array.isArray(value)) {
    return value.flatMap((entry) => {
      if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        const record = entry as Record<string, unknown>;
        const number = NUMBER_KEYS.map((key) => record[key]).find((found) => found !== undefined);
        return claim(number, QUOTE_KEYS.map((key) => record[key]).find((found) => typeof found === "string"), record[ANSWER_KEY]);
      }
      return claim(entry, "");
    });
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const nested = ["steps", "done"].map((key) => record[key]).find((found) => Array.isArray(found));
    if (nested) {
      return claimsIn(nested, count);
    }
    if (NUMBER_KEYS.some((key) => record[key] !== undefined)) {
      return claimsIn([record], count);
    }
    // {"2": "the words"}
    return Object.entries(record).flatMap(([number, quote]) => claim(number, quote));
  }
  return [];
}

// Every whole JSON list or object standing in a reply, outermost first.
export function jsonValues(text: string): unknown[] {
  const found: unknown[] = [];
  for (let start = 0; start < text.length; start += 1) {
    if (text[start] !== "[" && text[start] !== "{") {
      continue;
    }
    let depth = 0;
    let quoted = false;
    for (let at = start; at < text.length; at += 1) {
      const ch = text[at];
      if (quoted) {
        if (ch === "\\") at += 1;
        else if (ch === '"') quoted = false;
      } else if (ch === '"') quoted = true;
      else if (ch === "[" || ch === "{") depth += 1;
      else if (ch === "]" || ch === "}") {
        depth -= 1;
        if (depth === 0) {
          try {
            found.push(JSON.parse(text.slice(start, at + 1)));
            start = at;
          } catch {
            // Not a value that opens here; the next bracket may be.
          }
          break;
        }
      }
    }
  }
  return found;
}

// Words copied out of a story are full of speech, and a small model copies its
// quotation marks into the JSON as they stand: {"quote": "Mira says "Go"."}.
// Read strictly, one such line threw the whole answer away, and with it every
// step it proved. The marks inside a copied line are escaped here; a line that
// already reads as JSON is left as it is.
const COPIED = /("(?:quote|antagonistQuote|stakesQuote|evidence|words|wrong|shown|answer)"\s*:\s*)"([\s\S]*?)"(?=\s*(?:\}|,\s*"\w+"\s*:))/g;
export function mendCopiedLines(text: string): string {
  return text.replace(COPIED, (whole, key: string, line: string) => {
    try {
      JSON.parse(`"${line}"`);
      return whole;
    } catch {
      return `${key}${JSON.stringify(line.replace(/\\(["\\/])/g, "$1"))}`;
    }
  });
}

// The claims in a judge's reply: a list of {"step", "quote"}, or the bare
// numbers an older prompt asked for (each with no quote). A model that thinks
// aloud first ends on its answer, so the last list wins. Numbers standing in
// prose are no answer: "I count 2 of the 3 soldiers" ticked steps 2 and 3.
export function parseClaims(raw: string, count: number): StepClaim[] {
  const cleaned = mendCopiedLines(raw.replace(/```[a-z]*/gi, "").trim());
  let claims: StepClaim[] = [];
  if (/^[\d,\s]+$/.test(cleaned)) {
    claims = claimsIn((cleaned.match(/\d+/g) ?? []).map(Number), count);
  } else {
    const values = jsonValues(cleaned);
    const last = values.at(-1);
    claims = last !== undefined ? claimsIn(last, count) : claimsIn(parseJsonLeniently(cleaned), count);
  }
  const byStep = new Map<number, StepClaim>();
  for (const claim of claims) {
    if (!byStep.get(claim.at)?.quote) {
      byStep.set(claim.at, claim);
    }
  }
  return [...byStep.values()];
}

// ---- the words, found in the play ----

// Text as its words alone: marks, emphasis and quotation signs are dropped,
// so a quote is found however the model set it.
const bare = (text: string) => words(text).map(textKey).filter(Boolean).join(" ");
const holds = (text: string, part: string) => Boolean(part) && ` ${text} `.includes(` ${part} `);

// The least of a story that says anything: "the tower" is in every line.
const QUOTE_WORDS = 4;
// A quote with a word miscopied still stands when a run this long is exact.
const RUN_WORDS = 7;

const sentencesOf = (text: string) => text.match(/[^.!?…？؟\n]+[.!?…？؟]*["'”’»)\]*]*/g) ?? [];

export type FoundQuote = {
  line: PlayLine;
  // The paragraph it stands in, for what the words are about.
  passage: string;
  // Every sentence it is taken from asks something.
  asked: boolean;
  // It stands in the message's last paragraph, where a GM hands over.
  closing: boolean;
};

export function findQuote(quote: string, play: readonly PlayLine[]): FoundQuote | null {
  const parts = quote.split(/…|\.{3,}/).map(bare).filter(Boolean);
  if (parts.reduce((sum, part) => sum + part.split(" ").length, 0) < QUOTE_WORDS) {
    return null;
  }
  const all = bare(quote).split(" ");
  const runs = all.slice(0, Math.max(0, all.length - RUN_WORDS + 1)).map((_, at) => all.slice(at, at + RUN_WORDS).join(" "));
  for (const line of [...play].reverse()) {
    const said = bare(line.content);
    const match = parts.every((part) => holds(said, part)) ? parts : runs.filter((run) => holds(said, run));
    if (!match.length) {
      continue;
    }
    const paragraphs = line.content.split(/\n+/).filter((paragraph) => paragraph.trim());
    const own = paragraphs.filter((paragraph) => match.some((part) => holds(bare(paragraph), part)));
    const passage = own.length ? own.join("\n") : line.content;
    const sentences = sentencesOf(passage).filter((sentence) => {
      const key = bare(sentence);
      return key && match.some((part) => holds(key, part) || holds(part, key));
    });
    return { line, passage, asked: sentences.length > 0 && sentences.every((sentence) => /[?？؟]/.test(sentence)), closing: !own.length || own.includes(paragraphs.at(-1) ?? "") };
  }
  return null;
}

// Whether a passage speaks of the thing at all: it shares two of its words
// (one, when it has no more to share), as stems. A thing told in other words
// than the plan's may take the second from the beat it stands under: the
// party answered "stop her, follow her, or carve their own path through the
// binding" with "I will not serve your cause, Ibbeth", and the beat is where
// the plan names her.
function speaksOf(text: string, wanted: string, language: TableLanguage, beat = ""): boolean {
  const want = new Set(stems(wanted, language));
  const said = new Set(stems(text, language));
  const shared = [...want].filter((stem) => said.has(stem)).length;
  if (!want.size) {
    return false;
  }
  if (shared >= Math.min(2, want.size)) {
    return true;
  }
  return shared === 1 && stems(beat, language).some((stem) => !want.has(stem) && said.has(stem));
}

// ---- what the engine's records hold ----

export type StoryRecord = {
  // The play the claim may be proved from, oldest first.
  play: readonly PlayLine[];
  // The places the party has stood in, each with its other names and the
  // places it is part of: to be in the gate yard is to be at the castle.
  places: ReadonlyArray<{ names: readonly string[]; within: readonly string[] }>;
  // Every person on record. `met` is when the party first dealt with them
  // through a rule, `heard` when the story first said their name; both "" for
  // one the table has never heard of.
  people: ReadonlyArray<{ names: readonly string[]; met: string; heard: string }>;
  // What the heroes carry.
  held: readonly string[];
  // Foes a finished fight of this stretch put down or drove off.
  beaten: readonly string[];
  // The fights finished in this stretch, each with the time it was told in,
  // where it was fought and whom against. `beat`: the beat of the plan it has
  // been counted for, 0 for none.
  fights: ReadonlyArray<{ id: string; from: string; to: string; place: string; foes: readonly string[]; beaten: readonly string[]; beat: number }>;
  // The GM is reporting the beat right now (complete_beat): its reply is the
  // answer to the players' last posts, though it is not in the play yet.
  answering?: boolean;
  // A person runs this table, often out loud. They may never put the party on
  // the map, so their telling that it came somewhere counts as the record does;
  // and the players may never post, so their telling on is the answer.
  spoken?: boolean;
  // What was written before play began and may be told again in it: the
  // premise, the prologue, the heroes' histories.
  before?: readonly string[];
  // When the stretch being judged began.
  since: string;
  language: TableLanguage;
};

export type Unproven = "no quote" | "told before play" | "said to be missing" | "no answer" | "not in the play" | "about something else" | "only asked" | "only wanted" | "not answered" | "not there" | "not met";

// The part of a step that names the thing, before its first aside.
const head = (text: string) => text.split(/[,;:(\u2013\u2014]|\s-\s/)[0];

// Whether a step is the name and one word more: "Reach Oakhollow", "Enter the
// Undercroft", "Atteindre Valmont", and "Brisk erreichen" where the verb comes
// last. A place of one word was never found in such a step, since the word
// beside it counted as naming something else, and the step stayed open for
// good with the party standing there. A bigger place the party is in part of
// counts only when the word stands right before its name: "Reach the Third
// Lamp" is that lamp, "Cellar of the Third Lamp" is not.
const VERB_LAST: ReadonlySet<TableLanguage> = new Set(["german", "dutch", "turkish"]);
function onlyNames(step: string, place: StoryRecord["places"][number], language: TableLanguage): boolean {
  const said = words(head(step)).map(textKey).filter(Boolean);
  const rest = [said.slice(1).join(" "), ...(VERB_LAST.has(language) ? [said.slice(0, -1).join(" ")] : [])].filter(Boolean);
  const bare = (key: string) => key.replace(/^the /, "");
  return rest.some(
    (key) =>
      place.names.some((name) => bare(textKey(name)) === bare(key) || withoutLeadingStopWords(textKey(name), language) === key) ||
      place.within.some((name) => textKey(name) === key),
  );
}

// Whether the party's recorded places bear out a place step. A place whose
// names say all the step's own name says is that place, and so is one whose
// whole name the step holds. Where the step names more ("The Third Lamp
// interior", from the garrison yard before it), the place on record has to
// be the one the step or its beat is about, and the quoted line has to say
// the rest.
function placeProven(step: { text: string; beat?: string }, quoted: string, record: StoryRecord): boolean {
  const { language } = record;
  const wanted = [...new Set(stems(head(step.text), language))];
  if (!wanted.length) {
    return false;
  }
  const said = new Set(stems(quoted, language));
  return record.places.some((place) => {
    const all = [...place.names, ...place.within];
    const known = new Set(all.flatMap((name) => stems(name, language)));
    const more = wanted.filter((stem) => !known.has(stem));
    const named = all.some((name) => lexicalMatch(step.text, name, language));
    const whole = place.names.some((name) => {
      const own = new Set(stems(name, language));
      return own.size >= 2 && [...own].every((stem) => wanted.includes(stem));
    });
    if (whole || (named && !more.length) || (onlyNames(step.text, place, language) && all.some((name) => lexicalMatch(quoted, name, language)))) {
      return true;
    }
    const about = named || all.some((name) => containsPhrase(step.beat ?? "", name) || lexicalMatch(step.beat ?? "", name, language));
    return about && more.length > 0 && more.filter((stem) => said.has(stem)).length * 2 >= more.length;
  });
}

export function peopleNamedIn(text: string, record: Pick<StoryRecord, "people" | "language">) {
  return record.people.filter((person) => person.names.some((name) => lexicalMatch(head(text), name, record.language)));
}

type Fight = StoryRecord["fights"][number];
const toldIn = (fight: Fight, line: PlayLine | undefined) => Boolean(line?.at) && line!.at! >= fight.from && line!.at! <= fight.to;

// The fight a claim about a fight step stands on: the one its line was told
// in, or, with no line found, the one whose foes the step names.
export function fightShown(step: string, quote: string, record: StoryRecord): Fight | null {
  const line = (quote ? findQuote(quote, record.play) : null)?.line;
  const beats = (fight: Fight) => fight.beaten.some((name) => lexicalMatch(step, name, record.language));
  return record.fights.find((fight) => toldIn(fight, line)) ?? record.fights.find((fight) => !fight.beat && beats(fight)) ?? record.fights.find(beats) ?? null;
}

// Whether the party fought at the place a step names. Nobody is moved onto
// the deck of a ship whose crew boards them: the party stood on record at the
// anchorage through three hundred lines of a fight on the Grey Passage's deck
// (full campaign of 2027-01-01). The line has to be told in the fight and say
// half of the place's name itself; who was fought, and where the board was
// drawn, may say the rest.
function foughtThere(step: string, found: FoundQuote | null, record: StoryRecord): boolean {
  const fight = found && !found.asked && found.line.who === "GM" ? record.fights.find((entry) => toldIn(entry, found.line)) : undefined;
  const wanted = [...new Set(stems(head(step), record.language))];
  if (!fight || wanted.length < 2) {
    return false;
  }
  const said = new Set(stems(found!.passage, record.language));
  const known = new Set([...said, ...[fight.place, ...fight.foes].flatMap((name) => stems(name, record.language))]);
  return wanted.filter((stem) => said.has(stem)).length * 2 >= wanted.length && wanted.every((stem) => known.has(stem));
}

// Whether the line answers for the claim by itself, whatever it is about.
function quoteStands(found: FoundQuote | null, quote: string, kind: WaypointKind, about: string, beat: string, record: StoryRecord): Unproven | null {
  if (!quote) {
    return "no quote";
  }
  if (!found) {
    return "not in the play";
  }
  if (found.asked) {
    return "only asked";
  }
  if (retold(quote, record.before ?? [], record.language)) {
    return "told before play";
  }
  const told = kind === "narrative" || kind === "objective";
  if (found.line.who === "Player") {
    // What a player writes is what they want until the GM has told what came
    // of it; and a place, a person, a thing or a foe is the GM's to tell.
    const answer = record.play.find((line) => line.who === "GM" && line.seq > found.line.seq);
    if (!told || (answer ? !speaksOf(answer.content, about, record.language, beat) : !record.answering)) {
      return "only wanted";
    }
  } else if (told && found.closing && !record.play.some((line) => (line.who === "Player" || record.spoken) && line.seq > found.line.seq)) {
    // The closing lines the table has not answered yet may be the ones that
    // put the choice to them, with a question mark or without.
    return "not answered";
  }
  // A passage about the person a step names speaks of it, whatever verb the
  // step was written with: "Speak with Garrick" shares his name with the scene
  // he talks in, and no second word. Somebody the GM never registered is
  // known by the step alone: its name is what stands behind its first word.
  if (kind === "npc" || kind === "place") {
    const people = kind === "npc" ? peopleNamedIn(about, record) : [];
    const name = stems(words(head(about)).slice(1).join(" "), record.language);
    const said = new Set(stems(found.passage, record.language));
    if (people.length ? people.some((person) => person.names.some((known) => containsPhrase(found.passage, known))) : name.length > 0 && name.every((stem) => said.has(stem))) {
      return null;
    }
  }
  return speaksOf(found.passage, about, record.language, beat) ? null : "about something else";
}

// Whether a passage only tells again what was written before play began. The
// guild's "one captain refused an order to fire on a grain boat, and people
// still say which boat that was" is Hedda's own history out of a stranger's
// mouth; it closed the quest to learn who gave the order (full campaign of
// 2027-01-01). Most of the words of each of its sentences stand in two
// sentences running of one such text, whoever says them and in whatever
// order; a sentence too short to tell ("He scratches his chin") is passed over.
const RETOLD_WORDS = 6;
const RETOLD_SHARE = 0.7;
export function retold(quote: string, before: readonly string[], language: TableLanguage): boolean {
  const pairs = before.flatMap((text) => {
    const told = sentencesOf(text).map((sentence) => stems(sentence, language));
    return told.map((own, at) => new Set([...own, ...(told[at + 1] ?? [])]));
  });
  const old = (said: readonly string[]) => pairs.some((near) => said.filter((stem) => near.has(stem)).length >= said.length * RETOLD_SHARE);
  const long = (text: string) => [...new Set(stems(text, language))];
  const whole = long(quote);
  const sentences = sentencesOf(quote).map(long).filter((said) => said.length >= RETOLD_WORDS);
  return (whole.length >= RETOLD_WORDS && old(whole)) || (sentences.length > 0 && sentences.every(old));
}

// Whether the quoted words say the thing is not there: the clause of them
// that speaks of the step, or a short one right after it ("She goes through
// the coat for the orders, but the search comes up empty"). A clause with a
// thing of its own tells of that thing: "the ledger lies under the boards, and
// the lamp oil is gone from the shelf" is a ledger found.
const SHORT_CLAUSE = 3;
function toldMissing(quote: string, about: string, language: TableLanguage): boolean {
  if (saysAbsent(about, language)) {
    return false;
  }
  const want = new Set(stems(about, language));
  const clauses = quote.split(/[,;:.!?…？؟\n\u2013\u2014]+/).map((text) => ({ text, said: stems(text, language) })).filter((clause) => clause.said.length || clause.text.trim());
  const speaks = (at: number) => Boolean(clauses[at]?.said.some((stem) => want.has(stem)));
  return clauses.some(({ text, said }, at) => saysAbsent(text, language) && (speaks(at) || (said.length <= SHORT_CLAUSE && speaks(at - 1))));
}

// What is missing before a step counts as done, or null when it is proved.
export function stepUnproven(step: { kind: WaypointKind; text: string; beat?: string }, quote: string, record: StoryRecord): Unproven | null {
  const { language } = record;
  const found = quote ? findQuote(quote, record.play) : null;
  if (step.kind === "item" && record.held.some((name) => lexicalMatch(step.text, name, language))) {
    return null;
  }
  if (step.kind === "fight" && record.beaten.some((name) => lexicalMatch(step.text, name, language))) {
    return null;
  }
  if (step.kind === "place") {
    const stands = found && !found.asked && found.line.who === "GM" ? found.passage : "";
    return placeProven(step, stands, record) || foughtThere(step.text, found, record) || (record.spoken && quoteStands(found, quote, "place", step.text, step.beat ?? "", record) === null) ? null : "not there";
  }
  if (step.kind === "npc") {
    const people = peopleNamedIn(step.text, record);
    if (people.length && !people.some((person) => person.met || person.heard)) {
      return "not met";
    }
    if (people.some((person) => person.met && person.met >= record.since)) {
      return null;
    }
  }
  return quoteStands(found, quote, step.kind, step.text, step.beat ?? "", record) ?? (step.kind === "item" && toldMissing(quote, step.text, language) ? "said to be missing" : null);
}

// The same rule for a thing written as one sentence with no kind, a quest's
// objective or a beat with no steps: the words that show it, and no place it
// names that is on record and still unseen.
export function objectiveUnproven(objective: string, quote: string, record: StoryRecord, unseen: readonly string[]): Unproven | null {
  const stands = quoteStands(quote ? findQuote(quote, record.play) : null, quote, "objective", objective, "", record);
  if (stands) {
    return stands;
  }
  if (unseen.some((name) => containsPhrase(objective, name)) && !record.places.some((place) => [...place.names, ...place.within].some((name) => containsPhrase(objective, name)))) {
    return "not there";
  }
  return null;
}

// Whether a quest's step is finished: by words of the play written since the
// quest was made (`record.play` holds no others), and by the answer itself.
// "Find out where they were shipped and what they are for" closed on "they are
// on that ship, and whatever he wants them for, it is not the tide". The
// answer has to say something the step does not say itself, and the story has
// to have said it. A reply without the field is read by its quote alone, which
// then has to bring that something.
const ANSWER_SHARE = 0.5;
export function questUnproven(objective: string, claim: Pick<StepClaim, "quote" | "answer">, record: StoryRecord, unseen: readonly string[]): Unproven | null {
  const { language } = record;
  const missing = objectiveUnproven(objective, claim.quote, record, unseen) ?? (toldMissing(claim.quote, objective, language) ? "said to be missing" : null);
  if (missing) {
    return missing;
  }
  const asked = new Set(stems(objective, language));
  const fresh = [...new Set(stems(claim.answer ?? claim.quote, language))].filter((stem) => !asked.has(stem));
  const told = new Set(record.play.flatMap((line) => stems(line.content, language)));
  return fresh.length && fresh.filter((stem) => told.has(stem)).length >= fresh.length * ANSWER_SHARE ? null : "no answer";
}

// Whether a line bears out what the course check says of the plan (arc.ts
// checkCourse): the antagonist beaten, the stakes settled, an act ahead done
// with. Any of these can end an act, or the story, on the spot, and they were
// taken at a small model's bare word. The line has to stand in the GM's own
// telling, not as a question, and speak of the one it is given for: by a name
// (`names`), or by two of the words of what the plan says of it (`about`).
export function courseUnproven(claim: { about: string; names: readonly string[] }, quote: string, record: Pick<StoryRecord, "play" | "language" | "before">): Unproven | null {
  if (!quote) {
    return "no quote";
  }
  const found = findQuote(quote, record.play);
  if (!found) {
    return "not in the play";
  }
  if (found.asked) {
    return "only asked";
  }
  if (found.line.who === "Player") {
    return "only wanted";
  }
  if (retold(quote, record.before ?? [], record.language)) {
    return "told before play";
  }
  return claim.names.some((name) => containsPhrase(found.passage, name)) || speaksOf(found.passage, claim.about, record.language) ? null : "about something else";
}

// A judge's one-word answer with the line that shows it: YES: "the words".
// Null for a no, and for a yes that gives no words.
export function parseShown(raw: string): string | null {
  const cleaned = raw.replace(/```[a-z]*/gi, "").trim();
  const yes = /^\W*YES\b[\s:,.*-]*/i.exec(cleaned);
  return yes ? cleaned.slice(yes[0].length).trim() || null : null;
}

// ---- a question the players have not answered ----

// The question a narration leaves with the players, or null. "What do you
// do?" ends half of all replies and holds nothing open; a question that names
// the choice ("do they camp on the flats, or push on to the tower?") does.
// Told apart by what is left once the table language's function words and the
// heroes' names are gone.
const CHOICE_WORDS = 3;
export function openChoice(text: string, heroes: readonly string[], language: TableLanguage): string | null {
  const question = closingQuestion(text);
  if (!question) {
    return null;
  }
  const names = new Set(heroes.flatMap((name) => stems(name, language)));
  return new Set(stems(question, language).filter((stem) => !names.has(stem))).size >= CHOICE_WORDS ? question : null;
}

// How many replies in a row, the newest first, have each ended on a choice
// put to the players. One or two in a row is a choice being made; a GM who
// closes every reply on one would otherwise hold the story open for good.
export function choicesInARow(replies: readonly string[], heroes: readonly string[], language: TableLanguage): number {
  const first = replies.findIndex((text) => !openChoice(text, heroes, language));
  return first < 0 ? replies.length : first;
}

// How many times the table has spoken and been answered: a run of the
// players' posts and the GM's reply to it. Four players fill sixteen lines in
// three rounds, and one player in eight.
export function exchangesIn(authors: Iterable<string>): number {
  let count = 0;
  let waiting = false;
  for (const author of authors) {
    if (author === "player") {
      waiting = true;
    } else if (author === "dm" && waiting) {
      count += 1;
      waiting = false;
    }
  }
  return count;
}
