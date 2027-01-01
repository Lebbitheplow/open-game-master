// The campaign data file: the campaign as facts a program can read, beside
// the reading copies the other formats make. Its shape is written out here
// and nowhere else, in this app's own words, so whatever reads the file has
// one place to look. Pure: the database rim is
// src/lib/export/campaign-data.ts.
//
// A field is only ever added within a version; one that changes meaning or
// goes away takes the next number.
import type { AppearanceTheme } from "@/lib/appearance-themes";
import { withoutDeadNote } from "../dm/entity-logic.ts";
import { textKey } from "../language/text-logic.ts";
import { placeTree } from "../overworld/places.ts";
import type { StoryArc } from "@/lib/dm/arc-logic";
import type { MainQuest, Villain } from "@/lib/dm/main-quest-logic";
import type { SplitLine } from "@/lib/dm/party-split-logic";
import type { AbilityScores } from "@/lib/schemas/sheet";

export const CAMPAIGN_DATA_FORMAT = "open-game-master-campaign";
export const CAMPAIGN_DATA_VERSION = 1;

// A place by its id in `places`, or null with the name alone for one that is
// no longer on record.
export type PlaceRefData = { id: string | null; name: string };

export type ItemData = {
  name: string;
  qty: number;
  worn: boolean;
  // The rulebook's weapon or armor it is, where it is one: "Moonbrand +1"
  // built on a longsword is { weapon: "Longsword" }.
  weapon?: string;
  armor?: string;
  // Nobody knows yet what it is; the name is what the party sees.
  unidentified?: true;
};

export type HeroData = {
  id: string;
  name: string;
  // A player's character, a companion who travels with the party, or a guest
  // who came along for a while.
  kind: "player" | "companion" | "guest";
  dead: boolean;
  race: string;
  raceName: string;
  class: string;
  subclass: string;
  // Each class and its levels, for a character with more than one.
  classes: Array<{ class: string; subclass: string; level: number }>;
  level: number;
  background: string;
  alignment: string;
  gender: string;
  // Their picture as a data URL (PNG, JPEG or WebP); null with none of their
  // own.
  portrait: string | null;
  abilities: AbilityScores;
  maxHp: number;
  ac: number;
  speed: number;
  feats: string[];
  features: string[];
  equipment: ItemData[];
  gold: number;
  copper: number;
  spells: { ability: string; cantrips: string[]; known: string[]; prepared: string[]; spellbook: string[] } | null;
};

export type ShopData = { name: string; kind: string; size: string; keeper: string | null };

export type PlaceData = {
  id: string;
  name: string;
  realm: string;
  // The bigger place it is part of, by id.
  partOf: string | null;
  visited: boolean;
  current: boolean;
  description: string;
  // The kind of scene it is, as its ambience names it ("forest", "tavern").
  scene: string;
  // The places it leads to, by id.
  connections: string[];
  shops: ShopData[];
  // GM's copy: kept off the players' map.
  hidden?: true;
};

export type RealmData = {
  id: string;
  name: string;
  width: number;
  height: number;
  // One character a square, row by row (src/lib/overworld/logic.ts).
  terrain: string;
  // Where each place stands on it.
  anchors: Record<string, { x: number; y: number }>;
  // The ways between places the map draws, by place id.
  routes: Array<{ from: string; to: string }>;
  paths: Array<{ kind: string; label: string; points: Array<{ x: number; y: number }> }>;
  labels: Array<{ x: number; y: number; text: string }>;
};

export type PersonData = {
  id: string;
  name: string;
  // "dead" or "alive", as far as this copy's reader knows: the GM's copy by
  // the record, a player's by what the table saw (a death in a fight, or a
  // person the story named as dead from the start).
  status: "alive" | "dead";
  gender: string;
  race: string;
  // As a hero's.
  portrait: string | null;
  // The places the story named them at, by id, the latest last.
  seenAt: string[];
  // The last few things they said, as the table read them.
  said: string[];
  // GM's copy only: what they do and how they feel can be the story's secret.
  // `aliases`: the other names they have gone by, a second record of the same
  // person among them ("Ferryman Corl" for Corl).
  aliases?: string[];
  role?: string;
  attitude?: string;
  trait?: string;
  whereabouts?: string;
  unknown?: true;
};

export type QuestData = {
  id: string;
  title: string;
  status: string;
  objectives: Array<{ text: string; done: boolean }>;
  secret?: true;
};

export type BoardData = {
  width: number;
  height: number;
  // One character a square, row by row (src/lib/battlemap/types.ts TERRAIN);
  // a space is a square the party never saw.
  terrain: string;
  theme: string;
  ambient: string;
  outdoors: boolean;
  skin: string;
  lights: Array<{ x: number; y: number; bright: number; dim: number }>;
};

// How a fight left one of its combatants, as the record has it:
//   killed       dead
//   knocked_out  left lying at 0 hit points, alive
//   fled         got away, or ran when its nerve broke
//   yielded      alive when the fight was called off (a truce)
//   captured     a person the record holds as somebody's prisoner
//   bound        the same, tied, chained or locked up
//   overcome     alive, and beaten some other way, at a fight the party won:
//                `ending` on the fight says how (sealed, banished, talked down)
//   unbeaten     alive at a fight the party fled or lost
//   stood        an ally still on their feet at the end
// Absent where the record cannot say (a fight the lead cut short).
export type FoeEnd = "killed" | "knocked_out" | "fled" | "yielded" | "captured" | "bound" | "overcome" | "unbeaten" | "stood";

export type FoeData = {
  name: string;
  // "ally": it fought beside the party (somebody travelling with it, or one
  // the story brought over). "foe": everything else in the list.
  side: "foe" | "ally";
  status: string;
  end?: FoeEnd;
  type: string;
  cr: number;
  // The stat block it fights with, where the table has seen what it is.
  creature?: string;
  // The person of the cast it was, by id.
  person?: string;
  // GM's copy only.
  maxHp?: number;
  ac?: number;
  hidden?: true;
};

export type FightData = {
  id: string;
  at: string;
  place: PlaceRefData | null;
  outcome: string;
  rounds: number;
  // Everyone of the party who fought in it. An id that is not in `party` is
  // somebody who has left since.
  heroes: Array<{ id: string; name: string }>;
  // Every creature of the fight that was not of the party itself, friend
  // (`side`) or foe.
  foes: FoeData[];
  // How it ended in the story's words, as whoever ran the fight gave them;
  // "" when they gave none.
  ending: string;
  board: BoardData | null;
};

export type SplitData = {
  // The fight last finished when the party stood divided this way; null
  // before the first.
  afterFight: string | null;
  groups: Array<{ heroes: string[]; place: PlaceRefData }>;
  // Where everyone was together again; null when the party divided another
  // way first (the next entry) or is still apart.
  metAt: PlaceRefData | null;
};

// `act` and `saga` name the act of `story.acts` the chapter was played in;
// null on a campaign with no story plan, and on chapters from before acts
// were kept.
export type ChapterData = { number: number; title: string; summary: string; closed: boolean; act: number | null; saga: number | null };

export type StoryActData = {
  // Acts count from 1 again in each saga (a sequel is saga 2).
  number: number;
  saga: number;
  // The name on the act's card, and what the table was told when it ended;
  // "" where there is none yet.
  title: string;
  recap: string;
  // GM's copy only, and only for the saga in play: the plan.
  status?: "sketch" | "detailed" | "done";
  // What the act is for, where it is set and the fight it builds toward.
  milestone?: string;
  place?: string;
  boss?: { name: string; detail: string } | null;
  // Its beats in order: "done", "active" (where the story stands),
  // "pending" or "skipped".
  beats?: Array<{ text: string; status: string; detail: string }>;
};

export type StoryCastData = {
  name: string;
  role: string;
  // What they want.
  agenda: string;
  notes: string;
  // "gone": written out of the story.
  status: "active" | "gone";
  // The person of `people` they are, by id; null while the story has not
  // brought them on.
  person: string | null;
  // Planned as dead from the start: someone the story is about, not in.
  dead?: true;
};

// The story as it was planned and told. A player's copy holds what the table
// was told (the acts); the GM's copy holds the plan behind it.
export type StoryData = {
  // The saga the story is in, counted from 1: a sequel is 2. `acts` holds
  // the acts of every saga; the plan below is this saga's alone, so on a
  // campaign whose sequel is already planned it is the plan of what comes
  // next, and what was played is in `earlier`.
  saga: number;
  acts: StoryActData[];
  // GM's copy only.
  title?: string;
  premise?: string;
  stakes?: string;
  // Who or what the story is against, in the plan's words.
  antagonist?: string;
  // Who is behind the whole story and the steps of their plan, where the plan
  // wrote them out.
  villain?: { name: string; kind: "person" | "group"; face?: string; goal: string; reason: string; steps: string[]; successor?: string };
  // The long quest this saga is one part of, on an epic campaign: its parts in
  // order, each played, in play or ahead.
  mainQuest?: { title: string; stakes: string; finale: string; parts: Array<{ part: number; title: string; goal: string; place?: string; status: "done" | "now" | "ahead"; boss?: { name: string; detail: string } }> };
  finale?: string;
  // The fight the whole saga builds toward.
  finaleBoss?: { name: string; detail: string } | null;
  // How the table ended the saga's conflict before its planned last act.
  concluded?: string;
  // The sagas played before this one, oldest first, each by its number, its
  // title and how it ended, and who it was against and the fight it built
  // toward where the record kept them (sagas ended from this version on).
  earlier?: Array<{ saga: number; title: string; resolution: string; antagonist?: string; finaleBoss?: { name: string; detail: string } }>;
  cast?: StoryCastData[];
};

export type CampaignData = {
  format: typeof CAMPAIGN_DATA_FORMAT;
  version: typeof CAMPAIGN_DATA_VERSION;
  exportedAt: string;
  // "gm" holds what the players have not learned.
  copy: "player" | "gm";
  campaign: {
    title: string;
    description: string;
    genre: string;
    // The story's theme in the table's words; how the table looks is
    // `appearance`.
    theme: string;
    // The built-in theme its screens wear (src/lib/appearance-themes.ts),
    // named even where the setting follows the genre. For a player-made theme,
    // the built-in one it is made from.
    appearance: AppearanceTheme;
    difficulty: string;
    language: string;
    startingLevel: number;
    status: string;
  };
  party: HeroData[];
  shared: { copper: number; items: Array<{ name: string; qty: number }> };
  realms: RealmData[];
  places: PlaceData[];
  people: PersonData[];
  quests: QuestData[];
  fights: FightData[];
  splits: SplitData[];
  chapters: ChapterData[];
  // Null on a campaign played with no story plan.
  story: StoryData | null;
  // How many portraits there are that this file had no room for.
  portraitsLeftOut: number;
};

type Group = { ids: string[]; place: string };

// Who stood where each time the party was apart, from the table's own lines
// (party-split-logic.ts readTableLine) in the order they were said. A line
// that only turns the scene to a group already known to stand there divides
// nobody anew and adds no entry.
export function splitsFrom(
  lines: ReadonlyArray<{ at: string; line: SplitLine }>,
  fights: ReadonlyArray<{ id: string; at: string }>,
  placeOf: (name: string) => PlaceRefData,
): SplitData[] {
  const out: SplitData[] = [];
  let groups: Group[] = [];
  // Whom the scene is with, whose place the line is about.
  let scene: string[] = [];
  const settle = (ids: string[], place: string) => {
    const rest = groups.map((group) => ({ ...group, ids: group.ids.filter((id) => !ids.includes(id)) })).filter((group) => group.ids.length);
    const there = rest.find((group) => group.place === place);
    if (there) {
      there.ids = [...there.ids, ...ids];
    } else {
      rest.push({ ids: [...ids], place });
    }
    groups = rest;
  };
  const shape = (list: readonly Group[]) => list.map((group) => `${group.place}|${[...group.ids].sort().join(",")}`).sort().join("\n");
  for (const { at, line } of lines) {
    const before = shape(groups);
    if (line.kind === "together") {
      const last = out[out.length - 1];
      if (groups.length && last) {
        last.metAt = placeOf(line.to);
      }
      groups = [];
      scene = [];
      continue;
    }
    if (line.kind === "split") {
      settle(line.stayed, line.from);
      settle(line.went, line.to);
      scene = line.went;
    } else if (!groups.length) {
      // The line that parted them is gone (a table rewound past it), so where
      // the others were is not known.
      continue;
    } else if (line.kind === "corrected") {
      // The record was wrong about these: they were never where the last
      // entry has them, so it is put right and nobody parted anew.
      settle(line.who, line.to);
      const last = out[out.length - 1];
      if (last && !last.metAt && groups.length > 1) {
        last.groups = groups.map((group) => ({ heroes: [...group.ids], place: placeOf(group.place) }));
      }
      continue;
    } else if (line.kind === "joined") {
      scene = [...new Set([...scene, ...line.arrived])];
      settle(scene, line.to);
    } else {
      scene = line.here;
      settle(scene, line.to);
    }
    if (groups.length > 1 && shape(groups) !== before) {
      out.push({
        afterFight: fights.filter((fight) => fight.at <= at).at(-1)?.id ?? null,
        groups: groups.map((group) => ({ heroes: [...group.ids], place: placeOf(group.place) })),
        metAt: null,
      });
    }
  }
  return out;
}

// How a fight left one combatant (FoeEnd). `held`: what the record holds of
// the person it was, if they are somebody's prisoner now. `routed`: its nerve
// broke and it ran (morale), which is flight whatever the fight's outcome.
export function foeEnd(input: {
  status: string;
  knockedOut: boolean;
  ally: boolean;
  outcome: string;
  routed: boolean;
  held: "captured" | "bound" | null;
}): FoeEnd | undefined {
  if (input.status === "dead") {
    return "killed";
  }
  if (input.knockedOut) {
    return "knocked_out";
  }
  if (input.ally) {
    return input.status === "fled" ? "fled" : "stood";
  }
  const lost = input.outcome === "party_fled" || input.outcome === "party_defeated";
  if (input.status === "fled") {
    // A fight called off, fled from or lost marks its survivors gone from
    // the board, which is the same mark as flight (enemy-damage.ts
    // finishEncounter): the outcome says which it was.
    return input.routed ? "fled" : input.outcome === "truce" ? "yielded" : lost ? "unbeaten" : "fled";
  }
  if (input.held) {
    return input.held;
  }
  if (input.outcome === "truce") {
    return "yielded";
  }
  if (lost) {
    return "unbeaten";
  }
  return input.outcome === "victory" || input.outcome === "enemies_fled" ? "overcome" : undefined;
}

const villainData = ({ name, kind, face, goal, reason, steps, successor }: Villain): NonNullable<StoryData["villain"]> => ({
  name,
  kind,
  ...(face ? { face } : {}),
  goal,
  reason,
  steps: [...steps],
  ...(successor ? { successor } : {}),
});

const questData = (quest: MainQuest): NonNullable<StoryData["mainQuest"]> => ({
  title: quest.title,
  stakes: quest.stakes,
  finale: quest.finale,
  parts: quest.parts.map(({ part, title, goal, place, status, boss }) => ({ part, title, goal, ...(place ? { place } : {}), status, ...(boss ? { boss: { name: boss.name, detail: boss.detail } } : {}) })),
});

// The story section. `played`: the act and saga each chapter was played in,
// so an act the table has reached is listed before it has a recap. `personOf`
// finds the person of the file a planned cast member is.
export function storyFrom(
  arc: StoryArc | null,
  played: ReadonlyArray<{ act: number | null; saga: number | null }>,
  gm: boolean,
  personOf: (cast: { id: string; name: string; role: string }) => string | null,
): StoryData | null {
  if (!arc) {
    return null;
  }
  const now = arc.saga?.sagaIndex ?? 1;
  const acts = new Map<string, StoryActData>();
  const act = (number: number, saga: number): StoryActData => {
    const key = `${saga}:${number}`;
    const known = acts.get(key);
    if (known) {
      return known;
    }
    const made: StoryActData = { number, saga, title: "", recap: "" };
    acts.set(key, made);
    return made;
  };
  for (const chapter of played) {
    if (chapter.act) {
      act(chapter.act, chapter.saga ?? 1);
    }
  }
  for (const recap of arc.actRecaps) {
    Object.assign(act(recap.act, recap.sagaIndex), { title: recap.title, recap: recap.recap });
  }
  for (const sketch of arc.saga?.sketches ?? []) {
    // An act still ahead is the plan's: only the GM's copy lists it.
    if (!gm && !acts.has(`${now}:${sketch.act}`)) {
      continue;
    }
    const entry = act(sketch.act, now);
    entry.title ||= sketch.title ?? "";
    if (gm) {
      Object.assign(entry, {
        status: sketch.status,
        milestone: sketch.milestone,
        place: sketch.place ?? "",
        boss: sketch.boss,
        beats: arc.beats.filter((beat) => beat.act === sketch.act).map((beat) => ({ text: beat.text, status: beat.status, detail: beat.detail ?? "" })),
      });
    }
  }
  if (gm && !arc.saga) {
    // A plan from before sagas: its beats by act, with nothing sketched.
    for (const beat of arc.beats) {
      const entry = act(beat.act, now);
      entry.beats = [...(entry.beats ?? []), { text: beat.text, status: beat.status, detail: beat.detail ?? "" }];
    }
  }
  const listed = [...acts.values()].sort((a, b) => a.saga - b.saga || a.number - b.number);
  if (!gm) {
    return { saga: now, acts: listed };
  }
  return {
    saga: now,
    acts: listed,
    title: arc.saga?.title ?? "",
    premise: arc.premise,
    stakes: arc.stakes,
    antagonist: arc.antagonist,
    ...(arc.villain ? { villain: villainData(arc.villain) } : {}),
    ...(arc.mainQuest ? { mainQuest: questData(arc.mainQuest) } : {}),
    finale: arc.finale,
    finaleBoss: arc.saga?.finaleBoss ?? null,
    ...(arc.saga?.concluded ? { concluded: arc.saga.concluded } : {}),
    earlier: (arc.saga?.priorSagas ?? []).map((saga, index) => ({
      saga: index + 1,
      title: saga.title,
      resolution: saga.resolution,
      ...(saga.antagonist ? { antagonist: saga.antagonist } : {}),
      ...(saga.finaleBoss ? { finaleBoss: { name: saga.finaleBoss.name, detail: saga.finaleBoss.detail } } : {}),
    })),
    cast: arc.cast.map((entry) => {
      const planned = withoutDeadNote(entry.name);
      return { name: planned.name, role: entry.role, agenda: entry.agenda, notes: entry.notes ?? "", status: entry.status, person: personOf(entry), ...(planned.dead ? { dead: true as const } : {}) };
    }),
  };
}

// A chapter the story has not filled in: still open, with no name and no
// summary. The file told a reader of it as a chapter of the story, the last
// one, with nothing in it (arc run 2026-12-26, F209).
export function emptyOpenChapter(chapter: { status: string; title: string; summary: string }): boolean {
  return chapter.status === "open" && !chapter.title.trim() && !chapter.summary.trim();
}

// The places a file tells of: every place on record but one that is only a
// name. Nobody ever stood in it (not visited, not where anyone is, and no
// part of it stood in), nothing is written of it, nobody prepared it (a
// hidden mark), nothing stands there (`holds`: a shop, a group of the party)
// and no way leads to it from a place that is told. A place the story only
// named, or one a misread move made and nobody reached, was a place of its
// own on a reader's map, with a road to it (arc run 2026-12-26, F208). A
// town known only as what holds the places the party stood in is told: its
// parts are.
export function placesToTell<T extends { id: string; name: string; parentName?: string | null; visited: boolean; isCurrent: boolean; hidden?: boolean; layoutDescription: string; connections: string[] }>(
  places: readonly T[],
  holds: (place: T) => boolean,
): T[] {
  const tree = placeTree([...places]);
  const byName = new Map(places.map((place) => [textKey(place.name), place.id]));
  const told = new Set(places.filter((place) => place.visited || place.isCurrent || place.hidden || place.layoutDescription.trim() !== "" || holds(place)).map((place) => place.id));
  for (let grew = true; grew; ) {
    grew = false;
    for (const place of places) {
      if (!told.has(place.id)) {
        continue;
      }
      for (const id of [tree.parentOf.get(place.id), ...place.connections.map((name) => byName.get(textKey(name)))]) {
        if (id && !told.has(id)) {
          told.add(id);
          grew = true;
        }
      }
    }
  }
  return places.filter((place) => told.has(place.id));
}

// Each shop once. A table that opened one shop twice (the same name and
// kind at two places: a generated one and the narrator's own for the same
// keeper) had both in the file; the one with a keeper is the shop, else the
// one opened last, where the story went on.
export function shopsOnce<T extends { name: string; kind: string; createdAt: string }>(shops: readonly T[], kept: (shop: T) => boolean): T[] {
  const best = new Map<string, T>();
  for (const shop of shops) {
    const key = `${textKey(shop.name)}|${shop.kind}`;
    const known = best.get(key);
    if (!known || Number(kept(shop)) > Number(kept(known)) || (kept(shop) === kept(known) && shop.createdAt > known.createdAt)) {
      best.set(key, shop);
    }
  }
  const chosen = new Set(best.values());
  return shops.filter((shop) => chosen.has(shop));
}

// A player's board: a square nobody of the party ever saw is blank.
export function seenTerrain(terrain: string, seen: ReadonlySet<number>): string {
  return [...terrain].map((square, index) => (seen.has(index) ? square : " ")).join("");
}

// The last few different things somebody said, oldest first.
export const MAX_SAID = 12;

export function lastSaid(lines: readonly string[], max = MAX_SAID): string[] {
  const kept: string[] = [];
  for (const line of [...lines].reverse()) {
    const text = line.trim();
    if (text && !kept.includes(text)) {
      kept.push(text);
      if (kept.length === max) {
        break;
      }
    }
  }
  return kept.reverse();
}
