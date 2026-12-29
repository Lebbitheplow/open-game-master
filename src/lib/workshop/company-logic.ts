import { speedToTiles } from "@/lib/battlemap/movement";
import type { EnemyStats } from "@/lib/bestiary/statblock";
import { enemyAttackProfile } from "@/lib/dm/enemy-profile";
import type { TemplateEnemy } from "@/lib/dm/encounter-template-logic";
import type { CompanyJob, CompanySize } from "@/lib/worldforge/company";
import { fitFight, type FitPlan, type FitWant } from "@/lib/workshop/fit-fight-logic";

// A faction's usual company turned into a fight (issue #1500, part 2): the
// job a creature has when its author has not said, and the roster a company
// fields against a party. Pure: src/lib/db/world-company.ts reads the
// creatures, and the fill route hands the roster to the prepared fight's
// form.

// Armour a creature is slowed or steadied by. A stat block prints a number,
// not the kind of armour, so the number stands in: chain shirt and shield, or
// better. Under it a creature with a bow is an archer, not a soldier who
// also carries one (a hobgoblin, AC 18, holds the line with its longbow on
// its back).
const HEAVY_AC = 16;
// A walking speed above the common 30 feet: the wolf, the scout on a horse.
const FAST_TILES = 6;

type JobStats = Pick<EnemyStats, "ac" | "speed" | "attacks" | "spellcasting" | "spells"> & { traits?: string[] };

// The job a creature's stat block gives it: it casts, a caster; lightly
// armoured with an attack made only at range, ranged; lightly armoured and
// fast, a skirmisher; everything else holds the line. Mounted and leader are
// never read from a block: a block does not say what a creature rides or
// whom it commands, so only the author gives those.
export function jobFromStats(stats: JobStats): CompanyJob {
  if (stats.spellcasting?.spells.length || stats.spells?.length) return "caster";
  const light = stats.ac < HEAVY_AC;
  // A thrown weapon is a melee weapon that can be thrown: a javelin does not
  // make its bearer an archer.
  const shoots = stats.attacks.some((attack) => {
    const profile = enemyAttackProfile(attack, stats.traits ?? []);
    return profile.ranged && !profile.melee && !attack.bonusAction;
  });
  if (light && shoots) return "ranged";
  if (light && speedToTiles(stats.speed) > FAST_TILES) return "skirmisher";
  return "line";
}

// How many a size starts as, before the fight is sized to the party. A fight
// holds eight creatures (FIT_MAX), so "many" is half of one.
export const SIZE_COUNTS: Record<CompanySize, number> = { one: 1, few: 2, many: 4 };

export type CompanyUnit = {
  // The roster line that names the creature (src/lib/bestiary rosterLabel).
  monster: string;
  cr: number;
  job: CompanyJob;
  size: CompanySize;
};

export type CompanyFill = {
  rows: TemplateEnemy[];
  // The first creature of the first row whose job is leader, by its place in
  // the roster (encounter-template-logic.ts expandRoster); null with none.
  leaderSlot: number | null;
  // Rows of the company left at home so the fight fits, by the creature's
  // roster line, in the author's order.
  left: string[];
  // The job of each creature fielded, for the fight's plan to keep
  // (encounter-template-logic.ts TemplateExtras.jobs): the engine plays a
  // creature by it (src/lib/dm/intent.ts standoffAttack).
  jobs: Array<{ monster: string; job: CompanyJob }>;
  plan: FitPlan;
};

function planFor(units: readonly CompanyUnit[], levels: number[], want: FitWant): FitPlan | null {
  // The creatures stay the ones the author listed, so no rating moves; "one"
  // is one however large the party is (an officer, a champion).
  return fitFight(units.map((unit) => ({ cr: unit.cr, count: SIZE_COUNTS[unit.size], scales: false, fixed: unit.size === "one" })), levels, want);
}

// The company as a roster for this party. Every row is fielded when a mix of
// them lands in the band asked for. When none does (six kinds are too many
// for a small or low party), rows are left at home from the end of the
// author's list until one does: the list's order is the order they are
// brought in. When nothing fits at all the whole company comes, at the
// nearest size there is, and `plan.fits` says so.
export function fillFromCompany(units: readonly CompanyUnit[], levels: number[], want: FitWant): CompanyFill | null {
  // No creature to field: fitFight answers an empty plan for no lines, which
  // would fill a fight with nobody.
  const whole = units.length ? planFor(units, levels, want) : null;
  if (!whole) return null;
  let kept = units.length;
  let plan = whole;
  if (!whole.fits) {
    for (let size = units.length - 1; size >= 1; size -= 1) {
      const fewer = planFor(units.slice(0, size), levels, want);
      if (fewer?.fits) {
        kept = size;
        plan = fewer;
        break;
      }
    }
  }
  const rows = units.slice(0, kept).map((unit, index): TemplateEnemy => ({ monster: unit.monster, count: plan.lines[index].count }));
  const leader = units.slice(0, kept).findIndex((unit) => unit.job === "leader");
  return {
    rows,
    leaderSlot: leader < 0 ? null : rows.slice(0, leader).reduce((sum, row) => sum + row.count, 0),
    left: units.slice(kept).map((unit) => unit.monster),
    jobs: units.slice(0, kept).map((unit) => ({ monster: unit.monster, job: unit.job })),
    plan,
  };
}
