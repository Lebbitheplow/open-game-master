// The sound library: every ambience bed, music mood and one-shot sting the
// table can be asked to play, named by CUE rather than by file.
//
// A cue is a thing that happens in the fiction ("a tavern", "a fight", "a
// thunderclap"). What plays for it is a file under public/ambience, fetched
// by scripts/fetch-ambience.mjs from credited sources. Naming
// the cue rather than the file is what makes the rest of the system
// possible: the AI DM picks a cue, a person picks a cue, the engine infers
// a cue from a place description, and none of the three has to know what is
// actually on disk, or care that a table swapped a track out.
//
// Pure by design: no imports, no I/O. scripts/test-ambience.mjs loads it
// directly, and so does the fetch script.

export type AmbienceLayer = "bed" | "music" | "sting";

export type AmbienceCue = {
  id: string;
  // Related cues share the painted glyph of an existing cue.
  glyph?: string;
  layer: AmbienceLayer;
  // What the DM console and the volume tooltip call it.
  label: string;
  // One line describing what a player hears. Written for a person choosing
  // from a list, including the distinctions behind similar cue names.
  blurb: string;
  // Per-cue trim, 0..1, applied on top of the listener's own volume. Beds
  // sit under music, which sits under a sting, because a room tone that
  // competes with narration is a room tone nobody keeps switched on.
  gain: number;
  // Music only: how loud the bed sits under this cue, 0..1. A fight's music
  // leads and the room stays behind it; unset is the bed at its own level.
  bedUnder?: number;
  // Beds only: the shipped recording is a piece of music, not the sound of
  // a place. It falls silent under any music, because two tunes at once is
  // what #929 and #1685 heard. A file the table put there itself counts as
  // one too, whatever the cue (library.ts carriesTune).
  tune?: boolean;
  // Stings only: the sudden sound of something that is suddenly there. A
  // Game Master's picture played with one in the same turn is a pop scare
  // at a table that plays them (src/lib/dm/scare.ts). A thunderclap or a
  // slammed door with a picture is weather or a house, not a face at the
  // glass.
  startle?: boolean;
};

// ---- beds: where the party is ----

// Each effect has its own id even when the artwork is shared.
function sound(layer: "bed" | "sting", id: string, label: string, glyph: string, blurb: string, gain: number, startle = false): AmbienceCue {
  return {
    id, layer, label, glyph, blurb, gain,
    ...(startle ? { startle } : {}),
  };
}

const BEDS: AmbienceCue[] = [
  {
    id: "dungeon",
    layer: "bed",
    label: "Dungeon",
    blurb: "Cold stone corridors, a far-off drip, the room breathing.",
    gain: 0.5,
  },
  {
    id: "cave",
    layer: "bed",
    label: "Cave",
    blurb: "Dripping water in a wide dark space, air moving through rock.",
    gain: 0.5,
    tune: true,
  },
  {
    id: "crypt",
    layer: "bed",
    label: "Crypt",
    blurb: "Tomb silence with something shifting in it.",
    gain: 0.45,
  },
  {
    id: "sewer",
    layer: "bed",
    label: "Sewer",
    blurb: "Running filth, echoing brick, rats where you cannot see them.",
    gain: 0.45,
  },
  {
    id: "mine",
    layer: "bed",
    label: "Mine",
    blurb: "Spaced metal blows and bright distant water drips.",
    gain: 0.45,
  },
  {
    id: "ruins",
    layer: "bed",
    label: "Ruins",
    blurb: "Crows call over rising gusts of wind.",
    gain: 0.45,
  },
  {
    id: "temple",
    layer: "bed",
    label: "Temple",
    blurb: "A high vaulted hush, distant voices at prayer.",
    gain: 0.4,
  },
  {
    id: "forest",
    layer: "bed",
    label: "Forest",
    blurb: "Birdsong, leaves moving, a wood going about its day.",
    gain: 0.5,
  },
  {
    id: "deep_forest",
    layer: "bed",
    label: "Night forest",
    blurb: "Crickets, owl and distant eerie cackling over a windy wash.",
    gain: 0.5,
  },
  {
    id: "jungle",
    layer: "bed",
    label: "Jungle",
    blurb: "Wet heat, insects in layers, birds that sound like screams.",
    gain: 0.5,
  },
  {
    id: "swamp",
    layer: "bed",
    label: "Swamp",
    blurb: "Frogs, flies, and water that will not hold your weight.",
    gain: 0.5,
  },
  {
    id: "desert",
    layer: "bed",
    label: "Desert",
    blurb: "Dry wind over sand and nothing else at all.",
    gain: 0.5,
  },
  {
    id: "mountain",
    layer: "bed",
    label: "Mountains",
    blurb: "Strong gusts sweep past on an exposed ridge.",
    gain: 0.5,
  },
  {
    id: "tundra",
    layer: "bed",
    label: "Frozen waste",
    blurb: "Driving snow and cold that has weight to it.",
    gain: 0.5,
  },
  {
    id: "plains",
    layer: "bed",
    label: "Open country",
    blurb: "Grass moving, larks overhead, a long way to anywhere.",
    gain: 0.5,
  },
  {
    id: "river",
    layer: "bed",
    label: "River",
    blurb: "Steady close clear stream with bright bubbling.",
    gain: 0.5,
  },
  {
    id: "waterfall",
    layer: "bed",
    label: "Waterfall",
    blurb: "Falling water loud enough to talk under.",
    gain: 0.45,
  },
  {
    id: "coast",
    layer: "bed",
    label: "Coast",
    blurb: "Surf on shingle and gulls arguing about it.",
    gain: 0.5,
  },
  {
    id: "ship",
    layer: "bed",
    label: "Aboard ship",
    blurb: "Timbers working, rigging, and the sea under everything.",
    gain: 0.5,
  },
  {
    id: "underwater",
    layer: "bed",
    label: "Underwater",
    blurb: "Everything muffled, everything slow, bubbles going up.",
    gain: 0.45,
  },
  {
    id: "town",
    layer: "bed",
    label: "Village",
    blurb: "Carts, chickens, hammering, a dog making its case.",
    gain: 0.45,
  },
  {
    id: "city",
    layer: "bed",
    label: "City street",
    blurb: "A street with too many people on it and traffic of some kind.",
    gain: 0.45,
  },
  {
    id: "market",
    layer: "bed",
    label: "Market",
    blurb: "Hawkers, haggling, livestock, someone dropping something.",
    gain: 0.45,
  },
  {
    id: "crowd",
    layer: "bed",
    label: "Crowd",
    blurb: "A press of people close enough to touch you.",
    gain: 0.45,
  },
  {
    id: "tavern",
    layer: "bed",
    label: "Busy tavern",
    blurb: "Close conversations and clinking dishes over a hearth.",
    gain: 0.45,
  },
  {
    id: "camp",
    layer: "bed",
    label: "Camp",
    blurb: "A fire going, night around it, watch being kept.",
    gain: 0.5,
  },
  {
    id: "keep",
    layer: "bed",
    label: "Keep hearth",
    blurb: "A fire crackles close by in the draught.",
    gain: 0.4,
  },
  {
    id: "library",
    layer: "bed",
    label: "Library",
    blurb: "Pages, a distant cough, and the sound of being told to be quiet.",
    gain: 0.35,
  },
  {
    id: "forge",
    layer: "bed",
    label: "Forge",
    blurb: "Bellows, hammer on anvil, metal complaining.",
    gain: 0.4,
  },
  {
    id: "graveyard",
    layer: "bed",
    label: "Graveyard",
    blurb: "Wind, crows, and wet grass between the stones.",
    gain: 0.45,
  },
  {
    id: "arcane",
    layer: "bed",
    label: "Arcane",
    blurb: "A hum with no source, and air that feels used.",
    gain: 0.4,
    tune: true,
  },
  {
    id: "wind",
    layer: "bed",
    label: "Bare wind",
    blurb: "Wind with nothing to say about where you are.",
    gain: 0.45,
  },
  {
    id: "rain",
    layer: "bed",
    label: "Rain",
    blurb: "Steady rain on whatever is over your head.",
    gain: 0.5,
  },
  {
    id: "storm",
    layer: "bed",
    label: "Storm",
    blurb: "Wind, rain and thunder taking turns.",
    gain: 0.5,
  },
  {
    id: "night",
    layer: "bed",
    label: "Night",
    blurb: "Crickets, an owl, the world with the lights off.",
    gain: 0.5,
  },
  sound("bed", "tavern_quiet", "Quiet tavern", "tavern", "A crackling hearth with a few voices in the background.", 0.4),
  sound("bed", "castle_hall", "Castle hall", "keep", "Hearth and footsteps echoing around a large room.", 0.4),
  sound("bed", "battlefield", "Battlefield", "battle", "Echoing shouts, occasional clanging blows and distant steps.", 0.4),
  sound("bed", "battlefield_aftermath", "Battlefield aftermath", "crow", "Cawing birds over wind and fire.", 0.4),
  sound("bed", "harbour", "Harbour", "ship", "Water sloshing and gulls calling over distant movement.", 0.4),
  sound("bed", "prison", "Prison", "chain", "Rumble, short chain shake, metal gate, echoing steps.", 0.4),
  sound("bed", "seaside_cave", "Seaside cave", "cave", "Heavy surf-like rush and individual bright splashes with a low hollow rumble.", 0.4),
  sound("bed", "volcano", "Volcano", "spell_fire", "Deep liquid glugs over bass rumble.", 0.4),
  sound("bed", "infernal", "Infernal realm", "dread", "Dark rattling otherworldly drone with distant cries and skittering.", 0.4),
  sound("bed", "enchanted_forest", "Enchanted forest", "forest", "Clear babbling brook with high chirps.", 0.4),
  sound("bed", "eldritch", "Eldritch depths", "arcane", "A submerged growl swirls beneath an unearthly drone.", 0.4),
  sound("bed", "haunted_house", "Haunted house", "graveyard", "Slow creaks and approaching footsteps on the wind.", 0.4),
  sound("bed", "carriage", "Carriage", "travel", "Hoofbeats and the clatter of wheels with a voice in the distance.", 0.4),
  sound("bed", "snowstorm", "Snowstorm", "tundra", "Gusts rise in waves with a high, icy whistle.", 0.4),
  sound("bed", "neon_city", "Neon city", "city", "Rain on a big city at night, far traffic under it.", 0.4),
  sound("bed", "engine_room", "Engine room", "forge", "Turbines, fans and a deck that never stops humming.", 0.4),
  sound("bed", "starship", "Starship", "arcane", "A hull humming around you, and nothing outside it.", 0.4),
  sound("bed", "workshop", "Carpentry", "forge", "Planes, saws and somebody muttering at a clamp.", 0.4),
  sound("bed", "kitchen", "Kitchen", "camp", "Pots on the boil and the clatter of a busy cook.", 0.4),
  sound("bed", "train_car", "Train carriage", "travel", "Wheels over rail joints and a carriage that sways.", 0.4),
  sound("bed", "stable", "Stables", "travel", "Horses eating, shifting and being brushed.", 0.4),
  sound("bed", "wasteland", "Wasteland", "desert", "Wind through rusted metal and empty buildings.", 0.4),
  sound("bed", "arena", "Arena", "crowd", "Thousands of people waiting for somebody to bleed.", 0.4),
  sound("bed", "alchemy_lab", "Alchemy lab", "arcane", "Glass ringing, liquids bubbling, something about to boil over.", 0.4),
];

// ---- music: what the scene is doing to them ----

const MUSIC: AmbienceCue[] = [
  {
    id: "calm",
    layer: "music",
    label: "Calm",
    blurb: "Nothing is wrong yet. Rest, shopping, talking it over.",
    gain: 0.35,
  },
  {
    id: "wonder",
    layer: "music",
    label: "Wonder",
    blurb: "They have just seen something worth the trip.",
    gain: 0.35,
  },
  {
    id: "mystery",
    layer: "music",
    label: "Mystery",
    blurb: "Something does not add up and they have noticed.",
    gain: 0.35,
  },
  {
    id: "tension",
    layer: "music",
    label: "Tension",
    blurb: "It has not gone wrong yet, and it is going to.",
    gain: 0.35,
  },
  {
    id: "dread",
    layer: "music",
    label: "Dread",
    blurb: "The scene where they should have run.",
    gain: 0.35,
  },
  {
    id: "battle",
    layer: "music",
    label: "Battle",
    blurb: "A fight worth rolling initiative for.",
    gain: 0.35,
    bedUnder: 0.35,
  },
  {
    id: "boss",
    layer: "music",
    label: "The big one",
    blurb: "The fight the campaign has been walking towards.",
    gain: 0.35,
    bedUnder: 0.35,
  },
  {
    id: "chase",
    layer: "music",
    label: "Chase",
    blurb: "Someone is running and someone else is closing.",
    gain: 0.35,
  },
  {
    id: "triumph",
    layer: "music",
    label: "Triumph",
    blurb: "They won and everyone should hear about it.",
    gain: 0.35,
  },
  {
    id: "sorrow",
    layer: "music",
    label: "Sorrow",
    blurb: "A death, a betrayal, or the cost coming due.",
    gain: 0.35,
  },
  {
    id: "travel",
    layer: "music",
    label: "On the road",
    blurb: "Miles passing under them without incident.",
    gain: 0.35,
  },
  {
    id: "festive",
    layer: "music",
    label: "Festival",
    blurb: "A feast, a fair, a wedding, a coronation.",
    gain: 0.35,
  },
];

// ---- stings: one thing, once ----

const STINGS: AmbienceCue[] = [
  {
    id: "thunder",
    layer: "sting",
    label: "Thunderclap",
    blurb: "Close enough to feel.",
    gain: 0.28,
  },
  {
    id: "door_slam",
    layer: "sting",
    label: "Door slams",
    blurb: "The way out just stopped being one.",
    gain: 0.7,
  },
  {
    id: "door_creak",
    layer: "sting",
    label: "Door creaks open",
    blurb: "Low wooden groan in two parts.",
    gain: 0.7,
  },
  {
    id: "roar",
    layer: "sting",
    label: "Eldritch moan",
    blurb: "An alien, otherworldly call from something in the dark.",
    gain: 0.4,
    startle: true,
  },
  {
    id: "wolf_howl",
    layer: "sting",
    label: "Wolves",
    blurb: "A howl, then answers from three directions.",
    gain: 0.7,
  },
  {
    id: "horn",
    layer: "sting",
    label: "War horn",
    blurb: "Someone has called for help, or for blood.",
    gain: 0.7,
  },
  {
    id: "bell",
    layer: "sting",
    label: "Bell",
    blurb: "A single toll, and everyone stops talking.",
    gain: 0.7,
  },
  {
    id: "gong",
    layer: "sting",
    label: "Gong",
    blurb: "One deep metal strike rings out for several seconds.",
    gain: 0.7,
  },
  {
    id: "scream",
    layer: "sting",
    label: "Scream",
    blurb: "From somewhere they have not been yet.",
    gain: 0.6,
    startle: true,
  },
  {
    // The same recording as "scream", from where it is already loud
    // (src/lib/ambience/sources.json): that one swells for a second, which
    // suits a cry down a corridor and lands late under a sudden picture.
    id: "scream_close",
    layer: "sting",
    label: "Scream, close",
    blurb: "Right here, with no warning.",
    gain: 0.7,
    startle: true,
  },
  {
    id: "sword_clash",
    layer: "sting",
    label: "Steel on steel",
    blurb: "The moment a talk became a fight.",
    gain: 0.7,
  },
  {
    id: "magic_cast",
    layer: "sting",
    label: "A spell lands",
    blurb: "Whatever that was, it worked.",
    gain: 0.7,
  },
  {
    id: "coin",
    layer: "sting",
    label: "Coin",
    blurb: "Payment, bribe, or a purse hitting a table.",
    gain: 0.4,
  },
  {
    id: "crow",
    layer: "sting",
    label: "Crows",
    blurb: "They lift off all at once, which is never nothing.",
    gain: 0.7,
  },
  {
    id: "heartbeat",
    layer: "sting",
    label: "Heartbeat",
    blurb: "For the pause before a death save.",
    gain: 0.7,
  },
  {
    id: "chain",
    layer: "sting",
    label: "Chains",
    blurb: "A chain rattles fast and stops with a sharp clink.",
    gain: 0.7,
  },
  {
    id: "splash",
    layer: "sting",
    label: "Splash",
    blurb: "Someone or something went in.",
    gain: 0.7,
  },
  // ---- effect stings: played by the board from a resolved outcome ----
  // These are never inferred from narration.
  // The FX planner names them (src/lib/battlemap/fx-plan.ts) and the human
  // DM may fire any of them by hand like the rest.
  {
    id: "hit_melee",
    layer: "sting",
    label: "Blade lands",
    blurb: "A weapon connects.",
    gain: 0.55,
  },
  {
    id: "hit_ranged",
    layer: "sting",
    label: "Arrow strikes",
    blurb: "An arrow or a bolt finds its mark.",
    gain: 0.55,
  },
  {
    id: "hit_crit",
    layer: "sting",
    label: "Critical hit",
    blurb: "A blow that lands harder than the rest.",
    gain: 0.7,
  },
  {
    id: "swing_miss",
    layer: "sting",
    label: "Swing and a miss",
    blurb: "Air, and nothing else.",
    gain: 0.45,
  },
  {
    id: "spell_fire",
    layer: "sting",
    label: "Fire spell",
    blurb: "A rush of flame.",
    gain: 0.6,
  },
  {
    id: "spell_cold",
    layer: "sting",
    label: "Cold spell",
    blurb: "Frost crackling over everything.",
    gain: 0.6,
  },
  {
    id: "spell_thunder",
    layer: "sting",
    label: "Lightning spell",
    blurb: "A crack that rattles teeth.",
    gain: 0.6,
  },
  {
    id: "spell_radiant",
    layer: "sting",
    label: "Radiant spell",
    blurb: "A chord of light.",
    gain: 0.6,
  },
  {
    id: "spell_dark",
    layer: "sting",
    label: "Dark spell",
    blurb: "Supernatural hissing moan trailing into cavernous echo.",
    gain: 0.6,
  },
  {
    id: "heal",
    layer: "sting",
    label: "Healing",
    blurb: "Warm airy choir and bright rising chime.",
    gain: 0.55,
  },
  {
    id: "death",
    layer: "sting",
    label: "A death",
    blurb: "Low and final.",
    gain: 0.6,
  },
  {
    id: "door_locked",
    layer: "sting",
    label: "Locked door",
    blurb: "Clean two-part metallic catch.",
    gain: 0.6,
  },
  {
    id: "door_secret",
    layer: "sting",
    label: "Secret door",
    blurb: "Stone grinding where there was no door.",
    gain: 0.6,
  },
  {
    id: "thud",
    layer: "sting",
    label: "Thud",
    blurb: "Something heavy meets the ground.",
    gain: 0.6,
  },
  {
    id: "turn",
    layer: "sting",
    label: "Your turn",
    blurb: "A short chime for the person whose turn it is.",
    gain: 0.4,
  },
  sound("sting", "beast_roar", "Beast roar", "roar", "A low grunt swells into a full, throaty animal roar.", 0.65, true),
  sound("sting", "dragon_roar", "Dragon roar", "roar", "A hiss gives way to a short, rasping reptilian roar.", 0.65, true),
  sound("sting", "beast_growl", "Beast growl", "wolf_howl", "A low dog growl builds and cuts off cleanly.", 0.58),
  sound("sting", "monster_snarl", "Monster snarl", "roar", "A wet snarl ends in a rasp.", 0.65, true),
  sound("sting", "undead_groan", "Undead groan", "death", "A pained moaning bellow.", 0.65),
  sound("sting", "wings_large", "Large wings", "wind", "Three deep, regular air beats.", 0.65),
  sound("sting", "horse_neigh", "Horse neigh", "travel", "A loud rising clear horse neigh and snort.", 0.65),
  sound("sting", "serpent_hiss", "Serpent hiss", "swamp", "Sharp rhythmic snake-like hiss.", 0.65),
  sound("sting", "insect_swarm", "Insect swarm", "jungle", "Dense swarm buzz with close flybys.", 0.65),
  sound("sting", "monster_screech", "Monster screech", "roar", "A fierce, raspy shriek dies away into a rumble.", 0.5, true),
  sound("sting", "giant_footsteps", "Giant footsteps", "thud", "Two distant booms leave a long rumbling echo.", 0.65),
  sound("sting", "bones_rattle", "Bones rattle", "crypt", "Dry clattering heap of hard objects scraping and tumbling.", 0.65),
  sound("sting", "evil_laugh", "Evil laugh", "dread", "A low, wheezing chuckle.", 0.65),
  sound("sting", "footsteps_approaching", "Heels in a hallway", "dungeon", "Sharp heel clicks echo down a corridor, getting closer.", 0.65),
  sound("sting", "footsteps_running", "Light running steps", "chase", "Quick, light footfalls on wet grass, suited to a small runner.", 0.65),
  sound("sting", "door_knock", "Door knock", "door_slam", "Three hollow evenly spaced knocks.", 0.65),
  sound("sting", "lock_unlock", "Lock opens", "door_locked", "Latch turns, rattles and engages.", 0.65),
  sound("sting", "chest_open", "Chest open", "coin", "Heavy mechanism clicks in two stages.", 0.65),
  sound("sting", "trap_trigger", "Trap trigger", "door_secret", "Short mechanical clack.", 0.65),
  sound("sting", "stone_collapse", "Stone collapse", "ruins", "Bass rumble, then tumbling stone-like impacts.", 0.65),
  sound("sting", "glass_break", "Glass break", "hit_crit", "Dramatic sheet of glass shattering and scattering.", 0.65),
  sound("sting", "wood_break", "Wood break", "door_slam", "A sharp crack followed by little hard fragments.", 0.65),
  sound("sting", "branch_snap", "Branch snap", "forest", "One crisp woody snap with a tiny rattle.", 0.65),
  sound("sting", "bush_rustle", "Bush rustle", "deep_forest", "Leaves rustle suddenly nearby.", 0.65),
  sound("sting", "portcullis", "Portcullis", "keep", "Gate-like rattle then a separate final slam.", 0.65),
  sound("sting", "earth_rumble", "Earth rumble", "mountain", "A thin whine over a distant rumble.", 0.65),
  sound("sting", "bridge_creak", "Bridge creak", "door_creak", "Low wood strains and knocks in several rough creaks.", 0.65),
  sound("sting", "water_drip", "Water drip", "splash", "Two plinks hanging in a very long high echo.", 0.65),
  sound("sting", "parchment_unroll", "Parchment unroll", "library", "Paper-like shuffle and a light tap.", 0.65),
  sound("sting", "arrow_release", "Arrow released", "hit_ranged", "A short tight swish and tick.", 0.65),
  sound("sting", "shield_block", "Shield block", "sword_clash", "A weapon is stopped short by a shield.", 0.65),
  sound("sting", "blade_draw", "Blade draw", "sword_clash", "Bright metal scrape into a sharp ring.", 0.65),
  sound("sting", "armor_clatter", "Armor clatter", "chain", "Several clangs as metal hits the ground.", 0.65),
  sound("sting", "body_fall", "Body fall", "thud", "A heavy thump and a shuffle.", 0.65),
  sound("sting", "heavy_impact", "Heavy impact", "hit_melee", "Single meaty hard hit.", 0.65),
  sound("sting", "whip_crack", "Whip crack", "swing_miss", "Brief airy sweep and loud snapping report.", 0.65),
  sound("sting", "explosion", "Explosion", "spell_fire", "Very forceful burst with low rumble and trailing debris.", 0.5),
  sound("sting", "battle_cry", "Battle cry", "battle", "A brief, distant shout from a few fighters.", 0.65),
  sound("sting", "group_battle_cry", "Group battle cry", "battle", "A handful of low voices shout together.", 0.65),
  sound("sting", "portal_open", "Portal open", "arcane", "Shimmering synth chord swells and sweeps upward.", 0.65),
  sound("sting", "teleport", "Teleport", "magic_cast", "Sharp rising rushing shriek then dispersing air.", 0.5),
  sound("sting", "spell_shield", "Magic shield", "spell_radiant", "A low musical hum under a rising, ghostly moan.", 0.65),
  sound("sting", "spell_dispel", "Dispel magic", "magic_cast", "A reversed shimmer dissolving into a puff of air.", 0.65),
  sound("sting", "spell_psychic", "Psychic spell", "dread", "Indistinct whispers under a high, eerie whine.", 0.5),
  sound("sting", "spell_acid", "Acid spell", "splash", "A hot sizzle with little pops.", 0.5),
  sound("sting", "spell_poison", "Poison spell", "swamp", "A pressurised hiss escapes in pulses.", 0.5),
  sound("sting", "spell_summon", "Summoning", "magic_cast", "Shimmer and whoosh resolving to deep bass.", 0.65),
  sound("sting", "spell_transform", "Transformation", "arcane", "Wet bubbling passes into a throaty growl.", 0.65),
  sound("sting", "curse", "Curse", "spell_dark", "Distant chanting and breathy whispers over a throbbing bass.", 0.65),
  sound("sting", "divine_presence", "Divine presence", "temple", "A rising choir over a shining chime.", 0.65),
  sound("sting", "magic_pulse", "Magic pulse", "magic_cast", "One breathy ringing shimmer.", 0.65),
  sound("sting", "whisper_distant", "Distant whispers", "mystery", "Several distant unsettling childlike voices and squeals.", 0.65),
  sound("sting", "breathing_close", "Close breathing", "heartbeat", "Several close human pants with audible air noise.", 0.65),
  sound("sting", "laughter_creepy", "Echoing laugh", "dread", "Man inhales sharply then laughs with a long echo.", 0.65),
  sound("sting", "horror_sting", "Horror sting", "scream_close", "A mass of spectral screaming voices rises and dies away.", 0.5, true),
  sound("sting", "ominous_boom", "Ominous boom", "thunder", "Descending bass pulse with a tremulous deep tail.", 0.65),
  sound("sting", "crying_distant", "Distant crying", "sorrow", "Two wavering sobs from far away.", 0.65),
  sound("sting", "banshee_wail", "Banshee wail", "scream", "Shrill scream spirals down in echoes.", 0.5, true),
  sound("sting", "scratching", "Scratching", "crypt", "Three scraping, almost rattling strokes.", 0.65),
  sound("sting", "crowd_gasp", "Crowd gasp", "crowd", "Several voices gasp at once.", 0.65),
  sound("sting", "crowd_cheer", "Crowd cheer", "festive", "Clear audience applause with loud cheers and whistles.", 0.65),
  sound("sting", "crowd_panic", "Crowd panic", "crowd", "Distant shrieks in a wash of raised voices.", 0.65),
  sound("sting", "human_gasp", "Human gasp", "scream", "One long, breathy gasp.", 0.65),
  sound("sting", "cannon", "Cannon", "thunder", "One heavy gun fires and the echo rolls away.", 0.65),
  sound("sting", "toast", "A toast", "tavern", "Glasses and mugs knock together.", 0.65),
  sound("sting", "drink", "Drinking a potion", "heal", "A cork comes out and somebody swallows.", 0.6),
  sound("sting", "quill", "Pen on paper", "library", "A pen hurries across paper.", 0.6),
  sound("sting", "dig", "Digging", "thud", "A shovel bites into earth.", 0.6),
  sound("sting", "horse_gallop", "Gallop", "travel", "Hooves at full stretch over hard ground.", 0.6),
  sound("sting", "anvil", "Anvil strike", "forge", "A hammer rings on an anvil.", 0.6),
  sound("sting", "applause", "Applause", "festive", "A small audience claps.", 0.6),
];

// Creature voices, movement and encounter cues. Apart from the rest because
// the GM's tool does not list them (ambience-tools.ts): a fight hands the
// storyteller the ones its creatures call for, and sixty-four more ids in
// every call took a 48K local model's window below what the game needs.
const CREATURE_STINGS: AmbienceCue[] = [
  // The guns are here too: an attack plays its own (battlemap/fx-plan.ts).
  sound("sting", "gunshot", "Gunshot", "hit_ranged", "A single shot and its echo.", 0.55),
  sound("sting", "energy_shot", "Energy weapon", "spell_thunder", "A charge leaves the barrel with a snap.", 0.55),
  sound("sting", "gun_reload", "Gun reload", "chain", "Metal slides, clicks and locks.", 0.6),
  sound("sting", "arena_roar", "Arena roar", "crowd", "A stadium erupts in a single wave of cheering.", 0.49),
  sound("sting", "drone_pass", "Small drone pass", "chase", "A small quadcopter darts past with a brief rising whine.", 0.46),
  sound("sting", "heavy_drone", "Heavy drone flyby", "battle", "A deep rotor pulse swells beneath a passing jet.", 0.56),
  sound("sting", "boots_walking", "Walking boots", "dungeon", "Three measured boot steps with a firm heel and a scuff.", 0.55),
  sound("sting", "paws_running", "Running paws", "wolf_howl", "A dog bounds past over grass, close and fast.", 0.56),
  sound("sting", "shambling_steps", "Shambling steps", "crypt", "Uneven footfalls with a dragging scrape between them.", 0.54),
  sound("sting", "servo_move", "Servo movement", "forge", "A motor whirs and stops against a mechanical catch.", 0.47),
  sound("sting", "boots_running", "Running boots", "chase", "A short burst of adult running strides on a hard surface.", 0.55),
  sound("sting", "rat_squeak", "Rat squeaks", "sewer", "Several sharp little squeaks in quick succession.", 0.44),
  sound("sting", "electric_arc", "Electrical arc", "thunder", "A brief electrical buzz breaks into sharp snapping sparks.", 0.5),
  sound("sting", "heavy_electric_arc", "Heavy electrical arc", "thunder", "A rising electrical buzz breaks into a thunderous crack and trailing sparks.", 0.375),
  sound("sting", "armor_steps", "Armored steps", "sword_clash", "Measured boots accompanied by the clink of mail and shifting plates.", 0.54),
  sound("sting", "footsteps_soft", "Quiet footsteps", "dungeon", "Three light shoe contacts with very little echo.", 0.44),
  sound("sting", "legs_skitter", "Skittering legs", "cave", "Many tiny rapid taps move past and stop.", 0.5),
  sound("sting", "shallow_wading", "Shallow wading", "splash", "Feet push through a puddle with small splashes and trailing drips.", 0.54),
  sound("sting", "heavy_tread", "Heavy tread", "thud", "Three slow, close footfalls with weight behind them.", 0.59),
  sound("sting", "wings_small", "Small wings", "forest", "A short flutter of individual wingbeats.", 0.54),
  sound("sting", "wings_insect", "Insect wings", "swamp", "A single set of wings buzzes and flutters past.", 0.45),
  sound("sting", "steam_vent", "Steam vent", "forge", "A mechanical click gives way to a short rush of steam.", 0.48),
  sound("sting", "clockwork_turn", "Clockwork winding", "forge", "A lever turns, gears chatter and the catch engages.", 0.52),
  sound("sting", "digital_glitch", "Digital glitch", "arcane", "An electronic signal skips, distorts and cuts out.", 0.45),
  sound("sting", "hydraulic_step", "Hydraulic step", "forge", "A piston extends with a whine and a heavy joint locks into place.", 0.54),
  sound("sting", "slime_slide", "Slime sliding", "sewer", "A wet mass stretches and peels away with a sticky pop.", 0.53),
  sound("sting", "many_heads", "Overlapping growls", "roar", "Three different throats growl over one another.", 0.58),
  sound("sting", "many_hisses", "Overlapping hisses", "swamp", "A succession of hisses rises over a low rasp.", 0.49),
  sound("sting", "water_surge", "Surging water", "splash", "Water churns, swells and washes away.", 0.54),
  sound("sting", "mandibles_click", "Clicking mandibles", "swamp", "A hard, irregular series of insect-like clicks.", 0.49),
  sound("sting", "wrappings_drag", "Dragging wrappings", "crypt", "Several dry folds of cloth scrape and drag.", 0.46),
  sound("sting", "roots_creak", "Creaking roots", "forest", "Wood strains, fibres crackle and a branch groans.", 0.53),
  sound("sting", "burrow_pass", "Burrowing", "cave", "Displaced gravel rolls over a deep moving rumble.", 0.55),
  sound("sting", "small_chatter", "Creature chatter", "cave", "A short, throaty chattering call with a higher reply.", 0.51),
  sound("sting", "siren_song", "Siren song", "arcane", "A soft, wordless vocal chord hangs in the air.", 0.51),
  sound("sting", "maw_snap", "Snapping jaws", "thud", "A wet intake ends in a sharp chomp.", 0.53),
  sound("sting", "hound_bark", "Hound bark", "wolf_howl", "A close warning bark trails off into a growl.", 0.55),
  sound("sting", "radio_static", "Radio static", "arcane", "A radio signal breaks through a burst of interference.", 0.42),
  sound("sting", "wind_howl", "Howling gust", "wind", "A high gust builds to a hollow howl and fades.", 0.45),
  sound("sting", "solo_yell", "Lone battle yell", "battle", "One fighter bellows without words.", 0.52),
  sound("sting", "bull_snort", "Bull snort", "roar", "Forceful nasal snorts with a deeper grunt underneath.", 0.57),
  sound("sting", "cloth_flap", "Heavy cloth", "chase", "A sheet of fabric unfurls with a low snap.", 0.51),
  sound("sting", "kit_shift", "Shifting gear", "chain", "Leather flexes and small metal fittings clink.", 0.49),
  sound("sting", "mechanical_growl", "Mechanical growl", "wolf_howl", "A canine warning growl with a motor turning underneath.", 0.54),
  sound("sting", "jackal_yelp", "Wild canine yelp", "wolf_howl", "A high, laughing series of wild canine barks.", 0.47),
  sound("sting", "injector_hiss", "Injector hiss", "heal", "A plunger clicks and releases a short puff of air.", 0.5),
  sound("sting", "turbine_flyby", "Turbine flyby", "battle", "A large aircraft roars overhead and recedes.", 0.55),
  sound("sting", "cloak_shift", "Cloaking field", "arcane", "A rising electronic sweep breaks up and disappears.", 0.48),
  sound("sting", "living_flame", "Living flame", "spell_fire", "A broad rush of fire settles into crackling sparks.", 0.53),
  sound("sting", "colossal_call", "Colossal bellow", "roar", "A deep bellow rolls into a long, rough roar.", 0.58),
  sound("sting", "watch_whistle", "Watch whistle", "horn", "Two sharp signals from a metal whistle.", 0.39),
  sound("sting", "charge_up", "Weapon charging", "spell_thunder", "A rising electronic note vibrates with electrical energy.", 0.48),
  sound("sting", "rail_pass", "Rail pass", "forge", "A distant metallic warning and a rush of passing steel.", 0.51),
  sound("sting", "loom_cycle", "Loom shuttle", "forge", "A wooden shuttle slides and knocks against the frame.", 0.5),
  sound("sting", "ritual_murmur", "Ritual humming", "temple", "A deep, wordless hum rises and falls in pitch.", 0.49),
  sound("sting", "heavy_engine", "Heavy engine", "forge", "A diesel engine revs once under load.", 0.57),
  sound("sting", "raptor_cry", "Hawk cry", "crow", "A hawk calls twice with a short echo.", 0.45),
  sound("sting", "owl_bellow", "Owl bellow", "forest", "A low hoot breaks into a coarse, rising bellow.", 0.55),
  sound("sting", "wyrmling_call", "Wyrmling call", "roar", "A short, high rasp with a growling tail.", 0.55),
  sound("sting", "boar_grunt", "Boar grunt", "forest", "Two short, guttural pig grunts.", 0.54),
  sound("sting", "vial_clink", "Vial clink", "heal", "A stopper pops and small glass bottles knock together.", 0.48),
  sound("sting", "ad_chime", "Advertising chime", "bell", "Three bright rising notes with a hint of distortion.", 0.42),
  sound("sting", "microbots_unfold", "Microbots unfolding", "forge", "Several tiny motors open and click into place.", 0.49),
  sound("sting", "foghorn_call", "Foghorn", "horn", "A low maritime horn hangs over the water.", 0.53),
  sound("sting", "shutter_click", "Camera shutter", "door_locked", "A mechanical shutter trips with a crisp double click.", 0.52),
  sound("sting", "watch_tick", "Watch ticking", "turn", "Three short, isolated ticks.", 0.44),
  sound("sting", "oar_stroke", "Oar stroke", "splash", "An oar dips, pulls and clears the water.", 0.53),
];

export const AMBIENCE_CUES: AmbienceCue[] = [...BEDS, ...MUSIC, ...STINGS, ...CREATURE_STINGS];

export const BED_CUES = BEDS;
export const MUSIC_CUES = MUSIC;
export const STING_CUES = [...STINGS, ...CREATURE_STINGS];

const BY_ID = new Map(AMBIENCE_CUES.map((cue) => [cue.id, cue]));

export function cueById(id: string): AmbienceCue | null {
  return BY_ID.get((id ?? "").trim()) ?? null;
}

export function cuesForLayer(layer: AmbienceLayer): AmbienceCue[] {
  return AMBIENCE_CUES.filter((cue) => cue.layer === layer);
}

// Ids only, for a zod enum or a tool's `enum` list.
export function cueIds(layer: AmbienceLayer): string[] {
  return cuesForLayer(layer).map((cue) => cue.id);
}

// A weapon's own sounds and the next turn's chime, which play by themselves
// (battlemap/fx-plan.ts, SessionView.tsx): offered as well, they were heard
// twice. The second line is the host's panel's alone, because every id listed
// costs a local model's window room.
const NOT_LISTED = new Set([
  "hit_melee", "hit_ranged", "hit_crit", "swing_miss", "turn",
  "cannon", "toast", "drink", "quill", "dig", "horse_gallop", "anvil", "applause",
]);

// The one-shots a storyteller picks from at any moment, without the creature
// cues a fight suggests by name.
export function sceneStingIds(): string[] {
  return STINGS.map((cue) => cue.id).filter((id) => !NOT_LISTED.has(id));
}

// `{ value, label }` options for a console select. The empty option is the
// caller's business: silence means different things per layer.
export function cueOptions(layer: AmbienceLayer): Array<{ value: string; label: string }> {
  return cuesForLayer(layer).map((cue) => ({ value: cue.id, label: cue.label }));
}

// The beds that name a kind of place: what move_party, update_location and
// the map tools offer as a place's scene. The sky and the clock are left
// out: rain, storms and wind follow the campaign's weather by themselves
// (followWeatherAmbience), and a place stored as one would replay it after
// the sky cleared.
const NOT_PLACES = new Set(["snowstorm", "wind", "rain", "storm", "night"]);

// How loud a bed plays under the music on top of it, 0..1. The music is the
// scene's and the bed is only its place, so a bed with a tune of its own
// goes silent under any music (#1685). An ordinary bed drops under music
// that sets bedUnder (a fight's) and otherwise stays where the table set it:
// rain under calm music is one song, and the rain is wanted.
export function bedUnderMusic(tune: boolean, musicId: string | null): number {
  if (!musicId) return 1;
  return tune ? 0 : cueById(musicId)?.bedUnder ?? 1;
}

export function sceneIds(): string[] {
  return cueIds("bed").filter((id) => !NOT_PLACES.has(id));
}

// The ground a fight may name for its map, when it is not the place's own.
// These are left out: a party walks into one first (move_party has them all),
// the map follows the place they stand in, and a second full list cost a 48K
// window its room.
const WALKED_INTO = new Set([
  "neon_city", "engine_room", "starship", "workshop", "kitchen", "train_car", "stable", "wasteland", "arena", "alchemy_lab",
]);

export function fightSceneIds(): string[] {
  return sceneIds().filter((id) => !WALKED_INTO.has(id));
}

export function sceneOptions(): Array<{ value: string; label: string }> {
  return cueOptions("bed").filter((option) => !NOT_PLACES.has(option.value));
}
