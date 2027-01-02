import { newsWords } from "@/lib/world/news-words";
import { isSecretFact, type FactCategory, type FactKnownBy } from "@/lib/dm/fact-logic";
import { labelFences } from "@/lib/dm/lore-fences-logic";
import { stripSecretBlocks, type LoreReader } from "@/lib/dm/world-lore-logic";
import { calendarDate, clockTime, MAX_ITEM_BODY, type ExportItem, type ExportLine } from "@/lib/export/export-model";

// The export's sections built from records already read and already
// filtered to what the reader may see (src/lib/export/export-collect.ts
// does the reading). What is left here is how each record reads on paper,
// and, in the GM's copy, which of them the players have never seen.

export type T = (key: string, vars?: Record<string, string | number>) => string;

type FactLike = { category: FactCategory; subject: string; fact: string; knownBy: FactKnownBy };

const CATEGORY_ORDER: FactCategory[] = ["party", "npc", "location", "promise", "world", "lore"];

function categoryTitle(t: T, category: FactCategory): string {
  switch (category) {
    case "party":
      return t("About the party");
    case "npc":
      return t("About people");
    case "location":
      return t("About places");
    case "promise":
      return t("Promises and debts");
    case "world":
      return t("About the world");
    default:
      return t("Lore");
  }
}

function factLine(t: T, fact: FactLike, gmCopy: boolean): string {
  const said = newsWords(t, fact.fact.trim());
  const text = fact.subject.trim() ? `${fact.subject.trim()}: ${said}` : said;
  return gmCopy && isSecretFact(fact.knownBy) ? `[${t("Secret")}] ${text}` : text;
}

// What the party knows, by kind. The reader's facts are already the ones
// they may read; the GM's copy marks the secrets among them.
export function factItems(t: T, facts: readonly FactLike[], gmCopy: boolean): ExportItem[] {
  return CATEGORY_ORDER.flatMap((category) => {
    const these = facts.filter((fact) => fact.category === category);
    return these.length ? [{ heading: categoryTitle(t, category), bullets: these.map((fact) => factLine(t, fact, gmCopy)) }] : [];
  });
}

type QuestLike = { title: string; status: string; visibility: string; objectives: Array<{ text: string; done: boolean }> };

function questStatus(t: T, status: string): string {
  switch (status) {
    case "done":
      return t("Done");
    case "failed":
      return t("Failed");
    case "hidden":
      return t("Hidden from the players");
    default:
      return t("Under way");
  }
}

// Open quests first, then the finished ones, each with its steps.
export function questItems(t: T, quests: readonly QuestLike[]): ExportItem[] {
  const rank = (status: string) => (status === "active" ? 0 : status === "hidden" ? 1 : 2);
  return [...quests]
    .sort((a, b) => rank(a.status) - rank(b.status))
    .map((quest) => ({
      heading: quest.title,
      meta: questStatus(t, quest.status),
      bullets: quest.objectives.map((objective) => `${objective.done ? "[x]" : "[ ]"} ${objective.text}`),
      secret: quest.visibility !== "party" || quest.status === "hidden",
    }));
}

type Tp = (one: string, many: string, vars: Record<string, string | number> & { count: number }) => string;

type CodexLink = { id: string; name: string };

// One Codex entry with its detail (src/lib/codex/codex.ts readCodexBook), as
// the reader's own Codex already cut it.
export type CodexLike = {
  kind: "person" | "place";
  name: string;
  subtitle: string;
  seen: { count: number; numbers: number[]; first: { number: number | null; placeId: string | null }; last: { number: number | null } } | null;
  lastPlace: string;
  hidden?: boolean;
  unknown?: boolean;
  aliases?: string[];
  facts: ReadonlyArray<{ text: string; secret?: boolean }>;
  lore: ReadonlyArray<{ title: string }>;
  places: readonly CodexLink[];
  people: readonly CodexLink[];
  partOf?: CodexLink;
  gm?: { trait: string; whereabouts: string };
};

// The Codex on paper: everyone the reader's Codex lists, then every place,
// each with when it was first and last seen, what the reader knows of it and
// where it ties in. A player's copy is their Codex as it stands. The GM's
// copy is the GM's Codex: the whole cast and map, with each one's role, mood
// and whereabouts, an entry hidden from the players or not yet met marked as
// kept from them (it is printed, not left out, so the GM's copy stays the one
// complete reference), and the secrets among the facts marked.
export function codexItems(t: T, tp: Tp, input: { entries: readonly CodexLike[]; unit: "session" | "chapter"; gmCopy: boolean }): ExportItem[] {
  const { gmCopy, unit } = input;
  const span = (n: number) => (unit === "session" ? t("Session {n}", { n }) : t("Chapter {n}", { n }));
  const spans = (count: number) => (unit === "session" ? tp("{count} session", "{count} sessions", { count }) : tp("{count} chapter", "{count} chapters", { count }));
  const item = (entry: CodexLike): ExportItem => {
    const seen = entry.seen;
    const firstPlace = seen?.first.placeId ? (entry.places.find((place) => place.id === seen.first.placeId)?.name ?? "") : "";
    const marks = gmCopy
      ? [
          entry.hidden ? t("Hidden from players") : "",
          entry.unknown ? (entry.kind === "person" ? t("The party has not met them") : t("The party has not been here")) : "",
        ]
      : [];
    const meta = [
      entry.kind === "place" && entry.partOf ? t("Part of {place}", { place: entry.partOf.name }) : entry.kind === "person" ? entry.subtitle : "",
      seen?.last.number != null
        ? entry.lastPlace
          ? t("Last seen: {when}, {place}", { when: span(seen.last.number), place: entry.lastPlace })
          : t("Last seen: {when}", { when: span(seen.last.number) })
        : "",
      ...marks,
    ].filter(Boolean);
    const list = (links: ReadonlyArray<{ name: string }>) => links.map((link) => link.name).join(", ");
    const body = [
      seen?.first.number != null && seen.first.number !== seen.last.number
        ? firstPlace
          ? t("First seen: {when}, {place}", { when: span(seen.first.number), place: firstPlace })
          : t("First seen: {when}", { when: span(seen.first.number) })
        : "",
      seen?.count ? t("Turned up in {spans}: {list}", { spans: spans(seen.count), list: seen.numbers.join(", ") }) : "",
      gmCopy && entry.aliases?.length ? t("Also known as: {names}", { names: entry.aliases.join(", ") }) : "",
      gmCopy ? (entry.gm?.trait ?? "") : "",
      gmCopy && entry.gm?.whereabouts ? t("Last placed at {place}.", { place: entry.gm.whereabouts }) : "",
      entry.places.length ? (entry.kind === "person" ? t("Seen at: {places}", { places: list(entry.places) }) : t("Places within it: {places}", { places: list(entry.places) })) : "",
      entry.people.length ? t("Met here: {people}", { people: list(entry.people) }) : "",
      entry.lore.length ? t("In the lore: {titles}", { titles: list(entry.lore.map((lore) => ({ name: lore.title }))) }) : "",
    ]
      .filter(Boolean)
      .join("\n");
    const facts = entry.facts.map((fact) => (gmCopy && fact.secret ? `[${t("Secret")}] ${fact.text}` : fact.text));
    return {
      heading: entry.name,
      ...(meta.length ? { meta: meta.join(" · ") } : {}),
      ...(body ? { body: body.slice(0, MAX_ITEM_BODY) } : {}),
      ...(facts.length ? { bullets: facts } : {}),
      secret: gmCopy && Boolean(entry.hidden || entry.unknown),
    };
  };
  const people = input.entries.filter((entry) => entry.kind === "person").map(item);
  const places = input.entries.filter((entry) => entry.kind === "place").map(item);
  return [
    ...(people.length ? [{ level: 1 as const, heading: t("People") }, ...people] : []),
    ...(places.length ? [{ level: 1 as const, heading: t("Places") }, ...places] : []),
  ];
}

type LoreLike = { title: string; body: string; category: string; visibility: string; restricted?: boolean };

// Lore as the reader may read it: a player's copy without the secret
// passages and with those in a language as their hero reads them, the GM's
// with both marked.
export function loreItems(t: T, entries: readonly LoreLike[], gmCopy: boolean, reader?: LoreReader): ExportItem[] {
  return entries.map((entry) => {
    const body = labelFences(gmCopy ? entry.body : stripSecretBlocks(entry.body, reader), t);
    return {
      heading: entry.title,
      meta: entry.category,
      body: body.slice(0, MAX_ITEM_BODY),
      secret: gmCopy && (entry.visibility === "dm" || entry.restricted),
    };
  });
}

type NoteLike = { title: string; body: string; visibility: string; authorUserId: string; characterId: string | null; createdAt: string; authorKind: string };

// The party's notes and the reader's own private ones. Another player's
// private note is never in anyone's copy, the GM's included.
export function noteItems(
  t: T,
  input: { notes: readonly NoteLike[]; viewerId: string; characterNames: ReadonlyMap<string, string>; locale: string },
): ExportItem[] {
  return input.notes.map((note) => {
    const character = note.characterId ? input.characterNames.get(note.characterId) : undefined;
    const meta = [
      note.visibility === "private" ? t("Private: only you") : t("For the whole party"),
      character ? t("About {name}", { name: character }) : "",
      note.authorKind === "dm" ? t("Written by the GM") : "",
      calendarDate(note.createdAt, input.locale),
    ].filter(Boolean);
    const heading = note.title.trim() || note.body.trim().split("\n")[0].slice(0, 80) || t("Note");
    return { heading, meta: meta.join(" · "), body: note.body.slice(0, MAX_ITEM_BODY) };
  });
}

type SpokenLike = { speaker: string; text: string; startedAt: string };

// What was said aloud, one item per session, each line with its time.
export function transcriptItems(t: T, sessions: ReadonlyArray<{ number: number; lines: readonly SpokenLike[] }>, locale: string): ExportItem[] {
  return sessions
    .filter((session) => session.lines.length)
    .map((session) => {
      const date = calendarDate(session.lines.reduce((a, b) => (a.startedAt < b.startedAt ? a : b)).startedAt, locale);
      const lines: ExportLine[] = session.lines.map((line) => ({ speaker: line.speaker, text: line.text, kind: "voice", time: clockTime(line.startedAt, locale) }));
      return {
        heading: t("Session {n}", { n: session.number }),
        meta: [date, t("{count} lines", { count: lines.length })].filter(Boolean).join(" · "),
        lines,
      };
    });
}

// A session's recap as this reader may read it (src/lib/export/recap-section.ts
// picks the parts): the party's, safe at every seat; the reader's own seat's,
// in a player's copy; the GM's track, in the GM's copy only.
export type RecapForReader = {
  number: number;
  playedAt: string;
  attendees: readonly string[];
  party: { leftOff: string; inShort: readonly string[]; story: readonly string[] };
  mine: { characterName: string; did: readonly string[] } | null;
  gm: { secrets: readonly string[]; arcs: readonly string[]; quests: readonly string[] } | null;
};

// One item per session, oldest first: "Session N", when it was played and who
// was there, the session in short, then what the reader's own character did,
// where the party left off and the full story. The GM's track closes the
// GM's copy, marked as kept from the players.
export function recapItems(t: T, sessions: readonly RecapForReader[], locale: string): ExportItem[] {
  return [...sessions]
    .sort((a, b) => a.number - b.number)
    .map((session) => {
      const { party, mine, gm } = session;
      const block = (label: string, lines: readonly string[]) => (lines.length ? [label, ...lines].join("\n") : "");
      const story = party.story.length ? [`${t("The full story")}\n${party.story[0]}`, ...party.story.slice(1)] : [];
      const gmLines = gm ? [...gm.secrets, ...gm.arcs.map((arc) => t("World arc: {arc}", { arc })), ...gm.quests.map((quest) => t("Quest kept from the party: {quest}", { quest }))] : [];
      const body = [
        mine ? block(t("What {name} did", { name: mine.characterName }), mine.did.map((line) => `• ${line}`)) : "",
        party.leftOff ? block(t("Where we left off"), [party.leftOff]) : "",
        ...story,
        gmLines.length ? block(`[${t("Secret")}] ${t("For the GM")}`, gmLines.map((line) => `• ${line}`)) : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      const meta = [calendarDate(session.playedAt, locale), session.attendees.length ? t("With {names}", { names: session.attendees.join(", ") }) : ""].filter(Boolean);
      return {
        heading: t("Session {n}", { n: session.number }),
        ...(meta.length ? { meta: meta.join(" · ") } : {}),
        ...(party.inShort.length ? { bullets: [...party.inShort] } : {}),
        ...(body ? { body: body.slice(0, MAX_ITEM_BODY) } : {}),
      };
    });
}
