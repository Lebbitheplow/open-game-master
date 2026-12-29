// Morale, the rules (issue 1501, step 1): when a side's nerve is tested, who
// tests it, and how hard the test is. The engine spots the moment in the
// damage code and rolls each survivor's Wisdom save itself
// (src/lib/dm/morale.ts); a creature that fails is broken, and from then on
// it runs or yields.
//
// Pure: no database and no dice, so scripts/test-morale-logic.mjs loads it
// directly.
import type { CreatureType } from "@/lib/bestiary/creature-type";
import type { LeadFalls } from "@/lib/dm/lead-ways-logic";

// The save a tested creature makes: Wisdom against a flat 10, and against 15
// when the test is the leader falling ("harder when the leader has just
// fallen"). Both are first numbers, to be tuned after live play: if fights
// run too short these are what changes, not a setting.
export const MORALE_DC = 10;
export const MORALE_DC_LEADER_FELL = 15;

// A lone creature is tested when a blow takes it to a quarter of its hit
// points or under: the line the engine's own "near death" is drawn at
// (src/lib/bestiary/health.ts). Each enemy rolls its own hit points, so the
// line is read off its own maximum.
export const BADLY_HURT = 0.25;

// An undead of this Intelligence or lower is mindless: the skeleton's 6 and
// the zombie's 3 are under it, the ghoul's 7 and every undead that plans
// are over it.
export const MINDLESS_INTELLIGENCE = 6;

// One enemy as the rules here see it. `standing`: still in the fight (not
// dead, fled or knocked out). `asleep`: unconscious, so it sees nothing to
// lose its nerve over.
export type MoraleCreature = {
  id: string;
  name: string;
  cr: number;
  currentHp: number;
  maxHp: number;
  standing: boolean;
  broken: boolean;
  // Its creature type, as the bestiary names the fourteen
  // (src/lib/bestiary/creature-type.ts): "undead", "construct".
  kind?: CreatureType | null;
  intelligence?: number | null;
  // Nothing can frighten it: its block's condition immunities, or a spell
  // on it (src/lib/dm/damage-logic.ts immuneToCondition).
  fearless?: boolean;
  // Its prepared fight names it the leader (EncounterEnemy.leads).
  leads?: boolean;
  asleep?: boolean;
};

export type MoraleTest = {
  // What tested them: the leader fell, half the side is down, or the last
  // one standing is badly hurt.
  cause: "leader" | "half" | "lone";
  dc: number;
  // Who rolls, in the side's order.
  rollers: string[];
};

// Who never breaks, read from the creature's kind: a construct, a mindless
// undead, and anything that cannot be frightened, whose nerve no blow can
// reach.
export function neverBreaks(creature: Pick<MoraleCreature, "kind" | "intelligence" | "fearless">): boolean {
  if (creature.kind === "construct") {
    return true;
  }
  if (creature.kind === "undead" && typeof creature.intelligence === "number" && creature.intelligence <= MINDLESS_INTELLIGENCE) {
    return true;
  }
  return creature.fearless === true;
}

// The side's leader: the one creature whose challenge rating is above every
// other's, fallen or not. A side of equals has none (four goblins look to
// nobody), and neither has a creature alone. Read from the whole side as it
// was fielded, so the next highest does not become the leader when the
// first falls: one leader to a side. A creature its prepared fight names
// leads whatever the ratings say (ruling 3: "unless a prepared fight names
// one"): the shaman among stronger brutes.
export function leaderOf(side: ReadonlyArray<Pick<MoraleCreature, "id" | "cr" | "leads">>): string | null {
  if (side.length < 2) {
    return null;
  }
  const named = side.find((creature) => creature.leads);
  if (named) {
    return named.id;
  }
  let leader: string | null = null;
  let top = Number.NEGATIVE_INFINITY;
  for (const creature of side) {
    if (creature.cr > top) {
      top = creature.cr;
      leader = creature.id;
    } else if (creature.cr === top) {
      leader = null;
    }
  }
  return leader;
}

// The creature that leads the side now. As fielded (leaderOf) unless the
// side's author said the next one takes over when its leader falls (issue
// 1500, lead-ways-logic.ts): then, once the fielded leader is down or gone,
// the strongest still standing leads, and the first of them as the side was
// fielded where several are as strong. Read off who stands, so nothing has
// to remember that a leader fell, and the one after that takes over in its
// turn. A side that had no leader to begin with gains none.
export function leaderNow(
  side: ReadonlyArray<Pick<MoraleCreature, "id" | "cr" | "leads" | "standing">>,
  falls?: LeadFalls,
): string | null {
  const fielded = leaderOf(side);
  if (falls !== "next" || fielded === null || side.some((creature) => creature.id === fielded && creature.standing)) {
    return fielded;
  }
  let next: string | null = null;
  let top = Number.NEGATIVE_INFINITY;
  for (const creature of side) {
    if (creature.standing && creature.cr > top) {
      top = creature.cr;
      next = creature.id;
    }
  }
  return next;
}

// One creature a blow landed on, as it stood before.
export type Struck = { id: string; hpBefore: number; stoodBefore: boolean };

// Whether a blow tests the side's nerve, and who rolls.
//
// `side`: every enemy fighting on that side as the blow left it, fallen ones
// included. `struck`: whoever it landed on: one creature, or all those one
// area caught, whose falls are one moment and test the side once.
// Each cause is read off the blow that brings it about, so nothing has to
// remember that it happened:
//   - the leader went from standing to down (the harder save);
//   - these falls are what takes the fallen to half the side;
//   - the only one left standing crossed the badly-hurt line.
// `falls`: what the side does when its leader falls, where its author said
// (lead-ways-logic.ts). Left unsaid, and for "break", the leader's fall is
// the harder save. For "next" and "hold" it is a fall like any other: it
// tests nobody for itself, and counts toward half the side as the rest do.
// Null when nothing tested them, or nobody is left who could break.
export function moraleTest(
  side: readonly MoraleCreature[],
  struck: readonly Struck[],
  falls?: LeadFalls,
): MoraleTest | null {
  const standing = side.filter((creature) => creature.standing);
  if (!standing.length) {
    return null;
  }
  const before = new Map(struck.map((entry) => [entry.id, entry]));
  const fell = side.filter((creature) => !creature.standing && before.get(creature.id)?.stoodBefore === true);
  // Who led as the blow fell: with "next", one who took over earlier.
  const leader = leaderNow(side.map((creature) => ({ ...creature, standing: before.get(creature.id)?.stoodBefore ?? creature.standing })), falls);
  let cause: MoraleTest["cause"] | null = null;
  if ((falls ?? "break") === "break" && fell.some((creature) => creature.id === leader)) {
    cause = "leader";
  } else if (fell.length && side.length >= 2) {
    const down = side.length - standing.length;
    if (down * 2 >= side.length && (down - fell.length) * 2 < side.length) {
      cause = "half";
    }
  }
  const [last] = standing;
  const lastBefore = before.get(last.id);
  if (!cause && standing.length === 1 && lastBefore) {
    const line = Math.max(1, last.maxHp) * BADLY_HURT;
    if (lastBefore.hpBefore > line && last.currentHp <= line) {
      cause = "lone";
    }
  }
  if (!cause) {
    return null;
  }
  const rollers = standing.filter((creature) => !creature.broken && !creature.asleep && !neverBreaks(creature)).map((creature) => creature.id);
  if (!rollers.length) {
    return null;
  }
  return { cause, dc: cause === "leader" ? MORALE_DC_LEADER_FELL : MORALE_DC, rollers };
}

// Whether every enemy still standing on the side has broken: the fight is
// over but for the saying, and the GM is told to end it.
export function sideBroken(side: ReadonlyArray<Pick<MoraleCreature, "standing" | "broken">>): boolean {
  const standing = side.filter((creature) => creature.standing);
  return standing.length > 0 && standing.every((creature) => creature.broken);
}

const listed = (names: readonly string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

const CAUSE_WORDS: Record<MoraleTest["cause"], string> = {
  leader: "their leader is down",
  half: "half of them are down",
  lone: "it is badly hurt and alone",
};

// What the damage call's result says of a test, for the GM alone: who broke,
// who held, and what a broken creature does. Said once, here, when it
// happens; the fight state afterwards carries one word.
// `rallier`: the side's leader, standing with its nerve whole (rally-logic.ts
// rallyLeader). Named here, the one time it matters, so the GM learns of the
// rally from the blow that made one possible and from nowhere else.
export function moraleReport(
  test: Pick<MoraleTest, "cause" | "dc">,
  rolled: ReadonlyArray<{ name: string; total: number | null; broke: boolean }>,
  everyoneBroken: boolean,
  rallier: string | null = null,
): string {
  const said = (entry: { name: string; total: number | null }) => `${entry.name} (WIS save ${entry.total ?? "failed"})`;
  const broke = rolled.filter((entry) => entry.broke);
  const held = rolled.filter((entry) => !entry.broke);
  const parts = [`Morale, DC ${test.dc}: ${CAUSE_WORDS[test.cause]}.`];
  if (broke.length) {
    parts.push(`${listed(broke.map(said))} ${broke.length === 1 ? "breaks" : "break"}: broken, ${broke.length === 1 ? "it makes" : "they make"} no attack and ${broke.length === 1 ? "runs" : "run"} (take_action dash, then enemy_flees once clear) or ${broke.length === 1 ? "yields" : "yield"}.`);
  }
  if (held.length) {
    parts.push(`${listed(held.map(said))} ${held.length === 1 ? "holds" : "hold"} and ${held.length === 1 ? "fights" : "fight"} on.`);
  }
  if (everyoneBroken) {
    parts.push(ALL_BROKEN_LINE);
  }
  if (rallier && broke.length) {
    parts.push(`${rallier} can rally ${broke.length === 1 ? "it" : "them"} with its action (take_action rally).`);
  }
  return parts.join(" ");
}

// The fight state's line once nobody standing on the enemy side has kept
// their nerve.
export const ALL_BROKEN_LINE = "Every enemy still standing has broken: the fight is over. End it with end_encounter (enemies_fled for a rout, truce for a surrender).";
