import { textKey } from "@/lib/language/text-logic";
import { isSecretFact, type FactCategory, type FactKnownBy } from "@/lib/dm/fact-logic";
import { stripSecretBlocks } from "@/lib/dm/world-lore-logic";
import { calendarDate, clockTime, markSecretFences, MAX_ITEM_BODY, type ExportItem, type ExportLine } from "@/lib/export/export-model";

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
  const text = fact.subject.trim() ? `${fact.subject.trim()}: ${fact.fact.trim()}` : fact.fact.trim();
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

type PersonLike = { name: string; aliases: string[]; role: string; trait: string; location: string; attitude: string; metAt: string; heardAt: string };
type PlaceLike = { name: string; layoutDescription: string; parentName: string | null; visited: boolean; isCurrent: boolean };

function factsAbout(name: string, aliases: readonly string[], facts: readonly FactLike[], categories: FactCategory[]): FactLike[] {
  const keys = new Set([name, ...aliases].map(textKey).filter(Boolean));
  return facts.filter((fact) => categories.includes(fact.category) && keys.has(textKey(fact.subject)));
}

// Everyone the party has met or heard of, then every place it has been.
// A player's copy holds only who the table knows and the places reached,
// with what the party learned about each; the GM's copy holds the whole
// cast and map, with each one's role and mood, and marks who the party has
// not met or where it has not been.
export function peopleItems(
  t: T,
  input: { people: readonly PersonLike[]; places: readonly PlaceLike[]; facts: readonly FactLike[]; gmCopy: boolean; locale: string },
): ExportItem[] {
  const { gmCopy, locale } = input;
  const people = input.people.map((person): ExportItem => {
    const known = Boolean(person.metAt || person.heardAt);
    const firstSeen = person.metAt || person.heardAt;
    const meta = [
      known
        ? person.metAt
          ? t("Met {date}", { date: calendarDate(person.metAt, locale) })
          : t("Heard of {date}", { date: calendarDate(firstSeen, locale) })
        : t("The party has not met them"),
      ...(gmCopy && person.role ? [person.role] : []),
    ].filter(Boolean);
    const gmBody = gmCopy
      ? [person.trait, person.location ? t("Last placed at {place}.", { place: person.location }) : "", person.attitude ? t("Attitude toward the party: {attitude}.", { attitude: person.attitude }) : ""]
          .filter(Boolean)
          .join("\n")
      : "";
    const facts = factsAbout(person.name, person.aliases, input.facts, ["npc", "party", "promise"]);
    return {
      heading: person.name,
      meta: meta.join(" · "),
      ...(gmBody ? { body: gmBody } : {}),
      ...(facts.length ? { bullets: facts.map((fact) => factLine(t, fact, gmCopy)) } : {}),
      secret: gmCopy && !known,
    };
  });
  const places = input.places.map((place): ExportItem => {
    const facts = factsAbout(place.name, [], input.facts, ["location", "world"]);
    const meta = [
      place.parentName ? t("Part of {place}", { place: place.parentName }) : "",
      place.isCurrent ? t("The party is here now") : !place.visited ? t("The party has not been here") : "",
    ].filter(Boolean);
    return {
      heading: place.name,
      ...(meta.length ? { meta: meta.join(" · ") } : {}),
      ...(place.layoutDescription.trim() ? { body: place.layoutDescription.trim().slice(0, MAX_ITEM_BODY) } : {}),
      ...(facts.length ? { bullets: facts.map((fact) => factLine(t, fact, gmCopy)) } : {}),
      secret: gmCopy && !place.visited && !place.isCurrent,
    };
  });
  return [
    ...(people.length ? [{ level: 1 as const, heading: t("People") }, ...people] : []),
    ...(places.length ? [{ level: 1 as const, heading: t("Places") }, ...places] : []),
  ];
}

type LoreLike = { title: string; body: string; category: string; visibility: string; restricted?: boolean };

// Lore as the reader may read it: a player's copy without the secret
// passages, the GM's with them marked.
export function loreItems(t: T, entries: readonly LoreLike[], gmCopy: boolean): ExportItem[] {
  return entries.map((entry) => {
    const body = gmCopy ? markSecretFences(entry.body, t("Secret")) : stripSecretBlocks(entry.body);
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
