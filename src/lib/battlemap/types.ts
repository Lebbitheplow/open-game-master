// Tactical battle map primitives. Terrain is a row-major string, one char
// per tile, so it stores and diffs cheaply and serializes for the DM prompt
// as-is. All modules in this directory except view.ts are pure (no DB) so
// the scripts/test-battlemap-*.mjs suites can drive them directly.

export const TILE_FEET = 5;

export const TERRAIN = {
  floor: ".",
  wall: "#",
  water: "~",
  difficult: ",",
  door: "+",
  // A low wall, fence or chasm edge: nothing walks through it, everything
  // sees over it, and a creature directly behind it has half cover.
  lowwall: "|",
  // A surface crossed by climbing (a ladder, a rope, a scree slope, a rough
  // wall): every foot costs two unless the mover has a climbing speed or
  // Second-Story Work (SRD 5.1, Climbing, Swimming, and Crawling).
  climb: "^",
  // A drop too deep to climb out of in a fight (a canyon, an abyss, the gap
  // a bridge spanned). Nothing blocks sight or gives cover over it; a flyer
  // crosses it, and a creature that is not flying when it ends up over it
  // falls the map's drop depth and leaves the board (src/lib/dm/drops.ts).
  chasm: "_",
  // A hole ten feet deep (PIT_FEET): a floor that opened, a dug trap. A
  // creature climbs down into it and out again at a climb's price, and one
  // that is dropped or pushed into it falls the ten feet and lies there,
  // still in the fight (src/lib/dm/drops.ts).
  pit: "&",
  // The three below are what a GM paints and players do not see. The
  // engine never meets them: effectiveTerrain (scene.ts) hands it the ground
  // each one is, as it hands it a wall for a locked door, and the players'
  // projection draws them as what they look like until the party finds them
  // (src/lib/battlemap/unseen.ts).
  //
  // Solid footing over the drop that nobody can see: clear ground to the
  // engine, the drop to a party that has not found it.
  platform: "=",
  // A wall nobody can see: a wall to movement, attacks and spells, nothing
  // to sight (as a wall of force is), and the ground around it to a party
  // that has not found it. A flyer bumps into it.
  unseenwall: "*",
  // Polished stone or still liquid that shows the unseen: a mirror wall is a
  // wall and a mirror pool is water to the engine, and every unseen square
  // in a mirror's own line of sight is shown to whoever sees the mirror.
  mirrorwall: "%",
  mirrorpool: ":",
} as const;

// What the engine runs each painted character as (scene.ts effectiveTerrain).
// A character absent here is already the engine's own.
export const ENGINE_GROUND: Readonly<Record<string, string>> = {
  [TERRAIN.platform]: TERRAIN.floor,
  [TERRAIN.unseenwall]: TERRAIN.wall,
  [TERRAIN.mirrorwall]: TERRAIN.wall,
  [TERRAIN.mirrorpool]: TERRAIN.water,
};

// The painted characters a party may not have found yet.
export function isUnseen(ch: string): boolean {
  return ch === TERRAIN.platform || ch === TERRAIN.unseenwall;
}

export function isMirror(ch: string): boolean {
  return ch === TERRAIN.mirrorwall || ch === TERRAIN.mirrorpool;
}

// The drop, as painted or as the engine runs it: an unseen platform is no
// drop (it holds whoever steps on it), whatever it looks like.
export function isDrop(ch: string): boolean {
  return ch === TERRAIN.chasm;
}

// The depth of every pit (SRD 5.1, Traps: a simple pit is 10 feet deep, 1d6
// falling damage). Deeper than that is a chasm.
export const PIT_FEET = 10;

// Ground that opens under whoever stands on it.
export function isOpening(ch: string): boolean {
  return ch === TERRAIN.chasm || ch === TERRAIN.pit;
}

export type AmbientLight = "bright" | "dim" | "dark";

export type XY = { x: number; y: number };

// A static light source placed at map generation (brazier, campfire).
// Radii are in tiles, Chebyshev distance.
export type MapLight = {
  x: number;
  y: number;
  brightRadius: number;
  dimRadius: number;
};

// "pc" and "enemy" are combatants the engine owns: their ref_id points at a
// character sheet or an encounter enemy, and encounter math, targeting and
// initiative all read them. "npc" and "prop" are the DM's own furniture: a
// shopkeeper standing in the doorway, a barrel, a brazier. They carry no
// stat block, so nothing in the rules engine can target them by accident,
// which is exactly why they are their own kinds rather than enemies with
// zero hit points.
export const TOKEN_KINDS = ["pc", "enemy", "npc", "prop"] as const;
export type TokenKind = (typeof TOKEN_KINDS)[number];

// The kinds a DM may place and remove by hand.
export const ADHOC_TOKEN_KINDS = ["npc", "prop"] as const;
export type AdhocTokenKind = (typeof ADHOC_TOKEN_KINDS)[number];

// How a token is getting about right now. Walking is the default; flying
// lifts it over the ground (tremorsense misses it, the board draws it
// raised); burrowing sinks it (set by the set_movement tool, by Wild Shape
// into a flying form, or by the DM).
export const TOKEN_MOVEMENTS = ["walk", "fly", "burrow"] as const;
export type TokenMovement = (typeof TOKEN_MOVEMENTS)[number];

export type BattleToken = {
  id: string;
  kind: TokenKind;
  // character_sheets.id for PCs, encounter_enemies.id for enemies.
  refId: string;
  name: string;
  x: number;
  y: number;
  // Movement budget already spent on the combatant's turn under way, in
  // tile-cost units. It refills as each of its turns starts and at every
  // round wrap (src/lib/db/battle-maps.ts).
  movedThisRound: number;
  // Carried light (torch/lantern): bright radius in tiles, 0 = none.
  lightRadius: number;
  // Where its dim light ends, in tiles from the bearer (carriedDimRadius).
  // A lamp's reaches three times its bright light, not twice (issue #570,
  // EQP-03); 0 or absent is a light stored before sources had their own,
  // which keeps the old reading of twice the bright radius.
  lightDimRadius?: number;
  // When that light gutters out, as a clock instant, and how long it had
  // when lit (docs/vtt-parity-implementation-plan.md 7.3). 0 = it does not
  // burn down.
  burnsUntil: number;
  lightMinutes: number;
  // Kept off the players' board by the DM: an ambusher in the rafters, a
  // trap that has not sprung. One flag covers the map and the initiative
  // tracker, because a creature the party has not met should not be visible
  // in either (src/lib/db/encounters.ts).
  hidden: boolean;
  // The painted object this token is drawn as (public/assets/props), for the
  // DM's own furniture placed with a prepared map; "" draws the plain figure.
  stamp?: string;
  movement: TokenMovement;
};

// How far a token's carried light reaches as dim light, in tiles. Most
// sources print dim light for as far again as the bright (a torch 20 and 20
// more), so a light stored with no dim radius of its own reads that way and
// an old campaign's board does not change.
export function carriedDimRadius(token: Pick<BattleToken, "lightRadius" | "lightDimRadius">): number {
  if (token.lightRadius <= 0) {
    return 0;
  }
  return token.lightDimRadius && token.lightDimRadius > 0 ? Math.max(token.lightDimRadius, token.lightRadius) : token.lightRadius * 2;
}

export function tileIndex(width: number, x: number, y: number): number {
  return y * width + x;
}

export function inBounds(width: number, height: number, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < width && y < height;
}

export function tileAt(terrain: string, width: number, x: number, y: number): string {
  return terrain[tileIndex(width, x, y)] ?? TERRAIN.wall;
}

// Whether nothing on foot may stand on or walk through the square: what every
// placement asks (a spawn, a deploy, a teleport, a summon, a shove's
// landing). The drop is in it: a creature put there would only fall. A
// painted unseen wall or mirror wall is a wall here too, so the painter's
// checks read the GM's own drawing the way the engine reads its terrain.
export function blocksMove(ch: string): boolean {
  return (
    ch === TERRAIN.wall ||
    ch === TERRAIN.lowwall ||
    ch === TERRAIN.chasm ||
    ch === TERRAIN.unseenwall ||
    ch === TERRAIN.mirrorwall
  );
}

// The same question for a creature in the air: a fence and a drop are
// nothing to it.
export function blocksMoveFor(ch: string, flying: boolean): boolean {
  return (
    ch === TERRAIN.wall ||
    ch === TERRAIN.unseenwall ||
    ch === TERRAIN.mirrorwall ||
    (!flying && (ch === TERRAIN.lowwall || ch === TERRAIN.chasm))
  );
}

// What keeps two parts of a map apart for the painter's "nobody walled off"
// checks: a wall or a fence. A drop is crossed by a jump, a flight or the
// platforms over it, so a canyon between the party and the foe is a map the
// GM meant to draw (paint.ts, template.ts, rulesets/validate.ts).
export function sealsPassage(ch: string): boolean {
  return blocksMove(ch) && ch !== TERRAIN.chasm;
}

export function blocksSight(ch: string): boolean {
  return ch === TERRAIN.wall || ch === TERRAIN.mirrorwall;
}

// Cost in budget units to STEP ONTO a tile. Walls are handled by
// blocksMove before cost is consulted. Water costs double for anyone
// without a swimming speed (SRD 5.1, Climbing, Swimming, and Crawling).
//
// Land's Stride (druid 6 Circle of the Land, ranger 8): nonmagical difficult
// terrain costs no extra movement; the board's difficult tiles are all
// nonmagical (rubble, undergrowth).
//
// The object form also carries how the mover gets past other creatures
// (SRD 5.1, Moving Around Other Creatures): `passable` holds the occupied
// squares it may move through but not end in (an ally's, a hostile's two
// sizes apart, any larger creature's for Halfling Nimbleness), each costing
// double as difficult terrain; `squeeze` lets a creature larger than one
// square squeeze where one size smaller fits, at double cost.
export type MoveTraits =
  | boolean
  | {
      swims?: boolean;
      landStride?: boolean;
      // Difficult terrain of any kind, the board's and a spell's, costs no
      // extra: Mobile on a turn its holder Dashed (src/lib/srd/feat-moves.ts).
      anyGround?: boolean;
      climbs?: boolean;
      // In the air: the ground below costs nothing extra, whatever it is.
      flies?: boolean;
      // A centaur's Equine Build: each foot climbed costs 4 more, so a climb
      // square costs 5 (a climbing speed still makes it 1).
      hardClimb?: boolean;
      passable?: Set<number>;
      squeeze?: boolean;
      // What a spell area makes of a step (src/lib/battlemap/zones.ts
      // zoneStepCost): the step's cost from square `from` (-1 unknown) onto `to`.
      zoneStep?: (from: number, to: number, cost: number) => number;
      // Crawling while prone: every square moved costs one more on top of
      // what it costs on foot, so rough ground crawled costs 3 (SRD 5.1,
      // Being Prone).
      crawl?: boolean;
      // A character's own walk may end one step past the edge, onto what
      // looks like the drop: a platform nobody has found holds them, and
      // open air drops them (src/lib/dm/drops.ts). Never through the drop,
      // never for a creature the engine walks (an enemy keeps to the ground
      // it knows), and only a mover of one square.
      brink?: boolean;
    };

// The same traits for a prone creature crawling (SRD 5.1, Being Prone).
export function crawlingTraits(traits: MoveTraits): MoveTraits {
  return typeof traits === "object" ? { ...traits, crawl: true } : { swims: traits, crawl: true };
}

// The same traits for a character's own walk, which may end one step off the
// edge (MoveTraits.brink).
export function withBrink(traits: MoveTraits): MoveTraits {
  return typeof traits === "object" ? { ...traits, brink: true } : { swims: traits, brink: true };
}

// What crawling adds to each square of a walk: one, or nothing on foot.
export function crawlExtra(traits: MoveTraits): number {
  return typeof traits === "object" && traits.crawl ? 1 : 0;
}

export function moveCost(ch: string, traits: MoveTraits = false): number {
  if (typeof traits === "object" && traits.flies) {
    return 1;
  }
  const swims = typeof traits === "boolean" ? traits : Boolean(traits.swims);
  if (ch === TERRAIN.water || ch === TERRAIN.mirrorpool) {
    return swims ? 1 : 2;
  }
  if (ch === TERRAIN.climb || ch === TERRAIN.pit) {
    return typeof traits === "object" && traits.climbs ? 1 : typeof traits === "object" && traits.hardClimb ? 5 : 2;
  }
  const stride = typeof traits === "object" && Boolean(traits.landStride || traits.anyGround);
  return ch === TERRAIN.difficult && !stride ? 2 : 1;
}

// The same for a step whose start is known. A pit is climbed at its rim, down
// and up alike; along its floor nobody climbs. `from` null: not known, and
// the square stepped onto speaks for itself.
export function stepCost(from: string | null, to: string, traits: MoveTraits = false): number {
  if (from !== TERRAIN.pit) {
    return moveCost(to, traits);
  }
  return to === TERRAIN.pit ? 1 : Math.max(moveCost(to, traits), moveCost(TERRAIN.pit, traits));
}

// A character's walking traits from their features: a swimming speed, Land's
// Stride.
//
// Unarmored Movement at monk 9 (SRD 5.1): "you gain the ability to move along
// vertical surfaces and across liquids on your turn without falling during
// the move". The board's water and its climbs cost such a monk what open
// ground does; a wall with no climb drawn on it has no height here and stays
// the GM's.
export function moveTraitsFrom(features: Array<{ name: string }> = []): MoveTraits {
  const surfaces = features.some((feature) => /^unarmored movement improvement\b/i.test(feature.name.trim()));
  return {
    swims: surfaces || swimsFrom(undefined, features),
    landStride: features.some((feature) => /^land's stride\b/i.test(feature.name.trim())),
    climbs: surfaces || climbsFrom(undefined, features),
  };
}

// Whether a creature climbs at its normal cost: a stat block's "climb 30
// ft.", a feature naming a climbing speed, or Second-Story Work (Thief 3:
// "climbing no longer costs you extra movement").
export function climbsFrom(speedText: string | undefined, features: Array<{ name: string }> = []): boolean {
  return (
    /\bclimb\b/i.test(speedText ?? "") ||
    features.some((feature) => /climb(ing)? speed|^second-story work\b/i.test(feature.name.trim()))
  );
}

// The squares a mover may pass through, and the doubling a creature's space
// costs, read from a MoveTraits.
export function passableOf(traits: MoveTraits): Set<number> | null {
  return typeof traits === "object" && traits.passable ? traits.passable : null;
}

// Whether a creature has a swimming speed: a stat block's "swim 40 ft.",
// a character's racial or class feature that grants one.
export function swimsFrom(speedText: string | undefined, features: Array<{ name: string }> = []): boolean {
  return /\bswim\b/i.test(speedText ?? "") || features.some((feature) => /swim(ming)? speed|\bswimmer\b/i.test(feature.name));
}

export function chebyshev(ax: number, ay: number, bx: number, by: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

// A creature's flying speed in feet, or null when it has none (SRD 5.1: only
// a creature with a flying speed takes to the air). A stat block's "fly 60
// ft."; for a character, the Fly spell's 60 feet ("flying"), a feature that
// names a flying speed or wings, or a Wild Shape form (its flight was judged
// when the form was taken).
// A creature's flying speed: its block's printed fly, the Fly spell, a
// feature that names one, or wings (a Draconic sorcerer's Dragon Wings) at
// the walking speed.
export function flyingSpeedOf(input: {
  speedText?: string;
  conditions?: string[];
  features?: Array<{ name: string }>;
  wildShaped?: boolean;
  walkingFeet?: number;
  // The flying speed a worn item gives (SRD 5.1, Winged Boots: "a flying
  // speed equal to your walking speed"), from src/lib/srd/magic-items.ts
  // itemSpeeds; the better of it and the creature's own.
  worn?: number;
  // Wearing body armor: Dragon Wings cannot come through it (SRD 5.1).
  armored?: boolean;
  // Wearing medium or heavy armor: a lineage's flight that says "not while
  // wearing medium or heavy armor" (an aarakocra's) is grounded.
  bulkyArmor?: boolean;
}): number | null {
  const grounded = (feature: { name: string }) => Boolean(input.bulkyArmor) && /not while wearing medium or heavy armou?r/i.test(feature.name);
  const own = ownFlyingSpeed({ ...input, features: (input.features ?? []).filter((feature) => !grounded(feature)) });
  return input.worn ? Math.max(own ?? 0, input.worn) : own;
}

const FEATURE_FLIGHT = new Map<string, number>([["flying (writhing tide)", 10]]);

function ownFlyingSpeed(input: Parameters<typeof flyingSpeedOf>[0]): number | null {
  const printed = /\bfly\s+(\d+)/i.exec(input.speedText ?? "");
  if (printed) {
    return Number(printed[1]);
  }
  // A flight that names its feet (an Experimental Elixir's "flying (10 ft)")
  // flies that far, not the Fly spell's 60.
  const stated = (input.conditions ?? []).map((entry) => /^flying \((\d+) ?(?:ft|feet)\.?\)$/i.exec(entry.trim())).find(Boolean);
  if (stated) {
    return Number(stated[1]);
  }
  // A flying speed a feature gives at its own number, laid as "flying
  // (<feature>)": Writhing Tide's swarm carries its ranger 10 feet, not the
  // Fly spell's 60.
  const fromFeature = (input.conditions ?? []).map((entry) => FEATURE_FLIGHT.get(entry.trim().toLowerCase())).find((feet) => feet !== undefined);
  if (fromFeature !== undefined) {
    return fromFeature;
  }
  if ((input.conditions ?? []).some((entry) => /^flying\b|^fly \(spell\)$/i.test(entry.trim()))) {
    return 60;
  }
  // Gaseous Form's mist flies 10 feet, Wind Walk's cloud 300 (SRD 5.1).
  const mist = (input.conditions ?? []).map((entry) => entry.trim().toLowerCase());
  if (mist.includes("gaseous form") || mist.includes("wind walk")) {
    return mist.includes("wind walk") ? 300 : 10;
  }
  // Wings a feature brings out and puts away fly only while out, as the
  // condition of their name says (issue #833): a Draconic sorcerer's Dragon
  // Wings (a bonus action, at the current speed, never through armor:
  // src/lib/dm/draconic-spends.ts), a Divine Soul's Otherworldly Wings (30
  // feet), an Ascendant Dragon monk's Wings Unfurled. Read as wings, each
  // flew for good from the level it came.
  for (const [condition, feet] of MANIFESTED_WINGS) {
    if (mist.includes(condition) && !(condition === "dragon wings" && input.armored)) {
      return feet ?? input.walkingFeet ?? 30;
    }
  }
  const named = (input.features ?? []).map((feature) => /flying speed(?: of)? (\d+)/i.exec(feature.name)).find(Boolean);
  if (named) {
    return Number(named[1]);
  }
  const winged = (input.features ?? []).some(
    // An aasimar's Celestial Revelation names its Heavenly Wings in its
    // line; they fly only while that form is held (MANIFESTED_WINGS).
    (feature) => /\bwings?\b|flying speed/i.test(feature.name) && !MANIFESTED_WINGS.has(feature.name.trim().toLowerCase()) && !/^celestial revelation\b/i.test(feature.name.trim()),
  );
  if (winged || input.wildShaped) {
    return input.walkingFeet ?? 30;
  }
  return null;
}

// The features whose wings come out only while their condition is held, and
// the flying speed they give (null: the walking speed).
const MANIFESTED_WINGS = new Map<string, number | null>([
  ["dragon wings", null],
  ["otherworldly wings", 30],
  ["wings unfurled", null],
  ["celestial revelation: heavenly wings", null],
  // A Phantom's Ghost Walk: "spectral for 10 minutes with a 10-foot fly
  // speed" (no wings, the same reading: a flying speed while the condition
  // is held).
  ["ghost walk", 10],
]);
