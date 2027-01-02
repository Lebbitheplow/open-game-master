// Reads the Open5e magic-item descriptions and emits the mechanically
// parseable ones into src/lib/classes/magic-items.json.
//
// Like the class-resource generator, the OUTPUT IS COMMITTED and loaded at
// runtime (the AC engine runs client-side in the builder, so it cannot hit
// the content DB). Run by hand when the content pack changes:
//
//   node scripts/generate-magic-items.mjs          # write the file
//   node scripts/generate-magic-items.mjs --check   # fail if stale
//   node scripts/generate-magic-items.mjs --explain # print each row's sentences
//
// Only the clean, high-value patterns are parsed (flat AC and save bonuses,
// the Bracers-of-Defense unarmored bonus, ability-setting items, and damage
// resistances). Everything else stays narrative, exactly like the feature
// long tail. Weapon and armor `+N` are handled by the item NAME elsewhere
// (srd/item-row.ts magicItemBonus), so the flat-AC effect deliberately skips
// armor and shield categories to avoid double-counting.
//
// An effect is read from ONE SENTENCE, and only from a sentence that gives
// the wearer a standing benefit: "the weapon ignores resistance to slashing
// damage" gives its wielder nothing, a potion's hour is not a worn effect, and
// an example of what a sword could do is not what it does. What the words
// cannot settle is corrected by hand in scripts/lib/magic-item-corrections.mjs.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3-multiple-ciphers";
import { ADDED, ALIASES, CHECKS_DROPPED, DROPPED, EXTRA, REPLACED, UNCHARGED } from "./lib/magic-item-corrections.mjs";
import { parseCheckRiders } from "./lib/magic-item-checks.mjs";
import { categoryBase, COUNTED_USES, DAILY_POWERS, GEAR_RIDERS, LAST_CHARGE_BECOMES, POWERS, SPEAKS_FOR_LESS, SPENT_ON_A_HIT } from "./lib/magic-item-riders.mjs";
import { nameBase } from "./lib/name-base.mjs";
import { PACK_BASES, PACK_RIDERS } from "./lib/pack-gear-bases.mjs";
import { PLAYED_DOCUMENTS_SQL } from "../src/lib/content/edition.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const contentDb = process.env.CONTENT_DB_PATH || join(root, "data", "content", "open5e.sqlite");
const outPath = join(root, "src", "lib", "classes", "magic-items.json");

// A rod, staff or wand in hand is a focus (src/lib/dm/cast-rules.ts), a
// weapon is wielded, armor and a ring are worn: each keeps its wear toggle.
const HELD_CATEGORY = /^(?:rod|staff|wand|weapon|armor|ring)/i;
// What an item's own text says about wearing it: "While wearing this cloak",
// "worn as a helm", a stone that "orbits your head". One that works "while
// wearing or carrying" it works from the pack. Read only for a row nothing
// else in the table puts on the body; "don't" and a "worn cloth purse" are
// not wearing.
const WORN_TEXT =
  /\b(?:wear|wears|wearing|wearer|donned|dons)\b|\bdon\b(?!['’])|\b(?:is|are|be|been|being|when|while|if|once|commonly|typically|usually) worn\b|\bworn (?:as|around|on|over|under|beneath|by|attached|item)\b|\borbit(?:s|ing)? (?:around )?your head\b|\battached to your\b/i;
const CARRIED_TEXT = /\b(?:wear(?:ing)?|hold(?:ing)?) or carry(?:ing)?\b|\bcarry(?:ing)? or wear(?:ing)?\b/i;

const ABILITY = {
  strength: "str",
  dexterity: "dex",
  constitution: "con",
  intelligence: "int",
  wisdom: "wis",
  charisma: "cha",
};

const CLASSES = [
  "barbarian",
  "bard",
  "cleric",
  "druid",
  "fighter",
  "monk",
  "paladin",
  "ranger",
  "rogue",
  "sorcerer",
  "warlock",
  "wizard",
];

// The thirteen damage types, and the phrase the damage engine reads for
// resistance to nonmagical weapons (Armor of Invulnerability).
const RESISTABLE = new Set([
  "acid",
  "bludgeoning",
  "cold",
  "fire",
  "force",
  "lightning",
  "necrotic",
  "piercing",
  "poison",
  "psychic",
  "radiant",
  "slashing",
  "thunder",
  "nonmagical",
]);

// "Resistance to nonmagical damage" (Armor of Invulnerability): every damage
// type, from anything that is not a spell, a magic weapon or strikes that
// count as magical. The token is read by pcResistances
// (src/lib/dm/condition-logic.ts), which expands it to every type only for
// damage that is not magical. A bare "nonmagical" matched no damage type at
// all, and the three weapon types alone let a burning flask of oil through.
const NONMAGICAL = "nonmagical damage";

// Used up, not worn: what one of these does lasts an hour and is the use_item
// tool's to apply.
const CONSUMABLE = /potion|scroll|ammunition|arrow/i;

// Marks of a sentence that is not a standing benefit: a duration, a trigger,
// a condition the wearer has to be in, an example, a table cell.
const NOT_STANDING =
  /\||\bfor 1 (?:hour|minute)|\bfor \d+ (?:hours|minutes|rounds)|\bfor the next |\bwhen you (?:drink|consume|finish|play|roll|are targeted)|\bafter (?:you drink|drinking)|until the (?:start|end) of|\bif you help |mounted on |\bwhile underwater|\bwhile you are a |\bwhile in that |dim light or darkness|\bwhile you are surrounded|\bfor example\b|\binstead of\b|\bretains its\b/i;

// The wearer is the one who benefits.
const WEARER = /\byou (?:also )?(?:have|gain)\b|\byour \w+ score\b/i;

const BASE_AC = /\bif you aren['’]t wearing armor, your base Armor Class is (\d+) \+ your Dexterity modifier/i;

function sentencesOf(desc) {
  return desc
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

// The damage types one "resistance to ..." phrase names. Stops at the first
// word that is not part of the list. A list qualified by what follows it
// ("slashing damage from nonmagical attacks", "damage dealt by the breath
// weapons of dragons") is a narrower thing than the engine's resistance, and
// a list joined by "or" is a choice of one: both are left out.
function resistedTypes(sentence) {
  const types = [];
  for (const phrase of sentence.matchAll(/resistance (?:to|against) ([^.;]*)/gi)) {
    const words = phrase[1].toLowerCase().replace(/,/g, " ").split(/\s+/).filter(Boolean);
    const found = [];
    for (const word of words) {
      if (RESISTABLE.has(word)) {
        found.push(word);
        continue;
      }
      if (word === "damage" || word === "and" || word === "to") {
        continue;
      }
      if (word === "or" || word === "from" || word === "dealt" || word === "caused") {
        found.length = 0;
      }
      break;
    }
    types.push(...found);
  }
  return types;
}

// The effects a single item's description grants, and whether it works from
// the pack. Returns no effects for an item with no parseable mechanic.
function parseEffects(desc, category) {
  const effects = [];
  const read = [];
  let carried = false;
  if (CONSUMABLE.test(category)) {
    return { effects, carried, read };
  }
  const armorCategory = /armor|shield/i.test(category);
  const standing = sentencesOf(desc).filter(
    (sentence) => WEARER.test(sentence) && !NOT_STANDING.test(sentence),
  );
  const note = (sentence) => {
    if (!read.includes(sentence)) {
      read.push(sentence);
    }
    if (/on your person|\bcarrying\b/i.test(sentence)) {
      carried = true;
    }
  };

  let ac = null;
  let unarmored = null;
  let save = null;
  let setAbility = null;
  let raised = null;
  let spellAttack = null;
  let spellSaves = false;
  const speeds = [];
  const resist = [];
  for (const sentence of standing) {
    const bare = /\+(\d) bonus to (?:AC|Armor Class) if you are wearing no armor/i.exec(sentence);
    if (bare && !unarmored) {
      unarmored = Number(bare[1]);
      note(sentence);
    } else if (!bare && !armorCategory && ac === null) {
      // Flat AC only from non-armor items; magic armor's bonus rides its name.
      const flat = /\+(\d) bonus to (?:AC|Armor Class)\b(?! if)/i.exec(sentence);
      if (flat) {
        ac = Number(flat[1]);
        note(sentence);
      }
    }
    const saves =
      /\+(\d) bonus to (?:your )?(?:(?:AC|Armor Class)(?: and |, )|ability checks and )?saving throws/i.exec(
        sentence,
      );
    if (saves && save === null) {
      save = Number(saves[1]);
      note(sentence);
    }
    const score =
      /your (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) score (?:is|changes to|becomes) (\d+)/i.exec(
        sentence,
      );
    if (score && !setAbility) {
      setAbility = { ability: ABILITY[score[1].toLowerCase()], score: Number(score[2]) };
      note(sentence);
    }
    const types = resistedTypes(sentence);
    if (types.length) {
      resist.push(...types);
      note(sentence);
    }
    // "Your Constitution score increases by 2, to a maximum of 20" (Belt of
    // Dwarvenkind). A Manual's "as does your maximum for that score" is a
    // permanent change to the sheet, which the GM makes, not a worn effect.
    const increase =
      /your (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) score increases by (\d+), to a maximum of (\d+)/i.exec(
        sentence,
      );
    if (increase && !raised) {
      raised = { ability: ABILITY[increase[1].toLowerCase()], amount: Number(increase[2]), max: Number(increase[3]) };
      note(sentence);
    }
    // "a +2 bonus to Armor Class, saving throws, and spell attack rolls"
    // (Staff of Power), "a +2 bonus to spell attack rolls" (Staff of the Magi).
    const attack = /\+(\d) bonus to [^.]*?\bspell attack rolls/i.exec(sentence);
    if (attack && spellAttack === null) {
      spellAttack = Number(attack[1]);
      note(sentence);
    }
    // "You have advantage on saving throws against spells" (Mantle of Spell
    // Resistance, Scarab of Protection, Staff of the Magi).
    if (/\badvantage on saving throws against spells\b/i.test(sentence)) {
      spellSaves = true;
      note(sentence);
    }
    // "you have a flying speed equal to your walking speed" (Winged Boots),
    // "You have a swimming speed of 40 feet" (Ring of Swimming).
    for (const speed of sentence.matchAll(/you have a (flying|swimming|climbing) speed (?:of (\d+) feet|equal to your walking speed)/gi)) {
      const mode = { flying: "fly", swimming: "swim", climbing: "climb" }[speed[1].toLowerCase()];
      if (!speeds.some((entry) => entry.mode === mode)) {
        speeds.push({ kind: "speed", mode, feet: speed[2] ? Number(speed[2]) : "walk" });
        note(sentence);
      }
    }
  }

  if (unarmored !== null) {
    effects.push({ kind: "ac_unarmored", amount: unarmored });
  } else if (ac !== null) {
    effects.push({ kind: "ac_bonus", amount: ac });
  }
  // "If you aren't wearing armor, your base Armor Class is 15 + your
  // Dexterity modifier" (Robe of the Archmagi): a base, not a bonus.
  const base = armorCategory ? null : BASE_AC.exec(desc);
  if (base) {
    effects.push({ kind: "ac_base", base: Number(base[1]) });
    note(base[0]);
  }
  if (save !== null) {
    effects.push({ kind: "save_bonus", amount: save });
  }
  if (setAbility) {
    effects.push({ kind: "set_ability", ...setAbility });
  }
  if (resist.length) {
    effects.push({
      kind: "resistance",
      types: [...new Set(resist.map((type) => (type === "nonmagical" ? NONMAGICAL : type)))],
    });
  }
  if (raised) {
    effects.push({ kind: "increase_ability", ...raised });
  }
  if (spellAttack !== null) {
    effects.push({ kind: "spell_attack_bonus", amount: spellAttack });
  }
  if (spellSaves) {
    effects.push({ kind: "spell_save_advantage" });
  }
  effects.push(...speeds);
  return { effects, carried, read };
}

// The ways the other documents word a magic weapon's bonus: "+1 to attack and
// damage rolls with this weapon", "+3 bonus to _attack and damage rolls_ made
// with this silvered longsword". One given for a charge or against one foe
// ("to the attack and damage rolls of that attack") is not the weapon's.
const PACK_WEAPON_BONUS = /\b(?:you (?:gain|have)|grants) (?:a \+(\d)(?: magical)?(?: bonus)?|\+(\d) bonus) (?:on|to) attack and damage rolls(?: made)? (?:while wielding this|with (?:this|it\b))/i;

// A magic weapon's or armor's flat bonus, in the words every such item uses.
function gearBonus(desc, category, srd) {
  if (/^weapon/i.test(category)) {
    const pack = srd ? null : PACK_WEAPON_BONUS.exec(desc.replace(/_/g, ""));
    if (pack) {
      return Number(pack[1] ?? pack[2]);
    }
    const weapon = /\+(\d) bonus to attack and damage rolls made with this (?:magic )?weapon/i.exec(desc);
    return weapon ? Number(weapon[1]) : 0;
  }
  if (/^armor/i.test(category)) {
    const armor = /\+(\d) bonus to (?:AC|Armor Class)(?! against)/i.exec(desc);
    return armor ? Number(armor[1]) : 0;
  }
  return 0;
}

// An item's charges: how many it holds, what comes back at dawn, and what
// happens when the last is spent. Read from the sentences every charged item
// in the SRD is written in. `match` is an SRD row's key, for the uses its
// text does not call charges (COUNTED_USES) and the last-charge outcomes it
// words its own way (LAST_CHARGE_BECOMES).
function chargesOf(desc, match) {
  const DICE = "\\d+d\\d+(?:\\s*[+-]\\s*\\d+)?";
  const max =
    new RegExp(`\\b(?:has|have|starts with) (${DICE}|\\d+) charges\\b`, "i").exec(desc) ??
    /\bof its (\d+) charges\b/i.exec(desc);
  if (!max) {
    if (!match) {
      return null;
    }
    return COUNTED_USES[match] ? { ...COUNTED_USES[match] } : usesOf(desc);
  }
  const regain = new RegExp(`regains? (all|${DICE}|\\d+) (?:of its )?(?:expended )?charges daily at dawn`, "i").exec(desc);
  const out = { max: /d/i.test(max[1]) ? max[1].replace(/\s+/g, "") : Number(max[1]) };
  if (regain) {
    out.regain = regain[1].toLowerCase() === "all" ? "all" : regain[1].replace(/\s+/g, "");
  }
  // The last charge's d20, as each staff and wand words it (SRD 5.1): a 1
  // destroys it ("crumbles into ashes and is destroyed", "vanishes ... lost
  // forever", "consumes and destroys the staff") or leaves a nonmagical item
  // ("becomes a nonmagical quarterstaff"); a 20 brings charges back.
  const one = /last charge, roll a d20\. On a 1,([^.]*)\./i.exec(desc)?.[1] ?? "";
  const twenty = new RegExp(`last charge, roll a d20\\.(?: On a 1,[^.]*\\.)? On a 20,[^.]*regains (${DICE}) charges`, "i").exec(desc);
  const nonmagical = /becomes a nonmagical (\w+)\s*$/i.exec(one);
  if (match && LAST_CHARGE_BECOMES[match]) {
    out.lastChargeBecomes = LAST_CHARGE_BECOMES[match];
  } else if (nonmagical) {
    out.lastChargeBecomes = nonmagical[1].charAt(0).toUpperCase() + nonmagical[1].slice(1).toLowerCase();
  } else if (/destroy|lost forever/i.test(one)) {
    out.lastChargeD20 = true;
  }
  if (twenty) {
    out.lastChargeRegain = twenty[1].replace(/\s+/g, "");
  }
  if (/destroyed when its last charge|last charge[^.]*(?:is destroyed|becomes nonmagical)|becomes nonmagical when you use the last charge/i.test(desc)) {
    out.spentAway = true;
  }
  return out;
}

// The uses an SRD item counts without the word "charges", in the four ways
// its text words them. Without this the row had no charges, so nothing else
// about it kept it in the table: the Chime of Opening, Bag of Tricks, Horn of
// Valhalla, Rod of Security, Restorative Ointment, Dust of Dryness and Bag of
// Beans were missing, and use_item took the item for a consumable or refused
// it. Read only for an SRD row (the other documents word theirs as they
// like, and the corrections are written against the SRD's text).
const COUNT_WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const countOf = (word) => COUNT_WORDS[word.toLowerCase()] ?? (/^\d+$/.test(word) ? Number(word) : 0);

function usesOf(desc) {
  const DICE = "\\d+d\\d+(?:\\s*[+-]\\s*\\d+)?";
  // "The chime can be used ten times. After the tenth time, it cracks and
  // becomes useless."
  const times = /\bcan be used (\w+) times\b/i.exec(desc);
  if (times && countOf(times[1])) {
    return { max: countOf(times[1]), ...(/becomes useless|is destroyed|crumbles/i.test(desc) ? { spentAway: true } : {}) };
  }
  // "contains 1d4 + 1 doses", "contains 1d6 + 4 pinches of dust", "Inside
  // this heavy cloth bag are 3d4 dry beans": each is gone once used.
  const doses = new RegExp(`\\b(?:contains|are) (${DICE}) (?:doses|pinches|dry beans)\\b`, "i").exec(desc);
  if (doses) {
    return { max: doses[1].replace(/\s+/g, ""), spentAway: true };
  }
  // "Once three fuzzy objects have been pulled from the bag, the bag can't
  // be used again until the next dawn."
  const pulls = /\bOnce (\w+) [^.]*?\bhave been [^.]*?can['’]t be used again until the next dawn/i.exec(desc);
  if (pulls && countOf(pulls[1]) > 1) {
    return { max: countOf(pulls[1]), regain: "all" };
  }
  // "Once you use the horn, it can't be used again until 7 days have
  // passed", "The rod can't be used again until ten days have passed": one
  // use, back that many days after it (src/lib/dm/item-charges.ts).
  const days = /can['’]t be used again until (\w+) days have passed/i.exec(desc);
  if (days && countOf(days[1])) {
    return { max: 1, regainDays: countOf(days[1]) };
  }
  // The manuals and tomes: "The manual then loses its magic, but regains it
  // in a century": one reading, back in a hundred years of days.
  if (/loses its magic, but regains it in a century/i.test(desc)) {
    return { max: 1, regainDays: 36500 };
  }
  return null;
}

// The spell an item casts in the sentence the SRD writes it in: "cast the
// _web_ spell", "cast _polymorph_ on yourself", "as if you had cast the
// _conjure elemental_ spell", "cast one of the following spells from it:
// _detect evil and good_". The pack sets spell names in italics.
const CAST = /\bcast (?:the |one of the following spells[^:_]*: )?_([a-z][a-z' /-]*?)_/i;

// A spell cast from the item that waits for the next dawn, from the
// paragraph that says so: "cast the _scorching ray_ spell with it ... The
// circlet can't be used this way again until the next dawn" (Circlet of
// Blasting), "Once used, the _suggestion_ property can't be used again until
// the next dawn" (Helm of Telepathy). Tracked as one charge that comes back
// at dawn, so use_item refuses the second cast before it. A paragraph that
// opens with a variant's own heading ("**_Crystal Ball of Telepathy_**.") is
// that variant's, not the row's (scripts/lib/magic-item-corrections.mjs
// adds the variants).
function dailyCastOf(rawDesc) {
  for (const paragraph of rawDesc.split(/\n\s*\n|\n(?=\s*[-*] )/)) {
    const text = paragraph.replace(/\s+/g, " ").trim();
    if (/^\*\*_|^\*\*\*/.test(text) || !/can['’]t be used (?:this way )?again until the next dawn/i.test(text)) {
      continue;
    }
    // The last spell cast before the dawn sentence is the one it limits.
    const casts = [...text.matchAll(new RegExp(CAST.source, "gi"))];
    if (casts.length) {
      return `the ${casts[casts.length - 1][1].toLowerCase()} spell`;
    }
  }
  return null;
}

// Who may attune, from the pack's own line: "requires attunement by a
// sorcerer, warlock, or wizard". Null when anyone may.
function attunedBy(text) {
  const who = /requires attunement by (.+)$/i.exec(text.trim());
  if (!who) {
    return null;
  }
  const phrase = who[1].toLowerCase();
  const rule = { text: who[1].trim() };
  const classes = CLASSES.filter((name) => new RegExp(`\\b${name}\\b`).test(phrase));
  if (classes.length) {
    rule.classes = classes;
  }
  if (/\bspellcaster\b/.test(phrase)) {
    rule.spellcaster = true;
  }
  const alignment = /\b(good|evil|lawful|chaotic|neutral) alignment\b/.exec(phrase);
  if (alignment) {
    rule.alignment = alignment[1];
  }
  const race = /\b(dwarf|elf|halfling|gnome|human|dragonborn|tiefling|orc)\b/.exec(phrase);
  if (race) {
    rule.race = race[1];
  }
  return rule.classes || rule.spellcaster || rule.alignment || rule.race ? rule : null;
}

const keyOf = (name) => name.trim().toLowerCase();

// A staff or a rod that its own text makes a weapon too: "This staff can be
// wielded as a magic quarterstaff that grants a +3 bonus to attack and damage
// rolls made with it" (Staff of Striking), "it functions as a magic mace that
// grants a +3 bonus" (Rod of Lordly Might), "The staff can also be used as a
// magic quarterstaff" (Staff of Charming). A staff whose text does not say it
// (Staff of Fire) is no weapon.
const WIELDED = /\b(?:wielded|used|functions) as a magic (quarterstaff|mace|dagger|javelin)\b(?: that grants (?:you )?a \+(\d) bonus to attack and damage rolls)?/i;

function wieldedAs(desc) {
  const said = WIELDED.exec(desc);
  return said ? { name: said[1].charAt(0).toUpperCase() + said[1].slice(1).toLowerCase(), bonus: Number(said[2] ?? 0) } : null;
}

// What the attack and armor engines read off a row beyond its effects: the
// base item its category names, the SRD's riders (scripts/lib/
// magic-item-riders.mjs), a +N any magic weapon or armor states in the
// standard words, and charges. Only the SRD's own rows take a base from the
// category, which is the one the SRD wrote; another document's, whose
// category names none ("weapon", "armor"), is in the table of them
// (scripts/lib/pack-gear-bases.mjs) or read from its name
// (scripts/lib/name-base.mjs).
function gearOf(row, desc, match, rawDesc) {
  const out = {};
  const category = row.category || "";
  const srd = row.document_slug === "wotc-srd";
  const kind = /^weapon/i.test(category) ? "weapon" : /^armor/i.test(category) ? "armor" : null;
  const listed = !srd && kind ? PACK_BASES[row.slug] : undefined;
  const named = !srd && kind && !listed ? nameBase(row.name, kind) : null;
  const wielded = kind ? null : wieldedAs(desc);
  const base = wielded ? { kind: "weapon", name: wielded.name } : srd ? categoryBase(category) : listed ? { kind, name: listed[0], of: listed } : named ? { kind, name: named } : null;
  if (base) {
    out.base = { kind: base.kind, name: base.name, ...(base.any ? { any: base.any } : {}), ...(base.of?.length > 1 ? { of: base.of } : {}) };
  }
  const authored = srd ? GEAR_RIDERS[match] : PACK_RIDERS[row.slug];
  const bonus = gearBonus(desc, category, srd);
  if (/^weapon/i.test(category) && (authored?.weapon || bonus)) {
    out.weapon = { ...(bonus ? { bonus } : {}), ...(authored?.weapon ?? {}) };
  }
  if (wielded) {
    out.weapon = wielded.bonus ? { bonus: wielded.bonus } : {};
  }
  if (/^armor/i.test(category) && (authored?.armor || bonus)) {
    out.armor = { ...(bonus ? { bonus } : {}), ...(authored?.armor ?? {}) };
  }
  if (authored?.cursed) {
    out.cursed = true;
  }
  const charges = srd && UNCHARGED[match] ? null : chargesOf(desc, srd ? match : null);
  const dailyCast = srd && !charges && !DAILY_POWERS[match] ? dailyCastOf(rawDesc) : null;
  if (charges) {
    out.charges = { ...charges, ...(srd && SPENT_ON_A_HIT.has(match) ? { activation: "free" } : {}) };
  } else if (srd && DAILY_POWERS[match]) {
    out.charges = { max: 1, regain: "all", daily: DAILY_POWERS[match] };
  } else if (dailyCast) {
    out.charges = { max: 1, regain: "all", daily: dailyCast };
  }
  // "use an action to speak the bowl's command word": no use without a voice
  // (src/lib/dm/command-word.ts).
  if (srd && out.charges && /\bcommand words?\b/i.test(desc) && !SPEAKS_FOR_LESS.has(match)) {
    out.spoken = true;
  }
  if (srd && POWERS[match]) {
    out.powers = POWERS[match];
  }
  // SRD 5.1, the manuals and tomes: "your Constitution score increases by 2,
  // as does your maximum for that score". use_item applies it
  // (src/lib/srd/studied-books.ts).
  const reading = srd ? /your (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) score increases by (\d+), as does your maximum for that score/i.exec(desc) : null;
  if (reading) {
    out.reading = { ability: ABILITY[reading[1].toLowerCase()], amount: Number(reading[2]) };
  }
  return out;
}

function collect() {
  const db = new Database(contentDb, { readonly: true });
  // The SRD's own wording first, so an item two documents describe is read
  // from the SRD. Never a 2024 document's row (src/lib/content/edition.ts):
  // the table is bundled into every server, so a pack built before the
  // importer left them out would otherwise carry SRD 5.2 items into it.
  const rows = db
    .prepare(
      `SELECT slug, name, category, rarity, document_slug, data_json FROM items WHERE kind = 'magic_item' AND ${PLAYED_DOCUMENTS_SQL}
       ORDER BY CASE document_slug WHEN 'wotc-srd' THEN 0 ELSE 1 END, slug`,
    )
    .all();
  db.close();

  const slugs = new Map();
  for (const row of rows) {
    const key = keyOf(row.name);
    slugs.set(key, [...(slugs.get(key) ?? []), row.slug]);
  }

  const out = [];
  const explained = [];
  const seen = new Set();
  for (const row of rows) {
    const match = keyOf(row.name);
    if (seen.has(match)) {
      continue;
    }
    seen.add(match);
    const data = JSON.parse(row.data_json || "{}");
    const rawDesc = String(data.desc || "");
    const desc = rawDesc.replace(/\s+/g, " ");
    const attunement = String(data.requires_attunement || "");
    const parsed = parseEffects(desc, row.category || "");
    // The corrections are written against the SRD's own text.
    const srd = row.document_slug === "wotc-srd";
    const effects = DROPPED[match] ? [] : [...(REPLACED[match] ?? parsed.effects), ...(srd ? (EXTRA[match] ?? []) : [])];
    // What it gives ability checks (scripts/lib/magic-item-checks.mjs).
    const checked = CHECKS_DROPPED[match] ? { riders: [], carried: false, read: [] } : parseCheckRiders(rawDesc, row.category || "");
    const checks = checked.riders;
    const restriction = attunedBy(attunement);
    const gear = gearOf(row, desc, match, rawDesc);
    const aliases = srd ? ALIASES[match] : undefined;
    const requiresAttunement = /requires attunement/i.test(attunement);
    // A row with no effect is kept only when the engine has something to
    // enforce about it: that it asks for attunement (the sheet's attune button,
    // the one-copy rule and use_item's check all read this table, so a Ring of
    // Spell Storing left out could never be attuned), who may attune, the item
    // a magic weapon or armor is built on, its bonus, its charges, what it
    // gives checks.
    if (!effects.length && !checks.length && !requiresAttunement && !restriction && !Object.keys(gear).length) {
      continue;
    }
    out.push({
      name: row.name.trim(),
      match,
      slugs: slugs.get(match) ?? [],
      requiresAttunement,
      ...(aliases ? { aliases } : {}),
      ...(restriction ? { attunedBy: restriction } : {}),
      ...((parsed.carried && effects.length) || (checked.carried && checks.length) ? { carried: true } : {}),
      // Nothing reads whether this one is worn and its text never puts it on,
      // so the sheet offers it no wear toggle and the GM's line no "worn": a
      // Crystal Ball is attuned to and a Cube of Force pressed, not put on.
      // Wings of Flying ("While wearing this cloak") and a mask keep theirs,
      // since whether it is worn is whether its magic is on.
      ...(!effects.length &&
      !checks.length &&
      !gear.base &&
      !gear.weapon &&
      !gear.armor &&
      !HELD_CATEGORY.test(row.category || "") &&
      (!WORN_TEXT.test(desc) || CARRIED_TEXT.test(desc))
        ? { noWear: true }
        : {}),
      effects,
      ...(checks.length ? { checks } : {}),
      ...gear,
    });
    explained.push({ name: row.name.trim(), effects, checks, read: [...parsed.read, ...checked.read] });
  }
  for (const added of ADDED) {
    const match = keyOf(added.name);
    if (seen.has(match)) {
      throw new Error(`${added.name} is in the pack and in the corrections; keep one.`);
    }
    seen.add(match);
    out.push({
      name: added.name,
      match,
      slugs: [],
      requiresAttunement: added.requiresAttunement,
      ...(added.aliases ? { aliases: added.aliases } : {}),
      effects: added.effects,
      ...(added.base ? { base: added.base } : {}),
      ...(added.charges ? { charges: added.charges } : {}),
      ...(added.noWear ? { noWear: true } : {}),
      ...(added.spoken ? { spoken: true } : {}),
    });
  }
  return {
    items: out.sort((a, b) => a.name.localeCompare(b.name)),
    explained: explained.sort((a, b) => a.name.localeCompare(b.name)),
  };
}

if (!existsSync(contentDb)) {
  console.error(`content DB not found at ${contentDb}; cannot generate.`);
  process.exit(1);
}

const collected = collect();
const generated = {
  _note:
    "GENERATED by scripts/generate-magic-items.mjs from the Open5e content DB, with the hand corrections in scripts/lib/magic-item-corrections.mjs applied. Do not edit by hand; re-run the script instead.",
  items: collected.items,
};
const serialized = `${JSON.stringify(generated, null, 2)}\n`;

if (process.argv.includes("--explain")) {
  for (const row of collected.explained) {
    console.log(`\n## ${row.name} -> ${JSON.stringify(row.effects)}${row.checks.length ? ` checks ${JSON.stringify(row.checks)}` : ""}`);
    for (const sentence of row.read) {
      console.log(`   ${sentence.slice(0, 300)}`);
    }
  }
} else if (process.argv.includes("--check")) {
  // Compare on content, not line endings: git hands Windows checkouts a CRLF
  // copy of the committed file, which a byte-for-byte compare reads as stale.
  const current = existsSync(outPath)
    ? readFileSync(outPath, "utf8").replace(/\r\n/g, "\n")
    : "";
  if (current !== serialized) {
    console.error("magic-items.json is stale; re-run node scripts/generate-magic-items.mjs");
    process.exit(1);
  }
  console.log(`magic-items.json is current (${generated.items.length} items).`);
} else {
  writeFileSync(outPath, serialized);
  console.log(`Wrote ${generated.items.length} magic items to src/lib/classes/magic-items.json`);
}
