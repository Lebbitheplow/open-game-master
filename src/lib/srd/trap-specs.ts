// A trap as numbers the hazard engine runs (src/lib/dm/hazard-tools.ts
// apply_hazard with `trap`): how it is found and disarmed, an attack roll or
// a fall it makes first, damage nobody saves against, the save and the
// damage it resists, and the conditions it leaves. The SRD 5.1 sample traps
// (Running the Game, Traps) are written out below; a workshop trap is the
// same shape (src/lib/homebrew/hazard-data.ts). Pure.

import type { Ability } from "@/lib/schemas/sheet";
import { textKey } from "@/lib/language/text-logic";
import { isConditionNamed } from "@/lib/srd/feature-names";

export type TrapDamage = { dice: string; type: string };

export type TrapSpec = {
  kind: "mechanical" | "magic";
  trigger: string;
  // Finding it, and the check that makes it safe.
  spot?: { dc: number; skill: "perception" | "investigation" | "arcana" };
  disarm?: { dc: number; how: string };
  // An attack roll against each victim's AC; a miss does nothing.
  attackBonus?: number;
  // How many missiles one triggering looses, each its own attack, hit and
  // save against a creature picked at random among those in reach (Poison
  // Darts: four). Absent, one run per victim.
  volley?: number;
  // A fall into it (a pit): falling damage and prone, before the rest.
  fallFeet?: number;
  // Damage nobody saves against (a needle's prick, a dart that hit).
  hit?: TrapDamage[];
  // The save, the damage it halves (or turns away), and what a failure leaves.
  save?: { ability: Ability; dc: number; halfOnSave: boolean };
  damage?: TrapDamage;
  condition?: string;
  // Conditions on everyone it catches, save or not (a net's restraint).
  conditionsAlways?: string[];
  // How long a condition lasts, in rounds (10 a minute); absent, until removed.
  rounds?: number;
  // How a creature breaks a conditionsAlways hold with its action
  // (src/lib/dm/trap-escape.ts); absent, Strength against the save DC.
  escape?: { ability: "str" | "dex"; dc: number };
  // The condition a failed save leaves is the hold `escape` breaks, as a
  // conditionsAlways one is (a hunting trap's jaws close only on a failure).
  heldOnFail?: true;
  // What each failed escape check costs the creature held (a hunting trap's
  // jaws: "Each failed check deals 1 piercing damage").
  escapeHurts?: TrapDamage;
  summary: string;
};

export type SampleTrap = TrapSpec & { id: string; name: string };

const TRIP_WIRE = { spot: { dc: 10, skill: "perception" as const }, disarm: { dc: 15, how: "thieves' tools (an edged tool at disadvantage)" } };

export const SAMPLE_TRAPS: SampleTrap[] = [
  // SRD 5.1, Adventuring Gear, Hunting Trap: "A creature that steps on the
  // plate must succeed on a DC 13 Dexterity saving throw or take 1d4
  // piercing damage and stop moving. Thereafter, until the creature breaks
  // free of the trap, its movement is limited by the length of the chain
  // ... A creature can use its action to make a DC 13 Strength check,
  // freeing itself or another creature within its reach on a success. Each
  // failed check deals 1 piercing damage to the trapped creature." Gear, not
  // one of the sample traps, but sprung on a character the same way; the
  // GM once typed its save, damage and escape DC.
  {
    id: "hunting_trap", name: "Hunting Trap", kind: "mechanical", trigger: "stepping on the pressure plate between its steel jaws",
    save: { ability: "dex", dc: 13, halfOnSave: false }, damage: { dice: "1d4", type: "piercing" },
    condition: "caught in a hunting trap", heldOnFail: true, escape: { ability: "str", dc: 13 }, escapeHurts: { dice: "1", type: "piercing" },
    summary: "Steel jaws snap shut: a DC 13 Dexterity save or 1d4 piercing, and the creature stops, held to the trap's short chain. Its action and a DC 13 Strength check free it (or another within reach); each failed check deals 1 piercing.",
  },
  {
    id: "collapsing_roof", name: "Collapsing Roof", kind: "mechanical", trigger: "a trip wire 3 inches off the ground", ...TRIP_WIRE,
    save: { ability: "dex", dc: 15, halfOnSave: true }, damage: { dice: "4d10", type: "bludgeoning" },
    summary: "The ceiling collapses: DC 15 Dexterity save, 4d10 bludgeoning, half on a success; the floor becomes difficult terrain.",
  },
  {
    id: "falling_net", name: "Falling Net", kind: "mechanical", trigger: "a trip wire between two columns or trees", ...TRIP_WIRE,
    conditionsAlways: ["restrained"], save: { ability: "str", dc: 10, halfOnSave: false }, condition: "prone",
    escape: { ability: "str", dc: 10 },
    summary: "A net drops over a 10-foot square: everyone under it is restrained, and a DC 10 Strength save keeps them standing. A DC 10 Strength check frees one; the net has AC 10 and 20 hit points.",
  },
  {
    id: "fire_breathing_statue", name: "Fire-Breathing Statue", kind: "magic", trigger: "more than 20 pounds on a hidden pressure plate",
    spot: { dc: 15, skill: "perception" }, disarm: { dc: 13, how: "an iron spike under the pressure plate, or dispel magic (DC 13) on the statue" },
    save: { ability: "dex", dc: 13, halfOnSave: true }, damage: { dice: "4d10", type: "fire" },
    summary: "A 30-foot cone of fire from the statue: DC 13 Dexterity save, 4d10 fire, half on a success.",
  },
  {
    id: "simple_pit", name: "Simple Pit", kind: "mechanical", trigger: "walking onto the cloth over a 10-foot hole",
    spot: { dc: 10, skill: "perception" }, fallFeet: 10,
    summary: "A covered hole: a fall of 10 feet, 1d6 bludgeoning and prone.",
  },
  {
    id: "hidden_pit", name: "Hidden Pit", kind: "mechanical", trigger: "stepping on a false floor over a 10-foot pit",
    spot: { dc: 15, skill: "perception" }, disarm: { dc: 15, how: "an iron spike wedged between the lid and the floor" }, fallFeet: 10,
    summary: "A lid that swings open: a fall of 10 feet, 1d6 bludgeoning and prone.",
  },
  {
    // "identical to a hidden pit trap, with one key exception: the trap door
    // that covers the pit is spring-loaded. After a creature falls into the
    // pit, the cover snaps shut to trap its victim inside. A successful DC
    // 20 Strength check is necessary to pry the cover open." (issue #570,
    // EQP-04)
    id: "locking_pit", name: "Locking Pit", kind: "mechanical", trigger: "stepping on a spring-loaded false floor over a 10-foot pit",
    spot: { dc: 15, skill: "perception" }, disarm: { dc: 15, how: "an iron spike wedged between the lid and the floor; from inside, thieves' tools on the spring (DC 15 Dexterity) where it can be reached and seen" }, fallFeet: 10,
    conditionsAlways: ["shut in the pit"], escape: { ability: "str", dc: 20 },
    summary: "A hidden pit whose lid snaps shut: a fall of 10 feet, 1d6 bludgeoning and prone, and the victim is shut in until a DC 20 Strength check pries the lid open or the lid is smashed.",
  },
  {
    id: "spiked_pit", name: "Spiked Pit", kind: "mechanical", trigger: "falling into a pit lined with spikes",
    spot: { dc: 15, skill: "perception" }, fallFeet: 10, hit: [{ dice: "2d10", type: "piercing" }],
    summary: "A pit with sharpened spikes: the fall, and 2d10 piercing from the spikes.",
  },
  {
    id: "poisoned_spiked_pit", name: "Spiked Pit (poisoned)", kind: "mechanical", trigger: "falling into a pit lined with poisoned spikes",
    spot: { dc: 15, skill: "perception" }, fallFeet: 10, hit: [{ dice: "2d10", type: "piercing" }],
    save: { ability: "con", dc: 13, halfOnSave: true }, damage: { dice: "4d10", type: "poison" },
    summary: "The fall, 2d10 piercing from the spikes, and a DC 13 Constitution save against 4d10 poison, half on a success.",
  },
  {
    id: "poison_darts", name: "Poison Darts", kind: "mechanical", trigger: "more than 20 pounds on a hidden pressure plate",
    spot: { dc: 15, skill: "perception" }, disarm: { dc: 15, how: "an iron spike under the plate, or the holes stuffed with cloth or wax" },
    // "releasing four darts. Each dart makes a ranged attack with a +8 bonus
    // against a random target within 10 feet of the pressure plate."
    attackBonus: 8, volley: 4, hit: [{ dice: "1d4", type: "piercing" }],
    save: { ability: "con", dc: 15, halfOnSave: true }, damage: { dice: "2d10", type: "poison" },
    summary: "Four darts, each at a random creature within 10 feet of the plate, at +8 to hit: 1d4 piercing, then a DC 15 Constitution save against 2d10 poison, half on a success.",
  },
  {
    id: "poison_needle", name: "Poison Needle", kind: "mechanical", trigger: "opening the lock without its key",
    spot: { dc: 20, skill: "investigation" }, disarm: { dc: 15, how: "thieves' tools" },
    hit: [{ dice: "1", type: "piercing" }, { dice: "2d10", type: "poison" }],
    save: { ability: "con", dc: 15, halfOnSave: false }, condition: "poisoned", rounds: 600,
    summary: "A needle in the lock: 1 piercing and 2d10 poison, and a DC 15 Constitution save or poisoned for 1 hour.",
  },
  {
    // "A successful DC 20 Intelligence (Arcana) check reveals that the mouth
    // contains a sphere of annihilation ... A successful dispel magic (DC
    // 18) removes this enchantment." The sphere's touch is the magic item's
    // 4d10 force; a creature wholly inside is obliterated, the GM's to
    // narrate (issue #570, EQP-04).
    id: "sphere_of_annihilation", name: "Sphere of Annihilation", kind: "magic", trigger: "reaching or crawling into the dark mouth of a carved stone face",
    spot: { dc: 20, skill: "arcana" }, disarm: { dc: 18, how: "dispel magic (DC 18) removes the enchantment that draws creatures in; the sphere itself stays" },
    hit: [{ dice: "4d10", type: "force" }],
    summary: "A sphere of annihilation in a stone face's mouth: touching the darkness deals 4d10 force; a creature that goes wholly inside is obliterated. A DC 20 Arcana check knows it for what it is.",
  },
  {
    id: "rolling_sphere", name: "Rolling Sphere", kind: "mechanical", trigger: "20 or more pounds on a pressure plate",
    spot: { dc: 15, skill: "perception" }, disarm: { dc: 15, how: "an iron spike under the pressure plate" },
    save: { ability: "dex", dc: 15, halfOnSave: false }, damage: { dice: "10d10", type: "bludgeoning" }, condition: "prone",
    summary: "A 10-foot stone sphere: a DC 15 Dexterity save or 10d10 bludgeoning and knocked prone. A DC 20 Strength check slows it by 15 feet.",
  },
];

export function findSampleTrap(name: string): SampleTrap | null {
  const key = name.trim().toLowerCase();
  return SAMPLE_TRAPS.find((trap) => textKey(trap.name) === textKey(name) || trap.id === key.replace(/[^a-z]+/g, "_")) ?? null;
}

// Whether what a failed save leaves holds the creature until it breaks free:
// a restraint or a grapple the trap gives no rounds, as a falling net's and
// a hunting trap's jaws hold, broken by a check (src/lib/dm/trap-escape.ts).
// Without it a workshop trap's "On a failure, also restrained" with no
// duration lasted forever: no rest ends a trap's condition and the model may
// not lift one the engine keeps (src/lib/dm/ai-gate.ts). Any other condition
// is no grip to strain against (SRD 5.1, Conditions): a poisoned or blinded
// creature has nothing to break free of, and a paralyzed or unconscious one
// cannot act to try.
type FailureFields = { condition?: string; rounds?: number; save?: unknown; heldOnFail?: boolean };
export function failureHolds(trap: FailureFields): boolean {
  return Boolean(trap.save) && !trap.rounds && isConditionNamed(trap.condition ?? "", "restrained", "grappled");
}

// How long any other condition a failed save leaves lasts when the trap
// gives it no rounds: 1 minute, as a 1-minute effect's condition does. A
// save repeated at each turn's end is no way a trap's condition ends on a
// character (src/lib/dm/trap-run.ts), and without a time it never ended at
// all. Prone needs none (standing up ends it), nor a hold the trap names
// (the Hunting Trap's heldOnFail).
export const TRAP_CONDITION_ROUNDS = 10;
export function failureLapses(trap: FailureFields): boolean {
  const condition = trap.condition?.trim() ?? "";
  return Boolean(trap.save && condition) && !trap.rounds && !trap.heldOnFail && !failureHolds(trap) && !isConditionNamed(condition, "prone");
}

// A workshop trap as the engine plays it, worked out each time it is read
// and never stored, so an edit to its condition or rounds is never answered
// by what an earlier save worked out: a failure's hold (above), a failure's
// other condition its minute, and damage set with no save to halve it dealt
// to everyone it catches, as its unsaved hit is. With no save, trap-run.ts
// and enemy-trap.ts stopped before the save's damage, so a trap whose form
// said "Save: none" and 2d10 piercing dealt nothing.
export function playableTrap<T extends TrapSpec>(trap: T): T {
  const timed = failureLapses(trap) ? { ...trap, rounds: TRAP_CONDITION_ROUNDS } : trap;
  const held = failureHolds(timed) && !timed.heldOnFail ? { ...timed, heldOnFail: true as const } : timed;
  return !held.save && held.damage ? { ...held, hit: [...(held.hit ?? []), held.damage], damage: undefined } : held;
}
