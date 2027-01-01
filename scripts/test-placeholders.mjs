// Every path src/lib/placeholders.ts can return must be a file that exists,
// every file that ships must be one some resolver can return, and the whole
// set must fit the byte budget the client apps carry it under.
//
// The resolver is a table of constants rather than a manifest lookup, which is
// the right call for a render path but means the table can drift from what
// scripts/generate-placeholders.mjs actually rendered. This walks the whole
// input space - every race, class, gender, genre, role, scene kind and creature
// type the app can hold, plus all 576 bestiary entries at their real cr - and
// asserts the answer resolves. A missing plate is a broken image in front of
// a player, so it fails the build rather than warning. The reverse check
// catches the other drift: a plate rendered for a slot nothing draws is dead
// weight in every APK.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const R = await import("../src/lib/placeholders.ts");
const { CREATURE_TYPES } = await import("../src/lib/bestiary/statblock.ts");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = path.join(ROOT, "public");
const SET_DIR = path.join(PUBLIC, "assets", "placeholders");

// The whole set rides inside the desktop app and the Android APK. These are
// ceilings, not targets. Every plate ships at the size the UI draws
// (scripts/generate-placeholders.mjs: 256 px squares, scenes no wider than
// 704 px, quality 70): the 512 px creature plates and 1000 px scenes that
// arrived with the majority-vote batches were downsized on 2026-10-12, which
// took the set from 27.8 MiB to 9.8 MiB and the apps down with it. The
// painted creature plates now sit under the same 48 KiB ceiling as the
// race/class portraits (the largest is 26 KiB); scenes top out at 102 KiB.
// The total leaves room for another batch at these sizes, not for a return
// to the painted ones.
//
// Raised from 12 MiB to 12.5 MiB on 2026-11-13 for the eleven lineages
// Smoebo painted (33 plates, 320 KB: docs/art/species-portraits-2026-11-13.json),
// which took the set to 11.98 MiB, 21 KB under the old ceiling. Every byte
// here ships in the desktop and Android app payloads, so the ceiling moves
// only by the half MiB that leaves room for one more batch of this size.
//
// Raised from 12.5 MiB to 13 MiB on 2026-11-17 for core SRD monster batch 2
// (36 plates), which took the set to
// 12.70 MiB. Albert approved going past the old ceiling to replace the
// remaining type-plate fallbacks; it moves again only by a half MiB per batch.
//
// Raised from 13 MiB to 13.25 MiB on 2026-11-17 for core SRD monster batch 3
// (the 56 plain beasts, 440 KB), which took the set to 13.15 MiB. A quarter
// MiB is the smallest step that fits them; only the 9 ordinary NPC stat
// blocks still fall back to a type plate, and they stay generic on purpose.
//
// Raised from 13.25 MiB to 14.75 MiB on 2026-11-17 for the 108 enemy NPC race
// plates (the nine remaining roles x four races x three presentations,
// 1.53 MiB), which took the set to 14.65 MiB. They are encoded at cwebp q90
// -sharp_yuv so their detail matches the archer and dark knight plates
// (13-18 KB each); Albert's rule is no visible quality loss over a small cap.
// Raised again to 15.25 MiB on 2026-11-18 after repainting 96 of the plates
// waist-up so every weapon hand and arm is visible (no outpainted edges).
// Raised to 15.5 MiB on 2026-11-18 for 30 dragon age plates (wyrmling,
// adult and ancient for all ten colours, about 0.27 MiB) so each age gets
// its own painting instead of sharing the young plate.
// Lowered to 14.5 MiB on 2026-11-18: the 108 enemy NPC race plates above were
// re-encoded from q90 to q75 (method 6, sharp-yuv), 2.04 MiB to 0.89 MiB, with
// no difference at the 96px and 40px token sizes or the 96px portrait, which
// took the set to 14.25 MiB.
//
// Raised from 14.5 MiB to 17.25 MiB on 2026-11-27, once, for the creatures
// of the five genres past fantasy: 255 of their 413 bestiary entries still
// draw a bare type or boss plate. One whose stat block already has a painting
// reuses it by slug and adds no bytes; the 3 MiB is for those with no fantasy
// counterpart, about 250 plates at the monster folder's 12 KB average. The
// number is the batch Smoebo painted for them, which comes to just over
// 17 MiB, at the quarter MiB that holds it. The set is 11% of the 131 MB
// Android APK (client 0.31.2) and this is a little over 2% more. It is sized
// to finish the set, not to grow it: the earlier raises came a batch at a
// time, six in two weeks, and each one was a decision nobody had to make
// about the whole. Past 17.25 MiB a new plate takes the place of one that
// ships.
// That batch landed on 2026-11-28: 284 plates (2.79 MiB) took the set to
// 17.05 MiB. 153 of them are generic roles painted once per presentation
// (ROLE_PRESENTATION_PLATES in src/lib/placeholders.ts), so a role's plate
// agrees with the gender its foe carries.
const BUDGET_TOTAL_BYTES = 17.25 * 1024 * 1024;
const BUDGET_FILE_BYTES = 48 * 1024;
const BUDGET_SCENE_FILE_BYTES = 128 * 1024;
const BUDGET_PAINTED_SQUARE_BYTES = 48 * 1024;

const failures = [];
const reached = new Set();
let checked = 0;

function check(url, label) {
  checked += 1;
  reached.add(url);
  const file = path.join(PUBLIC, url.replace(/^\//, ""));
  if (!existsSync(file)) {
    failures.push(`${label} -> ${url}`);
  }
}

// The sheet's choices (src/lib/gender.ts), plus free text an old sheet may hold.
const GENDER_INPUTS = ["", "Female", "Male", "Nonbinary", "she/her", "?"];
const GENRES = [
  "high_fantasy", "dark_fantasy", "mystery", "horror",
  "cyberpunk", "steampunk", "post_apocalyptic", "custom", "",
];

const races = JSON.parse(readFileSync(path.join(ROOT, "src/lib/srd/races.json"), "utf8")).races;
const srdClasses = JSON.parse(readFileSync(path.join(ROOT, "src/lib/srd/classes.json"), "utf8")).classes;
const genreClasses = [];
for (const file of ["cyberpunk", "steampunk", "horror", "mystery", "post-apocalyptic", "dark-fantasy"]) {
  const data = JSON.parse(readFileSync(path.join(ROOT, `src/lib/classes/${file}.json`), "utf8"));
  genreClasses.push(...data.classes.map((entry) => entry.id));
}

// Characters: every race x gender, every class x gender, and the bare
// fallbacks with nothing known at all.
for (const gender of GENDER_INPUTS) {
  for (const race of races) {
    check(R.characterPlaceholder({ race: race.id, gender }), `race ${race.id}/${gender}`);
  }
  // The content pack's classes from other books (Marshal, Mechanist) have
  // three-gender plates like the genre classes (issue #116).
  for (const klass of [...srdClasses.map((entry) => entry.id), ...genreClasses, "marshal", "mechanist"]) {
    check(R.characterPlaceholder({ class: klass, gender }), `class ${klass}/${gender}`);
  }
  for (const genre of GENRES) {
    check(R.characterPlaceholder({ genre, gender }), `genre lead ${genre}/${gender}`);
    check(R.characterPlaceholder({ gender }), `bare ${gender}`);
  }
  // Pack races mapped by id (Tome of Heroes and the rest), so their plates
  // are reachable.
  for (const id of R.raceFamilyIds()) {
    check(R.characterPlaceholder({ race: id, gender }), `pack race ${id}/${gender}`);
  }
  // An unknown race or class must still land somewhere real.
  check(R.characterPlaceholder({ race: "spacefolk", class: "chronomancer", gender }), `unknown/${gender}`);
  // Every race in every genre: the wasteland's half-orc is its mutant lead.
  for (const genre of GENRES) {
    for (const race of races) {
      check(R.characterPlaceholder({ race: race.id, genre, gender }), `race ${race.id}/${genre}/${gender}`);
    }
  }
  const mutant = R.characterPlaceholder({ race: "half_orc", genre: "post_apocalyptic", gender });
  if (!mutant.includes("post-apocalyptic-mutant")) {
    failures.push(`a wasteland half-orc drew ${mutant}, not the mutant lead`);
  }
  // A species with a face of its own keeps it in any class: the class plates
  // are painted human, and a minotaur fighter drew a human fighter (0.31.1
  // playtest). A near-human species still wears its class's plate.
  for (const [race, klass, plate] of [
    ["bhain-kwai", "fighter", "character-race/bhain-kwai-"],
    ["bhain-kwai", "paladin", "character-race/bhain-kwai-"],
    ["toh_minotaur", "barbarian", "character-race/minotaur-"],
    ["dragonborn", "wizard", "character-race/dragonborn-"],
    ["tortle", "monk", "character-race/tortle-"],
    // The 2026-11-13 lineages: a beast's, a bird's, a reptile's or a
    // goblin's head keeps its own plate; a fairy, a centaur or a shifter
    // reads true in the class's gear.
    ["aarakocra", "monk", "character-race/aarakocra-"],
    ["owlfolk", "wizard", "character-race/owlfolk-"],
    ["rabbitfolk", "rogue", "character-race/rabbitfolk-"],
    ["kobold", "sorcerer", "character-race/kobold-"],
    ["serpentfolk", "warlock", "character-race/serpentfolk-"],
    ["hobgoblin", "fighter", "character-race/hobgoblin-"],
    ["satyr", "bard", "character-race/satyr-"],
    ["triton", "paladin", "character-race/triton-"],
    // Skin, tusks and horns no human has.
    ["orc", "fighter", "character-race/orc-"],
    ["half_orc", "barbarian", "character-race/half-orc-"],
    ["tiefling", "warlock", "character-race/tiefling-"],
    ["goliath", "fighter", "character-race/goliath-"],
    ["fire_genasi", "sorcerer", "character-race/genasi-fire-"],
    ["dwarf", "cleric", "character-class/cleric-"],
    ["high_elf", "wizard", "character-class/wizard-"],
    ["fairy", "druid", "character-class/druid-"],
    ["centaur", "ranger", "character-class/ranger-"],
    ["shifter", "barbarian", "character-class/barbarian-"],
    ["human", "fighter", "character-class/fighter-"],
    ["high_elf", "wizard", "character-class/wizard-"],
    ["hill_dwarf", "cleric", "character-class/cleric-"],
  ]) {
    const drawn = R.characterPlaceholder({ race, class: klass, gender });
    check(drawn, `${race} ${klass}/${gender}`);
    if (!drawn.includes(plate)) {
      failures.push(`a ${race} ${klass} drew ${drawn}, not ${plate}*`);
    }
  }
}

// Monsters: every creature type, the swarm alias, junk, and the boss band,
// in every genre, under a spread of seeds so both plates of a two-plate
// type get drawn.
for (const type of [...CREATURE_TYPES, "swarm", "Humanoid (goblinoid)", "", "nonsense"]) {
  check(R.monsterPlaceholder(type), `monster ${type}`);
  for (const genre of GENRES) {
    check(R.monsterPlaceholder(type, { cr: 20, genre }), `boss ${genre}`);
    for (const seed of ["", "a", "b", "c", "d", "e", "f"]) {
      check(R.monsterPlaceholder(type, { cr: 1, genre, seed }), `mook ${genre}/${type}/${seed}`);
    }
  }
}

// Every bestiary entry the app ships, at its real cr and genre.
for (const file of ["high-fantasy", "dark-fantasy", "cyberpunk", "horror", "mystery", "post-apocalyptic", "steampunk"]) {
  const entries = JSON.parse(readFileSync(path.join(ROOT, `src/lib/bestiary/${file}.json`), "utf8")).entries;
  for (const entry of entries) {
    check(
      R.monsterPlaceholder(entry.type, { cr: entry.cr, genre: file, seed: entry.slug, slug: entry.slug, name: entry.name }),
      `${file}/${entry.slug}`,
    );
    // The bare type answer (a caller with no slug) still resolves too.
    check(R.monsterPlaceholder(entry.type, { cr: entry.cr, genre: file, seed: entry.slug }), `${file}/${entry.slug} by type`);
  }
}

// Creature families: every family key and alias, by slug and by its own SRD
// name, in every genre, at a mook's cr and a boss's. This is what makes each
// painted family plate reachable for the reverse check below; three of them
// (animated-armor, brown-bear, rust-monster) are in no fantasy bestiary and
// are only met through the content pack or a homebrew name.
const titleCase = (key) => key.split("-").map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");
for (const [key, plate] of Object.entries(R.MONSTER_FAMILIES)) {
  // A role painted per presentation has three plates and no bare one
  // (ROLE_PRESENTATION_PLATES, checked below).
  if (!R.ROLE_PRESENTATION_PLATES[plate] && !existsSync(path.join(SET_DIR, "monster", `${plate}.webp`))) {
    failures.push(`MONSTER_FAMILIES ${key} -> ${plate} has no plate on disk`);
  }
  for (const genre of GENRES) {
    for (const cr of [1, 20]) {
      check(R.monsterPlaceholder("monstrosity", { cr, genre, slug: key, name: titleCase(key) }), `family ${key}/${genre}/${cr}`);
      check(R.monsterPlaceholder("monstrosity", { cr, genre, name: titleCase(key) }), `family by name ${key}/${genre}/${cr}`);
    }
  }
}

// The lookup order, case by case.
// Where a stem lives: under monster/ unless it names its group ("npc/guard").
const stemPath = (stem) => (stem.includes("/") ? `/${stem}.webp` : `/monster/${stem}.webp`);
// A role painted per presentation (ROLE_PRESENTATION_PLATES) is expected as
// the plate for `presentation`; a look that records no gender is neutral.
const expectPlate = (label, url, plate, presentation = "neutral") => {
  checked += 1;
  const want = R.ROLE_PRESENTATION_PLATES[plate]?.[presentation] ?? plate;
  if (!url.endsWith(stemPath(want))) {
    failures.push(`${label} drew ${url}, expected ${stemPath(want)}`);
  }
};
// Family hit: an owlbear is an owlbear, not a monstrosity.
expectPlate("family hit", R.monsterPlaceholder("monstrosity", { cr: 3, genre: "high_fantasy", slug: "owlbear", name: "Owlbear" }), "owlbear");
// Family hit from the name alone (a homebrew monster with no slug), numbered
// the way an encounter numbers a run.
expectPlate("family by name", R.monsterPlaceholder("undead", { cr: 1, genre: "high_fantasy", name: "Ghoul 2" }), "ghoul");
// Alias hit: a ghast shares the ghoul's plate, a polar bear the brown bear's.
expectPlate("alias ghast", R.monsterPlaceholder("undead", { cr: 2, genre: "high_fantasy", slug: "ghast", name: "Ghast" }), "ghoul");
expectPlate("alias polar bear", R.monsterPlaceholder("beast", { cr: 2, genre: "", slug: "polar-bear", name: "Polar Bear" }), "brown-bear");
// The lich (CR 21) beats the boss override, in fantasy and dark fantasy.
expectPlate("lich over boss", R.monsterPlaceholder("undead", { cr: 21, genre: "high_fantasy", slug: "lich", name: "Lich" }), "lich");
expectPlate("dark-fantasy lich", R.monsterPlaceholder("undead", { cr: 21, genre: "dark_fantasy", slug: "lich", name: "The Hollow Saint" }), "lich");
// ...but a CR 21 with no family is still the boss.
expectPlate("boss without family", R.monsterPlaceholder("undead", { cr: 21, genre: "high_fantasy", slug: "dracolich", name: "Dracolich" }), "high-fantasy-boss");
// Reskin guard: a cyberpunk skeleton under a name of the GM's own is some
// machine, not the fantasy skeleton; it keeps the type plate. Likewise a
// renamed lich keeps the cyberpunk boss, and a horror werewolf called The
// Good Doctor gives nothing away. The bestiary's own Chassis Frame and
// Uploaded Founder have plates painted for them; a Sump Rat is still a rat,
// so it draws the painted rat (GENRE_FAMILY_REUSE, checked in full below).
expectPlate("cyberpunk renamed skeleton", R.monsterPlaceholder("undead", { cr: 0.25, genre: "cyberpunk", seed: "skeleton", slug: "skeleton", name: "Bone Rig" }), "undead");
expectPlate("cyberpunk chassis frame", R.monsterPlaceholder("undead", { cr: 0.25, genre: "cyberpunk", seed: "skeleton", slug: "skeleton", name: "Chassis Frame" }), "cyberpunk-chassis-frame");
expectPlate("cyberpunk sump rat", R.monsterPlaceholder("beast", { cr: 0.125, genre: "cyberpunk", seed: "giant-rat", slug: "giant-rat", name: "Sump Rat" }), "giant-rat");
expectPlate("cyberpunk renamed rat", R.monsterPlaceholder("beast", { cr: 0.125, genre: "cyberpunk", seed: "giant-rat", slug: "giant-rat", name: "Drain Vermin" }), "beast");
// (The wasteland's Rad-Rat is no longer a type plate: it is a four-legged
// predator now, below with the genre tokens.)
expectPlate("wasteland rad-rat", R.monsterPlaceholder("beast", { cr: 0.125, genre: "post_apocalyptic", seed: "giant-rat", slug: "giant-rat", name: "Rad-Rat" }), "post-apocalyptic-predator");
expectPlate("cyberpunk renamed lich", R.monsterPlaceholder("undead", { cr: 21, genre: "cyberpunk", slug: "lich", name: "The Ghost in the Boardroom" }), "cyberpunk-boss");
expectPlate("cyberpunk uploaded founder", R.monsterPlaceholder("undead", { cr: 21, genre: "cyberpunk", slug: "lich", name: "The Uploaded Founder" }), "cyberpunk-uploaded-founder");
const goodDoctor = R.monsterPlaceholder("humanoid", { cr: 3, genre: "horror", slug: "werewolf", name: "The Good Doctor" });
if (goodDoctor.includes("/werewolf.")) {
  failures.push(`horror's The Good Doctor drew ${goodDoctor}, giving the werewolf away`);
}
// The reveal (reveal_enemy): once the table has seen what a disguised
// creature is, its token is the creature it fights as. Before this the doctor
// who turned into a wolf stayed a person on the board to the end of the fight.
// In every genre, since the GM decides what was a disguise: horror and mystery
// are only where it happens most. A row's last cell is true where the art
// for the enemy's unrevealed face is still to merge, so only the revealed
// plate is held, and that the two differ.
for (const [genre, name, slug, plate, facePending] of [
  ["horror", "The Good Doctor", "werewolf", "werewolf"],
  ["mystery", "The Night Clerk", "vampire-spawn", "vampire-spawn"],
  ["horror", "The Landlord", "wererat", "wererat"],
  ["horror", "The Old Family", "vampire", "vampire"],
  ["horror", "The Archivist", "lich", "lich"],
  ["mystery", "The Untouchable Magnate", "rakshasa", "rakshasa"],
  ["mystery", "The Locked Chest", "mimic", "mimic"],
  // Shapechangers and the veiled, kept off their plates in horror and mystery
  // (GENRE_FAMILY_REUSE leaves them out).
  ["mystery", "The Impostor", "doppelganger", "doppelganger"],
  ["horror", "The Lady of the Manor", "lamia", "lamia"],
  ["horror", "The Veiled Widow", "medusa", "medusa"],
  // An alias: the mummy lord shares the mummy's plate until it has its own.
  ["horror", "The First Founder", "mummy-lord", R.MONSTER_FAMILIES["mummy-lord"]],
  // The stat block's plate is the wrong picture for these, so each has a
  // revealed plate of its own (REVEALED_ENEMY_PLATES): the mimic's is a
  // treasure chest, and the settings that explain monsters with science do
  // not reveal a caped vampire.
  ["horror", "The Wrong Door", "mimic", "horror-wrong-door-revealed"],
  ["horror", "Wrong Door 2", "mimic", "horror-wrong-door-revealed"],
  ["cyberpunk", "Board Chairman", "rakshasa", "cyberpunk-board-chairman-revealed", true],
  ["cyberpunk", "Immortality Baron", "vampire", "cyberpunk-immortality-baron-revealed", true],
  ["cyberpunk", "Sewer Cell Operative", "wererat", "cyberpunk-sewer-operative-revealed", true],
  ["post_apocalyptic", "The Blood Baron", "vampire", "post-apocalyptic-blood-baron-revealed", true],
  // The other genres with nothing painted for the name: the stat block's.
  ["cyberpunk", "The Uploaded Founder", "lich", "lich"],
  ["steampunk", "The Peer of the Realm", "vampire", "vampire", true],
  ["post_apocalyptic", "Blood Baron's Thrall", "vampire-spawn", "vampire-spawn"],
  // The same creatures in steampunk and the wasteland, which reused the
  // plate from the first round until they left GENRE_FAMILY_REUSE too.
  ["steampunk", "Sewer Guildsman", "wererat", "wererat"],
  ["steampunk", "The Understudy", "doppelganger", "doppelganger"],
  ["steampunk", "The Cabaret Queen", "lamia", "lamia"],
  ["steampunk", "The Night Shift", "vampire-spawn", "vampire-spawn"],
  ["post_apocalyptic", "Moon-Howler", "werewolf", "werewolf"],
  ["post_apocalyptic", "Sewer King's Agent", "wererat", "wererat"],
  ["post_apocalyptic", "Skin-Taker", "doppelganger", "doppelganger"],
  // A revealed plate belongs to its genre: the same name elsewhere is its
  // stat block.
  ["mystery", "The Wrong Door", "mimic", "mimic"],
  ["horror", "Board Chairman", "rakshasa", "rakshasa"],
]) {
  const look = { cr: 3, genre, seed: name, slug, name };
  const hidden = R.monsterPlaceholder("humanoid", look);
  const shown = R.monsterPlaceholder("humanoid", { ...look, revealed: true });
  if (hidden === shown) {
    failures.push(`${genre}'s ${name} draws ${hidden} revealed or not`);
  }
  if (!facePending && new RegExp(`/${plate}\\.webp$`).test(hidden)) {
    failures.push(`${genre}'s ${name} drew the ${plate} before anyone revealed it`);
  }
  // A real file, and a plate some resolver draws (the reverse check below).
  check(shown, `${genre} ${name} revealed`);
  expectPlate(`${genre} ${name} revealed`, shown, plate);
}
// Nothing else moves. An enemy nobody revealed, in any genre; and one whose
// plate is already its stat block's (fantasy draws the family from the first
// round), which a reveal leaves as it is.
for (const genre of ["high_fantasy", "dark_fantasy", "mystery", "horror", "cyberpunk", "steampunk", "post_apocalyptic", "custom", ""]) {
  for (const [type, slug, name] of [["humanoid", "werewolf", "The Good Doctor"], ["beast", "giant-rat", "Sump Rat"], ["humanoid", "bandit", "Hired Rough"], ["undead", "lich", "Lich"], ["fiend", "rakshasa", "Board Chairman"]]) {
    const look = { cr: 3, genre, seed: name, slug, name };
    const plain = R.monsterPlaceholder(type, look);
    if (R.monsterPlaceholder(type, { ...look, revealed: false }) !== plain || R.monsterPlaceholder(type, { ...look, revealed: null }) !== plain) {
      failures.push(`${genre || "no genre"}: an unrevealed ${name} changed its plate`);
    }
    const family = R.MONSTER_FAMILIES[slug];
    if (plain.endsWith(`/monster/${family}.webp`) && R.monsterPlaceholder(type, { ...look, revealed: true }) !== plain) {
      failures.push(`${genre || "no genre"}: revealing ${name}, already drawn as its ${family}, changed its plate`);
    }
  }
}
// A revealed enemy with no other face to show: no painted creature behind its
// stat block, a stat block somebody wrote (whatever it is called), and a
// person known by what they do (a Road Vulture is a bandit and a Smiling
// Neighbor a cultist, with no creature behind either).
for (const [slug, name] of [["swamp-gulper", "The Thing in the Well"], ["custom", "The Thing in the Well"], ["homebrew:abc", "Werewolf"], ["homebrew:abc", "The Wrong Door"], [undefined, "The Thing in the Well"], ["bandit", "Road Vulture"], ["cultist", "Smiling Neighbor"]]) {
  for (const genre of ["horror", "mystery", "cyberpunk", "steampunk", "post_apocalyptic", "high_fantasy"]) {
    const look = { cr: 3, genre, seed: name, slug, name, race: "human", gender: "Female" };
    if (R.monsterPlaceholder("monstrosity", { ...look, revealed: true }) !== R.monsterPlaceholder("monstrosity", look)) {
      failures.push(`${genre}: revealing ${name} (${slug}) with no painted creature behind it changed its plate`);
    }
  }
}
// A creature in another form (formPlaceholder): Polymorph and True Polymorph
// at an enemy, Wild Shape and the shape spells on a character. The form is
// the creature itself, so its own plate is drawn in every genre, the reskin
// genres too, and nothing of the creature under it is asked: an ogre turned
// into a goat drew the ogre, and a druid as a wolf drew her portrait.
{
  const { SHAPE_FORMS } = await import("../src/lib/srd/beast-forms.ts");
  const GENRES = ["high_fantasy", "dark_fantasy", "mystery", "horror", "cyberpunk", "steampunk", "post_apocalyptic", "custom", ""];
  for (const genre of GENRES) {
    for (const [form, type, plate] of [
      ["Wolf", "beast", "wolf"],
      ["Brown Bear", "beast", "brown-bear"],
      ["Tiger", "beast", "tiger"],
      ["Giant Bat", "beast", "giant-bat"],
      ["Goat", "beast", "goat"],
      // Elemental Wild Shape (Circle of the Moon), and True Polymorph's any creature.
      ["Air Elemental", "elemental", "air-elemental"],
      ["Earth Elemental", "elemental", "earth-elemental"],
      ["Fire Elemental", "elemental", "fire-elemental"],
      ["Water Elemental", "elemental", "water-elemental"],
      ["Ogre", "giant", "ogre"],
      // The form table's name is matched as a card's is: its case and spacing do not matter.
      ["brown bear", "beast", "brown-bear"],
    ]) {
      expectPlate(`${genre || "no genre"}: the form ${form}`, R.formPlaceholder(form, type, { genre, seed: "The Butcher" }), plate);
    }
    // A form nobody painted (Wild Shape may name a beast the table does not
    // list): the plate its creature type draws for a nameless creature, and
    // a form recorded with no type is a beast.
    const unlisted = R.formPlaceholder("Marsh Strider", "beast", { genre, seed: "Wren Hale" });
    checked += 1;
    if (unlisted !== R.monsterPlaceholder("beast", { genre, seed: "Wren Hale" }) || unlisted !== R.formPlaceholder("Marsh Strider", null, { genre, seed: "Wren Hale" })) {
      failures.push(`${genre || "no genre"}: an unpainted beast form drew ${unlisted}`);
    }
    check(unlisted, `${genre || "no genre"}: an unpainted beast form`);
  }
  // Every form the engine can give (each SRD creature) draws a file that
  // exists, in a genre with plates of its own and in one without.
  for (const form of SHAPE_FORMS) {
    for (const genre of ["high_fantasy", "cyberpunk"]) {
      check(R.formPlaceholder(form.name, form.type, { genre, seed: form.name }), `the form ${form.name} in ${genre}`);
    }
  }
  // Every beast, the forms Wild Shape and Polymorph give, has its own plate:
  // a druid is never the generic beast in a form the rules list.
  for (const form of SHAPE_FORMS.filter((entry) => entry.type === "beast")) {
    checked += 1;
    if (!/\/monster\/(?!beast\.webp)[a-z0-9-]+\.webp$/.test(R.formPlaceholder(form.name, form.type)) || R.formPlaceholder(form.name, form.type) === R.monsterPlaceholder("beast", {})) {
      failures.push(`the beast form ${form.name} has no plate of its own`);
    }
  }
  // A form whose name carries a slash keys as two words, and the slug it
  // ships under has none: a character shapechanged into one drew the bare
  // fiend.
  expectPlate("the form Succubus/Incubus", R.formPlaceholder("Succubus/Incubus", "fiend", { genre: "high_fantasy" }), "succubusincubus");
  // Every form the table lists whose own slug has a plate draws that plate,
  // however its name is punctuated.
  for (const form of SHAPE_FORMS) {
    const own = R.MONSTER_FAMILIES[form.slug];
    if (own) {
      expectPlate(`the form ${form.name}`, R.formPlaceholder(form.name, form.type), own);
    }
  }
  // Mist (Gaseous Form, Wind Walk): the plain cloud for anyone, whatever
  // they were drawn as, and the red one only for a creature drawn as the
  // vampire. A vampire behind another face is the plain cloud.
  for (const genre of ["", ...GENRES]) {
    const vampire = R.monsterPlaceholder("undead", { cr: 13, genre, slug: "vampire", name: "Vampire" });
    expectPlate(`${genre || "no genre"}: a vampire`, vampire, "vampire");
    expectPlate(`${genre || "no genre"}: a vampire as mist`, R.mistPlaceholder(vampire), "vampire-mist");
    check(R.mistPlaceholder(vampire), `${genre || "no genre"}: a vampire as mist`);
  }
  for (const own of [undefined, null, "", "/uploads/a-painted-face.webp", R.monsterPlaceholder("undead", { cr: 5, slug: "vampire-spawn", name: "Vampire Spawn" }), R.monsterPlaceholder("undead", { cr: 13, genre: "horror", slug: "vampire", name: "The Old Family" }), R.formPlaceholder("Wolf", "beast")]) {
    expectPlate(`mist over ${own}`, R.mistPlaceholder(own), "mist-form");
    check(R.mistPlaceholder(own), `mist over ${own}`);
  }
}
// Every revealed plate is named by an enemy its genre's bestiary ships, so
// the table cannot keep a plate no card can reach.
for (const [genre, plates] of Object.entries(R.REVEALED_ENEMY_PLATES)) {
  const entries = JSON.parse(readFileSync(path.join(ROOT, `src/lib/bestiary/${genre}.json`), "utf8")).entries;
  for (const [plate, names] of Object.entries(plates)) {
    if (!names.some((name) => entries.some((entry) => entry.name === name))) {
      failures.push(`${plate}: no ${genre} bestiary entry is called ${names.join(" or ")}`);
    }
  }
}
// A disguise with a recorded race is a person of that race. A werewolf
// entered as "Sister Anne, an elf woman" drew the genre's one plate for a
// humanoid, as every other disguised creature beside her did, and as no
// person with a face did: a tell before any reveal. Whatever the creature's
// type or rank, since the record says who the table sees.
for (const [genre, type, slug, name, cr] of [
  ["horror", "humanoid", "werewolf", "Sister Anne", 3],
  ["horror", "undead", "vampire", "The Old Family", 13],
  ["mystery", "fiend", "rakshasa", "The Untouchable Magnate", 13],
  ["cyberpunk", "undead", "lich", "The Uploaded Founder", 21],
  ["steampunk", "undead", "vampire", "The Peer of the Realm", 13],
  ["post_apocalyptic", "undead", "vampire-spawn", "Blood Baron's Thrall", 5],
  // And one with no painted creature behind the block at all.
  ["horror", "humanoid", "custom", "The Verger", 2],
]) {
  const look = { cr, genre, seed: name, slug, name };
  const plain = R.monsterPlaceholder(type, look);
  // A token painted for this name or block in this genre (another branch
  // paints some of these as people), found the way the resolver finds it.
  const tokens = R.GENRE_ENEMY_TOKENS[genre.replace(/_/g, "-")];
  const stem = plain.slice(plain.lastIndexOf("/") + 1, -".webp".length);
  // A token painted per presentation is drawn as one of its three plates.
  const hasToken = Boolean(tokens) && [...Object.keys(tokens.names ?? {}), ...Object.values(tokens.slugs ?? {})]
    .some((token) => token === stem || Object.values(R.ROLE_PRESENTATION_PLATES[token] ?? {}).includes(stem));
  for (const [race, gender, plate] of [["high_elf", "Female", "elf-feminine"], ["human", "Male", "human-masculine"], ["hill_dwarf", "", "dwarf-neutral"], ["Wood Elf", "Nonbinary", "wood-elf-neutral"]]) {
    const face = R.monsterPlaceholder(type, { ...look, race, gender });
    if (hasToken) {
      // Art painted for this name in this genre is still the better picture,
      // in the presentation the gender picks where it is painted per one.
      if (face !== R.monsterPlaceholder(type, { ...look, gender })) {
        failures.push(`${genre}'s ${name} has a token of its own and lost it to a recorded race: ${face}`);
      }
      continue;
    }
    if (!face.endsWith(`/character-race/${plate}.webp`)) {
      failures.push(`${genre}'s ${name}, recorded as ${race} ${gender || "(no gender)"}, drew ${face}, not ${plate}`);
    }
    check(face, `${genre} ${name} as ${race}`);
  }
  // No race on record, or none the table knows: as before.
  for (const race of [undefined, null, "", "unknown", "martian"]) {
    if (R.monsterPlaceholder(type, { ...look, race, gender: "Female" }) !== R.monsterPlaceholder(type, { ...look, gender: "Female" })) {
      failures.push(`${genre}'s ${name} with the race ${JSON.stringify(race)} changed its plate`);
    }
  }
  // The reveal still wins over the face, where there is a creature to show.
  const shown = R.monsterPlaceholder(type, { ...look, race: "high_elf", gender: "Female", revealed: true });
  if (R.MONSTER_FAMILIES[slug] && R.MONSTER_FAMILIES[slug] !== "bandit" && shown.includes("/character-race/")) {
    failures.push(`${genre}'s ${name} kept the elf's face after the reveal: ${shown}`);
  }
}
// Where something is painted for the enemy, a recorded race does not take it:
// the creature under its own name, a genre's token for the name, a role in a
// genre that draws roles (its own race plates, as before), a genre's reskin
// that is that role (horror's Road Vulture is a bandit, GENRE_FAMILY_REUSE:
// the bandit painted for the race), and a stat block somebody wrote.
for (const [genre, type, slug, name] of [
  ["horror", "humanoid", "werewolf", "Werewolf"],
  ["high_fantasy", "humanoid", "werewolf", "Captain Hale"],
  ["cyberpunk", "humanoid", "bandit", "Street Ganger"],
  ["high_fantasy", "humanoid", "bandit", "Raider"],
  ["horror", "humanoid", "bandit", "Road Vulture"],
  ["horror", "humanoid", "homebrew:abc", "Sister Anne"],
]) {
  const look = { cr: 3, genre, seed: name, slug, name };
  const face = R.monsterPlaceholder(type, { ...look, race: "high_elf", gender: "Female" });
  if (face.includes("/character-race/")) {
    failures.push(`${genre}'s ${name} (${slug}) lost its own plate to a recorded race: ${face}`);
  }
}
// ...while the SRD creature under its own name still draws its plate there.
expectPlate("cyberpunk plain troll", R.monsterPlaceholder("giant", { cr: 5, genre: "cyberpunk", slug: "troll", name: "Troll 1" }), "troll");
// Unknown creature: falls back to its type.
expectPlate("unknown creature", R.monsterPlaceholder("beast", { cr: 1, genre: "high_fantasy", slug: "swamp-gulper", name: "Swamp Gulper" }), "beast");
// Core batch 3: the plain beasts draw their own plates, giant and normal apart.
expectPlate("axe beak", R.monsterPlaceholder("beast", { cr: 0.25, genre: "high_fantasy", slug: "axe-beak", name: "Axe Beak" }), "axe-beak");
expectPlate("giant elk", R.monsterPlaceholder("beast", { cr: 2, genre: "high_fantasy", slug: "giant-elk", name: "Giant Elk" }), "giant-elk");
expectPlate("elk", R.monsterPlaceholder("beast", { cr: 0.25, genre: "high_fantasy", slug: "elk", name: "Elk" }), "elk");
expectPlate("tiger", R.monsterPlaceholder("beast", { cr: 1, genre: "high_fantasy", slug: "tiger", name: "Tiger" }), "tiger");
expectPlate("custom enemy", R.monsterPlaceholder("humanoid", { cr: 1, genre: "high_fantasy", slug: "custom", name: "Bandit Captain's Second" }), "humanoid");
// A family word inside a longer name is not the family.
expectPlate("name containing a family", R.monsterPlaceholder("humanoid", { cr: 1, genre: "high_fantasy", name: "Troll Hunter" }), "humanoid");

// The second batch. Each age of a dragon colour has its own plate (2026-11-18),
// and an ancient one (CR 23) beats the boss override like the lich does.
expectPlate("ancient black dragon", R.monsterPlaceholder("dragon", { cr: 21, genre: "high_fantasy", slug: "ancient-black-dragon", name: "Ancient Black Dragon" }), "ancient-black-dragon");
expectPlate("silver wyrmling", R.monsterPlaceholder("dragon", { cr: 2, genre: "high_fantasy", slug: "silver-dragon-wyrmling", name: "Silver Dragon Wyrmling" }), "silver-dragon-wyrmling");
// Core batch 1: green, red, brass, bronze and copper have their own young
// plates, and every other age has its own plate too.
expectPlate("young green dragon", R.monsterPlaceholder("dragon", { cr: 8, genre: "high_fantasy", slug: "young-green-dragon", name: "Young Green Dragon" }), "young-green-dragon");
expectPlate("ancient red dragon", R.monsterPlaceholder("dragon", { cr: 24, genre: "high_fantasy", slug: "ancient-red-dragon", name: "Ancient Red Dragon" }), "ancient-red-dragon");
expectPlate("brass wyrmling", R.monsterPlaceholder("dragon", { cr: 1, genre: "high_fantasy", slug: "brass-dragon-wyrmling", name: "Brass Dragon Wyrmling" }), "brass-dragon-wyrmling");
expectPlate("adult gold dragon", R.monsterPlaceholder("dragon", { cr: 17, genre: "high_fantasy", slug: "adult-gold-dragon", name: "Adult Gold Dragon" }), "adult-gold-dragon");
expectPlate("goblin by name", R.monsterPlaceholder("humanoid", { cr: 0.25, genre: "high_fantasy", name: "Goblin 3" }), "goblin");
expectPlate("tarrasque over the boss plate", R.monsterPlaceholder("monstrosity", { cr: 30, genre: "high_fantasy", slug: "tarrasque", name: "Tarrasque" }), "tarrasque");
// Core batch 2: fiends, celestials, genies and the rest have their own plates.
expectPlate("erinyes over the boss plate", R.monsterPlaceholder("fiend", { cr: 12, genre: "high_fantasy", slug: "erinyes", name: "Erinyes" }), "erinyes");
expectPlate("solar over the boss plate", R.monsterPlaceholder("celestial", { cr: 21, genre: "high_fantasy", slug: "solar", name: "Solar" }), "solar");
expectPlate("succubus/incubus", R.monsterPlaceholder("fiend", { cr: 4, genre: "high_fantasy", slug: "succubusincubus", name: "Succubus/Incubus" }), "succubusincubus");
expectPlate("ice mephit", R.monsterPlaceholder("elemental", { cr: 0.5, genre: "high_fantasy", slug: "ice-mephit", name: "Ice Mephit" }), "ice-mephit");
expectPlate("deep gnome", R.monsterPlaceholder("humanoid", { cr: 0.5, genre: "high_fantasy", slug: "deep-gnome-svirfneblin", name: "Deep Gnome (Svirfneblin)" }), "deep-gnome-svirfneblin");
expectPlate("swarm of wasps", R.monsterPlaceholder("beast", { cr: 0.5, genre: "high_fantasy", slug: "swarm-of-wasps", name: "Swarm of Wasps" }), "swarm-of-insects");
expectPlate("reef shark", R.monsterPlaceholder("beast", { cr: 0.5, genre: "", slug: "reef-shark", name: "Reef Shark" }), "giant-shark");
expectPlate("will-o'-wisp by name", R.monsterPlaceholder("undead", { cr: 2, genre: "high_fantasy", name: "Will-o'-Wisp 2" }), "will-o-wisp");
expectPlate("hydra", R.monsterPlaceholder("monstrosity", { cr: 8, genre: "dark_fantasy", slug: "hydra", name: "The Marsh Mother" }), "hydra");
// Enemy NPC roles, from the stat block and from the name.
for (const [slug, plate] of [
  ["bandit", "bandit"], ["bandit-captain", "bandit"], ["thug", "executioner"],
  ["cultist", "cultist"], ["cult-fanatic", "cultist"], ["assassin", "assassin"], ["spy", "assassin"],
  ["knight", "dark-knight"], ["scout", "archer"], ["gladiator", "gladiator"], ["druid", "battle-shaman"],
  ["archmage", "tyrant"],
]) {
  expectPlate(`npc stat block ${slug}`, R.monsterPlaceholder("humanoid", { cr: 2, genre: "high_fantasy", slug, name: titleCase(slug) }), plate);
}
expectPlate("archmage over boss", R.monsterPlaceholder("humanoid", { cr: 12, genre: "high_fantasy", slug: "archmage", name: "Archmage" }), "tyrant");
for (const [name, plate] of [
  ["Necromancer", "necromancer"], ["Pirate Captain", "pirate"], ["Corsair 3", "pirate"], ["Houndmaster", "houndmaster"],
  ["Alchemist", "alchemical-saboteur"], ["Torturer", "executioner"], ["Death Knight", "dark-knight"],
]) {
  expectPlate(`npc name ${name}`, R.monsterPlaceholder("humanoid", { cr: 3, genre: "high_fantasy", slug: "custom", name }), plate);
}
// Enemy NPCs by race and presentation: every painted cell is reached from
// the stat block and from the role itself, and each fallback holds.
for (const role of R.ENEMY_NPC_VARIANT_ROLES) {
  for (const race of R.ENEMY_NPC_VARIANT_RACES) {
    for (const presentation of ["masculine", "feminine", "neutral"]) {
      const want = `/assets/placeholders/enemy-npc/${role}-${race}-${presentation}.webp`;
      const byRole = R.enemyNpcPlaceholder(role, { race: race.replace(/-/g, "_"), presentation });
      check(byRole, `enemy npc ${role}/${race}/${presentation}`);
      if (byRole !== want) {
        failures.push(`enemy npc ${role}/${race}/${presentation} drew ${byRole}, expected ${want}`);
      }
    }
  }
}
for (const [label, url, want] of [
  // From the stat block, with gender standing in for a blank presentation.
  ["bandit captain, hill dwarf, Female", R.monsterPlaceholder("humanoid", { cr: 2, genre: "high_fantasy", slug: "bandit-captain", name: "Bandit Captain", race: "hill_dwarf", gender: "Female" }), "enemy-npc/bandit-dwarf-feminine"],
  ["scout, wood elf, Male", R.monsterPlaceholder("humanoid", { cr: 0.5, genre: "dark_fantasy", slug: "scout", name: "Scout", race: "wood_elf", gender: "Male" }), "enemy-npc/archer-elf-masculine"],
  ["knight, half-orc, no presentation", R.monsterPlaceholder("humanoid", { cr: 3, genre: "high_fantasy", slug: "knight", name: "Knight", race: "half-orc" }), "enemy-npc/dark-knight-half-orc-neutral"],
  ["cult fanatic, presentation beats gender", R.monsterPlaceholder("humanoid", { cr: 2, genre: "high_fantasy", slug: "cult-fanatic", name: "Cult Fanatic", race: "human", presentation: "feminine", gender: "Male" }), "enemy-npc/cultist-human-feminine"],
  // No race recorded: the role token, exactly as before, whatever the gender.
  ["bandit, no race", R.monsterPlaceholder("humanoid", { cr: 0.125, genre: "high_fantasy", slug: "bandit", name: "Bandit", gender: "Female" }), "monster/bandit"],
  ["bandit, race Unknown", R.monsterPlaceholder("humanoid", { cr: 0.125, genre: "high_fantasy", slug: "bandit", name: "Bandit", race: "Unknown" }), "monster/bandit"],
  // A race the role was not painted for keeps its own face, never a human one.
  ["drow bandit", R.monsterPlaceholder("humanoid", { cr: 0.125, genre: "high_fantasy", slug: "bandit", name: "Bandit", race: "drow", gender: "Female" }), "character-race/drow-feminine"],
  ["tiefling assassin", R.monsterPlaceholder("humanoid", { cr: 8, genre: "high_fantasy", slug: "assassin", name: "Assassin", race: "tiefling" }), "character-race/tiefling-neutral"],
  // Every role is painted per race now: a hill dwarf assassin and a spy (an
  // assassin by stat block) draw their own race's plate.
  ["dwarf assassin", R.monsterPlaceholder("humanoid", { cr: 8, genre: "high_fantasy", slug: "assassin", name: "Assassin", race: "hill_dwarf", gender: "Male" }), "enemy-npc/assassin-dwarf-masculine"],
  ["spy, half-orc, Female", R.monsterPlaceholder("humanoid", { cr: 1, genre: "high_fantasy", slug: "spy", name: "Spy", race: "half-orc", gender: "Female" }), "enemy-npc/assassin-half-orc-feminine"],
  ["tyrant by name, elf, neutral", R.monsterPlaceholder("humanoid", { cr: 10, genre: "high_fantasy", slug: "custom", name: "Tyrant", race: "high_elf", presentation: "neutral" }), "enemy-npc/tyrant-elf-neutral"],
  // An unrecognised race word is not a race we can draw: the role token.
  ["spacefolk bandit", R.monsterPlaceholder("humanoid", { cr: 0.125, genre: "high_fantasy", slug: "bandit", name: "Bandit", race: "spacefolk" }), "monster/bandit"],
  // The genre's own token still comes first: a cyberpunk bandit is a ganger.
  ["cyberpunk dwarf bandit", R.monsterPlaceholder("humanoid", { cr: 0.125, genre: "cyberpunk", slug: "bandit", name: "Bandit", race: "dwarf" }), "monster/cyberpunk-gang"],
  // A homebrew stat block is drawn by its type, race or not.
  ["homebrew dwarf bandit", R.monsterPlaceholder("humanoid", { cr: 1, genre: "high_fantasy", slug: "homebrew:abc", name: "Bandit", race: "dwarf" }), "monster/humanoid"],
]) {
  check(url, label);
  if (!url.endsWith(`/${want}.webp`)) {
    failures.push(`${label} drew ${url}, expected ${want}`);
  }
}
if (R.enemyNpcPlaceholder("merchant", { race: "dwarf" }) !== null) {
  failures.push("a merchant is not an enemy role, yet enemyNpcPlaceholder answered");
}
// The SRD NPC blocks that are no enemy role draw their own face: painted
// once with no race recorded, the race's own portrait with one, and the NPC
// roster's plate where that roster already paints the role. Dark fantasy's
// renames draw them too; a reskinned genre keeps its own plate for a rename.
for (const role of ["acolyte", "berserker", "mage", "tribal-warrior", "veteran"]) {
  const name = role.replace(/(^|-)([a-z])/g, (_, dash, letter) => (dash ? " " : "") + letter.toUpperCase());
  expectPlate(`srd role ${role}`, R.monsterPlaceholder("humanoid", { cr: 3, genre: "high_fantasy", slug: role, name }), role);
  const raced = R.monsterPlaceholder("humanoid", { cr: 3, genre: "high_fantasy", slug: role, name, race: "dwarf", gender: "Female" });
  check(raced, `srd role ${role} as a dwarf woman`);
  if (!raced.endsWith("/character-race/dwarf-feminine.webp")) {
    failures.push(`a dwarf woman ${role} drew ${raced}, expected her race's portrait`);
  }
}
// The roster's plate is one presentation of the role (its guard is a woman,
// its priest a man); the monster set paints the other two.
for (const [role, rosterGender] of [["guard", "Female"], ["noble", "Female"], ["priest", "Male"], ["commoner", "Male"]]) {
  const url = R.monsterPlaceholder("humanoid", { cr: 1, genre: "high_fantasy", slug: role, name: role, gender: rosterGender });
  check(url, `srd role ${role}`);
  if (!url.endsWith(`/npc/${role}.webp`)) {
    failures.push(`the SRD ${role} (${rosterGender}) drew ${url}, expected the NPC roster's ${role}`);
  }
}
// Every role painted per presentation: its three plates are on disk and are
// three different files, and a foe draws the one for the gender it carries,
// told or picked (Female, Male) or neither (Nonbinary, none recorded).
for (const [stem, plates] of Object.entries(R.ROLE_PRESENTATION_PLATES)) {
  const files = ["masculine", "feminine", "neutral"].map((presentation) => plates[presentation]);
  if (new Set(files).size !== 3) {
    failures.push(`${stem} does not have three different plates: ${files.join(", ")}`);
  }
  for (const file of files) {
    if (!existsSync(path.join(SET_DIR, `${file.includes("/") ? file : `monster/${file}`}.webp`))) {
      failures.push(`${stem}'s plate ${file} is not on disk`);
    }
  }
}
// How the lookup reaches a presented stem: the SRD block of that name, or
// the genre name a token or a reused plate is filed under.
function reachPresented(stem) {
  for (const tables of [
    Object.entries(R.GENRE_ENEMY_TOKENS).map(([genre, table]) => [genre, table.names]),
    Object.entries(R.GENRE_FAMILY_REUSE),
  ]) {
    for (const [genre, names] of tables) {
      if (names[stem]) {
        return { genre: genre.replace(/-/g, "_"), slug: "custom", name: names[stem][0] };
      }
    }
  }
  const role = stem.replace(/^npc\//, "");
  return { genre: "high_fantasy", slug: role, name: role };
}
for (const [stem, plates] of Object.entries(R.ROLE_PRESENTATION_PLATES)) {
  for (const [gender, presentation] of [["Male", "masculine"], ["Female", "feminine"], ["Nonbinary", "neutral"]]) {
    const url = R.monsterPlaceholder("humanoid", { cr: 1, ...reachPresented(stem), gender });
    check(url, `${stem} as ${presentation}`);
    if (!url.endsWith(stemPath(plates[presentation]))) {
      failures.push(`${stem} for a ${gender} foe drew ${url}, expected ${stemPath(plates[presentation])}`);
    }
  }
}
for (const [gender, presentation] of [["Male", "masculine"], ["Female", "feminine"], ["Nonbinary", "neutral"], ["", "neutral"]]) {
  expectPlate(`veteran ${gender || "untold"}`, R.monsterPlaceholder("humanoid", { cr: 3, genre: "high_fantasy", slug: "veteran", name: "Veteran 2", gender }), "veteran", presentation);
  expectPlate(`guard ${gender || "untold"}`, R.monsterPlaceholder("humanoid", { cr: 0.125, genre: "high_fantasy", slug: "guard", name: "Guard", gender }), "npc/guard", presentation);
  expectPlate(`constable ${gender || "untold"}`, R.monsterPlaceholder("humanoid", { cr: 0.125, genre: "mystery", slug: "guard", name: "Constable", gender }), "mystery-constable", presentation);
  expectPlate(`rival investigator ${gender || "untold"}`, R.monsterPlaceholder("humanoid", { cr: 1, genre: "mystery", slug: "spy", name: "Rival Investigator", gender }), "npc/mystery-inspector", presentation);
  // A named person keeps one plate whatever the pick says.
  expectPlate(`the colonel ${gender || "untold"}`, R.monsterPlaceholder("humanoid", { cr: 3, genre: "mystery", slug: "veteran", name: "The Colonel", gender }), "mystery-colonel");
}
expectPlate("dark-fantasy friar", R.monsterPlaceholder("humanoid", { cr: 0.25, genre: "dark_fantasy", slug: "acolyte", name: "Hollow Friar" }), "acolyte");
expectPlate("cyberpunk renamed veteran", R.monsterPlaceholder("humanoid", { cr: 3, genre: "cyberpunk", slug: "veteran", name: "Burned-Out Merc" }), "cyberpunk-cyberpsycho");
// The reskin guard covers the new entries: a cyberpunk bandit called a
// ganger and a cyberpunk archmage called something else keep the genre's
// plates, while a plain "Bandit" there is still a bandit.
for (const genre of ["cyberpunk", "steampunk", "post_apocalyptic", "horror", "mystery"]) {
  const ganger = R.monsterPlaceholder("humanoid", { cr: 0.125, genre, slug: "bandit", name: "Chrome Ganger" });
  const boss = R.monsterPlaceholder("humanoid", { cr: 12, genre, slug: "archmage", name: "The Chairman" });
  const hydra = R.monsterPlaceholder("monstrosity", { cr: 8, genre, slug: "hydra", name: "The Many-Mouthed" });
  for (const [label, url] of [["bandit", ganger], ["archmage", boss], ["hydra", hydra]]) {
    if (/\/monster\/(bandit|tyrant|hydra)\.webp$/.test(url)) {
      failures.push(`${genre} reskinned ${label} drew the fantasy plate ${url}`);
    }
  }
}
// Cyberpunk's Arena Champion fights as a gladiator; the fantasy arena plate
// is not its picture.
if (R.monsterPlaceholder("humanoid", { cr: 5, genre: "cyberpunk", slug: "gladiator", name: "Arena Champion" }).endsWith("/gladiator.webp")) {
  failures.push("cyberpunk Arena Champion drew the fantasy gladiator");
}
// A plain "Bandit" in cyberpunk is the genre's ganger (below), not the
// fantasy roadside bandit; a plain "Troll" there has no genre token and is
// still the troll.
expectPlate("cyberpunk plain bandit", R.monsterPlaceholder("humanoid", { cr: 0.125, genre: "cyberpunk", slug: "bandit", name: "Bandit 2" }), "cyberpunk-gang");

// Codex's additions are deliberately name-only: do not turn every imp into
// a microdrone, every spider into a clockwork machine, or every undead into
// a galvanic corpse merely because its underlying stats match.
expectPlate("cyberpunk Spy Microdrone", R.monsterPlaceholder("fiend", { genre: "cyberpunk", slug: "imp", name: "Spy Microdrone 2" }), "cyberpunk-microdrone");
expectPlate("steampunk Galvanic Revenant", R.monsterPlaceholder("undead", { genre: "steampunk", slug: "zombie", name: "Galvanic Revenant" }), "steampunk-galvanic-corpse");
for (const [genre, slug, name, unwanted] of [
  ["cyberpunk", "imp", "Imp", "cyberpunk-microdrone"],
  ["steampunk", "giant-spider", "Cable Spinner", "steampunk-clockwork-spider"],
  ["steampunk", "zombie", "Zombie", "steampunk-galvanic-corpse"],
  ["steampunk", "ghost", "The Lady of the Gallery", "steampunk-galvanic-corpse"],
  ["cyberpunk", "hydra", "Self-Repair Swarm Core", "steampunk-repair-swarm"],
  ["cyberpunk", "custom", "Walking Turret Operator", "cyberpunk-walking-turret"],
]) {
  if (R.monsterPlaceholder("construct", { genre, slug, name }).endsWith(`/${unwanted}.webp`)) {
    failures.push(`unrelated ${genre}/${name} drew ${unwanted}`);
  }
}

// Genre enemy tokens. Every name in a genre's table draws its token there,
// numbered like an encounter numbers a run and with or without "The"; the
// same name in every other genre never draws it; and every stat block the
// table maps draws it in its genre under a name the table does not know.
const genreOfSlug = (genre) => genre.replace(/-/g, "_");
for (const [genre, table] of Object.entries(R.GENRE_ENEMY_TOKENS)) {
  for (const [plate, names] of Object.entries(table.names)) {
    if (!plate.startsWith(`${genre}-`)) {
      failures.push(`genre token ${plate} is filed under ${genre}`);
    }
    // A token painted per presentation has three plates and no bare one
    // (checked with ROLE_PRESENTATION_PLATES above).
    if (!R.ROLE_PRESENTATION_PLATES[plate] && !existsSync(path.join(SET_DIR, "monster", `${plate}.webp`))) {
      failures.push(`genre token ${plate} has no plate on disk`);
    }
    for (const name of names) {
      for (const variant of [name, `${name} 2`, name.startsWith("The ") ? name.slice(4) : `The ${name}`]) {
        for (const cr of [1, 20]) {
          const url = R.monsterPlaceholder("humanoid", { cr, genre: genreOfSlug(genre), slug: "custom", name: variant });
          check(url, `genre token ${genre}/${variant}`);
          expectPlate(`genre token ${genre}/${variant}/${cr}`, url, plate);
        }
      }
      for (const other of GENRES.filter((entry) => entry.replace(/_/g, "-") !== genre)) {
        const url = R.monsterPlaceholder("humanoid", { cr: 1, genre: other, slug: "custom", name });
        if (url.endsWith(`/${plate}.webp`)) {
          failures.push(`${genre} token ${plate} leaked into ${other || "no genre"} for ${name}`);
        }
      }
    }
  }
  for (const [slug, plate] of Object.entries(table.slugs)) {
    expectPlate(`genre slug ${genre}/${slug}`, R.monsterPlaceholder("beast", { cr: 1, genre: genreOfSlug(genre), slug, name: "Something Renamed" }), plate);
    for (const other of GENRES.filter((entry) => entry.replace(/_/g, "-") !== genre)) {
      const url = R.monsterPlaceholder("beast", { cr: 1, genre: other, slug, name: "Something Renamed" });
      if (url.endsWith(`/${plate}.webp`)) {
        failures.push(`${genre} token ${plate} leaked into ${other || "no genre"} by stat block ${slug}`);
      }
    }
  }
}
// Reskins that reuse a painted fantasy plate. Every name is an entry of that
// genre's own bestiary (so the table cannot drift from the catalog), its
// plate is on disk, the entry draws it there by name, numbered or not, and no
// genre's reskin draws a creature the table meets as somebody else (a
// lycanthrope, a vampire, a creature whose SRD block lets it pass as someone,
// MET_AS_A_PERSON) nor a mimic's teeth: the reveal shows those. Horror and
// mystery alone held to this, so steampunk and the wasteland drew five
// lycanthropes, doppelgangers and vampire spawn, a lamia and an understudy as
// what they were from the first round.
const HIDDEN_PLATES = new Set([...R.MET_AS_A_PERSON, "mimic"]);
// The reskins whose own card already says what the plate shows.
const SAID_ON_THE_CARD = new Set([
  // "feeds secrets to every side, literally rat-faced"
  "mystery/The Informant",
  // A witch and a crone by name, plying the trade in the open.
  "mystery/The Harbor Witch", "steampunk/Canal Crone", "post-apocalyptic/Bog Witch",
  // No veil on these two: the SRD medusa has no disguise of her own, and only
  // horror and mystery give her one (The Veiled Widow, The Veiled Heiress).
  "steampunk/The Daguerreotype Widow", "post-apocalyptic/Glass Widow",
  // A strongbox the card calls trapped has already bitten.
  "steampunk/Trapped Strongbox",
]);
for (const [genre, table] of Object.entries(R.GENRE_FAMILY_REUSE)) {
  const entries = JSON.parse(readFileSync(path.join(ROOT, `src/lib/bestiary/${genre}.json`), "utf8")).entries;
  for (const [plate, names] of Object.entries(table)) {
    // A stem that names its group ("npc/guard") is a plate of that group.
    if (!existsSync(path.join(SET_DIR, plate.includes("/") ? `${plate}.webp` : path.join("monster", `${plate}.webp`)))) {
      failures.push(`reused plate ${plate} (${genre}) has no plate on disk`);
    }
    if (R.GENRE_ENEMY_TOKENS[genre]?.names[plate]) {
      failures.push(`${plate} is both a ${genre} token and a reused plate`);
    }
    for (const name of names) {
      const entry = entries.find((candidate) => candidate.name === name);
      if (!entry) {
        failures.push(`reused plate ${plate}: ${genre}'s bestiary has no "${name}"`);
        continue;
      }
      if (HIDDEN_PLATES.has(plate) && !SAID_ON_THE_CARD.has(`${genre}/${name}`)) {
        failures.push(`${genre}'s ${name} would give away the ${plate}`);
      }
      for (const variant of [name, `${name} 2`]) {
        const url = R.monsterPlaceholder(entry.type, { cr: entry.cr, genre: genreOfSlug(genre), seed: entry.slug, slug: entry.slug, name: variant });
        check(url, `reused plate ${genre}/${variant}`);
        const want = R.ROLE_PRESENTATION_PLATES[plate]?.neutral ?? plate;
        if (!url.endsWith(stemPath(want)) && !url.includes("/enemy-npc/")) {
          failures.push(`${genre}'s ${variant} drew ${url}, expected ${plate}`);
        }
      }
    }
  }
}
// A creature met as a person is drawn as one until revealed, in every genre
// that withholds its plate: the token painted for its name, else a person's
// portrait (a human with no race on record). Before this the ones with no
// token drew the genre's plate for their creature type, which said "monster"
// as plainly as the creature's own plate: mystery's Impostor a maned beast,
// horror's Lady of the Manor a flesh-thing, a steampunk Sewer Guildsman the
// fantasy orc that stands for a humanoid.
for (const genre of Object.keys(R.GENRE_FAMILY_REUSE)) {
  const entries = JSON.parse(readFileSync(path.join(ROOT, `src/lib/bestiary/${genre}.json`), "utf8")).entries;
  const tokens = R.GENRE_ENEMY_TOKENS[genre];
  for (const entry of entries) {
    if (!R.metAsAPerson(entry.slug) || SAID_ON_THE_CARD.has(`${genre}/${entry.name}`)) {
      continue;
    }
    for (const [gender, presentation] of [["Female", "feminine"], ["Male", "masculine"], ["", "neutral"]]) {
      const url = R.monsterPlaceholder(entry.type, { cr: entry.cr, genre: genreOfSlug(genre), seed: entry.name, slug: entry.slug, name: entry.name, gender });
      check(url, `${genre}/${entry.name} in disguise`);
      const stem = url.slice(url.lastIndexOf("/") + 1, -".webp".length);
      const hasToken = [...Object.keys(tokens?.names ?? {}), ...Object.values(tokens?.slugs ?? {})]
        .some((token) => token === stem || Object.values(R.ROLE_PRESENTATION_PLATES[token] ?? {}).includes(stem));
      if (!hasToken && !url.endsWith(`/character-race/human-${presentation}.webp`)) {
        failures.push(`${genre}'s ${entry.name} (${entry.slug}) in disguise drew ${url}, not a person`);
      }
    }
  }
}
if (R.metAsAPerson("goblin") !== false || R.metAsAPerson("mimic") !== false || R.metAsAPerson("homebrew:abc") !== null || R.metAsAPerson("custom") !== null || R.metAsAPerson("succubus-incubus") !== true) {
  failures.push("metAsAPerson: a goblin and a mimic are not, a succubus is, and a block with no painted family is not the list's to say");
}
// Every bestiary entry, run in every genre: a genre token only ever shows in
// the genre whose bestiary it was painted for.
const tokenGenre = new Map();
for (const [genre, table] of Object.entries(R.GENRE_ENEMY_TOKENS)) {
  for (const plate of Object.keys(table.names)) {
    tokenGenre.set(plate, genre);
  }
}
for (const file of ["high-fantasy", "dark-fantasy", "cyberpunk", "horror", "mystery", "steampunk", "post-apocalyptic"]) {
  const entries = JSON.parse(readFileSync(path.join(ROOT, `src/lib/bestiary/${file}.json`), "utf8")).entries;
  for (const entry of entries) {
    for (const genre of GENRES) {
      const url = R.monsterPlaceholder(entry.type, { cr: entry.cr, genre, seed: entry.slug, slug: entry.slug, name: entry.name });
      const plate = url.split("/").pop().replace(/\.webp$/, "");
      const home = tokenGenre.get(plate);
      if (home && home !== genre.replace(/_/g, "-")) {
        failures.push(`${file}/${entry.slug} (${entry.name}) drew ${home}'s ${plate} in ${genre || "no genre"}`);
      }
    }
  }
}
// The cases the backlog called out, by their bestiary names.
for (const [genre, type, cr, slug, name, plate] of [
  ["post_apocalyptic", "beast", 0.25, "wolf", "Waste Hound", "post-apocalyptic-predator"],
  ["post_apocalyptic", "monstrosity", 1, "death-dog", "Two-Headed Coyote", "post-apocalyptic-predator"],
  ["post_apocalyptic", "beast", 1, "panther", "Glow Cat", "post-apocalyptic-predator"],
  ["post_apocalyptic", "monstrosity", 2, "ankheg", "Acid Burrower", "post-apocalyptic-burrower"],
  ["post_apocalyptic", "monstrosity", 5, "bulette", "Road Shark", "post-apocalyptic-burrower"],
  ["post_apocalyptic", "humanoid", 0.125, "bandit", "Road Raider", "post-apocalyptic-raider"],
  ["post_apocalyptic", "undead", 0.25, "zombie", "Rad-Feral", "post-apocalyptic-stalker"],
  ["post_apocalyptic", "plant", 5, "shambling-mound", "Compost Colossus", "post-apocalyptic-ambush-plant"],
  // A plain Giant Rat in the wasteland is the predator, not the fantasy rat.
  ["post_apocalyptic", "beast", 0.125, "giant-rat", "Giant Rat", "post-apocalyptic-predator"],
  ["steampunk", "fiend", 13, "rakshasa", "The Colonial Magnate", "steampunk-magnate"],
  ["steampunk", "undead", 21, "lich", "The Perpetual Chairman", "steampunk-magnate"],
  ["steampunk", "humanoid", 2, "bandit-captain", "Sky Pirate Captain", "steampunk-sky-pirate"],
  ["cyberpunk", "humanoid", 0.125, "guard", "Corpo Rent-a-Cop", "cyberpunk-corp-squad"],
  ["cyberpunk", "monstrosity", 3, "doppelganger", "Face-Dancer", "cyberpunk-synth"],
  ["mystery", "humanoid", 8, "assassin", "The Poisoner", "mystery-poisoner"],
  ["mystery", "humanoid", 0.125, "cultist", "Secret Society Member", "mystery-occult-enforcer"],
  ["mystery", "elemental", 6, "invisible-stalker", "The Unseen Burglar", "mystery-burglar"],
  ["horror", "humanoid", 0.125, "cultist", "Smiling Neighbor", "horror-possessed"],
  ["horror", "humanoid", 0, "commoner", "Possessed Villager", "horror-possessed"],
  ["dark_fantasy", "humanoid", 2, "berserker", "Flagellant Champion", "dark-fantasy-penitent"],
]) {
  expectPlate(`${genre} ${name}`, R.monsterPlaceholder(type, { cr, genre, slug, name }), plate);
}
// ...and the ones that stay put. A horror commoner is only possessed when the
// card says so; a horror cultist under another name is not; a magnate boss
// in steampunk does not reach the giants (The Ironmaster, a giant of the
// blast furnaces, draws the painted fire giant); a dark-fantasy cultist is still the
// fantasy cultist; the fantasy poisoner alias is the assassin outside mystery.
expectPlate("horror commoner", R.monsterPlaceholder("humanoid", { cr: 0, genre: "horror", slug: "commoner", name: "Farmhand" }), "humanoid");
expectPlate("horror cultist renamed", R.monsterPlaceholder("humanoid", { cr: 0.125, genre: "horror", slug: "cultist", name: "Hooded Figure" }), "humanoid");
expectPlate("steampunk ironmaster", R.monsterPlaceholder("giant", { cr: 9, genre: "steampunk", slug: "fire-giant", name: "The Ironmaster" }), "fire-giant");
expectPlate("dark-fantasy cultist", R.monsterPlaceholder("humanoid", { cr: 0.125, genre: "dark_fantasy", slug: "cultist", name: "Cultist" }), "cultist");
expectPlate("fantasy poisoner", R.monsterPlaceholder("humanoid", { cr: 8, genre: "high_fantasy", slug: "assassin", name: "The Poisoner" }), "assassin");

for (const genre of GENRES) {
  for (const seed of ["", "abc", "a-campaign-id", "zzzz"]) {
    check(R.campaignPlaceholder(genre, seed), `cover ${genre}/${seed}`);
  }
}

for (const room of ["workshop", "maps", "cast", "bestiary", "encounters", "lore", "storyboard", "tables", "themes", "rulesets", "region", "party", "factions", "homebrew", "plugin", "share", "", "nope"]) {
  check(R.workshopPlaceholder(room), `workshop ${room}`);
  if (room && room !== "nope" && R.workshopPlaceholder(room) !== `/assets/placeholders/workshop/${room}.webp`) {
    failures.push(`workshop ${room} did not resolve to its dedicated plate`);
  }
}

// The hub once requested the bench for two rooms. A resolver test alone
// cannot catch a card asking for another room's perfectly valid picture.
{
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { SystemCards } = await import("../src/app/workshop/[workshopId]/SystemCards.tsx");
  const { WORKSHOP_SYSTEMS } = await import("../src/app/workshop/[workshopId]/systems.ts");
  const html = renderToStaticMarkup(createElement(SystemCards, {
    workshop: { contents: {}, gameSettings: { targetParty: { size: 4, level: 1 } } },
    bestiary: 0, homebrew: 0, onOpen() {},
  }));
  const plates = [...html.matchAll(/src="(\/assets\/placeholders\/workshop\/[^"]+)"/g)].map(match => match[1]);
  if (new Set(plates).size !== WORKSHOP_SYSTEMS.length || !plates.includes(R.workshopPlaceholder("themes"))) {
    failures.push("each workshop card needs its own plate");
  }
}

for (const tile of ["party", "quest", "faction", "treasure", "chapter", "session", "journey", "empty", "nope"]) {
  check(R.miscPlaceholder(tile), `misc ${tile}`);
}

// Enough seeds that every one of the eight sigils comes up.
for (const seed of ["", "zzz", "éè", ...Array.from({ length: 40 }, (_, index) => `user-${index}`)]) {
  check(R.avatarPlaceholder(seed), `avatar ${seed}`);
}

for (const role of ["merchant", "guard", "cyberpunk-fixer", "mystery-informant", "", "nope", "Street Doc"]) {
  check(R.npcPlaceholder(role), `npc ${role}`);
  check(R.npcPlaceholder(role, "Marla Venn"), `npc ${role} seeded`);
}

// Every role the cast editor's picker offers, in every genre, has a plate,
// and the twelve hashed fallbacks all resolve.
for (const genre of GENRES) {
  for (const role of R.npcRoleOptions(genre)) {
    check(R.npcPlaceholder(role.id), `role option ${genre}/${role.id}`);
    if (!R.npcRoleLabel(role.id)) {
      failures.push(`role option ${role.id} has no label`);
    }
  }
}
for (const seed of ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o", "p"]) {
  check(R.npcPlaceholder("", seed), `npc hashed ${seed}`);
}

// Maps: every setting resolves from its own name, in the genre that owns it,
// and free text that matches nothing still lands on a real file. Each map
// id is spelled as a person would name the place, which is what the cue
// table has to recognise for the plate to ever be drawn.
// A kind of scene draws its plate whatever language the place is named in;
// a genre's own plate comes first, and a kind with several plates draws each
// for some place. No kind falls back to the genre's plates, or the journey.
const { cueIds } = await import("../src/lib/ambience/catalog.ts");
const SEEDS = Array.from({ length: 24 }, (_, index) => `loc-${index}`);
for (const genre of GENRES) {
  for (const scene of [...cueIds("bed"), null]) {
    for (const seed of SEEDS) {
      check(R.mapPlaceholder({ scene, genre }, seed), `map ${genre || "fantasy"}/${scene ?? "no kind"}`);
    }
  }
}
for (const [look, plate] of [
  [{ scene: "crypt", genre: "high_fantasy" }, "map/crypt"],
  [{ scene: "crypt", genre: "horror" }, "map/horror-crypt-chapel"],
  [{ scene: "town", genre: "mystery" }, "map/mystery-back-alley"],
  [{ scene: "plains", genre: "high_fantasy" }, "misc/journey"],
  [{ scene: null, genre: "" }, "misc/journey"],
]) {
  const url = R.mapPlaceholder(look, "loc-1");
  if (!url.endsWith(`/${plate}.webp`)) {
    failures.push(`map ${JSON.stringify(look)} drew ${url}, expected ${plate}`);
  }
}
if (!R.mapPlaceholder({ scene: null, genre: "cyberpunk" }, "loc-1").includes("/map/cyberpunk-")) {
  failures.push("a cyberpunk place with no kind should draw a cyberpunk plate");
}

// The reverse check: every plate on disk is one of the answers above.
const shipped = [];
for (const group of readdirSync(SET_DIR, { withFileTypes: true })) {
  if (!group.isDirectory()) {
    continue;
  }
  for (const file of readdirSync(path.join(SET_DIR, group.name))) {
    if (file.endsWith(".webp")) {
      shipped.push(`/assets/placeholders/${group.name}/${file}`);
    }
  }
}
for (const url of shipped) {
  if (!reached.has(url)) {
    failures.push(`shipped but no resolver ever draws it: ${url}`);
  }
}

// The byte budget the client apps carry the set under.
let totalBytes = 0;
for (const url of shipped) {
  const size = statSync(path.join(PUBLIC, url.replace(/^\//, ""))).size;
  totalBytes += size;
  const group = url.split("/")[3];
  const ceiling = ["campaign", "map", "misc", "workshop"].includes(group)
    ? BUDGET_SCENE_FILE_BYTES
    : ["npc", "monster", "enemy-npc", "avatar", "character", "character-genre"].includes(group)
      ? BUDGET_PAINTED_SQUARE_BYTES
      : BUDGET_FILE_BYTES;
  if (size > ceiling) {
    failures.push(`${url} is ${(size / 1024).toFixed(0)} KB, over the ${ceiling / 1024} KB ceiling`);
  }
}
// The effect assets a feature ships under public/fx (stings, glyph sprites;
// docs/vtt-parity-implementation-plan.md 18.1) ride in the same payload,
// under their own ceiling. Absent is fine; over is not.
const FX_DIR = path.join(ROOT, "public", "fx");
// Raised from 1.5 MB for the painted effect flipbooks (docs/visual-overhaul-plan.md 2.3, 8b.3).
const FX_BUDGET_BYTES = 8 * 1024 * 1024;
const FX_STING_BYTES = 40 * 1024;
if (existsSync(FX_DIR)) {
  let fxBytes = 0;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      const size = statSync(full).size;
      fxBytes += size;
      if (/\.(ogg|opus|webm)$/i.test(entry.name) && size > FX_STING_BYTES) {
        failures.push(`${path.relative(ROOT, full)} is ${(size / 1024).toFixed(0)} KB, over the ${FX_STING_BYTES / 1024} KB sting ceiling`);
      }
    }
  };
  walk(FX_DIR);
  if (fxBytes > FX_BUDGET_BYTES) {
    failures.push(`public/fx is ${(fxBytes / 1024 / 1024).toFixed(2)} MB, over the ${FX_BUDGET_BYTES / 1024 / 1024} MB ceiling`);
  }
}

if (totalBytes > BUDGET_TOTAL_BYTES) {
  failures.push(
    `the set is ${(totalBytes / 1024 / 1024).toFixed(2)} MB, over the ${(BUDGET_TOTAL_BYTES / 1024 / 1024).toFixed(2)} MB ceiling`,
  );
}

if (failures.length) {
  console.error(`test-placeholders: ${failures.length} of ${checked} resolved to a missing file`);
  for (const line of failures.slice(0, 25)) {
    console.error(`  ${line}`);
  }
  process.exit(1);
}

console.log(
  `test-placeholders: ${checked} passed, ${shipped.length} plates all reachable, ${(totalBytes / 1024 / 1024).toFixed(2)} MB shipped`,
);
