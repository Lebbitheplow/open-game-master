import { LINK_LABELS } from "./model.ts";
import { replyJson } from "./forge.ts";
import { textKey } from "../language/text-logic.ts";

// Play feeds the world: after a session ends, what it added to the world is
// offered to the GM as WorldForge changes to tick, edit and apply, never
// written on its own (the workshop's "draft, never commit" rule). Each
// proposal quotes the line of the session it came from, so the GM can see
// why it is there; one whose quote is not in the session is dropped.
//
// With a text model, the storyteller's helper reads the session in chunks
// sized for the small local models (the 16 GB floor), as a separate call
// after the session, so the narrator's own prompt pays nothing. It may only
// choose among what code offers: a type the world has, a link word
// WorldForge knows, one of the world's secrets by number, one of its
// factions by name, a step up or down; code sets every number. With no
// model, the names the session says that the world does not have yet are
// offered as new entries. Pure: scripts/test-session-proposals.mjs.

export type TranscriptLine = { seq: number; who: string; text: string };

export type Quote = { seq: number; who: string; text: string };

export type ProposalStatus = "open" | "applied" | "dismissed";

type Base = { id: string; quote: Quote; status: ProposalStatus; source: "model" | "names" };

export type Proposal = Base &
  (
    | { kind: "new"; name: string; typeId: string; summary: string }
    | { kind: "link"; from: string; fromName: string; to: string; toName: string; label: string }
    | { kind: "note"; ref: string; name: string; text: string }
    | { kind: "secret"; secretId: string; title: string }
    | { kind: "standing"; faction: string; direction: "up" | "down" }
  );

// What the helper is told of the world: names to recognise, the types an
// entry may take, the secrets the party has not learned (by number) and the
// factions whose standing can move.
export type WorldDigest = {
  entries: Array<{ ref: string; name: string; aliases: string[] }>;
  types: Array<{ id: string; name: string; shelf: string }>;
  secrets: Array<{ id: string; title: string }>;
  factions: string[];
};

// A chunk the 16 GB floor reads comfortably beside its instructions and the
// world's names: about 1,500 tokens of transcript.
export const CHUNK_CHARS = 6_000;
// The most chunks one session is read in. A session longer than this is
// read up to here, and the proposals say so.
export const CHUNKS_MAX = 24;
// What a list holds at most, so a long session stays a list a GM can read.
export const PROPOSALS_MAX = 60;

const clean = (text: string) =>
  text
    .replace(/[*_`#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

// The session as lines, in order: what the storyteller said and what the
// players did. System lines (dice, joins, the session's own markers) carry
// nothing the world should learn.
export function transcriptLines(messages: Array<{ seq: number; authorType: string; who: string; content: string }>): TranscriptLine[] {
  return messages
    .filter((message) => message.authorType !== "system")
    .map((message) => ({ seq: message.seq, who: message.who, text: clean(message.content) }))
    .filter((line) => line.text.length > 0);
}

// The lines in chunks of at most `size` characters, a long line cut at a
// sentence end where it can be, else between two words: a talk a machine
// wrote down may have no full stop in it at all.
export function chunkLines(lines: TranscriptLine[], size = CHUNK_CHARS): TranscriptLine[][] {
  const chunks: TranscriptLine[][] = [];
  let current: TranscriptLine[] = [];
  let length = 0;
  const push = (line: TranscriptLine) => {
    if (length + line.text.length > size && current.length) {
      chunks.push(current);
      current = [];
      length = 0;
    }
    current.push(line);
    length += line.text.length + line.who.length + 4;
  };
  for (const line of lines) {
    if (line.text.length <= size) {
      push(line);
      continue;
    }
    let rest = line.text;
    while (rest.length > size) {
      const half = Math.floor(size / 2);
      const cut = [rest.lastIndexOf(". ", size - 1), rest.lastIndexOf(" ", size - 1)].find((at) => at >= half) ?? size - 1;
      push({ ...line, text: rest.slice(0, cut + 1).trim() });
      rest = rest.slice(cut + 1).trim();
    }
    if (rest) push({ ...line, text: rest });
  }
  if (current.length) chunks.push(current);
  return chunks;
}

export function proposalMessages(chunk: TranscriptLine[], world: WorldDigest, sessionNumber: number) {
  const typeNames = [...new Set(world.types.map((type) => type.name))];
  return [
    {
      role: "system" as const,
      content: [
        "You read part of a tabletop game session and list what the game master's world encyclopedia should learn from it.",
        'Reply with one JSON object and nothing else: {"new":[{"name":"","type":"","summary":"","quote":""}],"links":[{"from":"","to":"","label":"","quote":""}],"notes":[{"entry":"","note":"","quote":""}],"secrets":[{"secret":0,"quote":""}],"standing":[{"faction":"","change":"up","quote":""}]}',
        '"new": people met, places visited, items found, groups named, with a proper name the world does not have yet.',
        `"type" is exactly one of: ${typeNames.join(", ")}.`,
        `"links": relationships the session showed. "label" is exactly one of: ${LINK_LABELS.join(", ")}. "from" and "to" are names.`,
        '"notes": one sentence the world learned about an entry it already has, in the world\'s own voice.',
        '"secrets": the number of a secret the party learned this session, only from the list given.',
        '"standing": a faction from the list whose regard for the party clearly rose ("up") or fell ("down").',
        '"quote" is copied word for word from one line of the session that shows it.',
        "Leave out anything the session does not show. Empty lists are fine.",
      ].join("\n"),
    },
    {
      role: "user" as const,
      content: [
        world.entries.length ? `The world already has: ${world.entries.slice(0, 200).map((entry) => entry.name).join(", ")}.` : "",
        world.secrets.length ? `Secrets the party has not learned:\n${world.secrets.slice(0, 40).map((secret, index) => `${index + 1}. ${secret.title}`).join("\n")}` : "",
        world.factions.length ? `Factions: ${world.factions.slice(0, 40).join(", ")}.` : "",
        `Session ${sessionNumber}:`,
        chunk.map((line) => `${line.who}: ${line.text}`).join("\n"),
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  ];
}

type Raw = Record<string, unknown>;
const rec = (value: unknown): Raw => (value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : {});
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(rec) : []);
const str = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

const squash = (text: string) => textKey(text).replace(/\s+/g, " ").trim();

// The sentence of a line that holds `needle`, so a quote is one sentence
// and not a whole paragraph of narration.
function sentenceWith(text: string, needle: string): string {
  const sentences = text.match(/[^.!?]+[.!?]*/g) ?? [text];
  const wanted = squash(needle);
  return (sentences.find((sentence) => squash(sentence).includes(wanted)) ?? text).trim().slice(0, 300);
}

// Finds where in the chunk the model's quote is, or failing that, the first
// line that names `fallback`. Null when the session says neither: a
// proposal nothing in the session shows is not offered.
export function findQuote(chunk: TranscriptLine[], quote: string, fallback: string[]): Quote | null {
  const wanted = squash(quote);
  if (wanted.length >= 12) {
    for (const line of chunk) {
      if (squash(line.text).includes(wanted)) return { seq: line.seq, who: line.who, text: sentenceWith(line.text, quote) };
    }
  }
  for (const name of fallback.map(squash).filter((name) => name.length >= 3)) {
    for (const line of chunk) {
      if (` ${squash(line.text)} `.includes(` ${name} `)) return { seq: line.seq, who: line.who, text: sentenceWith(line.text, name) };
    }
  }
  return null;
}

// The type a name with nothing else known about it takes: the world's
// catch-all "Other" when it has one, never a narrower lore type (a person
// filed as an Artifact), else any lore type, else the first.
export function catchAllType(world: WorldDigest): WorldDigest["types"][number] | undefined {
  return (
    world.types.find((type) => type.id === "t_other" || squash(type.name) === "other") ??
    world.types.find((type) => type.shelf === "lore") ??
    world.types[0]
  );
}

// How a link names an entry this same list proposes to make.
export const newRef = (name: string) => `new:${squash(name)}`;

// The world entry a name means: its name or an alias, ignoring case.
export function entryNamed(world: WorldDigest, name: string): WorldDigest["entries"][number] | undefined {
  const key = squash(name);
  if (!key) return undefined;
  return world.entries.find((entry) => squash(entry.name) === key || entry.aliases.some((alias) => squash(alias) === key));
}

// A model's answer for one chunk, held to what the world can take.
export function readProposalReply(raw: string, chunk: TranscriptLine[], world: WorldDigest): Proposal[] {
  const body = replyJson(raw);
  if (!body) return [];
  const out: Proposal[] = [];
  const base = { status: "open" as const, source: "model" as const };
  const fallbackType = catchAllType(world);
  const newNames = new Set<string>();
  for (const row of list(body.new)) {
    const name = str(row.name, 80);
    if (!name || entryNamed(world, name)) continue;
    const quote = findQuote(chunk, str(row.quote, 400), [name]);
    if (!quote) continue;
    const typeName = squash(str(row.type, 60));
    const type = world.types.find((entry) => squash(entry.name) === typeName) ?? fallbackType;
    if (!type) continue;
    newNames.add(squash(name));
    out.push({ ...base, id: "", kind: "new", name, typeId: type.id, summary: str(row.summary, 600), quote });
  }
  const endOf = (name: string): { ref: string; name: string } | null => {
    const entry = entryNamed(world, name);
    if (entry) return { ref: entry.ref, name: entry.name };
    return newNames.has(squash(name)) ? { ref: newRef(name), name } : null;
  };
  for (const row of list(body.links)) {
    const label = LINK_LABELS.find((entry) => entry === str(row.label, 40).toLowerCase());
    const from = endOf(str(row.from, 80));
    const to = endOf(str(row.to, 80));
    if (!label || !from || !to || from.ref === to.ref) continue;
    const quote = findQuote(chunk, str(row.quote, 400), [from.name, to.name]);
    if (!quote) continue;
    out.push({ ...base, id: "", kind: "link", from: from.ref, fromName: from.name, to: to.ref, toName: to.name, label, quote });
  }
  for (const row of list(body.notes)) {
    const entry = entryNamed(world, str(row.entry, 80));
    const text = str(row.note, 400);
    if (!entry || !text) continue;
    const quote = findQuote(chunk, str(row.quote, 400), [entry.name, ...entry.aliases]);
    if (!quote) continue;
    out.push({ ...base, id: "", kind: "note", ref: entry.ref, name: entry.name, text, quote });
  }
  for (const row of list(body.secrets)) {
    const index = Number(row.secret) - 1;
    const secret = Number.isInteger(index) ? world.secrets[index] : undefined;
    if (!secret) continue;
    const quote = findQuote(chunk, str(row.quote, 400), []);
    if (!quote) continue;
    out.push({ ...base, id: "", kind: "secret", secretId: secret.id, title: secret.title, quote });
  }
  for (const row of list(body.standing)) {
    const wanted = squash(str(row.faction, 80));
    const faction = world.factions.find((name) => squash(name) === wanted);
    const change = str(row.change, 10).toLowerCase();
    if (!faction || (change !== "up" && change !== "down")) continue;
    const quote = findQuote(chunk, str(row.quote, 400), [faction]);
    if (!quote) continue;
    out.push({ ...base, id: "", kind: "standing", faction, direction: change, quote });
  }
  return out;
}

// What makes two proposals the same, across chunks.
function sameness(proposal: Proposal): string {
  switch (proposal.kind) {
    case "new":
      return `new:${squash(proposal.name)}`;
    case "link":
      return `link:${proposal.from}|${proposal.to}|${proposal.label}`;
    case "note":
      return `note:${proposal.ref}:${squash(proposal.text)}`;
    case "secret":
      return `secret:${proposal.secretId}`;
    case "standing":
      return `standing:${squash(proposal.faction)}:${proposal.direction}`;
  }
}

// One list from every chunk's: the first of each kept, ids given in order,
// at most PROPOSALS_MAX.
export function mergeProposals(lists: Proposal[][]): Proposal[] {
  const seen = new Set<string>();
  const out: Proposal[] = [];
  for (const proposal of lists.flat()) {
    const key = sameness(proposal);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...proposal, id: `p${out.length + 1}` });
    if (out.length >= PROPOSALS_MAX) break;
  }
  return out;
}

// Words that start a sentence or stand capitalised without being anyone's
// name: never offered as a new entry on their own.
const NOT_NAMES = new Set(
  (
    "a an and as at but by for from he her here his i if in into is it its me my no not of on or our she so that the their them then there these they this those to too up us was we what when where which while who why with you your yes " +
    "after again all also although another any are be because been before being both can could did do does done down each even ever every few had has have how just let like many may maybe more most much must never next now off once one only other over own perhaps please same should since some still such than through under until very well were will would " +
    "monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december " +
    "gm dm storyteller narrator player players party roll rolls round turn session chapter hp ac dc str dex con int wis cha " +
    "lord lady sir mister master captain king queen prince princess god goddess"
  ).split(" "),
);

const CONNECTORS = new Set(["of", "the", "de", "la", "du", "von", "van"]);

type Found = { name: string; count: number; midSentence: boolean; first: Quote };

// The proper names a session says: runs of capitalised words, joined by
// "of" or "the" ("Order of the Gilded Gate"), that do not start a
// sentence, or that do and are said again elsewhere. What the world already
// names (`known`, names and aliases) and the party's own heroes (`skip`) are
// left out. With no model, these are offered as new entries, each with the
// line it was first said in.
export function namesNotInWorld(lines: TranscriptLine[], known: string[], skip: string[], limit = 30): Array<{ name: string; quote: Quote; count: number }> {
  const knownKeys = new Set([...known, ...skip].map(squash).filter(Boolean));
  const knownWords = new Set([...known, ...skip].flatMap((name) => squash(name).split(" ")).filter((word) => word.length > 2));
  const found = new Map<string, Found>();
  for (const line of lines) {
    const sentences = line.text.match(/[^.!?"“”]+[.!?"“”]*/g) ?? [line.text];
    for (const sentence of sentences) {
      const words = sentence.split(/\s+/).filter(Boolean);
      for (let index = 0; index < words.length; index += 1) {
        const word = words[index].replace(/^[^\p{L}]+|[^\p{L}'’-]+$/gu, "");
        if (!/^\p{Lu}/u.test(word) || NOT_NAMES.has(word.toLowerCase())) continue;
        // A capital that starts a sentence says nothing by itself.
        const midSentence = index > 0;
        const run = [word];
        let next = index + 1;
        while (next < words.length) {
          const raw = words[next];
          const bare = raw.replace(/^[^\p{L}]+|[^\p{L}'’-]+$/gu, "");
          const lower = bare.toLowerCase();
          if (/^\p{Lu}/u.test(bare) && !NOT_NAMES.has(lower)) {
            run.push(bare);
          } else if (CONNECTORS.has(lower)) {
            // "of the" between two capitals joins them; anything else ends it.
            let after = next;
            while (after < words.length && CONNECTORS.has(words[after].replace(/[^\p{L}]+/gu, "").toLowerCase())) after += 1;
            const following = after < words.length ? words[after].replace(/^[^\p{L}]+|[^\p{L}'’-]+$/gu, "") : "";
            if (!/^\p{Lu}/u.test(following) || NOT_NAMES.has(following.toLowerCase()) || /[,;:)]$/.test(words[after - 1] ?? "")) break;
            for (let at = next; at < after; at += 1) run.push(words[at].replace(/[^\p{L}]+/gu, "").toLowerCase());
            next = after;
            continue;
          } else break;
          // A run ends at punctuation: "Mira, Tobin" is two names.
          if (/[,;:)]$/.test(raw)) {
            next += 1;
            break;
          }
          next += 1;
        }
        while (run.length > 1 && CONNECTORS.has(run[run.length - 1])) run.pop();
        index = next - 1;
        const name = run.join(" ").replace(/['’]s$/u, "");
        const key = squash(name);
        if (name.length < 3 || knownKeys.has(key)) continue;
        // A single word already part of a known name ("Veil" of "Sister Veil").
        if (run.length === 1 && knownWords.has(key)) continue;
        const quote = { seq: line.seq, who: line.who, text: sentence.trim().slice(0, 300) };
        const seen = found.get(key);
        if (seen) {
          seen.count += 1;
          if (midSentence && !seen.midSentence) {
            seen.midSentence = true;
            seen.first = quote;
          }
        } else found.set(key, { name, count: 1, midSentence, first: quote });
      }
    }
  }
  const all = [...found.values()];
  // A single word that is part of a longer name found here ("Sela" of
  // "Sela Marrow") is that name again, said short.
  const longer = new Set(all.filter((entry) => entry.name.includes(" ")).flatMap((entry) => squash(entry.name).split(" ")));
  return all
    .filter((entry) => entry.name.includes(" ") || !longer.has(squash(entry.name)))
    .filter((entry) => entry.midSentence || entry.count > 1)
    .slice(0, limit)
    .map((entry) => ({ name: entry.name, quote: entry.first, count: entry.count }));
}

// The no-model list: each such name as a new entry of the world's
// catch-all type, for the GM to type, describe and keep.
export function fallbackProposals(lines: TranscriptLine[], world: WorldDigest, skip: string[]): Proposal[] {
  const type = catchAllType(world);
  if (!type) return [];
  const known = world.entries.flatMap((entry) => [entry.name, ...entry.aliases]);
  return mergeProposals([
    namesNotInWorld(lines, known, skip).map((found) => ({
      id: "",
      kind: "new" as const,
      name: found.name,
      typeId: type.id,
      summary: "",
      quote: found.quote,
      status: "open" as const,
      source: "names" as const,
    })),
  ]);
}

// A note as it lands on the entry: after what is there, never in its
// place, marked with the session it came from.
export function appendNote(current: string, note: string, sessionNumber: number): string {
  return appendLine(current, `From session ${sessionNumber}: ${note.trim()}`);
}

export function appendLine(current: string, line: string): string {
  return current.trim() ? `${current.trim()}\n\n${line.trim()}` : line.trim();
}
