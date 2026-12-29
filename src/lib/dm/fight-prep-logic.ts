// The one text of prep a fight is played by (issue 1500, "which faction is
// in a fight"). The table's prep may say how the enemies fight in four
// places, and the storyteller is given one of them, the nearest:
//
//   1. the prepared fight's own notes (encounter-template-logic.ts fightNote);
//   2. what its creatures say of themselves (tactics-logic.ts tacticsLine);
//   3. how the faction or the culture the fight names as its own fights
//      (src/lib/worldforge/company.ts COMPANY_TACTICS_MAX): one pointer on
//      the prepared fight, to a faction or to a culture, so 3 and 4 of the
//      ruling ("then the faction, then the culture") are the one step here.
//
// One text and never two: each is held to its own cap, so a fight costs the
// prompt no more with a faction than it did with a note. The engine reads
// the same one where it picks an enemy's attack (preferred-attack.ts), so
// the storyteller and the server cannot be playing by different words.
//
// Pure: no database. scripts/test-fight-prep-logic.mjs drives it directly.
import { fightNoteLine } from "@/lib/dm/encounter-template-logic";
import { creatureTactics, tacticsLine } from "@/lib/dm/tactics-logic";
import { readCompanyTactics } from "@/lib/worldforge/company";

// Whose fight it is, as the fight's own row keeps it: the name and the text
// as they stood when the fight began, so a page edited in the workshop since
// does not change a fight already running (as its notes do not).
export type FightSource = { name: string; tactics: string };

const SOURCE_NAME_MAX = 80;

// From whatever was stored or resolved; null unless it says how they fight.
export function readFightSource(value: unknown): FightSource | null {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const name = typeof raw.name === "string" ? raw.name.replace(/\s+/g, " ").trim().slice(0, SOURCE_NAME_MAX).trimEnd() : "";
  const tactics = readCompanyTactics(raw.tactics);
  return name && tactics ? { name, tactics } : null;
}

// The line as the storyteller reads it. It names whose way of fighting this
// is, says whose words these are and that the table must not hear them, as
// a fight's notes and a creature's Tactics do.
export function sourceTacticsLine(source: FightSource): string {
  return `How ${source.name} fights, from the table's prep (secret: play the enemies by it, and never read it out): ${source.tactics}`;
}

type Fighting = { displayName: string; stats: { tactics?: string } };

export type FightPrep = { from: "fight" | "creatures" | "source" | "none"; line: string };

// `creatures`: those still standing. A creature that has fallen says
// nothing, so a faction's text comes back once the last creature with words
// of its own is down.
export function fightPrep(note: string, creatures: readonly Fighting[], source: FightSource | null): FightPrep {
  if (note) {
    return { from: "fight", line: fightNoteLine(note) };
  }
  const own = tacticsLine(creatures);
  if (own) {
    return { from: "creatures", line: own };
  }
  return source ? { from: "source", line: sourceTacticsLine(source) } : { from: "none", line: "" };
}

// The words the engine reads for one creature's habits, from the same
// source the storyteller was given. `foe`: whether it fights on the enemies'
// side. The fight's notes and its faction's text are prep for the enemies,
// and say nothing of an ally of the party's or of a creature a spell has
// turned; a creature's own words are its own on either side.
export function prepWordsFor(note: string, creatures: readonly Fighting[], source: FightSource | null, creature: Fighting, foe: boolean): string {
  const prep = fightPrep(note, creatures, source);
  if (prep.from === "fight") {
    return foe ? note : "";
  }
  if (prep.from === "source") {
    return foe && source ? source.tactics : "";
  }
  return creatureTactics(creature.stats.tactics);
}
