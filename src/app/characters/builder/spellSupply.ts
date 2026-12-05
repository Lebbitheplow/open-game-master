import { pluralOf } from "@/lib/messages-logic";
import { textKey } from "@/lib/language/text-logic";
import { spellOnListKey } from "@/lib/classes/class-spell-list";
import { checklistSpell, checklistSpellsOn, spellLevelOf } from "@/lib/srd/spell-lists";

// Which spells the save takes on a caster's list, and how many of them there
// are. The quick build (quickBuild.ts), the spell step's own fill and the
// spell step's gate all read these, so the builder never offers a spell the
// server refuses (src/lib/srd/legality/spells.ts spellNameProblems), and
// never holds a save for one that does not exist.

export type SpellListRule = {
  // A third caster (an Eldritch Knight) is held to its two schools instead,
  // and picks only from its starters, which are drawn from them.
  third: boolean;
  // The list the class casts from (spellPoolKeyFor), "" for none.
  spellClass: string;
  // The spells the spell step offers this class (useSpellPool: the content
  // pack's list, or the bundled checklist without it). The checklist stands
  // in until it arrives.
  spellPool?: ReadonlyArray<{ name: string }>;
};

// Whether the save takes `name` on this caster's list.
export function spellOnSavedList(name: string, rule: SpellListRule): boolean {
  if (rule.third || !rule.spellClass) {
    return true;
  }
  if (rule.spellPool?.length) {
    return rule.spellPool.some((spell) => textKey(spell.name) === textKey(name));
  }
  // The server's own answer for the list (a workshop class's own list, or
  // the one it borrows: src/lib/classes/class-spell-list.ts).
  const listed = checklistSpell(name);
  return spellOnListKey(rule.spellClass, { name: listed?.name ?? name, classes: listed?.classes ?? [] });
}

export type SpellSupply = { cantrips: number; spells: number };

// How many cantrips and levelled spells (up to the caster's top level) a
// list holds, leaving out the ones the caster gets free (a race's cantrip, a
// domain's spells), which do not count toward the class's numbers.
export function spellSupplyOf(
  rows: ReadonlyArray<{ name: string; level: number }>,
  maxSpellLevel: number,
  free: readonly string[],
): SpellSupply {
  const skip = new Set(free.map(textKey));
  const seen = new Set<string>();
  const supply = { cantrips: 0, spells: 0 };
  for (const row of rows) {
    const key = textKey(row.name);
    if (skip.has(key) || seen.has(key)) {
      continue;
    }
    seen.add(key);
    if (row.level === 0) {
      supply.cantrips += 1;
    } else if (row.level >= 1 && row.level <= maxSpellLevel) {
      supply.spells += 1;
    }
  }
  return supply;
}

// The supply the bundled checklist gives a class, with what its subclass
// adds (a patron's expanded spells, a Divine Soul's cleric list). The server
// takes every one of them with or without the content pack, so a count the
// builder asks for past this is a pick that may not exist (a workshop class
// whose list is shorter than its count).
export function bundledSpellSupply(input: {
  spellClass: string;
  maxSpellLevel: number;
  wider: { spells: string[]; lists: string[] };
  free: readonly string[];
}): SpellSupply | null {
  if (!input.spellClass) {
    return null;
  }
  const rows = [
    ...checklistSpellsOn(input.spellClass),
    ...input.wider.lists.flatMap((list) => checklistSpellsOn(list)),
    ...input.wider.spells.flatMap((name) => {
      const level = spellLevelOf(name);
      return level === null ? [] : [{ name, level }];
    }),
  ];
  return spellSupplyOf(rows, input.maxSpellLevel, input.free);
}

// The supply the spell step's own pool gives (the pack's and the table's
// homebrew beside the checklist), once it has loaded. The bundled supply
// counts the checklist alone, so a workshop class whose list is made of the
// table's own spells came out with nothing to pick and the step asked for
// none (issue #833). The larger of the two is what exists. The pool is the
// lead class's, so it is the lead desk's supply that grows; another class's
// desk keeps its own.
export function withPoolSupply<
  T extends {
    spellSupply: SpellSupply | null;
    maxSpellLevel: number;
    casterDesks: ReadonlyArray<{ lead: boolean; spellSupply: SpellSupply | null }>;
    racialCantrips: string[];
    featSpells: { cantrips: string[]; spells: string[] };
    subclassSpells: string[];
  },
>(derived: T, pool: ReadonlyArray<{ name: string; level: number }>): T {
  if (!derived.spellSupply || !pool.length) {
    return derived;
  }
  const fromPool = spellSupplyOf(pool, derived.maxSpellLevel, [
    ...derived.racialCantrips,
    ...derived.featSpells.cantrips,
    ...derived.featSpells.spells,
    ...derived.subclassSpells,
  ]);
  const supply = {
    cantrips: Math.max(derived.spellSupply.cantrips, fromPool.cantrips),
    spells: Math.max(derived.spellSupply.spells, fromPool.spells),
  };
  return {
    ...derived,
    spellSupply: supply,
    casterDesks: derived.casterDesks.map((desk) => (desk.lead ? { ...desk, spellSupply: supply } : desk)),
  };
}

// What the spell step says when the list holds fewer spells than the class
// may take: how many there are, that they are all there is, and that the
// gap does not hold up the save.
export function spellShortageLines(input: {
  className: string;
  supply: SpellSupply;
  cantripCap: number | null;
  // How many spells the class may hold, and what it does with them.
  listCap: number | null;
  listVerb: "prepare" | "know" | "write in your spellbook";
  maxSpellLevel: number;
  // The reader's words; without it the English
  // this pass's tests read.
  t?: (key: string, vars?: Record<string, string | number>) => string;
}): string[] {
  const { className, supply, cantripCap, listCap, listVerb, maxSpellLevel, t } = input;
  const say = (key: string, vars: Record<string, string | number>, english: string) =>
    typeof t === "function" ? t(key, vars) : english;
  // The English sentence is the key, as everywhere: a dotted id was shown as
  // it was written (issue 1232). With no translator it reads in English.
  const plural = pluralOf(t);
  const lines: string[] = [];
  const line = (have: number, cap: number, one: string, many: string, may: string) => {
    const word = have === 1 ? one : many;
    const missing = cap - have;
    const havePart = have === 0 ? say("no", {}, "no") : say("only {have}", { have }, `only ${have}`);
    const taken =
      have === 0
        ? ""
        : have === 1
          ? say(" Take it;", {}, " Take it;")
          : say(" Take all {have};", { have }, ` Take all ${have};`);
    const tail =
      have === 0
        ? plural(" The missing one does not stop you saving.", " The {count} missing ones do not stop you saving.", { count: missing })
        : missing === 1
          ? say(" the missing one does not stop you saving.", {}, " the missing one does not stop you saving.")
          : say(" the {count} missing ones do not stop you saving.", { count: missing }, ` the ${missing} missing ones do not stop you saving.`);
    return say(
      "This server's spell list has {have} {className} {word}, and you may {may} {cap}.{taken}{tail}",
      { have: havePart, className, word, may, cap, taken, tail },
      `This server's spell list has ${havePart} ${className} ${word}, and you may ${may} ${cap}.${taken}${tail}`,
    );
  };
  if (cantripCap !== null && supply.cantrips < cantripCap) {
    lines.push(
      line(
        supply.cantrips,
        cantripCap,
        say("cantrip", {}, "cantrip"),
        say("cantrips", {}, "cantrips"),
        "know",
      ),
    );
  }
  if (listCap !== null && supply.spells < listCap) {
    const upTo = maxSpellLevel > 1 ? ` up to level ${maxSpellLevel}` : "";
    lines.push(
      line(
        supply.spells,
        listCap,
        `${say("spell", {}, "spell")}${upTo}`,
        `${say("spells", {}, "spells")}${upTo}`,
        listVerb,
      ),
    );
  }
  if (lines.length) {
    lines.push(say("Whoever runs this server can add more by installing the content pack.", {}, "Whoever runs this server can add more by installing the content pack."));
  }
  return lines;
}
