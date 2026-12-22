import { textKey } from "@/lib/language/text-logic";

// The workshop reaction actions use_reaction is resolving now, by sheet and
// name (src/lib/dm/feature-action-reaction.ts): the cast guard takes a
// reaction action's cost only while its trigger is being answered, so a
// cast_at_enemy sent for one with no trigger is sent to use_reaction instead.
// Its own module, with nothing imported that imports the cast guard.
const answering = new Set<string>();
const answerMark = (sheetId: string, name: string) => `${sheetId}|${textKey(name)}`;

export function answeringReaction(sheetId: string, name: string): boolean {
  return answering.has(answerMark(sheetId, name));
}

export function whileAnswering<T>(sheetId: string, name: string, run: () => T): T {
  const mark = answerMark(sheetId, name);
  answering.add(mark);
  try {
    return run();
  } finally {
    answering.delete(mark);
  }
}
