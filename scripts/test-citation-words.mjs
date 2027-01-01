// What a cited line is called on screen (src/lib/dm/citation-words.ts). The
// labels are the ones ask.ts, ask-plan.ts and lore-check.ts put on the record.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { citationLabel } = await import("../src/lib/dm/citation-words.ts");
const t = (text, vars = {}) => Object.entries(vars).reduce((line, [key, value]) => line.replace(`{${key}}`, String(value)), text);
const label = (kind, ref) => citationLabel(t, { kind, ref });

const CASES = [
  // As the model copies them, with the type said twice, once, or bracketed.
  ["chapter", "chapter:1", "Chapter 1"],
  ["chapter", "[chapter:12]", "Chapter 12"],
  ["chapter", "3", "Chapter 3"],
  ["chapter", "", "The story so far"],
  ["scene", "scene:ch2@812", "Scene, Chapter 2"],
  ["scene", "ch2@812", "Scene, Chapter 2"],
  ["scene", "", "Scene"],
  ["summary", "summary", "The story so far"],
  // An id or a message number says nothing to a reader.
  ["fact", "fact:9f3c21aa", "Fact"],
  ["recent", "recent:812", "Recent scene"],
  ["roll", "roll:77aa01bc", "Dice"],
  ["secret", "secret:0b1c2d3e", "Secret"],
  // A name does.
  ["npc", "npc:Old Marta", "Character: Old Marta"],
  ["npc", "Old Marta", "Character: Old Marta"],
  ["fact", "fact:npc-Old Marta", "Character: Old Marta"],
  ["place", "place:The Mill: Cellar", "Place: The Mill: Cellar"],
  ["rule", "rule:Grappling", "Rules: Grappling"],
  ["lore", "lore:The Drowned King", "Lore: The Drowned King"],
  ["faction", "faction:Salt Guild", "Faction: Salt Guild"],
  ["sheet", "sheet", "Character sheet"],
  ["sheet", "sheet:Cloak of Elvenkind", "Character sheet: Cloak of Elvenkind"],
  ["vitals", "vitals", "Hit points"],
  ["premise", "premise", "Background"],
  // The kind and the label may differ; the label is the server's own.
  ["plan", "beat:4", "Beat 4"],
  ["plan", "plan", "Plan"],
  ["outline", "outline", "Outline"],
  ["something new", "x:1", "Fact"],
];
for (const [kind, ref, shown] of CASES) {
  assert.equal(label(kind, ref), shown, `${kind} ${ref}`);
}
console.log(`${CASES.length} passed`);
