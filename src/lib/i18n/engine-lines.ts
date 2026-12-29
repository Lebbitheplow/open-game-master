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
import type { Locale, TranslateVars } from "@/lib/i18n/translate";

type T = ((english: string, vars?: TranslateVars) => string) & { locale: Locale };

export type EngineLine = string | { says: string; shows: string | readonly string[] };

// Whether the character may act at all (can-act.ts), and whose hands they are
// in (character-seat.ts, companion-command.ts).
const MAY_ACT: EngineLine[] = [
  "{name} is dead and cannot {what}. Only magic that raises the dead brings them back.",
  "{name} is at 0 HP and cannot {what}. They act again once they are healed above 0.",
  "{name} is {condition} and cannot {what} until the condition ends.",
  "{name} is {held} and cannot {what} while it lasts.",
  "{name} is surprised and cannot {what} in the first round. They act from round 2.",
  "Initiative is still being rolled, so {name} cannot {what} yet. Roll initiative for every character first.",
  "{name} is in another player's hands for now. Take them back in the Party tab to play them yourself.",
  {
    says: "{name} is dominated: the GM plays {name} until the charm ends. Use OOC for table talk.",
    shows: ["{name} is dominated: the GM plays {name} until the charm ends.", "Use OOC for table talk."],
  },
];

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
  "The walls in that file do not enclose anything, so every tile reads as open air. Import the picture as a backdrop and paint the walls onto it.",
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
// world-lore-logic.ts).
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

export const ENGINE_LINES: readonly EngineLine[] = [...MAY_ACT, ...PARTS, ...MAPS, ...ENEMY_HP, ...WORLD];

type Compiled = { re: RegExp; shows: readonly string[] };

// The engine's sentence as a pattern: each slot takes the shortest run that
// fits, and a slot named twice has to hold the same words both times.
function compile(line: EngineLine): Compiled {
  const { says, shows } = typeof line === "string" ? { says: line, shows: line } : line;
  const seen = new Set<string>();
  const source = says
    .split(/(\{\w+\})/)
    .map((piece) => {
      const slot = /^\{(\w+)\}$/.exec(piece)?.[1];
      if (!slot) return piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (seen.has(slot)) return `\\k<${slot}>`;
      seen.add(slot);
      return `(?<${slot}>.+?)`;
    })
    .join("");
  return { re: new RegExp(`^${source}$`, "su"), shows: typeof shows === "string" ? [shows] : shows };
}

let compiled: Compiled[] | null = null;

// Names the engine stands in for one it will not say, and the words can-act
// puts after "cannot": phrases with a key of their own, never someone's name.
const PHRASES = new Set(["the lever", "the way through", "the mechanism", "the watcher", "Someone else", "act", "move", "attack", "take an action", "take a bonus action", "take a reaction", "cast a spell", "dead", "fled", "unconscious"]);

function shownSlot(slot: string, value: string, t: T): string {
  if (slot === "condition") return conditionWord(value, t, t.locale);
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
  compiled ??= ENGINE_LINES.map(compile);
  for (const { re, shows } of compiled) {
    const found = re.exec(text);
    if (!found) continue;
    const vars = Object.fromEntries(Object.entries(found.groups ?? {}).map(([slot, value]) => [slot, shownSlot(slot, value, t)]));
    return shows.map((key) => t(key, vars)).join(" ");
  }
  return text;
}
