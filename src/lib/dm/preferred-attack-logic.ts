// Preferred weapons (issue 1500, step 3): which of its attacks a creature
// reaches for first, and when it changes ("javelins until they close, then
// the spear"). As ruled there, the server chooses: enemy_attack already picks
// the attack when the storyteller names none, and a preference only changes
// that pick. The model is told nothing and no call of its own is refused.
//
// Where an author says it: a prepared fight's notes ("Tactics, what they
// want, when they run"), which go with the fight since step 2, and with none
// a Workshop creature's own How it fights (tactics-logic.ts). A creature prefers the attacks of its own block
// that the notes name, in the order they name them. No word of the notes is
// read but those names, so a note in any language is read alike; a note that
// names an attack to forbid it ("never the bows") is read as naming it, and
// its author writes what the creature does use instead.
//
// Pure: no database, no board. src/lib/dm/preferred-attack.ts hands it the
// fight's note and what the board says, and scripts/test-preferred-attack-
// logic.mjs drives it directly.
import { plainAttackName } from "@/lib/bestiary/attack-text";
import { phraseOffsets } from "@/lib/language/text-logic";
import { pluralForms } from "@/lib/srd/name-forms";

// An attack's name without the tag a block prints in brackets ("Fire Breath
// (Recharge 5-6)") or a magic weapon's bonus ("Longsword +1", the one a
// prepared fight placed): an author writes the name, not the tag.
const bareName = (name: string) => plainAttackName(name.replace(/\([^)]*\)/g, " "));

// Where the notes first name this attack, whole, in the singular or the
// plural ("shortbows" is the Shortbow, as a Multiattack's "spike attacks" is
// the Spike); null when they do not. Never the attack whose name holds the
// word: "crossbows" is no Heavy Crossbow.
function firstNamedAt(note: string, name: string): number | null {
  const bare = bareName(name).trim();
  const offsets = bare ? pluralForms(bare).flatMap((form) => phraseOffsets(note, form)) : [];
  return offsets.length ? Math.min(...offsets) : null;
}

// The attacks of a block that a fight's notes name, first named first. Two
// named at the same place (a longer name that starts with a shorter one)
// keep the longer first, and the block's own order settles the rest.
export function attacksNamed<Attack extends { name: string }>(note: string, attacks: readonly Attack[]): Attack[] {
  return attacks
    .map((attack, index) => ({ attack, index, at: firstNamedAt(note, attack.name) }))
    .filter((entry): entry is { attack: Attack; index: number; at: number } => entry.at !== null)
    .sort((a, b) => a.at - b.at || bareName(b.attack.name).trim().length - bareName(a.attack.name).trim().length || a.index - b.index)
    .map((entry) => entry.attack);
}

// What the board says of this swing.
// `lands`: whether the attack can land on the target this turn, the walk in
// counted.
// `rangedOnly`: whether the attack is made only at range (a bow, not a
// javelin or a dagger, which are a blow in the hand).
// `beside`: the target stands beside the creature. A shot made there is at
// disadvantage (SRD 5.1, Ranged Attacks in Close Combat), which is when a
// creature that prefers its bow puts it down.
export type SwingBoard<Attack> = {
  lands: (attack: Attack) => boolean;
  rangedOnly: (attack: Attack) => boolean;
  beside: boolean;
};

// The attack a creature makes when none is named: the first its fight's
// notes name that can land this turn, passing over a bow while the target
// stands beside it. Null when the notes name none of its attacks, or none
// that serves now: the server's pick is then what it always was.
export function preferredAttack<Attack extends { name: string }>(note: string, attacks: readonly Attack[], board: SwingBoard<Attack>): Attack | null {
  if (!note.trim() || attacks.length < 2) {
    return null;
  }
  return attacksNamed(note, attacks).find((attack) => !(board.beside && board.rangedOnly(attack)) && board.lands(attack)) ?? null;
}
