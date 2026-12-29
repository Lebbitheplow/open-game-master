// The question a finished story asks its party lead (arc-logic.ts, "the
// story can end"). Pure: what is asked, when, and what each answer means.
// src/lib/dm/story-ending.ts reads the campaign and writes the answer.

// What the lead's banner shows: the saga that ended.
export type StoryEnding = { saga: string; sagaIndex: number };

// What the lead may answer: the story goes on with a new saga for the same
// party, it ends here for good, or not now (the story rests, and the choice
// stays in the Story panel).
export const ENDING_ANSWERS = ["continue", "end", "later"] as const;
export type EndingAnswer = (typeof ENDING_ANSWERS)[number];

// The record of the question, kept as the table's event: asked, or settled
// with the answer given. One per saga: a sequel's own ending asks again.
export type EndingRecord = { sagaIndex: number; state: "asked" | EndingAnswer };

export function endingRecordOf(payload: unknown): EndingRecord | null {
  const value = payload as Partial<EndingRecord> | null;
  const sagaIndex = Number(value?.sagaIndex);
  if (!value || !Number.isInteger(sagaIndex) || sagaIndex < 1) {
    return null;
  }
  const state = value.state === "asked" || ENDING_ANSWERS.includes(value.state as EndingAnswer) ? value.state : null;
  return state ? { sagaIndex, state: state as EndingRecord["state"] } : null;
}

// Lines of play the homecoming is given before the lead is asked: three
// exchanges, a scene's worth. Asked in the breath that ends the finale, the
// question would stand over the last blow; the table gets its way home first.
export const HOMECOMING_LINES = 6;

// Whether the lead is asked now. Once per saga, after the homecoming has had
// its lines, and never while the table is in the middle of something (a
// fight, a roll, a question of the GM's).
export function endingDue(input: {
  rests: boolean;
  sagaIndex: number;
  record: EndingRecord | null;
  linesSinceEnd: number;
  held: boolean;
}): boolean {
  if (!input.rests || input.held) {
    return false;
  }
  if (input.record && input.record.sagaIndex === input.sagaIndex) {
    return false;
  }
  return input.linesSinceEnd >= HOMECOMING_LINES;
}

// Whether the question stands open on the lead's screen.
export function endingOpen(rests: boolean, sagaIndex: number, record: EndingRecord | null): boolean {
  return rests && record?.sagaIndex === sagaIndex && record.state === "asked";
}
