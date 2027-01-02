import type { NpcDraft } from "@/lib/npcs/forge";
import type { RollTableEntry } from "@/lib/dm/roll-table-logic";
import { textKey } from "../language/text-logic.ts";

// The settlement generator (docs/vtt-parity-implementation-plan.md 12.1):
// pure and seeded. From a size, a terrain and a genre it writes a place the
// DM can walk the party into: a layout, a handful of people, a market, two
// rumours and a hook. Everything it makes is data the rest of the app
// already stores, so nothing here knows a database.

export const SETTLEMENT_SIZES = ["thorp", "hamlet", "village", "town", "city"] as const;
export type SettlementSize = (typeof SETTLEMENT_SIZES)[number];

export const SETTLEMENT_TERRAINS = ["plains", "forest", "hills", "mountains", "coast", "river", "swamp", "desert"] as const;
export type SettlementTerrain = (typeof SETTLEMENT_TERRAINS)[number];

export type SettlementShop = { name: string; kind: "general" | "smith" | "apothecary" | "outfitter" | "curiosities"; size: "hamlet" | "village" | "town" | "city"; keeper: string };

export type Settlement = {
  name: string;
  size: SettlementSize;
  terrain: SettlementTerrain;
  layoutDescription: string;
  npcs: NpcDraft[];
  shops: SettlementShop[];
  rumours: RollTableEntry[];
  hook: { title: string; body: string };
};

// The kinds of place where no settlement stands: underground, the dead's
// ground, the wild, the water and the road. A place's kind is its scene (one
// of the ambience beds, src/lib/ambience/catalog.ts sceneIds), which
// move_party stores on it. The world simulation peoples a new place as a
// settlement before the GM narrates it (src/lib/dm/turn.ts), and it read no
// kind at all, so a goblin warren sent as a dungeon got six townsfolk and
// two shops (audit 2026-12-06, E9).
//
// Every other kind may hold one and is peopled as before: the settlements
// themselves (town, city, market, crowd) and the buildings a settlement has
// (tavern, keep, temple, library, forge, arcane). So is a place sent with no
// kind. Move a kind across by adding it here or taking it out;
// scripts/test-scene-kind.mjs lists both sides and fails on a new kind until
// it is put on one.
export const UNSETTLED_SCENES: readonly string[] = [
  // Underground.
  "dungeon",
  "cave",
  "crypt",
  "sewer",
  "mine",
  "seaside_cave",
  // Remote, abandoned or on the move.
  "battlefield",
  "battlefield_aftermath",
  "haunted_house",
  "carriage",
  "train_car",
  "starship",
  "engine_room",
  "enchanted_forest",
  "volcano",
  "infernal",
  "eldritch",
  // Fallen or given to the dead.
  "ruins",
  "graveyard",
  // The wild.
  "forest",
  "deep_forest",
  "jungle",
  "swamp",
  "desert",
  "mountain",
  "tundra",
  "plains",
  "wasteland",
  // Water.
  "river",
  "waterfall",
  "coast",
  "ship",
  "underwater",
  // The party's own fire on the road.
  "camp",
];

// The wild kinds where a village or a town may still stand, with the terrain
// the settlement generator knows each by: a fishing village on the coast, a
// mill town on the river. The server peoples none of them by itself (most
// coasts are only a coast), and tells the GM the one call that does when
// people live there (src/lib/dm/turn.ts). Underground, among the dead, at
// sea or at the party's own fire nobody keeps a shop, so those say nothing.
const VILLAGE_TERRAIN: Readonly<Record<string, SettlementTerrain>> = {
  coast: "coast",
  river: "river",
  forest: "forest",
  plains: "plains",
  mountain: "mountains",
  swamp: "swamp",
  desert: "desert",
};

// The kinds where people come and go, so word from elsewhere arrives with
// them (src/lib/world/news-logic.ts): a settlement's streets and its common
// rooms. A temple, a keep or a library may stand in a town or alone under a
// lake, so those say nothing by themselves. The run of 2026-12-26 heard the
// fishing fleet's news in a drowned chapel filed as a temple.
export const GATHERING_SCENES: readonly string[] = ["town", "city", "neon_city", "market", "crowd", "harbour", "tavern", "tavern_quiet"];

// The kinds that are one building: a settlement may hold it, and it is never
// a settlement by itself (settlementSeat below).
export const BUILDING_SCENES: readonly string[] = ["tavern", "tavern_quiet", "temple", "keep", "castle_hall", "library", "forge", "prison", "arcane", "arena", "workshop", "kitchen", "stable", "alchemy_lab"];

// Where a settlement is built (the generate_settlement tool, the console's
// Populate, the world simulation's own peopling): on the bigger place the
// spot is part of, never on the spot. The run of 2026-12-26 asked for the
// town's shops while standing in a widow's house, and the house became "a
// town of some hundreds of roofs along a shingle harbour" with a smith who
// had gone missing from it. A place of its own that is one building has no
// town on record to build on, and says so.
export type SeatPlace = { id: string; kind: string | null; parentId: string | null };

export function settlementSeat(placeId: string, places: readonly SeatPlace[]): { seatId: string } | { building: string } {
  const byId = new Map(places.map((place) => [place.id, place]));
  let at = byId.get(placeId);
  // Bounded by the count, should a loop ever be stored.
  for (let step = 0; at?.parentId && byId.has(at.parentId) && step <= places.length; step += 1) {
    at = byId.get(at.parentId);
  }
  if (at && at.id !== placeId) {
    return { seatId: at.id };
  }
  const kind = byId.get(placeId)?.kind ?? null;
  return kind && BUILDING_SCENES.includes(kind) ? { building: kind } : { seatId: placeId };
}

export function villageTerrainOf(scene: string | null | undefined): SettlementTerrain | null {
  return (scene && VILLAGE_TERRAIN[scene]) || null;
}

// Whether a place of this kind may be peopled as a settlement. A place with
// no kind may: nothing says it is not one.
export function sceneHoldsSettlement(scene: string | null | undefined): boolean {
  return !scene || !UNSETTLED_SCENES.includes(scene);
}

export function normalizeSettlementSize(raw: unknown): SettlementSize {
  return (SETTLEMENT_SIZES as readonly string[]).includes(String(raw)) ? (raw as SettlementSize) : "village";
}

export function normalizeSettlementTerrain(raw: unknown): SettlementTerrain {
  return (SETTLEMENT_TERRAINS as readonly string[]).includes(String(raw)) ? (raw as SettlementTerrain) : "plains";
}

// A small deterministic generator so the same seed writes the same place.
export function seededRandom(seed: number): () => number {
  let state = (Math.floor(seed) >>> 0) || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function seedFromText(text: string): number {
  let hash = 2166136261;
  for (const char of text) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash;
}

const pick = <T>(random: () => number, list: readonly T[]): T => list[Math.floor(random() * list.length)];

// Name parts by genre feel. A world pack's own hints are prose the model
// reads; these are what a generator without a model can do.
const PLACE_PARTS: Record<string, { first: string[]; last: string[] }> = {
  fantasy: {
    first: ["Thorn", "Ash", "Bright", "Mill", "Oak", "Stone", "Fen", "Harrow", "Wyn", "Elder", "Crow", "Gold"],
    last: ["hollow", "ford", "bury", "wick", "mere", "dale", "gate", "haven", "reach", "moor", "bridge", "well"],
  },
  dark: {
    first: ["Mourn", "Gallow", "Black", "Cinder", "Rook", "Sorrow", "Grim", "Bleak", "Hollow", "Wither"],
    last: ["gate", "fen", "mire", "hold", "cross", "barrow", "ditch", "march", "spire", "wake"],
  },
  modern: {
    first: ["Harlowe", "Wick", "Ashby", "Marlow", "Fenwick", "Calder", "Whitby", "Pemberton"],
    last: [" Cross", "field", " Green", " Hollow", " Bridge", " Heath", "ton", " Row"],
  },
};

const PERSON_FIRST: Record<string, string[]> = {
  fantasy: ["Marla", "Tobin", "Edda", "Corwin", "Hesta", "Bram", "Ilsa", "Fenn", "Osric", "Wren", "Piet", "Sabine"],
  dark: ["Grisel", "Malachy", "Ysolde", "Corvin", "Hedda", "Ambrose", "Nell", "Silas"],
  modern: ["Margaret", "Thomas", "Eleanor", "Arthur", "Ruth", "Walter", "June", "Harold"],
};
const PERSON_LAST: Record<string, string[]> = {
  fantasy: ["Ashcombe", "Tallow", "Redwater", "Hollis", "Greaves", "Marrow", "Sedge", "Quill"],
  dark: ["Vane", "Blackwood", "Crane", "Morrow", "Thorne", "Grimsby"],
  modern: ["Whitlock", "Harlowe", "Pembury", "Fairweather", "Cole", "Ashby"],
};

function feel(genre: string): "fantasy" | "dark" | "modern" {
  if (/dark|horror/.test(genre)) return "dark";
  if (/mystery|modern|cyber|noir/.test(genre)) return "modern";
  return "fantasy";
}

export function placeName(random: () => number, genre: string): string {
  const parts = PLACE_PARTS[feel(genre)];
  return `${pick(random, parts.first)}${pick(random, parts.last)}`;
}

export function personName(random: () => number, genre: string): string {
  const key = feel(genre);
  return `${pick(random, PERSON_FIRST[key])} ${pick(random, PERSON_LAST[key])}`;
}

// The people a place of each size has, in the order they are drawn: the
// keeper of the inn is always first, because the party always finds it.
const ROLES_BY_SIZE: Record<SettlementSize, string[]> = {
  thorp: ["innkeeper", "farmer", "elder"],
  hamlet: ["innkeeper", "smith", "elder", "farmer"],
  village: ["innkeeper", "smith", "priest", "merchant", "elder", "guard"],
  town: ["innkeeper", "smith", "priest", "merchant", "guard", "noble", "scholar"],
  city: ["innkeeper", "smith", "priest", "merchant", "guard", "noble", "scholar", "thief"],
};

// Every role a settlement may draw.
export const SETTLEMENT_ROLES: readonly string[] = [...new Set(Object.values(ROLES_BY_SIZE).flat())];

// The SRD 5.1 stat block each townsfolk fights with (Appendix B, Nonplayer
// Characters), so a brawl with the guard is a fight with a Guard.
const STAT_BLOCKS: Record<string, string> = {
  innkeeper: "commoner",
  farmer: "commoner",
  elder: "commoner",
  smith: "thug",
  priest: "priest",
  merchant: "commoner",
  guard: "guard",
  noble: "noble",
  scholar: "commoner",
  thief: "spy",
};

const TRAITS: Record<string, string[]> = {
  innkeeper: ["keeps every rumour and sells the best ones", "waters the ale and knows you know", "remembers every face that ever slept upstairs"],
  smith: ["talks only to the anvil", "owes someone in the capital", "has a scar for every bad customer"],
  priest: ["believes more than the temple would like", "hears confessions and keeps a ledger", "is kinder than the sermons"],
  merchant: ["counts twice and smiles once", "has goods nobody asked where from", "will trade in favours"],
  elder: ["remembers when the road went the other way", "decides things by not deciding", "keeps the old names for the fields"],
  guard: ["is the whole watch", "drinks with the people they should be watching", "wants a real posting"],
  noble: ["is land-rich and coin-poor", "throws feasts to be seen", "has a younger sibling problem"],
  scholar: ["is here for something under the ground", "writes everything down", "asks the wrong questions loudly"],
  farmer: ["has lost three sheep and a temper", "speaks for the outlying farms", "distrusts anyone in boots"],
  thief: ["runs the honest-looking stall", "fences for the whole district", "knows the sewers by name"],
};

// Townsfolk take strangers as they come: mostly indifferent, some friendly.
// One in three settlements has a single person who is hostile for reasons of
// their own, and never one who keeps the inn or a shop. A quarter of every
// draw was hostile before, and a fishing town met the party with four of
// seven against it for no reason anyone could tell (run of 2026-12-26).
const ATTITUDES = ["indifferent", "indifferent", "indifferent", "friendly"] as const;
const KEEPER_ROLES: readonly string[] = ["innkeeper", "smith", "merchant"];

const LAYOUTS: Record<SettlementTerrain, string[]> = {
  plains: ["{name} sits where two cart roads cross, a {size} of {roofs} around a well and a green."],
  forest: ["{name} is a {size} cut out of the trees, {roofs} under the eaves and a palisade nobody has mended."],
  hills: ["{name} climbs a hillside in terraces, {roofs} stacked over each other with the {landmark} at the top."],
  mountains: ["{name} huddles in a pass, {roofs} with steep slate roofs and a wall against the wind."],
  coast: ["{name} is a {size} of {roofs} along a shingle harbour, boats drawn up and nets on every fence."],
  river: ["{name} straddles a slow river at a ford, {roofs} on both banks and a mill wheel turning."],
  swamp: ["{name} stands on stilts above the reeds, {roofs} joined by walkways that creak underfoot."],
  desert: ["{name} rings a well under palms, {roofs} of mud brick with awnings against the sun."],
};

const LANDMARKS = ["shrine", "old tower", "market cross", "chapel", "great oak", "burnt hall", "standing stone", "lord's house"];

const ROOF_COUNT: Record<SettlementSize, string> = {
  thorp: "a dozen roofs",
  hamlet: "thirty roofs",
  village: "a hundred roofs",
  town: "some hundreds of roofs",
  city: "streets on streets of roofs",
};

const RUMOURS = [
  "Something has been taking lambs from the far pasture, and the tracks are not a wolf's.",
  "The {landmark} was sealed a generation ago and someone has been in it this month.",
  "A rider came through at night asking after a name nobody would say aloud.",
  "The {role} is not who they say they are, or so the {role2} swears.",
  "There is old coin turning up in the {landmark2}'s foundations.",
  "A caravan is a week overdue and the road east has gone quiet.",
  "The well tasted of iron last spring and nobody talks about why.",
  "Someone has been buying every candle for sale.",
];

const HOOKS = [
  { title: "The missing {role}", body: "{name}'s {role} has not been seen in three days. The last to see them says they went toward the {landmark} and did not come back. A reward is spoken of, quietly." },
  { title: "The lights under {name}", body: "Twice this month lights have shown from the {landmark} after dark. The {role} wants it looked into before the whole {size} decides it is a haunting." },
  { title: "A debt in {name}", body: "The {role} owes someone dangerous, and the collector arrives with the next caravan. They would rather pay strangers to make the problem go away." },
];

function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? key);
}

const SHOP_NAMES = ["{keeper}'s", "The Crooked", "The Honest", "The Old", "The Bright", "The Last"];
const SHOP_NOUNS: Record<SettlementShop["kind"], string[]> = {
  general: ["Sundries", "Stores", "Goods", "Provisions"],
  smith: ["Forge", "Anvil", "Smithy", "Ironworks"],
  apothecary: ["Apothecary", "Remedies", "Herbal", "Physic"],
  outfitter: ["Outfitters", "Packs and Ropes", "Wayfarer's", "Trading Post"],
  curiosities: ["Curiosities", "Wonders", "Oddments", "Antiquary"],
};

const SHOP_KINDS_BY_SIZE: Record<SettlementSize, SettlementShop["kind"][]> = {
  thorp: ["general"],
  hamlet: ["general"],
  village: ["general", "smith"],
  town: ["general", "smith", "apothecary", "outfitter"],
  city: ["general", "smith", "apothecary", "outfitter", "curiosities"],
};

// `taken`: the names already borne at the table (the heroes, the cast, the
// people the story plans): nobody new takes one, or any part of one, so a
// keeper is never "Tobin Marrow" beside the hero Tobin. `filled`: roles
// someone on the cast already has in this settlement, by their name: the town
// gets no second priest, and the smith it has keeps the smithy.
export function generateSettlement(input: {
  name?: string;
  size?: unknown;
  terrain?: unknown;
  genre?: string;
  seed?: number;
  taken?: readonly string[];
  // The heroes' names, which stay theirs when the pool runs dry: after dozens
  // of towns every name is borne by somebody, and a keeper was a "Marrow"
  // beside the hero Tobin Marrow.
  heroes?: readonly string[];
  filled?: ReadonlyArray<{ role: string; name: string }>;
}): Settlement {
  const size = normalizeSettlementSize(input.size);
  const terrain = normalizeSettlementTerrain(input.terrain);
  const genre = input.genre ?? "high_fantasy";
  const random = seededRandom(input.seed ?? seedFromText(`${input.name ?? ""}|${size}|${terrain}`));
  const name = (input.name ?? "").trim() || placeName(random, genre);
  const landmark = pick(random, LANDMARKS);
  const landmark2 = pick(random, LANDMARKS.filter((entry) => entry !== landmark));
  const filled = new Map((input.filled ?? []).map((entry) => [entry.role, entry.name]));
  const roles = ROLES_BY_SIZE[size];
  // Two people who share a name is a slip the seed can make; nobody at the
  // table should have to tell them apart, and a family name is shared only
  // when the pool runs out.
  const partsOf = (names: readonly string[] = []) => new Set(names.flatMap((entry) => entry.split(/\s+/u)).filter((entry) => entry.length > 2).map(textKey));
  const takenParts = partsOf([...(input.taken ?? []), ...(input.heroes ?? [])]);
  const heroParts = partsOf(input.heroes);
  const seen = new Set<string>();
  const used = new Set<string>();
  const draw = (): string => {
    let drawn = personName(random, genre);
    let spare = "";
    let settled = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const [first, last = ""] = drawn.split(" ");
      const clash = seen.has(drawn) || takenParts.has(textKey(first)) || takenParts.has(textKey(last));
      // Three Hestas and three of the Hollis family in a town of seven read
      // as a slip: a first or a family name comes round again only when the
      // draws keep landing on used ones.
      if (!clash && (attempt >= 20 || (!used.has(first) && !used.has(last)))) {
        settled = true;
        break;
      }
      if (!seen.has(drawn) && !heroParts.has(textKey(first)) && !heroParts.has(textKey(last))) {
        spare = drawn;
      }
      drawn = personName(random, genre);
    }
    drawn = settled ? drawn : spare || drawn;
    seen.add(drawn);
    for (const piece of drawn.split(" ")) used.add(piece);
    return drawn;
  };
  const npcs: NpcDraft[] = roles
    .filter((role) => !filled.has(role))
    .map((role) => ({
      name: draw(),
      voice: null,
      factionId: "",
      aliases: [],
      attitude: pick(random, ATTITUDES),
      trait: pick(random, TRAITS[role] ?? TRAITS.farmer),
      location: name,
      role,
      gender: "",
      personality: null,
      goals: {},
      relations: [],
      statBlock: STAT_BLOCKS[role] ?? "commoner",
    }));
  const grudging = npcs.filter((npc) => !KEEPER_ROLES.includes(npc.role));
  if (grudging.length && random() < 1 / 3) {
    pick(random, grudging).attitude = "hostile";
  }
  const shopSize: SettlementShop["size"] = size === "thorp" ? "hamlet" : size;
  const shops: SettlementShop[] = SHOP_KINDS_BY_SIZE[size].map((kind) => {
    const keeps = kind === "smith" ? ["smith"] : kind === "general" ? ["merchant", "innkeeper"] : [];
    const keeper = keeps.flatMap((role) => filled.get(role) ?? npcs.find((npc) => npc.role === role)?.name ?? [])[0];
    const keeperName = keeper ?? draw();
    const prefix = fill(pick(random, SHOP_NAMES), { keeper: keeperName.split(" ")[0] });
    return { name: `${prefix} ${pick(random, SHOP_NOUNS[kind])}`, kind, size: shopSize, keeper: keeperName };
  });
  const values = {
    name,
    size,
    roofs: ROOF_COUNT[size],
    landmark,
    landmark2,
    role: roles[1] ?? "innkeeper",
    role2: roles[2] ?? "elder",
  };
  const rumourTexts = new Set<string>();
  while (rumourTexts.size < 2) {
    rumourTexts.add(fill(pick(random, RUMOURS), values));
  }
  const rumours: RollTableEntry[] = [...rumourTexts].map((text, index) => ({ min: index + 1, max: index + 1, text }));
  const hook = pick(random, HOOKS);
  return {
    name,
    size,
    terrain,
    layoutDescription: fill(pick(random, LAYOUTS[terrain]), values),
    npcs,
    shops,
    rumours,
    hook: { title: fill(hook.title, values), body: fill(hook.body, values) },
  };
}
