import { GOES, goneAfter, leftBehind, saidToStay, staysAlong, type PostLine } from "@/lib/dm/parting-words";
import { SPOKEN_SPAN, spokenAside } from "@/lib/dm/spoken-aside";
import { LIST_REF, SINGLE_REF } from "@/lib/dm/arg-coerce";
import { containsPhrase, textKey, words as wordsOf } from "@/lib/language/text-logic";

// The party split up, kept as a state (issue 951). A table split up and the
// GM folded both groups into one passage: nothing said who stood where once
// the move_party that split them had answered, so the next turn read every
// player's line as one scene. Here is what is kept and what follows from it:
//
//   - the scene is at one place and follows one group. Everyone else is in a
//     group "away", at the place the scene left them;
//   - a turn answers the lines of those in the scene. A line from someone away
//     waits (`heard`), and the scene cuts to them once those it is with have
//     had their reply: one passage a group, the way a GM cuts between rooms;
//   - going where others wait joins them, and the split is over when nobody
//     is away.
//
// Pure: the moves, the lines a turn reads, what is said about it and what a
// call may reach, so scripts/test-party-split.mjs reads every rule with no
// database. src/lib/dm/party-split.ts does the reads and writes.

export type PartyGroup = {
  // Where they are, by the name the place is on record under.
  place: string;
  // Character ids. A creature a spell made is not listed: it is where its
  // maker is (fight-away-logic.ts withFollowers).
  ids: string[];
  // The newest line of the transcript the scene had answered when it left
  // them. A move of theirs after it waits for the scene to come back.
  heard: number;
  // The clock's instant, in minutes, when the scene left them.
  left: number;
  // The newest line of each that the reply which left them had already played
  // out (split-told.ts), by id. Absent while there is none.
  told?: Record<string, number>;
};

// The newest line of one of them that has had its answer.
export function heardOf(group: PartyGroup, id: string): number {
  return Math.max(group.heard, group.told?.[id] ?? 0);
}

function normalizeTold(raw: unknown, ids: readonly string[]): Pick<PartyGroup, "told"> {
  const told = Object.fromEntries(Object.entries(raw && typeof raw === "object" ? raw : {}).flatMap(([id, seq]) => (ids.includes(id) && whole(seq) ? [[id, whole(seq)]] : [])));
  return Object.keys(told).length ? { told } : {};
}

// The last time the scene took in someone from elsewhere.
export type PartyCut = {
  // The seq of the table's note that said so.
  at: number;
  // Who came in, each with their group's `heard`: their moves between it and
  // the note are what the next reply answers.
  from: Record<string, number>;
  // How long the scene had been away from them, in minutes, and the clock's
  // instant at the cut: a rest they took in that time passes no more of it.
  behind: number;
  clock: number;
};

// Where the scene's own walked from, the last time they walked, and the
// newest line of the transcript then: for a move_party that only afterwards
// says who made that walk (moveGroups `back`).
export type PartyCame = { from: string; at: number };

export const MAX_PARTY_GROUPS = 8;
const PLACE_MAX = 80;

const whole = (value: unknown): number => {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && number > 0 ? number : 0;
};

export function normalizeAway(raw: unknown): PartyGroup[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const groups: PartyGroup[] = [];
  for (const entry of raw as Array<Record<string, unknown>>) {
    if (!entry || typeof entry !== "object" || !Array.isArray(entry.ids)) {
      continue;
    }
    // Nobody is in two places.
    const ids = [...new Set((entry.ids as unknown[]).map((id) => String(id)))].filter((id) => id && !seen.has(id)).slice(0, 12);
    ids.forEach((id) => seen.add(id));
    if (ids.length) {
      groups.push({ place: String(entry.place ?? "").trim().slice(0, PLACE_MAX), ids, heard: whole(entry.heard), left: whole(entry.left), ...normalizeTold(entry.told, ids) });
    }
  }
  return groups.slice(0, MAX_PARTY_GROUPS);
}

export function normalizeCut(raw: unknown): PartyCut | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const from: Record<string, number> = {};
  if (record.from && typeof record.from === "object") {
    for (const [id, heard] of Object.entries(record.from as Record<string, unknown>).slice(0, 12)) {
      from[id] = whole(heard);
    }
  }
  const at = whole(record.at);
  return at ? { at, from, behind: whole(record.behind), clock: whole(record.clock) } : null;
}

export function normalizeCame(raw: unknown): PartyCame | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const from = String(record.from ?? "").trim().slice(0, PLACE_MAX);
  return from ? { from, at: whole(record.at) } : null;
}

type Follower = { id: string; summon?: { casterId: string } | null };

// Everyone away: those listed, and what their spells made.
export function awayIdsOf(away: readonly PartyGroup[], sheets: readonly Follower[] = []): Set<string> {
  const ids = new Set(away.flatMap((group) => group.ids));
  for (const sheet of sheets) {
    if (sheet.summon && ids.has(sheet.summon.casterId)) {
      ids.add(sheet.id);
    }
  }
  return ids;
}

// The sheets in the scene. Unchanged, and the same array, while nobody is away.
export function inScene<T extends Follower>(away: readonly PartyGroup[], sheets: T[]): T[] {
  if (!away.length) {
    return sheets;
  }
  const gone = awayIdsOf(away, sheets);
  return sheets.filter((sheet) => !gone.has(sheet.id));
}

// Where someone away is, or null for someone in the scene.
export function placeAway(away: readonly PartyGroup[], id: string, sheets: readonly Follower[] = []): string | null {
  const maker = sheets.find((sheet) => sheet.id === id)?.summon?.casterId;
  const group = away.find((entry) => entry.ids.includes(id) || (maker !== undefined && entry.ids.includes(maker)));
  return group ? group.place : null;
}

// The groups with only the party as it stands in them: someone dead, benched
// or gone from the table holds no place.
export function settleAway(away: readonly PartyGroup[], members: readonly string[]): PartyGroup[] {
  const party = new Set(members);
  return away.map((group) => ({ ...group, ids: group.ids.filter((id) => party.has(id)) })).filter((group) => group.ids.length);
}

const samePlace = (one: string, other: string) => Boolean(one) && textKey(one) === textKey(other);

export type MoveInput = {
  away: readonly PartyGroup[];
  // The party in play, by id, with no summoned creature in it.
  members: readonly string[];
  // Where the scene is, "" before the party ever set out.
  from: string;
  to: string;
  // Who the call named, as ids; null or empty for everyone in the scene.
  named: readonly string[] | null;
  // The newest line the scene has answered, and the clock, for those left.
  // `heard` is the GM's last reply: whoever is left behind by those who walk
  // on is still owed an answer to what they have said since. `heardHere` is
  // every line the reply being written has read, for a cut: the group the
  // scene leaves was the one that reply answers.
  heard: number;
  heardHere?: number;
  now: number;
  // Where the scene's own walked here from, when they have only just come:
  // a move that names some of them with the place they already stand at
  // says that only those came, and the rest are still back there. A small
  // model moves the party first and says who went when asked.
  back?: string;
  // Those elsewhere whose own words, still waiting on an answer, name the
  // place this move goes to (comingTo): they have gone there too, and arrive
  // with the scene.
  coming?: readonly string[];
};

export type MoveOutcome = {
  away: PartyGroup[];
  // Who made the move.
  went: string[];
  // Who it left behind, and where: the place the scene was at, or the one
  // it had just come from when the move only says who came.
  stayed: string[];
  stayedAt: string;
  // Who came into the scene from elsewhere: named from a group away, or
  // waiting where the scene went. Each with their group's `heard`.
  arrived: Record<string, number>;
  // Whether anyone the scene was with is still in it. False on a cut: the
  // scene left one group for another and nobody walked from here to there.
  followed: boolean;
  // The places nobody of the party is left at, for who travels with it.
  emptied: string[];
  // Where those who came from elsewhere set out from, when it is one place.
  origin: string | null;
  // How long the scene had been away from those it is with now; 0 while
  // anyone it was with is still in it.
  behind: number;
  // Whether the party was split before the move, and is after it.
  wasSplit: boolean;
  split: boolean;
};

// One move_party, read against who is where. No names means those in the
// scene go, so a room-to-room move while split moves only them; naming
// someone away brings them into the scene (a cut, when nobody here goes with
// them); and whoever waits at the place the scene goes to is in it again.
export function moveGroups(input: MoveInput): MoveOutcome {
  const before = settleAway(input.away, input.members);
  const gone = new Set(before.flatMap((group) => group.ids));
  const present = input.members.filter((id) => !gone.has(id));
  const named = (input.named ?? []).filter((id) => input.members.includes(id));
  const going = named.length ? [...new Set(named)] : present;
  const goes = new Set(going);
  const comes = new Set(input.coming ?? []);
  const stays = samePlace(input.to, input.from);
  // Naming some of those here, with the place they stand at, right after
  // they came: only those came.
  const back = input.back ?? "";
  const onlyThese = stays && Boolean(back) && !samePlace(back, input.to) && named.length > 0 && named.length < present.length && named.every((id) => present.includes(id));
  // Otherwise, going where the scene already is moves nobody who is in it.
  const stayed = stays && !onlyThese ? [] : present.filter((id) => !goes.has(id));
  const kept = stays && !onlyThese ? present : present.filter((id) => goes.has(id));
  const stayedAt = onlyThese ? back : input.from;

  const arrived: Record<string, number> = {};
  const lefts: number[] = [];
  const origins = new Set<string>();
  const emptied: string[] = [];
  const after: PartyGroup[] = [];
  for (const group of before) {
    const waiting = samePlace(group.place, input.to);
    const out = waiting ? group.ids : group.ids.filter((id) => goes.has(id) || comes.has(id));
    if (out.length) {
      out.forEach((id) => (arrived[id] = heardOf(group, id)));
      lefts.push(group.left);
      if (!waiting) {
        origins.add(group.place);
      }
    }
    const rest = group.ids.filter((id) => !out.includes(id));
    if (rest.length) {
      after.push({ ...group, ids: rest });
    } else if (!waiting) {
      emptied.push(group.place);
    }
  }
  if (stayed.length) {
    const there = after.find((group) => samePlace(group.place, stayedAt));
    if (there) {
      there.ids = [...there.ids, ...stayed];
    } else {
      after.push({ place: stayedAt, ids: stayed, heard: kept.length ? input.heard : (input.heardHere ?? input.heard), left: input.now });
    }
  } else if (!stays && kept.length) {
    emptied.push(input.from);
  }
  const came = Object.keys(arrived).length > 0;
  return {
    away: after.slice(0, MAX_PARTY_GROUPS),
    went: going,
    stayed,
    stayedAt,
    arrived,
    followed: kept.length > 0,
    emptied: emptied.filter(Boolean),
    origin: !kept.length && origins.size === 1 ? [...origins][0] : null,
    behind: came && !kept.length ? Math.max(0, input.now - Math.max(...lefts)) : 0,
    wasSplit: before.length > 0,
    split: after.length > 0,
  };
}

// Some of the party put where they really are, while the scene stays where it
// is (place-correction.ts): those `who` names leave the group, or the scene,
// the record had them in for the one at `to`. Nobody has walked, so what each
// of them is still owed an answer to is kept: `heard` is the scene's, for
// whoever the record had in it, or `owed` for one the scene has only just taken
// in, whose moves made elsewhere no reply has answered (cutOwed). `emptied` is
// the places that leaves nobody at, for who travels with them.
export function regroup(input: { away: readonly PartyGroup[]; members: readonly string[]; who: readonly string[]; to: string; heard: number; now: number; owed?: Readonly<Record<string, number>> }): { away: PartyGroup[]; emptied: string[] } {
  const before = settleAway(input.away, input.members);
  const there = before.find((group) => samePlace(group.place, input.to));
  const moved = input.who.filter((id) => input.members.includes(id) && !there?.ids.includes(id));
  if (!moved.length) {
    return { away: before, emptied: [] };
  }
  const answered = new Map<string, number>((there?.ids ?? []).map((id) => [id, heardOf(there!, id)]));
  const lefts = there ? [there.left] : [];
  const after: PartyGroup[] = [];
  const emptied: string[] = [];
  for (const group of before) {
    if (group === there) {
      continue;
    }
    const out = group.ids.filter((id) => moved.includes(id));
    out.forEach((id) => answered.set(id, heardOf(group, id)));
    if (out.length) {
      lefts.push(group.left);
    }
    const ids = group.ids.filter((id) => !out.includes(id));
    if (ids.length) {
      after.push({ ...group, ids });
    } else {
      emptied.push(group.place);
    }
  }
  for (const id of moved) {
    if (!answered.has(id)) {
      answered.set(id, input.owed?.[id] ?? input.heard);
      lefts.push(input.now);
    }
  }
  const heard = Math.min(...answered.values());
  const told = Object.fromEntries([...answered].filter(([, seq]) => seq > heard));
  after.push({ place: there?.place ?? input.to, ids: [...answered.keys()], heard, left: Math.max(...lefts), ...(Object.keys(told).length ? { told } : {}) });
  return { away: after.slice(0, MAX_PARTY_GROUPS), emptied: emptied.filter(Boolean) };
}

// ---- the lines a turn reads ----

export type SceneLine = { seq: number; authorType: string; characterId?: string | null; content: string };

// A move, as against table talk: a question put out of character is answered
// wherever the scene is.
const isMove = (line: SceneLine) => line.authorType === "player" && !line.content.startsWith("(ooc)");

// Whether the cut's own moves still wait: no reply has come since its note.
export function cutLive(history: readonly SceneLine[], cut: PartyCut | null): cut is PartyCut {
  return Boolean(cut) && !history.some((line) => line.authorType === "dm" && line.seq > (cut as PartyCut).at);
}

// Those the scene has just taken in whose moves made elsewhere still wait on a
// reply, each with what they had been answered. A second change before that
// reply (somebody else brought in, one of them put elsewhere again) keeps it:
// the newer cut, or the group they went to, forgot the moves and nobody ever
// answered them.
export function cutOwed(history: readonly SceneLine[], cut: PartyCut | null): Record<string, number> {
  return cutLive(history, cut) ? cut.from : {};
}

// The transcript as the turn at this scene reads it. A move by someone away,
// made since the scene left them, is `held`: it is nobody's to answer here.
// The moves of those the scene has just cut to, made while it was elsewhere,
// are read after the note that told the cut, so they are the newest lines and
// every reader of "what is new since the GM spoke" finds them there.
export function sceneLines<T extends SceneLine>(history: readonly T[], away: readonly PartyGroup[], cut: PartyCut | null): { lines: T[]; held: T[] } {
  const heard = new Map(away.flatMap((group) => group.ids.map((id) => [id, heardOf(group, id)] as const)));
  const held: T[] = [];
  const rest: T[] = [];
  for (const line of history) {
    const since = line.characterId ? heard.get(line.characterId) : undefined;
    (since !== undefined && isMove(line) && line.seq > since ? held : rest).push(line);
  }
  if (!cutLive(rest, cut)) {
    return { lines: rest, held };
  }
  const owed = (line: T) => {
    const since = line.characterId ? cut.from[line.characterId] : undefined;
    return since !== undefined && isMove(line) && line.seq > since && line.seq < cut.at;
  };
  const moved = rest.filter(owed);
  if (!moved.length) {
    return { lines: rest, held };
  }
  const others = rest.filter((line) => !owed(line));
  const at = others.findIndex((line) => line.seq > cut.at);
  const split = at < 0 ? others.length : at;
  return { lines: [...others.slice(0, split), ...moved, ...others.slice(split)], held };
}

// The moves the scene's own have made that no reply has answered.
export function unanswered<T extends SceneLine>(lines: readonly T[]): T[] {
  let from = 0;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index].authorType === "dm") {
      from = index + 1;
      break;
    }
  }
  return lines.slice(from).filter(isMove);
}

// The group the scene cuts to before the next reply, or null to stay. A fight
// keeps the scene where it is: it has the floor until it ends. Otherwise the
// group whose move has waited longest is next, once those the scene is with
// have nothing waiting, or at once when that move has already sat through a
// reply of theirs: a table that keeps one room talking does not starve the
// other. A scene nobody of the party is left in (they fell, or left the
// table) goes to whoever is.
export function cutDue<T extends SceneLine>(
  history: readonly T[],
  away: readonly PartyGroup[],
  cut: PartyCut | null,
  table: { fight: boolean; present: number },
): PartyGroup | null {
  if (!away.length || table.fight) {
    return null;
  }
  if (table.present === 0) {
    return away[0];
  }
  const { lines, held } = sceneLines(history, away, cut);
  if (!held.length) {
    return null;
  }
  const first = held.reduce((oldest, line) => (line.seq < oldest.seq ? line : oldest));
  const replied = [...lines].reverse().find((line) => line.authorType === "dm")?.seq ?? 0;
  if (unanswered(lines).length && first.seq > replied) {
    return null;
  }
  return away.find((group) => group.ids.includes(first.characterId ?? "")) ?? null;
}

// ---- what is said ----

type Named = { id: string; name: string };

export function nameList(names: readonly string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "");
}

const namesOf = (ids: readonly string[], roster: readonly Named[]) => ids.flatMap((id) => roster.find((sheet) => sheet.id === id)?.name ?? []);

// The line the table reads, or "" when the move changed nothing about who is
// where. Said by the server, so every table sees the cut the same way and the
// transcript the model reads later has the seam in it.
export function tableLine(outcome: MoveOutcome, to: string, from: string, here: readonly string[], roster: readonly Named[]): string {
  const stayed = namesOf(outcome.stayed, roster);
  const arrived = namesOf(Object.keys(outcome.arrived), roster);
  const present = namesOf(here, roster);
  if (!outcome.split) {
    return outcome.wasSplit ? `The party is together again at ${to}.` : "";
  }
  if (arrived.length && !outcome.followed) {
    return `Meanwhile, at ${to}: ${nameList(present)}.`;
  }
  if (arrived.length) {
    return `${nameList(arrived)} ${arrived.length === 1 ? "joins" : "join"} the others at ${to}.`;
  }
  if (stayed.length) {
    const went = namesOf(outcome.went, roster);
    return `The party splits up: ${nameList(went)} ${went.length === 1 ? "goes" : "go"} to ${to}, and ${nameList(stayed)} ${stayed.length === 1 ? "stays" : "stay"}${from ? ` at ${from}` : " behind"}.`;
  }
  return "";
}

// The line that says the record was wrong about where some of them are, which
// is no move: "the party" when it is about all of them. `from` is where the
// record had them, "" when that was several places or none.
export function correctionLine(who: readonly string[] | null, to: string, from: string): string {
  const subject = who ? `${nameList(who)} ${who.length === 1 ? "is" : "are"}` : "the party is";
  return `Correction: ${subject} at ${to}${from ? `, not at ${from}` : ""}.`;
}

// One of those lines read back: who the party was made up of on each side of
// it, and where. The transcript keeps every line for good, while the events
// behind a move are pruned (src/lib/ops/retention.ts), so it is the one
// lasting record of when the party was apart.
export type SplitLine =
  | { kind: "split"; went: string[]; to: string; stayed: string[]; from: string }
  | { kind: "scene"; here: string[]; to: string }
  | { kind: "joined"; arrived: string[]; to: string }
  | { kind: "together"; to: string }
  | { kind: "corrected"; who: string[]; to: string };

// What a line tableLine or correctionLine wrote says, or null for any other line. A line that
// names somebody the roster does not know reads as null: half a split would
// put the party in the wrong places. The longest name is tried first, so
// "Mira" does not take the front of "Mira Vale", and a name that holds " and "
// is still one name.
export function readTableLine(line: string, roster: readonly Named[]): SplitLine | null {
  const byName = new Map(roster.map((sheet) => [sheet.name, sheet.id]));
  const name = [...byName.keys()]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((entry) => entry.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  const list = `((?:${name})(?:, (?:${name}))*(?: and (?:${name}))?)`;
  const idsIn = (names: string) => (names.match(new RegExp(name, "g")) ?? []).flatMap((entry) => byName.get(entry) ?? []);
  const read = (pattern: string) => new RegExp(`^${pattern}\\.$`).exec(line);

  const together = read("The party is together again at (.+)");
  if (together) {
    return { kind: "together", to: together[1] };
  }
  if (!name) {
    return null;
  }
  const split = read(`The party splits up: ${list} go(?:es)? to (.+), and ${list} stays?(?: behind| at (.+))`);
  if (split) {
    return { kind: "split", went: idsIn(split[1]), to: split[2], stayed: idsIn(split[3]), from: split[4] ?? "" };
  }
  const scene = read(`Meanwhile, at (.+): ${list}`);
  if (scene) {
    return { kind: "scene", here: idsIn(scene[2]), to: scene[1] };
  }
  const corrected = read(`Correction: ${list} (?:is|are) at (.+?)(?:, not at (.+))?`);
  if (corrected) {
    return { kind: "corrected", who: idsIn(corrected[1]), to: corrected[2] };
  }
  const joined = read(`${list} joins? the others at (.+)`);
  return joined ? { kind: "joined", arrived: idsIn(joined[1]), to: joined[2] } : null;
}

const elsewhere = (away: readonly PartyGroup[], roster: readonly Named[]) =>
  away.map((group) => `${nameList(namesOf(group.ids, roster))}${group.place ? ` at ${group.place}` : ""}`).join("; ");

// What the storyteller is told in move_party's result. "" when the whole
// party moved together and still is.
export function moveNote(outcome: MoveOutcome, to: string, here: readonly string[], roster: readonly Named[], waiting: readonly string[] = []): string {
  const stayed = namesOf(outcome.stayed, roster);
  const arrived = namesOf(Object.keys(outcome.arrived), roster);
  // The lines of those the scene has just taken in are handed over here and
  // nowhere else (party-split.ts settlePartyMove). A move that ended the split
  // left them out, so the reply told the arrival and nothing more: a door
  // check, a search and a watch got no word and no roll (arc run 2026-12-26).
  const owed = waiting.length ? `Waiting on an answer here: ${waiting.join(" ")}` : "";
  if (!outcome.split) {
    return outcome.wasSplit ? [`The party is back together at ${to}: everyone is in this scene again.`, owed].filter(Boolean).join(" ") : "";
  }
  const head = arrived.length
    ? outcome.followed
      ? `${nameList(arrived)} ${arrived.length === 1 ? "is" : "are"} in this scene now, at ${to}.`
      : `The scene has cut to ${to}, with ${nameList(namesOf(here, roster))}.`
    : stayed.length
      ? `The party has split up: ${nameList(namesOf(outcome.went, roster))} went to ${to}, and ${nameList(stayed)} stayed behind. The scene follows those who went.`
      : "";
  return [
    head,
    `Elsewhere now: ${elsewhere(outcome.away, roster)}. Narrate only this scene; the scene cuts to the others by itself when they act, and going where they are joins them.`,
    // Not on the move that has just parted them on purpose.
    stayed.length ? "" : gatherCall(to),
    owed,
  ]
    .filter(Boolean)
    .join(" ");
}

// The word that names the whole party in play in move_party's characterIds
// (party-split.ts planPartyMove): one short call ends a split from any scene,
// and a small model has no four ids to copy.
export const EVERYONE = "everyone";

// Whether a ref in a call's list of characters is that word, for the door
// every call's arguments pass (turn-tools.ts modelCallArguments), which
// refuses a ref that names nobody.
export function namesEveryone(tool: string, key: string, ref: string): boolean {
  return tool === "move_party" && key === "characterIds" && textKey(ref) === EVERYONE;
}

// The one call that ends a split, said wherever a split is told. A GM that
// agreed out of character to put a mistaken split right called
// update_location instead, and the split stood for two more rounds: "going
// where the others are joins them" named no call (arc run 2026-12-26).
function gatherCall(place: string): string {
  return `One call ends the split, also when it was a mistake: move_party with name "${place}" and characterIds ["${EVERYONE}"].`;
}

function span(minutes: number): string {
  if (minutes >= 2 * 1440) {
    return `${Math.round(minutes / 1440)} days`;
  }
  return minutes >= 120 ? `${Math.round(minutes / 60)} hours` : "an hour";
}

// GAME STATE's own lines while the party is split: who the scene is with and
// who is not in it. In the part of the state that is read each turn, since it
// changes with every cut. `behind` is how long the scene was away from those
// it has just come to, when that is an hour or more.
export function splitStateBlock(input: { here: readonly string[]; place: string; away: readonly PartyGroup[]; roster: readonly Named[]; behind?: number }): string {
  if (!input.away.length) {
    return "";
  }
  const present = nameList(namesOf(input.here, input.roster));
  return [
    `The party is split up. In this scene${input.place ? `, at ${input.place}` : ""}: ${present}. Elsewhere: ${elsewhere(input.away, input.roster)}.`,
    "Only those in this scene see, hear, speak or act in it, and a call reaches only them. Never narrate what the others do: the scene cuts to them by itself when they act.",
    "move_party moves those in this scene (characterIds when only some of them go); going where the others are joins them.",
    input.place ? gatherCall(input.place) : "",
    input.behind && input.behind >= 60
      ? `The scene was away from ${present} for ${span(input.behind)}: say briefly how they spent it. A rest they took in that time passes no more of it.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
}

// ---- what a call may reach ----

// The calls that are bookkeeping, or the split's own doing, and so name
// someone who is not in the scene without reaching into another place: the
// move itself, a fight's own list of who is not at it, shares of a reward,
// the sheet, a private word, a question to a player, the record.
export const SCENE_FREE_TOOLS: ReadonlySet<string> = new Set([
  "move_party",
  "start_encounter",
  "party_award",
  "award_xp",
  "modify_gold",
  "update_sheet",
  "learn_spell",
  "send_whisper",
  "request_player_input",
  "record_event",
  "generate_image",
  "set_lifestyle",
  "dismiss_companion",
  "relationship_end",
  "relationship_scheme",
]);

// Every character a call names: its own fields, and those of the entries it
// lists (a heal's targets, a rest's spends).
function characterRefs(args: Record<string, unknown>): string[] {
  const refs: string[] = [];
  const read = (record: Record<string, unknown>, nested: boolean) => {
    for (const [key, value] of Object.entries(record)) {
      if (SINGLE_REF.test(key) && typeof value === "string") {
        refs.push(value);
      } else if (LIST_REF.test(key) && Array.isArray(value)) {
        refs.push(...value.filter((entry): entry is string => typeof entry === "string"));
      } else if (!nested && Array.isArray(value)) {
        for (const entry of value) {
          if (entry && typeof entry === "object" && !Array.isArray(entry)) {
            read(entry as Record<string, unknown>, true);
          }
        }
      }
    }
  };
  read(args, false);
  return refs;
}

// A call that names someone who is not in the scene, refused with the way
// through. While the party is split a call for Bram at the docks, sent from a
// scene at the mill, rolled his check, spent his slot or healed him there: the
// engine keeps one place and would have no reason to say no. `away` is who is
// elsewhere and where; a fight's own absentees are left to the fight's rule
// (fight-away-logic.ts), which the caller leaves out of the list.
export function sceneRefusal(name: string, args: Record<string, unknown>, away: ReadonlyArray<Named & { place: string }>, here: string): string | null {
  if (!away.length || SCENE_FREE_TOOLS.has(name)) {
    return null;
  }
  const named = [...new Set(characterRefs(args))].flatMap((ref) => away.find((sheet) => sheet.id === ref || textKey(sheet.name) === textKey(ref)) ?? []);
  const gone = [...new Map(named.map((sheet) => [sheet.id, sheet])).values()];
  if (!gone.length) {
    return null;
  }
  const where = [...new Set(gone.map((sheet) => sheet.place).filter(Boolean))];
  const ids = gone.map((sheet) => sheet.id).join(", ");
  const place = where.length === 1 ? where[0] : "";
  return [
    `${nameList(gone.map((sheet) => sheet.name))} ${gone.length === 1 ? "is" : "are"} not in this scene${place ? `: the party is split up, and they are at ${place}` : ": the party is split up"}.`,
    "A call reaches only who is in the scene.",
    place
      ? `If the story has turned to them, cut the scene first with move_party (name "${place}", characterIds ${ids})${here ? `; if they have come here, move_party with name "${here}" and the same characterIds; if the whole party is here together, move_party with name "${here}" and characterIds ["${EVERYONE}"]` : ""}.`
      : `If the story has turned to them or they have come here, call move_party first with the place and characterIds ${ids}.`,
    "Nothing was rolled or spent.",
  ].join(" ");
}

// ---- the party parting, read from the players' own words ----

// A small narrator does not say who goes. Of twelve plays on a 20B model in
// which one character slipped off alone, it named who went once, and in four
// it called no move_party at all: the rule was in the tool's description and
// then in the tool's result, and it moved "the party" all the same. So the
// players' own words are read once as the turn opens, by the utility model:
// who goes which way, and where. The storyteller is told
// before it writes, its move_party of "everyone" is read as a move of those
// who go, and a turn that still records nothing is put right by the server.
// Nobody is left behind on a guess: each name comes with the words that say
// so (parseParting).
export const PARTING_PROMPT_START = "You read what the players at a tabletop RPG table just said, and tell whether the party parts ways";

// What a read found, kept on the party record for the turn it was read for:
// who does not go with the ones the story follows, where those go ("" when
// the words name no place), and the newest line it read.
export type PartyParting = { ids: string[]; to: string; at: number };

export function normalizeParting(raw: unknown): PartyParting | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const ids = Array.isArray(record.ids) ? [...new Set((record.ids as unknown[]).map((id) => String(id)))].filter(Boolean).slice(0, 12) : [];
  return ids.length ? { ids, to: String(record.to ?? "").trim().slice(0, PLACE_MAX), at: whole(record.at) } : null;
}

// What the read is asked for: every character the words place, each with the
// way they go, where to, whether that is within call of the others, and the
// words that say so; and whether anyone really sets off. It used to be asked
// only who stays, with one place for "the others", and on a 20B local reader
// that shape lost three kinds of turn:
//   - "I scout ahead. Kara, wait here with Sera." kept only Kara back, every
//     time: Sera's place is said in Kara's line, and one list of stayers with
//     one quote each had no room for it;
//   - two players each off on an errand of their own were read as nobody
//     parting, every time: nobody "stays";
//   - a plan ("Should Vex scout ahead while we wait?"), a suggestion and an
//     order nobody took up were read as done, most times.
// Measured on 35 passages in English, German and Spanish, 10 readings each
// (2026-12-12), the old shape read 293 of 350 right: it parted a party that
// had not parted 27 times, missed a parting 10 times and kept the wrong ones
// back 20 times. Asked per character, with `done` beside it, the same reader
// read 346 right and parted nobody who had not left. The readings were taken
// in one shuffled order: a local server that keeps what it read answers the
// same prompt alike when it is asked back to back, and a passage on the
// edge then scores 8 of 8 in one batch and 4 of 8 in the next.
//
// `near`: a rogue who said "I go to the office and go through the desk" was
// read as leaving the two who stood in that office: the party was recorded as
// split, each half was answered in a turn of its own for three beats, and a
// ledger was read out twice with different entries (live table of
// 2026-12-12). Asked as a field of its own, the reader keeps that party
// together and still parts a scout sent to a camp down the road; told the
// same as a rule in prose, or shown the GM's last passage, it parted a look
// into the kitchen and a watch at a chapel door that it had left alone
// before. Its wording is the one of five that read every passage on the edge
// right, 156 of 156: with no parts of a building named, a stable yard behind
// the inn read as away six times in eight; with them named and "away" left
// loose, a smithy across the square read as near one time in four; and said
// as "they do not leave" or as a field "leaves", the yard and a roof parted
// the party again.
const PARTING_REPLY =
  'Reply with JSON only: {"who":[{"name":"a listed character","way":0,"to":"where they go, in a few words; empty when they stay","near":true or false,"quote":"the exact words from the players that place them"}],"done":true or false}. When they part, who holds every listed character the words place, each once: way is 0 for one who stays where they are, 1 for one who leaves with the first to go, 2 for one who leaves for a different place again. near is true when the place they go to is part of the building or camp the others are in (another room or floor of it, its doorway, roof, steps or yard), where they can still see or hear one another; false when they leave it for anywhere else, however close: the next building, across the street or square, down the road. done is true when someone really sets off this turn; false when the words only ask about, plan or suggest it and nobody has yet acted on it. Nobody parts: {"who":[],"done":false}.';

export function partingReading(input: { party: readonly string[]; place: string; words: readonly string[] }): { role: "system" | "user"; content: string }[] {
  const system = [
    `${PARTING_PROMPT_START}. You never judge the story or the rules.`,
    "The party parts when some of the listed characters go to another place and others do not go with them: they stay behind, wait, keep watch where they are, are left or sent elsewhere, or go a different way.",
    "Nobody parts when everyone goes together, when nobody leaves the place, or when someone only does something else in the same place. A character nobody says anything about goes with the others. When in doubt, nobody parts.",
    PARTING_REPLY,
  ].join("\n");
  const user = [`The party: ${input.party.join(", ")}`, input.place ? `They are at: ${input.place}` : "", `The players' words:\n${input.words.join("\n")}`].filter(Boolean).join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

// Words that end as a question: what is asked has not been done. The mark is
// the same in every language the tables write in (the Greek one is ";",
// which ends too much else to read).
const ASKED = /[?？]["'”’»)\]\s]*$/u;

// ---- what a reading is held to (arc run 2026-12-26) ----
//
// A full campaign on a 35B local reader parted the party four times, and all
// four were wrong: "Grusha plants herself in front of the door" (to "through
// the door", words nobody wrote), "Boat's here. Let's go home" (a line said
// to everyone), "Vesh. The chapel door. Take us." beside one who "takes the
// lead", and one who holds a door and "hisses for Grusha to wait for them".
// The first cost five rounds and nine extra turns before the party stood
// together again on the record. So a reading parts nobody unless a hero
// plainly goes somewhere the others do not: an act and not a line spoken, to
// a place the players named. Whatever is unsure keeps the party together.
//
// The two lists below and the words of parting-words.ts are English, read only
// at an English table and only to hold a parting back: every other table is
// read by the reader alone, as before, and by the checks that need no words
// (spoken only, a destination nobody wrote, no destination). A miss in any of them parts nobody.

// A destination that is no place: a direction, or a way through to the next
// spot of the same scene. "Through the door", "outside", "a few steps ahead"
// and "home" name nowhere a scene could be cut to.
const NO_PLACE_WORDS = new Set(
  "a an the to into onto toward towards through past beyond up down out of in on at by back off away over across along after behind around further farther forward onward ahead outside inside home here there somewhere elsewhere nearby few step steps pace paces way others them him her it door doors doorway gate gates gateway arch archway threshold stair stairs staircase stairway ladder window hatch trapdoor opening gap exit entrance"
    .split(" "),
);

// Words that say the group goes, or that the speaker means to come along:
// "Let's go home", "Take us", "we follow", "takes the lead", "wait for us".
// Said by anyone the reading places, they make the move everyone's.
export const GROUP_GOES =
  /\b(?:let['’]?s|let us)\s+(?:all\s+)?(?:go|get|head|move|leave|follow|be off|press on|make for|return|keep going|keep moving)\b|\b(?:take|takes|lead|leads|bring|brings|show|shows|guide|guides|get|gets|row|rows|ferry|ferries|carry|carries|walk|walks)\s+us\b|\b(?:come|comes|coming|walk|walks|go|goes)\s+with\s+us\b|\bwe(?:\s+all)?\s+(?:go|head|leave|follow|move|press on|make for|set off|set out|return|walk|ride|row|climb|cross|enter)\b|\b(?:take|takes|taking|took)\s+the\s+lead\b|\b(?:lead|leads|leading)\s+(?:the\s+)?(?:way|party|others|group|rest|them)\b|\b(?:all|everyone|everybody)\s+(?:together|go|goes|follow|follows)\b|\bnobody\s+stays\b|\bwait(?:s|ing)?\s+(?:up|for\s+(?:me|us|him|her|them|the\s+(?:others|rest)))\b/i;

// A destination without how they get there: "Millbrook by mail coach", where
// the players wrote "the mail coach to Millbrook", had a "by" nobody said and
// so named no place, every time (live session, 2027-01-02). A place the
// players wrote that way ("the mill by the river") keeps its name; in any
// language a proper name ends where the reader's own words begin.
function withoutTheRide(to: string, words: string, said: ReadonlySet<string>): string {
  if (containsPhrase(words, to)) {
    return to;
  }
  const ride = to.match(/^(.+?)\s+(?:by|via|aboard)\s/i)?.[1];
  if (ride && containsPhrase(words, ride)) {
    return ride;
  }
  const parts = to.trim().split(/\s+/);
  const own = parts.findIndex((part) => wordsOf(part).some((word) => !said.has(textKey(word))));
  const name = own > 0 ? parts.slice(0, own).join(" ") : "";
  return name && /^\p{Lu}/u.test(parts[own - 1]) && containsPhrase(words, name) ? name : to;
}

// The part of a quote the players wrote as an act: what is left of it once
// the words said aloud are set aside, and found in the players' own acts
// (`acts`, a textKey of spokenAside). "" for a quote that is only spoken
// words, wherever its marks were cut.
export function narratedPart(quote: string, acts: string): string {
  return quote
    .split("\n")
    .flatMap((line) => line.replace(SPOKEN_SPAN, "\n").split("\n"))
    .map((piece) => piece.trim())
    .filter((piece) => textKey(piece).length >= 3 && acts.includes(textKey(piece)))
    .join(" ");
}

// One character the reply places: which way they go (0 stays), where to, and
// whether the players' own words say so.
type Placed = { id: string; name: string; way: number; to: string; quote: string; held: boolean; acted: string };

// Who does not go with the ones the story follows, and where those go. The
// story follows the larger group that leaves and, of two alike, the first to
// go; everyone the words place anywhere else is left out of that move, a
// stayer and one off on a different errand alike.
//
// Nobody is left behind on a guess. Each one is held to a listed character
// and to words the players really wrote, with one allowance: a small reader
// copies "I wait here with Sera" for Kara and writes Sera's own quote as "I
// wait here with Kara", words nobody wrote, so one whose quote is not there
// is still placed when the quote of another going the same way is there and
// names them. And one who leaves is held to an act, to a place, and to that
// place being the players' own word for it (the checks above). Null when the
// reply cannot be read, says nobody has set off, places nobody away from the
// rest, or leaves nobody to go; one gone no further than within call of the
// others has not left.
//
// `lines`: the posts, each with the hero who acts in it. One who stays is left
// behind in whatever words say so, as the reader read them, but not by a line
// spoken to somebody: a run's bard said "walk with us", and told a girl which
// pages to read, and was left behind by it twice (full epic run 2027-01-01).
export function parseParting(reply: string, party: readonly Named[], lines: readonly PostLine[], place: string, table: { english?: boolean } = {}): { ids: string[]; to: string } | null {
  const words = lines.map((line) => line.text).join("\n");
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(reply.slice(start, end + 1));
  } catch {
    return null;
  }
  const record = parsed && typeof parsed === "object" ? (parsed as { who?: unknown; done?: unknown }) : null;
  // Only a plain false holds the party together: a reply that leaves the
  // field out has still named who goes, in words the players wrote.
  if (!record || !Array.isArray(record.who) || record.done === false) {
    return null;
  }
  const said = textKey(words);
  const saidWords = new Set(wordsOf(words).map(textKey));
  // The players' words with what their characters say aloud set aside.
  const acts = textKey(spokenAside(words));
  const entries: Placed[] = [];
  for (const entry of record.who) {
    const { name, way, to, near, quote } = (entry ?? {}) as { name?: unknown; way?: unknown; to?: unknown; near?: unknown; quote?: unknown };
    const sheet = typeof name === "string" ? party.find((member) => textKey(member.name) === textKey(name)) : undefined;
    const step = typeof way === "number" || (typeof way === "string" && way.trim() !== "") ? Number(way) : Number.NaN;
    if (!sheet || !Number.isInteger(step) || step < 0 || typeof quote !== "string" || ASKED.test(quote)) {
      continue;
    }
    entries.push({
      id: sheet.id,
      name: sheet.name,
      // Gone no further than the next room: still with those who stay.
      way: step >= 1 && near === true ? 0 : step,
      to: typeof to === "string" ? to.replace(/[.!?\s]+$/, "").trim().slice(0, 60) : "",
      quote,
      held: textKey(quote).length >= 3 && said.includes(textKey(quote)),
      acted: narratedPart(quote, acts),
    });
  }
  const held = entries.filter((entry) => entry.held);
  const placed = [...held, ...entries.filter((entry) => !entry.held && held.some((other) => other.way === entry.way && other.id !== entry.id && containsPhrase(other.quote, entry.name)))];
  // A line that makes the move everyone's parts nobody, whoever said it,
  // unless a hero the reading has staying is plainly said to stay.
  if (table.english && placed.some((entry) => GROUP_GOES.test(entry.quote)) && !placed.some((entry) => entry.way === 0 && saidToStay(lines, entry, GROUP_GOES))) {
    return null;
  }
  // Where a leaver goes, or "" when the reading names no place the players
  // did: words of the reader's own, the place they stand in, or no place.
  const destination = (entry: Placed): string => {
    const to = withoutTheRide(entry.to, words, saidWords);
    const named = wordsOf(to).map(textKey);
    if (!named.length || samePlace(to, place) || named.some((word) => !saidWords.has(word))) {
      return "";
    }
    return table.english && named.every((word) => NO_PLACE_WORDS.has(word)) ? "" : to;
  };
  // The ways somebody plainly leaves by: one of those the reading sends that
  // way acted (their quote is no line only spoken), names a place, and at an
  // English table set off in so many words. Whoever the reading sends by any
  // other way is placed nowhere, and so goes with the others.
  const leaves = (entry: Placed) => entry.way >= 1 && Boolean(entry.acted) && Boolean(destination(entry)) && (!table.english || GOES.test(entry.acted));
  const ways = new Set(placed.filter(leaves).map((entry) => entry.way));
  const standing = placed.filter((entry) => entry.way === 0 || ways.has(entry.way));
  const size = (way: number) => new Set(standing.filter((entry) => entry.way === way).map((entry) => entry.id)).size;
  const [followed] = [...ways].sort((a, b) => size(b) - size(a) || a - b);
  if (followed === undefined) {
    return null;
  }
  const goes = new Set(standing.filter((entry) => entry.way === followed).map((entry) => entry.id));
  // The way somebody who goes is catching up with is no way apart.
  const joined = new Set(table.english ? standing.filter((entry) => !goes.has(entry.id) && goneAfter(lines, party, entry.id, [...goes])).map((entry) => entry.way) : []);
  // Who only spoke has said nothing of staying, in any language.
  const apart = (entry: Placed) =>
    !goes.has(entry.id) &&
    !joined.has(entry.way) &&
    (entry.way !== 0 || !entry.held || Boolean(entry.acted)) &&
    (!table.english || entry.way !== 0 || leftBehind(lines, party, entry.id, [...goes]) || !staysAlong(lines, party, entry.id, [...goes], entry.acted));
  const ids = [...new Set(standing.filter(apart).map((entry) => entry.id))];
  if (!ids.length || ids.length >= party.length) {
    return null;
  }
  // The place as the players named it, said as a place is.
  const there = standing.filter((entry) => entry.way === followed).map(destination).find(Boolean) ?? "";
  return { ids, to: there ? `${there.charAt(0).toUpperCase()}${there.slice(1)}` : "" };
}

// What the storyteller is told as the turn opens, when the players' words
// part the party: who is not going, and the call that says so.
export function partingBlock(parting: PartyParting, present: readonly Named[]): string {
  const stays = present.filter((sheet) => parting.ids.includes(sheet.id));
  const goes = present.filter((sheet) => !parting.ids.includes(sheet.id));
  if (!stays.length || !goes.length) {
    return "";
  }
  return [
    `By the players' own words the party parts ways this turn: ${nameList(stays.map((sheet) => sheet.name))} ${stays.length === 1 ? "does" : "do"} not go with ${nameList(goes.map((sheet) => sheet.name))}.`,
    `When ${goes.length === 1 ? "that one goes" : "they go"} anywhere, your first call is move_party with the place and characterIds ${JSON.stringify(goes.map((sheet) => sheet.id))}: the server keeps ${nameList(stays.map((sheet) => sheet.name))} where they are.`,
    "Unless its answer says nobody has parted, narrate only those who go; the scene comes back to the others when they act.",
  ].join(" ");
}

// How much of the time the scene was away is left for a rest to have been
// taken in: what the cut counted, less whatever the clock has moved since.
export function restCredit(cut: PartyCut | null, now: number): number {
  return cut ? Math.max(0, cut.behind - Math.max(0, now - cut.clock)) : 0;
}
