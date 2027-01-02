// What the server takes for a field of a check or a save that a trait of the
// roller's reads and the storyteller left out.
//
// The call was sent back for it ("holds a trait this roll can call on. Name
// terrain ..."), and a ranger's roll took two calls 23 times in three acts:
// Nature and Survival beside the sea, with the place on record as a harbour.
// No roll is refused for it now. The ground is the place's, the creature the
// one the call is aimed at, the rest what the call's own reason names, and
// none where nothing says; the answer tells what was taken, so a wrong one is
// named the next time. Pure, for scripts/test-roll-fields.mjs.
import { stems } from "@/lib/language/language";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";
import type { PlaceKind } from "@/lib/dm/notice-logic";
import { NONE, type NaturalTerrain } from "@/lib/dm/roll-about";
import { creatureFits, type RollGap } from "@/lib/srd/roll-keys";

// A place as the ground is read from it: its scene, whether it has a roof or
// a hill over it, and its name.
export type GroundPlace = { name: string; scene: string | null; kind: PlaceKind | null };

// The scenes that are a favored terrain (SRD 5.1, Natural Explorer). A river,
// a town or a battlefield is none of the eight, and the places it is part of
// are asked.
const TERRAIN_OF_SCENE: Readonly<Record<string, NaturalTerrain>> = {
  coast: "coast",
  harbour: "coast",
  ship: "coast",
  seaside_cave: "coast",
  forest: "forest",
  deep_forest: "forest",
  enchanted_forest: "forest",
  jungle: "forest",
  swamp: "swamp",
  desert: "desert",
  mountain: "mountain",
  tundra: "arctic",
  plains: "grassland",
};

// The same read from a place's English name, where its scene says nothing: a
// place the story moved to with no scene, a town called after its bay.
const TERRAIN_WORDS: ReadonlyArray<[NaturalTerrain, RegExp]> = [
  ["underdark", /\bunderdark\b/i],
  ["coast", /\b(?:coast|shores?|seashore|beach|strand|quays?|quayside|docks?|dockside|harbou?r|wharf|wharves|pier|jetty|bay|cove|sea|seaside|seafront|tidal|mooring|headland)\b/i],
  ["swamp", /\b(?:swamps?|marsh(?:es)?|bogs?|mire|fens|wetlands?|bayou)\b/i],
  ["forest", /\b(?:forests?|woods?|woodlands?|jungle|greenwood|wildwood)\b/i],
  ["mountain", /\b(?:mountains?|mount|peaks?|crags?)\b/i],
  ["desert", /\b(?:deserts?|dunes?|sandsea)\b/i],
  ["arctic", /\b(?:tundra|glaciers?|arctic|icefields?)\b/i],
  ["grassland", /\b(?:plains?|grasslands?|prairie|steppes?|savannah?|meadows?)\b/i],
];

function terrainOfOne(place: GroundPlace, language: TableLanguage): NaturalTerrain | null {
  const byScene = place.scene ? (TERRAIN_OF_SCENE[place.scene] ?? null) : null;
  return byScene ?? (language === "english" ? (TERRAIN_WORDS.find(([, words]) => words.test(place.name))?.[0] ?? null) : null);
}

// The favored terrain the party stands in, and the place that says so.
// `around`: where they are, then each place it is part of, nearest first.
// `parts`: the other parts of the same whole; one on the water puts a town on
// the coast. Inside a building or under the ground it is none, unless the
// scene is a terrain itself (a cave by the sea).
export function terrainOfPlace(around: readonly GroundPlace[], parts: readonly GroundPlace[], language: TableLanguage): { terrain: NaturalTerrain; place: string } | null {
  const here = around[0];
  if (!here) {
    return null;
  }
  if (here.kind === "indoors" || here.kind === "underground") {
    const own = here.scene === "seaside_cave" ? "coast" : language === "english" && /\bunderdark\b/i.test(here.name) ? "underdark" : null;
    return own ? { terrain: own, place: here.name } : null;
  }
  for (const place of around) {
    const terrain = terrainOfOne(place, language);
    if (terrain) {
      return { terrain, place: place.name };
    }
  }
  const waterside = parts.find((place) => terrainOfOne(place, language) === "coast");
  return waterside ? { terrain: "coast", place: waterside.name } : null;
}

// The value of a field the call's own reason names: every word of it is
// there ("tracking" in "track the smugglers inland", "human" in "the humans'
// camp"). The values are the rules' English ids, and a reason in another
// language names none.
function saidIn(reason: string, values: readonly string[]): string | null {
  const said = new Set(stems(reason, "english"));
  return (
    values.find((value) => {
      const wanted = stems(value.replaceAll("_", " "), "english");
      return wanted.length > 0 && wanted.every((stem) => said.has(stem));
    }) ?? null
  );
}

// What check_notice's hidden thing is, as Dungeon Delver reads it: a trap or a
// secret door by the English words of the call's reason, else none.
const TRAP_OR_DOOR = /\b(?:traps?|trapped|tripwires?|snares?|pressure plates?|deadfall|pitfalls?|(?:secret|hidden|concealed|false|disguised) (?:\w+ )?(?:doors?|panels?|passages?|hatch|hatches|trapdoors?|walls?|entrances?|exits?)|trap-?doors?)\b/i;
export function hiddenThingIn(reason: string): "traps_and_secret_doors" | typeof NONE {
  return TRAP_OR_DOOR.test(reason) ? "traps_and_secret_doors" : NONE;
}

const HEARING_WORDS = /\b(?:hear|hears|hearing|listen|listens|listening|sounds?|voices?|footsteps|eavesdrop\w*|overhear\w*)\b/i;
const SIGHT_WORDS = /\b(?:see|sees|seeing|look|looks|looking|watch|watches|watching|spot|spots|spotting|read|reads|reading|scan|scans|scanning|sight)\b/i;
// The English words of a magic's making. A charm is one whatever the words
// say (SRD 5.1: every creature and spell that charms does it by magic).
const MAGIC_WORDS = /\b(?:magic|magical|spells?|enchant\w*|curse[ds]?|hex(?:ed)?|sorcer\w*|wards?)\b/i;

export function magicIn(reason: string, against?: string | null): boolean {
  return against === "charmed" || MAGIC_WORDS.test(reason);
}

export type FieldSources = {
  reason: string;
  // What the call says a save resists.
  against?: string;
  skill: string | null;
  // The tool the check is made with, by its rules name.
  tool?: string | null;
  // The ground under the party (terrainOfPlace).
  ground: { terrain: string; place: string } | null;
  // What the creature the call names is, each way the record says it: its
  // type, its subtype, its people.
  creature: readonly string[];
  // The senses the roller has lost.
  lost: readonly string[];
  // The light the roller stands in answers a check by sight (notice-logic.ts
  // lightHangsOnSense), so the sense is left to it.
  lightDecides: boolean;
};

export type TakenFields = { about?: string; creature?: string; terrain?: string; by?: string; against?: string; magical?: boolean };

function senseTakenFor(values: readonly string[], sources: FieldSources): string | null {
  if (sources.lost.length) {
    // The blind go by ear and the deaf by eye; a check that is neither asks
    // for no sense.
    const other = ["sight", "hearing"].find((sense) => !sources.lost.includes(sense));
    return sources.skill === "perception" && other ? other : NONE;
  }
  if (sources.lightDecides) {
    return null;
  }
  const said = HEARING_WORDS.test(sources.reason) ? "hearing" : SIGHT_WORDS.test(sources.reason) ? "sight" : null;
  return said && values.includes(said) ? said : NONE;
}

// Insight reads whether someone is lying, and thieves' tools open a lock,
// whatever the reason's words; a trap they are used on is named as one.
function aboutOf(values: readonly string[], sources: FieldSources): string {
  const said = saidIn(sources.reason, values);
  if (said) {
    return said;
  }
  if (sources.skill === "insight" && values.includes("lies")) {
    return "lies";
  }
  const picks = values.includes("locks") && /\bthieves/i.test(sources.tool ?? "") && hiddenThingIn(sources.reason) === NONE;
  return picks ? "locks" : NONE;
}

// The fields a call left out, each with what the server takes for it, and the
// words that tell the storyteller. Null when nothing was left out.
export function takeFields(gaps: readonly RollGap[], sources: FieldSources): { fields: TakenFields; taken: string[] } | null {
  const fields: TakenFields = {};
  const taken: string[] = [];
  for (const gap of gaps) {
    if (gap.field === "terrain") {
      fields.terrain = sources.ground?.terrain ?? NONE;
      taken.push(`terrain ${fields.terrain}${sources.ground ? ` (${sources.ground.place})` : ""}`);
    } else if (gap.field === "creature") {
      const keyed = gap.values.find((value) => sources.creature.some((named) => creatureFits(value, named)));
      fields.creature = keyed ?? sources.creature[0] ?? saidIn(sources.reason, gap.values) ?? NONE;
      taken.push(`creature ${fields.creature}`);
    } else if (gap.field === "about") {
      fields.about = aboutOf(gap.values, sources);
      taken.push(`about ${fields.about}`);
    } else if (gap.field === "against") {
      fields.against = saidIn(sources.reason, gap.values) ?? NONE;
      taken.push(`against ${fields.against}`);
    } else if (gap.field === "magical") {
      fields.magical = magicIn(sources.reason, sources.against);
      taken.push(`magical ${fields.magical}`);
    } else {
      const by = senseTakenFor(gap.values, sources);
      if (by) {
        fields.by = by;
        taken.push(`by ${by}`);
      }
    }
  }
  return taken.length ? { fields, taken } : null;
}

// What the answer says of them.
export function takenNote(taken: readonly string[]): string {
  return `${[...new Set(taken)].join(", ")}. The call left these out; name them when the story differs.`;
}
