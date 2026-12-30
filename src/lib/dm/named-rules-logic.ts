// The whole text of an item or feat somebody at the table just named (issue
// 1668). The sheet's lines are summaries, short enough to ride every turn, and
// a question is about the sentence a summary leaves out: asked whether Agile
// Armor lets more Dexterity through, the GM read "less bulky than its
// nonmagical version" and answered no. So what is named is read whole, that
// turn, with room bounded for a small window. Pure: named-rules.ts reads the
// sheets and the pack.
import { bestPassage, splitPassages } from "@/lib/dm/passage";
import { containsPhrase, textKey } from "@/lib/language/text-logic";

export type RuleSource = {
  // What the line calls it.
  name: string;
  // The other names the table may say it by.
  spellings: string[];
  // The server applies all its text says (an SRD item: every one is wired), so
  // only a question needs the text; read as narration it would be applied
  // twice.
  runs: boolean;
  // Read only once it is named: a pack holds dozens and a line names one.
  read: () => string | null;
  // Where it is and whether it is on: an item does nothing from the pack when
  // its text says "while wearing".
  held?: string;
};

export type RuleText = { name: string; text: string; held?: string };

export type TextRoom = { each: number; total: number };
export const TURN_ROOM: TextRoom = { each: 1_600, total: 3_200 };
// A call packed for a small window (tool-profiles.ts).
export const COMPACT_ROOM: TextRoom = { each: 700, total: 700 };
export const ASK_ROOM: TextRoom = { each: 2_400, total: 6_000 };

// The pack's longest are twenty times its usual text, and a passage of this
// length holds one property with its numbers.
const PASSAGE = 500;
const LEFT_OUT = "(shortened: more of its text is left out here)";

// A question, in any script's mark, or a line said out of character.
export function asksSomething(line: string): boolean {
  return /[?？؟]|^\s*\(?ooc\b/i.test(line);
}

// The sources these lines name, the newest line's first.
export function sourcesNamed(sources: readonly RuleSource[], lines: readonly string[]): RuleSource[] {
  const found: RuleSource[] = [];
  const seen = new Set<string>();
  for (const line of [...lines].reverse()) {
    const asks = asksSomething(line);
    for (const source of sources) {
      const key = textKey(source.name);
      if (!key || seen.has(key) || (source.runs && !asks)) {
        continue;
      }
      if ([source.name, ...source.spellings].some((name) => textKey(name) && containsPhrase(line, name))) {
        seen.add(key);
        found.push(source);
      }
    }
  }
  return found;
}

// A text in the room there is: whole when it fits, else its opening and the
// passages that bear on what was asked, in their own order, saying more is
// left out, so a missing line is never read as a missing rule.
export function fitText(text: string, room: number, score: (passage: string) => number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= room) {
    return flat;
  }
  const passages = splitPassages(text, PASSAGE);
  const ranked = passages.map((passage, index) => ({ passage, index, score: index === 0 ? Infinity : score(passage) })).sort((a, b) => b.score - a.score || a.index - b.index);
  const kept: typeof ranked = [];
  let left = room - LEFT_OUT.length;
  for (const entry of ranked) {
    if (entry.passage.length + 5 <= left) {
      kept.push(entry);
      left -= entry.passage.length + 5;
    }
  }
  const body = kept.length
    ? kept.sort((a, b) => a.index - b.index).map((entry) => entry.passage).join(" ... ")
    : bestPassage(text, score, Math.max(80, room - LEFT_OUT.length));
  return `${body} ${LEFT_OUT}`;
}

// The texts of what was named, inside the whole room. One past it is dropped
// rather than cut to a stub: its line on the sheet still says it says more.
export function readTexts(sources: readonly RuleSource[], room: TextRoom, score: (passage: string) => number): RuleText[] {
  const out: RuleText[] = [];
  let left = room.total;
  for (const source of sources) {
    if (left < Math.min(room.each, 400)) {
      break;
    }
    const whole = source.read()?.trim();
    if (whole) {
      const text = fitText(whole, Math.min(room.each, left), score);
      left -= text.length;
      out.push({ name: source.name, text, ...(source.held ? { held: source.held } : {}) });
    }
  }
  return out;
}
