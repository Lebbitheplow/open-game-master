// What a roll names and what a person's adjudication writes, in the reader's
// language (issue #1499): the names a roll card keeps as they were written
// (roll-words.ts), the table note a person's rolls leave
// (src/lib/dm/persons-record-logic.ts), and the few speeches the engine puts
// in a companion's mouth. Lazy with a language's catalog, through
// line-readers.ts: the roll cards are on the table page, and these lists
// would weigh on its first load. scripts/test-roll-card-words.mjs holds every
// list here to the engine's own. Pure and database-free.
import { chipName, conditionWord } from "@/lib/battlemap/hand-display";
import { zoneName } from "@/lib/battlemap/zone-words";
import { contentName } from "@/lib/content/names";
import type { SpokenLine } from "@/lib/dm/speech";
import { frTables, nameTables } from "@/lib/i18n/fr-tables";
import type { LineT } from "@/lib/i18n/line-readers";
import { hasMessage } from "@/lib/i18n/translate";
import { textKey } from "@/lib/language/text-logic";
import { pendingWords, personsChangeWords, rollKindsWords } from "@/lib/roll-labels";
import { RESOURCE_DEFS } from "@/lib/srd/class-resources";
import { resourceDisplayName } from "@/lib/srd/class-resources-fr";

// ---- what a roll names ----

// The areas that are no spell: gear on the ground, what an area turns into,
// a feature's own (src/lib/battlemap/zones-*.ts).
export const ROLL_AREAS = [
  "Caltrops", "Ball Bearings", "Oil", "Burning Oil", "Burning Web", "Frigid Air", "Ink Cloud", "Blade of Disaster", "Tentacle of the Deeps",
  "Spirit Totem", "Spreading Spores", "Eldritch Cannon", "Dread Lord", "Wild Surge", "Smoke Bomb", "Gear Swarm", "Dissolving Mist", "Dawnlight",
  "Quarantine Ring", "Garden of Grief", "Rat Tide", "Sanctified Ground", "Warding Sigil", "Grounding Rig",
] as const;

// The SRD's poisons (src/lib/srd/afflictions.ts POISONS), and the vial a
// blade is coated with (attack-onhit.ts).
export const ROLL_POISONS = [
  "Assassin's Blood", "Burnt Othur Fumes", "Crawler Mucus", "Drow Poison", "Essence of Ether", "Malice", "Midnight Tears", "Oil of Taggit",
  "Pale Tincture", "Purple Worm Poison", "Serpent Venom", "Torpor", "Truth Serum", "Wyvern Poison", "Basic poison",
] as const;

// The SRD's traps (src/lib/srd/trap-specs.ts SAMPLE_TRAPS).
export const ROLL_TRAPS = [
  "Hunting Trap", "Collapsing Roof", "Falling Net", "Fire-Breathing Statue", "Simple Pit", "Hidden Pit", "Locking Pit", "Spiked Pit",
  "Spiked Pit (poisoned)", "Poison Darts", "Poison Needle", "Sphere of Annihilation", "Rolling Sphere",
] as const;

const listed = (names: readonly string[]) => new Map(names.map((name) => [textKey(name), name]));
const AREAS = listed(ROLL_AREAS);
const POISONS = listed(ROLL_POISONS);
const TRAPS = listed(ROLL_TRAPS);

const areaWords = (t: LineT, name: string) => (AREAS.has(textKey(name)) ? zoneName(name, t) : name);

function listedWords(t: LineT, list: ReadonlyMap<string, string>, name: string): string {
  const known = list.get(textKey(name));
  return known ? t(known) : name;
}

// A feature's print wherever the tables keep it: they key it by its class or
// its species, which a roll does not say, so it is read only where every
// holder of the name prints it alike.
function featurePrint(name: string, t: LineT): string | null {
  const key = name.toLowerCase().replace(/['’,.;:!?()[\]"]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const locale = t.locale ?? "en";
  const held = locale === "fr" ? [frTables()?.names, frTables()?.translated] : [nameTables(locale)];
  const prints = new Set(
    held
      .flatMap((tables) => [tables?.classFeatures, tables?.speciesTraits])
      .flatMap((table) => Object.entries(table ?? {}))
      .filter(([row]) => row.slice(row.indexOf(":") + 1) === key)
      .map(([, print]) => print),
  );
  return prints.size === 1 ? [...prints][0] : null;
}

function featureWords(t: LineT, name: string): string {
  const locale = t.locale ?? "en";
  // A feature named like a spell is not that spell.
  if (contentName("spells", name, locale) !== name) return name;
  const key = textKey(name);
  for (const def of RESOURCE_DEFS) {
    const print = textKey(def.displayName) === key ? resourceDisplayName(def.id, locale) : null;
    if (print) return print;
  }
  const print = featurePrint(name, t) ?? areaWords(t, name);
  return print === name ? chipName(name, locale) : print;
}

// A lasting effect goes by the spell, the condition or the feature that lays
// it, or by words of the GM's, which stay as they are.
function effectWords(t: LineT, name: string): string {
  const locale = t.locale ?? "en";
  const word = conditionWord(name, t, locale);
  if (word !== name) return word;
  const spell = contentName("spells", name, locale);
  return spell === name ? featureWords(t, name) : spell;
}

// A name a roll keeps with no key, by the kind of thing its parts say it is
// (roll-parts.ts RollUsed). Always a whole name out of a closed list or an
// official table: a roll's item with no key is gear on the ground, a poison
// or a workshop's own entry, and its parts do not say which, so the items'
// names are never tried for it.
export function rollNameLine(t: LineT, kind: string, name: string): string {
  switch (kind) {
    case "feature":
      return featureWords(t, name);
    case "effect":
      return effectWords(t, name);
    case "trap":
      return listedWords(t, TRAPS, name);
    // What a spell's area turns into is laid under a name no spell has.
    case "spell":
      return areaWords(t, name);
    case "item": {
      const area = areaWords(t, name);
      if (area !== name) return area;
      const poison = listedWords(t, POISONS, name);
      // A trap a character sets lies on the board as a zone of its name.
      return poison === name ? listedWords(t, TRAPS, name) : poison;
    }
    default:
      return name;
  }
}

// ---- a person's adjudication ----

// The kinds of persons-record-logic.ts, each with the rolls it stands for.
const ROLLED: Readonly<Record<string, readonly string[]>> = {
  "to hit": ["attack"],
  damage: ["damage"],
  "a check": ["skill_check", "ability_check"],
  "a saving throw": ["saving_throw"],
  initiative: ["initiative"],
  dice: ["custom"],
};
const KIND = Object.keys(ROLLED).join("|");
const ROLLS = new RegExp(`^([^.!?\\n]+?) rolls ((?:${KIND})(?:(?:, | and )(?:${KIND}))*)(?: \\((.+?)\\))?\\.(?= |$)`, "u");

// The roller where the engine had no name to give.
const STAND_INS = new Set(["The GM", "A player", "The fall"]);

// The detail of a roll this seat no longer holds is a sentence of the older
// roll writers' or a newer one's; the first are read as an old card's are,
// and any other stays as written.
function detailWords(t: LineT, kinds: readonly string[], detail: string): string {
  for (const kind of ROLLED[kinds[0]]) {
    const words = pendingWords(t, { kind, detail, reason: "" });
    if (words !== detail) return words;
  }
  return detail;
}

// The whole note, or null when a part of it is not the engine's: read from
// its own words, for a seat that does not hold every roll of it (the newest
// few are sent) and for a note of changes alone.
export function rollNoteLine(t: LineT, raw: string): string | null {
  if (!hasMessage(t.locale, "{who} rolls {kinds}{detail}.")) return null;
  const read: string[] = [];
  let rest = raw;
  for (let found = ROLLS.exec(rest); found; found = ROLLS.exec(rest)) {
    const [whole, who, said, detail] = found;
    const kinds = said.split(/, | and /);
    read.push(
      t("{who} rolls {kinds}{detail}.", {
        who: STAND_INS.has(who) ? t(who) : who,
        kinds: rollKindsWords(t, kinds),
        detail: detail ? ` (${detailWords(t, kinds, detail)})` : "",
      }),
    );
    rest = rest.slice(whole.length).trimStart();
  }
  if (!rest) return read.length ? read.join(" ") : null;
  const changes = personsChangeWords(t, ` ${rest}`).trimStart();
  return changes === rest ? null : [...read, changes].join(" ");
}

// ---- a companion's set speeches ----

// What a companion says of the party's conduct when the narration did not
// have them say it (conscience-voice-logic.ts fallbackLine), where nothing in
// it is the table's own: a line that names the deed or the demand is not here.
export const COMPANION_SPEECHES = [
  "I do not like what we are doing, and I will not pretend I do.",
  "I will not stand for what this company has been doing. It stops now.",
  "I can no longer stand with this company. I stay, but do not take it for faith in any of you.",
  "The time I gave you is gone. I can no longer stand with this company. I stay, but do not take it for faith in any of you.",
] as const;

// The message such a speech is posted as (conscience-voice.ts
// sayAsCompanion): the companion's name and the speech, and nothing else.
export function companionSpeechLine<Shown extends { text: string; lines?: readonly SpokenLine[] }>(t: LineT, shown: Shown): Shown {
  const said = shown.lines?.length === 1 ? shown.lines[0] : null;
  if (!said || !(COMPANION_SPEECHES as readonly string[]).includes(said.line) || shown.text !== `${said.speaker.name}: "${said.line}"`) return shown;
  const line = t(said.line);
  const text = `${said.speaker.name}: "${line}"`;
  // `open` and `isTable` are a row's own (translated-words.tsx): what is shared
  // is what is read, and a selection in it is not the table's words.
  return { ...shown, text, open: text, isTable: false, lines: [{ ...said, line }] };
}
