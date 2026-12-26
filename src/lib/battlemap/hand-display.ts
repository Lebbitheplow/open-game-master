// What a Hand card shows at render time, beyond the words its builder keyed:
// a card's name in the reader's language, and an engine condition word as
// the reader reads it. Pure and database-free, like the hand modules; the
// engine-facing half of a card (its id, its intent, the sentences it
// composes) never passes through here.
//
// card.name itself is display-only in the UI flow — the commit keys off
// card.id, and a card's intent carries its own engine names — so a name is
// translated where it is displayed, the way contentName (names.ts) works for
// every other table. What reaches the engine and the protocol stays English.
import { nameTables } from "@/lib/i18n/fr-tables";
import { hasContext } from "@/lib/i18n/translate";
import type { HandCard } from "@/lib/battlemap/hand-core";
import { contentName } from "@/lib/content/names";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { frTables } from "@/lib/i18n/fr-tables";
import { matchResource } from "@/lib/srd/class-resources";
import { resourceDisplayName } from "@/lib/srd/class-resources-fr";
import { trackOf } from "@/lib/srd/level-up-logic";
import { textKey } from "@/lib/language/text-logic";
import { translate, type Locale } from "@/lib/messages-logic";

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

// ---- condition words ----

// The engine's own condition words a card may carry on its Applies row and
// hand-cond span (hand-play.ts builds the row, HandCardFace the span): the
// words the spell-mechanics rows (mech.condition?.name), the resource tables'
// effects and the authored effects store. Keyed to the reader's word the way
// hand.ts's DTYPE_KEY keys a damage type; the SRD's own fifteen conditions
// are NOT keyed — contentName("conditions") gives them the official French
// print, and English passes through it untouched.
const CONDITION_WORD: Record<string, string> = {
  raging: "raging",
  baned: "baned",
  banished: "banished",
  calmed: "calmed",
  commanded: "commanded",
  confused: "confused",
  dancing: "dancing",
  enclosed: "enclosed",
  "faerie fire": "faerie fire",
  feebleminded: "feebleminded",
  levitating: "levitating",
  mazed: "mazed",
  mocked: "mocked",
  slowed: "slowed",
  suggested: "suggested",
  "aspect of the wyrm: frighten": "aspect of the wyrm: frighten",
  bladesong: "bladesong",
  "celestial revelation: heavenly wings": "celestial revelation: heavenly wings",
  "fighting spirit": "fighting spirit",
  flying: "flying",
  "form of dread": "form of dread",
  "giant's might": "giant's might",
  "manifest mind": "manifest mind",
  "mantle of majesty": "mantle of majesty",
  "spirit projection": "spirit projection",
  "spirit totem: bear": "spirit totem: bear",
  "starry form: archer": "starry form: archer",
  "tentacle of the deep": "tentacle of the deep",
  "trance of order": "trance of order",
  // The whole templates ride their parenthetical in the reader's words; a
  // bracket the map does not carry ("unsettled (d8)") keeps it as stored.
  "dark one's own luck (d10)": "dark one's own luck (d10)",
  "blessing of the forge (armor)": "blessing of the forge (armor)",
  "storm aura (desert)": "storm aura (desert)",
  "storm aura (sea)": "storm aura (sea)",
  unsettled: "unsettled",
  // The Level Up add-on's own (src/lib/srd/level-up-logic.ts); its two tracks
  // carry a level and are worded in conditionWord.
  "rattled (no reactions)": "rattled (no reactions)",
  "doomed (to die)": "doomed (to die)",
};

const TRACK_WORD = { fatigue: "fatigue {level}", strife: "strife {level}" } as const;

// A condition word as the reader reads it: the keyed engine words first,
// then a "head (note)" rides its bracket on the head's word, then the SRD's
// official print through the conditions table, then a spell's own effect
// through the spells table (spellEffectWord), then the word as stored. The
// basics' own conditions (Dodging, Grappled…) are keyed by their builders
// already and fall through untouched, as does a card's own Concentration.
// `spell` is the spell that lays the word, when the caller knows it (a buff
// card's own spell).
export function conditionWord(condition: string, t: T = enT, locale: Locale = "en", spell?: string): string {
  const raw = condition.trim();
  if (!raw) return raw;
  const tides = /^tides of chaos \((attack|check|save)\)$/.exec(raw);
  if (tides && hasContext(locale, "ability.option")) return `${resourceDisplayName("sub_tides_of_chaos", locale) ?? t("Tides of Chaos")} (${t(tides[1][0].toUpperCase() + tides[1].slice(1), { context: "ability.option" })})`;
  const key = CONDITION_WORD[raw];
  if (key) return t(key);
  const held = trackOf(raw);
  if (held) return t(TRACK_WORD[held.track], { level: held.level });
  const bracketed = /^(.*\S)\s*\(([^()]*)\)$/.exec(raw);
  if (bracketed) {
    const head = CONDITION_WORD[bracketed[1].trim()];
    if (head) return `${t(head)} (${bracketed[2]})`;
  }
  const official = contentName("conditions", raw, locale);
  if (official !== raw || locale === "en") return official;
  return spellEffectWord(raw, spell, locale) ?? raw;
}

// A spell's own effect ("shield of faith", "blessed") is neither an SRD
// condition nor a keyed engine word, so the conditions table misses it
// (issue #1499). It reads as the spell that lays it: the word itself when it
// is the spell's name ("shield of faith", "mage armor"), the spell an effect
// word stands for (EFFECT_SPELL), a spell's name with its variant ("fire
// shield (cold)", "magic weapon +1"), else the spell the caller names. The
// spell mechanics rows are not read here: this module ships to the table
// page, and the rows would weigh on its first load.
function spellEffectWord(word: string, spell: string | undefined, locale: Locale): string | null {
  const named = (name: string | undefined) => {
    if (!name) return null;
    const print = contentName("spells", name, locale);
    return print !== name ? print : null;
  };
  const whole = named(word) ?? named(EFFECT_SPELL[word]);
  if (whole) return whole;
  // The variant a sheet keeps (the damage type Protection from Energy or
  // Fire Shield was cast for, Magic Weapon's bonus) rides after the name.
  const variant = /^(.*\S)\s*(?:\(([^()]*)\)|(\+\d+))$/.exec(word);
  const head = variant ? named(variant[1]) : null;
  if (variant && head) return variant[3] ? `${head} ${variant[3]}` : `${head} (${damageTypeWord(variant[2], locale)})`;
  return named(spell);
}

// The effect words a spell lays under another word than its name (the spell
// mechanics rows' buff.condition). A sheet keeps the word as cast
// (cast-buff.ts), so the party panel reads it with no spell at hand.
// scripts/test-hand-cast-refusals.mjs checks every row's word against this.
const EFFECT_SPELL: Record<string, string> = {
  aided: "Aid",
  blessed: "Bless",
  blurred: "Blur",
  enlarged: "Enlarge/Reduce",
  ethereal: "Etherealness",
  hasted: "Haste",
  hexing: "Hex",
  jumping: "Jump",
  polymorphed: "Polymorph",
  "protected from evil and good": "Protection from Evil and Good",
  "protected from poison": "Protection from Poison",
  "resistance (spell)": "Resistance",
};

// ---- feature and spell chip names ----

// The hand's reaction and option cards carry the feature's, the spell's or
// the maneuver's own name as the engine and the sheet matching read it
// (holdsFeature, isNamed, option-costs), so the builders keep those names
// English and the render maps them here — the boundary the engineRefusalKey
// pattern sets. A name the FR SRD carries renders in its official print: the
// spells and feats through contentName, the class features through their
// names-fr row (keyed class:feature, read directly — a chip carries no
// class). A name the FR datasets do not carry (the PHB-only oaths, domains
// and maneuvers — every candidate verified absent from names-fr.ts and the
// FR rulebook) takes the dictionary's coinage, the same conventions the
// option notes already hold (Frappe rapide for Rapid Strike).
const CHIP_COINED_KEY: Record<string, string> = {
  "vow of enmity": "Vow of Enmity",
  "soul of vengeance": "Soul of Vengeance",
  "circle of the moon": "Circle of the Moon",
  "rapid strike": "Rapid Strike",
  rally: "Rally",
  "commander's strike": "Commander's Strike",
  "war priest": "War Priest",
  "unwavering mark": "Unwavering Mark",
  "hungry jaws": "Hungry Jaws",
  "pistol and blade": "Pistol and Blade",
  "abjure enemy": "Abjure Enemy",
  "control undead": "Control Undead",
  "conquering presence": "Conquering Presence",
  "dreadful aspect": "Dreadful Aspect",
  "arcane abjuration": "Arcane Abjuration",
  "destructive wrath": "Destructive Wrath",
  "guided strike": "Guided Strike",
  "war god's blessing": "War God's Blessing",
  "touch of death": "Touch of Death",
};

// The features whose official print the FR SRD carries under a compound key
// ("Conduit divin : Renvoi des morts-vivants"): the names-fr classFeatures
// key that holds it. A chip names the bare feature, so a compound's tail
// after its colon is what shows ("Turn Undead" -> "Renvoi des morts-vivants").
const CHIP_FEATURE_ROW: Record<string, string> = {
  "uncanny dodge": "rogue:uncanny-dodge",
  "deflect missiles": "monk:deflect-missiles",
  "slow fall": "monk:slow-fall",
  "cutting words": "bard:cutting-words",
  "divine smite": "paladin:divine-smite",
  "hurl through hell": "warlock:hurl-through-hell",
  "turn undead": "cleric:channel-divinity-turn-undead",
  "turn the unholy": "paladin:channel-divinity-turn-the-unholy",
  "preserve life": "cleric:channel-divinity-preserve-life",
};

// A language other than French reads the Hand's names here when its tables
// name the class resources too. Turkish's tables carry class features but
// no resource names, and its Hand kept its names as they were before these
// lookups came to it.
function readsHandNames(locale: Locale): boolean {
  return Boolean(nameTables(locale)?.classResourceNames);
}

// A feature, maneuver, spell or feat chip name as the reader reads it.
export function chipName(name: string, locale: Locale): string {
  if ((locale !== "fr" && !readsHandNames(locale)) || !name) return name;
  if (locale !== "fr") {
    const resource = matchResource(name);
    const named = resource ? resourceDisplayName(resource.id, locale) : null;
    if (named) return named;
  }
  const key = textKey(name);
  const coined = CHIP_COINED_KEY[key];
  if (coined) return translate(locale, coined);
  const row = CHIP_FEATURE_ROW[key];
  if (row) {
    const print = (locale === "fr" ? frTables()?.names : nameTables(locale))?.classFeatures?.[row];
    if (print && print !== row) {
      const bare = name.includes(":") ? print : print.includes(": ") ? print.split(": ").slice(1).join(": ") : print;
      return bare || print;
    }
  }
  const spell = contentName("spells", name, locale);
  if (spell !== name) return spell;
  return contentName("feats", name, locale);
}

// ---- card names ----

// A card's name in the reader's language, from the table the card came from.
// The id prefix is the discriminator, not the type: a spell and a class
// feature can both be dealt as mend or ward cards, and the basics, the gear
// moves and the monsters' cards already carry the reader's words from their
// builders (they return unchanged). Attack cards' names are the carried
// lines' own names (sheet equipment), so they read the item tables — a
// carried Shield is the armor row, a Longsword the weapon row, a Potion of
// healing the gear row; a name no table carries (a magic item's engraving,
// a natural weapon, "Unarmed strike") stays as it was spelled.
export function cardDisplayName(card: HandCard, locale: Locale): string {
  if ((locale !== "fr" && !readsHandNames(locale)) || !card.name) {
    return card.name;
  }
  const id = card.id;
  if (id.startsWith("spell:")) {
    return contentName("spells", card.name, locale);
  }
  if (id.startsWith("feature:")) {
    // The resource id rides on the card: the pool it spends, else the id
    // itself ("feature:second_wind").
    const resourceId = card.pool ?? id.slice("feature:".length);
    return resourceDisplayName(resourceId, locale) ?? card.name;
  }
  if (id.startsWith("rider:")) {
    return contentName("feats", card.name, locale);
  }
  if (id.startsWith("attack:") || id.startsWith("offhand:")) {
    return contentName("items", card.name, locale);
  }
  // The reaction and option cards wear the feature's, spell's or maneuver's
  // own name (chipName above); the granted attacks wear the spell that laid
  // the condition, the same tables read it.
  if (id.startsWith("reaction:") || id.startsWith("option:") || id.startsWith("attack:granted:")) {
    return chipName(card.name, locale);
  }
  return card.name;
}
