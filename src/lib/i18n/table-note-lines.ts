// The rest of the table's notes in the chat, in the reader's language (issue
// #1499): the monsters' turns, who runs and who rallies, the moving parts of a
// board, the GM's hand on the initiative, the shop, the companions, an
// author's test fight. The engine writes them in English where they happen,
// because the model reads the same notes; the chat maps them as it shows them
// (MessageParts translateSystemNote).
//
// tableNoteLine answers for a note it knows to its last word, and for the
// notes that carry other tables' lines ("The monsters act: …"), which it reads
// one by one. tableNoteClauses reads the sentences it knows inside a longer
// note. What a player, an author or the model wrote stays as written, and so
// does a sentence no table knows. scripts/test-table-note-lines.mjs reads the
// engine's files and fails when one of them is reworded.
import { conditionWord } from "@/lib/battlemap/hand-display";
import { healthStateLabel, type HealthState } from "@/lib/bestiary/health";
import { contentName, type FrNamesTable } from "@/lib/content/names";
import { DAMAGE_TYPES, damageTypeWord } from "@/lib/dm/damage-logic";
import { compileLine, type CompiledLine, type EngineLine } from "@/lib/i18n/line-patterns";
import type { LineT } from "@/lib/i18n/line-readers";
import { featureWord, TURN_FEATURES } from "@/lib/i18n/turn-note-lines";
import type { Locale } from "@/lib/i18n/translate";
import { pluralOf } from "@/lib/messages-logic";
import { coinLabel } from "@/lib/srd/currency";

// Sentences whose own words are enough to know them by, wherever they stand in
// a note. One that ends on a colon leads into others, read in turn.
export const TABLE_SENTENCES: readonly EngineLine[] = [
  // opportunity.ts, opportunity-strike.ts, opportunity-ask-logic.ts, spell-defenses.ts,
  // srd-defenses.ts, ar-wbf-warlock-ward.ts
  "{name} swings at {target} as it breaks away and misses ({roll} vs AC {ac}).",
  "{name} swings at {target} as it breaks away and misses ({roll} vs AC {ac}; {parry}).",
  "{name} gets no opportunity attack on {target}: Mobile (attacked in melee this turn).",
  "{name} gets no opportunity attack on {target}: Skirmisher (attacked in melee this turn).",
  "{name} gets no opportunity attack on {target}:",
  "{name} fails its WIS save (DC {dc}) against {target}'s Nature's Sanctuary and cannot attack them: it must choose another target or lose the attack.",
  "{name} fails its WIS save (DC {dc}) against {target}'s Sanctuary and cannot attack them: it must choose another target or lose the attack.",
  "{feature}: {name} fails its {save} save (DC {dc}) and cannot bring itself to attack {target}; the attack is lost.",
  "{feature}: {name} fails its {save} save (DC {dc}) and cannot bring itself to cast at {target}; the spell is lost.",
  "{attacker} takes an opportunity attack as {name} pulls away: the attack goes to one of {name}'s duplicates (d20 {roll}) and misses it (AC {ac}).",
  "{attacker} takes an opportunity attack as {name} pulls away: the attack goes to one of {name}'s duplicates (d20 {roll}) and destroys it; {left} left.",
  "{attacker} takes an opportunity attack as {name} pulls away: the attack goes to one of {name}'s duplicates (d20 {roll}) and destroys it; the spell ends.",
  "{name} lets {target} go: no opportunity attack, and the reaction is kept.",
  "{name}'s player did not answer in time, so the opportunity attack was taken.",
  // enemy-attack.ts, delegate.ts, ally-turn-logic.ts
  "{name} was struck down on its way to {target} and never made the attack.",
  "{name} is calmed and holds.",
  "{name} holds back this turn.",
  "{name} keeps out of the fighting.",
  "{name} holds their ground: no foe is within their reach.",
  // carried-logic.ts, enemy-found-logic.ts
  "{name} drinks its {item} and regains {hp} hit points.",
  "{name} is in plain view and no longer hidden.",
  "{name} searches and finds no one.",
  // enemy-flight.ts, morale-turn.ts, encounter-tools-extra.ts
  "{name} is {why}, cornered with nowhere to run: it takes the Dodge action.",
  "{name} is cornered and cannot run:",
  "{name} is {why} but has nowhere to run.",
  "{name} is {why} and held fast: it tries to escape (and breaks free).",
  "{name} is {why} and held fast: it tries to escape (and fails).",
  "{name} is {why} and held fast:",
  "{name} is {why} but cannot run:",
  "{name} is {why}: it takes the Dash action and runs to {square}.",
  "{name} is {why}: it takes the Dash action and runs.",
  "{name} is {why}: it runs to {square}.",
  "{name} is {why}: it runs.",
  "{name} is {why}: it Dashes, but no square takes it farther away.",
  "{name} obeys Command and comes toward its caster, walking to {square}: within 5 feet of them, its turn ends.",
  "{name} obeys Command and comes toward its caster, walking to {square}.",
  "{name} obeys Command and comes toward its caster: within 5 feet of them, its turn ends.",
  "{name} obeys Command and comes toward its caster.",
  "{name} is broken, and goes where {mount} carries it.",
  "{name} is broken but cannot get away:",
  "{name} is broken and runs for it.",
  "{name} is broken and flees the fight.",
  "{name} is broken and has nowhere to run: it yields.",
  "{name} was struck down as it broke away: it did not escape.",
  "{name} was stopped as it broke away: its speed is 0 for the rest of the turn, and it is still in the fight where it stood.",
  // rally-logic.ts
  "{name} rallies its side.",
  "A voice among the enemy calls its side back.",
  // fight-event-logic.ts, fight-removal.ts, fight-return.ts
  "Someone slips out of sight.",
  "{name} was taken out of the fight.",
  "{name} is back in the fight.",
  // moving-parts.ts, moving-parts-run.ts
  "{name} notices something in passing and stops short of it: {part}.",
  "Something heavy moves, out of sight.",
  "Found: {part} at {square}.",
  "{name} works {part}: it gives ({roll} against DC {dc}).",
  "{name} works {part}: it does not give ({roll} against DC {dc}).",
  // initiative-edit.ts
  "The GM stepped the initiative back to {name}.",
  "The GM moved the initiative on to {name}.",
  "{name} joins the order at initiative {roll}.",
  "{name} moves up the order.",
  "{name} moves down the order.",
  "{name} leaves the initiative order.",
  "{name} delays to the bottom of the round.",
  "{name} now acts on initiative {roll}.",
  "The GM gave the turn to {name}.",
  // help-claim-logic.ts, afflictions.ts
  { says: "With {helper}'s help, {name} rolls check with advantage.", shows: "With {helper}'s help, {name} rolls with advantage." },
  "With {helper}'s help, {name} rolls {check} with advantage.",
  "{name} is seized by mad laughter (cackle fever, {cause}): {damage} psychic damage and incapacitated for a minute, a CON save at the end of each turn ends it.",
  "{name}'s madness takes hold: confused for 1 minute.",
  // the companions' and the lead's routes
  "{name}'s player asks the GM to write a companion into the story at the next natural moment.",
  "{name}'s player asks the GM to write a temporary ally into the story at the next natural moment.",
  "A player asks the GM to write a companion into the story at the next natural moment.",
  "A player asks the GM to write a temporary ally into the story at the next natural moment.",
  "{name} is handed to the GM: from here they travel with the party as a companion, and the GM plays their turns.",
  "The party lead sends {name} on their way; they leave the party.",
  "{name}'s player is now the party lead.",
  "The party has a new lead.",
  // encounter-template-logic.ts
  "Its saved map could not be used ({mapError}); the fight is on a generated one.",
  // rest-tools.ts
  "No benefit from it for {who}.",
  "Too soon for another long rest for {names} (one in 24 hours): the hours count as a short rest for them.",
  "A long rest begun from now on will count.",
  "A long rest begun at {when} or later will count.",
];

// Sentences so short, or so open, that a person could write one too. They are
// read only in a note where every sentence is the engine's.
export const SHORT_TABLE_SENTENCES: readonly EngineLine[] = [
  "{name} holds.",
  "{name} acts.",
  "{name} searches and finds {names}.",
  "{names} turns back to fight.",
  "{names} turn back to fight.",
  "{names} keeps running.",
  "{names} keep running.",
  "{names} joins the fight.",
  "{names} join the fight.",
  "{name} is bloodied.",
  "{name} is wounded.",
  "{name} is no longer {condition}.",
  "{name} is {condition}.",
  "{name} appears.",
  "{name} leaps clear.",
  "{names} is pushed clear.",
  "{names} are pushed clear.",
  "{names} is forced back.",
  "{names} are forced back.",
  "It jams.",
  "{name} works {part}.",
  "{name} buys {item} x{count} at {shop} for {price}.",
  "{name} buys {item} at {shop} for {price}.",
  "{name} sells {item} x{count} at {shop} for {price}.",
  "{name} sells {item} at {shop} for {price}.",
  "{name} puts {item} away to cast {spell}.",
];

// What a moving part of the board does, said after its name ("{part}: …"),
// after the hand that worked it, or on its own once a check was told
// (moving-parts-worked.ts joined). The ground's own lines are
// fight-ground-logic.ts's, which a fight's events say alone.
export const PART_DOES: readonly EngineLine[] = [
  "it cracks underfoot.",
  "something clicks and begins to move.",
  "it slides across, carrying {names}.",
  "it slides across.",
  "with a grinding of stone it makes a quarter turn, and {names} with it.",
  "with a grinding of stone it makes a quarter turn.",
  "it spreads further.",
  "it closes in.",
  "it slides back.",
  "it goes back to how it was.",
  "the party goes through, to {place}.",
  "the {trap} goes off.",
  "something here is {monster}! The fight begins.",
  "something here is {monster}!",
  "the {object} is {monster}! The fight begins.",
  "the {object} is {monster}!",
  "The way opens.",
  "The way is blocked.",
  "Water floods the ground.",
  "The ground turns rough underfoot.",
  "A doorway opens.",
  "The ground gives way.",
  "The ground heaves up, steep enough to climb.",
  "The floor drops open onto a pit.",
  "The ground falls away into a chasm.",
  "Something shimmers over the drop and is gone.",
  "The air thickens, and nothing shows.",
  "The stone turns to polished mirror.",
  "A still pool spreads, bright as a mirror.",
];

// The same for an object that changes: too open to be known beside words the
// tables do not know.
export const OBJECT_DOES: readonly EngineLine[] = ["{object} comes into view.", "{look} appears.", "the {object} is {look}."];

// Notes that are one sentence to their last word, because what they end on is
// somebody's own: a clue, a title, a reason, an author's name for a phase.
// {tail} is further text that no catalog key carries.
export const WHOLE_NOTES: readonly EngineLine[] = [
  // check-memory-logic.ts, story-progress.ts, phase-logic.ts
  "This is harder than it was (DC {before} before, DC {dc} now): {text}.",
  "A clue: {text}",
  "Pieced together: {text}",
  "{name} rises again: {phase}.",
  "{name} changes: {phase}.",
  // combat-sides.ts: without a reason, story-lines.ts reads them
  { says: "{name} turns against the party. {tail}", shows: "{name} turns against the party." },
  { says: "{name} fights beside the party again. {tail}", shows: "{name} fights beside the party again." },
  // item-growth.ts: the counter and the stage's words are the item's author's
  "{name}'s {item} grows ({count} {counter}): it becomes {form}.",
  "{name}'s {item} grows ({count} {counter}): stage {stage} of {stages}.",
  { says: "{name}'s {item} grows ({count} {counter}): stage {stage} of {stages}. {tail}", shows: "{name}'s {item} grows ({count} {counter}): stage {stage} of {stages}." },
];

// An author's test of a fight (src/lib/workshop: test-fight.ts, fight-setup.ts,
// fight-setup-logic.ts). The Workshop shows the set-up's lines too, under the
// keys they share. Read only in a note that opens on one of the first three.
const TEST_OPENS: readonly EngineLine[] = [
  "Test fight: {fight}, from the workshop \"{title}\".",
  "Opened from the fight's saved set-up: its initiative order replaces the opening rolls above.",
  "Opened from the fight's saved set-up.",
];
const RUNNERS = [
  ["the AI GM runs the enemies", "The AI GM runs the enemies."],
  ["you run the enemies", "You run the enemies."],
];
export const TEST_SENTENCES: readonly EngineLine[] = [
  ...TEST_OPENS,
  ...RUNNERS.flatMap(([runs, shown]) =>
    ["fights", "fight"].flatMap((verb): EngineLine[] => [
      { says: `{heroes} ${verb} it, with {allies} beside them; ${runs}.`, shows: ["Party: {heroes}.", "Allies: {allies}.", shown] },
      { says: `{heroes} ${verb} it; ${runs}.`, shows: ["Party: {heroes}.", shown] },
    ]),
  ),
  "They start after a fight and a short rest: three quarters of their hit points, a third of their spell slots spent.",
  "They start worn down, two or three fights in with no rest: half their hit points, two thirds of their slots and uses spent.",
  "Saved {date} from a test with {party}.",
  "Foes: as the roster makes them, where the test left them.",
  "Foes: {foes}.",
  "Party: {heroes}.",
  "Initiative: {order}.",
  "Dice: Seed {seed}: the same dice each time the fight is played the same way.",
  "Dice: Forced next: {dice}.",
  "Forced next: {dice}.",
  "This test seats another party than the set-up was saved with, so the heroes start fresh where the set-up stood them.",
];

// Phrases the engine puts inside those sentences.
export const TABLE_PHRASES = {
  // Why a creature runs (flee-logic.ts, delegate.ts, morale-turn.ts).
  why: ["turned", "fleeing", "falling back", { says: "broken", shows: "broken by fear" }],
  cause: ["damage", "combat", "fear"].map((cause) => ({ says: cause, shows: `set off by ${cause}` })),
  mapError: ["the map it was drawn on is no longer in the workshop's maps"],
  // Why one swing of a routine was not made, or missed whatever it rolled
  // (enemy-attack.ts, enemy-profile.ts, swallow.ts, underwater.ts,
  // ally-thrown.ts, zone-rules.ts).
  swing: [
    "{owner}'s mount is out of this attack's reach",
    "{owner}'s {name} is out of this attack's reach",
    "{name} is out of this attack's reach",
    "its Multiattack's melee attacks leave one attack at range a turn",
    "its Multiattack's melee attacks leave {count} attacks at range a turn",
    "it follows only a hit, and the attack before it missed",
    "{name} fell to what answered its earlier swing and makes no more attacks",
    "{name} is inside {other}: total cover against attacks and other effects from outside it.",
    "{name} is inside {other}: from there only {other} can be reached.",
    "underwater: a ranged attack past the {weapon}'s normal range misses",
    {
      says: "{name} threw their {weapon} and it lies {feet} ft away, by the creature it was thrown at: they use it again once they stand within 5 ft of it (move them there and it is picked up), or after the fight. Another attack of theirs can be made now.",
      shows: "{name} threw their {weapon}, which lies {feet} ft away",
    },
    "{caster}'s Wind Wall stands between them: the shot at {name} is deflected upward and misses.",
    "Wind Wall stands between them: the shot at {name} is deflected upward and misses.",
  ],
  // What is said of a blow in its brackets (enemy-reactions.ts). A note none
  // of these fits whole stays as written, so a new row is all one needs.
  blow: [
    "{name} parries (its reaction): +{bonus} AC turns {roll} against AC {ac} into a miss",
    "{name} casts Shield (its reaction): +5 AC until its next turn turns {roll} against AC {ac} into a miss",
    "{name} casts Shield (its reaction, a level-{level} slot): +5 AC until its next turn turns {roll} against AC {ac} into a miss",
    // opportunity-strike.ts, pc-attack-damage.ts, pc-attack-riders.ts. The
    // first row that fits is the one read, so the widest come last.
    "Sentinel: its speed is 0 for the rest of the turn",
    "{name} has half cover: +2 AC",
    "{name} has three-quarters cover: +5 AC",
    "Sneak Attack: +{count}d6",
    "Sneak Attack: +{count}d6 ({feature}: +{bonus}d6)",
    "Divine Smite (level {level} slot): +{count}d8 radiant",
    "Divine Smite (level {level} slot): +{count}d8 radiant, against an undead or fiend",
    "Divine Smite: no level {level} slot left, so the hit lands without it",
    "Great Weapon Fighting: rerolling damage dice of {count} or less",
    // damage-logic.ts, pc-damage.ts
    "resistant to {type} damage: halved",
    "{name} is resistant to {type} damage: halved",
    // foe-falls.ts, feature-hooks.ts
    "{feature}: {name} gains {hp} temporary hit points.",
    // natural-onhit.ts
    "{weapon}: {name} makes the {save} save ({roll} vs DC {dc})",
    "{weapon}: {name} fails the {save} save ({roll} vs DC {dc})",
    "{weapon}: {name} fails the {save} save (automatic failure)",
    "{weapon}: {name} is {condition} (escape DC {dc}, until the grapple ends)",
    "{weapon}: {name} is {condition} (it saves again at the end of each of its turns)",
    "{weapon}: {name} is {condition}",
  ],
  // Who gains nothing from a long rest (rest-benefits.ts).
  resting: [
    { says: "dead", shows: "no longer alive" },
    "at 0 hit points; a long rest needs at least 1 to begin with",
    "finished a long rest less than 24 hours ago",
    "cursed: horrible images and dreams, no benefit from finishing a rest",
  ],
  // What the field gave back after a fight (enemy-damage.ts, ally-thrown.ts).
  gathered: ["{name} recovers {count} of the {ammo} they loosed", "{name} takes back the {weapon} they threw"],
  party: ["the stand-in party ({size} at level {level})", "a party that sat at another table; a test here seats its own, fresh"],
  // How a set-up left somebody (fight-setup-logic.ts hurtWords, heroWords).
  state: ["{hp} of {max} HP", "hidden", "dying", "at 0 HP"],
} satisfies Record<string, readonly EngineLine[]>;

// What a slot holds. A name never runs over the end of a sentence (in any
// language: the neighbours may be translated already), so a sentence found
// inside a note takes no word of the one before it. The point of a short title
// ("St. Orla") ends none.
const NAME = "(?:[^.\\n:;!?。！？：；]|\\.(?!\\s|$)|(?<=(?<!\\p{L})\\p{Lu}\\p{L}?)\\.(?=\\s))+?";
const NUMBER = "-?\\d+";
const REST = "[^\\n]+?";
const COINS = "[\\d.,]+ [a-z]{2}";
const SHAPES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(["ac", "before", "bonus", "count", "damage", "dc", "feet", "hp", "left", "level", "max", "roll", "seed", "size", "stage", "stages"].map((slot) => [slot, NUMBER])),
  why: "turned|fleeing|falling back|broken",
  cause: "damage|combat|fear",
  save: "[A-Z]{3}",
  // Listed: "resistant to all damage" names no type.
  type: DAMAGE_TYPES.join("|"),
  square: "\\(\\d+,\\d+\\)",
  check: "[A-Z][A-Za-z ]+?",
  when: "\\d\\d:\\d\\d(?: tomorrow| on [^.\\n]+?)?",
  date: "\\d{4}-\\d\\d-\\d\\d",
  price: `${COINS}(?: ${COINS})*`,
  counter: "[^()\\n]+?",
  // Written with its article (moving-parts-run.ts withArticle).
  look: `[Aa]n? ${NAME}`,
  monster: `an? ${NAME}`,
  text: "[^]+",
  tail: "[^]+",
  ...Object.fromEntries(["dice", "fight", "foes", "form", "heroes", "mapError", "order", "parry", "party", "title", "who"].map((slot) => [slot, REST])),
};

// Whom a short sentence is about: a name, never "the reeds" of a narration.
const WHO = `(?![a-z])${NAME}`;
const SHORT_SHAPES = { ...SHAPES, name: WHO, names: WHO };

// A sentence with others around it, and the key its words go into when they
// are only the end of what is said ("{part}: {what}").
type Sentence = CompiledLine & { into?: string };
type Tables = { sure: Sentence[]; all: Sentence[]; test: Sentence[]; whole: CompiledLine[]; phrases: Record<string, CompiledLine[]> };
let compiled: Tables | null = null;

function amongOthers(line: EngineLine, shapes = SHAPES, before = "", into?: string): Sentence {
  const { says, shows } = typeof line === "string" ? { says: line, shows: line } : line;
  const { re } = compileLine(`${before}${says}`, shapes, NAME);
  return { re: new RegExp(`(?<=^|\\s)${re.source.slice(1, -1)}(?=\\s|$)`, "gsu"), shows: typeof shows === "string" ? [shows] : shows, into };
}

const capital = (words: string) => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

// The three ways a part's doings are told.
const partLines = (does: readonly EngineLine[], shapes?: typeof SHAPES): Sentence[] =>
  does.flatMap((line) => [
    amongOthers(line, shapes, "{name} works {part}: ", "{name} works {part}: {what}"),
    amongOthers(line, shapes, "{part}: ", "{part}: {what}"),
  ]);
const alone = (line: EngineLine): Sentence =>
  amongOthers(typeof line === "string" ? { says: capital(line), shows: line } : { ...line, says: capital(line.says) }, SHORT_SHAPES, "", "{what}");

function tables(): Tables {
  if (!compiled) {
    const sure = [...partLines(PART_DOES), ...TABLE_SENTENCES.map((line) => amongOthers(line))];
    const test = TEST_SENTENCES.map((line) => amongOthers(line));
    compiled = {
      sure,
      all: [
        ...sure,
        ...partLines(OBJECT_DOES, SHORT_SHAPES),
        ...[...PART_DOES, ...OBJECT_DOES].map(alone),
        ...SHORT_TABLE_SENTENCES.map((line) => amongOthers(line, SHORT_SHAPES)),
      ],
      test,
      whole: WHOLE_NOTES.map((line) => compileLine(line, SHAPES, NAME)),
      phrases: Object.fromEntries(Object.entries(TABLE_PHRASES).map(([slot, lines]) => [slot, lines.map((line) => compileLine(line, SHAPES, NAME))])),
    };
  }
  return compiled;
}

// ---- what a slot holds, in the reader's language ----

const fromTables = (name: string, locale: Locale, order: readonly (FrNamesTable | "items")[]) => {
  for (const table of order) {
    const print = contentName(table, name, locale);
    if (print !== name) return print;
  }
  return name;
};

// What the engine writes where it has no name to give.
const STAND_INS = new Set(["Someone unseen", "a hero", "an attack", "its target", "the way through", "the lever", "the mechanism", "That creature", "the creature that swallowed them"]);

// Semicolons are not spaced alike in every language.
const apart = (parts: string[], t: LineT): string => parts.reduceRight((rest, first) => t("{first}; {rest}", { first, rest }));

const andWords = (names: string, t: LineT) => names.replace(/ and (?=(?:(?! and ).)*$)/, () => t(" and "));

// The rules' own conditions are known even in a language with no print of them.
const CONDITIONS = new Set(["blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious", "hidden"]);

// One condition or two ("prone and restrained"); null when a word is none of
// ours, so that a person's "Bram is late." is not read.
function conditionsWords(value: string, t: LineT, locale: Locale): string | null {
  const words = value.split(" and ").map((name) => {
    const word = CONDITIONS.has(name) ? t(name) : name;
    const print = word === name ? conditionWord(name, t, locale) : word;
    return print !== name || CONDITIONS.has(name) ? print : null;
  });
  return words.includes(null) ? null : words.join(t(" and "));
}

// The features the engine names in a blow's notes. Any other is an author's
// and keeps its name.
const BLOW_FEATURES = new Set([...TURN_FEATURES, "Eye for Weakness"]);

// "a barrel" on the board: the object's or the creature's name without the
// article, which the reader's language would give another form.
const bare = (value: string) => value.replace(/^an? /i, "");

const RESTING = /^(.+?) \((.+)\)$/;
const restingWords = (value: string, t: LineT, locale: Locale) =>
  apart(
    value.split(/(?<=\)); /).map((entry) => {
      const [, name, why] = RESTING.exec(entry) ?? [];
      const said = why && phrase("resting", why, t, locale);
      return said ? `${name} (${said})` : entry;
    }),
    t,
  );

// "Goblin 1 (3 of 7 HP; prone), Goblin 2 down and Goblin 3 gone".
function stateWords(value: string, t: LineT, locale: Locale): string {
  const inside = (words: string) =>
    apart(
      words.split("; ").map((part) => {
        const spent = /^(\d+) slots? spent$/.exec(part);
        if (spent) return pluralOf(t)("{count} slot spent", "{count} slots spent", { count: Number(spent[1]) });
        return phrase("state", part, t, locale) ?? part.split(", ").map((name) => conditionWord(name, t, locale)).join(", ");
      }),
      t,
    );
  return value
    .split(/(\([^()]*\))/)
    .map((piece, index) =>
      index % 2
        ? `(${inside(piece.slice(1, -1))})`
        : piece.replace(/ (down|gone)(?=, | |$)/g, (_, fate) => ` (${t(fate === "down" ? "out of the fight" : "fled the fight")})`),
    )
    .join("")
    // The last "and" of the list, never one inside a bracket.
    .replace(/ and (?=[^()]+(?:\([^()]*\))?$)/, () => t(" and "));
}

// A calendar's own names stay as the table saved them (calendar-words.ts).
function whenWords(value: string, t: LineT): string {
  const time = value.slice(0, 5);
  if (value.endsWith(" tomorrow")) return t("{time} tomorrow", { time });
  const [, weekday, month, day] = / on (?:(.+), )?(.+) (\d+)$/.exec(value) ?? [];
  if (!month) return value;
  const date = t("{month} {day}, {time}", { month, day, time });
  return weekday ? t("{weekday}, {date}", { weekday, date }) : date;
}

function shownSlot(slot: string, value: string, t: LineT, locale: Locale): string | null {
  switch (slot) {
    case "spell":
      return fromTables(value, locale, ["spells", "magicitems"]);
    case "item":
    case "ammo":
      return contentName("items", value, locale);
    case "weapon":
      return fromTables(value, locale, ["actions", "items"]);
    case "monster":
      return contentName("monsters", capital(bare(value)), locale);
    case "trap":
      return contentName("hazards", capital(value), locale);
    case "look":
      return bare(value);
    case "condition":
      return conditionsWords(value, t, locale);
    case "type":
      return damageTypeWord(value, locale);
    case "feature":
      return BLOW_FEATURES.has(value) ? featureWord(value, t, locale) : value;
    case "save":
      return t(value);
    case "check":
      return value.endsWith(" check") ? t("{ability} check", { ability: t(value.slice(0, -6)) }) : t(value);
    case "price":
      return value.replace(/(?<=\d )(gp|sp|cp)\b/g, (code) => coinLabel(code as "gp", locale));
    case "names":
    case "allies":
      return STAND_INS.has(value) ? t(value) : andWords(value, t);
    case "foes":
    case "heroes":
      return stateWords(value, t, locale);
    case "who":
      return restingWords(value, t, locale);
    case "parry":
      return blowNotes(value, t, locale);
    case "when":
      return whenWords(value, t);
    case "party": {
      const own = /^(\d+) characters? from your library$/.exec(value);
      return own
        ? pluralOf(t)("{count} character from your library", "{count} characters from your library", { count: Number(own[1]) })
        : (phrase(slot, value, t, locale) ?? value);
    }
    default:
      return phrase(slot, value, t, locale) ?? (STAND_INS.has(value) ? t(value) : value);
  }
}

// The notes of a blow, joined by the engine with "; ", which some hold too:
// the longest run a row of the table fits is read, and what no row fits is
// left as written, its own semicolons with it.
function blowNotes(value: string, t: LineT, locale: Locale): string {
  const pieces = value.split("; ");
  const parts: string[] = [];
  let unread = false;
  for (let at = 0; at < pieces.length; ) {
    let end = pieces.length;
    let words: string | null = null;
    while (end > at && (words = phrase("blow", pieces.slice(at, end).join("; "), t, locale)) === null) end -= 1;
    if (words !== null) parts.push(words);
    else if (unread) parts.push(`${parts.pop()}; ${pieces[at]}`);
    else parts.push(pieces[at]);
    unread = words === null;
    at = Math.max(end, at + 1);
  }
  return apart(parts, t);
}

// What landed of a blow on a character, by type (pc-damage.ts damageByType:
// "7 slashing, 3 fire (resistant to fire damage: halved)"), or what a defense
// did to the whole of it ("Kara is resistant to fire damage: halved").
export function tableLanded(t: LineT, detail: string): string {
  const locale = t.locale ?? "en";
  return blowNotes(detail, t, locale)
    .replace(/(?<=^|, )(\d+) ([a-z]+)(?=, | \(|$)/g, (_, amount: string, type: string) => `${amount} ${damageTypeWord(type, locale)}`)
    .replace(/(?<=\()[^()]+(?=\))/g, (note) => blowNotes(note, t, locale));
}

// The line in the reader's language, or null when a slot holds what the engine
// never puts there.
function shown(line: Sentence, groups: Record<string, string> | undefined, t: LineT, locale: Locale): string | null {
  const vars: Record<string, string> = {};
  for (const [slot, value] of Object.entries(groups ?? {})) {
    const word = shownSlot(slot, value, t, locale);
    if (word === null) return null;
    vars[slot] = word;
  }
  const words = line.shows.map((key) => t(key, vars)).join(" ");
  if (line.into === "{what}") return capital(words);
  return line.into ? t(line.into, { ...vars, what: words }) : words;
}

function phrase(slot: string, value: string, t: LineT, locale: Locale): string | null {
  for (const line of tables().phrases[slot] ?? []) {
    const found = line.re.exec(value);
    if (found) return shown(line, found.groups, t, locale);
  }
  return null;
}

// ---- an enemy's attack (turn-lines-logic.ts attackLine) ----

const ATTACK = new RegExp(`(?<=^|\\s)(${NAME}) attacks (${NAME}) with ((?:[^()\\n:;]|\\([^()\\n]*\\))+?) \\(`, "gu");
// "MISS" and "CRIT" are the words of the notes stored before.
const ROLLED = /^([^:]+?) vs AC (\d+): (HIT|CRIT|MISS|miss)(?: for (.+?))?( \(CRIT\))?$/;

type Read = { words: string; end: number };
// What reads a line of another table's, as line-readers.ts hands it over.
type Rest = (raw: string) => string;

// The index past the bracket that closes the one opened just before `from`.
function closes(raw: string, from: number): number {
  for (let at = from, depth = 1; at < raw.length; at += 1) {
    if (raw[at] === "(") depth += 1;
    if (raw[at] === ")" && (depth -= 1) === 0) return at + 1;
  }
  return -1;
}

const attackName = (value: string, t: LineT, locale: Locale) =>
  STAND_INS.has(value) ? t(value) : value.split(", ").map((name) => fromTables(name, locale, ["actions", "items"])).join(", ");

function rolledWords(swing: string, t: LineT): Record<string, string> | null {
  const [, roll, ac, outcome, dmg, crit] = ROLLED.exec(swing) ?? [];
  if (!roll) return null;
  return { roll, ac, outcome: t(crit ? "CRIT" : outcome.toUpperCase()), ...(dmg ? { dmg } : {}) };
}

function swingWords(swing: string, t: LineT, locale: Locale): string | null {
  const rolled = rolledWords(swing, t);
  if (rolled) return rolled.dmg ? t("{roll} vs AC {ac}: {outcome} for {dmg}", rolled) : t("{roll} vs AC {ac}: {outcome}", rolled);
  const duplicate = /^([^:]+): strikes a duplicate$/.exec(swing);
  if (duplicate) return t("{roll}: strikes a duplicate", { roll: duplicate[1] });
  const skipped = /^([^:]+?) not made: ([^]+)$/.exec(swing);
  if (skipped) return t("{weapon} not made: {why}", { weapon: attackName(skipped[1], t, locale), why: phrase("swing", skipped[2], t, locale) ?? skipped[2] });
  const missed = /^([^:]+?): ([^]+)$/.exec(swing);
  const why = missed && phrase("swing", missed[2], t, locale);
  return missed && why ? t("{weapon}: {why}", { weapon: attackName(missed[1], t, locale), why }) : null;
}

function attackAt(raw: string, found: RegExpExecArray, t: LineT, locale: Locale): Read | null {
  const from = found.index + found[0].length;
  const end = closes(raw, from);
  if (end < 0 || raw[end] !== "." || !/^(?:\s|$)/.test(raw.slice(end + 1))) return null;
  const swings = raw.slice(from, end - 1).split("; ");
  const who = (name: string) => (STAND_INS.has(name) ? t(name) : name);
  const vars = { enemy: who(found[1]), target: who(found[2]), weapon: attackName(found[3], t, locale) };
  const rolled = swings.length === 1 ? rolledWords(swings[0], t) : null;
  let words: string;
  if (rolled) {
    words = rolled.dmg
      ? t("{enemy} attacks {target} with {weapon} ({roll} vs AC {ac}: {outcome} for {dmg}).", { ...vars, ...rolled })
      : t("{enemy} attacks {target} with {weapon} ({roll} vs AC {ac}: {outcome}).", { ...vars, ...rolled });
  } else {
    const each = swings.map((swing) => swingWords(swing, t, locale));
    if (each.includes(null)) return null;
    words = t("{enemy} attacks {target} with {weapon} ({swings}).", { ...vars, swings: apart(each as string[], t) });
  }
  for (const [fate, key] of [[" dies!", "{target} dies!"], [" falls!", "{target} falls!"]]) {
    const tail = ` ${found[2]}${fate}`;
    if (raw.startsWith(tail, end + 1)) return { words: `${words} ${t(key, { target: vars.target })}`, end: end + 1 + tail.length };
  }
  return { words, end: end + 1 };
}

// ---- a character's opportunity attack on an enemy (opportunity-strike.ts) ----

const CAUGHT = new RegExp(`(?<=^|\\s)(${NAME}) catches (${NAME}) with an opportunity attack as it breaks away: (a critical hit, )?(\\d+) damage(?= \\(|\\.)`, "gu");
const NOW = /^ It is now (healthy|wounded|bloodied|near death|dead)\.(?=\s|$)/;

function caughtAt(raw: string, found: RegExpExecArray, t: LineT, locale: Locale): Read | null {
  const [whole, name, target, crit, damage] = found;
  let end = found.index + whole.length;
  let notes = "";
  if (raw[end] === " ") {
    const from = end + 2;
    end = closes(raw, from);
    if (end < 0) return null;
    notes = blowNotes(raw.slice(from, end - 1), t, locale);
  }
  if (raw[end] !== ".") return null;
  end += 1;
  const drops = ` ${target} drops.`;
  const now = NOW.exec(raw.slice(end));
  if (!now && !raw.startsWith(drops, end)) return null;
  const vars = { name, target, damage, notes };
  const blow = crit
    ? notes
      ? t("{name} catches {target} with an opportunity attack as it breaks away: a critical hit, {damage} damage ({notes}).", vars)
      : t("{name} catches {target} with an opportunity attack as it breaks away: a critical hit, {damage} damage.", vars)
    : notes
      ? t("{name} catches {target} with an opportunity attack as it breaks away: {damage} damage ({notes}).", vars)
      : t("{name} catches {target} with an opportunity attack as it breaks away: {damage} damage.", vars);
  const left = now ? t("It is now {state}.", { state: healthStateLabel(t, now[1] as HealthState) }) : t("{name} drops.", { name: target });
  return { words: `${blow} ${left}`, end: end + (now ? now[0] : drops).length };
}

// The blows are read by hand: their brackets hold a list.
const BLOWS: readonly { re: RegExp; read: (raw: string, found: RegExpExecArray, t: LineT, locale: Locale) => Read | null }[] = [
  { re: ATTACK, read: attackAt },
  { re: CAUGHT, read: caughtAt },
];

// ---- a note ----

// The sentence of `lines` (or the blow) that opens at `at`.
function readAt(raw: string, at: number, lines: readonly Sentence[], t: LineT, locale: Locale): Read | null {
  for (const { re, read } of BLOWS) {
    re.lastIndex = at;
    const found = re.exec(raw);
    const blow = found?.index === at ? read(raw, found, t, locale) : null;
    if (blow) return blow;
  }
  for (const line of lines) {
    line.re.lastIndex = at;
    const found = line.re.exec(raw);
    if (found?.index !== at) continue;
    const end = line.re.lastIndex;
    const words = shown(line, found.groups, t, locale);
    if (words !== null) return { words, end };
  }
  return null;
}

const gapAt = (raw: string, at: number) => /^\s*/.exec(raw.slice(at))![0];

// Every sentence of the note is one of `lines`, or null.
function allOf(raw: string, lines: readonly Sentence[], t: LineT, locale: Locale): string | null {
  let said = "";
  for (let at = 0; at < raw.length; ) {
    const next = readAt(raw, at, lines, t, locale);
    if (!next) return null;
    const gap = gapAt(raw, next.end);
    said += next.words + gap;
    at = next.end + gap.length;
  }
  return said;
}

// Where a sentence may end: not after "St." or "J.", which open a name.
const STOPS = /(?<!(?<!\p{L})\p{Lu}\p{L}?)[.!](?=\s|$)/gu;
// The longest line another table reads as one runs over this many stops.
const MOST_SENTENCES = 3;

// The sentence at `at` as another table reads it, tried alone, then with the
// ones after it, since some lines are several sentences long.
function restAt(raw: string, at: number, rest: Rest): Read | null {
  let first: Read | null = null;
  STOPS.lastIndex = at;
  for (let count = 0; count < MOST_SENTENCES && STOPS.exec(raw); count += 1) {
    const end = STOPS.lastIndex;
    const text = raw.slice(at, end);
    first ??= { words: text, end };
    // The whole note is what is being read already.
    if (text === raw) break;
    const words = rest(text);
    if (words !== text) return { words, end };
    STOPS.lastIndex = end;
  }
  return first;
}

// The lines a turn played by the server joins with a space (delegate.ts,
// encounter-tools.ts), each read by the table that knows it. What stands in
// brackets after one is the model's reason and stays as written.
function lineByLine(raw: string, t: LineT, locale: Locale, rest: Rest): string {
  let said = "";
  for (let at = 0; at < raw.length; ) {
    let next: Read | null;
    if (raw[at] === "(") {
      const end = closes(raw, at + 1);
      next = end < 0 ? null : { words: raw.slice(at, end), end };
    } else {
      next = readAt(raw, at, tables().all, t, locale) ?? restAt(raw, at, rest);
    }
    if (!next) return said + raw.slice(at);
    const gap = gapAt(raw, next.end);
    said += next.words + gap;
    at = next.end + gap.length;
  }
  return said;
}

const MONSTERS_ACT = "The monsters act: ";
const LEADS = ["Skipped enemy turns resolve automatically:", "Legendary action:"];
const GATHERED = /^Gathered from the field after the fight: ([^\n]+)\.$/;
// An opportunity attack, and what followed it: the board's own table reads the
// blow (move-note-words.ts), not the "Mira is prone." after it.
const OPPORTUNITY = new RegExp(`^${NAME}(?:'s player did not answer in time, so the opportunity attack was taken\\. | takes an opportunity attack as )`, "u");

function gatheredWords(raw: string, t: LineT, locale: Locale): string | null {
  const rows = GATHERED.exec(raw)?.[1].split("; ").map((row) => phrase("gathered", row, t, locale));
  return rows && !rows.includes(null) ? t("Gathered from the field after the fight: {rows}.", { rows: apart(rows as string[], t) }) : null;
}

export function tableNoteLine(t: LineT, raw: string, rest: Rest): string | null {
  const locale = t.locale ?? "en";
  if (locale === "en" || !raw) return null;
  if (raw.startsWith(MONSTERS_ACT)) return t("The monsters act: {text}", { text: lineByLine(raw.slice(MONSTERS_ACT.length), t, locale, rest) });
  for (const lead of LEADS) {
    if (raw.startsWith(`${lead} `)) return `${t(lead)} ${lineByLine(raw.slice(lead.length + 1), t, locale, rest)}`;
  }
  if (readAt(raw, 0, tables().test.slice(0, TEST_OPENS.length), t, locale)) return allOf(raw, tables().test, t, locale);
  const own = allOf(raw, tables().all, t, locale) ?? gatheredWords(raw, t, locale);
  if (own !== null) return own;
  for (const line of tables().whole) {
    const { tail, ...groups } = line.re.exec(raw)?.groups ?? {};
    const words = Object.keys(groups).length ? shown(line, groups, t, locale) : null;
    if (words !== null) return tail ? `${words} ${tail}` : words;
  }
  // A character's blow too, wherever it stands: read here, its brackets are
  // out of reach of the rules that translate a piece of a sentence.
  if (OPPORTUNITY.test(raw) || raw.search(CAUGHT) >= 0) {
    const read = lineByLine(raw, t, locale, rest);
    if (read !== raw) return read;
  }
  return null;
}

// What stands between quotation marks is a person's and is never read.
export function tableNoteClauses(t: LineT, raw: string): string {
  const locale = t.locale ?? "en";
  if (locale === "en" || !raw) return raw;
  return raw
    .split(/(“[^”]*”|«[^»]*»)/)
    .map((part, index) => {
      if (index % 2) return part;
      let out = part;
      for (const { re, read } of BLOWS) {
        const from = out;
        let at = 0;
        out = "";
        re.lastIndex = 0;
        for (let found = re.exec(from); found; found = re.exec(from)) {
          const blow = read(from, found, t, locale);
          if (!blow) continue;
          out += from.slice(at, found.index) + blow.words;
          at = re.lastIndex = blow.end;
        }
        out += from.slice(at);
      }
      for (const line of tables().sure) {
        out = out.replace(line.re, (...m) => shown(line, m.at(-1) as Record<string, string>, t, locale) ?? m[0]);
      }
      return out;
    })
    .join("");
}
