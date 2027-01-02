// A sound asked for in plain words, as the cue the library has for it.
//
// play_sting used to list ninety cue ids in every call, which cost a local
// model's window more than the tool was worth and grew with every new sound.
// Now the storyteller says what is heard ("glass breaking", "a bell tolls")
// and the app finds the recording. What the library does not have plays
// nothing: a wrong sound is worse at a table than none.
import { stemmerWords, stemWord, stopWordsFor } from "@/lib/language/language";
import { cueById, type AmbienceCue } from "@/lib/ambience/catalog";

// The ways each sound is asked for. Every word of a phrase has to be there,
// in any order and any form of the word; the phrase with the most words wins,
// so "horse gallop" is a gallop and "horse" alone a neigh. After a "!" are
// words that make it another sound altogether ("baby crying" is not the
// distant weeping the library has).
//
// A model asks in a few words or in a whole line ("sharp repetitive tapping on
// glass pane"), so a word that says what is heard only when little else is
// said has a "~": "buzzing" is a swarm, and "electronic ring, fluorescent
// buzz" is not. One that never does ("laugh", "fire") is on no list alone.
//
// Three cues are missing on purpose: `turn` is a player's own chime, and
// `hit_crit` and `swing_miss` are the dice's to play.
const PHRASES: Record<string, string> = {
  thunder: "thunder, thunderclap, thunderbolt, lightning, lightning strike, storm crack ! spell, wand",
  door_slam: "door slam, door bang, door shut, door close, gate slam, gate shut, ~slam, door burst, door kick",
  door_creak: "door creak, door open, gate open, gate creak, creaky hinge, hinge creak, hinge squeal, hinge groan, door swing",
  roar: "eldritch moan, eldritch roar, otherworldly moan, unearthly moan, alien moan, eldritch, otherworldly roar, unearthly roar",
  wolf_howl: "wolf, wolf howl, wolf pack, howl ! wind, gale, gust, storm, hound, dog",
  horn: "~horn, war horn, horn call, horn blast, hunting horn, battle horn, trumpet, bugle, fanfare ! drinking, fog, ship, car",
  bell: "bell, church bell, bell toll, toll, bell ring, alarm bell, ship bell, shop bell, doorbell ! gong",
  gong: "gong",
  scream: "scream, shriek, distant scream, woman scream, man scream, far scream, cry out ! owl, hawk, eagle, metal, monster, creature, beast, banshee, battle, crowd, people, wind, laugh, play, kettle",
  scream_close: "close scream, scream close, near scream, sudden scream, scream ear, piercing scream, bloodcurdling scream",
  sword_clash: "sword clash, steel clash, blade clash, sword fight, ~clash, steel ring, swordplay, blade meet, metal clash, parry, steel steel ! cable, flexion",
  magic_cast: "~spell, cast spell, magic spell, magic blast, arcane blast, incantation, ~magic, arcane energy, arcane burst, magic energy, magic crackle",
  coin: "coin, gold coin, coin purse, coin clink, ~purse, ~money, coin drop, gold clink",
  crow: "crow, raven, crow caw, ~caw, carrion bird, ~magpie",
  heartbeat: "heartbeat, heart beat, heart pound, heart thud, pulse pound",
  chain: "chain, chain rattle, shackle, ~manacle, chain drag, ~fetter",
  splash: "splash, water splash, fall water, plunge water, dive water, body water",
  hit_melee: "sword hit, blade hit, blade land, sword flesh, blade flesh, stab, sword strike, axe hit ! orchestral, orchestra, string, violin",
  hit_ranged: "arrow strike, arrow hit, arrow thud, arrow land, arrow impact, bolt strike, arrow wood",
  spell_fire: "fire spell, fireball, flame burst, fire burst, burst flame, whoosh flame, fire ignite, inferno, blaze, fire roar, flame roar, flame erupt, torch ignite, fire whoosh ! pot, kitchen, hearth, campfire",
  spell_cold: "cold spell, ice spell, ~frost, ice form, ice crackle, ice crack, ~freeze, ice crystal, frost crackle",
  spell_thunder: "lightning spell, lightning bolt, lightning crackle, electric spell, shock spell",
  spell_radiant: "~radiant, holy light, radiant spell, light spell, radiant light",
  spell_dark: "necrotic, dark spell, dark magic, necrotic spell, shadow magic, dark energy",
  heal: "~heal, heal spell, heal magic, wound close",
  death: "~death, death blow, fall dead, ~die, last breath, death rattle",
  door_locked: "lock door, door lock, door rattle, door handle, rattle handle, locked ! open, unlock, click, pick",
  door_secret: "secret door, hidden door, stone door, stone grind, stone slide, stone scrape, stone slab, wall slide, grinding stone, stone lid, coffin lid, sarcophagus, tomb open, hidden passage, secret passage",
  thud: "thud, thump, dull thud, heavy thud ! heart, arrow, footstep, step, body",
  beast_roar: "~roar, beast roar, lion roar, bear roar, animal roar, creature roar, lion, bear, ~tiger ! crowd, fire, flame, water, waterfall, engine, river, sea, furnace, arena, wind, laughter, eldritch",
  dragon_roar: "dragon, dragon roar, ~drake, drake roar, wyvern",
  beast_growl: "~growl, beast growl, wolf growl, low growl, dog growl, bear growl, animal growl ! stomach, mechanical, engine",
  monster_snarl: "~snarl, monster snarl, creature snarl, wolf snarl, monster growl, creature growl, ~monster, monster roar, demon roar, troll roar, ogre roar",
  undead_groan: "~undead, undead groan, zombie, zombie groan, zombie moan, ghoul, undead moan, corpse groan, corpse moan, ~groan, ~moan ! wood, tree, ship, metal, hinge, timber, door, wind, beam, hull, bridge, root, eldritch, otherworldly, unearthly, alien, ghost, banshee",
  wings_large: "~wing, large wing, wing beat, wing flap, huge wing, giant wing, leather wing, dragon wing, great wing ! insect, small, bat, tiny, bird, flutter",
  horse_neigh: "horse, horse neigh, neigh, whinny, horse whinny, ~pony ! gallop, hoof",
  serpent_hiss: "~snake, ~serpent, serpent hiss, snake hiss, ~hiss ! steam, cat, air, gas, breath, valve, pipe, goose, fuse, water, fire, static, many, hydra, acid",
  insect_swarm: "insect swarm, ~swarm, ~insect, ~locust, ~buzz, ~bee, fly buzz, ~wasp, buzz insect ! wing, bat, rat, electric, neon",
  monster_screech: "~screech, monster screech, creature screech, beast scream, monster scream, creature scream, harpy, creature shriek, monster shriek ! owl, hawk, eagle, raptor, tire, tyre, rubber, metal, brake, wheel, violin, string, chalk",
  giant_footsteps: "giant footstep, giant step, heavy footstep, huge footstep, giant stomp, titan step, ~stomp, pound footstep, thunder footstep ! boot",
  bones_rattle: "bone rattle, ~bone, skeleton, bone clatter, skeleton rattle ! break, snap, crack",
  evil_laugh: "evil laugh, villain laugh, maniacal laugh, sinister laugh, wicked laugh, cackle, witch cackle, mad laugh, cruel laugh, evil cackle, demonic laugh, mocking laugh",
  footsteps_approaching: "footstep, heel, footstep approach, approach footstep, step approach, footstep hallway, footstep corridor, footstep stone, footstep echo ! run, quiet, soft, heavy, giant, boot, armor, armour, sneak, stealthy, child",
  footsteps_running: "run footstep, footstep run, light footstep run, foot run, run step, hurry footstep, race footstep, run feet ! boot, armor, armour, paw, beast, animal, horse",
  door_knock: "~knock, door knock, knock door, rap door, pound door",
  lock_unlock: "lock click, lock open, lock pick, unlock, key turn, lock turn, key lock, pick lock, door unlock, tumbler click, key click, latch click, bolt slide, unlatch",
  chest_open: "chest open, open chest, chest creak, ~chest, treasure chest, lid open, lid creak, coffer",
  trap_trigger: "~trap, trap trigger, trap spring, mechanism click, trap snap, pressure plate, mechanical click, trap click, ~mechanism, dart trap, trap fire, trap activate, trap snare",
  stone_collapse: "stone collapse, ~collapse, ~rubble, cave in, rock fall, rockfall, ceiling collapse, wall crumble, stone fall, stone crumble, avalanche, rockslide, landslide, debris fall",
  glass_break: "glass break, glass broken, glass shatter, window break, window shatter, glass smash, bottle break, bottle smash, bottle shatter, ~glass, shatter, vial shatter, glass crack, mirror shatter, mirror crack, potion shatter, crystal shatter ! clink, raise, toast, clinking, bone, ice, pottery",
  wood_break: "wood break, wood splinter, wood crack, wood snap, door break, door smash open, door break open, door splinter, plank break, timber crack, door smash, crate break, barrel break, table break, chair break, wood shatter, splinter, crate smash, barrel smash, wood smash, mast snap",
  branch_snap: "branch snap, twig snap, twig, branch break, stick snap, branch crack, twig break, ~branch, twig crunch",
  bush_rustle: "bush rustle, leaf rustle, ~rustle, ~undergrowth, foliage rustle, ~bush, leaves rustle, grass rustle ! paper, parchment, cloth, page, fabric, silk, chain, cloak",
  portcullis: "portcullis, iron gate, gate drop, gate lower, gate raise, metal gate, drawbridge",
  earth_rumble: "earthquake, rumble, ground rumble, earth rumble, ground shake, ground tremble, ~tremor, earth shake, quake, distant rumble ! thunder, stomach, engine, cart, wheel",
  bridge_creak: "bridge creak, rope creak, wood creak, floorboard creak, timber creak, ~floorboard, ~bridge, ship creak, hull creak, wood groan, ship groan, beam creak, tree creak, hull groan, timber groan, stair creak, rope bridge, ~creak",
  water_drip: "drip, water drip, drip water, ~droplet, water drop, water droplet",
  parchment_unroll: "parchment, ~scroll, parchment unroll, scroll unroll, paper rustle, page turn, ~paper, letter open, map unroll, parchment rustle, book open, letter unfold, paper unfold, parchment crackle, page rustle, seal break",
  arrow_release: "~bow, bowstring, arrow release, arrow fly, arrow loose, bow twang, arrow fire, arrow whistle, crossbow, arrow shot, ~arrow ! hit, strike, land, thud",
  shield_block: "shield block, shield hit, shield bash, shield clang, ~block, ~shield, ~clang, metal clang, metal hit",
  blade_draw: "sword draw, blade draw, draw sword, draw blade, unsheathe, sword unsheathe, dagger draw, draw steel, sword scabbard, sword ring, weapon draw, draw weapon, knife draw",
  armor_clatter: "armor clatter, armour clatter, metal clatter, armor fall, armour fall, ~clatter, pan clatter, weapon drop, sword drop, metal drop, sword clatter ! hoof, bone, dice, step, keyboard, typing",
  body_fall: "body fall, body drop, body thud, body collapse, body slump, body hit, corpse fall, person fall",
  heavy_impact: "~impact, heavy impact, heavy blow, heavy crash, ~crash, ~smash ! glass, window, wood, door, wave, bottle, crate, thunder, pottery, water",
  whip_crack: "whip, whip crack, ~lash ! wind, branch, propeller, tree",
  explosion: "explosion, explode, ~blast, bomb, detonation, detonate, boom explosion, powder explode, powder keg ! arcane, magic, horn, energy, laser",
  battle_cry: "battle cry, war cry, warrior shout, warrior yell, battle shout, warrior roar ! group, army, crowd, many",
  group_battle_cry: "army battle cry, group battle cry, army roar, soldier cry, army shout, army charge, soldier shout, many battle cry, army cry, charge cry, warband roar, troop shout",
  portal_open: "portal, portal open, ~rift, rift open, gate magic, portal tear, magic gate",
  teleport: "teleport, teleportation, blink away, vanish magic, magic vanish, teleport pop",
  spell_shield: "magic shield, shield spell, ~ward, force field, magic barrier, magic ward, energy shield",
  spell_dispel: "dispel, dispel magic, magic fade, magic fizzle, spell fizzle, spell fade, counterspell, spell break, ward break, ward shatter, magic seal break",
  spell_psychic: "~psychic, mind blast, psychic spell, psychic scream, mental attack",
  spell_acid: "~acid, acid spell, acid sizzle, acid burn, ~sizzle, acid splash, acid hiss ! meat, bacon, pan, food",
  spell_poison: "~poison, poison spell, poison cloud, toxic gas, poison gas",
  spell_summon: "~summon, summon spell, summon circle, ~conjure, conjuration, summoning ritual",
  spell_transform: "~transform, ~transformation, shapeshift, polymorph, shape change, bone twist",
  curse: "~curse, ~hex, curse spell, curse take",
  divine_presence: "~divine, divine presence, angel choir, angelic choir, holy presence, heaven choir, god presence, divine light, angelic, celestial choir, holy choir",
  magic_pulse: "magic pulse, magic hum, arcane pulse, arcane hum, energy pulse, rune glow, rune pulse, rune activate, magic resonate, magic surge, rune hum, artifact hum, crystal hum, arcane surge, magic chime, magic shimmer, magic sparkle, crystal ring, crystal resonate, rune hum",
  whisper_distant: "whisper, distant whisper, ghost whisper, eerie whisper, voice whisper, many whisper, ghostly voice, ghost voice, faint voice, ghost murmur, murmur ghost ! wind",
  breathing_close: "~breath, close breath, heavy breath, breath neck, ragged breath, ~breathing, labored breathing ! last, dragon, fire",
  laughter_creepy: "creepy laugh, eerie laugh, ghost laugh, distant laugh, echo laugh, ghostly laugh, haunting laugh, child laugh eerie, creepy laughter, eerie laughter, laugh dark",
  horror_sting: "horror sting, ~horror, jump scare, violin screech, horror stinger, ~scare, string screech, violin shriek, string shriek, orchestral stab, orchestra stab, string stab, startling sting, sudden sting",
  ominous_boom: "ominous boom, ~boom, deep boom, distant boom, low boom, ominous drum, ~ominous, dramatic boom, ~drum, war drum, drum beat, ominous sting, dramatic sting ! explosion, cannon, thunder, sonic",
  crying_distant: "~cry, weep, sob, distant cry, woman weep, distant sob, woman cry, ~mourn, ghostly weep, ~wail ! baby, infant, battle, war, hawk, eagle, gull, seagull, bird, animal, creature, banshee, siren, alarm, child, soldier, army, wind, rally, charge, out, electronic, electric, soul",
  banshee_wail: "banshee, banshee wail, ghost wail, ghost scream, ghost moan, ghostly wail, spirit wail, spectral wail, ghostly moan, ~ghost, ghostly scream, spectral scream, spectral shriek, unearthly wail, unearthly shriek",
  scratching: "scratch, claw scratch, scratch wall, claw stone, claw scrape, nail wood, gouge wood, nail scratch, scratch door, claw wood, ~claw, scrape claw ! quill, pen",
  crowd_gasp: "crowd gasp, people gasp, audience gasp, collective gasp, tavern gasp, villager gasp, room gasp",
  crowd_cheer: "cheer, crowd cheer, crowd roar, people cheer, crowd applaud, audience cheer, tavern cheer, villager cheer, cheer applause, jubilation",
  crowd_panic: "crowd panic, crowd scream, people scream, people panic, ~panic, villager scream, townsfolk scream, panic scream, mob scream, crowd flee, people flee",
  human_gasp: "gasp, sharp gasp, intake breath, sharp breath, sudden gasp, woman gasp, man gasp, breath catch",
  cannon: "cannon, cannon fire, broadside, cannon blast, cannon boom, mortar fire",
  toast: "~toast, glass clink, mug clink, tankard clink, raise glass, raise mug, cup clink, ~tankard, goblet clink, clink glass, clink mug, mug slam, tankard slam ! shatter, break, bread",
  drink: "~drink, drink potion, ~gulp, potion drink, cork pop, swallow potion, uncork, ~potion, bottle uncork, ~cork, ~swig, ~quaff ! shatter, break, smash, bubble, horn, throw, spill",
  quill: "quill, pen scratch, quill scratch, pen paper, ~write, scribble, quill write, sign contract, signature, ~pen",
  dig: "~dig, shovel, ~spade, shovel dirt, grave dig, dig dirt, shovel earth ! claw, burrow, paw",
  horse_gallop: "gallop, hoofbeat, hoof, horse gallop, horse run, hoof beat, horse hoof, rider approach, hoof clatter, horse approach, cavalry, cavalry charge, horse charge, hooves",
  anvil: "anvil, hammer anvil, hammer metal, blacksmith hammer, ~hammer, smith hammer, forge hammer ! war, gun, cock",
  applause: "applause, ~clap, clapping, polite applause, applaud ! thunder, five, slow",
  gunshot: "gunshot, ~gun, gun shot, gun fire, ~pistol, ~rifle, rifle shot, pistol shot, musket, shotgun, flintlock, revolver ! reload, cock, load, energy, laser, plasma",
  energy_shot: "laser, blaster, plasma, energy weapon, laser shot, blaster fire, plasma shot, energy shot, laser blast, laser fire, energy blast weapon, ray gun",
  gun_reload: "~reload, gun reload, gun cock, gun load, pistol cock, magazine click, rifle cock, pistol reload, hammer cock, shotgun rack, shotgun pump",
  arena_roar: "arena roar, arena crowd, stadium, stadium roar, colosseum roar, arena cheer, stadium crowd",
  drone_pass: "~drone, small drone, drone whir, drone hover, drone fly, surveillance drone ! low, deep, bass, sustained, choir, cicada, insect, swarm, fly, bee",
  heavy_drone: "heavy drone, large drone, war drone, gunship, drone rotor, helicopter",
  boots_walking: "~boot, boot walk, boot step, boot stone, ~march, soldier march, guard footstep, boot footstep, boot march, patrol footstep, guard patrol, guard march ! run",
  paws_running: "~paw, run paw, paw run, beast run, animal run, wolf run, dog run, paw pad",
  shambling_steps: "shamble, shuffle step, shuffle footstep, drag step, drag foot, zombie step, undead step, zombie shuffle, limp footstep, shamble footstep, ~shuffle",
  servo_move: "~servo, servo whir, robot move, ~robot, robotic movement, servo whine",
  boots_running: "boot run, run boot, soldier run, guard run, run guard, run soldier",
  rat_squeak: "rat, rat squeak, ~squeak, rat swarm, ~mouse, ~vermin, mice ! hinge, wheel, door, floorboard, shoe, bat, toy",
  electric_arc: "~electric, electric spark, electric crackle, ~spark, electrical arc, arc electricity, electricity crackle, spark fly, ~electricity, static shock, electric buzz, electric hum, neon buzz ! heavy, forge, fire, anvil",
  heavy_electric_arc: "heavy electric, power surge, tesla coil, transformer explode, electric discharge, high voltage",
  armor_steps: "armor step, armour step, armored step, armoured step, armor walk, armored footstep, armoured footstep, armor footstep, knight walk, plate step, knight march, clank armor, armor clank, armour clank, armor footsteps, clank",
  footsteps_soft: "quiet footstep, soft footstep, sneak, stealthy footstep, light footstep, soft step, quiet step, tiptoe, sneak footstep, faint footstep, bare foot, muffled footstep",
  legs_skitter: "skitter, spider, spider leg, leg skitter, insect leg, many leg, scuttle, spider skitter, ~scurry, chitin",
  shallow_wading: "wade, wade water, footstep water, walk water, water footstep, slosh, step water",
  heavy_tread: "heavy tread, heavy step, ~lumber, lumber step, golem step, golem, stone footstep heavy, ogre step, troll step, ogre footstep, golem footstep, heavy footfall",
  wings_small: "small wing, ~flutter, wing flutter, bird wing, bat wing, ~bat, bird take flight, bird fly, flap small, bat swarm, bird scatter, ~pigeon, tiny wing, bird flight",
  wings_insect: "insect wing, wing buzz, giant insect wing, wing insect, fly wing, ~moth, dragonfly",
  steam_vent: "~steam, steam vent, steam hiss, steam release, valve hiss, pipe hiss, steam burst, pressure release, steam pipe",
  clockwork_turn: "clockwork, gear, gear turn, clockwork wind, gear grind, ~cog, cog turn, clockwork gear, mechanism turn, mechanism grind, gear click, ~winch, mechanism whir",
  digital_glitch: "~glitch, ~digital, digital glitch, computer glitch, ~hologram, data corrupt, screen glitch, computer beep",
  hydraulic_step: "hydraulic, hydraulic step, mech step, mech walk, ~mech",
  slime_slide: "~slime, ~ooze, slither, slime slide, squelch, ~squish, wet slither, ~slug, gelatinous, slime drip, wet squelch, ~tentacle",
  many_heads: "many growl, overlap growl, hydra growl, cerberus, pack growl, several growl, multiple growl",
  many_hisses: "many hiss, overlap hiss, hydra, hydra hiss, snake many, nest snake, multiple hiss, several hiss, medusa",
  water_surge: "water surge, ~wave, water rush, ~flood, wave crash, ~surge, flood water, tidal wave, water burst, wave break, ~torrent, ~whirlpool ! magic, arcane, power, energy, hand, sound, shock",
  mandibles_click: "mandible, mandible click, insect click, ~pincer, ~chitter, beetle click",
  wrappings_drag: "mummy, mummy drag, bandage drag, wrapping drag, mummy shuffle",
  roots_creak: "~root, root creak, ~vine, vine creak, treant, plant creak, root crack, vine grow, tree groan, root twist",
  burrow_pass: "burrow, burrow earth, tunnel under, under ground move, bulette, earth churn, burrow creature, dig claw",
  small_chatter: "goblin, goblin chatter, kobold, creature chatter, goblin laugh, goblin cackle, kobold chatter, chatter creature, ~imp, gibber, goblin giggle",
  siren_song: "siren song, siren sing, enchanting song, haunting song, mermaid, ethereal singing, ethereal song, haunting singing, mermaid song, ghostly singing",
  maw_snap: "jaw snap, ~jaw, teeth snap, ~bite, teeth gnash, ~maw, snap jaw, chomp, beast bite",
  hound_bark: "~bark, dog bark, ~dog, hound, hound bay, dog howl, hound bark, guard dog, hound howl, bay hound, bark echo, distant bark ! tree, growl",
  radio_static: "~radio, static, radio static, radio crackle, comm crackle, comm static ! electric, shock",
  wind_howl: "~wind, ~gust, wind howl, howl wind, gale, wind gust, whistle wind, cold wind, wind moan, wind whistle, wind wail, wind scream, howl gale, howl storm, draft ! wolf, coyote, dog, hound, no",
  solo_yell: "~yell, ~shout, man shout, lone yell, angry shout, shout distance, fighter yell, command shout, shout order, angry yell ! crowd, people, army, group, soldier, warrior, mob, angry mob, market",
  bull_snort: "~bull, bull snort, ~snort, minotaur, minotaur snort, ~ox, minotaur roar, ~bison ! pig, boar, laugh, horse",
  cloth_flap: "~cloth, ~cloak, cloak flap, cloth rustle, ~cape, cloak swish, canvas snap, canvas flap, canvas unfurl, banner flap, ~fabric, sail flap, ~curtain, cloth tear, flag flap, robe rustle, banner unfurl",
  kit_shift: "backpack, gear shift, pack rustle, equipment rattle, ~harness, backpack rustle, gear rattle, equipment jingle",
  mechanical_growl: "mechanical growl, robot growl, machine growl, metal growl, construct growl",
  jackal_yelp: "jackal, hyena, gnoll, yelp, coyote, hyena laugh, gnoll laugh, ~fox, dog yelp, dog whimper, gnoll cackle",
  injector_hiss: "injector, stim, syringe, hypospray, stimpack",
  turbine_flyby: "turbine, ~jet, ~aircraft, airship pass, jet flyby, spaceship pass, hover vehicle, starship pass, ship flyby, ~plane",
  cloak_shift: "cloak field, cloaking device, invisibility shimmer, invisibility field, stealth field",
  living_flame: "living flame, fire elemental, flame elemental, crackle flame, crackle fire, fire pop, log pop, ember, hearth, fire crackle, flame crackle",
  colossal_call: "~colossal, colossal roar, colossal bellow, titan roar, giant roar, kraken, leviathan, huge roar, massive roar, tarrasque, giant bellow, ~bellow, sea monster",
  watch_whistle: "~whistle, watch whistle, guard whistle, whistle blow, sharp whistle, piercing whistle, police whistle, shrill whistle, alarm whistle ! wind, kettle, slide, comedic, comic, arrow, tune, bird, tea, train, song, air, steam, rising, fall",
  charge_up: "weapon charge, charge up, energy charge, power up, laser charge, charge weapon",
  rail_pass: "~train, railway, locomotive, train pass, ~rail, train approach, ~tram, subway",
  loom_cycle: "loom, loom shuttle, weave loom",
  ritual_murmur: "~chant, ritual chant, ~ritual, cultist chant, cult chant, priest chant, prayer murmur, monk chant, chant low, ritual hum, ~pray, ~prayer, chorus chant, ~hymn",
  heavy_engine: "~engine, ~motor, heavy engine, engine rumble, engine start, ~truck, engine roar, machine rumble, generator, vehicle engine",
  raptor_cry: "raptor, hawk, eagle, ~falcon, hawk cry, eagle cry, hawk screech, eagle screech, ~griffon, ~gryphon, ~griffin, ~roc, hawk scream, eagle scream, bird prey",
  owl_bellow: "owl, owl hoot, owlbear, owl screech, hoot, owlbear roar, owlbear screech",
  wyrmling_call: "wyrmling, pseudodragon, small dragon, baby dragon, dragon chirp, young dragon",
  boar_grunt: "~boar, ~pig, boar grunt, pig grunt, hog, pig squeal, boar squeal, pig snort, boar snort, ~sow",
  vial_clink: "~vial, vial clink, bottle clink, flask clink, potion clink, glass bottle clink, ~flask, bottle rattle ! shatter, break, smash, drink, throw, uncork",
  ad_chime: "advertisement, advert, announcement chime, jingle advert, public announcement, intercom, notification chime",
  microbots_unfold: "microbot, nanobot, nanite, nanite swarm, small robot swarm",
  foghorn_call: "foghorn, fog horn, ship horn, ship horn fog",
  shutter_click: "~camera, camera shutter, photograph, camera click, camera flash",
  watch_tick: "~clock, clock tick, ~tick, watch tick, pocket watch, ~timer, ~countdown",
  oar_stroke: "oar, ~row, row boat, ~paddle, oar stroke, oar water, oar splash, boat row",
};

type Phrase = { cue: string; words: string[]; loose: boolean; not: ReadonlySet<string> };

// Stop words that say something of a sound: "cave in", "no wind".
const KEPT = new Set(["in", "no", "off", "up", "under", "out"]);

// Forms the stemmer leaves apart from their word, and words its stem would
// take for another ("cheerful" is no cheer).
const SAME_WORD = new Map(
  Object.entries({
    broke: "break", broken: "break", shut: "close", footfall: "footstep", footfalls: "footstep", hooves: "hoof", wolves: "wolf", leaves: "leaf",
    thunderous: "loud", thundering: "loud", cheerful: "merry", cheerfully: "merry", struck: "strike", fell: "fall", fallen: "fall", rang: "ring", ran: "run", drew: "draw", drawn: "draw", blew: "blow",
    swung: "swing", sprung: "spring", laughter: "laugh", mice: "mouse", knives: "knife", teeth: "tooth", feet: "foot", froze: "freeze", frozen: "freeze",
    dying: "die", dies: "die", creaking: "creak", weeping: "weep", wept: "weep", ghostly: "ghost", spectral: "ghost", ethereal: "haunting",
    magical: "magic", mystical: "magic", slams: "slam", armour: "armor", armoured: "armor", armored: "armor", bestial: "beast", faraway: "distant", slid: "slide",
    panicked: "panic", panicking: "panic", floodwater: "flood", floodwaters: "flood", creepy: "eerie", spooky: "eerie", sobbing: "sob", necromantic: "necrotic", rocks: "stone", rock: "stone", stones: "stone", gunfire: "gunshot",
    cracked: "crack", wooden: "wood", timbers: "timber", fiery: "fire", flaming: "flame", icy: "ice", shrieking: "shriek", cawing: "caw",
  }),
);

// The words that are heard, in order: articles and the like left out.
const stop = stopWordsFor("english");
const stemsOf = (text: string) =>
  stemmerWords(text, "english")
    .filter((word) => !stop.has(word) || KEPT.has(word))
    .map((word) => stemWord(SAME_WORD.get(word) ?? word, "english"));

const list = (text: string | undefined) => (text ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);

const phrases: Phrase[] = Object.entries(PHRASES).flatMap(([cue, line]) => {
  const [said, not] = line.split("!");
  const barred = new Set(list(not).flatMap(stemsOf));
  return list(said).map((phrase) => ({ cue, words: [...new Set(stemsOf(phrase.replace("~", "")))], loose: phrase.startsWith("~"), not: barred }));
});

// As much as can be said around a loose word.
const SHORT = 2;
// How many other words may stand between a phrase's own: "the lid of the
// chest creaks open" is a chest opened, and a heavy latch and, later in the
// line, some steps are not heavy footsteps.
const BETWEEN = 2;

// The closest these words stand together in the text, first and last of them
// counted, or null when one is missing.
function spanOf(said: readonly string[], words: readonly string[]): { length: number; first: number } | null {
  let best: { length: number; first: number } | null = null;
  for (let first = 0; first < said.length; first += 1) {
    if (!words.includes(said[first])) {
      continue;
    }
    const last = Math.max(...words.map((word) => (said.indexOf(word, first) < 0 ? Infinity : said.indexOf(word, first))));
    if (Number.isFinite(last) && (!best || last - first + 1 < best.length)) {
      best = { length: last - first + 1, first };
    }
  }
  return best;
}

// The cue these words ask for: an exact id first (a fight's optionalStings
// name their creatures' sounds by id, and the host's panel sends one), then
// the phrase with the most words in the text, the earliest said on a tie.
// Null when the library has nothing for it.
export function stingForWords(text: string): AmbienceCue | null {
  const asked = text.trim();
  const exact = asked === "roar" || asked === "turn" ? null : cueById(asked);
  if (exact?.layer === "sting") {
    return exact;
  }
  const said = stemsOf(asked.replace(/[_-]/g, " "));
  let best: { cue: string; size: number; first: number } | null = null;
  for (const { cue, words, loose, not } of phrases) {
    if ((loose && said.length > SHORT) || said.some((word) => not.has(word))) {
      continue;
    }
    const span = spanOf(said, words);
    if (!span || span.length > words.length + BETWEEN) {
      continue;
    }
    if (!best || words.length > best.size || (words.length === best.size && span.first < best.first)) {
      best = { cue, size: words.length, first: span.first };
    }
  }
  return best ? (cueById(best.cue) ?? null) : null;
}

// Every cue some words reach: the test holds the table to the catalog.
export const wordedCueIds = (): string[] => Object.keys(PHRASES);

// Cues that tell of one moment, so a moment already heard is not heard again
// under another name: the app has played a fireball, and the storyteller asks
// for an explosion.
const MOMENTS: ReadonlyArray<readonly string[]> = [
  ["spell_fire", "explosion", "living_flame"],
  ["spell_thunder", "thunder", "electric_arc", "heavy_electric_arc"],
  ["hit_melee", "hit_crit", "swing_miss", "sword_clash", "shield_block", "heavy_impact"],
  ["hit_ranged", "arrow_release"],
  ["gunshot", "energy_shot"],
  ["death", "body_fall", "thud"],
  ["heal", "drink", "vial_clink", "spell_radiant"],
  ["magic_cast", "magic_pulse"],
  ["teleport", "portal_open"],
  ["trap_trigger", "clockwork_turn"],
  ["door_secret", "stone_collapse"],
];

export function sameMoment(one: string, other: string): boolean {
  return one === other || MOMENTS.some((cues) => cues.includes(one) && cues.includes(other));
}
