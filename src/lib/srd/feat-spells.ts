// The spells a feat teaches, read from its text the way feat-grants.ts reads
// its languages and tools (issue #125): Fey Touched's misty step and one
// 1st-level divination or enchantment spell, Shadow Touched's invisibility,
// Spell Sniper's attack cantrip, Magic Initiate's two cantrips and a
// 1st-level spell from one class list, Ritual Caster's two ritual spells.
//
// The picks are stored on the sheet as featChoices[feat].cantrips / .spells
// (plus .list and .ability where the feat leaves those open), and the
// spells themselves are written into the sheet's spellcasting lists so the
// cast tools find them: cantrips with the cantrips, spells with the known
// spells, a ritual book's with the spellbook. They ride on top of the
// class's own counts, as a race's cantrip does.
//
// A spell the feat lets the character "cast once without a slot" gets a
// Free cast feature ("Free cast: Misty Step (Fey Touched)"), which
// class-resources.ts turns into a once-per-long-rest counter the cast guard
// spends instead of a slot. Pure.
import type { Ability } from "@/lib/schemas/sheet";
import { textKey } from "@/lib/language/text-logic";
import { authoredFeatDesc, tableFeat } from "@/lib/srd/feat-effects";
import { featChoice } from "@/lib/schemas/sheet";
import { ritualBookEntry } from "@/lib/srd/ritual-book";

// The scores a spell is cast with.
export type CastingAbility = "int" | "wis" | "cha";
const CASTING: CastingAbility[] = ["int", "wis", "cha"];
const castingAbility = (ability: Ability | null | undefined): CastingAbility | null =>
  ability && (CASTING as string[]).includes(ability) ? (ability as CastingAbility) : null;

export type FeatSpellSpec = {
  // Cantrips the player names, and whether each must be an attack cantrip.
  cantrips: number;
  attackCantrip: boolean;
  // Levelled spells the player names, and their level.
  spells: number;
  spellLevel: number;
  // Schools the levelled picks are drawn from ("divination", "enchantment");
  // empty for any school.
  schools: string[];
  // Class lists the picks come from; empty for any list. With listChoice the
  // player names ONE of them and every pick comes from it (Magic Initiate,
  // Ritual Caster); without it any of the lists will do (Spell Sniper).
  lists: string[];
  listChoice: boolean;
  // Spells the feat hands over by name ("misty step").
  fixedSpells: string[];
  // Cantrips the feat names outright (Level Up's Monster Hunter: "You
  // learn the altered strike cantrip").
  fixedCantrips: string[];
  // Every levelled spell (fixed and picked) is castable once per long rest
  // without a slot.
  freeCast: boolean;
  // The rest that brings the free cast back: a long one, or a short one
  // ("once per short rest": Fey Teleportation's misty step).
  freeCastRest: "long" | "short";
  // Spells cast as often as the character likes, with no slot (Drow High
  // Magic's detect magic); each also among the fixed spells.
  atWill: string[];
  // The casting ability the text names outright ("Wisdom is your
  // spellcasting ability for these spells"), which no pick or raised score
  // overrides. Null when it names none.
  fixedAbility: CastingAbility | null;
  // The spells sit in a ritual book and are cast only as rituals.
  ritualBook: boolean;
  // How the casting ability is settled: the player names it, it follows the
  // class list chosen, or it is the score the feat raised.
  ability: "choice" | "list" | "raised";
};

export type FeatSpellPicks = {
  cantrips?: string[];
  spells?: string[];
  list?: string;
  ability?: CastingAbility;
};

const EMPTY: FeatSpellSpec = {
  cantrips: 0, attackCantrip: false, spells: 0, spellLevel: 1, schools: [], lists: [], listChoice: false,
  fixedSpells: [], fixedCantrips: [], freeCast: false, freeCastRest: "long", atWill: [], fixedAbility: null, ritualBook: false, ability: "raised",
};

const COUNTS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };
const count = (word: string | undefined) => (word ? (COUNTS[word.toLowerCase()] ?? Number(word) ?? 0) : 0);

export const SPELL_LISTS = ["bard", "cleric", "druid", "paladin", "ranger", "sorcerer", "warlock", "wizard", "artificer"];
const SCHOOLS = ["abjuration", "conjuration", "divination", "enchantment", "evocation", "illusion", "necromancy", "transmutation"];

// The ability a class list casts with (SRD 5.1 Magic Initiate: "Charisma
// for bard, sorcerer, or warlock; Wisdom for cleric or druid; Intelligence
// for wizard").
export function listAbility(list: string): CastingAbility {
  const name = textKey(list);
  if (["cleric", "druid", "ranger"].includes(name)) return "wis";
  if (["wizard", "artificer"].includes(name)) return "int";
  return "cha";
}

const namesIn = (clause: string, from: string[]) => from.filter((name) => new RegExp(`\\b${name}\\b`).test(clause));

export function featSpellsAnything(spec: FeatSpellSpec): boolean {
  return spec.cantrips + spec.spells + spec.fixedSpells.length + spec.fixedCantrips.length > 0;
}

// The spells a feat's text teaches. The clauses ODM's feats and the packs
// use: "you learn misty step and one 1st-level divination or enchantment
// spell", "learn one attack cantrip from the bard, cleric ... list", "learn
// two cantrips of your choice from the Cleric, Druid, or Wizard spell list",
// "choose a level 1 spell from the same list", "a ritual book holding two
// 1st-level ritual spells from a class you choose". Any other wording
// teaches nothing here.
export function featSpellSpec(desc: string): FeatSpellSpec {
  // Markdown and bracketed asides out (Tome of Heroes' "*treeheal* (see
  // the Magic and Spells chapter)").
  const text = (desc ?? "").toLowerCase().replace(/[‘’]/g, "'").replace(/\([^)]*\)/g, " ").replace(/[*_]/g, "").replace(/\s+/g, " ").trim();
  if (!text) {
    return EMPTY;
  }
  const spec: FeatSpellSpec = { ...EMPTY, schools: [], lists: [], fixedSpells: [], fixedCantrips: [], atWill: [] };

  // "You learn misty step and one 1st-level divination or enchantment spell"
  const learnNamed = /\byou learn ([a-z' ]+?) and (one|two|a) (?:(\d)(?:st|nd|rd|th)-level|level (\d)) ([a-z]+)(?: or ([a-z]+))? spell/.exec(text);
  if (learnNamed) {
    spec.fixedSpells.push(learnNamed[1].trim());
    spec.spells = count(learnNamed[2]);
    spec.spellLevel = Number(learnNamed[3] ?? learnNamed[4] ?? 1);
    spec.schools = namesIn([learnNamed[5], learnNamed[6] ?? ""].join(" "), SCHOOLS);
  }

  // "choose a class: bard, cleric, ..." / "from a class you choose" /
  // Level Up's "select a spell list", "select from the bard, cleric, ...
  // spell list"
  const classChoice = /\bchoose a class:? ([a-z, ]+?)\.|\bselect from the ([a-z, ]+?) spell list\b|\bfrom a class you choose\b|\bfrom the same list\b|\bthat class's spell list\b|\bselect a spell list\b/.exec(text);
  if (classChoice) {
    spec.listChoice = true;
    const named = classChoice[1] ?? classChoice[2];
    if (named) {
      spec.lists = namesIn(named, SPELL_LISTS);
    }
  }
  // "You learn the altered strike cantrip", "learn the treeheal cantrip and
  // two other druid cantrips of your choice"
  for (const fixed of text.matchAll(/\blearn the ([a-z' ]+?) cantrip\b/g)) {
    spec.fixedCantrips.push(fixed[1].trim());
  }
  // "You also learn the speak with animals spell and can cast it once"
  for (const fixed of text.matchAll(/\blearn the ([a-z' ]+?) spell\b/g)) {
    spec.fixedSpells.push(fixed[1].trim());
  }
  // Telekinetic: "You learn mage hand and can cast it without components";
  // Telepathic: "you can cast detect thoughts once per long rest without a
  // slot". A spell named without its level is sorted by the catalog when
  // the grant is applied (featSpellGrants).
  // Never a pronoun: ODM's Magic Initiate reads "you learn it and can cast
  // it once", and "it" became a cantrip on every Magic Initiate's sheet.
  const learnsNamed = /\byou learn (?!(?:it|them)\b)([a-z' ]+?) and can cast it\b/.exec(text);
  if (learnsNamed && !learnNamed) {
    spec.fixedCantrips.push(learnsNamed[1].trim());
  }
  const castsOnce = /\byou can cast ([a-z' ]+?) once per long rest without a (?:spell )?slot\b/.exec(text);
  if (castsOnce) {
    spec.fixedSpells.push(castsOnce[1].trim());
  }
  // "You can cast longstrider and pass without trace, each once per long
  // rest without a spell slot", "you can cast misty step once per short
  // rest without a spell slot": spells named with their own rest.
  const castsEach = /\byou can (?:also )?cast ([a-z' ]+?(?: and [a-z' ]+?)?),? (?:each )?once per (long|short) rest without a (?:spell )?slot\b/.exec(text);
  if (castsEach && !castsOnce) {
    spec.fixedSpells.push(...castsEach[1].split(/ and /).map((name) => name.trim()).filter(Boolean));
    if (castsEach[2] === "short") {
      spec.freeCastRest = "short";
    }
  }
  // "You can cast detect magic at will, without a spell slot".
  for (const free of text.matchAll(/\byou can (?:also )?cast ([a-z' ]+?) at will\b/g)) {
    const name = free[1].trim();
    spec.atWill.push(name);
    spec.fixedSpells.push(name);
  }

  // "learn two cantrips of your choice from the Cleric, Druid, or Wizard spell list"
  // "learn one attack cantrip from the bard, cleric, druid, sorcerer, warlock or wizard list"
  // Level Up: "learn 2 of its cantrips", "learn one cantrip requiring an
  // attack roll from any spell list"; Tome of Heroes: "two other druid
  // cantrips of your choice"
  const cantrips = /\blearn (one|two|three) (attack )?cantrips?(?: of your choice)? from (?:the )?([a-z,' ]+?) (?:spell )?lists?\b/.exec(text);
  if (cantrips) {
    spec.cantrips = count(cantrips[1]);
    spec.attackCantrip = Boolean(cantrips[2]);
    const lists = namesIn(cantrips[3], SPELL_LISTS);
    if (lists.length) {
      spec.lists = lists;
    }
  } else {
    const its = /\blearn (\d|one|two|three) of its cantrips\b/.exec(text);
    const attack = /\blearn (one|two|a) cantrips? requiring an attack roll from any spell list\b/.exec(text);
    const other = /\b(one|two|three) other ([a-z]+) cantrips of your choice\b/.exec(text);
    if (its) {
      spec.cantrips = count(its[1]);
    } else if (attack) {
      spec.cantrips = count(attack[1]);
      spec.attackCantrip = true;
    } else if (other) {
      spec.cantrips = count(other[1]);
      spec.lists = namesIn(other[2], SPELL_LISTS);
    }
  }

  // "choose one 1st-level spell from that same list" / "Choose a level 1
  // spell from the same list" / "two 1st-level ritual spells from a class"
  const picks = /\b(?:choose|learn|holding|select) (one|two|a) (?:(\d)(?:st|nd|rd|th)[- ]level|level (\d)) (ritual )?spells?\b/.exec(text);
  if (picks && !learnNamed) {
    spec.spells = count(picks[1]);
    spec.spellLevel = Number(picks[2] ?? picks[3] ?? 1);
    if (picks[4] || /\britual book\b/.test(text)) {
      spec.ritualBook = true;
    }
    if (!spec.lists.length) {
      const from = /spells? from (?:the )?([a-z,' ]+?) (?:spell )?lists?\b/.exec(text);
      spec.lists = from ? namesIn(from[1], SPELL_LISTS) : [];
    }
  }
  if (spec.listChoice && !spec.lists.length && (spec.cantrips || spec.spells)) {
    spec.lists = ["bard", "cleric", "druid", "sorcerer", "warlock", "wizard"];
  }

  // Telepathic's "cast detect thoughts once per long rest without a slot"
  // (castsOnce, above) is a free cast too: this line used to overwrite it,
  // and a Telepathic fighter had no slot to cast it with.
  spec.freeCast =
    (Boolean(castsOnce) || Boolean(castsEach) || /\bcastable once per long rest without a slot\b|\bcast it once without (?:expending )?a spell slot\b|\bonce without (?:expending )?a spell slot\b|\bmust finish a long rest before you can cast it again\b|\bcast this spell once per long rest\b/.test(text)) &&
    spec.spells + spec.fixedSpells.length > 0 && !spec.ritualBook;

  const fixed = /\b(intelligence|wisdom|charisma) is your spellcasting ability for (?:these spells|this spell|them|it)\b/.exec(text);
  if (fixed && !/\bor (?:intelligence|wisdom|charisma) is your spellcasting ability\b/.test(text)) {
    spec.fixedAbility = ({ intelligence: "int", wisdom: "wis", charisma: "cha" } as const)[fixed[1] as "intelligence" | "wisdom" | "charisma"];
  }
  if (/\b(?:intelligence|wisdom|charisma)(?:, (?:wisdom|charisma))*,? or (?:wisdom|charisma) is your spellcasting ability\b|\bchoose (?:intelligence|wisdom|charisma)\b.*\bspellcasting ability\b/.test(text)) {
    spec.ability = "choice";
  } else if (/\bspellcasting ability for these spells depends on the class\b|\bcharisma for bard\b|\bsame (?:casting|spellcasting) (?:attribute|ability) as the (?:list|class)\b|\bsame as the spellcasting class\b/.test(text)) {
    spec.ability = "list";
  } else {
    spec.ability = "raised";
  }
  return spec;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const ordinal = (level: number) => (level === 1 ? "1st" : level === 2 ? "2nd" : level === 3 ? "3rd" : `${level}th`);

// What the player has yet to name for the feat's spells, as the sentence
// the gate shows, or null.
export function featSpellsOwed(feat: string, spec: FeatSpellSpec, picks: FeatSpellPicks | undefined): string | null {
  if (!featSpellsAnything(spec)) {
    return null;
  }
  const has = (list: string[] | undefined) => (list ?? []).filter((entry) => entry && entry.trim()).length;
  const owed: string[] = [];
  if (spec.listChoice && !(picks?.list ?? "").trim()) {
    owed.push("a class list");
  }
  if (spec.ability === "choice" && !picks?.ability) {
    owed.push("a spellcasting ability");
  }
  if (spec.cantrips > has(picks?.cantrips)) {
    owed.push(plural(spec.cantrips - has(picks?.cantrips), spec.attackCantrip ? "attack cantrip" : "cantrip"));
  }
  if (spec.spells > has(picks?.spells)) {
    const kind = spec.schools.length ? `${spec.schools.join(" or ")} ` : "";
    owed.push(plural(spec.spells - has(picks?.spells), `${ordinal(spec.spellLevel)}-level ${kind}${spec.ritualBook ? "ritual " : ""}spell`));
  }
  return owed.length ? `${feat}: pick ${owed.join(", ")}.` : null;
}

// Where a request names them, as featPicksField does for the training.
function featSpellsField(feat: string, spec: FeatSpellSpec, picks: FeatSpellPicks | undefined): string {
  const has = (list: string[] | undefined) => (list ?? []).filter((entry) => entry && entry.trim()).length;
  const kind =
    spec.listChoice && !(picks?.list ?? "").trim()
      ? "list"
      : spec.ability === "choice" && !picks?.ability
        ? "ability"
        : spec.cantrips > has(picks?.cantrips)
          ? "cantrips"
          : "spells";
  return `featChoices.${feat}.${kind}`;
}

// A spell the legality judge can see: its level, class lists, school and
// ritual tag where known.
export type KnownSpell = { name: string; level: number; classes: string[]; school?: string | null; ritual?: boolean };

export type FeatSpellGrant = {
  feat: string;
  cantrips: string[];
  // Levelled spells known outright (cast with slots, or free once a day).
  spells: string[];
  // Spells in a ritual book, cast only as rituals.
  rituals: string[];
  // The spells with a free cast once per long rest (or per short rest,
  // freeCastRest), and those cast at will.
  freeCasts: string[];
  freeCastRest?: "long" | "short";
  atWill?: string[];
  // The class list the picks came from, where the feat asked for one.
  list: string | null;
  ability: CastingAbility | null;
};

export type FeatSpellInput = {
  // The feats, each with its text. A grant read elsewhere (a class feature's
  // or a subclass's, subclass-training.ts taughtByGrants) brings its spec,
  // and `mayWait` when a pick left out is owed rather than refused.
  feats: Array<{ name: string; desc: string; spec?: FeatSpellSpec; mayWait?: boolean }>;
  choices: Record<string, FeatSpellPicks | undefined>;
  // The score a half-feat raised, for the feats whose spells use it.
  raisedAbility: (feat: string) => Ability | null;
  // Resolves a spell name, for the strict checks; null when unknown.
  spellOf?: (name: string) => KnownSpell | null;
  // Strict: every pick is named, is a real spell, and is one the feat
  // offers. Otherwise what is named is taken as it is.
  strict: boolean;
  // With strict: a pick left open is owed (in `owed`), not wrong; what is
  // named is still checked (a file from before the feat asked, #430).
  picksMayWait?: boolean;
};

// `field`: as FeatGrantVerdict has it (feat-grants.ts).
export type FeatSpellVerdict = { grants: FeatSpellGrant[]; problems: string[]; owed?: string[]; field?: string };

// The spells every feat on the sheet teaches, with the picks as recorded.
export function featSpellGrants(input: FeatSpellInput): FeatSpellVerdict {
  const problems: string[] = [];
  let field: string | undefined;
  const owedPicks: string[] = [];
  const grants: FeatSpellGrant[] = [];
  for (const feat of input.feats) {
    const spec = feat.spec ?? featSpellSpec(feat.desc);
    if (!featSpellsAnything(spec)) {
      continue;
    }
    const picks = featChoice(input.choices, feat.name) ?? {};
    if (input.strict) {
      const owed = featSpellsOwed(feat.name, spec, picks);
      if (owed) {
        const waits = input.picksMayWait || feat.mayWait;
        if (!waits && !problems.length) {
          field = featSpellsField(feat.name, spec, picks);
        }
        (waits ? owedPicks : problems).push(owed);
      }
    }
    const list = spec.listChoice ? textKey(picks.list ?? "") || null : null;
    if (input.strict && list && spec.lists.length && !spec.lists.includes(list)) {
      problems.push(`${feat.name}'s spells come from the ${spec.lists.join(", ")} list; "${picks.list}" is not one of them.`);
    }
    const allowedLists = list ? [list] : spec.lists;
    const check = (name: string, level: number, kind: string): KnownSpell | null => {
      const known = input.spellOf?.(name) ?? null;
      if (!input.strict) {
        return known;
      }
      if (!known) {
        problems.push(`"${name}" is not a spell the server knows; ${feat.name}'s ${kind} is picked from the spell list.`);
        return null;
      }
      if (known.level !== level) {
        problems.push(`${known.name} is a ${known.level === 0 ? "cantrip" : `level ${known.level} spell`}; ${feat.name}'s ${kind} is ${level === 0 ? "a cantrip" : `a ${ordinal(level)}-level spell`}.`);
      }
      if (allowedLists.length && !known.classes.some((entry) => allowedLists.includes(textKey(entry)))) {
        problems.push(`${known.name} is not on the ${allowedLists.join(" or ")} list, which is where ${feat.name}'s ${kind} comes from.`);
      }
      return known;
    };
    const cantrips = (picks.cantrips ?? []).map((name) => name.trim()).filter(Boolean).slice(0, spec.cantrips);
    for (const name of cantrips) {
      check(name, 0, spec.attackCantrip ? "attack cantrip" : "cantrip");
    }
    const picked = (picks.spells ?? []).map((name) => name.trim()).filter(Boolean).slice(0, spec.spells);
    for (const name of picked) {
      const known = check(name, spec.spellLevel, spec.ritualBook ? "ritual spell" : "spell");
      if (input.strict && known && spec.schools.length && known.school && !spec.schools.includes(textKey(known.school))) {
        problems.push(`${known.name} is a ${textKey(known.school)} spell; ${feat.name}'s spell is picked from ${spec.schools.join(" or ")}.`);
      }
      if (input.strict && known && spec.ritualBook && known.ritual === false) {
        problems.push(`${known.name} has no ritual tag; ${feat.name}'s book holds rituals only.`);
      }
    }
    const sorted = (names: string[], cantrip: boolean) =>
      names.filter((name) => {
        const known = input.spellOf?.(name);
        return known ? (known.level === 0) === cantrip : cantrip;
      });
    const fixed = [...sorted(spec.fixedSpells, false), ...sorted(spec.fixedCantrips, false)].map((name) => input.spellOf?.(name)?.name ?? capital(name));
    const fixedCantrips = [...sorted(spec.fixedCantrips, true), ...sorted(spec.fixedSpells, true)].map((name) => input.spellOf?.(name)?.name ?? capital(name));
    const named = [...fixed, ...picked.map((name) => input.spellOf?.(name)?.name ?? name)];
    const ability: CastingAbility | null = spec.fixedAbility ??
      (spec.ability === "choice"
        ? (picks.ability ?? null)
        : spec.ability === "list"
          ? (list ? listAbility(list) : null)
          : (castingAbility(input.raisedAbility(feat.name)) ?? picks.ability ?? null));
    const atWill = spec.atWill.map((name) => input.spellOf?.(name)?.name ?? capital(name));
    const atWillKeys = new Set(atWill.map(textKey));
    grants.push({
      feat: feat.name,
      cantrips: [...fixedCantrips, ...cantrips.map((name) => input.spellOf?.(name)?.name ?? name)],
      spells: spec.ritualBook ? [] : named,
      rituals: spec.ritualBook ? named : [],
      freeCasts: spec.freeCast ? named.filter((name) => !atWillKeys.has(textKey(name))) : [],
      ...(spec.freeCastRest === "short" ? { freeCastRest: "short" as const } : {}),
      ...(atWill.length ? { atWill } : {}),
      list,
      ability,
    });
  }
  return { grants, problems, ...(field ? { field } : {}), ...(owedPicks.length ? { owed: owedPicks } : {}) };
}

// Each word's first letter, not the one after a possessive's apostrophe
// ("Tasha's", never "Tasha'S").
const capital = (value: string) => value.replace(/(^|\s)(['‘]?)([a-z])/g, (_, before, quote, letter) => `${before}${quote}${letter.toUpperCase()}`);

// ---- the free cast, as a feature and a counter ----

export const FREE_CAST_PREFIX = "Free cast: ";
// "Free cast: Misty Step (Fey Touched)" comes back on a long rest; "Free
// cast (short rest): ..." on a short one; "Free cast (at will): ..." is
// never spent.
export type FreeCastRest = "long" | "short" | "at will";
const FREE_CAST_PATTERN = /^free cast(?: \((short rest|at will)\))?: (.+?) \((.+)\)$/i;

export function freeCastFeatureName(spell: string, feat: string, rest: FreeCastRest = "long"): string {
  return rest === "long" ? `${FREE_CAST_PREFIX}${spell} (${feat})` : `Free cast (${rest === "short" ? "short rest" : "at will"}): ${spell} (${feat})`;
}

// The spell, feat and rest a Free cast feature names, or null.
export function freeCastOf(featureName: string): { spell: string; feat: string; rest: FreeCastRest } | null {
  const match = FREE_CAST_PATTERN.exec(featureName.trim());
  if (!match) {
    return null;
  }
  const rest: FreeCastRest = !match[1] ? "long" : match[1].toLowerCase() === "short rest" ? "short" : "at will";
  return { spell: match[2], feat: match[3], rest };
}

const slug = (name: string) => textKey(name).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

// The counter of a free cast: "free_cast_misty_step" back on a long rest,
// "free_cast_sr_misty_step" on a short one, "free_cast_aw_detect_magic" for
// one cast at will (never spent; the sheet holds no counter for it).
export function freeCastResourceId(spell: string, rest: FreeCastRest = "long"): string {
  return `free_cast_${rest === "short" ? "sr_" : rest === "at will" ? "aw_" : ""}${slug(spell)}`;
}

export function isFreeCastResource(id: string): boolean {
  return id.startsWith("free_cast_");
}

// The rest a free-cast counter id comes back on.
export function freeCastRestOf(id: string): FreeCastRest {
  return id.startsWith("free_cast_sr_") ? "short" : id.startsWith("free_cast_aw_") ? "at will" : "long";
}

// The spell a free-cast counter id names, in words ("misty step").
export function freeCastSpellOf(id: string): string {
  return id.replace(/^free_cast_(?:sr_|aw_)?/, "").replace(/_/g, " ");
}

// Every Free cast feature the grants call for.
export function freeCastFeatures(grants: FeatSpellGrant[]): string[] {
  return grants.flatMap((grant) => [
    ...grant.freeCasts.map((spell) => freeCastFeatureName(spell, grant.feat, grant.freeCastRest === "short" ? "short" : "long")),
    ...(grant.atWill ?? []).map((spell) => freeCastFeatureName(spell, grant.feat, "at will")),
  ]);
}

// The counter a feat's free cast of this spell would spend, among the ones
// the sheet's features hold: the at-will one first (never spent), then a
// short rest's, then a long rest's. Null when no feature names the spell.
export function heldFreeCastId(features: ReadonlyArray<{ name: string }> | undefined, spell: string): string | null {
  const wanted = textKey(spell);
  const held = (features ?? []).map((feature) => freeCastOf(feature.name)).filter((free) => free && textKey(free.spell) === wanted);
  for (const rest of ["at will", "short", "long"] as const) {
    if (held.some((free) => free!.rest === rest)) {
      return freeCastResourceId(spell, rest);
    }
  }
  return null;
}

// ---- the ability a feat's spell is cast with ----

// What a sheet records of its feats' spells and of the scores they raised.
export type FeatSpellSheet = {
  feats?: ReadonlyArray<string>;
  features?: ReadonlyArray<{ name: string }>;
  featChoices?: Record<string, FeatSpellPicks | undefined> | null;
  asiChoices?: ReadonlyArray<{ mode: string; feat?: string; ability?: Ability }>;
  racialChoices?: { featAbility?: Ability } | null;
  // A feat beyond what was earned keeps the score it raised on its own entry
  // (src/lib/srd/extra-feats.ts).
  extraFeats?: ReadonlyArray<{ feat: string; ability?: Ability; state?: string }>;
};

// The ability a spell a feat teaches is cast with, read from the sheet's
// own record (issue #833: FeatSpellGrant.ability was worked out when the
// feat was taken and never read again, so Fey Touched's misty step was cast
// with the class's ability, or a fighter's with none). The feat is the one
// whose picks name the spell or whose Free cast feature does; its ability
// is the class list's the player chose (Magic Initiate's), else the score
// the half-feat raised, else the one the player named. Null for a spell no feat teaches.
export function featSpellAbility(sheet: FeatSpellSheet, spell: string): CastingAbility | null {
  const wanted = textKey(spell);
  const choices = sheet.featChoices ?? {};
  const feats = Object.entries(choices)
    .filter(([, picks]) => [...(picks?.cantrips ?? []), ...(picks?.spells ?? [])].some((name) => textKey(name) === wanted))
    .map(([feat]) => feat);
  for (const feature of sheet.features ?? []) {
    const free = freeCastOf(feature.name);
    if (free && textKey(free.spell) === wanted) {
      feats.push(free.feat);
    }
  }
  for (const feat of feats) {
    // The ability the feat's own text names (Wood Elf Magic's Wisdom).
    const named = featSpellSpec(authoredFeatDesc(feat) ?? tableFeat(feat)?.desc ?? "").fixedAbility;
    if (named) {
      return named;
    }
    const picks = featChoice(choices, feat);
    // The score the feat raised: its improvement's, or for the feat a
    // variant human took with the race (on the sheet, with no improvement
    // for it) the race's pick. Another feat's improvement that raised
    // nothing is no reason to read the race's: a variant human's racial Fey
    // Touched (+Charisma) left a later Magic Initiate (cleric) on Charisma.
    const entry = sheet.asiChoices?.find((choice) => choice.mode === "feat" && textKey(choice.feat ?? "") === textKey(feat));
    const extra = entry ? undefined : sheet.extraFeats?.find((given) => !given.state && textKey(given.feat) === textKey(feat));
    const racialFeat = !entry && !extra && (sheet.feats ?? []).some((name) => textKey(name) === textKey(feat));
    const raised = entry ? entry.ability : extra ? extra.ability : racialFeat ? sheet.racialChoices?.featAbility : undefined;
    // A class list the player chose answers first (Magic Initiate: "Charisma
    // for bard, sorcerer, or warlock; Wisdom for cleric or druid").
    const ability = (picks?.list ? listAbility(picks.list) : null) ?? castingAbility(raised) ?? castingAbility(picks?.ability);
    if (ability) {
      return ability;
    }
  }
  return null;
}

// ---- the sheet's lists with the feat spells in ----

type CasterEntry = { classId: string; ability: CastingAbility; cantrips: string[]; known: string[]; prepared: string[]; spellbook?: string[] };

export type SpellLists = {
  // A multiclass sheet's list for each caster class.
  casters?: CasterEntry[];
  ability: CastingAbility;
  slots: Record<string, { max: number; used: number }>;
  cantrips: string[];
  known: string[];
  prepared: string[];
  pending?: string[];
  spellbook?: string[];
};

const has = (list: string[] | undefined, name: string) => (list ?? []).some((entry) => textKey(entry) === textKey(name));

// The lists with every feat spell in its place: cantrips with the
// cantrips, spells with the known, a ritual book's with the spellbook. A
// character with no Spellcasting of their own gets a block with no slots
// and the feat's ability, so the cast tools treat the spells as held.
export function withFeatSpells<T extends SpellLists>(lists: T | null, grants: FeatSpellGrant[]): T | null {
  const cantrips = grants.flatMap((grant) => grant.cantrips);
  const spells = grants.flatMap((grant) => grant.spells);
  const rituals = grants.flatMap((grant) => grant.rituals);
  if (!cantrips.length && !spells.length && !rituals.length) {
    return lists;
  }
  const base: SpellLists =
    lists ?? {
      ability: grants.find((grant) => grant.ability)?.ability ?? "cha",
      slots: {},
      cantrips: [],
      known: [],
      prepared: [],
    };
  const next: SpellLists = {
    ...base,
    cantrips: [...(base.cantrips ?? []), ...cantrips.filter((name) => !has(base.cantrips, name))],
    known: [...base.known, ...spells.filter((name) => !has(base.known, name) && !has(base.prepared, name))],
  };
  if (rituals.length) {
    next.spellbook = [...(base.spellbook ?? []), ...rituals.filter((name) => !has(base.spellbook, name))];
  }
  // A multiclass sheet keeps a list for each caster class, and the lists
  // above are their union, written afresh from them at every level and every
  // change of what is prepared (spell-prep.ts withCasterViews): a feat's
  // spells written only above were gone at the next one. They join the first
  // class's, as judgeSpellcasting files them, and a ritual the first book
  // that is no wizard's.
  if (base.casters?.length) {
    const shelf = ritualBookEntry(base.casters);
    const heldIn = (pick: (caster: CasterEntry) => string[] | undefined, name: string) => base.casters!.some((caster) => has(pick(caster), name));
    next.casters = base.casters.map((caster, index) => ({
      ...caster,
      ...(index === 0
        ? {
            cantrips: [...(caster.cantrips ?? []), ...cantrips.filter((name) => !heldIn((entry) => entry.cantrips, name))],
            known: [...caster.known, ...spells.filter((name) => !heldIn((entry) => [...entry.known, ...entry.prepared], name))],
          }
        : {}),
      ...(index === shelf && rituals.length
        ? { spellbook: [...(caster.spellbook ?? []), ...rituals.filter((name) => !has(caster.spellbook, name))] }
        : {}),
    }));
  }
  return next as T;
}

const PHANTOM_CANTRIP = "it";

// A sheet stored before featSpellSpec read ODM's own feats right, mended:
// Magic Initiate's "you learn it" had made a cantrip named "It", and
// Telepathic's detect thoughts, free once a long rest, had no free cast (so
// no counter, and a slot to pay). Null when nothing needs mending. The boot
// migration runs it once over the stored sheets and the library
// (src/lib/db/feat-spell-repair.ts).
export function mendedFeatSpells<T extends SpellLists>(sheet: {
  feats?: ReadonlyArray<string> | null;
  features?: ReadonlyArray<{ name: string }> | null;
  spellcasting?: T | null;
}): { features: Array<{ name: string }>; spellcasting: T | null } | null {
  const feats = new Set((sheet.feats ?? []).map(textKey));
  const lists = sheet.spellcasting ?? null;
  const phantom = feats.has("magic initiate") && Boolean(lists?.cantrips?.some((name) => textKey(name) === PHANTOM_CANTRIP));
  const telepathic = freeCastFeatureName("Detect Thoughts", "Telepathic");
  const features = [...(sheet.features ?? [])];
  const freeCast = feats.has("telepathic") && !features.some((feature) => textKey(feature.name) === textKey(telepathic));
  if (!phantom && !freeCast) {
    return null;
  }
  return {
    features: freeCast ? [...features, { name: telepathic }] : features,
    spellcasting: phantom && lists ? { ...lists, cantrips: (lists.cantrips ?? []).filter((name) => textKey(name) !== PHANTOM_CANTRIP) } : lists,
  };
}

// The lists without the feats' spells: what an edit or a re-pick starts
// from, so a changed pick replaces the old one rather than piling on.
export function withoutFeatSpells<T extends SpellLists>(lists: T | null, grants: FeatSpellGrant[]): T | null {
  if (!lists) {
    return lists;
  }
  const drop = new Set(grants.flatMap((grant) => [...grant.cantrips, ...grant.spells, ...grant.rituals]).map(textKey));
  // The cantrip "It" the old reading of Magic Initiate wrote (featSpellSpec)
  // goes too: no spell has that name, and a sheet restored from before the
  // fix (a rewind, an imported module) is mended at its next edit.
  drop.add(PHANTOM_CANTRIP);
  if (!drop.size) {
    return lists;
  }
  const keep = (list: string[] | undefined) => (list ?? []).filter((entry) => !drop.has(textKey(entry)));
  return {
    ...lists,
    cantrips: keep(lists.cantrips),
    known: keep(lists.known),
    prepared: keep(lists.prepared),
    ...(lists.spellbook ? { spellbook: keep(lists.spellbook) } : {}),
  };
}

// The spells and cantrips the feats a sheet already holds teach, by name,
// as its featChoices recorded the picks: known on top of the class's own
// wherever a level-up counts them (the route's levelUpSpells and the
// dialog's room). The stored sheet lists them with the class's spells, so
// counted there they ate a known caster's room: a Fey Touched sorcerer had
// none left to learn the spell of 2nd level. A feat whose text is unknown
// teaches nothing here. A ritual book's spells are none of them: they are not
// known, so a warlock who also knows Comprehend Languages counts it.
export function heldFeatSpellNames(
  sheet: { feats?: ReadonlyArray<string> | null; featChoices?: Record<string, FeatSpellPicks | undefined> | null },
  descOf: (feat: string) => string,
  spellOf?: (name: string) => KnownSpell | null,
): string[] {
  const grants = featSpellGrants({
    feats: (sheet.feats ?? []).map((name) => ({ name, desc: descOf(name) })),
    choices: sheet.featChoices ?? {},
    raisedAbility: () => null,
    ...(spellOf ? { spellOf } : {}),
    strict: false,
  }).grants;
  const { cantrips, spells } = featSpellNames(grants);
  return [...cantrips, ...spells];
}

// Every spell name the grants hold, for the counts that leave them out: the
// spells known on top of the class's own, and the rituals, which sit in a
// book and are free of a wizard's book count alone.
export function featSpellNames(grants: FeatSpellGrant[]): { cantrips: string[]; spells: string[]; rituals: string[] } {
  return {
    cantrips: grants.flatMap((grant) => grant.cantrips),
    spells: grants.flatMap((grant) => grant.spells),
    rituals: grants.flatMap((grant) => grant.rituals),
  };
}
