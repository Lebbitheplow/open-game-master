// The world, the people in it, and the story: what a DM does outside a
// fight and outside the party's own sheets. Names match the tool names the
// AI DM is offered exactly.
import { NATURAL_TERRAINS, type NaturalTerrain } from "@/lib/dm/roll-about";
import { CONVEYANCES, type Conveyance } from "@/lib/srd/travel";
import { CHECK_KEY_FORM } from "@/lib/dm/catalog-roll";
import { DEED_SEVERITIES } from "@/lib/dm/companion-values-logic";

import { MEAL_FIELD, type CatalogEntry } from "@/lib/dm/catalog-types";
import { cueOptions, sceneOptions } from "@/lib/ambience/catalog";
import { RELATIONSHIP_BEAT_NAMES } from "@/lib/dm/relationship-logic";
import { NOTE_LIMIT_WORDS } from "@/lib/dm/relationship-note";
import { TOLD_GENDERS } from "@/lib/gender";
import { NPC_RACE_OPTIONS } from "@/lib/npc-race";
import {
  ABILITY_OPTIONS as ABILITIES,
  DIFFICULTY_OPTIONS as DIFFICULTIES,
  OBJECT_MATERIAL_OPTIONS,
  OBJECT_SIZE_OPTIONS,
  SKILL_OPTIONS,
  damageTypeField,
} from "@/lib/dm/catalog-vocab";
import { REQUEST_ROLL_ADJUDICATION } from "@/lib/dm/catalog-roll";
import { WHISPER_MAX_CHARS } from "@/lib/dm/whisper-limits";

// The Travel form's names for the kinds of land Natural Explorer reads: one
// for each, so a kind added to NATURAL_TERRAINS fails the build here.
const LAND_LABELS: Record<NaturalTerrain, string> = { arctic: "Arctic", coast: "Coast", desert: "Desert", forest: "Forest", grassland: "Grassland", mountain: "Mountain", swamp: "Swamp", underdark: "Underdark" };

// The Travel form's names for what the party rides in: one for each, so a
// vehicle added to CONVEYANCES fails the build here.
const CONVEYANCE_LABELS: Record<Conveyance, string> = { wagon: "Wagon", carriage: "Carriage", cart: "Cart", chariot: "Chariot", sled: "Sled", rowboat: "Rowboat", keelboat: "Keelboat", longship: "Longship", "sailing ship": "Sailing ship", galley: "Galley", warship: "Warship" };

// The console form's words for a deed's severity (issue 503).
const SEVERITY_LABELS: Record<(typeof DEED_SEVERITIES)[number], string> = { minor: "Minor", serious: "Serious", atrocity: "Atrocity" };

const REASON = {
  name: "reason",
  label: "Reason",
  kind: "text" as const,
  placeholder: "Short in-fiction cause",
};

// One line for a relationship's memory, which those handlers call `note`.
const NOTE = {
  name: "note",
  label: "What happened",
  kind: "text" as const,
  placeholder: "One short line for the record",
  help: NOTE_LIMIT_WORDS,
};

// The kind of place, from the ambience beds: its sound, battle map, light and
// stand-in picture follow it.
const SCENE_FIELD = {
  name: "scene",
  label: "Kind of place",
  kind: "select",
  options: sceneOptions(),
  help: "Sets the place's sound, battle map, picture and light. Blank keeps what it was.",
} as const;

export const GENDER_FIELD = {
  name: "gender",
  label: "Gender",
  kind: "select",
  options: TOLD_GENDERS.map((gender) => ({ value: gender, label: gender })),
} as const;

// Which race's face an NPC or a foe draws (src/lib/npc-race.ts).
export const RACE_FIELD = {
  name: "race",
  label: "Race",
  kind: "select",
  options: NPC_RACE_OPTIONS,
  host: { feature: "npcRace" },
} as const;

// Who an NPC or companion could fall for (issue 501), the words the DM's
// tools take; written once and kept.
export const DRAWN_TO_FIELD = {
  name: "drawnTo",
  label: "Drawn to",
  kind: "list",
  placeholder: "women, men, nonbinary people, open relationships",
  help: "Who they could fall for, once the story shows it. Set once and kept. Add open relationships if they keep more than one partner; that can be added later.",
} as const;

export const WORLD_ADJUDICATIONS: CatalogEntry[] = [
  {
    name: "move_party",
    label: "Move the party",
    category: "world",
    summary: "Takes the party somewhere, making the place if it is new and mapping it if they can see.",
    fields: [
      { name: "name", label: "Place", kind: "text", required: true },
      { name: "layoutDescription", label: "Layout", kind: "longtext", help: "Rooms, exits, landmarks. This is what the map is drawn from." },
      { name: "connections", label: "Leads to", kind: "text", help: "Other place names, comma separated." },
      { name: "visionClear", label: "They can see it", kind: "boolean", default: true, help: "Off in darkness or fog: no map is drawn." },
      SCENE_FIELD,
      // Issue 563: the party splitting up, where a companion may slip away.
      { name: "characterIds", label: "Who goes", kind: "characters", help: "Leave empty for everyone the story is with. Naming some splits the party: the rest stay behind. Naming those who are elsewhere brings the story to them." },
      // Fork PR 1019: a raft's deck stayed behind when it beached. After a
      // Travel ridden aboard it comes along anyway; this is for a boat that
      // drifts or a cart pulled on with no Travel.
      { name: "aboard", label: "Aboard a boat or cart", kind: "boolean", default: false, help: "What lies on its deck comes along to the new place.", host: { feature: "carriedDeck" } },
    ],
  },
  {
    name: "update_location",
    label: "Change the place",
    category: "world",
    summary: "Rewrites where the party already is and redraws the map when the layout moved.",
    fields: [
      { name: "layoutDescription", label: "Layout", kind: "longtext", required: true },
      { name: "connections", label: "Leads to", kind: "text" },
      { name: "visionClear", label: "They can see it", kind: "boolean", default: true, help: "Off in darkness or fog: the map is not redrawn." },
      SCENE_FIELD,
    ],
  },
  {
    name: "travel",
    label: "Travel",
    category: "world",
    summary: "Hours, miles or whole days on the road at a pace, with the distance covered and the forced-march saves that come with it.",
    fields: [
      { name: "days", label: "Days", kind: "number", min: 1, max: 30, help: "A journey of whole days, 8 hours on the road each (or the hours below), and a night's rest between them. Or give hours or miles.", host: { feature: "actionParts" } },
      { name: "hours", label: "Or hours", kind: "number", min: 1, max: 48, help: "One stretch of marching, or how long they walk each day of the journey." },
      { name: "miles", label: "Or miles", kind: "number", min: 1, max: 200, help: "The server works out the hours the pace and the ground need." },
      { name: "terrain", label: "Ground", kind: "select", options: [{ value: "normal", label: "Normal" }, { value: "difficult", label: "Difficult (half the distance)" }] },
      // Natural Explorer reads the land crossed against a ranger's favored
      // terrain (world-tools.ts travel `land`): left blank, no ranger's applies.
      { name: "land", label: "Kind of land", kind: "select", options: NATURAL_TERRAINS.map((value) => ({ value, label: LAND_LABELS[value] })), help: "For a ranger's Natural Explorer: pick it when the road crosses a ranger's favored terrain. Leave blank otherwise." },
      {
        name: "pace",
        label: "Pace",
        kind: "select",
        options: [
          { value: "slow", label: "Slow" },
          { value: "normal", label: "Normal" },
          { value: "fast", label: "Fast" },
        ],
      },
      // Riders aboard are carried, not marching (world-tools.ts travel
      // `aboard`): an older host drops it unread and counts a forced march.
      { name: "aboard", label: "Riding in", kind: "select", options: CONVEYANCES.map((value) => ({ value, label: CONVEYANCE_LABELS[value] })), help: "Leave blank on foot or horseback. Riders aboard a vehicle make no forced-march saves; a boat or ship goes at its own speed.", host: { feature: "carriedTravel" } },
      // A crossing to another realm (issue 1352, src/lib/dm/realm-travel.ts):
      // a place across the sea or through a known portal. The server charts
      // the route, charges passage and lands the party at its end.
      { name: "to", label: "To another land", kind: "text", placeholder: "Port Vey", help: "A place in another realm. The server charts the route, charges passage and lands the party when the miles are travelled. Leave blank for a journey in this land.", host: { feature: "realms" } },
      { name: "realm", label: "In the realm", kind: "text", placeholder: "Isle of Vey", help: "The realm a new place lies in. A realm not on the map yet is made.", host: { feature: "realms" } },
      { name: "characterIds", label: "Who travels", kind: "characters", help: "Leave empty for the whole party." },
      { name: "water", label: "Water to be found", kind: "select", options: [{ value: "plenty", label: "Plenty" }, { value: "half", label: "Half (DC 15 CON a day)" }, { value: "none", label: "None" }], help: "Holds until set to plenty.", variant: "supplies" },
      MEAL_FIELD,
      { name: "reason", label: "The journey", kind: "text", placeholder: "Toward the pass, by the old road" },
    ],
  },
  {
    name: "start_scene",
    label: "Start a structured scene",
    category: "world",
    summary: "A clock for a chase, a negotiation or a crossing: N successes before M failures.",
    fields: [
      {
        name: "kind",
        label: "Kind",
        kind: "select",
        required: true,
        options: [
          { value: "exploration", label: "Exploration" },
          { value: "social", label: "Negotiation" },
          { value: "chase", label: "Chase" },
          { value: "ritual", label: "Ritual or task" },
        ],
      },
      { name: "title", label: "Called", kind: "text", required: true },
      { name: "successesNeeded", label: "Successes needed", kind: "number", min: 1, max: 12 },
      { name: "failuresAllowed", label: "Failures allowed", kind: "number", min: 1, max: 12 },
      { name: "onSuccess", label: "If they win it", kind: "longtext" },
      { name: "onFailure", label: "If they lose it", kind: "longtext" },
      { name: "characterIds", label: "Who is in it", kind: "characters" },
    ],
  },
  {
    name: "scene_check",
    label: "One attempt in the scene",
    category: "world",
    summary: "Rolls a character's check and moves the scene's clock.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "approach", label: "What they tried", kind: "text" },
      { name: "skill", label: "Skill", kind: "text", placeholder: "persuasion" },
      { name: "ability", label: "Or ability", kind: "select", options: ABILITIES },
      { name: "difficulty", label: "Difficulty", kind: "select", options: DIFFICULTIES },
      { name: "dc", label: "Or an exact DC", kind: "number", min: 1, max: 30 },
      { name: "endRound", label: "That was the last of them", kind: "boolean" },
    ],
  },
  {
    name: "end_scene",
    label: "Call off the scene",
    category: "world",
    summary: "Ends a structured scene that stopped mattering. One that resolves ends itself.",
    fields: [REASON],
  },
  {
    name: "mount_up",
    label: "Get on a mount",
    category: "world",
    summary: "Puts a character on a mount, at the mount's speed and half their movement.",
    fields: [
      { name: "characterId", label: "Rider", kind: "combatant", required: true, help: "A character, or in a fight an enemy that mounts another enemy beside it." },
      { name: "mount", label: "Mount", kind: "text", placeholder: "warhorse", help: "For an enemy rider: the enemy it gets on, by its name on the tracker." },
      { name: "customName", label: "Or write one", kind: "text" },
      { name: "speed", label: "Its speed", kind: "number", min: 0, max: 200 },
      {
        name: "size",
        label: "Its size",
        kind: "select",
        options: [
          { value: "small", label: "Small" },
          { value: "medium", label: "Medium" },
          { value: "large", label: "Large" },
          { value: "huge", label: "Huge" },
        ],
      },
      { name: "controlled", label: "Trained to be ridden", kind: "boolean", default: true },
    ],
  },
  {
    name: "dismount",
    label: "Get off a mount",
    category: "world",
    summary: "Deliberately, or because the mount was moved: then the DC 10 Dexterity save decides whether they come off. A rider knocked prone makes that save by itself.",
    fields: [
      { name: "characterId", label: "Rider", kind: "combatant", required: true },
      { name: "x", label: "Column", kind: "number", help: "For an enemy, with the row: the square it steps down toward. Empty takes the nearest open one beside its mount." },
      { name: "y", label: "Row", kind: "number" },
      {
        name: "cause",
        label: "How",
        kind: "select",
        options: [
          { value: "voluntary", label: "They chose to" },
          { value: "forced-move", label: "The mount was moved" },
          { value: "mount-prone", label: "The mount went down" },
          { value: "rider-prone", label: "They were knocked prone" },
        ],
      },
    ],
  },
  {
    name: "set_weather",
    label: "Set the weather",
    category: "world",
    summary: "Overrules the sky the server rolled; light, Perception, ranged attacks and travel follow it.",
    fields: [
      {
        name: "sky",
        label: "Sky",
        kind: "select",
        required: true,
        options: [
          { value: "clear", label: "Clear" },
          { value: "overcast", label: "Overcast" },
          { value: "rain", label: "Rain" },
          { value: "storm", label: "Storm" },
          { value: "snow", label: "Snow" },
          { value: "fog", label: "Fog" },
          { value: "wind", label: "Wind" },
        ],
      },
      {
        name: "temperature",
        label: "Air",
        kind: "select",
        options: [
          { value: "frigid", label: "Frigid (a hazard on a long march)" },
          { value: "cold", label: "Cold" },
          { value: "mild", label: "Mild" },
          { value: "warm", label: "Warm" },
          { value: "hot", label: "Hot (a hazard on a long march)" },
        ],
      },
      {
        name: "wind",
        label: "Wind",
        kind: "select",
        options: [
          { value: "calm", label: "Calm" },
          { value: "breeze", label: "Breeze" },
          { value: "gale", label: "Gale (ranged attacks past 30 ft at disadvantage)" },
        ],
      },
      {
        name: "precipitation",
        label: "How heavy",
        kind: "number",
        min: 0,
        max: 3,
        help: "0 none to 3 heavy. Two or more cuts visibility to 60 ft in rain or snow.",
      },
      { name: "reason", label: "Reason", kind: "text", placeholder: "The storm the fisherfolk warned of" },
    ],
  },
  {
    name: "pass_time",
    label: "Time passes",
    category: "world",
    summary: "Moves the in-world clock forward. Travel and rests move it themselves.",
    fields: [
      { name: "amount", label: "How much", kind: "number", min: 1, max: 10000 },
      {
        name: "unit",
        label: "Of",
        kind: "select",
        options: [
          { value: "minutes", label: "minutes" },
          { value: "hours", label: "hours" },
          { value: "days", label: "days" },
          { value: "weeks", label: "weeks" },
        ],
      },
      { name: "until", label: "Or until", kind: "text", placeholder: "23:00", help: "A time of day to wait until, in place of an amount." },
      { name: "water", label: "Water to be found", kind: "select", options: [{ value: "plenty", label: "Plenty" }, { value: "half", label: "Half (DC 15 CON a day)" }, { value: "none", label: "None" }], help: "Holds until set to plenty.", variant: "supplies" },
      MEAL_FIELD,
      REASON,
    ],
  },
  {
    name: "roll_treasure",
    label: "Roll treasure",
    category: "world",
    summary: "Rolls a hoard on the DMG tables for a challenge rating and hands it out.",
    fields: [
      { name: "cr", label: "Challenge rating", kind: "number", required: true, min: 0, max: 30 },
      { name: "characterIds", label: "Split between", kind: "characters" },
      { name: "individual", label: "Individual treasure", kind: "boolean", help: "Off rolls a hoard." },
      REASON,
    ],
  },
  {
    name: "damage_object",
    label: "Break something",
    category: "world",
    summary: "Doors, chests and chains with real AC and hit points for their material.",
    fields: [
      { name: "name", label: "The object", kind: "text", placeholder: "the oak door", help: "Named, it keeps its damage between blows." },
      { name: "section", label: "Section", kind: "number", min: 1, max: 99, help: "A Wall of Ice is struck a section at a time: the numbers on the board." },
      { name: "bound", label: "Manacles on", kind: "combatant", help: "Manacles, with several creatures in them: whose set is struck.", host: { feature: "manaclesBound" } },
      { name: "material", label: "Material", kind: "select", options: OBJECT_MATERIAL_OPTIONS },
      { name: "size", label: "Size", kind: "select", options: OBJECT_SIZE_OPTIONS },
      { name: "characterId", label: "Struck by", kind: "character", help: "The server rolls their weapon attack against its AC and their damage." },
      { name: "weapon", label: "With", kind: "text", placeholder: "warhammer", help: "From their equipment." },
      { name: "improvised", label: "Improvised weapon", kind: "boolean", help: "An object they picked up that is no weapon on their sheet." },
      { name: "damage", label: "Or damage", kind: "dice", help: "Something other than a character's weapon." },
      damageTypeField("damageType", "Damage type", "Objects shrug off poison and psychic."),
      { name: "fragile", label: "Fragile", kind: "boolean" },
      { name: "ac", label: "Its armor class", kind: "number", min: 1, max: 30, help: "Overrides the material's." },
      { name: "hp", label: "Its hit points", kind: "number", min: 1, max: 1000, help: "Overrides the size's." },
      { name: "threshold", label: "Damage threshold", kind: "number", min: 1, max: 100, help: "A castle wall's or a ship's: a blow below it does nothing." },
      { name: "blows", label: "Blows", kind: "number", min: 1, max: 20, help: "Outside a fight a character keeps at a named object until it breaks, and the time passes. 1 for a single blow, or the most to strike.", host: { feature: "actionParts" } },
      REASON,
    ],
  },
  {
    name: "group_check",
    label: "Group check",
    category: "world",
    summary: "Everyone rolls the same check at once and the server totals who made it.",
    fields: [
      { name: "skill", label: "Skill", kind: "select", options: SKILL_OPTIONS },
      { name: "ability", label: "Or ability", kind: "select", options: ABILITIES },
      { name: "difficulty", label: "Difficulty", kind: "select", options: DIFFICULTIES },
      { name: "dc", label: "Or an exact DC", kind: "number", min: 1, max: 30 },
      { name: "characterIds", label: "Who rolls", kind: "characters" },
      ...CHECK_KEY_FORM,
      REASON,
    ],
  },
  {
    name: "check_notice",
    label: "Passive notice",
    category: "world",
    summary: "Compares passive Perception, Insight or Investigation against a DC without anyone rolling.",
    fields: [
      { name: "difficulty", label: "Difficulty", kind: "select", options: DIFFICULTIES },
      { name: "dc", label: "Or an exact DC", kind: "number", min: 1, max: 30 },
      {
        name: "sense",
        label: "Sense",
        kind: "select",
        options: [
          { value: "perception", label: "Perception" },
          { value: "insight", label: "Insight" },
          { value: "investigation", label: "Investigation" },
        ],
      },
      {
        name: "by",
        label: "Noticed by",
        kind: "select",
        options: [
          { value: "sight", label: "Sight (the light counts)" },
          { value: "hearing", label: "Hearing (the light does not)" },
        ],
        help: "Perception only.",
      },
      {
        name: "light",
        label: "Light there",
        kind: "select",
        options: [
          { value: "bright", label: "Bright" },
          { value: "dim", label: "Dim (-5)" },
          { value: "dark", label: "Dark" },
        ],
        help: "Off the board; left empty, the current location and the hour decide.",
      },
      { name: "againstEnemyId", label: "Hiding (enemy)", kind: "enemy", help: "The server rolls its Stealth (or Deception for Insight) to set the DC; a Stealth that ties a passive score stays hidden." },
      { name: "againstMonster", label: "Hiding or lying (stat block or NPC)", kind: "text", placeholder: "goblin", help: "Out of a fight: the creature's stat block by name, or for Insight a tracked NPC's name. Whoever beats an NPC's act is told privately." },
      { name: "characterIds", label: "Who might notice", kind: "characters" },
      {
        name: "about",
        label: "A trap or secret door",
        kind: "select",
        options: [{ value: "traps_and_secret_doors", label: "Yes (Dungeon Delver notices it more easily)" }],
      },
      REASON,
    ],
  },
];

export const SOCIAL_ADJUDICATIONS: CatalogEntry[] = [
  {
    name: "set_npc",
    label: "Write an NPC",
    category: "social",
    summary: "Creates or updates a person the party can deal with, and how they feel about them.",
    fields: [
      { name: "name", label: "Name", kind: "text", required: true },
      {
        name: "attitude",
        label: "Attitude",
        kind: "select",
        options: [
          { value: "hostile", label: "Hostile" },
          { value: "indifferent", label: "Indifferent" },
          { value: "friendly", label: "Friendly" },
        ],
      },
      { name: "trait", label: "Trait", kind: "text" },
      { name: "location", label: "Found at", kind: "text" },
      GENDER_FIELD,
      RACE_FIELD,
      DRAWN_TO_FIELD,
      { name: "goal", label: "Wants", kind: "text" },
      { name: "ambition", label: "Long game", kind: "text" },
    ],
  },
  {
    name: "npc_state",
    label: "An NPC's state",
    category: "social",
    summary: "Records a tracked NPC taken prisoner, tied, freed, wounded, knocked out or killed, or setting out with the party; the roster shows it every turn.",
    fields: [
      { name: "name", label: "NPC", kind: "text", required: true },
      {
        name: "custody",
        label: "Custody",
        kind: "select",
        options: [
          { value: "free", label: "Not held" },
          { value: "captive", label: "Prisoner" },
        ],
      },
      { name: "heldBy", label: "Held by", kind: "text", help: "With Prisoner: who holds them." },
      {
        name: "restraint",
        label: "Held with",
        kind: "select",
        options: [
          { value: "none", label: "Nothing" },
          { value: "bound", label: "Bound" },
          { value: "chained", label: "Chained" },
          { value: "locked_up", label: "Locked up" },
        ],
      },
      {
        name: "condition",
        label: "Condition",
        kind: "select",
        options: [
          { value: "up", label: "On their feet" },
          { value: "wounded", label: "Wounded" },
          { value: "unconscious", label: "Unconscious" },
          { value: "dead", label: "Dead" },
        ],
      },
      { name: "withParty", label: "Travels with the party", kind: "boolean", help: "Their place follows the party's, and they stand on its side in fights." },
      { name: "revealedName", label: "Real name", kind: "text", help: "The name the story revealed; the old one is kept as another name." },
      { name: "disarmed", label: "Disarmed", kind: "boolean" },
      { name: "carries", label: "Carries", kind: "list", help: "Only what matters to the story: proof, a key, a seal." },
    ],
  },
  {
    name: "npc_reaction",
    label: "Reaction roll",
    category: "social",
    summary: "Rolls how an NPC takes the party on the DMG reaction table.",
    fields: [
      { name: "name", label: "NPC", kind: "text", required: true },
      { name: "modifier", label: "Modifier", kind: "number", min: -10, max: 10 },
      { name: "trait", label: "Trait", kind: "text" },
      { name: "location", label: "Found at", kind: "text" },
      { ...GENDER_FIELD, required: true },
    ],
  },
  {
    name: "social_check",
    label: "Social check",
    category: "social",
    summary: "Persuade, deceive or intimidate, against a DC set by how the NPC already feels.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "npc", label: "NPC", kind: "text", required: true },
      {
        name: "approach",
        label: "Approach",
        kind: "select",
        required: true,
        options: [
          { value: "persuade", label: "Persuade" },
          { value: "deceive", label: "Deceive" },
          { value: "intimidate", label: "Intimidate" },
        ],
      },
      REASON,
    ],
  },
  {
    name: "relationship_beat",
    label: "Relationship beat",
    category: "social",
    summary: "Moves a bond between a character and an NPC forward or back.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "subject", label: "NPC or companion", kind: "text", required: true, help: "Their name as the table tracks it." },
      {
        name: "beat",
        label: "What happened",
        kind: "select",
        required: true,
        options: RELATIONSHIP_BEAT_NAMES.map((beat) => ({ value: beat, label: beat.replace(/_/g, " ") })),
      },
      NOTE,
      // A deed's (issue 503): who else saw it and how grave it was, and what
      // a companion it pushes to an ultimatum demands.
      { name: "witnesses", label: "Others who saw it", kind: "list", placeholder: "Brother Aldo, Seren", help: "For a deed: every other tracked NPC or companion who saw it, and other player characters who stood by, comma separated. For a flirt: a partner of the character's who saw it, who takes it as a deed." },
      // Issue 580: whoever it was done to takes it harder than a witness.
      { name: "victims", label: "Done to", kind: "list", placeholder: "The captive", help: "Deeds only: whoever it was done to, comma separated: the one harmed, spared or set free. It lands harder on them than on anyone who only watched." },
      // Issue 563: a player character there who stood by bears a share of
      // the cost; one who objected bears none.
      { name: "objected", label: "Spoke against it", kind: "characters", help: "Deeds only: player characters there who objected or tried to stop it. They bear none of it." },
      {
        name: "severity",
        label: "How grave",
        kind: "select",
        help: "Deeds only. Serious when left unset.",
        options: DEED_SEVERITIES.map((severity) => ({ value: severity, label: SEVERITY_LABELS[severity] })),
      },
      { name: "faction", label: "Done to a faction", kind: "text", help: "Deeds only: the faction whose people it was done to, if any." },
      { name: "demand", label: "Ultimatum demand", kind: "text", help: "Deeds only: what a companion at a warning demands if this pushes them to an ultimatum." },
      { name: "deadlineHours", label: "Ultimatum hours", kind: "number", min: 1, max: 168, help: "Deeds only: hours on the clock the demand gives. 24 when left empty." },
    ],
  },
  {
    name: "romance_advance",
    label: "Romance",
    category: "social",
    summary: "Advances a romance a stage, within the table's own limits.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "subject", label: "NPC or companion", kind: "text", required: true },
      {
        name: "to",
        label: "Becomes",
        kind: "select",
        required: true,
        options: [
          { value: "interested", label: "Interested" },
          { value: "courting", label: "Courting" },
          { value: "together", label: "Together" },
          { value: "betrothed", label: "Betrothed" },
          { value: "married", label: "Married" },
        ],
        help: "The next step only; the server refuses a skipped one.",
      },
      {
        name: "initiator",
        label: "Who moves",
        kind: "select",
        options: [
          { value: "player", label: "The player's character" },
          { value: "npc", label: "The NPC (their first move)" },
        ],
        help: "An NPC's first move is an offer only that character's player answers, toward a character open to advances.",
      },
      NOTE,
    ],
  },
  {
    name: "relationship_end",
    label: "End a relationship",
    category: "social",
    summary: "A falling out, a parting, a betrayal or a death.",
    confirm: { message: "Record this death? Every character's bond with them closes for good.", when: { field: "reason", equals: "death" } },
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "subject", label: "NPC or companion", kind: "text", required: true },
      {
        name: "reason",
        label: "How it ends",
        kind: "select",
        required: true,
        options: [
          { value: "falling_out", label: "Falling out" },
          { value: "parting", label: "Parting" },
          { value: "breakup", label: "Breakup" },
          { value: "betrayal", label: "Betrayal" },
          { value: "death", label: "Death" },
        ],
      },
      {
        name: "by",
        label: "Who betrayed whom",
        kind: "select",
        options: [
          { value: "character", label: "The character betrayed them" },
          { value: "npc", label: "The NPC betrayed the character" },
        ],
        help: "Betrayal only. An NPC's betrayal costs nothing of their regard, and an act they kept up comes out.",
      },
      NOTE,
    ],
  },
  {
    name: "relationship_scheme",
    label: "An NPC's act",
    category: "social",
    summary: "An NPC only pretends to care for a character open to advances, or the truth comes out.",
    fields: [
      {
        name: "action",
        label: "What happens",
        kind: "select",
        required: true,
        options: [
          { value: "start", label: "The act begins" },
          { value: "reveal", label: "The truth comes out" },
        ],
      },
      { name: "characterId", label: "Aimed at", kind: "character", required: true, help: "A character whose player opened them to advances from NPCs." },
      { name: "subject", label: "NPC", kind: "text", required: true, help: "Their name as the table tracks it. They must be drawn to the character, and the character to them." },
      { name: "motive", label: "What they really want", kind: "text", placeholder: "the vault key", help: "To start. Yours alone: no player sees it, the party lead included." },
      NOTE,
    ],
  },
];

export const STORY_ADJUDICATIONS: CatalogEntry[] = [
  REQUEST_ROLL_ADJUDICATION,
  {
    name: "request_player_input",
    label: "Give the floor",
    category: "story",
    summary: "Hands the moment to named players and waits for them.",
    fields: [
      { name: "characterIds", label: "Characters", kind: "characters", required: true },
      { name: "prompt", label: "What you need", kind: "text" },
    ],
  },
  {
    name: "send_whisper",
    label: "Whisper",
    category: "story",
    summary: "A private line to one player or several; nobody else sees it.",
    fields: [
      { name: "characterIds", label: "To", kind: "characters", required: true },
      { name: "message", label: "Message", kind: "longtext", required: true, maxLength: WHISPER_MAX_CHARS },
    ],
  },
  {
    name: "record_event",
    label: "Record a milestone",
    category: "story",
    summary: "Something worth remembering months later; it survives every compaction.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      {
        name: "kind",
        label: "Kind",
        kind: "select",
        required: true,
        options: [
          { value: "achievement", label: "Achievement" },
          { value: "item", label: "Treasure" },
          { value: "relationship", label: "Bond" },
          { value: "death", label: "Death" },
          { value: "level_up", label: "Level up" },
          { value: "story", label: "Story beat" },
        ],
      },
      { name: "summary", label: "One sentence", kind: "text", required: true, dictate: true },
    ],
  },
  {
    name: "complete_beat",
    label: "Beat achieved",
    category: "story",
    summary: "Marks the arc's current beat done, which is what closes a chapter.",
    fields: [{ name: "beat", label: "Beat number", kind: "number", min: 1, max: 99 }],
  },
  {
    name: "write_campaign_note",
    label: "Campaign note",
    category: "story",
    summary: "Proposes a note for the table; the lead approves it.",
    fields: [
      { name: "title", label: "Title", kind: "text", help: "Optional; the note stands on its body." },
      { name: "body", label: "Note", kind: "longtext", required: true },
    ],
  },
  {
    name: "recall_story",
    label: "Recall a chapter",
    category: "story",
    summary: "Pulls a sealed chapter back up, by number or by what you remember of it.",
    fields: [
      {
        name: "chapter",
        label: "Chapter number",
        kind: "number",
        help: "Leave blank to search by what you remember instead.",
      },
      { name: "query", label: "What you remember", kind: "text", placeholder: "the burned mill" },
    ],
  },
  {
    name: "search_lore",
    label: "Search lore",
    category: "story",
    summary: "Searches the campaign's own lore entries.",
    fields: [
      { name: "query", label: "Query", kind: "text", required: true },
      {
        name: "category",
        label: "Category",
        kind: "text",
        placeholder: "any",
        help: "Blank searches every category.",
      },
    ],
  },
  {
    name: "read_card",
    label: "Read a prep card",
    category: "story",
    summary: "Opens the full storyboard card behind a story beat or a planned event.",
    fields: [{ name: "ref", label: "Event id, beat number or title", kind: "text", required: true, placeholder: "ev3" }],
  },
  {
    name: "generate_image",
    label: "Illustrate",
    category: "story",
    summary: "Draws the scene, and hangs it under your latest passage.",
    fields: [
      {
        name: "prompt",
        label: "What to draw",
        kind: "longtext",
        required: true,
        placeholder: "a flooded stone stair descending into black water, lit by one lantern",
      },
      { name: "reason", label: "Why", kind: "text" },
      {
        name: "characterIds",
        label: "Who is in it",
        kind: "characters",
        help: "Two at most: their portraits are passed as references.",
      },
      {
        name: "scare",
        label: "Pop scare",
        kind: "boolean",
        help: "Lands on every screen at once when it is painted, with no warning under the passage.",
        // Only at a table that plays them (scare-logic.ts scaresOn), and only
        // on a host that reads the field: an older one paints it quietly.
        variant: "popScares",
        host: { feature: "popScares" },
      },
      {
        name: "sting",
        label: "Sound with the scare",
        kind: "select",
        options: cueOptions("sting"),
        variant: "popScares",
        host: { feature: "popScares" },
        onlyWhen: { field: "scare", equals: ["true"] },
      },
    ],
  },
];

// The table itself: what the room is hearing. Not the world, because the
// party cannot act on it, and not the story, because it says nothing about
// what happened; it is the DM reaching for the volume knob.
export const TABLE_ADJUDICATIONS: CatalogEntry[] = [
  {
    name: "set_ambience",
    label: "Set the sound",
    category: "table",
    summary: "Changes the ambience bed, the music, or both. Leave a layer blank to keep it.",
    fields: [
      {
        name: "bed",
        label: "Where they are",
        kind: "select",
        options: [{ value: "none", label: "Silence" }, ...cueOptions("bed")],
        help: "Blank keeps whatever is already playing.",
      },
      {
        name: "music",
        label: "Mood",
        kind: "select",
        options: [{ value: "none", label: "Silence" }, ...cueOptions("music")],
        help: "Blank keeps whatever is already playing.",
      },
      {
        name: "hold",
        label: "Hold it here",
        kind: "boolean",
        help: "Stops the engine changing this on its own when the party moves.",
      },
    ],
  },
  {
    name: "show_title",
    label: "Show a title card",
    category: "table",
    summary: "A few words on every screen for a moment: a chapter, a place, a reveal.",
    fields: [
      { name: "title", label: "Title", kind: "text", required: true, placeholder: "The Sunken Chapel" },
      { name: "subtitle", label: "Under it", kind: "text", placeholder: "Where the bells still ring" },
      {
        name: "tone",
        label: "Tone",
        kind: "select",
        options: [
          { value: "gold", label: "Gold (wonder, a chapter)" },
          { value: "ember", label: "Ember (danger)" },
          { value: "dawn", label: "Dawn (relief)" },
          { value: "plain", label: "Plain" },
        ],
      },
    ],
  },
  {
    name: "play_sting",
    label: "Play a sound",
    category: "table",
    summary: "One sound, once, over whatever is playing. Changes nothing else.",
    fields: [
      {
        name: "cue",
        label: "Sound",
        kind: "select",
        required: true,
        options: cueOptions("sting"),
      },
    ],
  },
];
