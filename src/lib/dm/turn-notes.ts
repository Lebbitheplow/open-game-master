// The notes the server leaves the next turn's GM (a call refused, an arrival
// nothing moved, a fight nobody started) are kept as GM facts and retired one
// exchange later. They speak of calls and of the last reply, not of the world,
// so whoever builds on the facts leaves them out: the chapter's extraction
// call, which rewords what is on file into facts the whole party reads, the
// recap's whisper to the GM, and a search of the lore (full arc run
// 2026-12-28).
import { UNMOVED_ARRIVAL, UNSTARTED_FIGHT } from "@/lib/dm/engine-boundary";
import { normalizeSubject } from "@/lib/dm/fact-logic";
import { ITEM_NOTE } from "@/lib/dm/item-claims-logic";
import { PASSED_OVER } from "@/lib/dm/left-out";
import { REFUSED_LAST_TURN } from "@/lib/dm/refused-calls";
import { MOVE_NOTE } from "@/lib/dm/story-moves-logic";
import { UNTOLD_TIME } from "@/lib/dm/time-told-logic";

const WHOLE = new Set([UNSTARTED_FIGHT, PASSED_OVER, REFUSED_LAST_TURN, UNTOLD_TIME].map(normalizeSubject));
// These carry a place, a thing or a pair of people after their own words.
const OPENING = [UNMOVED_ARRIVAL, ITEM_NOTE, MOVE_NOTE].map(normalizeSubject);

export function isTurnNote(fact: { subject: string; knownBy: unknown }): boolean {
  return fact.knownBy === "dm" && (WHOLE.has(fact.subject) || OPENING.some((words) => fact.subject.startsWith(words)));
}
