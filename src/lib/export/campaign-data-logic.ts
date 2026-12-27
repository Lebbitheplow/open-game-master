// The campaign data file: the campaign as facts a program can read, beside
// the reading copies the other formats make. Its shape is written out here
// and nowhere else, in this app's own words, so whatever reads the file has
// one place to look. Pure: the database rim is
// src/lib/export/campaign-data.ts.
//
// A field is only ever added within a version; one that changes meaning or
// goes away takes the next number.
import type { AppearanceTheme } from "@/lib/appearance-themes";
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
  gender: string;
  race: string;
  // As a hero's.
  portrait: string | null;
  // The places the story named them at, by id, the latest last.
  seenAt: string[];
  // The last few things they said, as the table read them.
  said: string[];
  // GM's copy only: what they do and how they feel can be the story's secret.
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

export type ChapterData = { number: number; title: string; summary: string; closed: boolean };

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
