// Travel spells as the server keeps them (issue 1352, Phase 3): Teleport,
// Teleportation Circle, Plane Shift, Word of Recall, Transport via Plants and
// Gate. Each one cast through the real slot path (src/lib/dm/cast-guard.ts)
// leaves a passage on the clock; the next move_party names where the party
// goes, and the server settles it there (src/lib/dm/magic-passage.ts): which
// plane it may reach, how many may go, and, for Teleport, the familiarity
// table's d100. The model calls nothing new and sends no new field.
//
// Pure: the rules and the words, no database and no dice of its own.

import { textKey } from "@/lib/language/text-logic";

export const PASSAGE_SPELLS = [
  "teleport",
  "teleportation circle",
  "plane shift",
  "word of recall",
  "transport via plants",
  "gate",
] as const;
export type PassageSpell = (typeof PASSAGE_SPELLS)[number];

export type PassageRule = {
  spell: PassageSpell;
  // The spell's name as the table reads it.
  label: string;
  // How many may go besides the caster: null for anyone who steps through.
  others: number | null;
  // The plane the destination must lie on.
  plane: "same" | "other" | "any";
  // Whether the caster is one of those who go.
  casterGoes: boolean;
};

// SRD 5.1, each spell's own words:
// - Teleport: "you and up to eight willing creatures", "on the same plane of
//   existence as you";
// - Teleportation Circle: "any creature that enters the portal", to a circle
//   "on the same plane of existence as you";
// - Plane Shift: "you and up to eight willing creatures", "to a different
//   plane of existence";
// - Word of Recall: "you and up to five willing creatures", to the sanctuary;
// - Transport via Plants: "any creature can step into the target plant", to
//   a plant "on the same plane of existence";
// - Gate: "anything that does so", "a precise location on a different plane".
export const PASSAGE_RULES: Record<PassageSpell, PassageRule> = {
  teleport: { spell: "teleport", label: "Teleport", others: 8, plane: "same", casterGoes: true },
  "teleportation circle": { spell: "teleportation circle", label: "Teleportation Circle", others: null, plane: "same", casterGoes: false },
  "plane shift": { spell: "plane shift", label: "Plane Shift", others: 8, plane: "other", casterGoes: true },
  "word of recall": { spell: "word of recall", label: "Word of Recall", others: 5, plane: "any", casterGoes: true },
  "transport via plants": { spell: "transport via plants", label: "Transport via Plants", others: null, plane: "same", casterGoes: false },
  gate: { spell: "gate", label: "Gate", others: null, plane: "other", casterGoes: false },
};

export function passageRuleFor(spell: string): PassageRule | null {
  const key = textKey(spell);
  return (PASSAGE_SPELLS as readonly string[]).includes(key) ? PASSAGE_RULES[key as PassageSpell] : null;
}

// How long after its casting a passage waits for the move that uses it, in
// minutes of the clock. Teleport and Plane Shift are instantaneous and the
// portals of a circle or a plant last a round; the margin is for the calls a
// turn makes between the cast and the move, never for a later scene.
export const PASSAGE_MINUTES = 10;

export function passageOpen(castAt: number, now: number): boolean {
  return now >= castAt && now - castAt <= PASSAGE_MINUTES;
}

// ---- Teleport ----

export const FAMILIARITIES = [
  "permanent circle",
  "associated object",
  "very familiar",
  "seen casually",
  "viewed once",
  "description",
  "false destination",
] as const;
export type Familiarity = (typeof FAMILIARITIES)[number];

export type TeleportOutcome = "mishap" | "similar" | "off" | "on";

// SRD 5.1, Teleport Familiarity: the top of the mishap, similar area and off
// target bands of the d100; anything higher is on target.
const BANDS: Record<Familiarity, [number, number, number]> = {
  "permanent circle": [0, 0, 0],
  "associated object": [0, 0, 0],
  "very familiar": [5, 13, 24],
  "seen casually": [33, 43, 53],
  "viewed once": [43, 53, 73],
  description: [43, 53, 73],
  "false destination": [50, 100, 100],
};

export function teleportOutcome(familiarity: Familiarity, d100: number): TeleportOutcome {
  const [mishap, similar, off] = BANDS[familiarity];
  return d100 <= mishap ? "mishap" : d100 <= similar ? "similar" : d100 <= off ? "off" : "on";
}

// Arrivals after which a place is "a place you have been very often": the
// app counts arrivals, not nights spent, so a home the party keeps coming
// back to is very familiar by its fourth return.
export const VERY_OFTEN = 4;

export type FamiliarityFacts = {
  // The caster knows the sigil of a permanent circle there.
  circle: boolean;
  // A traveller carries something taken from there.
  object: boolean;
  // Arrivals the clock has counted there (and at its parts).
  visits: number;
  // The place says it was visited (a place from before arrivals were counted).
  visited: boolean;
  // A place the party has stood next to: one of a visited place's connections.
  glimpsed: boolean;
};

// The SRD's familiarity, from what play has recorded: "very familiar" is a
// place visited very often, "seen casually" one seen more than once, which a
// stay of any length is; "viewed once" one seen from next door; anything else
// the party knows only by name or by the GM's telling, "description".
export function familiarityFrom(facts: FamiliarityFacts): Familiarity {
  if (facts.circle) {
    return "permanent circle";
  }
  if (facts.object) {
    return "associated object";
  }
  if (facts.visits >= VERY_OFTEN) {
    return "very familiar";
  }
  if (facts.visits >= 1 || facts.visited) {
    return "seen casually";
  }
  return facts.glimpsed ? "viewed once" : "description";
}

export type TeleportRoll = { rolls: number[]; mishaps: number; outcome: Exclude<TeleportOutcome, "mishap"> };

// The table rolled as written: a mishap hurts the travellers and "the GM
// rerolls on the table to see where you wind up (multiple mishaps can occur,
// dealing damage each time)". A false destination could mishap without end;
// past `limit` the party lands in a similar area.
export function rollTeleport(familiarity: Familiarity, d100: () => number, limit = 10): TeleportRoll {
  const rolls: number[] = [];
  let mishaps = 0;
  while (mishaps <= limit) {
    const face = d100();
    rolls.push(face);
    const outcome = teleportOutcome(familiarity, face);
    if (outcome !== "mishap") {
      return { rolls, mishaps, outcome };
    }
    mishaps += 1;
  }
  return { rolls, mishaps, outcome: "similar" };
}

const COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];

// Off target: "1d10 x 1d10 percent of the distance that was to be traveled",
// in a direction from a d8, 1 north and on round the compass.
export function offTarget(first: number, second: number, d8: number): { percent: number; direction: string } {
  return { percent: first * second, direction: COMPASS[(Math.max(1, Math.min(8, d8)) - 1) % 8] };
}

// ---- planes ----

// The planes SRD 5.1 names, for a rod's attunement or a Gate's far side. The
// Material Plane is home; a campaign's own planes are its realms of kind
// plane or demiplane, read beside these.
export const SRD_PLANES = [
  "Ethereal Plane",
  "Astral Plane",
  "Plane of Air",
  "Plane of Earth",
  "Plane of Fire",
  "Plane of Water",
  "Elemental Chaos",
  "Feywild",
  "Shadowfell",
  "Nine Hells",
  "Elysium",
  "Mechanus",
  "Arborea",
  "Beastlands",
  "Pandemonium",
] as const;

const within = (text: string, words: string) => {
  const key = textKey(words);
  return key !== "" && ` ${textKey(text)} `.includes(` ${key} `);
};

// The plane a text names, the longest name first so "Elemental Plane of
// Fire" is the Plane of Fire and not a word of it. `known` are the
// campaign's own plane realms.
export function planeNamed(text: string, known: readonly string[] = []): string | null {
  const names = [...known, ...SRD_PLANES].filter(Boolean).sort((a, b) => b.length - a.length);
  return names.find((name) => within(text, name)) ?? null;
}

// SRD 5.1 Plane Shift's component: "a forked, metal rod worth at least 250
// gp, attuned to a particular plane of existence". A rod on the sheet is
// attuned to the plane its name names; one with none named (a rod bought for
// the spell) is attuned to nothing yet.
export function rodPlanes(itemNames: readonly string[], known: readonly string[] = []): string[] {
  const planes = itemNames
    .filter((name) => within(name, "rod"))
    .map((name) => planeNamed(name, known))
    .filter((plane): plane is string => plane !== null);
  return [...new Set(planes)];
}

// ---- what a caster knows ----

// A sigil sequence learned is a story feature on the sheet; one found as
// loot is an item whose name holds "sigil" and the circle's place.
export const SIGIL_PREFIX = "Sigil sequence: ";
// Word of Recall's sanctuary, set by casting the spell there.
export const SANCTUARY_PREFIX = "Word of Recall sanctuary: ";

export function sigilLine(place: string): string {
  return `${SIGIL_PREFIX}${place}`.slice(0, 80);
}

export function sanctuaryLine(place: string): string {
  return `${SANCTUARY_PREFIX}${place}`.slice(0, 80);
}

// Whether lines from a sheet (its features and its items) hold the sigil of
// the circle at a place, or the sigil a circle crossing names.
export function knowsSigil(lines: readonly string[], place: string, sigil = ""): boolean {
  return lines.some((line) => within(line, "sigil") && ((place && within(line, place)) || (sigil !== "" && within(line, sigil))));
}

// The sanctuary a caster set, the last one written.
export function sanctuaryOf(featureNames: readonly string[]): string | null {
  const line = [...featureNames].reverse().find((name) => name.startsWith(SANCTUARY_PREFIX));
  return line ? line.slice(SANCTUARY_PREFIX.length).trim() || null : null;
}

// "An object taken from the desired destination": an item whose name says
// it came from the place ("Bed linen from the Royal Suite").
export function carriesObjectFrom(itemNames: readonly string[], place: string): boolean {
  return itemNames.some((name) => within(name, "from") && within(name, place) && !within(name, "sigil"));
}

// A casting of Word of Recall that sets the sanctuary rather than going to
// it: the first one, or one whose reason says so.
export function designatesSanctuary(reason: string): boolean {
  return /\b(designat|consecrat|dedicat)/i.test(reason);
}

// Whether a place says it holds a permanent teleportation circle.
export function holdsCircle(text: string): boolean {
  return /\b(teleportation|permanent) circle\b/i.test(text);
}
