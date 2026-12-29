import { xpForCr } from "@/lib/srd/encounter-math";
import { expectedFor } from "@/lib/bestiary/derive-cr";
import type { EnemyStats } from "@/lib/bestiary/statblock";

// DMG-baseline stats by CR, for enemies the model invents (no matching
// monster) and as the fallback when the content pack is absent. Values track
// the "Monster Statistics by Challenge Rating" table closely enough to keep
// invented enemies honest.

// The dice of one swing, for the damage a swing should average: d6s, or a
// larger die when it lands more than half a point nearer; a d4 only for the
// smallest blows.
const DICE = [6, 8, 10, 12] as const;

function swingDice(average: number, modifier: number): string {
  // A challenge 0 creature deals a point (the table's 0 to 1 a round).
  if (average < 2) {
    return "1";
  }
  let best: { count: number; sides: number; off: number } | null = null;
  for (const sides of average - modifier < 3.5 ? [4, ...DICE] : DICE) {
    const each = (sides + 1) / 2;
    const count = Math.max(1, Math.round((average - modifier) / each));
    const off = Math.abs(count * each + modifier - average);
    if (!best || off < best.off - 0.5) {
      best = { count, sides, off };
    }
  }
  const dice = `${best!.count}d${best!.sides}`;
  return modifier > 0 ? `${dice}+${modifier}` : dice;
}

export function synthesizeStats(cr: number): EnemyStats {
  const clamped = Math.min(Math.max(cr, 0), 30);
  const ac = Math.min(19, Math.round(12 + clamped * 0.35));
  const maxHp = Math.max(3, Math.min(400, Math.round(10 + clamped * 15)));
  const toHit = Math.min(14, Math.round(3 + clamped * 0.4));
  // Bigger threats swing more than once, matching real stat blocks.
  const attacksPerTurn = clamped >= 3 ? 2 : 1;
  // Damage for the round from the table's own band for the rating, split
  // over the swings. Each swing used to carry the whole round's dice, so a
  // made-up challenge 4 foe dealt 34 a round where the table allows 27 to
  // 32, and a challenge 10 one 87 for 63 to 68 (arc run F104: two hits took
  // 32 from a level 2 barbarian); below challenge 3 it dealt half the band.
  const row = expectedFor(clamped);
  const perSwing = (row.damageMin + row.damageMax) / 2 / attacksPerTurn;
  const modifier = clamped < 1 ? Math.min(2, Math.floor(clamped * 4)) : Math.min(8, Math.max(1, Math.round(2 + clamped * 0.25)));
  const dexMod = Math.min(4, Math.max(0, Math.round(clamped * 0.15)));
  const genericSave = Math.min(5, Math.round(clamped * 0.3));
  return {
    ac,
    maxHp,
    dexMod,
    saveMods: {
      str: genericSave,
      dex: dexMod,
      con: genericSave,
      int: Math.max(0, genericSave - 1),
      wis: Math.max(0, genericSave - 1),
      cha: Math.max(0, genericSave - 1),
    },
    speed: "30",
    // A blow with a body behind it is bludgeoning. It was "untyped", which
    // no resistance answers: a raging barbarian took a made-up foe's blows
    // whole, and so did Heavy Armor Master and Stoneskin (arc run F104).
    attacks: [{ name: "Strike", toHit, damage: swingDice(perSwing, modifier), type: "bludgeoning" }],
    traits: [],
    resist: "",
    immune: "",
    vulnerable: "",
    conditionImmune: "",
    cr: clamped,
    xp: xpForCr(clamped),
    attacksPerTurn,
  };
}
