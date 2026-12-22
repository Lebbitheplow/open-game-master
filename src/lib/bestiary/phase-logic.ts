import type { EnemyAttack, EnemyStats } from "@/lib/bestiary/statblock";
import type { ToolError } from "@/lib/dm/tool-errors";
import { abilityFromLine, abilityKey, limitKey, type AbilityLedger, type MonsterAbility } from "@/lib/dm/monster-abilities";
import type { MonsterSpellcasting } from "@/lib/dm/monster-spellcasting";

// Phases: a stat block that changes partway through a fight. A boss that
// sheds its armour when bloodied, or rises a second time at 0 hit points
// with a fresh pool, is written once in the workshop and played by the
// server: the damage code switches the block when its hit points cross the
// line the author picked (src/lib/dm/enemy-damage.ts), once, in order, and
// says so in one line. The model sees no new tool and no new field; it
// reads the block as it now stands, as it reads a Polymorph's.
//
// Pure: the checks the save runs, and the switch the damage code makes.

// Three changes are as many as a fight holds before they stop reading as
// moments; nothing in the books prints more.
export const MAX_PHASES = 3;
export const PHASE_NAME_MAX = 60;
export const PHASE_LINE_MAX = 300;
const PHASE_ATTACKS = 6;
const PHASE_TRAITS = 6;
const PHASE_SPECIALS = 6;
const TRAIT_MAX = 400;
const DEFENCE_MAX = 400;

// When a phase starts, as the share of its hit points left: 50 is bloodied
// (half or less). A share rather than a number of hit points, so a phase
// still lands where the author meant when the block's hit points were
// rolled, scaled by an adjustment or raised by a role. 0 is "when it drops
// to 0 hit points", which only a phase with a fresh pool may use: without
// one it would start on a dead creature. The editor offers 75, 50, 25 and 0
// (src/app/workshop/bestiary/PhaseFields.tsx).

export type MonsterPhase = {
  // The author's own name for it ("Molten Fury", "Second Form").
  name: string;
  // Percent of its hit points left at or under which it starts (0..99).
  at: number;
  // What the table is told when it starts; a plain line is written when empty.
  line?: string;
  ac?: number;
  // A new pool of hit points: its maximum and current become this.
  freshHp?: number;
  // The attacks it makes from now on, in place of the block's.
  attacks?: EnemyAttack[];
  attacksPerTurn?: number;
  // Trait lines added to the block: a new trait, a legendary option.
  traits?: string[];
  // Defences in place of the block's, written as the block writes them.
  resist?: string;
  immune?: string;
  vulnerable?: string;
  conditionImmune?: string;
  // Legendary actions a round from now on (1..5).
  legendaryActions?: number;
  // A creature in the books whose painted plate its token wears from now on
  // (a slug, src/lib/placeholders.ts formPlaceholder).
  look?: string;
  // Actions and specials the engine runs (a breath weapon, a limited-use
  // trait), written as the block's own: one named as a block's replaces it,
  // any other is added. Each starts the phase ready to use.
  specials?: MonsterAbility[];
  // The block's specials it loses, by name.
  dropSpecials?: string[];
  // Spellcasting in place of the block's, its slots and daily uses fresh.
  spellcasting?: MonsterSpellcasting;
  // It casts no more.
  dropSpellcasting?: boolean;
};

// The engine's own checks of what a phase carries, the block's
// (src/lib/bestiary/block-check.ts): a special whose numbers do not hold is
// refused as it would be on the block.
export type PhaseChecks = {
  specials?: (raw: unknown) => { value: MonsterAbility[] } | ToolError;
  spellcasting?: (raw: unknown) => MonsterSpellcasting | null;
};

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function whole(value: unknown, min: number, max: number): number | undefined {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : undefined;
}

// Every phase a client sends, checked. An attack whose damage the table
// cannot roll is refused (it would throw mid-fight); the rest clamps, and a
// phase that changes nothing is dropped rather than kept as an empty line.
export function checkPhases(
  raw: unknown,
  checkAttack: (raw: unknown) => { attack: EnemyAttack } | ToolError,
  checks: PhaseChecks = {},
): { phases: MonsterPhase[] } | ToolError {
  const phases: MonsterPhase[] = [];
  for (const [index, entry] of (Array.isArray(raw) ? raw : []).slice(0, MAX_PHASES).entries()) {
    const source = (entry ?? {}) as Record<string, unknown>;
    const name = text(source.name, PHASE_NAME_MAX) || `Phase ${index + 2}`;
    const freshHp = whole(source.freshHp, 1, 2000);
    const at = whole(source.at, 0, 99) ?? 50;
    if (at === 0 && freshHp === undefined) {
      return { error: `${name} starts when it drops to 0 hit points, so it needs a fresh pool of hit points.`, retry: true };
    }
    const attacks: EnemyAttack[] = [];
    if (Array.isArray(source.attacks)) {
      for (const attackRaw of source.attacks.slice(0, PHASE_ATTACKS)) {
        const checked = checkAttack(attackRaw);
        if ("error" in checked) {
          return { error: `${name}: ${checked.error}`, retry: true };
        }
        attacks.push(checked.attack);
      }
    }
    const traits = (Array.isArray(source.traits) ? source.traits : [])
      .map((line) => text(line, TRAIT_MAX))
      .filter(Boolean)
      .slice(0, PHASE_TRAITS);
    let specials: MonsterAbility[] = [];
    if (checks.specials && Array.isArray(source.specials)) {
      const checked = checks.specials(source.specials.slice(0, PHASE_SPECIALS));
      if ("error" in checked) {
        return { error: `${name}: ${checked.error}`, retry: true };
      }
      specials = checked.value;
    }
    const dropSpecials = [...new Set((Array.isArray(source.dropSpecials) ? source.dropSpecials : []).map((entry) => text(entry, 80)).filter(Boolean))].slice(0, PHASE_SPECIALS);
    const dropSpellcasting = source.dropSpellcasting === true;
    const spellcasting = !dropSpellcasting && checks.spellcasting ? checks.spellcasting(source.spellcasting) : null;
    const phase: MonsterPhase = {
      name,
      at,
      ...(text(source.line, PHASE_LINE_MAX) ? { line: text(source.line, PHASE_LINE_MAX) } : {}),
      ...(whole(source.ac, 1, 30) !== undefined ? { ac: whole(source.ac, 1, 30) } : {}),
      ...(freshHp !== undefined ? { freshHp } : {}),
      // An empty list is "keep its attacks", never "it stops attacking".
      ...(attacks.length ? { attacks } : {}),
      ...(whole(source.attacksPerTurn, 1, 10) !== undefined ? { attacksPerTurn: whole(source.attacksPerTurn, 1, 10) } : {}),
      ...(traits.length ? { traits } : {}),
      ...(typeof source.resist === "string" ? { resist: text(source.resist, DEFENCE_MAX) } : {}),
      ...(typeof source.immune === "string" ? { immune: text(source.immune, DEFENCE_MAX) } : {}),
      ...(typeof source.vulnerable === "string" ? { vulnerable: text(source.vulnerable, DEFENCE_MAX) } : {}),
      ...(typeof source.conditionImmune === "string" ? { conditionImmune: text(source.conditionImmune, DEFENCE_MAX) } : {}),
      ...(whole(source.legendaryActions, 1, 5) !== undefined ? { legendaryActions: whole(source.legendaryActions, 1, 5) } : {}),
      ...(text(source.look, 80) ? { look: text(source.look, 80).toLowerCase() } : {}),
      ...(specials.length ? { specials } : {}),
      ...(dropSpecials.length ? { dropSpecials } : {}),
      ...(spellcasting ? { spellcasting } : {}),
      ...(dropSpellcasting ? { dropSpellcasting: true } : {}),
    };
    phases.push(phase);
  }
  return { phases };
}

// The line written when a legendary count changes, in the words
// legendaryCountIn reads (src/lib/dm/ability-entries.ts).
export function legendaryCountLine(count: number): string {
  return `Legendary actions: The creature can take ${count} legendary actions a round.`;
}

const COUNT_LINE = /^legendary actions?:.*\b(?:can take|has) \S+ legendary actions?\b/i;

// The block as the phase leaves it: what the phase sets replaces the
// block's, its trait lines are added, and the phase it is in is kept so the
// next one is the one after it.
export function enterPhase(stats: EnemyStats, index: number): EnemyStats {
  const phase = stats.phases?.[index];
  if (!phase) {
    return stats;
  }
  let traits = [...(stats.traits ?? [])];
  if (phase.legendaryActions !== undefined) {
    traits = [...traits.filter((line) => !COUNT_LINE.test(line)), legendaryCountLine(phase.legendaryActions)];
  }
  // A special the phase drops or brings anew takes its old printed line with
  // it: the engine reads trait lines as abilities too (monster-abilities.ts
  // findMonsterAbility), and an old breath's numbers must not stay readable.
  const gone = new Set([...(phase.dropSpecials ?? []), ...(phase.specials ?? []).map((entry) => entry.name)].map(abilityKey));
  // A phase that changes its casting takes the block's printed Spellcasting
  // line too: GAME STATE prints the traits, and an old spell list there has
  // the storyteller name spells the engine now refuses.
  const recast = Boolean(phase.dropSpellcasting || phase.spellcasting);
  const stays = (line: string) => {
    if (recast && /^[^.:]*spellcasting\b[^.:]*[.:]/i.test(line)) {
      return false;
    }
    const read = gone.size ? abilityFromLine(line) : null;
    return !read || !gone.has(abilityKey(read.name));
  };
  if (gone.size || recast) {
    traits = traits.filter(stays);
  }
  // The phase's own lines come after, so one it prints for what it brings
  // stays.
  if (phase.traits?.length) {
    traits = [...traits, ...phase.traits.filter((line) => !traits.includes(line))];
  }
  const specials = specialsAfter(stats.specials ?? [], phase);
  const casting = phase.dropSpellcasting ? null : (phase.spellcasting ?? stats.spellcasting ?? null);
  const attacks = phase.attacks?.length ? phase.attacks : stats.attacks;
  return {
    ...stats,
    ...(gone.size ? { specials: specials.length ? specials : undefined } : {}),
    ...(gone.size || recast ? { fullTraits: stats.fullTraits?.filter(stays) } : {}),
    ...(phase.dropSpellcasting || phase.spellcasting ? { spellcasting: casting ?? undefined, spells: casting?.spells.map((spell) => spell.name) } : {}),
    ...(phase.ac !== undefined ? { ac: phase.ac } : {}),
    ...(phase.freshHp !== undefined ? { maxHp: phase.freshHp } : {}),
    attacks,
    // A routine names the old attacks; with new ones it would swing nothing.
    ...(phase.attacks?.length ? { routines: undefined } : {}),
    ...(phase.attacksPerTurn !== undefined ? { attacksPerTurn: phase.attacksPerTurn } : {}),
    traits,
    ...(phase.resist !== undefined ? { resist: phase.resist } : {}),
    ...(phase.immune !== undefined ? { immune: phase.immune } : {}),
    ...(phase.vulnerable !== undefined ? { vulnerable: phase.vulnerable } : {}),
    ...(phase.conditionImmune !== undefined ? { conditionImmune: phase.conditionImmune } : {}),
    phaseIndex: index,
  };
}

// The block's specials as a phase leaves them: those it drops gone, one it
// names as the block's in that one's place, the rest added.
export function specialsAfter(specials: MonsterAbility[], phase: Pick<MonsterPhase, "specials" | "dropSpecials">): MonsterAbility[] {
  const dropped = new Set((phase.dropSpecials ?? []).map(abilityKey));
  const brought = phase.specials ?? [];
  const replaced = new Set(brought.map((entry) => abilityKey(entry.name)));
  return [...specials.filter((entry) => !dropped.has(abilityKey(entry.name)) && !replaced.has(abilityKey(entry.name))), ...brought];
}

// The fight's ledger for the creature once a phase starts: what the phase
// brings is ready (its recharge, its daily uses), and new spellcasting comes
// with its slots and daily spells unspent. What it keeps stays as spent.
export function ledgerAfterPhase(ledger: AbilityLedger | undefined, phase: Pick<MonsterPhase, "specials" | "spellcasting">): AbilityLedger | undefined {
  if (!ledger || (!phase.specials?.length && !phase.spellcasting)) {
    return ledger;
  }
  const fresh = new Set((phase.specials ?? []).flatMap((entry) => [limitKey(entry), abilityKey(entry.name)]));
  const keep = (key: string) => !fresh.has(key) && !(phase.spellcasting && key.startsWith("spell:"));
  const pick = <T>(record: Record<string, T> | undefined) => (record ? Object.fromEntries(Object.entries(record).filter(([key]) => keep(key))) : undefined);
  return {
    ...ledger,
    ...(ledger.spent ? { spent: ledger.spent.filter(keep) } : {}),
    ...(ledger.uses ? { uses: pick(ledger.uses) } : {}),
    ...(ledger.stamps ? { stamps: pick(ledger.stamps) } : {}),
    ...(phase.spellcasting ? { slots: {} } : {}),
  };
}

// The phase a creature is in, or null before the first.
export function currentPhase(stats: Pick<EnemyStats, "phases" | "phaseIndex">): MonsterPhase | null {
  return stats.phaseIndex === undefined ? null : (stats.phases?.[stats.phaseIndex] ?? null);
}

// Whether the phase's line holds: its hit points at or under its share. A
// drop to 0 crosses every line.
function starts(phase: MonsterPhase, currentHp: number, maxHp: number, dropped: boolean): boolean {
  return dropped || (phase.at > 0 && currentHp * 100 <= phase.at * maxHp);
}

export type PhaseShift = {
  stats: EnemyStats;
  maxHp: number;
  currentHp: number;
  // The phases entered by this blow, in order (a big one may cross two).
  entered: MonsterPhase[];
};

// What a blow does to the block: the phases it crosses, entered in order,
// each judged on the hit points the one before it left. Null when it
// crosses none. A creature that would drop and enters a phase with a fresh
// pool is not down: it stands with the pool. A blow that drops it with no
// pool ahead is its death, and no phase is told over a body.
export function phaseShift(
  stats: EnemyStats,
  hp: { currentHp: number; maxHp: number; dropped: boolean },
): PhaseShift | null {
  const phases = stats.phases ?? [];
  if (!phases.length || stats.polymorphedFrom) {
    return null;
  }
  let next = stats;
  let { currentHp, maxHp, dropped } = hp;
  const entered: MonsterPhase[] = [];
  for (let index = (stats.phaseIndex ?? -1) + 1; index < phases.length; index += 1) {
    const phase = phases[index];
    if (!starts(phase, currentHp, maxHp, dropped)) {
      break;
    }
    next = enterPhase(next, index);
    entered.push(phase);
    if (phase.freshHp !== undefined) {
      maxHp = phase.freshHp;
      currentHp = phase.freshHp;
      dropped = false;
    }
  }
  return entered.length && !dropped ? { stats: next, maxHp, currentHp, entered } : null;
}

// The one line the table is told.
export function phaseLine(name: string, phase: MonsterPhase): string {
  if (phase.line) {
    return phase.line;
  }
  return phase.freshHp !== undefined
    ? `${name} rises again: ${phase.name}.`
    : `${name} changes: ${phase.name}.`;
}

// For the GM's tool result: what changed on the block, in a few words, so
// the storyteller plays the new block without being told to look again.
export function phaseChanges(phase: MonsterPhase): string {
  return [
    phase.ac !== undefined ? `AC ${phase.ac}` : "",
    phase.freshHp !== undefined ? `fresh pool of ${phase.freshHp} hit points` : "",
    phase.attacks?.length ? `new attacks: ${phase.attacks.map((attack) => attack.name).join(", ")}` : "",
    phase.attacksPerTurn !== undefined ? `${phase.attacksPerTurn} attacks a turn` : "",
    phase.legendaryActions !== undefined ? `${phase.legendaryActions} legendary actions a round` : "",
    phase.resist !== undefined ? (phase.resist ? `resists ${phase.resist}` : "no resistances") : "",
    phase.immune !== undefined ? (phase.immune ? `immune to ${phase.immune}` : "no immunities") : "",
    phase.vulnerable !== undefined && phase.vulnerable ? `vulnerable to ${phase.vulnerable}` : "",
    phase.traits?.length ? `gains ${phase.traits.map((line) => line.split(/[.:]/)[0]).join(", ")}` : "",
    phase.specials?.length ? `can now use ${phase.specials.map((entry) => entry.name).join(", ")} (ready)` : "",
    phase.dropSpecials?.length ? `can no longer use ${phase.dropSpecials.join(", ")}` : "",
    phase.dropSpellcasting ? "casts no more spells" : phase.spellcasting ? `now casts ${phase.spellcasting.spells.map((spell) => spell.name).slice(0, 6).join(", ")}${phase.spellcasting.spells.length > 6 ? ", ..." : ""}` : "",
  ]
    .filter(Boolean)
    .join("; ");
}

// The pool of legendary actions after a phase changes the count: what it
// had left grows or shrinks by the change, within the new count.
export function poolAfterPhase(actionsLeft: number, oldPerRound: number, newPerRound: number): number {
  return Math.max(0, Math.min(newPerRound, actionsLeft + (newPerRound - oldPerRound)));
}
