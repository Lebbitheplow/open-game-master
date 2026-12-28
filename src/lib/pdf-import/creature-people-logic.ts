import type { DraftRecord } from "./draft-logic.ts";
import { fold } from "./title-words-logic.ts";

// A model asked for the people in a book lists some of its creatures too:
// "the Crowned Ogre" the book prints a stat block for is a creature to
// fight, not someone to know. A villain with a stat block under their own
// name is both, and stays. Pure.

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const single = (name: string) => name.replace(/([^s])s$/, "$1");
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// "a winged devil", "three winged devils", "eine Riesenspinne": one of a kind,
// where a person is only ever themself.
const ONE_OF = "(?:an?|one|two|three|four|five|six|another|each|every|une?|deux|trois|quatre|cinq|chaque|un[oa]s?|dos|tres|cuatro|cinco|cada|eine[nmrs]?|ein|zwei|drei|vier|f\u00fcnf|jede[nmrs]?|bir|iki|\u00fc\u00e7|\\d{1,2}|\\d{1,2} ?x|\\d*d\\d+(?: ?[+] ?\\d+)?)";

// A person's own things, which a model has nothing to say of for a creature
// that is only met.
const OWN = ["gender", "personality", "goals", "secret", "faction"] as const;

// Whether the book tells of this name as one of its creatures. `text` is the
// book's words, folded.
function isKind(person: DraftRecord, people: DraftRecord[], text: string): boolean {
  if (!OWN.some((field) => str(person.data[field]))) return true;
  const name = single(fold(person.name));
  // Someone else fights with it.
  if (people.some((other) => other !== person && single(fold(str(other.data.statBlock))) === name)) return true;
  return new RegExp(`(?:^| )${ONE_OF} ${escaped(name)}s?(?= |$)`).test(text);
}

// The people of a draft without the creatures only a model took for people.
// `known` says a name is a creature's in the rules (the book fights with it
// and prints no block).
export function withoutCreatures(records: DraftRecord[], sections: Array<{ text: string }>, known: (name: string) => boolean = () => false): DraftRecord[] {
  const creatures = new Set(records.filter((record) => record.kind === "monster").map((record) => single(fold(record.name))));
  const people = records.filter((record) => record.kind === "npc");
  const doubted = people.filter((person) => person.from === "model" && (creatures.has(single(fold(person.name))) || known(person.name)));
  if (!doubted.length) return records;
  const text = fold(sections.map((section) => section.text).join("\n"));
  const gone = new Set(doubted.filter((person) => isKind(person, people, text)));
  return records.filter((record) => !gone.has(record));
}
