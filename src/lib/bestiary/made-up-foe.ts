import type { CreatureType } from "@/lib/bestiary/creature-type";
import { kindDefence, namedKind } from "@/lib/bestiary/creature-draft-logic";
import { formatTerms } from "@/lib/bestiary/kit";
import type { EnemyStats } from "@/lib/bestiary/statblock";
import { synthesizeStats } from "@/lib/bestiary/synthesize";

// A foe made up at the table: a name the bestiary does not know and a
// challenge rating (start_encounter, add_enemies, the GM assistant). Its
// numbers are the rating's baseline (synthesize.ts). What it IS comes from
// its name where the name says so: "The Drowned Captain" is undead, so it
// can be turned and shrugs off poison, and its blow is its kind's. A name
// that says nothing fights with the plain block.
//
// Arc run F104: a made-up guardian fought with one "untyped" Strike and no
// kind at all, so no resistance and no rule about its kind ever applied.

// One blow a kind: its common attack, with the physical type that attack
// has in the SRD's own blocks of the kind (a zombie's slam, an ooze's
// pseudopod). Energy riders are a real block's to carry.
const KIND_STRIKE: Record<CreatureType, { name: string; type: string }> = {
  aberration: { name: "Tendril", type: "bludgeoning" },
  beast: { name: "Bite", type: "piercing" },
  celestial: { name: "Mace", type: "bludgeoning" },
  construct: { name: "Slam", type: "bludgeoning" },
  dragon: { name: "Bite", type: "piercing" },
  elemental: { name: "Slam", type: "bludgeoning" },
  fey: { name: "Thorned Lash", type: "piercing" },
  fiend: { name: "Claw", type: "slashing" },
  giant: { name: "Greatclub", type: "bludgeoning" },
  humanoid: { name: "Weapon", type: "slashing" },
  monstrosity: { name: "Bite", type: "piercing" },
  ooze: { name: "Pseudopod", type: "bludgeoning" },
  plant: { name: "Vine Lash", type: "bludgeoning" },
  undead: { name: "Slam", type: "bludgeoning" },
};

export function madeUpFoeStats(cr: number, name: string): EnemyStats {
  const stats = synthesizeStats(cr);
  const kind = namedKind(name);
  if (!kind) {
    return stats;
  }
  const strike = KIND_STRIKE[kind];
  const defence = kindDefence(kind);
  return {
    ...stats,
    type: kind,
    attacks: stats.attacks.map((attack) => ({ ...attack, name: strike.name, type: strike.type })),
    resist: formatTerms(defence.resist.filter((type) => !defence.immune.includes(type))),
    immune: formatTerms(defence.immune),
    conditionImmune: formatTerms(defence.conditionImmune),
  };
}
