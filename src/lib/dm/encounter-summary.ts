import { isKnockedOut } from "@/lib/dm/knockout";
import type { ConditionMetaMap } from "@/lib/dm/condition-logic";
import { pluralOf } from "@/lib/messages-logic";
// After the fight (docs/vtt-parity-implementation-plan.md 4.2): what the
// dice and the sheets recorded over the encounter's span, folded into
// one card. Pure; enemy-damage.ts gathers the rows and stores the result.

export type FighterLine = { characterId: string; name: string; dealt: number; taken: number; healed: number; nat20s: number; nat1s: number };

export type EncounterSummary = {
  outcome: string;
  rounds: number;
  seconds: number;
  kills: number;
  fled: number;
  // Foes left lying knocked out, beaten but alive (issue #667). Absent on a
  // card stored before it was counted.
  spared?: number;
  fighters: FighterLine[];
  totals: { dealt: number; taken: number; healed: number; nat20s: number; nat1s: number };
};

export type SummaryRoll = {
  characterId: string | null;
  // Who rolled it (src/lib/db/rolls.ts); absent or null, the roll is the
  // characterId sheet's, as every roll was before it was recorded.
  attacker?: { kind: string; id: string | null; name?: string } | null;
  kind: string;
  total: number;
  applied?: boolean;
  targetEnemyId?: string | null;
  crit?: "nat20" | "nat1" | null;
};

export type SummaryAudit = { characterId: string; kind: string; delta: Record<string, unknown> };

// The sheet that made a roll: its attacker when one is recorded (none for
// an enemy's, or for a trap's or a fall's), else the sheet the roll concerns.
function rollerOf(roll: SummaryRoll): string | null {
  return roll.attacker ? (roll.attacker.kind === "sheet" ? roll.attacker.id : null) : roll.characterId;
}

// Who fought and has no sheet now (issue 663): a companion who left the
// party mid-fight had their sheet deleted, but their rolls and the damage
// they took are still on record. Each with the name the dice gave them, or
// an empty name when no roll of theirs carried one. Order of first sight.
export function absentFighters(
  sheets: Array<{ id: string }>,
  rolls: SummaryRoll[],
  audits: SummaryAudit[],
): Array<{ id: string; name: string }> {
  const present = new Set(sheets.map((sheet) => sheet.id));
  const names = new Map<string, string>();
  const note = (id: string | null, name = "") => {
    if (!id || present.has(id)) {
      return;
    }
    if (!names.get(id)) {
      names.set(id, name.trim());
    }
  };
  for (const roll of rolls) {
    note(rollerOf(roll), roll.attacker?.name);
  }
  for (const audit of audits) {
    note(audit.characterId);
  }
  return [...names].map(([id, name]) => ({ id, name }));
}

// The longest stretch with nothing said or rolled that still counts whole
// toward a fight's time at the table: the longest a table that waits for
// everyone holds a beat (game-settings.ts waitForTableSeconds). A longer one
// is the table away (a session ended mid-fight, the app closed overnight)
// and counts only this much.
const TABLE_IDLE_CAP_SECONDS = 15 * 60;

// The real time a fight took at the table: from its start to its end, each
// quiet stretch between two moments something was said or rolled counted up
// to TABLE_IDLE_CAP_SECONDS. The span's own two ends were all it read, so a
// fight left open from one session to the next counted the week between:
// "14098 minutes at the table" (issue 1222).
export function tableSeconds(startedAt: string, endedAt: string, moments: readonly string[] = []): number {
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return 0;
  }
  const marks = [
    start,
    ...moments.map((moment) => Date.parse(moment)).filter((at) => Number.isFinite(at) && at > start && at < end).sort((a, b) => a - b),
    end,
  ];
  let total = 0;
  for (let index = 1; index < marks.length; index += 1) {
    total += Math.min(marks[index] - marks[index - 1], TABLE_IDLE_CAP_SECONDS * 1000);
  }
  return Math.round(total / 1000);
}

export function computeEncounterSummary(input: {
  outcome: string;
  rounds: number;
  startedAt: string;
  endedAt: string;
  // When something was said or rolled during the fight, for its time at the
  // table (tableSeconds).
  moments?: readonly string[];
  // Hit points where the fight's own are known: what the enemies lost is the
  // least the party's side dealt, whichever tool landed it.
  enemies: Array<{ status: string; maxHp?: number; currentHp?: number; conditions?: string[]; conditionMeta?: ConditionMetaMap }>;
  sheets: Array<{ id: string; name: string }>;
  rolls: SummaryRoll[];
  audits: SummaryAudit[];
}): EncounterSummary {
  const lines = new Map<string, FighterLine>(
    input.sheets.map((sheet) => [sheet.id, { characterId: sheet.id, name: sheet.name, dealt: 0, taken: 0, healed: 0, nat20s: 0, nat1s: 0 }]),
  );
  for (const roll of input.rolls) {
    // An enemy's critical hit on a character is not the character's natural 20.
    const rollerId = rollerOf(roll);
    const line = rollerId ? lines.get(rollerId) : undefined;
    if (!line) {
      continue;
    }
    // Damage that landed on an enemy counts as dealt; a hit that was
    // never applied (a miss, a spell resisted) does not. Only a stamp that
    // names what the total landed on says that. A row stored before the
    // turn kept its own marks for an AI GM's rolls (src/lib/db/rolls.ts
    // `applied`) may hold a stamp with no target (a fall, a trap, a total
    // the GM rolled first and then sent), and counted here it read as
    // damage dealt by the character it hurt.
    if (roll.kind === "damage" && roll.applied && roll.targetEnemyId) {
      line.dealt += Math.max(0, roll.total);
    }
    if (roll.crit === "nat20") {
      line.nat20s += 1;
    } else if (roll.crit === "nat1") {
      line.nat1s += 1;
    }
  }
  for (const audit of input.audits) {
    const line = lines.get(audit.characterId);
    if (!line) {
      continue;
    }
    const amount = Number(audit.delta.amount ?? audit.delta.damage ?? audit.delta.healed ?? 0);
    if (!Number.isFinite(amount)) {
      continue;
    }
    if (audit.kind === "apply_damage") {
      line.taken += Math.max(0, amount);
    } else if (audit.kind === "heal") {
      line.healed += Math.max(0, amount);
    }
  }
  const fighters = [...lines.values()];
  const totals = fighters.reduce(
    (sum, line) => ({
      dealt: sum.dealt + line.dealt,
      taken: sum.taken + line.taken,
      healed: sum.healed + line.healed,
      nat20s: sum.nat20s + line.nat20s,
      nat1s: sum.nat1s + line.nat1s,
    }),
    { dealt: 0, taken: 0, healed: 0, nat20s: 0, nat1s: 0 },
  );
  // The fighters' lines read the weapon dice the server applied as rolled. A
  // spell's card shows its dice before the save, an area's one roll lands on
  // many, a pet has its own: those are on nobody's line, so the total never
  // reads less than the enemies actually lost.
  const lost = input.enemies.reduce(
    (sum, enemy) => sum + (enemy.maxHp === undefined || enemy.currentHp === undefined ? 0 : Math.max(0, enemy.maxHp - Math.max(0, enemy.currentHp))),
    0,
  );
  totals.dealt = Math.max(totals.dealt, lost);
  const seconds = tableSeconds(input.startedAt, input.endedAt, input.moments);
  return {
    outcome: input.outcome,
    rounds: Math.max(1, input.rounds),
    seconds,
    kills: input.enemies.filter((enemy) => enemy.status === "dead").length,
    fled: input.enemies.filter((enemy) => enemy.status === "fled").length,
    spared: input.enemies.filter((enemy) => isKnockedOut({ ...enemy, currentHp: enemy.currentHp ?? 1, conditions: enemy.conditions ?? [] })).length,
    fighters,
    totals,
  };
}

// A round of combat is six seconds of game time (SRD 5.1: ten rounds make a
// minute). The fight card showed the real minutes between the fight's
// start and end as its length, so four rounds read "21 minutes" (issue
// 668); its length is the game time now, and the real time is labelled as
// time at the table.
export const ROUND_SECONDS = 6;

function gameSeconds(rounds: number): number {
  return Math.max(1, Math.round(rounds)) * ROUND_SECONDS;
}

// The shape of a translator, as the pure sentence builders take it (like
// home/types.ts's agoLabel): the card words its own lines, and the server's
// chapter record binds English.
type T = (key: string, vars?: Record<string, string | number>) => string;

// The fight's length for a stat tile: "24 s", "1 min", "1 min 12 s" — unit
// words, which every language here reads the same way.
export function fightGameTime(rounds: number): string {
  const total = gameSeconds(rounds);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (!minutes) return `${seconds} s`;
  return seconds ? `${minutes} min ${seconds} s` : `${minutes} min`;
}

// The same in words, for a sentence: "24 seconds", "1 minute 12 seconds".
export function fightGameTimeWords(t: T, rounds: number): string {
  const tp = pluralOf(t);
  const total = gameSeconds(rounds);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  const parts = [
    ...(minutes ? [tp("{count} minute", "{count} minutes", { count: minutes })] : []),
    ...(seconds ? [tp("{count} second", "{count} seconds", { count: seconds })] : []),
  ];
  return parts.join(" ");
}

// The real time the fight took at the table, in whole minutes, or "" when
// none was recorded.
export function fightTableTime(t: T, seconds: number): string {
  const tp = pluralOf(t);
  if (!(seconds > 0)) return "";
  const minutes = Math.max(1, Math.round(seconds / 60));
  return tp("{count} minute at the table", "{count} minutes at the table", { count: minutes });
}

// One line for the chapter's record. The outcome is the encounter's own
// status word; the rest is the dictionaries' (table.fight.*).
export function describeEncounterSummary(t: T, summary: EncounterSummary): string {
  const tp = pluralOf(t);
  const top = [...summary.fighters].sort((a, b) => b.dealt - a.dealt)[0];
  const parts = [
    tp("{outcome} after 1 round ({time})", "{outcome} after {count} rounds ({time})", { outcome: summary.outcome.replace(/_/g, " "), count: summary.rounds, time: fightGameTimeWords(t, summary.rounds) }),
    t("{dealt} damage dealt, {taken} taken, {healed} healed", { dealt: summary.totals.dealt, taken: summary.totals.taken, healed: summary.totals.healed }),
  ];
  if (summary.kills) {
    parts.push(tp("{count} slain", "{count} slain", { count: summary.kills }));
  }
  if (summary.spared) {
    parts.push(tp("{count} knocked out and spared", "{count} knocked out and spared", { count: summary.spared }));
  }
  if (top && top.dealt > 0) {
    parts.push(t("{name} struck hardest", { name: top.name }));
  }
  return parts.join("; ") + ".";
}
