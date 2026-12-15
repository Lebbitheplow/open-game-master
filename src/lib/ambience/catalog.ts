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
  // Plain words for the sound, which scripts/fetch-ambience.mjs adds to its
  // search of the sound archives after `search`. Nothing reads a place or a
  // narration with them: a place's bed is its kind, set by the tools.
  keywords: string[];
  // What scripts/fetch-ambience.mjs searches the archives for. Ordered best
  // first; the script takes the first query that returns a usable file.
  search: string[];
  // Per-cue trim, 0..1, applied on top of the listener's own volume. Beds
  // sit under music, which sits under a sting, because a room tone that
  // competes with narration is a room tone nobody keeps switched on.
  gain: number;
  // What scripts/generate-ambience.mjs asks a music model for when the
  // archives have nothing. Beds and music only: a sting is one beat, and
  // the models that make them make ten seconds at the least.
  prompt?: string;
  // Music only: how loud the bed sits under this cue, 0..1. A fight's music
  // leads and the room stays behind it; unset is the bed at its own level.
  bedUnder?: number;
  // Beds only: a pack can carry a tune of its own (the old tavern's lute
  // and singing). Under a fight's music it falls silent, because two tunes
  // at once is what #929 heard: the tavern still playing under the battle.
  tune?: boolean;
  // Stings only: the sudden sound of something that is suddenly there. A
  // Game Master's picture played with one in the same turn is a pop scare
  // at a table that plays them (src/lib/dm/scare.ts). A thunderclap or a
  // slammed door with a picture is weather or a house, not a face at the
  // glass.
  startle?: boolean;
};

// ---- beds: where the party is ----

// The label also supplies a plain search term if an operator wants
// another take. Each effect has its own id even when the artwork is shared.
function sound(layer: "bed" | "sting", id: string, label: string, glyph: string, blurb: string, gain: number, startle = false): AmbienceCue {
  const words = label.toLowerCase();
  return {
    id, layer, label, glyph, blurb, gain,
    keywords: words.split(" "),
    search: [words + (layer === "bed" ? " ambience" : " sound effect")],
    ...(startle ? { startle } : {}),
  };
}

const BEDS: AmbienceCue[] = [
  {
    id: "dungeon",
    layer: "bed",
    label: "Dungeon",
    blurb: "Cold stone corridors, a far-off drip, the room breathing.",
    keywords: ["dungeon", "corridor", "vault", "oubliette", "catacomb", "undercroft", "cell block"],
    search: ["dungeon ambience loop", "stone corridor drip ambience"],
    gain: 0.5,
    prompt: "dark dungeon ambience, cold stone corridor, distant water drips, low cavernous room tone, faint chains, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "cave",
    layer: "bed",
    label: "Cave",
    blurb: "Dripping water in a wide dark space, air moving through rock.",
    keywords: ["cave", "cavern", "grotto", "hollow", "chasm", "fissure"],
    search: ["cave ambience water drips", "cavern ambience loop"],
    gain: 0.5,
    prompt: "cave ambience, water dripping into pools, deep echo, slow air moving through rock, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "crypt",
    layer: "bed",
    label: "Crypt",
    blurb: "Tomb silence with something shifting in it.",
    keywords: ["crypt", "tomb", "mausoleum", "ossuary", "sepulchre", "barrow"],
    search: ["crypt ambience", "tomb ambience dark"],
    gain: 0.45,
    prompt: "crypt ambience, tomb silence with a low subterranean hum, faint dust shifting, occasional distant creak, no music, no melody, dark drone texture, seamless loop",
  },
  {
    id: "sewer",
    layer: "bed",
    label: "Sewer",
    blurb: "Running filth, echoing brick, rats where you cannot see them.",
    keywords: ["sewer", "drain", "culvert", "cistern", "aqueduct"],
    search: ["sewer ambience water echo", "underground drain ambience"],
    gain: 0.45,
    prompt: "sewer ambience, running water in a brick tunnel, dripping, echoing drips, rats scurrying, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "mine",
    layer: "bed",
    label: "Mine",
    blurb: "Spaced metal blows and bright distant water drips.",
    keywords: ["mine", "mineshaft", "shaft", "quarry", "excavation", "seam"],
    search: ["mine ambience pickaxe", "underground mine ambience"],
    gain: 0.45,
    prompt: "underground mine ambience, creaking timbers, distant pickaxe strikes, dripping water, low rumble, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "ruins",
    layer: "bed",
    label: "Ruins",
    blurb: "Crows call over rising gusts of wind.",
    keywords: ["ruin", "ruins", "ruined", "rubble", "derelict", "abandoned", "overgrown"],
    search: ["ruins ambience wind", "abandoned stone ruins ambience"],
    gain: 0.45,
    prompt: "ancient ruins ambience, wind through broken stone walls, distant birds, dry leaves, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "temple",
    layer: "bed",
    label: "Temple",
    blurb: "A high vaulted hush, distant voices at prayer.",
    keywords: ["temple", "shrine", "cathedral", "chapel", "sanctum", "monastery", "altar"],
    search: ["cathedral ambience chant", "temple ambience reverb"],
    gain: 0.4,
    prompt: "temple ambience, vast vaulted reverb, distant soft choir chant, slow deep bell, incense hush, minimal, meditative, seamless loop",
  },
  {
    id: "forest",
    layer: "bed",
    label: "Forest",
    blurb: "Birdsong, leaves moving, a wood going about its day.",
    keywords: ["forest", "wood", "woods", "woodland", "grove", "thicket", "copse", "glade"],
    search: ["forest ambience birds", "woodland ambience daytime"],
    gain: 0.5,
    prompt: "daytime forest ambience, birdsong, leaves rustling in a light breeze, distant woodpecker, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "deep_forest",
    layer: "bed",
    label: "Night forest",
    blurb: "Crickets, owl and distant eerie cackling over a windy wash.",
    keywords: ["dark forest", "deep wood", "old forest", "night forest", "blackwood"],
    search: ["night forest ambience owls", "forest at night ambience insects"],
    gain: 0.5,
    prompt: "night forest ambience, owls, crickets, insects, creaking branches in wind, distant animal calls, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "jungle",
    layer: "bed",
    label: "Jungle",
    blurb: "Wet heat, insects in layers, birds that sound like screams.",
    keywords: ["jungle", "rainforest", "canopy", "tropical"],
    search: ["jungle ambience birds insects", "rainforest ambience loop"],
    gain: 0.5,
    prompt: "dense jungle ambience, layered insects, exotic birds, dripping humidity, distant monkeys, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "swamp",
    layer: "bed",
    label: "Swamp",
    blurb: "Frogs, flies, and water that will not hold your weight.",
    keywords: ["swamp", "marsh", "bog", "fen", "mire", "moor", "wetland"],
    search: ["swamp ambience frogs", "marsh ambience night"],
    gain: 0.5,
    prompt: "swamp ambience, frogs croaking, buzzing flies, bubbling water, reeds in wind, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "desert",
    layer: "bed",
    label: "Desert",
    blurb: "Dry wind over sand and nothing else at all.",
    keywords: ["desert", "dune", "dunes", "sand", "wasteland", "badlands", "oasis", "arid"],
    search: ["desert wind ambience", "sand dunes wind ambience"],
    gain: 0.5,
    prompt: "desert ambience, dry wind over sand dunes, faint grit hiss, vast emptiness, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "mountain",
    layer: "bed",
    label: "Mountains",
    blurb: "Strong gusts sweep past on an exposed ridge.",
    keywords: ["mountain", "peak", "summit", "ridge", "cliff", "crag", "pass", "highland"],
    search: ["mountain wind ambience", "high altitude wind ambience"],
    gain: 0.5,
    prompt: "high mountain ambience, thin steady wind over bare rock, distant eagle cry, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "tundra",
    layer: "bed",
    label: "Frozen waste",
    blurb: "Driving snow and cold that has weight to it.",
    keywords: ["tundra", "glacier", "frozen", "ice", "snow", "arctic", "blizzard", "frostbite"],
    search: ["blizzard ambience wind snow", "arctic wind ambience"],
    gain: 0.5,
    prompt: "arctic blizzard ambience, howling wind, driving snow, ice creaking, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "plains",
    layer: "bed",
    label: "Open country",
    blurb: "Grass moving, larks overhead, a long way to anywhere.",
    keywords: ["plain", "plains", "meadow", "field", "fields", "steppe", "grassland", "moorland", "heath"],
    search: ["meadow ambience wind grass birds", "open field ambience"],
    gain: 0.5,
    prompt: "open grassland ambience, wind in tall grass, skylarks overhead, distant cattle, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "river",
    layer: "bed",
    label: "River",
    blurb: "Steady close clear stream with bright bubbling.",
    keywords: ["river", "stream", "brook", "creek", "ford", "riverbank", "rapids"],
    search: ["river ambience flowing water", "stream ambience loop"],
    gain: 0.5,
    prompt: "river ambience, steady flowing water over stones, gentle rapids, riverside birds, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "waterfall",
    layer: "bed",
    label: "Waterfall",
    blurb: "Falling water loud enough to talk under.",
    keywords: ["waterfall", "cascade", "falls", "cataract"],
    search: ["waterfall ambience", "cascade water ambience"],
    gain: 0.45,
    prompt: "waterfall ambience, heavy falling water, roar and mist, wet rocks, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "coast",
    layer: "bed",
    label: "Coast",
    blurb: "Surf on shingle and gulls arguing about it.",
    keywords: ["coast", "shore", "beach", "sea", "ocean", "cliffs", "harbour", "harbor", "cove", "tide"],
    search: ["ocean waves ambience gulls", "sea shore ambience loop"],
    gain: 0.5,
    prompt: "sea coast ambience, waves breaking on shingle, gulls, offshore wind, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "ship",
    layer: "bed",
    label: "Aboard ship",
    blurb: "Timbers working, rigging, and the sea under everything.",
    keywords: ["ship", "deck", "galleon", "schooner", "sail", "vessel", "boat", "caravel"],
    search: ["sailing ship ambience creaking", "wooden ship deck ambience sea"],
    gain: 0.5,
    prompt: "sailing ship ambience, creaking wooden hull, rigging and ropes, canvas flapping, sea under everything, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "underwater",
    layer: "bed",
    label: "Underwater",
    blurb: "Everything muffled, everything slow, bubbles going up.",
    keywords: ["underwater", "submerged", "flooded", "sunken", "depths", "drowned"],
    search: ["underwater ambience bubbles", "submerged ambience loop"],
    gain: 0.45,
    prompt: "underwater ambience, muffled deep water, slow bubbles rising, low pressure hum, no music, no melody, drone texture, seamless loop",
  },
  {
    id: "town",
    layer: "bed",
    label: "Village",
    blurb: "Carts, chickens, hammering, a dog making its case.",
    keywords: ["village", "hamlet", "town", "settlement", "outpost", "farmstead", "commons"],
    search: ["medieval village ambience", "small town ambience carts"],
    gain: 0.45,
    prompt: "medieval village ambience, cart wheels, chickens, distant hammering, a barking dog, villagers chatting, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "city",
    layer: "bed",
    label: "City street",
    blurb: "A street with too many people on it and traffic of some kind.",
    keywords: ["city", "street", "district", "quarter", "boulevard", "metropolis", "slum", "alley"],
    search: ["medieval city street ambience", "busy street ambience crowd"],
    gain: 0.45,
    prompt: "medieval city street ambience, busy crowd walla, carts and horses, street vendors calling, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "market",
    layer: "bed",
    label: "Market",
    blurb: "Hawkers, haggling, livestock, someone dropping something.",
    keywords: ["market", "bazaar", "fair", "souk", "stalls", "marketplace", "trading post"],
    search: ["medieval market ambience crowd", "bazaar ambience vendors"],
    gain: 0.45,
    prompt: "medieval market ambience, hawkers shouting wares, haggling crowd, livestock, coins and crates, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "crowd",
    layer: "bed",
    label: "Crowd",
    blurb: "A press of people close enough to touch you.",
    keywords: ["crowd", "mob", "throng", "gathering", "audience", "assembly", "riot", "procession"],
    search: ["large crowd murmur ambience", "crowd walla ambience"],
    gain: 0.45,
    prompt: "large crowd ambience, dense murmur of many voices, shuffling feet, close and pressing, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "tavern",
    layer: "bed",
    label: "Busy tavern",
    blurb: "Close conversations and clinking dishes over a hearth.",
    keywords: ["tavern", "inn", "alehouse", "pub", "bar", "common room", "taproom", "hearth"],
    search: ["medieval tavern ambience", "inn ambience fire crowd"],
    gain: 0.45,
    tune: true,
    prompt: "medieval tavern ambience, crackling fireplace, clinking mugs, low chatter and laughter, busy voices, no music, field recording texture, seamless loop",
  },
  {
    id: "camp",
    layer: "bed",
    label: "Camp",
    blurb: "A fire going, night around it, watch being kept.",
    keywords: ["camp", "campfire", "bivouac", "encampment", "bedroll", "watch fire"],
    search: ["campfire ambience night crickets", "camp fire crackling ambience"],
    gain: 0.5,
    prompt: "night campfire ambience, crackling fire, crickets, soft wind, distant owl, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "keep",
    layer: "bed",
    label: "Keep hearth",
    blurb: "A fire crackles close by in the draught.",
    keywords: ["keep", "castle", "hall", "fortress", "citadel", "throne", "manor", "stronghold", "palace"],
    search: ["great hall ambience fire", "castle hall ambience"],
    gain: 0.4,
    prompt: "castle great hall ambience, big fireplace roaring, banners flapping in a draught, distant footsteps on stone, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "library",
    layer: "bed",
    label: "Library",
    blurb: "Pages, a distant cough, and the sound of being told to be quiet.",
    keywords: ["library", "archive", "scriptorium", "study", "records", "athenaeum"],
    search: ["library ambience quiet pages", "old library ambience"],
    gain: 0.35,
    prompt: "quiet old library ambience, pages turning, a distant cough, wooden chair creak, deep hush, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "forge",
    layer: "bed",
    label: "Forge",
    blurb: "Bellows, hammer on anvil, metal complaining.",
    keywords: ["forge", "smithy", "smith", "anvil", "foundry", "furnace", "bellows"],
    search: ["blacksmith forge ambience hammer", "smithy ambience anvil"],
    gain: 0.4,
    prompt: "blacksmith forge ambience, bellows breathing, hammer on anvil, roaring furnace, hissing quench, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "graveyard",
    layer: "bed",
    label: "Graveyard",
    blurb: "Wind, crows, and wet grass between the stones.",
    keywords: ["graveyard", "cemetery", "boneyard", "necropolis", "burial ground", "headstones"],
    search: ["graveyard ambience wind crows", "cemetery night ambience"],
    gain: 0.45,
    prompt: "graveyard ambience, cold wind, crows cawing, wet grass, distant church bell, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "arcane",
    layer: "bed",
    label: "Arcane",
    blurb: "A hum with no source, and air that feels used.",
    keywords: ["arcane", "magical", "portal", "rift", "ley", "laboratory", "planar", "eldritch"],
    search: ["magic hum ambience drone", "arcane drone ambience"],
    gain: 0.4,
    prompt: "arcane laboratory ambience, eerie magical hum, crystalline shimmer, pulsing energy drone, no melody, dark ambient texture, seamless loop",
  },
  {
    id: "wind",
    layer: "bed",
    label: "Bare wind",
    blurb: "Wind with nothing to say about where you are.",
    keywords: ["wind", "windswept", "gale", "gusts", "howling wind", "exposed"],
    search: ["wind ambience loop", "howling wind ambience"],
    gain: 0.45,
    prompt: "bare wind ambience, steady howling wind with gusts, nothing else, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "rain",
    layer: "bed",
    label: "Rain",
    blurb: "Steady rain on whatever is over your head.",
    keywords: ["rain", "raining", "drizzle", "downpour", "rainfall", "rainstorm"],
    search: ["rain ambience loop", "steady rain ambience"],
    gain: 0.5,
    prompt: "steady rain ambience, rain on a wooden roof, dripping gutters, soft distant rumble, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "storm",
    layer: "bed",
    label: "Storm",
    blurb: "Wind, rain and thunder taking turns.",
    keywords: ["storm", "tempest", "thunderstorm", "squall", "hurricane", "lightning"],
    search: ["thunderstorm ambience rain thunder", "storm ambience loop"],
    gain: 0.5,
    prompt: "thunderstorm ambience, heavy rain, gusting wind, rolling thunder, no music, no melody, field recording texture, seamless loop",
  },
  {
    id: "night",
    layer: "bed",
    label: "Night",
    blurb: "Crickets, an owl, the world with the lights off.",
    keywords: ["night", "midnight", "nightfall", "dusk", "after dark", "moonlit"],
    search: ["night ambience crickets", "summer night ambience loop"],
    gain: 0.5,
    prompt: "summer night ambience, crickets, an owl, light breeze, distant frogs, no music, no melody, field recording texture, seamless loop",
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
];

// ---- music: what the scene is doing to them ----

const MUSIC: AmbienceCue[] = [
  {
    id: "calm",
    layer: "music",
    label: "Calm",
    blurb: "Nothing is wrong yet. Rest, shopping, talking it over.",
    keywords: ["rest", "peaceful", "quiet", "safe", "respite", "recover"],
    search: ["calm medieval music public domain", "peaceful fantasy music instrumental"],
    gain: 0.35,
    prompt: "peaceful fantasy underscore, soft harp and strings, gentle woodwind, slow and warm, no drums, instrumental, cinematic, loopable",
  },
  {
    id: "wonder",
    layer: "music",
    label: "Wonder",
    blurb: "They have just seen something worth the trip.",
    keywords: ["wonder", "awe", "vista", "majestic", "beautiful", "revealed", "breathtaking"],
    search: ["orchestral wonder public domain", "majestic classical music public domain"],
    gain: 0.35,
    prompt: "majestic cinematic orchestral, soaring strings and horns, slow reveal, awe and beauty, instrumental, loopable",
  },
  {
    id: "mystery",
    layer: "music",
    label: "Mystery",
    blurb: "Something does not add up and they have noticed.",
    keywords: ["mystery", "puzzle", "riddle", "strange", "unexplained", "clue", "investigate"],
    search: ["mysterious ambient music public domain", "eerie classical music public domain"],
    gain: 0.35,
    prompt: "mysterious ambient underscore, soft celesta, low strings, sparse eerie textures, slow, instrumental, cinematic, loopable",
  },
  {
    id: "tension",
    layer: "music",
    label: "Tension",
    blurb: "It has not gone wrong yet, and it is going to.",
    keywords: ["tense", "tension", "stalking", "cornered", "standoff", "creeping", "sneaking"],
    search: ["tense suspense music public domain", "suspense strings public domain"],
    gain: 0.35,
    prompt: "tense cinematic underscore, low pulsing strings, ticking percussion, rising unease, no melody, instrumental, loopable",
  },
  {
    id: "dread",
    layer: "music",
    label: "Dread",
    blurb: "The scene where they should have run.",
    keywords: ["dread", "horror", "terror", "nightmare", "wrong", "unholy", "abomination"],
    search: ["dark ambient drone public domain", "horror ambient music public domain"],
    gain: 0.35,
    prompt: "dark ambient horror drone, deep sub bass, dissonant strings, distant choir, slow dread, instrumental, loopable",
  },
  {
    id: "battle",
    layer: "music",
    label: "Battle",
    blurb: "A fight worth rolling initiative for.",
    keywords: ["battle", "fight", "combat", "ambush", "attack", "skirmish", "melee"],
    search: ["battle music public domain orchestral", "epic march public domain"],
    gain: 0.35,
    bedUnder: 0.35,
    prompt: "epic fantasy battle music, driving orchestral percussion, brass, fast strings, heroic, instrumental, loopable",
  },
  {
    id: "boss",
    layer: "music",
    label: "The big one",
    blurb: "The fight the campaign has been walking towards.",
    keywords: ["boss", "dragon", "archdemon", "final", "champion", "warlord", "lich", "titan"],
    search: ["dramatic orchestral finale public domain", "epic orchestral music public domain"],
    gain: 0.35,
    bedUnder: 0.35,
    prompt: "dramatic orchestral boss battle, full choir, pounding drums, massive brass, relentless, instrumental, loopable",
  },
  {
    id: "chase",
    layer: "music",
    label: "Chase",
    blurb: "Someone is running and someone else is closing.",
    keywords: ["chase", "pursuit", "flee", "escape", "running", "hunted", "pursued"],
    search: ["fast orchestral chase public domain", "galop orchestral public domain"],
    gain: 0.35,
    prompt: "fast orchestral chase music, galloping strings, urgent percussion, breathless, instrumental, loopable",
  },
  {
    id: "triumph",
    layer: "music",
    label: "Triumph",
    blurb: "They won and everyone should hear about it.",
    keywords: ["victory", "triumph", "won", "celebration", "hailed", "crowned", "feast"],
    search: ["triumphal march public domain", "victory fanfare public domain"],
    gain: 0.35,
    prompt: "triumphant orchestral fanfare, bright brass, soaring strings, celebration, instrumental, loopable",
  },
  {
    id: "sorrow",
    layer: "music",
    label: "Sorrow",
    blurb: "A death, a betrayal, or the cost coming due.",
    keywords: ["grief", "mourning", "funeral", "loss", "died", "farewell", "buried", "lament"],
    search: ["funeral march public domain", "adagio strings public domain"],
    gain: 0.35,
    prompt: "sorrowful cinematic underscore, solo cello, soft piano, slow strings, grief, instrumental, loopable",
  },
  {
    id: "travel",
    layer: "music",
    label: "On the road",
    blurb: "Miles passing under them without incident.",
    keywords: ["travel", "journey", "road", "march", "trek", "voyage", "caravan", "riding"],
    search: ["folk travel music public domain", "medieval folk instrumental public domain"],
    gain: 0.35,
    prompt: "medieval folk travel music, acoustic guitar, flute, hand drum, steady walking pace, instrumental, loopable",
  },
  {
    id: "festive",
    layer: "music",
    label: "Festival",
    blurb: "A feast, a fair, a wedding, a coronation.",
    keywords: ["festival", "feast", "fair", "wedding", "revel", "dance", "holiday", "carnival"],
    search: ["medieval dance music public domain", "renaissance festive music public domain"],
    gain: 0.35,
    prompt: "medieval festival dance, fiddle, recorder, tambourine, lively renaissance dance, instrumental, loopable",
  },
];

// ---- stings: one thing, once ----

const STINGS: AmbienceCue[] = [
  {
    id: "thunder",
    layer: "sting",
    label: "Thunderclap",
    blurb: "Close enough to feel.",
    keywords: ["thunder", "thunderclap", "lightning strike"],
    search: ["thunder clap sound effect", "thunder crack sound"],
    gain: 0.7,
  },
  {
    id: "door_slam",
    layer: "sting",
    label: "Door slams",
    blurb: "The way out just stopped being one.",
    keywords: ["slam", "slammed shut", "sealed"],
    search: ["heavy door slam sound effect", "dungeon door slam sound"],
    gain: 0.7,
  },
  {
    id: "door_creak",
    layer: "sting",
    label: "Door creaks open",
    blurb: "Low wooden groan in two parts.",
    keywords: ["creak", "creaking door", "swings open"],
    search: ["creaking door sound effect", "old wooden door creak"],
    gain: 0.7,
  },
  {
    id: "roar",
    layer: "sting",
    label: "Eldritch moan",
    blurb: "An alien, otherworldly call from something in the dark.",
    keywords: ["eldritch", "otherworldly", "alien"],
    search: ["eldritch creature moan", "alien creature call"],
    gain: 0.7,
    startle: true,
  },
  {
    id: "wolf_howl",
    layer: "sting",
    label: "Wolves",
    blurb: "A howl, then answers from three directions.",
    keywords: ["howl", "wolves", "wolf", "pack"],
    search: ["wolf howl sound effect", "wolves howling night"],
    gain: 0.7,
  },
  {
    id: "horn",
    layer: "sting",
    label: "War horn",
    blurb: "Someone has called for help, or for blood.",
    keywords: ["horn", "warhorn", "signal", "call to arms", "rally"],
    search: ["war horn sound effect", "battle horn blast"],
    gain: 0.7,
  },
  {
    id: "bell",
    layer: "sting",
    label: "Bell",
    blurb: "A single toll, and everyone stops talking.",
    keywords: ["bell", "toll", "chime", "alarm bell"],
    search: ["church bell toll sound effect", "single bell toll"],
    gain: 0.7,
  },
  {
    id: "gong",
    layer: "sting",
    label: "Gong",
    blurb: "One deep metal strike rings out for several seconds.",
    keywords: ["gong", "struck", "resounds"],
    search: ["gong sound effect", "large gong strike"],
    gain: 0.7,
  },
  {
    id: "scream",
    layer: "sting",
    label: "Scream",
    blurb: "From somewhere they have not been yet.",
    keywords: ["scream", "screamed", "cry out", "shriek"],
    search: ["distant scream sound effect", "human scream sound"],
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
    keywords: ["scream", "shriek", "in their face", "jump"],
    search: ["sudden scream sound effect", "jump scare scream"],
    gain: 0.7,
    startle: true,
  },
  {
    id: "sword_clash",
    layer: "sting",
    label: "Steel on steel",
    blurb: "The moment a talk became a fight.",
    keywords: ["clash", "parry", "drawn steel", "blades meet"],
    search: ["sword clash sound effect", "metal sword hit sound"],
    gain: 0.7,
  },
  {
    id: "magic_cast",
    layer: "sting",
    label: "A spell lands",
    blurb: "Whatever that was, it worked.",
    keywords: ["incantation", "spell fires", "arcane blast", "detonates"],
    search: ["magic spell sound effect", "magical whoosh sound"],
    gain: 0.7,
  },
  {
    id: "coin",
    layer: "sting",
    label: "Coin",
    blurb: "Payment, bribe, or a purse hitting a table.",
    keywords: ["coins", "purse", "gold spills", "paid"],
    search: ["coins drop sound effect", "coin purse sound"],
    gain: 0.7,
  },
  {
    id: "crow",
    layer: "sting",
    label: "Crows",
    blurb: "They lift off all at once, which is never nothing.",
    keywords: ["crows", "ravens", "carrion birds"],
    search: ["crows cawing sound effect", "ravens flock sound"],
    gain: 0.7,
  },
  {
    id: "heartbeat",
    layer: "sting",
    label: "Heartbeat",
    blurb: "For the pause before a death save.",
    keywords: ["heartbeat", "pulse", "dying"],
    search: ["heartbeat sound effect", "slow heartbeat sound"],
    gain: 0.7,
  },
  {
    id: "chain",
    layer: "sting",
    label: "Chains",
    blurb: "A chain rattles fast and stops with a sharp clink.",
    keywords: ["chains", "shackles", "manacles", "dragged chain"],
    search: ["chains rattling sound effect", "heavy chain drag sound"],
    gain: 0.7,
  },
  {
    id: "splash",
    layer: "sting",
    label: "Splash",
    blurb: "Someone or something went in.",
    keywords: ["splash", "fell in", "plunged", "overboard"],
    search: ["water splash sound effect", "body falls in water sound"],
    gain: 0.7,
  },
  // ---- effect stings: played by the board from a resolved outcome ----
  // These are never inferred from narration (no keywords worth matching);
  // the FX planner names them (src/lib/battlemap/fx-plan.ts) and the human
  // DM may fire any of them by hand like the rest.
  {
    id: "hit_melee",
    layer: "sting",
    label: "Blade lands",
    blurb: "A weapon connects.",
    keywords: ["blade lands", "blow lands"],
    search: ["sword hit flesh sound effect short", "melee hit impact sound"],
    gain: 0.55,
  },
  {
    id: "hit_ranged",
    layer: "sting",
    label: "Arrow strikes",
    blurb: "Small rush of air into a woody strike.",
    keywords: ["arrow strikes", "bolt strikes"],
    search: ["arrow impact sound effect", "arrow hit sound"],
    gain: 0.55,
  },
  {
    id: "hit_crit",
    layer: "sting",
    label: "Critical hit",
    blurb: "Very short deep thump with a metallic edge.",
    keywords: ["critical hit", "devastating blow"],
    search: ["heavy impact hit sound effect", "big sword impact sound"],
    gain: 0.7,
  },
  {
    id: "swing_miss",
    layer: "sting",
    label: "Swing and a miss",
    blurb: "Air, and nothing else.",
    keywords: ["swing misses", "whiff"],
    search: ["sword whoosh sound effect", "weapon swing miss sound"],
    gain: 0.45,
  },
  {
    id: "spell_fire",
    layer: "sting",
    label: "Fire spell",
    blurb: "A rush of flame.",
    keywords: ["burst of flame", "fireball detonates"],
    search: ["fireball whoosh sound effect", "fire burst sound"],
    gain: 0.6,
  },
  {
    id: "spell_cold",
    layer: "sting",
    label: "Cold spell",
    blurb: "Frost crackling over everything.",
    keywords: ["frost crackles", "ice forms"],
    search: ["ice freeze sound effect", "frost magic sound"],
    gain: 0.6,
  },
  {
    id: "spell_thunder",
    layer: "sting",
    label: "Lightning spell",
    blurb: "A crack that rattles teeth.",
    keywords: ["lightning crackles", "thunderwave"],
    search: ["lightning zap sound effect", "electric crack sound"],
    gain: 0.6,
  },
  {
    id: "spell_radiant",
    layer: "sting",
    label: "Radiant spell",
    blurb: "A chord of light.",
    keywords: ["radiant light", "holy light"],
    search: ["holy light chime sound effect", "magic shimmer chime"],
    gain: 0.6,
  },
  {
    id: "spell_dark",
    layer: "sting",
    label: "Dark spell",
    blurb: "Supernatural hissing moan trailing into cavernous echo.",
    keywords: ["necrotic", "withering"],
    search: ["dark magic whisper sound effect", "necrotic magic sound"],
    gain: 0.6,
  },
  {
    id: "heal",
    layer: "sting",
    label: "Healing",
    blurb: "Warm airy choir and bright rising chime.",
    keywords: ["wounds close", "healed"],
    search: ["healing magic chime sound effect", "soft magic heal sound"],
    gain: 0.55,
  },
  {
    id: "death",
    layer: "sting",
    label: "A death",
    blurb: "Low and final.",
    keywords: ["falls dead", "slain"],
    search: ["low drum hit sound effect", "dark impact boom sound"],
    gain: 0.6,
  },
  {
    id: "door_locked",
    layer: "sting",
    label: "Locked door",
    blurb: "Clean two-part metallic catch.",
    keywords: ["locked door", "rattles the handle"],
    search: ["locked door handle rattle sound effect", "door locked sound"],
    gain: 0.6,
  },
  {
    id: "door_secret",
    layer: "sting",
    label: "Secret door",
    blurb: "Stone grinding where there was no door.",
    keywords: ["secret door", "hidden door"],
    search: ["stone door grinding sound effect", "stone slab slide sound"],
    gain: 0.6,
  },
  {
    id: "thud",
    layer: "sting",
    label: "Thud",
    blurb: "Something heavy meets the ground.",
    keywords: ["thud", "hits the ground"],
    search: ["body fall thud sound effect", "heavy thud sound"],
    gain: 0.6,
  },
  {
    id: "turn",
    layer: "sting",
    label: "Your turn",
    blurb: "A short chime for the person whose turn it is.",
    keywords: ["your turn"],
    search: ["soft notification chime sound effect", "short bell chime"],
    gain: 0.4,
  },
  sound("sting", "beast_roar", "Beast roar", "roar", "A low grunt swells into a full, throaty animal roar.", 0.65, true),
  sound("sting", "dragon_roar", "Dragon roar", "roar", "A hiss gives way to a short, rasping reptilian roar.", 0.65, true),
  sound("sting", "beast_growl", "Beast growl", "wolf_howl", "A dog growls and pants, then sneezes.", 0.65),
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
  sound("sting", "footsteps_approaching", "Approaching footsteps", "dungeon", "Slow weighty steps with a cavernous echo, growing louder.", 0.65),
  sound("sting", "footsteps_running", "Running footsteps", "chase", "Quick crunchy footfalls.", 0.65),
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
  sound("sting", "shield_block", "Shield block", "sword_clash", "One very clear metal blow with bright ring.", 0.65),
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
];

export const AMBIENCE_CUES: AmbienceCue[] = [...BEDS, ...MUSIC, ...STINGS];

export const BED_CUES = BEDS;
export const MUSIC_CUES = MUSIC;
export const STING_CUES = STINGS;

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

// How loud a bed plays under the music on top of it, 0..1. Music that sets
// bedUnder (a fight's) leads: an ordinary bed drops to that, and a bed with
// a tune of its own goes silent. Any other music leaves the bed where the
// table set it: a GM who put calm music over the tavern chose both.
export function bedUnderMusic(bedId: string | null, musicId: string | null): number {
  const under = musicId ? cueById(musicId)?.bedUnder : undefined;
  if (!bedId || under === undefined) return 1;
  return cueById(bedId)?.tune ? 0 : under;
}

export function sceneIds(): string[] {
  return cueIds("bed").filter((id) => !NOT_PLACES.has(id));
}

export function sceneOptions(): Array<{ value: string; label: string }> {
  return cueOptions("bed").filter((option) => !NOT_PLACES.has(option.value));
}
