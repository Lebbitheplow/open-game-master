// A sound asked for in plain words (src/lib/ambience/sting-words-logic.ts):
// the storyteller says what is heard and the app finds the recording. Held
// both ways: what the library has is found however it is worded, and what it
// does not have plays nothing rather than something near it.
import assert from "node:assert/strict";
import { test } from "vitest";

const { stingForWords, wordedCueIds, sameMoment } = await import("../src/lib/ambience/sting-words-logic.ts");
const { cueIds, cueById } = await import("../src/lib/ambience/catalog.ts");

const heard = (text) => stingForWords(text)?.id ?? null;
const check = (rows) => {
  const wrong = Object.entries(rows).flatMap(([cue, asks]) => asks.filter((ask) => heard(ask) !== (cue === "nothing" ? null : cue)).map((ask) => `"${ask}" played ${heard(ask)}, not ${cue}`));
  assert.deepEqual(wrong, []);
};

test("every sound can be asked for, but for the three that are not the storyteller's", () => {
  assert.deepEqual(cueIds("sting").filter((id) => !wordedCueIds().includes(id)).sort(), ["hit_crit", "swing_miss", "turn"]);
  assert.deepEqual(wordedCueIds().filter((id) => cueById(id)?.layer !== "sting"), []);
  // Its own name finds it, so the panel's words work too.
  const lost = wordedCueIds().filter((id) => heard(cueById(id).label) !== id);
  assert.deepEqual(lost.map((id) => `${cueById(id).label}: ${heard(cueById(id).label)}`), []);
});

test("an id still plays its own sound, as a fight's optionalStings name them", () => {
  for (const id of ["paws_running", "beast_growl", "glass_break", "hit_melee"]) {
    assert.equal(heard(id), id);
  }
  // A roar is a beast's; the id of that name is the eldritch moan. And no
  // words ring a player's own turn chime.
  assert.equal(heard("roar"), "beast_roar");
  assert.equal(heard("turn"), null);
});

// A startling sound sent with a picture makes it a pop scare (scare.ts), so
// every one has to stay within reach of plain words.
test("the sounds a scare lands with are found in words", () => {
  const startling = (ask) => cueById(heard(ask))?.startle === true;
  const asks = ["jump scare", "sudden scream", "a piercing scream right in the ear", "shrieking violins", "violin shriek", "orchestral stab", "startling sting", "monster screech", "inhuman shriek", "ghostly wail", "a guttural snarl", "sudden roar", "dragon roar"];
  assert.deepEqual(asks.filter((ask) => !startling(ask)), []);
});

test("a sound is found however it is worded", () => {
  check({
    bell: ["bell", "a bell tolls", "the distant toll of a temple bell", "church bells ringing", "alarm bells"],
    glass_break: ["glass breaking", "shattering glass", "a window shatters", "broken glass", "bottle smashing on the floor", "potion vial shattering"],
    wolf_howl: ["wolves", "wolf howling", "a lone wolf howls in the distance", "howl"],
    door_creak: ["a door creaks open", "creaking door", "the gate creaks", "old hinges creaking"],
    door_slam: ["door slams shut", "slamming door", "the door bangs closed", "door slam"],
    door_knock: ["knocking at the door", "a knock", "three knocks", "someone pounds on the door"],
    door_locked: ["locked door", "rattling the door handle"],
    lock_unlock: ["lock clicking open", "a key turning in a lock", "lock picked", "unlocking"],
    chest_open: ["chest opening", "the lid of the chest creaks open"],
    trap_trigger: ["a trap springs", "click of a pressure plate", "mechanism clicking"],
    stone_collapse: ["ceiling collapsing", "rocks falling", "the wall crumbles", "cave-in"],
    door_secret: ["stone grinding on stone", "a secret door slides open", "hidden passage opening"],
    wood_break: ["wood splintering", "door breaking down", "crate smashing", "the door is smashed open"],
    thunder: ["thunder", "a crack of thunder", "rolling thunder", "lightning strikes"],
    explosion: ["explosion", "a powder keg explodes", "the bomb goes off"],
    coin: ["coins clinking", "a purse of gold coins", "coins spilling"],
    parchment_unroll: ["parchment unrolling", "pages turning", "a scroll is unrolled", "rustling paper"],
    quill: ["quill scratching", "pen on paper", "signing a contract"],
    horse_neigh: ["horse whinnying", "a horse neighs"],
    horse_gallop: ["galloping horses", "hoofbeats approaching", "horse hooves on the road"],
    hound_bark: ["dog barking", "barking dogs", "guard dogs"],
    footsteps_approaching: ["footsteps", "footsteps approaching", "steps approaching in the corridor"],
    footsteps_soft: ["quiet footsteps", "soft footsteps behind them"],
    footsteps_running: ["running footsteps", "someone running, footsteps"],
    heavy_tread: ["heavy steps of a golem"],
    giant_footsteps: ["heavy footsteps", "giant footsteps", "stomping"],
    boots_walking: ["marching boots", "soldiers marching"],
    armor_steps: ["clanking armor", "armored footsteps"],
    evil_laugh: ["evil laughter", "a maniacal laugh", "the witch cackles"],
    laughter_creepy: ["creepy laughter", "eerie distant laughter"],
    whisper_distant: ["whispers", "whispering voices", "ghostly whispers"],
    heartbeat: ["heartbeat", "a heart pounding"],
    scream: ["a scream", "distant scream", "a woman screams"],
    human_gasp: ["a gasp", "sharp intake of breath"],
    crowd_cheer: ["crowd cheering", "cheers", "the tavern cheers"],
    crowd_gasp: ["the crowd gasps"],
    crowd_panic: ["people screaming", "panicked crowd"],
    applause: ["applause", "clapping"],
    toast: ["clinking glasses", "a toast", "tankards clinking"],
    drink: ["drinking a potion", "a cork popping", "gulping"],
    anvil: ["hammer on an anvil", "blacksmith's hammer"],
    chain: ["rattling chains", "chains", "shackles"],
    portcullis: ["portcullis dropping", "iron gate lowering"],
    earth_rumble: ["the ground rumbles", "earthquake", "rumbling"],
    bridge_creak: ["creaking floorboards", "rope bridge creaking", "the ship's timbers creak"],
    water_drip: ["dripping water", "water drips"],
    splash: ["a splash", "something falls into the water"],
    water_surge: ["a wave crashing", "rushing water", "floodwater"],
    dragon_roar: ["a dragon roars", "dragon"],
    beast_roar: ["a bear roars", "roaring", "lion"],
    beast_growl: ["growling", "a low growl"],
    undead_groan: ["zombies groaning", "moaning dead"],
    banshee_wail: ["ghostly wail", "a banshee"],
    crying_distant: ["someone weeping", "distant crying", "sobbing"],
    crow: ["crows cawing", "a raven croaks"],
    owl_bellow: ["an owl hoots"],
    rat_squeak: ["rats squeaking", "rats"],
    legs_skitter: ["skittering", "spiders skittering"],
    insect_swarm: ["buzzing insects", "a swarm of flies"],
    serpent_hiss: ["a snake hisses", "hissing"],
    steam_vent: ["hissing steam", "steam"],
    bush_rustle: ["rustling in the bushes", "leaves rustling"],
    branch_snap: ["a twig snaps", "a branch breaks"],
    blade_draw: ["a sword is drawn", "drawing swords", "blade unsheathed"],
    sword_clash: ["swords clashing", "the clash of steel"],
    arrow_release: ["a bowstring twangs", "an arrow flies past"],
    hit_ranged: ["an arrow strikes the door", "an arrow thuds into the wood"],
    body_fall: ["a body falls", "a body hits the floor"],
    thud: ["a thud", "a heavy thud"],
    armor_clatter: ["clattering metal", "a sword clatters to the floor"],
    horn: ["a war horn sounds", "horns", "trumpets"],
    foghorn_call: ["a foghorn", "ship's horn"],
    wind_howl: ["howling wind", "a gust of wind"],
    spell_fire: ["fireball", "flames erupt"],
    living_flame: ["crackling fire", "crackling flames"],
    spell_cold: ["ice cracking", "frost spreading"],
    magic_cast: ["a spell is cast", "magical energy crackles"],
    magic_pulse: ["humming magic", "the runes glow with a hum", "magical chime"],
    teleport: ["teleportation"],
    portal_open: ["a portal opens"],
    ritual_murmur: ["chanting", "cultists chanting"],
    clockwork_turn: ["gears turning", "clockwork whirring", "a winch turning"],
    watch_tick: ["a clock ticking", "ticking"],
    watch_whistle: ["a sharp whistle", "the guard blows a whistle"],
    gunshot: ["a gunshot", "pistol shot"],
    gun_reload: ["reloading a gun"],
    energy_shot: ["laser fire", "a blaster shot"],
    wings_large: ["beating wings", "huge wings flapping"],
    wings_small: ["fluttering wings", "bats fluttering", "birds taking flight"],
    slime_slide: ["something slithers", "squelching"],
    cloth_flap: ["a cloak swishing", "banners flapping"],
  });
});

// Said by qwen4-35b, asked for the sounds of its own scenes (2027-01-01): a
// whole line where a word would do. The first matcher took any word of it.
test("a whole line asks for its own sound, not for whatever word is in it", () => {
  check({
    bell: ["iron bell heavy slow mournful reverberating chime", "muffled sounds distant bells cart wheels damp silence mist whispering"],
    chain: ["metallic chain drags across stone floor", "chains rattling heavy counterweight swinging wooden arm groaning"],
    door_creak: ["heavy rusted iron door creaking open", "ancient hinges groaning stone scraping echo"],
    door_slam: ["heavy wooden doors slamming iron bars sliding latch clicking bolts turning footsteps stopping"],
    door_secret: ["massive stone slab grinding open underground", "heavy coffin lid being shoved aside groaning"],
    glass_break: ["glass shattering inward across stone floor", "glass cracking with a sharp snap"],
    legs_skitter: ["chittering multiple legs rapid clicking skittering"],
    beast_roar: ["deep bestial roar echoing in stone corridor"],
    spell_fire: ["concussive blast wave with roaring flame", "sustained roar inferno searing blast metal heat"],
    living_flame: ["crackling fire embers popping softly", "fire popping logs shifting embers glowing warm conversation low hum"],
    thunder: ["deep rumbling bass low rolling thunder"],
    horn: ["brass horn blasting echo across rooftops proclamation", "trumpets fanfare silk rustling courtiers murmuring crowd parting respectfully"],
    wind_howl: ["howling wind through narrow rocky gap"],
    raptor_cry: ["piercing raptor screech wings cutting air"],
    trap_trigger: ["sharp pneumatic hiss of a dart trap firing"],
    insect_swarm: ["buzzing flies low drone of carrion insects"],
    footsteps_soft: ["muffled pacing footsteps overhead in dusty attic"],
    nothing: [
      "sharp repetitive tapping on glass pane", "rubber screech hydroplane hiss engine revving loose gravel spray", "low sustained drone building tension",
      "ethereal choir dissonance harmonic drone", "oil lamp sizzling paper lantern glowing evening insects chittering", "profound silence no birds no wind no insects",
      "comedic slide whistle followed by splat", "absurdly cheerful party blower in silence", "rapid keyboard clatter cooling fan surge confirmation beep",
      "sharp electronic ring echo hallway fluorescent buzz", "thunderous cascade mist roaring air spraying cold moisture", "energetic high-five clap",
      "soft lonely acoustic guitar pluck", "rattling wooden dice on felt tabletop", "heavy latch release metal echo descending steps", "raspy echoing undead voice sarcasm",
    ],
  });
});

test("what the library has nothing for plays nothing", () => {
  check({
    nothing: [
      "", " ", "none", "silence", "no sound", "nothing", "quiet", "tense music", "ambient", "sound", "a sound effect",
      // Near something it has, and not it.
      "children laughing", "laughter", "merry laughter", "a baby crying", "a cat hissing", "a cat meowing", "birdsong", "birds chirping",
      "frogs croaking", "a lute playing", "singing", "music", "snoring", "a cough", "a sneeze", "a sigh", "stomach growling", "typing",
      "rain", "boiling kettle", "whistling a tune", "a kiss", "sizzling bacon", "chewing", "a door", "a voice", "a phone ringing",
      "a drinking horn", "dice rolling", "victory", "danger", "hallelujah", "a waterfall roars", "silver tongue",
    ],
  });
});

test("one moment under two names is one moment", () => {
  assert.ok(sameMoment("spell_fire", "explosion"));
  assert.ok(sameMoment("coin", "coin"));
  assert.ok(!sameMoment("coin", "drink"));
  assert.ok(!sameMoment("death", "scream"), "a cry after a death is a second thing to hear");
});
