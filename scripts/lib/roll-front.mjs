// A roll's words as its card shows them behind who it puts in front (issue
// #1064, step 3). A save, a check and a die name who rolls in their
// sentence ("Aria: DEX save against Fireball"). The card that shows that
// same creature in front leaves the name out of the words, so it is said
// once (src/lib/roll-words.ts rollWords `front`).
//
// The suites that hold a site to its words write each sentence whole, in
// every language, as it is stored and as a surface with nobody in front
// reads it. This says what the card reads of that sentence, from the stored
// roll's own fields and not from its words: who rolls (`who`) is left out
// where they are, by kind and id, the roll's attacker, or else the sheet
// the card is drawn with. Several that roll as one keep their name with
// their number. A sentence that does not open with the name it should
// leave out fails here, so a case cannot pass by reading nothing.
import assert from "node:assert/strict";

export function behindFront(translate, locale, words, roll, sheet) {
  const said = roll.parts?.save ?? roll.parts?.check ?? roll.parts?.die;
  const who = said?.who;
  const by = roll.attacker;
  const front = by ? (by.kind === "hazard" ? null : by) : sheet ? { kind: "sheet", id: sheet.id } : null;
  if (!who?.id || !front || who.id !== front.id || who.kind !== front.kind || typeof roll.parts.check?.count === "number") {
    return words;
  }
  const opens = translate(locale, "{who}: {words}", { who: who.name, words: "" });
  assert.ok(words.startsWith(opens), `"${words}" (${locale}) does not open with "${opens}", and its fields say ${who.name} rolls and is in front of its card`);
  return words.slice(opens.length);
}
