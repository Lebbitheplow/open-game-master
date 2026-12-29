// The board half of the combat catalog: pets, tokens on the map, legendary
// creatures and their lairs. Split out of catalog-combat.ts to keep each
// file readable; catalog-combat.ts spreads these into COMBAT_ADJUDICATIONS,
// so every caller still finds one combat list.
import { CHARGED_RUN, type CatalogEntry } from "@/lib/dm/catalog-types";
import { REASON_FIELD as REASON } from "@/lib/dm/catalog-vocab";

export const BOARD_ADJUDICATIONS: CatalogEntry[] = [
  // The AI GM's hand on what the players see of the board (board-secrets.ts).
  // A person has the token HUD, the fight tracker and the map studio for the
  // same flags; this is the one call that does all three, by name.
  {
    name: "hide_or_reveal",
    label: "Hide or reveal on the map",
    category: "combat",
    summary: "Keeps a creature, a marker or a secret door off the players' map, or shows it to them.",
    // The console's fight is its board; out of one, the map studio and the
    // token's own Hide and Reveal hold the same flags.
    needsEncounter: true,
    fields: [
      {
        name: "target",
        label: "What",
        kind: "text",
        required: true,
        placeholder: "Goblin 2",
        help: "A creature's name as the board shows it, a marker's words, or door. New words with a square below put a new marker there.",
      },
      { name: "hidden", label: "Hide it", kind: "boolean", help: "Off: show it to the players. On: keep it from them." },
      { name: "x", label: "Column", kind: "number", min: 0, max: 200, help: "A door's square, or where a new marker goes, counted from 0 at the left." },
      { name: "y", label: "Row", kind: "number", min: 0, max: 200, help: "Counted from 0 at the top." },
    ],
  },
  // The same hand on the ground itself (shift-ground.ts). A person draws a
  // moving part with its squares in the map panel; this is the quick one.
  {
    name: "shift_ground",
    label: "Change the ground",
    category: "combat",
    summary: "Opens a pit, floods a room, raises a wall or drops a bridge on the map, or works one of its moving parts.",
    needsEncounter: true,
    fields: [
      { name: "part", label: "Moving part", kind: "text", placeholder: "Drawbridge", help: "One already on this map, by its name. Empty: change the squares below." },
      { name: "undo", label: "Put it back", kind: "boolean", help: "With a part named: the way it was before." },
      {
        name: "to",
        label: "Squares become",
        kind: "select",
        options: [
          { value: "pit", label: "A pit" },
          { value: "chasm", label: "A chasm" },
          { value: "water", label: "Water" },
          { value: "wall", label: "Wall" },
          { value: "difficult", label: "Rough ground" },
          { value: "floor", label: "Clear floor" },
        ],
      },
      { name: "x", label: "Column", kind: "number", min: 0, max: 200, help: "One corner of the squares, counted from 0 at the left." },
      { name: "y", label: "Row", kind: "number", min: 0, max: 200, help: "Counted from 0 at the top." },
      { name: "x2", label: "To column", kind: "number", min: 0, max: 200, help: "The opposite corner. Empty: one square." },
      { name: "y2", label: "To row", kind: "number", min: 0, max: 200 },
      { name: "hidden", label: "Only when stepped on", kind: "boolean", help: "The floor looks sound until someone steps there." },
      { name: "name", label: "Called", kind: "text", placeholder: "Rotten floor", help: "What the table reads when it goes." },
    ],
  },
  {
    name: "summon_pet",
    label: "Summon a pet",
    category: "combat",
    summary: "Gives a character the creature a feature grants them, with its own stat block.",
    fields: [
      { name: "characterId", label: "Owner", kind: "character", required: true },
      {
        name: "kind",
        label: "Kind",
        kind: "select",
        required: true,
        options: [
          { value: "familiar", label: "Familiar" },
          { value: "beast_companion", label: "Beast companion" },
          { value: "drake", label: "Drake" },
          { value: "other", label: "A pet the story gave them" },
        ],
      },
      {
        name: "creatureType",
        label: "Familiar's kind",
        kind: "select",
        options: [
          { value: "celestial", label: "Celestial" },
          { value: "fey", label: "Fey" },
          { value: "fiend", label: "Fiend" },
        ],
        onlyWhen: { field: "kind", equals: ["familiar"] },
        host: { feature: "summonPicker" },
        help: "What the familiar is instead of a beast (Find Familiar: the caster's choice). Empty: an imp or quasit is a fiend, a sprite fey, any other celestial.",
      },
      {
        name: "form",
        label: "Creature",
        // Picked from what the engine takes for the kind (issue 685); a story
        // pet not in the list is typed behind "Not in the list".
        kind: "petForm",
        required: true,
        placeholder: "owl",
        help: "A story pet named for an SRD creature or one of this table's monsters takes its stat block; one not in the list takes its hit points and AC below.",
        host: {
          feature: "summonPicker",
          older: { label: "Creature", kind: "text", help: "A story pet named for an SRD creature or one of your workshop monsters takes its stat block." },
        },
      },
      { name: "name", label: "Name", kind: "text", help: "Blank uses the creature's own." },
      {
        name: "essence",
        label: "Draconic Essence",
        kind: "select",
        options: [
          { value: "acid", label: "Acid" },
          { value: "cold", label: "Cold" },
          { value: "fire", label: "Fire" },
          { value: "lightning", label: "Lightning" },
          { value: "poison", label: "Poison" },
        ],
        help: "The damage the drake is immune to; the player picks it at each summon.",
        onlyWhen: { field: "kind", equals: ["drake"] },
      },
      {
        name: "hp",
        label: "Hit points",
        kind: "number",
        min: 1,
        max: 300,
        help: "Only for a creature with no stat block; it cannot attack.",
        onlyWhen: { field: "kind", equals: ["other"] },
      },
      {
        name: "ac",
        label: "Armor Class",
        kind: "number",
        min: 1,
        max: 30,
        help: "Only for a creature with no stat block.",
        onlyWhen: { field: "kind", equals: ["other"] },
      },
      REASON,
    ],
  },
  {
    name: "pet_attack",
    label: "Pet attacks",
    category: "combat",
    summary: "Resolves a pet's attack the same way a player's is resolved.",
    needsEncounter: true,
    fields: [
      { name: "characterId", label: "Owner", kind: "character", required: true },
      { name: "petName", label: "Pet", kind: "text", help: "Empty when they have only one." },
      { name: "targetEnemyId", label: "Target", kind: "enemy", required: true },
      { name: "attack", label: "Attack", kind: "text" },
      CHARGED_RUN,
    ],
  },
  {
    name: "dismiss_pet",
    label: "Dismiss a pet",
    category: "combat",
    summary: "Sends a companion creature away.",
    confirm: { message: "Send the pet away? Its hit points and place on the board are gone with it." },
    fields: [
      { name: "characterId", label: "Owner", kind: "character", required: true },
      { name: "petName", label: "Pet", kind: "text", help: "Empty when they have only one." },
      REASON,
    ],
  },
  {
    name: "move_token",
    label: "Move a token",
    category: "combat",
    summary: "Walks, pushes or teleports a combatant on the map; walls, occupancy and speed still apply to a walk.",
    fields: [
      {
        name: "token",
        label: "Who moves",
        kind: "combatant",
        required: true,
        other: { label: "A piece by name", placeholder: "Goblin 2" },
        help: "An enemy, a character being pushed or carried, or anyone teleported (a piece you placed too).",
      },
      { name: "x", label: "Column", kind: "number", required: true },
      { name: "y", label: "Row", kind: "number", required: true },
      {
        name: "forced",
        label: "Against their will",
        kind: "boolean",
        help: "On for a shove or a drag; players walk their own tokens otherwise.",
      },
      {
        name: "disengage",
        label: "Disengages first",
        kind: "boolean",
        help: "An enemy leaving reach without opportunity attacks: its bonus action with Nimble Escape, its action otherwise.",
      },
      {
        name: "drag",
        label: "Drags who it grapples",
        kind: "boolean",
        help: "An enemy hauls the character it grapples along at half speed; the grapple holds.",
      },
      {
        name: "careful",
        label: "Moves carefully",
        kind: "boolean",
        help: "At half speed, every square costing double: caltrops and ball bearings ask no save.",
      },
      // Teleport a token's fields (issue #471): no path, no movement spent.
      { name: "teleport", label: "Teleports there", kind: "boolean", help: "No path and no movement: Misty Step, a portal, a trap door." },
      { name: "spell", label: "Spell or feature", kind: "text", placeholder: "Misty Step", help: "With a caster below: the server casts it and refuses a jump past its range." },
      { name: "casterCharacterId", label: "Cast by character", kind: "character", help: "Spends their slot and the casting time." },
      { name: "casterEnemyId", label: "Or used by enemy", kind: "enemy" },
      { name: "enemyAbility", label: "Enemy's ability", kind: "text", placeholder: "Fey Step", help: "With an enemy: the teleport on its stat block, when it is no spell." },
      {
        name: "cause",
        label: "Or no spell",
        kind: "select",
        options: [{ value: "hazard", label: "A trap door, a portal or another hazard" }],
      },
      {
        name: "rangeFeet",
        label: "Spell range (feet)",
        kind: "number",
        min: 5,
        max: 1000,
        help: "For a spell the server does not know, so a jump past its range is refused.",
      },
      REASON,
    ],
  },
  {
    name: "legendary_action",
    label: "Legendary action",
    category: "combat",
    summary: "A legendary creature spends legendary actions at the end of someone else's turn. The pool refills on its own turn. Name its target or square here and it is played whole: a refused attack or save gives the action back.",
    needsEncounter: true,
    fields: [
      { name: "enemyId", label: "Creature", kind: "enemy", required: true },
      { name: "action", label: "Action", kind: "text", required: true, placeholder: "Wing Attack" },
      // The one-step play (src/lib/dm/legendary-play.ts, issue 685 audit):
      // what the option needs, filled in, resolves it with the spend.
      { name: "use", label: "Played as", kind: "text", placeholder: "Dreadful Glare", help: "For an option that offers two ways (an attack or an ability): the one it uses." },
      { name: "targetCharacterId", label: "Its target", kind: "combatant", help: "The one creature an attack, a gaze or a shield is aimed at." },
      { name: "characterIds", label: "Players caught", kind: "characters", help: "Everyone a save or a spell reaches." },
      { name: "enemyIds", label: "Enemies caught", kind: "enemies" },
      { name: "x", label: "To column", kind: "number", min: 0, max: 200, help: "Where a move, a flight or a teleport goes." },
      { name: "y", label: "To row", kind: "number", min: 0, max: 200 },
      { name: "spell", label: "Spell", kind: "text", placeholder: "Ray of Frost", help: "A cantrip or a spell from its own list." },
    ],
  },
  {
    name: "declare_intent",
    label: "Declare intent",
    category: "combat",
    summary: "Telegraph what an enemy is about to do; the board shows it over that enemy for the rest of the round.",
    needsEncounter: true,
    fields: [
      { name: "actor", label: "Enemy", kind: "enemy", required: true },
      // The board words the sentence around this by its kind (intent.ts
      // intentSentence), so it is a name, and only a move is a verb.
      { name: "verb", label: "Plan", kind: "text", required: true, placeholder: "Longsword", help: "The name of an attack, spell or ability. A move is written as a verb: Retreat." },
      {
        name: "kind",
        label: "Kind",
        kind: "select",
        options: [
          { value: "melee", label: "A melee attack" },
          { value: "ranged", label: "A ranged attack" },
          { value: "spell", label: "A spell" },
          { value: "move", label: "A move" },
          { value: "other", label: "Something else" },
        ],
        help: "When the plan is not one of its attacks; picks the badge and how the board words the plan.",
      },
      { name: "target", label: "Mark", kind: "character", help: "Leave empty when there is no single mark." },
      { name: "expected", label: "Expected damage", kind: "number", min: 0, max: 9999, help: "Empty uses the named attack's average. Only seats that see enemy numbers are shown it." },
    ],
  },
  {
    name: "legendary_resist",
    label: "Legendary resistance",
    category: "combat",
    summary: "Turn a failed save into a success while the creature has resistances left.",
    needsEncounter: true,
    fields: [{ name: "enemyId", label: "Creature", kind: "enemy", required: true }],
  },
  {
    name: "lair_action",
    label: "Lair action",
    category: "combat",
    summary: "On initiative 20 the lair itself acts once a round. The fight has to have been started in a lair.",
    needsEncounter: true,
    fields: [{ name: "action", label: "What the lair does", kind: "text", required: true, placeholder: "The floor tilts and grinds" }],
  },
  {
    name: "set_movement",
    label: "Flying or burrowing",
    category: "combat",
    summary: "Marks a combatant as flying, burrowing or back on foot; the board draws it and tremorsense reads it.",
    fields: [
      {
        name: "token",
        label: "Who",
        kind: "combatant",
        required: true,
        other: { label: "A piece by name", placeholder: "Wyvern" },
      },
      {
        name: "movement",
        label: "Now",
        kind: "select",
        required: true,
        options: [
          { value: "walk", label: "On foot" },
          { value: "fly", label: "Flying" },
          { value: "burrow", label: "Burrowing" },
        ],
      },
      REASON,
    ],
  },
];
