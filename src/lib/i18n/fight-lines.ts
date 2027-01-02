// The table's notes about a fight, in the reader's language (issue #1499):
// what wears off, who falls, who is stabilized, who leaves the saddle, what a
// spell's end takes with it. The engine writes them in English where they
// happen (src/lib/dm), because the model reads the same notes; the chat maps
// them here as it shows them (MessageParts translateSystemNote).
//
// One note is often several of these sentences joined by a space
// (condition-tick.ts noteAtTable), so a note is read sentence by sentence.
// fightLine answers for a note it knows to its last word; fightClauses reads
// the sentences it knows inside a longer note, which another table or the
// existing rules have the rest of. A sentence this file does not know stays
// as written. scripts/test-fight-lines.mjs reads the engine's files and fails
// when one of them is reworded. Pure and database-free: the browser loads it.
import { chipName, conditionWord } from "@/lib/battlemap/hand-display";
import { contentName, type FrNamesTable } from "@/lib/content/names";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { compileLine, type CompiledLine, type EngineLine } from "@/lib/i18n/line-patterns";
import type { Locale, TranslateVars } from "@/lib/i18n/translate";
import { TURN_SENTENCES, attackPattern, attackWords, unseenWord } from "@/lib/i18n/turn-lines";
import { pluralOf } from "@/lib/messages-logic";

type T = ((english: string, vars?: TranslateVars) => string) & { locale?: Locale };

// Sentences whose own words are enough to know them by, wherever they stand
// in a note. A sentence that ends on a colon leads into others, read in turn.
export const FIGHT_SENTENCES: readonly EngineLine[] = [
  // concentration-clock.ts, concentration-upkeep.ts, concentration.ts
  "{name}'s {spell} has run its course; their concentration on it ends.",
  "{name}'s {spell} has run its course; the spell's effects end.",
  "{name} stops concentrating: {spell} has run its course.",
  "{name} is no longer concentrating on {spell} (the spell has ended).",
  "{name} loses concentration on {spell}: Haste's lethargy leaves them incapacitated.",
  {
    says: "{name} loses concentration on {spell}: Haste's lethargy leaves it incapacitated.",
    shows: "{name} loses concentration on {spell}: Haste's lethargy leaves them incapacitated.",
  },
  // condition-tick.ts, condition-end-logic.ts, effect-saves.ts, rage-bound.ts
  "{name} is no longer {condition} (the effect ran its course).",
  "{spell} ends on {name} (its time ran out).",
  "{name} is no longer {condition}: the same save ended it.",
  "{name} shakes off {condition} ({ability} save {roll} vs DC {dc}).",
  "{name} throws off one hold of {condition} ({ability} save {roll} vs DC {dc}); another still holds it.",
  "{name} stays {condition} ({ability} save {roll} vs DC {dc}).",
  "{name} is overcome by lethargy as Haste ends and loses their next turn.",
  {
    says: "{name} is overcome by lethargy as Haste ends and loses its next turn.",
    shows: "{name} is overcome by lethargy as Haste ends and loses their next turn.",
  },
  "{name} reverts to their own body as the polymorph ends.",
  "{name}'s rage ends: the fight is over.",
  "{name} is no longer under {effect}: the rage it rode has ended.",
  "{name}'s Witnessed minute ends at 0 hit points: they fall unconscious and are dying.",
  "{name} shrinks back to its own size: {hp}/{max} hit points.",
  "{name} regains {hp} hit points (Survivor).",
  // death.ts
  "{name} is killed outright by massive damage.",
  "{name} has died of their wounds.",
  "{name}'s {item} closes their wounds: they are stable (unconscious at 0 HP) and regain 1 hit point in {hours} hour.",
  "{name}'s {item} closes their wounds: they are stable (unconscious at 0 HP) and regain 1 hit point in {hours} hours.",
  // divine-auras.ts
  "Aura of Alacrity: {name} starts their turn within {feet} feet of {ally}, and has 10 more feet of speed this turn.",
  // encounter-logic.ts, encounter-tools.ts, turn-end-reason-logic.ts, initiative.ts
  "The fight is over. {name} is still dying: their death saves roll as time passes until they are stabilized.",
  "The fight is over. {names} are still dying: their death saves roll as time passes until they are stabilized.",
  "Nobody has been able to act for {count} rounds: the fight waits for the table. End Turn or the lead's skip moves it on.",
  // The tool's name is the model's, not the reader's.
  { says: "Initiative 20: the lair stirs (lair_action).", shows: "Initiative 20: the lair stirs." },
  "{name} is dying: their turn is a death save.",
  "{names} are dying: each of their turns is a death save.",
  "{name}'s turn ends: their action, bonus action and movement are all used.",
  "{name}'s turn ends at their player's word.",
  "The GM moved the turn on from {name}.",
  "The GM moved the turn on.",
  "The GM reset the initiative. Roll again.",
  "{name}'s turn resolves automatically:",
  "{name} attacks {target} with {weapon} and hits for {damage} damage.",
  "{name} attacks {target} with {weapon} and hits for {damage} damage, slaying {target}!",
  "{name} attacks {target} but misses.",
  // enemy-rider-falls.ts, pc-rider-push.ts, mount-tools.ts, enemy-riders.ts
  "{name} drags {rider} out of the saddle; {mount} stays.",
  "{rider} is knocked out of the saddle and lands on their feet; {mount} stays.",
  "{rider} is knocked out of the saddle and falls; {mount} stays.",
  // Read before the next one, whose rider would take "jumps clear" as a name.
  "{mount} goes down; {rider} jumps clear and lands on their feet.",
  "{mount} goes down; {rider} lands on their feet.",
  "{mount} is riderless: it stands where the pair stood, on a token of its own, and keeps its turn.",
  "{mount} is riderless: it stands where the pair stood, on a token of its own, and takes a turn of its own from now on, on {rider}'s place in the order, with all its actions.",
  { says: "It does as it wishes; you play it.", shows: "It does as it wishes; the GM plays it." },
  "{rider} is on foot where the pair stood, with their own movement again.",
  // faithful-summons.ts, summon-store.ts
  "Faithful Summons: as {name} falls, {count} wolves ({list}) answer the call. They guard {name} and attack their foes for an hour, no concentration needed.",
  "{name} fades into shadow: its quarry has fallen.",
  "{name} fades as {spell} runs its course.",
  "{name} slips out of {caster}'s control as {spell}'s hold runs out, and turns on the party.",
  "{name} slips out of {caster}'s control as {spell}'s hold runs out. It still stands, no longer the party's to command; the GM places it.",
  // frenzy.ts, genre-b-steampunk-ends.ts, genre-cc-a-turns.ts
  "{name}'s frenzy burns out with the rage: exhaustion level 6, and they die.",
  "{name}'s frenzy ends with the rage: one level of exhaustion (now {level}).",
  "{name}'s Full Throttle ends and the boiler scalds them: {lost} fire damage of the {rolled} rolled (HP {hp}/{max}).",
  "{name}'s Full Throttle ends and the boiler scalds them: {lost} fire (HP {hp}/{max}).",
  "Garden of Grief: {name} regains {hp} hit points among the black roses.",
  "The Walls Have Teeth: {name} is within 10 feet of the swarm and cannot take reactions.",
  // hit-disease.ts, mummy-rot.ts
  "The disease takes the last of {name}'s hit point maximum: they die.",
  "{name} fails the daily save against the disease: {lost} off their hit point maximum (now {left}).",
  "{name} makes the daily save and is cured of the disease; their hit point maximum is whole again.",
  "Mummy rot takes the last of {name}'s hit point maximum: they die, and their body turns to dust.",
  "Mummy rot eats {lost} of {name}'s hit point maximum (now {left}). Only Remove Curse or other magic ends it.",
  // invoke-roll.ts
  "{name}'s {check} check fails automatically, with no dice to roll.",
  "{name}'s {check} check fails automatically, with no dice to roll: {why}.",
  "{name}'s {check} save fails automatically, with no dice to roll.",
  "{name}'s {check} save fails automatically, with no dice to roll: {why}.",
  // long-casting-logic.ts, long-casting.ts
  "{name}'s casting of {spell} fails ({cause}): the spell does not take effect, and no spell slot is spent.",
  "{name} finishes casting {spell}, but it cannot take effect:",
  "{name} finishes casting {spell}: it takes effect now ({slot}).",
  { says: "{name} finishes casting {spell}: resolve it now with {tool}.", shows: "{name} finishes casting {spell}: the GM resolves it now." },
  "If it is not resolved by the end of {name}'s turn, the spell is lost and nothing is spent.",
  "If it is not resolved within the minute, the spell is lost and nothing is spent.",
  "It has no effect now: it waits in {item}.",
  // opportunity-sides.ts: the miss a Parry or a Shield made (the others are
  // move-note-words.ts's)
  "{attacker} takes an opportunity attack as {walker} pulls away and misses ({roll} vs AC {ac}; {parry}).",
  // prismatic-violet.ts, spell-planes.ts, swallow.ts
  "{name} shakes off the violet ray: its sight returns.",
  "{name} fails its WIS save against the violet ray.",
  "{name}'s sight returns.",
  "{name} is sent to another plane by the violet ray (the GM decides which).",
  "{name} is forced back to its home plane by {source} and cannot return for 24 hours.",
  "{name} is forced back to its home plane by {source}, held there the whole minute, and does not return.",
  "{name} is forced back to its home plane by {source}.",
  "{list} is left behind as {name} goes: out of it, prone where it was.",
  "{list} are left behind as {name} goes: out of it, prone where it was.",
  "{name}'s Blink: {roll}, they stay on the Material Plane.",
  "{name}'s Blink: {roll}, they vanish into the Ethereal Plane until the start of their next turn.",
  // retort-wait.ts
  "{spell} never came: the hit it answered now misses, and {creature} takes none of its {damage} {type} damage.",
  // stabilize.ts, genre-a-dark-fantasy-vitals.ts
  "{healer} spends a use of their {item} ({left} left): {name} is stable and regains 1 hit point.",
  "{healer} spends a use of their {item} ({left} left): {name} is stable (unconscious at 0 HP).",
  "{healer} casts Spare the Dying: {name} is stable (unconscious at 0 HP).",
  "{healer} tends to {name}, and Death's Old Acquaintance needs no Medicine check: {name} is stable (unconscious at 0 HP).",
  "{healer}'s Medicine check ({roll}) meets DC {dc}: {name} is stable (unconscious at 0 HP).",
  "{healer} sings Last Rites over {name}, who stabilizes and is warded against being raised as undead: {name} is stable (unconscious at 0 HP).",
  // after-roll-settle.ts, ally-settle.ts: what the server spent for a seat
  // with no card, on a roll the creature's turn forced. One shown sentence for
  // a save, a death save and a check: each language would need its own three.
  ...["save", "death save", "check"].flatMap((roll) => [
    { says: `{name}: {feature} turned the failed ${roll}: {did}.`, shows: "{name}: {feature} turned the failed roll: {did}." },
    { says: `{name}: {feature} was spent on the failed ${roll} and it still fails: {did}.`, shows: "{name}: {feature} was spent on the failed roll and it still fails: {did}." },
    ...["use", "die"].map((kept) => ({ says: `{name}: {feature} did not carry the failed ${roll} ({change}), and its ${kept} is kept: {did}.`, shows: "{name}: {feature} did not carry the failed roll ({change}) and is kept: {did}." })),
    { says: `{helper}: {feature} turned {roller}'s failed ${roll}: {did}.`, shows: "{helper}: {feature} turned {roller}'s failed roll: {did}." },
    { says: `{helper}: {feature} was spent on {roller}'s failed ${roll} and it still fails: {did}.`, shows: "{helper}: {feature} was spent on {roller}'s failed roll and it still fails: {did}." },
  ]),
];

// Sentences so short that a person could write one too. They are read only in
// a note where every sentence is the engine's.
export const SHORT_FIGHT_SENTENCES: readonly EngineLine[] = [
  "{effect} wears off.",
  "{effect} lifts from {name}.",
  "{rider} mounts {mount}.",
  "{rider} gets down from {mount}.",
  "{name} dismounts.",
  "{name} moves toward {target}.",
  // enemy-found-logic.ts
  "{name} searches and finds {names}.",
  // long-casting-logic.ts slotWords, in the lines of a finished casting
  "As a ritual it spends no slot.",
  "Its level {level} slot is spent then.",
  "It spends no slot.",
  "It takes no action.",
];

// Phrases the engine puts inside those sentences: why a casting failed
// (concentration.ts, its callers), why a check had no dice (rolls.ts,
// sense-checks.ts, condition-logic.ts), what a parry turned
// (enemy-reactions.ts), what a finished casting was paid with (cast-guard.ts),
// and what sent a creature home.
export const FIGHT_PHRASES = {
  cause: [
    "failed the DC {dc} CON save",
    "dropped to 0 HP",
    { says: "{name} dropped to 0 hit points", shows: "dropped to 0 HP" },
    "incapacitated",
    "incapacitated by Haste's lethargy",
    "entered a rage",
    "ended voluntarily",
    "fell asleep for the long rest",
    "their player left the table",
    "became {condition}",
    "{spell} was cast, and it takes concentration",
    "{spell} ended: their action went on something else",
    "{item} no longer holds it",
    // long-casting.ts, cast-guard.ts, item-use.ts
    "casting {spell} took the concentration",
    "{spell} took the concentration",
    "their concentration on it was gone",
    "{name} no longer carries {item}",
    "{item} failed to cast it",
  ],
  why: [
    "{condition}: automatically fails {ability} saves",
    "blinded: automatically fails an ability check that requires sight",
    "deafened: automatically fails an ability check that requires hearing",
    "darkness: sees nothing without a light or darkvision",
  ],
  parry: [
    "{name} parries (its reaction): +{bonus} AC turns {roll} against AC {ac} into a miss",
    "{name} casts Shield (its reaction, a level-{level} slot): +5 AC until its next turn turns {roll} against AC {ac} into a miss",
    "{name} casts Shield (its reaction): +5 AC until its next turn turns {roll} against AC {ac} into a miss",
  ],
  slot: ["level {level}: {left}/{max} left", "pact slot level {level}: {left}/{max} left", "{spell} cast as a ritual: no slot spent."],
  source: ["{spell}'s violet ray"],
  // What a settled row did to the roll and what it cost, clause by clause.
  did: [
    "{from} became {to}",
    "{total} stands",
    "rolled again",
    "rolled again with advantage",
    "one more d20 and the higher kept",
    "the d20 counts as a 10",
    { says: "{left}/{max} left", shows: "{left} of {max} left" },
    { says: "{pool} {left}/{max} left", shows: "{pool}: {left} of {max} left" },
    { says: "a level of exhaustion, now {level}", shows: "Exhaustion {level}" },
    "their reaction is spent",
    "once a turn",
  ],
  pool: ["Channel Divinity", "Psionic Energy", { says: "luck points", shows: "Luck points" }, { says: "sorcery points", shows: "Sorcery points" }],
} satisfies Record<string, readonly EngineLine[]>;

// What a slot holds. A name never runs over the end of a sentence (in any
// language: the neighbours may be translated already), so a sentence found
// inside a note takes no word of the one before it. "Dr. Vex" and "St. Ivo"
// are still names.
const NAME = "(?:[^.\\n:;!?。！？：；]|\\.(?!\\s|$)|(?<=(?<!\\p{L})\\p{Lu}\\p{Ll}?)\\.(?= ))+?";
// An effect's own name may carry a colon ("aspect of the wyrm: frighten").
const EFFECT_NAME = "(?:[^.\\n;!?]|\\.(?!\\s|$))+?";
const NUMBER = "-?\\d+";
const REST = "[^\\n]+?";
const SHAPES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(["ac", "bonus", "count", "damage", "dc", "feet", "hours", "hp", "left", "level", "lost", "max", "rolled", "from", "to", "total"].map((slot) => [slot, NUMBER])),
  roll: `${NUMBER}|an automatic failure`,
  condition: EFFECT_NAME,
  effect: EFFECT_NAME,
  ability: "[A-Z]{3}",
  check: "[A-Z][A-Za-z ]+?",
  tool: "\\w+",
  type: "[a-z][a-z ]*?",
  cause: REST,
  change: REST,
  did: REST,
  pool: "Channel Divinity|Psionic Energy|luck points|sorcery points",
  parry: REST,
  slot: REST,
  why: REST,
};

// Whom a short sentence is about: a name, never "the reeds" of a narration.
const WHO = `(?![a-z])${NAME}`;
const SHORT_SHAPES = { ...SHAPES, name: WHO, rider: WHO, mount: WHO, target: WHO };

type Tables = { sure: CompiledLine[]; all: CompiledLine[]; phrases: Record<string, CompiledLine[]> };
let compiled: Tables | null = null;

// The same pattern as compileLine's, for a sentence with others around it.
function amongOthers(line: EngineLine, shapes = SHAPES): CompiledLine {
  const { re, shows, needs } = compileLine(line, shapes, NAME);
  return { re: new RegExp(`(?<=^|\\s)${re.source.slice(1, -1)}(?=\\s|$)`, "gsu"), shows, needs };
}

function tables(): Tables {
  if (!compiled) {
    const sure = [...FIGHT_SENTENCES, ...TURN_SENTENCES].map((line) => amongOthers(line));
    compiled = {
      sure,
      all: [...sure, ...SHORT_FIGHT_SENTENCES.map((line) => amongOthers(line, SHORT_SHAPES))],
      phrases: Object.fromEntries(Object.entries(FIGHT_PHRASES).map(([slot, lines]) => [slot, lines.map((line) => compileLine(line, SHAPES, NAME))])),
    };
  }
  return compiled;
}

const fromTables = (name: string, locale: Locale, order: readonly FrNamesTable[]) => {
  for (const table of order) {
    const print = contentName(table, name, locale);
    if (print !== name) return print;
  }
  return name;
};

// A lasting effect is named by the GM or by a spell, a condition or an item.
function effectWord(name: string, t: T, locale: Locale): string {
  const word = conditionWord(name, t, locale);
  return word === name ? fromTables(name, locale, ["spells", "magicitems"]) : word;
}

// What the engine writes where it has no name to give.
const STAND_INS = new Set(["the creature", "its maker", "their weapon"]);

function shownSlot(slot: string, value: string, t: T, locale: Locale): string {
  switch (slot) {
    case "spell":
    case "source":
      return phrase(slot, value, t, locale) ?? fromTables(value, locale, ["spells", "magicitems"]);
    case "condition":
    case "effect":
      return effectWord(value, t, locale);
    case "item":
      return contentName("items", value, locale);
    case "weapon":
      return STAND_INS.has(value) ? t(value) : contentName("items", value, locale);
    case "caster":
    case "creature":
      return STAND_INS.has(value) ? t(value) : value;
    case "type":
      return damageTypeWord(value, locale);
    case "ability":
    case "check":
      return t(value);
    case "roll":
      return value === "an automatic failure" ? t(value) : value;
    case "name":
      return unseenWord(value, t);
    case "names":
      return value.replace(/ and (?=(?:(?! and ).)*$)/, () => t(" and "));
    // Who a swallower left behind, each with the square they lie on.
    case "list":
      return value.replace(/ at (?=\(\d+,\d+\))/g, " ");
    case "feature":
      return t(value) === value ? chipName(value, locale) : t(value);
    case "change":
    case "did":
      return apart(value.split(/, (?!now )/).map((clause) => phrase("did", clause, t, locale) ?? clause), t);
    // A check can fail for two reasons at once.
    case "why":
      return apart(value.split("; ").map((why) => phrase(slot, why, t, locale) ?? why), t);
    default:
      return phrase(slot, value, t, locale) ?? value;
  }
}

function shown(line: CompiledLine, groups: Record<string, string> | undefined, t: T, locale: Locale): string {
  const vars = Object.fromEntries(Object.entries(groups ?? {}).map(([slot, value]) => [slot, shownSlot(slot, value, t, locale)]));
  return line.shows.map((key) => t(key, vars)).join(" ");
}

function phrase(slot: string, value: string, t: T, locale: Locale): string | null {
  for (const line of tables().phrases[slot] ?? []) {
    const found = line.re.exec(value);
    if (found) return shown(line, found.groups, t, locale);
  }
  return null;
}

// ---- a creature's special action (enemy-special-logic.ts specialLine) ----

const SPECIAL = new RegExp(`(?<=^|\\s)(${NAME}) (?:moves to (\\(\\d+,\\d+\\)) and )?uses (${NAME}) \\(([A-Z]{3}) save DC (\\d+)\\): ([^\\n]+?)\\.(?=\\s|$)`, "gu");
const ATTACK = attackPattern(NAME);
const CAUGHT = /^(.+?) (is immune to it|fails|saves)(?: \((-?\d+)\))?(?:, (\d+)(?: ([a-z][a-z ]*?))? damage)?(?:, (.+?))?( and dies| and falls)?$/u;

// One creature it caught: its save, then what that cost it.
function caughtWords(row: string, t: T, locale: Locale): string | null {
  const m = CAUGHT.exec(row);
  if (!m) return null;
  const [, target, outcome, roll, damage, type, conditions, fate] = m;
  const save =
    outcome === "is immune to it"
      ? t("{target} is immune to it", { target })
      : outcome === "fails"
        ? roll ? t("{target} fails ({roll})", { target, roll }) : t("{target} fails", { target })
        : roll ? t("{target} saves ({roll})", { target, roll }) : t("{target} saves", { target });
  const results = [
    save,
    ...(damage ? [type ? t("{damage} {type} damage", { damage, type: damageTypeWord(type, locale) }) : t("{damage} damage", { damage })] : []),
    ...(conditions ? conditions.split(", ").map((name) => effectWord(name, t, locale)) : []),
  ].join(", ");
  return fate ? t(fate === " and dies" ? "{results} and dies" : "{results} and falls", { results }) : results;
}

// Semicolons are not spaced alike in every language.
const apart = (parts: string[], t: T): string => parts.reduceRight((rest, first) => t("{first}; {rest}", { first, rest }));

function specialWords(m: RegExpExecArray, t: T, locale: Locale): string | null {
  const [, name, square, ability, save, dc, rows] = m;
  const caught = rows.split("; ").map((row) => caughtWords(row, t, locale));
  if (caught.includes(null)) return null;
  const vars = { name: unseenWord(name, t), ability: contentName("actions", ability, locale), save: t(save), dc, results: apart(caught as string[], t) };
  return square
    ? t("{name} moves to {square} and uses {ability} ({save} save DC {dc}): {results}.", { ...vars, square })
    : t("{name} uses {ability} ({save} save DC {dc}): {results}.", vars);
}

// ---- a lasting effect as it is laid (effects-logic.ts describeEffect) ----

const FIELDS = "Armor Class|Attack rolls|Damage rolls|Saving throws|Ability checks|Initiative|Speed|Maximum hit points";
const CHANGE = `(?:(?:dis)?advantage on (?:${FIELDS.toLowerCase()})|(?:${FIELDS}) becomes -?\\d+|[+-]\\d+ (?:${FIELDS}))`;
const EFFECT = new RegExp(`^([^\\n]+?): ([^\\n]+): (${CHANGE}(?:, ${CHANGE})*) \\((?:(\\d+) (round|minute)s? left|(until the fight ends|until removed))(?:, ([A-Z]{3}) DC (\\d+) to end)?\\)$`, "u");

const CHANGED = /^(?:(advantage|disadvantage) on (.+)|(.+) becomes (-?\d+)|([+-]\d+) (.+))$/;

function changeWords(change: string, t: T, locale: Locale): string {
  const [, odds, rolls, set, value, amount = "", moved] = CHANGED.exec(change) ?? [];
  const named = (rolls ?? set ?? moved ?? "").toLowerCase();
  const label = t(FIELDS.split("|").find((field) => field.toLowerCase() === named) ?? named);
  // A field opens its label in the catalogs; here it stands inside a
  // sentence, where only German keeps the capital.
  const field = locale === "de" ? label : `${label.charAt(0).toLocaleLowerCase(locale)}${label.slice(1)}`;
  if (odds) return t(odds === "advantage" ? "{field} with advantage" : "{field} with disadvantage", { field });
  // A speed is a number of feet, which some readers count in metres.
  if (named === "speed") {
    return set ? t("speed becomes {feet} ft", { feet: value }) : t(amount.startsWith("-") ? "speed -{feet} ft" : "speed +{feet} ft", { feet: amount.slice(1) });
  }
  return set ? t("{field} becomes {value}", { field, value }) : t("{amount} {field}", { field, amount });
}

function effectLine(raw: string, t: T, locale: Locale): string | null {
  const m = EFFECT.exec(raw);
  if (!m) return null;
  const [, name, effect, changes, count, unit, until, ability, dc] = m;
  const left = until
    ? t(until)
    : unit === "round"
      ? pluralOf(t)("{count} round left", "{count} rounds left", { count: Number(count) })
      : pluralOf(t)("{count} minute left", "{count} minutes left", { count: Number(count) });
  const vars = { name, effect: effectWord(effect, t, locale), changes: changes.split(", ").map((change) => changeWords(change, t, locale)).join(", "), left };
  return ability
    ? t("{name}: {effect}: {changes} ({left}, {ability} DC {dc} to end)", { ...vars, ability: t(ability), dc })
    : t("{name}: {effect}: {changes} ({left})", vars);
}

// ---- a note ----

// A whole note in the reader's language, or null when any of it is not a
// sentence of this file.
export function fightLine(t: T, raw: string): string | null {
  const locale = t.locale ?? "en";
  if (locale === "en" || !raw) return null;
  const effect = effectLine(raw, t, locale);
  if (effect) return effect;
  let said = "";
  let at = 0;
  while (at < raw.length) {
    let next: { words: string; end: number } | null = null;
    SPECIAL.lastIndex = at;
    const special = raw.includes(" save DC ", at) ? SPECIAL.exec(raw) : null;
    if (special?.index === at) {
      const words = specialWords(special, t, locale);
      if (words) next = { words, end: SPECIAL.lastIndex };
    }
    ATTACK.lastIndex = at;
    const attack = next || !raw.includes(" attacks ", at) ? null : ATTACK.exec(raw);
    if (attack?.index === at) {
      const words = attackWords(attack.groups!, t, locale);
      if (words) next = { words, end: ATTACK.lastIndex };
    }
    for (const line of next ? [] : tables().all) {
      if (!raw.includes(line.needs, at)) continue;
      line.re.lastIndex = at;
      const found = line.re.exec(raw);
      if (found?.index !== at) continue;
      next = { words: shown(line, found.groups, t, locale), end: line.re.lastIndex };
      break;
    }
    if (!next) return null;
    const gap = /^\s*/.exec(raw.slice(next.end))![0];
    said += next.words + gap;
    at = next.end + gap.length;
  }
  return said;
}

// The sentences of this file inside a longer note, in the reader's language;
// the rest as it was. What stands between quotation marks is a person's
// (kept-deeds.ts keeps a player's own words so) and is never read.
export function fightClauses(t: T, raw: string): string {
  const locale = t.locale ?? "en";
  if (locale === "en" || !raw) return raw;
  return raw
    .split(/(“[^”]*”|«[^»]*»)/)
    .map((part, index) => {
      if (index % 2) return part;
      let out = part;
      if (out.includes(" save DC ")) out = out.replace(SPECIAL, (...m) => specialWords(m as unknown as RegExpExecArray, t, locale) ?? m[0]);
      if (out.includes(" attacks ")) out = out.replace(ATTACK, (...m) => attackWords(m.at(-1) as Record<string, string>, t, locale) ?? m[0]);
      for (const line of tables().sure) {
        if (out.includes(line.needs)) out = out.replace(line.re, (...m) => shown(line, m.at(-1) as Record<string, string>, t, locale));
      }
      return out;
    })
    .join("");
}
