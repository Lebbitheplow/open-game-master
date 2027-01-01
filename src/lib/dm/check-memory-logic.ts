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
//   - a ruling overruled is judged against the DC the task stood at;
//   - the same hero's same question, asked again with nothing changed since
//     the miss, is answered with that roll (standingMiss).
// "The same task" is the same skill, ability or tool, on a reason that
// shares its main words: the GM writes a reason on every call, and the same
// deed is told in the same nouns from one try to the next.

import { checkFamily } from "@/lib/dm/check-outcome-logic";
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
  // How things stood once the roll was made, for a question only (asksQuestion):
  // standingMiss reads them.
  asked?: AskedUnder;
};

export type AskedUnder = {
  // Where they stood, in what light and under which conditions, as one text
  // that is only ever compared whole.
  scene: string;
  // The clock's minute the dice were thrown at.
  instant: number;
  // The roll had advantage.
  eased: boolean;
  // Who the question was contested by, for a contest. Its DC was the other
  // side's roll, so no later try takes it over (priorTry).
  against?: string;
  // No dice: an earlier miss answered this asking.
  stood?: boolean;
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
  return memory.findLast((memo) => memo.asked?.against === undefined && memo.check === check && sameTask(memo.stems, task)) ?? null;
}

// Whether a check asks something: what one knows, finds, or reads in a person.
// A deed can plainly be tried again, a lock as often as the night allows, and
// so can a word to sway someone. So can Medicine, which stops a bleeding as
// often as it names a poison.
export function asksQuestion(check: { skill?: string | null; ability?: string | null; tool?: string | null }): boolean {
  return check.skill !== "medicine" && ["lore", "search", "read"].includes(checkFamily(check));
}

// A question told again in nearly the same words. Closer than sameTask, which
// only keeps a DC: this one withholds a roll, and a ledger read "for names,
// seals and who pays him" is not the strongbox gone through "for names, seals
// and receipts". `known`: every word must have been there before.
function sameQuestion(before: readonly string[], now: readonly string[], known: boolean): boolean {
  const had = new Set(before);
  const shared = now.filter((stem) => had.has(stem)).length;
  return shared === now.length ? shared >= 2 : !known && shared >= 3 && shared / now.length >= 3 / 4;
}

// What changes a question: half an hour gone by, which the scenes between
// add up to by themselves, or ten minutes of this turn that the storyteller
// says were spent.
const LATER_MINUTES = 30;
const SPENT_MINUTES = 10;

// The miss that answers a question asked again. Before, asking was worth a
// fresh d20 each time, so a search came up with something if it was only
// asked often enough. An ordinary table gives a new roll for a new approach,
// help or time spent; SRD 5.1 leaves it to the GM. So the miss stands while
// it is the same hero, check and words, in the same place, light and
// conditions, with no new advantage and the same DC. Null when it is a new
// question, or anything is different.
export function standingMiss(
  memory: readonly CheckMemo[],
  now: { check: string; characterId: string; turnId: string; stems: readonly string[]; asked: AskedUnder; dc: number | null; spent: number },
): CheckMemo | null {
  const at = memory.findLastIndex((memo) => memo.check === now.check && memo.characterId === now.characterId && memo.asked !== undefined && memo.asked.against === now.asked.against && sameQuestion(memo.stems, now.stems, false));
  const miss = memory[at];
  if (!miss?.asked || miss.success !== false || miss.total === null || miss.overruled) {
    return null;
  }
  // Asked again in the very turn the miss was given back: the storyteller was
  // told to name what is new, so one new word is enough.
  if (miss.asked.stood && miss.turnId === now.turnId && !sameQuestion(miss.stems, now.stems, true)) {
    return null;
  }
  // Somebody has found it out since.
  if (memory.slice(at + 1).some((memo) => memo.success === true && sameTask(memo.stems, miss.stems))) {
    return null;
  }
  const gone = now.asked.instant - miss.asked.instant;
  const changed =
    miss.asked.scene !== now.asked.scene ||
    gone >= LATER_MINUTES ||
    Math.min(gone, now.spent) >= SPENT_MINUTES ||
    (now.asked.eased && !miss.asked.eased) ||
    (now.dc !== null && now.dc !== miss.dc);
  return changed ? null : miss;
}

// What the answer says of it, beside what the miss means. It names no outcome
// of its own, so the two never pull the telling two ways.
export function standsNote(miss: Pick<CheckMemo, "total" | "dc">): string {
  return `This is the roll they made before (${miss.total} against DC ${miss.dc}): the same question by the same hero, with nothing changed since. Nothing was rolled again. Another approach, help or time spent (pass_time) is a new try: when the player's words give one, send the check again with it in reason.`;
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
    if (memo.asked?.against !== undefined || !(memo.check === check || (LORE.has(memo.check) && LORE.has(check))) || !sameTask(memo.stems, task) || memo.success === null) {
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

function askedOf(raw: unknown): AskedUnder | null {
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!record || typeof record.scene !== "string" || typeof record.instant !== "number") {
    return null;
  }
  return {
    scene: record.scene,
    instant: record.instant,
    eased: record.eased === true,
    ...(typeof record.against === "string" ? { against: record.against } : {}),
    ...(record.stood === true ? { stood: true } : {}),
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
          ...(askedOf(record.asked) ? { asked: askedOf(record.asked) as AskedUnder } : {}),
        },
      ];
    })
    .slice(-CHECK_MEMORY_MAX);
}
