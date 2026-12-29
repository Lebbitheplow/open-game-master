// Taking one wrong result back in an out-of-character answer (arc run
// 2026-12-28, #34): "that bolt should have missed Isk" was agreed with and
// left on the sheet, since the GM had no way to undo a blow. The last results
// are listed for that answer alone, each under a mark, and the GM names the
// mark of the one that was wrong (ooc-results.ts puts it back). It adds
// nothing to a turn's prompt, and it is no tool: a turn never undoes.
//
// Pure, no "@/" imports, so a test loads it directly.
import { fieldWords } from "../sheet-audit-logic.ts";

// A line of its own that names marks, or says it has none to name; and the
// same words run into a sentence. "Take back your sword" is the answer's.
const MARK_LINE = /^[^\p{L}\n]*(?:TAKE BACK\b[^\p{L}\n]*\bR\d+\b[^\n]*|TAKE BACK:[^\n]*)$/gimu;
const MARK_INLINE = /[^\p{L}\p{N}\n.!?]*\bTAKE BACK\b[^\p{L}\n]*\bR\d+\b(?:(?:[\s,&]|and)*\bR\d+\b)*[*_)\]]*/giu;

// What the reply asks to have taken back, and the reply as the table reads
// it: the words that name marks are the server's and are never shown.
export function readTakeBack(reply: string): { marks: string[]; text: string } {
  const marks: string[] = [];
  const cut = (words: string) => {
    marks.push(...[...words.matchAll(/\bR\d+\b/gi)].map(([mark]) => mark.toUpperCase()));
    return "";
  };
  const text = reply.replace(MARK_LINE, cut).replace(MARK_INLINE, cut);
  return { marks: [...new Set(marks)], text: text.replace(/\n{3,}/g, "\n\n").trim() };
}

type Slots = Record<string, { used?: number } | null | undefined>;
type Line = { name?: string; qty?: number };

const counts = (value: unknown) => {
  const out = new Map<string, number>();
  for (const entry of Array.isArray(value) ? value : []) {
    const name = typeof entry === "string" ? entry : ((entry as Line | null)?.name ?? "");
    if (name) {
      out.set(name, (out.get(name) ?? 0) + (typeof entry === "string" ? 1 : ((entry as Line).qty ?? 1)));
    }
  }
  return out;
};

// One sheet change in words, for the GM to tell the results apart: "hit
// points 21 to 9, spell slots level 2 one more spent".
export function changeWords(before: Record<string, unknown>, patch: Record<string, unknown>): string {
  const said: string[] = [];
  for (const [key, after] of Object.entries(patch)) {
    const was = before[key];
    if (typeof after === "number" && typeof was === "number") {
      if (after !== was) {
        said.push(`${fieldWords(key)} ${was} to ${after}`);
      }
    } else if (key === "conditions" || key === "equipment") {
      const [then, now] = [counts(was), counts(after)];
      for (const name of new Set([...then.keys(), ...now.keys()])) {
        const change = (now.get(name) ?? 0) - (then.get(name) ?? 0);
        if (change) {
          said.push(`${change > 0 ? "gained" : "lost"} ${name}${Math.abs(change) > 1 ? ` x${Math.abs(change)}` : ""}`);
        }
      }
    } else if (key === "spellcasting") {
      const [then, now] = [was, after].map((value) => ((value as { slots?: Slots } | null)?.slots ?? {}));
      for (const level of Object.keys(now)) {
        const change = (now[level]?.used ?? 0) - (then[level]?.used ?? 0);
        if (change) {
          said.push(`${Math.abs(change)} level ${level} slot${Math.abs(change) > 1 ? "s" : ""} ${change > 0 ? "spent" : "given back"}`);
        }
      }
    } else if (key !== "conditionMeta") {
      said.push(fieldWords(key));
    }
  }
  return [...new Set(said)].join(", ");
}

export function resultsBlock(results: ReadonlyArray<{ mark: string; line: string }>): string {
  return results.length
    ? `The last results on record, newest first: ${results.map(({ mark, line }) => `${mark} ${line}`).join("; ")}. If a player says one of these was wrong and they are right, take it back yourself: put the line "TAKE BACK: ${results[0].mark}" in your reply, with the mark of the wrong one (several marks only when each was wrong). The server puts back exactly what that result changed. Do not set those figures by hand, and never tell the marks to the players. What is not listed here, the party lead can revert from the event log.`
    : "";
}

export function takenBackPrompt(done: readonly string[], refused: readonly string[]): string {
  return `[System] On the results named: ${[
    done.length ? `Taken back: ${done.join("; ")}.` : "",
    refused.length ? `Not taken back: ${refused.join("; ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ")} Now answer the player out of character, in one or two sentences: say what was changed on the record and why${refused.length ? ", and what was not" : ""}.`;
}
