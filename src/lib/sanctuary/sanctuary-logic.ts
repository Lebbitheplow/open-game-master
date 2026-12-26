// The sanctuary: where the creatures a player's characters gathered at the
// table (familiars, beast companions, drakes, story pets, mounts) live between
// adventures. Pure rules and words only: no database, no network, so the
// server routes and the page share them and a suite imports them directly.
//
// Two rules shape everything here:
//   - A bond only ever grows. Nothing hungers, sickens, runs off or dies of
//     neglect, and no streak can break: a pet game that punishes absence
//     turns a visit into a chore and a missed week into guilt.
//   - Most of a bond comes from the story: a creature met at the table,
//     carried into fights, ridden down the road. Care in the sanctuary adds a
//     little each day and then stops counting, so there is nothing to farm.

export const RESIDENT_KINDS = ["familiar", "beast_companion", "drake", "other", "mount"] as const;
export type ResidentKind = (typeof RESIDENT_KINDS)[number];

// What a creature is like to be around: which corner of the vale it keeps,
// what it eats, how it answers a hand.
export const FAMILIES = ["steed", "hound", "cat", "bird", "drake", "reptile", "critter", "spirit", "water", "bear", "beast"] as const;
export type Family = (typeof FAMILIES)[number];

// The corners of the painted vale (public/assets/ui/sanctuary-vale.webp).
export const ZONES = ["meadow", "woods", "tree", "branches", "pond", "hollow", "glade"] as const;
export type Zone = (typeof ZONES)[number];

import { namesPattern, textKey } from "@/lib/language/text-logic";

export const CARE_ACTIONS = ["pet", "treat", "groom", "play"] as const;
export type CareAction = (typeof CARE_ACTIONS)[number];

// How a stroke felt: slow and steady, or quick and lively.
export type Tone = "calm" | "brisk";

export const MOMENT_KINDS = ["met", "fought", "felled", "fell", "rode"] as const;
export type MomentKind = (typeof MOMENT_KINDS)[number];

// The words of the SRD's creature names (a pet's form is its stat block's
// name, a mount's its profile's), by the family each reads as. Order
// matters: a giant owl is a bird before it is anything giant, an owlbear is
// a bear (whole words: "owl" is not in it), a pseudodragon is a drake. A
// form named in another language matches none and is a plain beast, which
// only chooses its corner and its words.
const FAMILY_WORDS: ReadonlyArray<readonly [Family, ReadonlySet<string>]> = (
  [
    ["drake", "drake drakes pseudodragon dragon dragonet wyvern wyrmling"],
    ["spirit", "imp quasit sprite pixie wisp homunculus mephit spirit faerie"],
    ["bear", "bear owlbear badger boar wolverine"],
    ["steed", "horse horses pony mule donkey warhorse camel elk deer stag steed unicorn pegasus ox mastodon elephant rhinoceros goat ram"],
    ["bird", "owl hawk falcon eagle raven crow vulture parrot bird griffon gryphon hippogriff bat roc beak"],
    ["cat", "cat kitten panther lion tiger leopard lynx cougar jaguar sabre saber tooth"],
    ["hound", "dog hound wolf wolves mastiff jackal hyena fox coyote worg warg pup puppy"],
    ["water", "frog toad fish octopus crab seahorse otter eel shark quipper newt salamander"],
    ["reptile", "lizard snake serpent viper python crocodile tortoise turtle iguana gecko basilisk"],
    ["critter", "rat mouse mice weasel ferret spider scorpion beetle centipede rabbit hare squirrel hedgehog monkey ape baboon stirge"],
  ] as const
).map(([family, list]) => [family, new Set(list.split(" "))] as const);

export function familyOf(input: { form?: string | null; name?: string | null; kind?: ResidentKind | null; creatureType?: string | null }): Family {
  const said = new Set(`${textKey(input.form ?? "")} ${textKey(input.name ?? "")}`.split(" "));
  for (const [family, names] of FAMILY_WORDS) {
    if ([...names].some((word) => said.has(word))) {
      return family;
    }
  }
  if (input.kind === "drake") return "drake";
  if (input.creatureType === "celestial" || input.creatureType === "fey" || input.creatureType === "fiend") return "spirit";
  if (input.kind === "mount") return "steed";
  return "beast";
}

export const ZONE_OF: Readonly<Record<Family, Zone>> = {
  steed: "meadow",
  hound: "woods",
  cat: "tree",
  bird: "branches",
  drake: "hollow",
  reptile: "hollow",
  critter: "woods",
  spirit: "glade",
  water: "pond",
  bear: "woods",
  beast: "meadow",
};

// Each corner as a box on the painting, in percent of its width and height:
// where a resident may stand. Measured on the painting itself; the lower edge
// of each box is the ground nearest the viewer.
export const ZONE_BOXES: Readonly<Record<Zone, { x0: number; x1: number; y0: number; y1: number }>> = {
  // The near grass before the paddock fence, under the stable.
  meadow: { x0: 5, x1: 33, y0: 77, y1: 92 },
  // The open grass below the stone ring, toward the birches.
  woods: { x0: 70, x1: 94, y0: 80, y1: 94 },
  // The great oak's roots.
  tree: { x0: 54, x1: 63, y0: 61, y1: 68 },
  // Up in the oak.
  branches: { x0: 40, x1: 70, y0: 20, y1: 38 },
  // On the water.
  pond: { x0: 38, x1: 53, y0: 61, y1: 67 },
  // The ring of stones before the lantern-lit cave.
  hollow: { x0: 63, x1: 80, y0: 63, y1: 72 },
  // The standing stone and the birches on the far rise.
  glade: { x0: 84, x1: 96, y0: 41, y1: 50 },
};

// Nearer is larger: a resident on the far rise is drawn smaller than one in
// the grass at the front, so the painting keeps its depth.
export function depthScale(y: number): number {
  return Math.round((0.55 + 0.45 * Math.min(1, Math.max(0, (y - 30) / 60))) * 100) / 100;
}

export type Spot = { x: number; y: number };

// A small deterministic hash, so a resident stands in the same place on
// every device and every load until it wanders.
export function hashOf(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function unit(seed: string): number {
  return (hashOf(seed) % 10_000) / 10_000;
}

type Box = { x0: number; x1: number; y0: number; y1: number };

// The front of the vale, open grass from edge to edge. A corner holds two or
// three animals; the next to come stands here rather than on top of them.
export const OPEN_GRASS: Box = { x0: 7, x1: 93, y0: 84, y1: 97 };

function spotInBox(box: Box, seed: string): Spot {
  return {
    x: Math.round((box.x0 + unit(`${seed}:x`) * (box.x1 - box.x0)) * 10) / 10,
    y: Math.round((box.y0 + unit(`${seed}:y`) * (box.y1 - box.y0)) * 10) / 10,
  };
}

// A place to stand in a zone, from a seed: the resident's id and how many
// times it has wandered.
export function spotIn(zone: Zone, seed: string): Spot {
  return spotInBox(ZONE_BOXES[zone], seed);
}

// What a resident covers of the painting, in the painting's own hundredths:
// its round face with its name under it, standing on its spot (sanctuary.css
// .sanc-resident, at the width a laptop shows the vale).
const FOOT_WIDE = 11;
const faceTall = (y: number) => 21 * depthScale(y) + 6;

// How much of each other two residents hide, as a share of one: 0 when both
// faces and both names are in the clear.
export function overlapOf(a: Spot, b: Spot): number {
  const wide = Math.max(0, FOOT_WIDE - Math.abs(a.x - b.x)) / FOOT_WIDE;
  const tall = Math.max(0, Math.min(a.y, b.y) - Math.max(a.y - faceTall(a.y), b.y - faceTall(b.y)));
  return (wide * tall) / Math.min(faceTall(a.y), faceTall(b.y));
}

// A spot clear of the others: in the resident's own zone while that has room,
// then on the open grass, and in a vale too full for either, wherever the
// least is hidden.
export function clearSpot(zone: Zone, seed: string, others: readonly Spot[]): Spot {
  let best = spotIn(zone, seed);
  let least = Infinity;
  for (const box of [ZONE_BOXES[zone], OPEN_GRASS]) {
    for (let attempt = 0; attempt < 160; attempt += 1) {
      const spot = spotInBox(box, attempt === 0 ? seed : `${seed}:${attempt}`);
      const hidden = others.reduce((sum, other) => sum + overlapOf(spot, other), 0);
      if (hidden < least) {
        best = spot;
        least = hidden;
      }
      if (least === 0) return best;
    }
  }
  return best;
}

// Where each resident starts: clear of the ones already placed.
export function placeResidents(residents: ReadonlyArray<{ id: string; zone: Zone }>): Map<string, Spot> {
  const placed = new Map<string, Spot>();
  for (const resident of residents) {
    placed.set(resident.id, clearSpot(resident.zone, resident.id, [...placed.values()]));
  }
  return placed;
}

// ---- the bond ----

// What the story gives a bond: meeting is a lasting thing, a shared fight
// more, a road ridden together a little each day of it.
export const MOMENT_POINTS: Readonly<Record<MomentKind, number>> = {
  met: 3,
  fought: 3,
  felled: 2,
  fell: 3,
  rode: 1,
};

// Care counts for this many points a creature a day. Past it the creature
// still answers every touch; the bond simply waits for tomorrow.
export const CARE_PER_DAY = 3;

export const BOND_LEVELS = [
  { at: 0, name: "New friend" },
  { at: 6, name: "Curious" },
  { at: 16, name: "Trusting" },
  { at: 32, name: "Fond" },
  { at: 60, name: "Devoted" },
  { at: 100, name: "Inseparable" },
  { at: 160, name: "Kindred spirits" },
] as const;

export type BondLevelName = (typeof BOND_LEVELS)[number]["name"];

export type Bond = {
  points: number;
  // 1-based, for the hearts.
  level: number;
  name: BondLevelName;
  // The share of the way to the next level, 0 to 1; 1 at the top.
  progress: number;
  // Points still to go, or null at the top.
  toNext: number | null;
};

export function bondOf(points: number): Bond {
  const safe = Math.max(0, Math.floor(points));
  let index = 0;
  for (let at = 0; at < BOND_LEVELS.length; at += 1) {
    if (safe >= BOND_LEVELS[at].at) index = at;
  }
  const here = BOND_LEVELS[index];
  const next = BOND_LEVELS[index + 1];
  return {
    points: safe,
    level: index + 1,
    name: here.name,
    progress: next ? (safe - here.at) / (next.at - here.at) : 1,
    toNext: next ? next.at - safe : null,
  };
}

export function storyPoints(counts: Partial<Record<MomentKind, number>>): number {
  return MOMENT_KINDS.reduce((sum, kind) => sum + (counts[kind] ?? 0) * MOMENT_POINTS[kind], 0);
}

// The care a day still counts for, from the stored day and count; a new
// day starts fresh. `day` is a UTC date (YYYY-MM-DD).
export function careLeft(stored: { day: string; today: number }, today: string): number {
  return stored.day === today ? Math.max(0, CARE_PER_DAY - stored.today) : CARE_PER_DAY;
}

export function dayOf(date: Date | string): string {
  return (typeof date === "string" ? new Date(date) : date).toISOString().slice(0, 10);
}

// A visit after this long away is met at the gate.
export const WELCOME_BACK_DAYS = 3;

export function welcomesBack(lastVisitAt: string | null | undefined, now: Date): boolean {
  if (!lastVisitAt) return false;
  const away = now.getTime() - new Date(lastVisitAt).getTime();
  return Number.isFinite(away) && away >= WELCOME_BACK_DAYS * 86_400_000;
}

// ---- the creature's ways ----

// What it likes to eat, shown under the Treat button, and the lucide icon
// that draws it.
export const TREATS: Readonly<Record<Family, { label: string; icon: "apple" | "bone" | "fish" | "wheat" | "beef" | "bug" | "cookie" | "droplet" | "hexagon" }>> = {
  steed: { label: "Apple", icon: "apple" },
  hound: { label: "Bone", icon: "bone" },
  cat: { label: "Fish", icon: "fish" },
  bird: { label: "Seeds", icon: "wheat" },
  drake: { label: "Roast", icon: "beef" },
  reptile: { label: "Beetle", icon: "bug" },
  critter: { label: "Cheese", icon: "cookie" },
  spirit: { label: "Honey", icon: "droplet" },
  water: { label: "Minnow", icon: "fish" },
  bear: { label: "Honeycomb", icon: "hexagon" },
  beast: { label: "Treat", icon: "cookie" },
};

type Lines = Readonly<Record<"petCalm" | "petBrisk" | "treat" | "groom" | "play" | "welcome", readonly string[]>>;

// Every line carries {name}; the page translates each whole line, so no
// language has to assemble a sentence from parts.
export const REACTIONS: Readonly<Record<Family, Lines>> = {
  steed: {
    petCalm: ["{name} leans into your hand and lets out a long, contented snort."],
    petBrisk: ["{name} tosses its mane and nickers, nudging you for more."],
    treat: ["{name} crunches the apple and nuzzles your pocket for another.", "{name} takes the apple with soft lips, gentle as can be."],
    groom: ["You brush {name}'s coat until it gleams. It stands perfectly still, eyes half closed.", "{name} sighs as you work the burrs out of its mane."],
    play: ["{name} trots a lively circle around you, tail held high.", "{name} kicks up its heels and canters to the fence and back."],
    welcome: ["{name} whinnies from across the meadow and trots over to meet you."],
  },
  hound: {
    petCalm: ["{name} rolls onto its back and thumps its tail against the grass."],
    petBrisk: ["{name} wriggles with joy and licks your hand."],
    treat: ["{name} catches the bone in midair and trots off, very proud.", "{name} sits perfectly, waits, then wolfs down the bone."],
    groom: ["You comb out {name}'s fur. It leans its whole weight against your legs.", "{name} shakes out its freshly brushed coat and grins at you."],
    play: ["You throw a stick. {name} bounds after it and brings it straight back.", "{name} bows low, bounces sideways and dares you to chase it."],
    welcome: ["{name} spots you and comes bounding over, tail going wild."],
  },
  cat: {
    petCalm: ["{name} purrs, eyes slowly closing, and kneads the grass."],
    petBrisk: ["{name} bats at your hand, then rubs its cheek against your fingers."],
    treat: ["{name} accepts the fish with great dignity and a pleased little trill.", "{name} eats the fish, then washes its whiskers with care."],
    groom: ["{name} puts up with the brush, then decides it loves it and leans in.", "You smooth {name}'s fur. It answers with a slow blink."],
    play: ["You trail a ribbon through the grass. {name} wiggles, then pounces.", "{name} chases a dancing leaf and pretends it meant to miss."],
    welcome: ["{name} strolls over as if by accident and winds around your ankles."],
  },
  bird: {
    petCalm: ["{name} fluffs up its feathers and chirrs softly."],
    petBrisk: ["{name} hops along your arm and nibbles your sleeve."],
    treat: ["{name} picks the seeds from your palm one by one.", "{name} gulps the seeds and chirps for more."],
    groom: ["You smooth a ruffled feather. {name} preens beside you in reply.", "{name} bows its head so you can scratch behind its crest."],
    play: ["{name} swoops a wide loop over the pond and lands on your shoulder.", "You toss a pine cone. {name} snatches it out of the air."],
    welcome: ["{name} calls out and glides down to land beside you."],
  },
  drake: {
    petCalm: ["{name} rumbles warmly and a curl of smoke drifts from its nostrils."],
    petBrisk: ["{name} flicks its tail and chirps, scales warm under your hand."],
    treat: ["{name} seizes the roast and crunches it, bones and all.", "{name} warms the roast with a little breath of fire before eating."],
    groom: ["You polish {name}'s scales until they shine like new coins.", "{name} stretches its wings so you can reach the dusty bits."],
    play: ["{name} chases its own tail in a tight circle, then flops over.", "You toss a pebble. {name} snaps it out of the air and looks very pleased."],
    welcome: ["{name} puffs a happy smoke ring and waddles over to greet you."],
  },
  reptile: {
    petCalm: ["{name} basks under your hand, perfectly still and very content."],
    petBrisk: ["{name} flicks its tongue at you, curious."],
    treat: ["{name} snaps up the beetle in one quick gulp.", "{name} eyes the beetle, then makes it vanish."],
    groom: ["You brush the dust from {name}'s scales. It turns to show you the other side.", "{name} closes its eyes as you rub the ridge above them."],
    play: ["{name} scuttles a quick lap around the warm rocks.", "{name} chases a sunbeam across the stones."],
    welcome: ["{name} lifts its head from the warm stones and blinks at you."],
  },
  critter: {
    petCalm: ["{name} curls up in your palm, whiskers twitching."],
    petBrisk: ["{name} scampers up your arm and peeks out from your collar."],
    treat: ["{name} nibbles the cheese with tiny, serious bites.", "{name} stuffs its cheeks with cheese and squeaks its thanks."],
    groom: ["You smooth {name}'s fur with one finger. It washes its face to match.", "{name} sits up tall so you can brush its tummy."],
    play: ["{name} darts through the grass, then pops up right beside you.", "{name} rolls a hazelnut back and forth with you."],
    welcome: ["{name} pops out of the grass and scurries straight to you."],
  },
  spirit: {
    petCalm: ["{name} glimmers softly, and the air smells faintly of rain."],
    petBrisk: ["{name} giggles, flickers out, and reappears on your other side."],
    treat: ["{name} licks the honey from your fingertip and glows a little brighter.", "{name} hums a tiny tune as it savours the honey."],
    groom: ["You smooth the shimmer around {name}. It settles like a contented cat.", "{name} spins slowly so you can tidy every sparkle."],
    play: ["{name} leads you on a dance between the standing stones.", "{name} hides behind a mushroom and dares you to find it."],
    welcome: ["{name} brightens like a lantern when it sees you."],
  },
  water: {
    petCalm: ["{name} bobs up for a gentle scratch and blows a happy bubble."],
    petBrisk: ["{name} splashes you, delighted with itself."],
    treat: ["{name} snaps up the minnow with a flick of water.", "{name} circles the minnow once, then gulps it down."],
    groom: ["You rinse the pond weed from {name}. It wriggles happily.", "{name} floats on its back while you tidy it up."],
    play: ["{name} zips around the lily pads and leaps clear of the water.", "You trail your hand in the pond. {name} races it from end to end."],
    welcome: ["{name} surfaces with a splash, glad to see you."],
  },
  bear: {
    petCalm: ["{name} huffs, slumps against you and very nearly falls asleep."],
    petBrisk: ["{name} rolls onto its back, paws waving, asking for more scratches."],
    treat: ["{name} buries its nose in the honeycomb, delighted.", "{name} licks honey from its paws for a long, sticky while."],
    groom: ["You brush {name}'s thick coat. It rumbles like distant thunder.", "{name} leans into the brush so hard you both nearly topple."],
    play: ["{name} wrestles a log, then brings you the finest stick it can find.", "{name} rears up, waves its paws and flops down, proud of the show."],
    welcome: ["{name} ambles over and gives you a gentle, enormous nudge."],
  },
  beast: {
    petCalm: ["{name} leans into your hand and lets out a contented sigh."],
    petBrisk: ["{name} nudges your hand for more, eyes bright."],
    treat: ["{name} gobbles the treat and looks hopefully for another.", "{name} takes the treat gently and settles down to enjoy it."],
    groom: ["You brush {name} until it shines. It looks very proud of itself.", "{name} sighs happily as you work out a tangle."],
    play: ["{name} bounds around you in happy circles.", "{name} chases its shadow across the grass and comes back beaming."],
    welcome: ["{name} perks up and hurries over to greet you."],
  },
};

// The line a touch earns: the stroke's own feel for a pet, otherwise one of
// the action's lines in turn, so pressing the same button twice reads two
// different answers.
export function reactionLine(family: Family, action: CareAction, options: { tone?: Tone; turn?: number } = {}): string {
  const lines = REACTIONS[family];
  const pool = action === "pet" ? (options.tone === "brisk" ? lines.petBrisk : lines.petCalm) : lines[action];
  return pool[Math.abs(options.turn ?? 0) % pool.length];
}

export function welcomeLine(family: Family): string {
  return REACTIONS[family].welcome[0];
}

// A stroke is a pointer drawn across the creature: long enough to be a
// stroke and not a tap, and quick or slow by its speed (the pleasant human
// stroke is slow; a fast one reads as play, never as a mistake).
export const STROKE_MIN_PX = 90;
export const BRISK_PX_PER_MS = 1.1;

export function strokeTone(distancePx: number, elapsedMs: number): Tone | null {
  if (distancePx < STROKE_MIN_PX) return null;
  return distancePx / Math.max(1, elapsedMs) > BRISK_PX_PER_MS ? "brisk" : "calm";
}

// ---- memories from the story ----

// A name worth looking for in the story: a creature called "Wolf" would
// match every wolf the story ever mentioned, so only a given name is read.
export function hasOwnName(name: string, form: string): boolean {
  const key = textKey(name);
  return key.length >= 3 && key !== textKey(form);
}

const MAX_LINE = 240;

// The sentences of the story that name the creature, newest first, as the
// table read them: markdown marks dropped, each cut at a readable length.
export function storyLinesAbout(name: string, texts: readonly string[], max = 4): string[] {
  const wanted = name.trim();
  if (wanted.length < 3) return [];
  const pattern = namesPattern([wanted], "u");
  const found: string[] = [];
  const seen = new Set<string>();
  for (const text of texts) {
    const plain = text
      .replace(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g, "$1")
      .replace(/[*_`~]+/g, "")
      .replace(/^\s*[#>-]+\s*/gm, "");
    for (const raw of plain.split(/(?<=[.!?…])\s+|\n+/)) {
      const sentence = raw.trim();
      if (sentence.length < 12 || !pattern.test(sentence)) continue;
      const cut = sentence.length > MAX_LINE ? `${sentence.slice(0, MAX_LINE - 1).replace(/\s+\S*$/, "")}…` : sentence;
      const key = textKey(cut);
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(cut);
      if (found.length >= max) return found;
    }
  }
  return found;
}

// ---- where it came from ----

// The key a creature is known by in its owner's sanctuary: one per
// character, campaign and name, so a familiar dismissed and called back is
// the same friend, and a second character's owl is another.
export function residentKey(input: { campaignId: string; characterId: string; source: "pet" | "mount"; name: string }): string {
  return `${input.campaignId}:${input.characterId}:${input.source}:${textKey(input.name)}`;
}

export const KIND_LABELS: Readonly<Record<ResidentKind, string>> = {
  familiar: "Familiar",
  beast_companion: "Animal companion",
  drake: "Drake companion",
  other: "Pet",
  mount: "Mount",
};

// The painting job's words for one creature. Its form, never its name (a
// render model is not helped by a proper noun it has never seen), framed as
// the board's tokens are framed so the portrait also reads as a small circle
// (docs/art/token-readability.md).
export function creaturePortraitPrompt(input: { form: string; family: Family; creatureType?: string | null }): string {
  const subject = input.family === "drake" ? `${input.form}, a small dragon-like creature` : input.form;
  const aura =
    input.creatureType === "celestial"
      ? " A soft golden glow about it."
      : input.creatureType === "fey"
        ? " A faint shimmering fey glow about it."
        : input.creatureType === "fiend"
          ? " Small horns and a warm ember glow, mischievous but friendly."
          : "";
  return (
    `A storybook painted portrait of a ${subject}, a beloved adventurer's companion animal. ` +
    "Head and shoulders fill the frame, centred, a gentle friendly expression, looking toward the viewer. " +
    `Soft plain warm background, clear silhouette, painterly gouache, warm light.${aura}`
  );
}
