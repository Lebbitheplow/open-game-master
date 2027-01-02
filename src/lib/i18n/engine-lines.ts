// The board's and the world's refusals in the reader's language (issue
// #1499). The engine writes them in English where they are made: the model
// reads the same words when it asks for the same thing, and the tables in
// src/lib hold no reader to ask. So they stay English there, and a route
// reads them here on their way to a person, as it reads a cast's
// (src/lib/battlemap/cast-refusal-words.ts).
//
// A line is the engine's sentence with its names as {slots}. Most are also
// the sentence shown. One worded for the model, or whose name would sit badly
// inside another language's grammar, names the sentence shown instead
// (`shows`). A sentence this file does not know keeps the engine's English.
//
// scripts/test-engine-lines.mjs reads the engine's files and fails when one of
// their refusals is missing here or in a catalog. Pure and database-free.
import { conditionWord } from "@/lib/battlemap/hand-display";
import { formatNumber } from "@/lib/i18n/distance";
import { contentName } from "@/lib/content/names";
import { compileLine, readLine, type CompiledLine, type EngineLine } from "@/lib/i18n/line-patterns";
import type { Locale, TranslateVars } from "@/lib/i18n/translate";

type T = ((english: string, vars?: TranslateVars) => string) & { locale: Locale };

// Whether the character may act at all (can-act.ts), and whose hands they are
// in (character-seat.ts, companion-command.ts).
const MAY_ACT: EngineLine[] = [
  "{name} is dead and cannot {what}. Only magic that raises the dead brings them back.",
  "{name} is at 0 HP and cannot {what}. They act again once they are healed above 0.",
  "{name} is {condition} and cannot {what} until the condition ends.",
  "{name} is {held} and cannot {what} while it lasts.",
  "{name} is surprised and has no reaction until their first turn has passed.",
  {
    says: "{name} is surprised: Feral Instinct lets them act this turn only if they enter their rage before anything else (use_resource rage). They cannot {what} first.",
    shows: "{name} is surprised: Feral Instinct lets them act this turn only if they enter their rage before anything else. They cannot {what} first.",
  },
  "{name} is surprised and cannot {what} in the first round. They act from round 2.",
  "Initiative is still being rolled, so {name} cannot {what} yet. Roll initiative for every character first.",
  "It is {who}'s turn, not {name}'s. Off their own turn a character can only use their reaction. What they declared waits for their turn.",
  "{name} is in another player's hands for now. Take them back in the Party tab to play them yourself.",
  {
    says: "{name} is dominated: the GM plays {name} until the charm ends. Use OOC for table talk.",
    shows: ["{name} is dominated: the GM plays {name} until the charm ends.", "Use OOC for table talk."],
  },
];

// A turn that has not begun, or is ending (held-turn.ts heldTurnLine,
// turn-hold.ts), and a readied move released off the turn (readied-release.ts:
// the board only ever releases a move, so its words are written out).
const TURNS: EngineLine[] = [
  "{who} takes its turn before {name}'s: {name} moves once their turn begins.",
  "{who} take their turns before {name}'s: {name} moves once their turn begins.",
  "The enemies before {name} are taking their turns; {name} moves once the GM hands the turn on.",
  "{who} takes its turn before {name}'s: {name} acts once their turn begins.",
  "{who} take their turns before {name}'s: {name} acts once their turn begins.",
  "The enemies before {name} are taking their turns; {name} acts once the GM hands the turn on.",
  "The turn is ending: it passes once {watcher} has answered the roll it brings, in a moment.",
  {
    says: "It is not {name}'s turn, and what they readied is {readied} ({trigger}), not a move (up to their speed): a readied action is released only as the action that was readied (SRD 5.1, Ready). Nothing was spent. {tool} releases it; unreleased, it is lost when their turn starts.",
    shows: "It is not {name}'s turn, and they readied no move. What they readied: {readied} ({trigger}). It is lost if it is not used before their turn starts. Nothing was spent.",
  },
  {
    says: "{name} is {condition} and cannot take reactions, so the readied a move (up to their speed) cannot be released. Nothing was spent.",
    shows: "{name} is {condition} and cannot take reactions, so their readied move cannot be made. Nothing was spent.",
  },
  {
    says: "{name} has already used their reaction, so the readied a move (up to their speed) cannot be released; it is lost when their turn starts. Nothing was spent.",
    shows: "{name} has already used their reaction, so their readied move cannot be made; it is lost when their turn starts. Nothing was spent.",
  },
];

// A walk or a jump on the board (the move route, token-rules.ts,
// mt-species-board.ts, jump-move.ts, srd/jump.ts, swallow.ts). A second
// distance the engine writes without its unit gets one in the sentence shown,
// or a reader of metres would be told feet (distance.ts reads the unit).
const WALKS: EngineLine[] = [
  "You cannot move while exhaustion level {level} holds you (speed 0).",
  "You cannot move while a condition holds you (speed 0).",
  "You cannot move while {conditions} holds you (speed 0).",
  {
    says: "Moving carefully at half speed doubles every square: that move costs {feet} feet and {left} are left this turn.",
    shows: "Moving carefully at half speed doubles every square: that move costs {feet} feet and {left} feet are left this turn.",
  },
  {
    says: "Dragging a grappled creature halves {name}'s speed: that move costs {feet} feet and {left} are left this turn.",
    shows: "Dragging a grappled creature halves {name}'s speed: that move costs {feet} feet and {left} feet are left this turn.",
  },
  {
    says: "{name} rides {mount}, an independent mount: it moves on its own turn, as the GM plays it, and carries {name} with it. On their own turn {name} acts, or gets down (dismount), and does not move the pair.",
    shows: "{name} rides {mount}, an independent mount: it moves on its own turn, as the GM plays it, and carries {name} with it. On their own turn {name} acts, or gets down, and does not move the pair.",
  },
  "Aggressive carries {name} only toward a hostile creature they can see: past their own {feet} feet of movement, every step must close on one. Move toward a foe, or stop within your own movement.",
  "Aggressive carries {name} only toward a hostile creature they can see, and they see none: only their own {feet} feet of movement is left to walk.",
  // A character of the other side held in Compelled Duel (compelled-duel.ts).
  {
    says: "{name} is held in a duel by {caster} (WIS save {total} vs DC {dc}) and cannot move more than {feet} feet from {caster} this turn; ({x},{y}) is farther. Move within {feet} feet, or stay. Nothing was moved.",
    shows: "{name} is held in a duel by {caster} (Wisdom save {total}, DC {dc}) and cannot move more than {feet} feet from {caster} this turn. Move within {feet} feet, or stay.",
  },
  {
    says: "{name} is held in a duel by {caster} and cannot move more than {feet} feet from {caster} this turn; ({x},{y}) is farther. Move within {feet} feet, or stay. Nothing was moved.",
    shows: "{name} is held in a duel by {caster} and cannot move more than {feet} feet from {caster} this turn. Move within {feet} feet, or stay.",
  },
  "{name} is prone and cannot jump from the ground; they stand up first (half their speed).",
  "Mirthful Leaps rolled {rolled}: {name}'s jump covers {feet} feet, not a whole square. They stay where they are.",
  "{name} leaps into something unseen at ({x},{y}) and cannot jump that way.",
  "A jump has to go somewhere.",
  {
    says: "{name} can long jump {feet} feet with a running start, not {wanted}. The GM may call for a Strength (Athletics) check to jump farther.",
    shows: "{name} can long jump {feet} feet with a running start, not {wanted} feet. The GM may call for a Strength (Athletics) check to jump farther.",
  },
  {
    says: "{name} can long jump {feet} feet from a standing start (a 10-foot run first doubles it), not {wanted}. The GM may call for a Strength (Athletics) check to jump farther.",
    shows: "{name} can long jump {feet} feet from a standing start (a 10-foot run first doubles it), not {wanted} feet. The GM may call for a Strength (Athletics) check to jump farther.",
  },
  "Each foot of a jump costs a foot of movement: {feet} feet is more than {name} has left this turn.",
  "A wall stands in the way at ({x},{y}); nobody jumps through it.",
  "Clearing the low wall at ({x},{y}) takes a jump of at least {feet} feet.",
  "Someone stands at ({x},{y}), in the way of the jump.",
  "Nobody can land at ({x},{y}).",
  {
    says: "{name} is swallowed inside {swallower}, restrained there: no walking. Once it dies, {feet} feet of movement climbs out of its corpse.",
    shows: ["{name} is swallowed inside {swallower}, restrained there: no walking.", "Once it dies, {feet} feet of movement climbs out of its corpse."],
  },
  {
    says: "{name} is swallowed inside {swallower}, restrained there: no walking. {damage} damage dealt it from inside in one turn makes it save or regurgitate them, and once it dies, {feet} feet of movement climbs out of its corpse.",
    shows: [
      "{name} is swallowed inside {swallower}, restrained there: no walking.",
      "{damage} damage dealt it from inside in one turn makes it save or regurgitate them.",
      "Once it dies, {feet} feet of movement climbs out of its corpse.",
    ],
  },
  {
    says: "{name} needs {feet} feet of movement to climb out of {swallower}'s corpse and has {left} left this turn.",
    shows: "{name} needs {feet} feet of movement to climb out of {swallower}'s corpse and has {left} feet left this turn.",
  },
];

// The character's own pet sent to a square (pet-walk.ts movePet).
const PETS: EngineLine[] = [
  "({x},{y}) is occupied by another combatant.",
  "No path to ({x},{y}); walls block the way.",
  {
    says: "{pet} moves on {name}'s turn. Pass forced:true only when something pushes, drags or carries it. Nothing was moved.",
    shows: "{pet} moves on {name}'s turn. Nothing was moved.",
  },
  "{pet} cannot move: it is down.",
  "{pet} cannot move: it is {conditions}.",
  {
    says: "{pet} has {feet} feet of movement left this turn, and cannot get nearer to ({x},{y}). Still at {where}",
    shows: "{pet} has {feet} feet of movement left this turn, and cannot get nearer to ({x},{y}).",
  },
];

// A companion that refuses its commander's order (party-conduct-logic.ts
// riskyOrderRefusal): how it stands with them is a sentence of its own.
const ORDERS: EngineLine[] = [
  ["is wary of them", "{companion} is wary of {commander}."],
  ["dislikes them", "{companion} dislikes {commander}."],
  ["is hostile to them", "{companion} is hostile to {commander}."],
].flatMap(([standing, shown]) => [
  {
    says: `{companion} will not walk out of {foes}'s reach on {commander}'s word: {companion} ${standing}. Take a path that leaves no foe's reach, or Disengage first. Nothing moved.`,
    shows: ["{companion} will not walk out of {foes}'s reach on {commander}'s word.", shown, "Take a path that leaves no foe's reach, or Disengage first. Nothing moved."],
  },
  {
    says: `{companion} will not walk into the {areas} on {commander}'s word: {companion} ${standing}. Take a path around it. Nothing moved.`,
    shows: ["{companion} will not walk into the {areas} on {commander}'s word.", shown, "Take a path around it. Nothing moved."],
  },
]);

// Levers, traps and the rest that moves (moving-parts-worked.ts,
// moving-parts-run.ts, moving-parts-plan.ts, moving-parts-fight.ts).
const PARTS: EngineLine[] = [
  "There is nothing like that on the board.",
  { says: "{name} has to stand beside {part} to work it.", shows: "{part}: {name} has to stand beside it to work it." },
  "{part} does not move.",
  { says: "Working {part} happens on {name}'s own turn.", shows: "{part}: {name} works it on their own turn." },
  {
    says: "{name}'s free object interaction this turn already went on {used}, and working {part} would be a second: that takes the Use an Object action, which {name} has already spent. It can wait for their next turn.",
    shows: "{part}: {name} has already used this turn's free object interaction and their action. It can wait for their next turn.",
  },
  {
    says: "{who} acts before {name}: play its turn (enemy_attack / take_action with its enemyId) first, then resolve {name}'s action. Nothing was spent.",
    shows: "{who}: their turn comes first, then {name}'s. Nothing was spent.",
  },
  {
    says: "{who} act before {name}: play their turns (enemy_attack / take_action with each one's enemyId) first, then resolve {name}'s action. Nothing was spent.",
    shows: "{who}: their turn comes first, then {name}'s. Nothing was spent.",
  },
  "{name}'s turn is ending: it passes once {watcher} has answered the roll it brings. Nothing was spent.",
  "It has nothing left to change.",
  "That part is not on this board.",
  "{part} has gone off already. Put it back first.",
  "{part} is as it was drawn: there is nothing to put back.",
  "No trap is named \"{name}\".",
  "The party cannot leave for another map in the middle of a fight.",
  "The map it leads to is not in this library any more.",
  "It would travel off the edge of the map.",
  "The turning block does not fit on the map.",
  "Someone is down in the opening.",
  "There is no open ground left for someone standing there.",
  "No fight could be started here.",
  "The fight began without a board.",
];

// The GM's map studio and map library (map-studio.ts, map-library.ts, and the
// painter, the lights, the doors and the importers under battlemap/).
const MAPS: EngineLine[] = [
  "There is no scene on the table.",
  "There is no board to put a map on. Open a scene or start a fight first.",
  "This encounter has no battle map.",
  "There is no board to paint on.",
  "Nothing was painted.",
  "There is no board to put a picture under.",
  "There are no characters to put on a map yet.",
  "A scene is already on the table. Close it before opening another.",
  "A fight is running; end it before opening a scene.",
  "There is no board on the table.",
  "There is no board to edit.",
  "That tile is off the map.",
  "Only a door can be locked or hidden. Paint a door there first.",
  "A light needs somewhere to burn; that tile is wall.",
  "That is already {max} lights; take one away first.",
  "That terrain does not match this map's size.",
  "\"{char}\" is not a tile this map can hold.",
  "That map's terrain does not match its size.",
  "That is more than {limit} strokes at once; paint in passes.",
  "\"{brush}\" is not a brush.",
  "Someone is standing there; a chasm cannot open under them from the painter (a fight's ground change can drop them).",
  "Someone is standing there; a wall cannot be painted over them.",
  "That would wall a combatant off from the rest of the field.",
  "That would seal a combatant in on every side.",
  "Give the map a name you will recognise in three weeks.",
  "That map is not in this library.",
  "There is nothing on the table to save.",
  "That file has no map size, so it is not a Universal VTT export.",
  "That map is {width} by {height} tiles. This engine runs maps between {min} and {max} tiles a side.",
  "That file has {count} wall points. This import reads up to {max}.",
  "That file has walls millions of tiles away from its map, so it is not a drawing this import can read.",
  "That file has far more wall geometry than a map this size can hold.",
  "That map has no wall geometry, so there would be nothing to stop anyone.",
  "Nothing in that map is standable once its walls are laid down.",
  "That file has no rooms in it, so it is not a One Page Dungeon export.",
  "That dungeon is {width} by {height} tiles, too small to stand in.",
  "That dungeon is {width} by {height} tiles. This engine runs maps up to {max} tiles a side.",
];

// The GM's correction of an enemy's hit points (catalog-enemy-hp.ts).
const ENEMY_HP: EngineLine[] = [
  "{name} is {status}; only a creature still in the fight can have its hit points corrected.",
  "Hit points are corrected to 1 or more; dropping {name} to 0 goes through Damage an enemy, so the engine decides what the fall means.",
  "{name} has {most} hit points at most.",
];

// The world and its entries (world-forge.ts, lore-god.ts, world-ai.ts,
// world-paint-jobs.ts, play-fields.ts, locations.ts, npcs/forge.ts,
// world-lore-logic.ts, place-changes.ts).
const WORLD: EngineLine[] = [
  "No such entry.",
  "No such entry in this world.",
  "No such entry in this workshop.",
  "{name} is filed under {type}. Only an entry about a god becomes one.",
  "A god's name holds 80 characters. Shorten this entry's name first.",
  "An older text from an import is kept beside this entry. Open Edit and choose between the two first.",
  "An import's version of some of this entry is still waiting for your choice. Settle it first.",
  "Factions already has a god called {name}. Join the two instead of making another.",
  "That god is not in Factions any more. Look again before making this one.",
  "Together their text is longer than one entry holds. Shorten {name} first.",
  "The type {type} has no room for another field. Remove one it does not need first.",
  "Together they have more than {max} other names. Remove some first.",
  "Together they have more than {max} tags. Remove some first.",
  "The model could not be reached.",
  "The model returned nothing usable.",
  "The model found nothing it could turn into entries.",
  "Answer a question first, so there is something to forge.",
  "This server has no image backend set up, so nothing was painted. An admin can choose one in Admin > Image generation. Until then, Edit takes an uploaded picture.",
  "An entry needs a name.",
  "The Cast already has someone called {name}.",
  "There is already a place called {name}.",
  "That place could not be made.",
  "An NPC needs a name before anything else about them matters.",
  "Someone at the table worships {name}. Change their patron before it stops being a god.",
  "Only a place has battle maps and encounters.",
  "That stat block is not one this table can use.",
  "That item is not one this table can use.",
  "That battle map is not one of this table's prepared maps.",
  "That encounter is not one of this table's prepared encounters.",
  "The entry went missing.",
  "Only a place is part of a bigger place.",
  "That place is not in this world any more.",
  "That faction is not in this world any more.",
  "Only a Cast member has a faction and a home in play.",
  "That is not one of their \"member of\" links to a faction.",
  "That is not one of this place's \"located in\" links to a place.",
  "That is not one of their links to a place they live.",
  "That link is a false belief, so play does not take it.",
  "That link is a hidden truth. Say to use the truth in play to apply it.",
  "That place is not in this campaign.",
  "Whoever did it is not a character of this campaign. Pick again.",
  "There is no place called {name} yet.",
  "A place cannot be part of itself.",
  "{parent} is already part of {place}.",
  "{parent} lies in another realm than {place}.",
  "This world has no lore type to file it under. Add one in Types.",
  "No such place in this world.",
  "A place links to {max} records at most. Unlink one first.",
  "{who} changed {fields} while you were editing. Nothing was saved yet; your draft is kept.",
  "Nothing from an import is kept beside that.",
  "The import's version is already in use.",
  "Your version is already in use.",
  "No such secret in this world.",
  "The party has already been told this one.",
  "Pick characters of this party.",
  "Nobody has been told this one yet. Reveal it first.",
  "No such picture for this entry.",
  "That picture is still waiting for the queue.",
  "That picture is being painted and cannot be stopped now.",
  "That picture is waiting for you to accept or reject it.",
  "That picture failed.",
  "That picture was cancelled.",
  "That picture was already accepted.",
  "That picture was already rejected.",
  "The server restarted before this picture was painted. Nothing was changed; Retry paints it again.",
  "The image backend did not paint it: {reason}",
  "That entry is gone.",
  "This entry's picture was changed after this one was asked for. Accept it anyway to replace the newer picture.",
  "That picture is not one this entry had.",
  "This entry is {length} characters; the limit is {max}. The last {over} would be lost: \"{lost}\".",
];

export const ENGINE_LINES: readonly EngineLine[] = [...MAY_ACT, ...TURNS, ...WALKS, ...PETS, ...ORDERS, ...PARTS, ...MAPS, ...ENEMY_HP, ...WORLD];

// The slots the engine fills with a count, so no words are read as one.
export const SLOT_SHAPES: Readonly<Record<string, string>> = Object.fromEntries(
  ["feet", "left", "wanted", "rolled", "level", "damage", "x", "y"].map((slot) => [slot, "\\d+"]),
);

let compiled: CompiledLine[] | null = null;

// Names the engine stands in for one it will not say, and the words can-act
// puts after "cannot": phrases with a key of their own, never someone's name.
const PHRASES = new Set(["the lever", "the way through", "the mechanism", "the watcher", "Someone else", "someone else", "act", "move", "attack", "take an action", "take a bonus action", "take a reaction", "cast a spell", "dead", "fled", "unconscious"]);

// A spell's area on the board, or a bag of caltrops poured out.
function areaName(name: string, locale: Locale): string {
  const spell = contentName("spells", name, locale);
  return spell === name ? contentName("items", name, locale) : spell;
}

// The slots that hold a game word or a list of names, each read its own way.
const SLOT_WORDS: Readonly<Record<string, (value: string, t: T) => string>> = {
  condition: (value, t) => conditionWord(value, t, t.locale),
  held: (value, t) => conditionWord(value, t, t.locale),
  conditions: (value, t) => value.split(", ").map((word) => conditionWord(word, t, t.locale)).join(", "),
  // readied-kinds.ts READIED_WORDS, each a catalog key.
  readied: (value, t) => t(value),
  foes: (value, t) => value.split(" and ").reduce((first, second) => t("{first} and {second}", { first, second })),
  areas: (value, t) => value.split(" and the ").map((name) => areaName(name, t.locale)).reduce((first, second) => t("{first} and {second}", { first, second })),
};

function shownSlot(slot: string, value: string, t: T): string {
  const read = SLOT_WORDS[slot];
  if (read) return read(value, t);
  // The names of an entry's fields; one an author named has no key and stays.
  // "Type" alone is the tutorial's verb in the catalogs.
  if (slot === "fields") return value.split(", ").map((field) => t(field === "Type" ? "Kind" : field)).join(", ");
  // Two creatures or more are listed with the engine's "and".
  const listed = slot === "who" ? /^(.+) and (.+?)$/u.exec(value) : null;
  if (listed) return t("{first} and {second}", { first: listed[1], second: listed[2] });
  if (/^\d{1,3}(,\d{3})+$/.test(value)) return formatNumber(t.locale, Number(value.replaceAll(",", "")));
  // The part leads its sentence, so "The lever" and "the lever" are one phrase.
  const phrase = slot === "part" ? value.replace(/^The /, "the ") : value;
  const words = PHRASES.has(phrase) ? t(phrase) : value;
  return slot === "part" ? `${words.charAt(0).toLocaleUpperCase(t.locale)}${words.slice(1)}` : words;
}

// An engine refusal as the reader reads it; any other text unchanged.
export function engineLine(text: string, t: T): string {
  if (!text || t.locale === "en") return text;
  compiled ??= ENGINE_LINES.map((line) => compileLine(line, SLOT_SHAPES));
  return readLine(compiled, text, t, (slot, value) => shownSlot(slot, value, t)) ?? text;
}
