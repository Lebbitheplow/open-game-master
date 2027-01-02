import { heardOf, narratedPart, type PartyGroup, type SceneLine } from "@/lib/dm/party-split-logic";
import { staysBehind } from "@/lib/dm/parting-words";
import { spokenAside } from "@/lib/dm/spoken-aside";
import { containsPhrase, textKey, words as wordsOf } from "@/lib/language/text-logic";

// A split party coming back together, read from the players' own words (arc
// run 2026-12-26). A hero the record had elsewhere wrote "steps through the
// door into the bell chamber itself with the others at her back", then "is
// standing in the Bell Chamber right beside Tobin, Ilvane, Pip and Vesh", and
// the others wrote "go in after Grusha, all together". Nothing read any of
// it: only the storyteller's move_party to the exact place of the others
// ended a split, and it took five rounds and nine extra turns to get that
// call. A parting was read from the players' words; coming together is read
// from them too, and the server ends the split itself.
//
// Two reads, the first with no model:
//   - a hero elsewhere whose own waiting words name the place the scene is
//     at, or the place it moves to, has come there (comingTo);
//   - the reader is asked who is with whom now (rejoinReading), and its
//     answer is held to listed heroes of different groups and to words the
//     players wrote (parseRejoin).
// A wrong reading here puts the party together, which one move_party parts
// again; a split that should have ended costs every beat two turns.
//
// Pure. src/lib/dm/party-rejoin.ts reads the table and makes the moves.

type Named = { id: string; name: string };

// A line a player wrote for their character to act on: not table talk, and
// not words only said aloud (a shout toward the others names their place and
// goes nowhere).
const SAID_ALOUD = /^\s*["“”„«»‹「『]/u;
const acts = (line: SceneLine) => line.authorType === "player" && !line.content.startsWith("(ooc)") && !SAID_ALOUD.test(line.content);

// The lines of those elsewhere that still wait on an answer: written since
// the scene left their group.
export function waitingElsewhere<T extends SceneLine>(away: readonly PartyGroup[], history: readonly T[]): T[] {
  const heard = new Map(away.flatMap((group) => group.ids.map((id) => [id, heardOf(group, id)] as const)));
  return history.filter((line) => {
    const since = line.characterId ? heard.get(line.characterId) : undefined;
    return since !== undefined && acts(line) && line.seq > since;
  });
}

// Who of those elsewhere has, by their own waiting words, come to `place`:
// the words name it, outside anything said aloud, and are no question. A
// group already at that place is left to the move's own rule (whoever waits
// where the scene goes is in it again).
export function comingTo(away: readonly PartyGroup[], history: readonly SceneLine[], place: string): string[] {
  if (!textKey(place)) {
    return [];
  }
  const elsewhere = away.filter((group) => textKey(group.place) !== textKey(place));
  const ids = waitingElsewhere(elsewhere, history)
    .filter((line) => !ASKED.test(line.content) && containsPhrase(spokenAside(line.content), place))
    .flatMap((line) => line.characterId ?? []);
  return [...new Set(ids)];
}

const ASKED = /[?？]["'”’»)\]\s]*$/u;

// Whether a post's acts put its hero at the place: the place's whole name, or
// at an English table its last word after a word of being or going there ("by
// the Keel door" for The Salted Keel).
function placesAt(text: string, place: string, english: boolean): boolean {
  const acts = spokenAside(text);
  if (containsPhrase(acts, place)) {
    return true;
  }
  const last = wordsOf(place).at(-1) ?? "";
  return english && last.length >= 4 && ["at", "in", "into", "inside", "to", "by", "through"].some((word) => containsPhrase(acts, `${word} the ${last}`));
}

// Everybody of the groups one of whom has written that they are at `place`,
// but for whoever's own words stay where they are. The record had three heroes
// at a basin they had left together, and two of their posts sat and played in
// the tavern the scene was at (full epic run 2027-01-01): the third had only
// "taken a corner table", and her roll was refused as made elsewhere. The
// party stays together unless a hero's own words say otherwise.
export function groupsComingTo(away: readonly PartyGroup[], history: readonly SceneLine[], place: string, english: boolean): string[] {
  const elsewhere = textKey(place) ? away.filter((group) => textKey(group.place) !== textKey(place)) : [];
  return elsewhere.flatMap((group) => {
    const lines = waitingElsewhere([group], history).filter((line) => !ASKED.test(line.content));
    if (!lines.some((line) => placesAt(line.content, place, english))) {
      return [];
    }
    return group.ids.filter((id) => {
      const own = lines.filter((line) => line.characterId === id);
      return own.some((line) => placesAt(line.content, place, english)) || !english || !own.some((line) => staysBehind(spokenAside(line.content)));
    });
  });
}

export const REJOIN_PROMPT_START = "You read what the players at a tabletop RPG table just said, and tell whether characters who are apart come together";

const REJOIN_REPLY =
  'Reply with JSON only: {"who":[{"name":"a listed character","with":"a listed character of another group they are with now","quote":"the exact words from the players that say so"}]}. Nobody comes together: {"who":[]}.';

export type RejoinGroup = { place: string; members: readonly Named[] };

// What the reader is asked while the party is split: each group, where it
// is, and the words that wait on an answer.
export function rejoinReading(input: { groups: readonly RejoinGroup[]; words: readonly string[] }): { role: "system" | "user"; content: string }[] {
  const system = [
    `${REJOIN_PROMPT_START}. You never judge the story or the rules.`,
    "The party is split into groups, each at its own place. A character has come together with another group when the words say they go to where that group is, arrive there, walk or stand with its characters, or that everyone is together again.",
    "Nobody has come together when the words only speak of the others, call or send word to them, wait for them, or ask about or plan going to them. When the words do not say, nobody has.",
    REJOIN_REPLY,
  ].join("\n");
  const user = [
    ...input.groups.map((group, index) => `Group ${index + 1}${group.place ? `, at ${group.place}` : ""}: ${group.members.map((member) => member.name).join(", ")}`),
    `The players' words:\n${input.words.join("\n")}`,
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

// One hero the reply puts with a hero of another group.
export type Rejoined = { id: string; withId: string };

// The reader's answer, held: both names are listed heroes of different
// groups, and the quote is words the players wrote, as an act and not only a
// line said aloud, and no question. Anything else is dropped.
export function parseRejoin(reply: string, groups: readonly RejoinGroup[], words: string): Rejoined[] {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(reply.slice(start, end + 1));
  } catch {
    return [];
  }
  const who = parsed && typeof parsed === "object" ? (parsed as { who?: unknown }).who : null;
  if (!Array.isArray(who)) {
    return [];
  }
  const groupOf = (name: unknown) => {
    const at = typeof name === "string" ? groups.findIndex((group) => group.members.some((member) => textKey(member.name) === textKey(name))) : -1;
    const member = at < 0 ? undefined : groups[at].members.find((entry) => textKey(entry.name) === textKey(name as string));
    return member ? { at, id: member.id } : null;
  };
  // The name a line calls a hero by: the whole of it, or its first word when
  // no other listed hero's begins the same ("Tobin" for Tobin Brackenhelm).
  const everyone = groups.flatMap((group) => group.members);
  const firstWord = (name: string) => textKey(wordsOf(name)[0] ?? "");
  const calls = (quote: string, member: Named) => {
    const first = firstWord(member.name);
    const alone = everyone.filter((other) => firstWord(other.name) === first).length === 1;
    return containsPhrase(quote, member.name) || (alone && first.length >= 3 && containsPhrase(quote, wordsOf(member.name)[0]));
  };
  const said = textKey(words);
  const acted = textKey(spokenAside(words));
  const found: Rejoined[] = [];
  const keep = (id: string, withId: string) => {
    if (!found.some((kept) => kept.id === id)) {
      found.push({ id, withId });
    }
  };
  for (const entry of who) {
    const { name, with: other, quote } = (entry ?? {}) as { name?: unknown; with?: unknown; quote?: unknown };
    const one = groupOf(name);
    // With two groups, whoever is not of one's own is of the other, however
    // the reply named them ("the others").
    const two = groupOf(other) ?? (one && groups.length === 2 && groups[1 - one.at].members[0] ? { at: 1 - one.at, id: groups[1 - one.at].members[0].id } : null);
    if (!one || !two || one.at === two.at || typeof quote !== "string" || ASKED.test(quote)) {
      continue;
    }
    if (textKey(quote).length < 3 || !said.includes(textKey(quote)) || !narratedPart(quote, acted)) {
      continue;
    }
    keep(one.id, two.id);
    // One line often speaks for several: "Tobin, Ilvane and Pip go in after
    // Grusha" is held for each of their own group it names.
    for (const member of groups[one.at].members) {
      if (member.id !== one.id && calls(quote, member)) {
        keep(member.id, two.id);
      }
    }
  }
  return found;
}

// What the two reads come to, for a scene with `here` in it and `away`
// elsewhere:
//   - `join`: those elsewhere who come into the scene (their words name its
//     place, or the reader has them with someone in it);
//   - `goTo`: the place the scene goes to instead, when everyone in it is
//     with one group elsewhere and nobody comes the other way.
export function rejoinPlan(input: { here: readonly string[]; away: readonly PartyGroup[]; named: readonly string[]; read: readonly Rejoined[] }): { join: string[]; goTo: string | null } {
  const present = new Set(input.here);
  const groupOf = (id: string) => input.away.find((group) => group.ids.includes(id));
  const join = new Set(input.named.filter((id) => groupOf(id)));
  for (const entry of input.read) {
    if (groupOf(entry.id) && present.has(entry.withId)) {
      join.add(entry.id);
    }
  }
  if (join.size) {
    return { join: [...join], goTo: null };
  }
  // Everyone the scene is with says they are with the same group elsewhere.
  const targets = input.here.map((id) => {
    const entry = input.read.find((read) => read.id === id);
    return entry ? (groupOf(entry.withId)?.place ?? null) : null;
  });
  const [first] = targets;
  return { join: [], goTo: input.here.length && first && targets.every((place) => place === first) ? first : null };
}
