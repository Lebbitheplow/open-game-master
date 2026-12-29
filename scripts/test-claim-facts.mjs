// True passages the claims reader had filed as something else, so the table
// lost them to a correction (full arc run 2026-12-28), and the false ones
// beside them that must still be caught. The sentences are the run's own.
import { describe, expect, test } from "vitest";
import { kneelsOnly, measureFigure, ownSwing, tellsWhatIsLeft, withinTheHour } from "../src/lib/dm/claim-facts-logic.ts";
import { guardOutcomes, ruleClaims, unrolledBlowAt } from "../src/lib/dm/engine-boundary.ts";
import { checkClaims } from "../src/lib/dm/claims-logic.ts";

const call = (id, name, args, result) => [
  { role: "assistant", tool_calls: [{ id, function: { name, arguments: JSON.stringify(args) } }] },
  { role: "tool", tool_call_id: id, content: JSON.stringify(result) },
];
const soldiers = [
  { id: "s1", name: "Converted Garrison Soldier 1", hp: 11, maxHp: 11, status: "alive" },
  { id: "s3", name: "Converted Garrison Soldier 3", hp: 11, maxHp: 11, status: "alive" },
];
const party = [{ id: "isk", name: "Isk of the Ninth Step", hp: 15 }, { id: "ode", name: "Ode Marrash", hp: 30 }];
const curator = { id: "c", name: "The Curator Ascendant", hp: 110, maxHp: 227, status: "alive" };
const context = (text, kinds) => ({
  kinds,
  text,
  attackRefs: new Set(),
  creatureRefs: new Set(["veteran"]),
  party: new Map([["isk", "Isk of the Ninth Step"]]),
  leveledSpells: new Set(),
  normalizeSpell: (name) => name.toLowerCase(),
  skills: new Set(),
  spent: new Map(),
  speakers: new Map(),
});

describe("what a quote does not say", () => {
  test("a knee on the ground is no drop, a body on the floor is", () => {
    expect(kneelsOnly("The soldier drops to one knee, barely standing")).toBe(true);
    expect(kneelsOnly("the veteran goes to his knees")).toBe(true);
    expect(kneelsOnly("He falls to his knees, then crumples to the glass")).toBe(false);
    expect(kneelsOnly("the soldier goes down and does not rise")).toBe(false);
  });
  test("a figure of distance or time is no wound", () => {
    expect(measureFigure("he's adjacent to Soldier 1 and Soldier 3, with 45 feet of movement", 45)).toBe(true);
    expect(measureFigure("mit 9 Metern Bewegung", 9)).toBe(true);
    expect(measureFigure("the blade takes 12, 30 feet from the door", 12)).toBe(false);
    expect(measureFigure("takes 8 damage", 8)).toBe(false);
    expect(measureFigure("takes 10 points and falls back 10 feet", 10)).toBe(false);
  });
  test("within the hour is how soon, an hour later is an hour", () => {
    expect(withinTheHour("she finds it within the hour")).toBe(true);
    expect(withinTheHour("An hour later the fog lifts")).toBe(false);
  });
  test("what is left of a turn does not end it", () => {
    for (const left of ["Wren's action is spent; her movement remains.", "Sarnivax has a bonus action and thirty feet of movement left.", "Isk has his full speed left this turn."]) {
      expect(tellsWhatIsLeft(left), left).toBe(true);
    }
    for (const over of ["Isk's turn is over.", "It is now Wren's turn.", "Ode ends her turn with her movement left unspent.", "The soldiers move next."]) {
      expect(tellsWhatIsLeft(over), over).toBe(false);
    }
  });
  test("a swing is its attacker's own only when nothing happens to them in it", () => {
    const others = ["Isk of the Ninth Step", "Converted Garrison Soldier 1"];
    expect(ownSwing("Soldier 1's two longsword swings go wide", "Converted Garrison Soldier 1", others)).toBe(true);
    expect(ownSwing("Isk slashes back, opening the soldier's side", "Converted Garrison Soldier 1", others)).toBe(false);
    expect(ownSwing("The soldier staggers as the blade bites", "Converted Garrison Soldier 1", others)).toBe(false);
  });
});

describe("the reader's claims, held to their quotes", () => {
  const kept = (claim, kinds) => checkClaims([claim], context(claim.quote, kinds));
  test("each of the run's false alarms is dropped, its true sibling kept", () => {
    expect(kept({ kind: "downed", target: "veteran", quote: "The veteran drops to one knee, barely standing" }, ["downed"])).toEqual([]);
    expect(kept({ kind: "downed", target: "veteran", quote: "The veteran crumples to the glass" }, ["downed"])).toHaveLength(1);
    expect(kept({ kind: "amount", of: "damage", value: 45, quote: "with 45 feet of movement" }, ["amount"])).toEqual([]);
    expect(kept({ kind: "elapsed", hours: 1, quote: "she finds it within the hour" }, ["elapsed"])).toEqual([]);
    expect(kept({ kind: "elapsed", hours: 3, quote: "Three hours pass on the glass" }, ["elapsed"])).toHaveLength(1);
    expect(kept({ kind: "turn_over", quote: "Wren's action is spent; her movement remains." }, ["turn_over"])).toEqual([]);
    expect(kept({ kind: "turn_over", quote: "Isk's turn ends." }, ["turn_over"])).toHaveLength(1);
  });
});

describe("blows ruled on by who swung", () => {
  const swept = guardOutcomes(
    call("1", "enemy_attack", { enemyId: "s1", targetCharacterId: "isk" }, { target: "Isk of the Ninth Step", hit: true, totalDamage: 8, swings: [{ hit: false }, { hit: false }, { hit: true, damage: 8 }] }),
    { enemies: soldiers, party },
    "english",
  );
  const miss = (quote) => [{ kind: "miss", target: "converted garrison soldier", quote }];
  test("an enemy round the server rolled is not sent back for its attacker's name (cap 1197)", () => {
    expect(unrolledBlowAt(miss("Soldier 1's two longsword swings go wide"), swept)).toBeNull();
    expect(ruleClaims(miss("Soldier 1's two longsword swings go wide"), swept)).toEqual([]);
  });
  test("a hero's blow nobody rolled is still sent back", () => {
    expect(unrolledBlowAt([{ kind: "hit", target: "converted garrison soldier", quote: "Isk slashes back, opening the soldier's side" }], swept)).not.toBeNull();
  });
  test("those a burst does not reach were never missed (cap 1127)", () => {
    const burst = guardOutcomes(call("1", "aoe_damage", { characterIds: ["isk"] }, { results: [{ target: "Isk of the Ninth Step", hp: "15/52" }] }), { enemies: soldiers, party }, "english");
    expect(unrolledBlowAt(miss("the fire falls short of the soldiers"), burst)).toBeNull();
    const quiet = guardOutcomes([], { enemies: soldiers, party }, "english");
    expect(unrolledBlowAt(miss("Isk's kick falls short of the soldiers"), quiet)).not.toBeNull();
  });
  test("a stun that did not take is no miss of the hit it rode on (cap 2325)", () => {
    const struck = guardOutcomes(call("1", "pc_attack", { characterId: "isk" }, { name: curator.name, target: curator.name, attacker: "Isk of the Ninth Step", hit: true, hp: "110/227", damage: 10 }), { enemies: [curator], party }, "english");
    const target = "curator ascendant";
    const stun = { kind: "miss", target, quote: "the stun does not take" };
    expect(ruleClaims([{ kind: "hit", target, quote: "Isk's shortsword opens a clean seam" }, stun], struck)).toEqual([]);
    expect(ruleClaims([stun], struck)).toHaveLength(1);
  });
  test("a miss told as a hit is still false (cap 2334)", () => {
    const missed = guardOutcomes(call("1", "pc_attack", { characterId: "isk" }, { name: curator.name, target: curator.name, attacker: "Isk of the Ninth Step", hit: false }), { enemies: [curator], party }, "english");
    expect(ruleClaims([{ kind: "hit", target: "curator ascendant", quote: "his blade opens the bronze" }], missed)).toHaveLength(1);
  });
  test("a blow the server's own sweep rolled is a real one (caps 2364, 2373)", () => {
    const blow = [{ kind: "hit", target: "isk of the ninth step", quote: "Isk takes the second slam square in the ribs and staggers" }];
    const live = { enemies: [curator], party };
    expect(unrolledBlowAt(blow, guardOutcomes([], { ...live, struck: [{ target: "Isk of the Ninth Step", by: curator.name, hit: true, damage: 23 }] }, "english"))).toBeNull();
    expect(unrolledBlowAt(blow, guardOutcomes([], live, "english"))).not.toBeNull();
  });
});
