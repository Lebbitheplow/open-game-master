// The GM's fight tracker: every combatant's hit points, armour class,
// conditions, death saves and readied action on one list in turn order, with
// the quick buttons a person running a fight reaches for most (damage,
// healing, a condition, Ready and its release, hiding a figure).
//
// The tracker decides nothing. Each quick button is one of the console's own
// adjudications (src/lib/dm/catalog-*.ts) with its arguments filled in, sent
// to the same /dm/invoke route the console's forms use, so damage still runs
// through temporary hit points, resistances, concentration and death saves.
// A quick button is the console's form with fewer fields, never a back door.
//
// Pure, so the panel and the tests import it directly.
import { READIED, READIED_WORDS, readiedHeld, type ReadiedHeld } from "@/lib/dm/readied-kinds";
import { isConditionNamed } from "@/lib/srd/feature-names";
import type { ConditionMetaMap } from "@/lib/dm/condition-logic";

// Whether a creature on the roster is still on its feet in the fight: alive,
// and not knocked out. A creature knocked out is alive at 0 hit points
// (src/lib/dm/knockout.ts), so a count of the living alone called two
// senseless raiders "2 of 2 standing" (issue 1544).
export function enemyStanding(enemy: { status: string; knockedOut?: boolean }): boolean {
  return enemy.status === "alive" && !enemy.knockedOut;
}

type OrderEntry = { kind: "pc" | "enemy" | "npc"; id: string; name: string; hidden: boolean; initiative?: number };

type TrackerEnemy = {
  id: string;
  status: "alive" | "dead" | "fled";
  conditions: string[];
  conditionRounds: Record<string, number>;
  conditionNotes?: Record<string, string>;
  currentHp?: number;
  maxHp?: number;
  ac?: number;
  knockedOut?: boolean;
  broken?: true;
};

type TrackerSheet = {
  id: string;
  currentHp: number;
  maxHp: number;
  tempHp: number;
  ac: number;
  conditions: string[];
  conditionMeta?: unknown;
  deathSaves?: { successes: number; failures: number; stable: boolean; dead: boolean } | null;
  concentratingOn?: string | null;
};

export type TrackerCondition = { name: string; rounds?: number; note?: string };

export type TrackerRow = {
  // Rows are keyed by place: a Thief's Reflexes second turn repeats an id.
  key: string;
  at: number;
  entry: OrderEntry;
  // The ids the console's forms take, by kind.
  characterId?: string;
  enemyId?: string;
  hp: { current: number; max: number; temp: number } | null;
  ac: number | null;
  conditions: TrackerCondition[];
  concentration: string | null;
  // A character at 0 making death saves; null for everyone else.
  dying: { successes: number; failures: number; stable: boolean } | null;
  readied: ReadiedHeld | null;
  // Its nerve failed a morale save (src/lib/dm/morale.ts): it runs or yields,
  // and the GM may steady it.
  broken?: true;
  // Dead, fled, or out on a nonlethal blow: kept in the order, dimmed.
  out: boolean;
};

// The condition the engine keeps for a readied action is shown as its own
// badge with a Release button, not as one more chip.
function sheetConditions(sheet: TrackerSheet): TrackerCondition[] {
  const meta = (sheet.conditionMeta as ConditionMetaMap | undefined) ?? {};
  return sheet.conditions
    .filter((name) => !isConditionNamed(name, READIED))
    .map((name) => ({ name, ...(meta[name]?.rounds ? { rounds: meta[name].rounds } : {}) }));
}

export function trackerRows(
  encounter: { order: OrderEntry[]; enemies: TrackerEnemy[] },
  sheets: TrackerSheet[],
): TrackerRow[] {
  const sheetsById = new Map(sheets.map((sheet) => [sheet.id, sheet]));
  const enemiesById = new Map(encounter.enemies.map((enemy) => [enemy.id, enemy]));
  return encounter.order.map((entry, at) => {
    const base = { key: `${entry.id}-${at}`, at, entry };
    if (entry.kind === "pc") {
      const sheet = sheetsById.get(entry.id);
      if (!sheet) {
        return { ...base, characterId: entry.id, hp: null, ac: null, conditions: [], concentration: null, dying: null, readied: null, out: false };
      }
      const saves = sheet.deathSaves;
      const dying = sheet.currentHp <= 0 && saves && !saves.dead
        ? { successes: saves.successes, failures: saves.failures, stable: saves.stable }
        : null;
      return {
        ...base,
        characterId: sheet.id,
        hp: { current: sheet.currentHp, max: sheet.maxHp, temp: sheet.tempHp ?? 0 },
        ac: sheet.ac,
        conditions: sheetConditions(sheet),
        concentration: sheet.concentratingOn ?? null,
        dying,
        readied: readiedHeld(sheet),
        out: Boolean(saves?.dead),
      };
    }
    if (entry.kind === "enemy") {
      const enemy = enemiesById.get(entry.id);
      return {
        ...base,
        enemyId: entry.id,
        hp: enemy?.currentHp !== undefined && enemy.maxHp !== undefined ? { current: enemy.currentHp, max: enemy.maxHp, temp: 0 } : null,
        ac: enemy?.ac ?? null,
        conditions: (enemy?.conditions ?? []).map((name) => ({
          name,
          ...(enemy?.conditionRounds?.[name] ? { rounds: enemy.conditionRounds[name] } : {}),
          ...(enemy?.conditionNotes?.[name] ? { note: enemy.conditionNotes[name] } : {}),
        })),
        concentration: null,
        dying: null,
        readied: null,
        ...(enemy?.broken && enemyStanding(enemy) ? { broken: true as const } : {}),
        out: !enemy || !enemyStanding(enemy),
      };
    }
    // A slot of the GM's own: nobody the engine has a stat block for.
    return { ...base, hp: null, ac: null, conditions: [], concentration: null, dying: null, readied: null, out: false };
  });
}

// How full the bar is and the colour it wears: the same thresholds the
// players' health words use (bloodied at half).
export function hpTone(hp: { current: number; max: number }): "full" | "hurt" | "bloodied" | "down" {
  if (hp.current <= 0) return "down";
  if (hp.current * 2 <= hp.max) return "bloodied";
  if (hp.current < hp.max) return "hurt";
  return "full";
}

export type ConsoleCall = { name: string; args: Record<string, unknown> };
// The enemy-hp route: a monster healed by the GM's hand has no spell to roll.
export type EnemyHpFix = { enemyId: string; currentHp: number };

const WHO = (row: TrackerRow) => (row.characterId ? { characterId: row.characterId } : { enemyId: row.enemyId });

// "The GM's hand" in the console's reason field, so the log says who ruled it.
const REASON = "From the GM's tracker.";

export function damageCall(row: TrackerRow, amount: number, type?: string): ConsoleCall | null {
  if ((!row.characterId && !row.enemyId) || !Number.isInteger(amount) || amount < 1) {
    return null;
  }
  return { name: "apply_damage", args: { ...WHO(row), amount, ...(type ? { type } : {}), reason: REASON } };
}

// A character heals through the console's heal (temporary hit points too);
// an enemy's hit points are set by the GM's correction, capped at its maximum.
export function healCall(row: TrackerRow, amount: number, temp = false): { call: ConsoleCall } | { fix: EnemyHpFix } | null {
  if (!Number.isInteger(amount) || amount < 1) {
    return null;
  }
  if (row.characterId) {
    return { call: { name: "heal", args: { characterId: row.characterId, amount, ...(temp ? { temp: true } : {}), reason: REASON } } };
  }
  if (row.enemyId && row.hp && !temp) {
    return { fix: { enemyId: row.enemyId, currentHp: Math.min(row.hp.max, row.hp.current + amount) } };
  }
  return null;
}

export function conditionCall(row: TrackerRow, condition: string, on: boolean, rounds?: number): ConsoleCall | null {
  const name = condition.trim();
  if ((!row.characterId && !row.enemyId) || !name) {
    return null;
  }
  return on
    ? { name: "set_condition", args: { ...WHO(row), condition: name, ...(rounds ? { rounds } : {}), reason: REASON } }
    : { name: "clear_condition", args: { ...WHO(row), condition: name, reason: REASON } };
}

// The console form that readies an action for a character on their turn.
export function readyForm(row: TrackerRow): ConsoleCall | null {
  return row.characterId ? { name: "take_action", args: { characterId: row.characterId, action: "ready" } } : null;
}

// The console form that releases what a character readied, with their
// reaction, off their turn (SRD 5.1, Ready; readied-release.ts): the action
// that was readied and no other. A readied move has no form: the figure is
// walked on the board.
export function releaseForm(row: TrackerRow): ConsoleCall | { board: true } | null {
  const held = row.readied;
  if (!held || !row.characterId) {
    return null;
  }
  const characterId = row.characterId;
  switch (held.holds) {
    case "move":
      return { board: true };
    case "attack":
      return { name: "pc_attack", args: { characterId } };
    case "spell":
      return { name: "cast_at_enemy", args: { characterId, ...(held.spell ? { spell: held.spell } : {}) } };
    case "item":
      return { name: "use_item", args: { characterId } };
    case "stabilize":
      return { name: "stabilize", args: { healerId: characterId } };
    case "feature":
      return { name: "use_resource", args: { characterId } };
    default:
      return { name: "take_action", args: { characterId, action: held.holds } };
  }
}

// "an attack, when the ogre comes through the door"
export function readiedLine(held: ReadiedHeld): string {
  return `${held.spell ?? READIED_WORDS[held.holds]}, ${held.trigger}`;
}
