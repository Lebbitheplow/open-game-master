// What the table remembers of the checks it has asked for: which task each
// was, at what DC, and how it went. Pure: no database, no model.
//
// Nothing remembered a task's DC or how often it had been tried. A rite was
// DC 20 three times and DC 25 on the fourth try, just when the party had
// brought what the story asked for; the same lore check was asked four times
// with "the gap stays a gap" each time; and a ruling the table overruled was
// rolled afresh, without the advantage and the Guidance of the roll it
// replaced (arc run 2026-12-26, F124, F127, F194, F195). So the last checks
// are kept, and three things read them:
//   - a repeated try at the same task keeps its DC unless the GM says what
//     made it harder (keptDc);
//   - a miss is counted against the task, so the answer can say when the
//     check is not to be asked again (missesBefore);
//   - a ruling overruled is judged against the DC the task stood at.
// "The same task" is the same skill, ability or tool, on a reason that
// shares its main words: the GM writes a reason on every call, and the same
// deed is told in the same nouns from one try to the next.

import { stems } from "@/lib/language/language";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";

export type CheckMemo = {
  // What was rolled: "skill:arcana", "ability:str", "tool:thieves' tools".
  check: string;
  // The call's reason, and its task words (taskStems).
  reason: string;
  stems: string[];
  dc: number;
  // Null while the dice are still with their player.
  success: boolean | null;
  total: number | null;
  // "" for a group's check.
  characterId: string;
  turnId: string;
  at: string;
  // The DC the task stood at before a raise the GM gave a reason for.
  raisedFrom?: number;
  // The ruling this roll was made under was overruled by the table
  // (dispute-settle.ts). `seq`: the transcript line that says so, which
  // dates it. With `stands` the roll is kept at its total and judged at this
  // memo's DC, so the same check asked again is answered with it; without,
  // a new roll is made as that one was (`advantage`, `dice`).
  overruled?: { seq: number; stands: boolean; advantage: boolean; dice: string[] };
};

export const CHECK_MEMORY_MAX = 24;
export const CHECK_REASON_MAX = 160;

export function checkKey(check: { skill?: string | null; ability?: string | null; tool?: string | null }): string {
  if (check.tool?.trim()) {
    return `tool:${check.tool.trim().toLowerCase()}`;
  }
  return check.skill ? `skill:${check.skill}` : `ability:${check.ability ?? ""}`;
}

// The words a task is told in: the reason's stems, each once, less those of
// the names given (the party's own: "Ilvane reads ..." and "Ilvane climbs
// ..." share nothing but who).
export function taskStems(reason: string, language: TableLanguage, names: readonly string[] = []): string[] {
  const own = new Set(names.flatMap((name) => stems(name, language)));
  return [...new Set(stems(reason, language))].filter((stem) => stem.length >= 3 && !own.has(stem));
}

// Two tellings of one task share at least three of their words, and a
// third of the shorter one. The run's rite, tried three times ("continues
// the binding rite aloud from Osseth's altar ...", "forces the next line of
// the binding rite ..., kneeling on Osseth's mark at the altar", "speaks the
// binding rite's last line ... at Osseth's altar mark"), shares six; reading
// what broke the ward "at the altar" shares one with them, and is another
// task.
export function sameTask(a: readonly string[], b: readonly string[]): boolean {
  const other = new Set(b);
  const shared = a.filter((stem) => other.has(stem)).length;
  return shared >= 3 && shared / Math.max(1, Math.min(a.length, b.length)) >= 1 / 3;
}

// The latest try at this task with this check, or null.
export function priorTry(memory: readonly CheckMemo[], check: string, task: readonly string[]): CheckMemo | null {
  return memory.findLast((memo) => memo.check === check && sameTask(memo.stems, task)) ?? null;
}

// The lore skills: a question one of them could not answer is the same
// question when another is tried on it.
const LORE = new Set(["skill:arcana", "skill:history", "skill:nature", "skill:religion"]);

// How many times running this question has been missed: tries at the same
// task with the same check (or another lore skill on a lore question),
// counted back from the latest to the last one that succeeded. A try whose
// dice are still out counts for nothing.
export function missesBefore(memory: readonly CheckMemo[], check: string, task: readonly string[]): number {
  let misses = 0;
  for (const memo of [...memory].reverse()) {
    if (!(memo.check === check || (LORE.has(memo.check) && LORE.has(check))) || !sameTask(memo.stems, task) || memo.success === null) {
      continue;
    }
    if (memo.success) {
      break;
    }
    misses += 1;
  }
  return misses;
}

export type DcRuling = {
  dc: number;
  // The DC the call sent was set aside for the one the task stood at.
  kept?: { sent: number; prior: CheckMemo };
  // The task is harder than before, for a reason the table is told.
  raised?: { from: number; why: string };
};

// The DC a check is rolled at. A repeated try at the same task keeps the DC
// it had, unless the call says what made it harder (`harder`); an easier DC
// is taken as sent, since making a task easier is the GM's to give.
export function keptDc(prior: CheckMemo | null, sent: number, harder: string | undefined): DcRuling {
  if (!prior || sent <= prior.dc) {
    return { dc: sent };
  }
  const why = (harder ?? "").trim();
  return why ? { dc: sent, raised: { from: prior.dc, why: why.slice(0, 200) } } : { dc: prior.dc, kept: { sent, prior } };
}

// What the answer says of a DC that was kept.
export function keptDcNote(ruling: DcRuling): string | null {
  if (!ruling.kept) {
    return null;
  }
  return `rolled at DC ${ruling.dc}, not the ${ruling.kept.sent} sent: this is the same task as before ("${ruling.kept.prior.reason}"), and a repeated try keeps its DC. If something in the story has made it harder, say what in harder and the table is told.`;
}

// What the table reads when a task got harder.
export function raisedDcLine(ruling: DcRuling): string | null {
  return ruling.raised ? `This is harder than it was (DC ${ruling.raised.from} before, DC ${ruling.dc} now): ${ruling.raised.why.replace(/[.\s]+$/u, "")}.` : null;
}

// Whether a check stands in the way of the story's current beat: its task
// shares two words with the beat or one of its open waypoints.
export function guardsBeat(task: readonly string[], beatTexts: readonly string[], language: TableLanguage): boolean {
  return beatTexts.some((text) => {
    const told = new Set(stems(text, language));
    return task.filter((stem) => told.has(stem)).length >= 2;
  });
}

function overruledOf(raw: unknown): CheckMemo["overruled"] | null {
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!record || typeof record.seq !== "number") {
    return null;
  }
  return {
    seq: record.seq,
    stands: record.stands === true,
    advantage: record.advantage === true,
    dice: Array.isArray(record.dice) ? record.dice.filter((die): die is string => typeof die === "string" && /^\d{1,2}d\d{1,3}$/.test(die)).slice(0, 4) : [],
  };
}

// The overruled roll a check asked again answers to: the latest memo of this
// character, check and task that the table's ruling marked, or null.
export function overruledTry(memory: readonly CheckMemo[], characterId: string, check: string, task: readonly string[]): CheckMemo | null {
  return memory.findLast((memo) => memo.overruled !== undefined && memo.characterId === characterId && memo.check === check && sameTask(memo.stems, task)) ?? null;
}

export function rememberCheck(memory: readonly CheckMemo[], memo: CheckMemo): CheckMemo[] {
  return [...memory, { ...memo, reason: memo.reason.slice(0, CHECK_REASON_MAX) }].slice(-CHECK_MEMORY_MAX);
}

// Anything unreadable reads as nothing remembered.
export function normalizeCheckMemory(raw: unknown): CheckMemo[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .flatMap((entry) => {
      const record = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : null;
      const dc = Math.round(Number(record?.dc));
      if (!record || typeof record.check !== "string" || !Number.isFinite(dc)) {
        return [];
      }
      return [
        {
          check: record.check,
          reason: String(record.reason ?? "").slice(0, CHECK_REASON_MAX),
          stems: Array.isArray(record.stems) ? record.stems.filter((stem): stem is string => typeof stem === "string").slice(0, 40) : [],
          dc,
          success: typeof record.success === "boolean" ? record.success : null,
          total: typeof record.total === "number" && Number.isFinite(record.total) ? record.total : null,
          characterId: String(record.characterId ?? ""),
          turnId: String(record.turnId ?? ""),
          at: String(record.at ?? ""),
          ...(typeof record.raisedFrom === "number" && Number.isFinite(record.raisedFrom) ? { raisedFrom: record.raisedFrom } : {}),
          ...(overruledOf(record.overruled) ? { overruled: overruledOf(record.overruled) as NonNullable<CheckMemo["overruled"]> } : {}),
        },
      ];
    })
    .slice(-CHECK_MEMORY_MAX);
}
