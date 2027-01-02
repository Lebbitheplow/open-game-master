// Which default plate a thing draws before anyone has painted it one.
//
// Every path here points at scripts/placeholder-set.mjs output under
// public/assets/placeholders. The rule throughout is most-specific-first: a
// character shows its class if we have one, else its race, else the genre it
// plays in, else a plain hooded adventurer. Nothing here touches the
// filesystem, so it runs on the server and the client alike;
// scripts/test-placeholders.mjs asserts that every path these functions can
// return is a file that actually exists.
//
// Deliberately not a lookup into manifest.json: the manifest is a build
// artifact for tooling, and a render path that can 404 because a JSON fetch
// lost a race is worse than a table of thirty constants.

import { normalizeCreatureType } from "@/lib/bestiary/creature-type";
import { homebrewSpeciesId, speciesFaceUrl } from "@/lib/homebrew/species-pictures-logic";

const BASE = "/assets/placeholders";

// Stable per-key pick, so a face or a cover never reshuffles between renders.
function hash(value: string): number {
  let acc = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    acc ^= value.charCodeAt(index);
    acc = Math.imul(acc, 16777619);
  }
  return acc >>> 0;
}


// ---- gender ----

// The sheet's gender is one of the builder's choices (src/lib/gender.ts),
// compared as written rather than read as words, so it means the same at
// every table. "neutral" is a real answer rather than a failure: it is what
// an unspecified gender and a nonbinary one both correctly land on.
export type PlaceholderGender = "masculine" | "feminine" | "neutral";

export function normalizeGender(gender: string | null | undefined): PlaceholderGender {
  return gender === "Male" ? "masculine" : gender === "Female" ? "feminine" : "neutral";
}

// ---- races ----

// Subraces map to their own painted plates when we have them: mountain and
// hill dwarves, wood and high elves, rock and forest gnomes, and the ToH
// castes and heritages each keep a distinct face. Keys are the SRD / pack ids;
// values are plate ids under character-race/. Human and variant_human still
// share on purpose.
const RACE_FAMILY: Record<string, string> = {
  hill_dwarf: "dwarf",
  mountain_dwarf: "mountain-dwarf",
  high_elf: "elf",
  wood_elf: "wood-elf",
  // The bundled subraces with no plate of their own wear their people's.
  eladrin: "elf",
  sea_elf: "elf",
  duergar: "dwarf",
  // The eleven lineages painted by Smoebo on 2026-11-13
  // (docs/art/species-portraits-2026-11-13.json), each its own people's face.
  triton: "triton",
  serpentfolk: "serpentfolk",
  kobold: "kobold",
  aarakocra: "aarakocra",
  hobgoblin: "hobgoblin",
  satyr: "satyr",
  fairy: "fairy",
  owlfolk: "owlfolk",
  centaur: "centaur",
  rabbitfolk: "rabbitfolk",
  shifter: "shifter",
  drow: "drow",
  lightfoot_halfling: "halfling",
  stout_halfling: "stout-halfling",
  stoor: "stoor-halfling",
  stoor_halfling: "stoor-halfling",
  toh_stoor: "stoor-halfling",
  toh_stoor_halfling: "stoor-halfling",
  human: "human",
  variant_human: "human",
  dragonborn: "dragonborn",
  gnome: "gnome",
  rock_gnome: "rock-gnome",
  forest_gnome: "forest-gnome",
  deep_gnome: "deep-gnome",
  gnome_deep: "deep-gnome",
  svirfneblin: "deep-gnome",
  half_elf: "half-elf",
  half_orc: "half-orc",
  orc: "orc",
  tiefling: "tiefling",
  aasimar: "aasimar",
  goliath: "goliath",
  firbolg: "firbolg",
  tabaxi: "tabaxi",
  kenku: "kenku",
  tortle: "tortle",
  fire_genasi: "genasi-fire",
  genasi_fire: "genasi-fire",
  water_genasi: "genasi-water",
  genasi_water: "genasi-water",
  air_genasi: "genasi-air",
  genasi_air: "genasi-air",
  genasi: "genasi",
  earth_genasi: "genasi-earth",
  genasi_earth: "genasi-earth",
  changeling: "changeling",
  warforged: "warforged",
  goblin: "goblin",
  bugbear: "bugbear",
  lizardfolk: "lizardfolk",
  // Tome of Heroes (Kobold Press) via Open5e: v1 slugs and v2 "toh_" keys.
  alseid: "alseid",
  toh_alseid: "alseid",
  catfolk: "catfolk",
  toh_catfolk: "catfolk",
  malkin: "malkin",
  toh_malkin: "malkin",
  pantheran: "pantheran",
  toh_pantheran: "pantheran",
  derro: "derro",
  toh_derro: "derro",
  far_touched: "far-touched",
  toh_far_touched: "far-touched",
  mutated: "mutated",
  toh_mutated: "mutated",
  uncorrupted: "uncorrupted",
  toh_uncorrupted: "uncorrupted",
  erina: "erina",
  toh_erina: "erina",
  minotaur: "minotaur",
  toh_minotaur: "minotaur",
  bhain_kwai: "bhain-kwai",
  toh_bhain_kwai: "bhain-kwai",
  boghaid: "boghaid",
  toh_boghaid: "boghaid",
  mushroomfolk: "mushroomfolk",
  toh_mushroomfolk: "mushroomfolk",
  acid_cap: "acid-cap",
  toh_acid_cap: "acid-cap",
  favored: "favored",
  toh_favored: "favored",
  morel: "morel",
  toh_morel: "morel",
  satarre: "satarre",
  toh_satarre: "satarre",
  shade: "shade",
  toh_shade: "shade",
  darakhul: "darakhul-human",
  toh_darakhul: "darakhul-human",
  derro_heritage: "darakhul-derro",
  toh_derro_heritage: "darakhul-derro",
  dragonborn_heritage: "darakhul-dragonborn",
  toh_dragonborn_heritage: "darakhul-dragonborn",
  drow_heritage: "darakhul-drow",
  toh_drow_heritage: "darakhul-drow",
  dwarf_heritage: "darakhul-dwarf",
  toh_dwarf_heritage: "darakhul-dwarf",
  elfshadow_fey_heritage: "darakhul-elf",
  toh_elfshadow_fey_heritage: "darakhul-elf",
  gnome_heritage: "darakhul-gnome",
  toh_gnome_heritage: "darakhul-gnome",
  halfling_heritage: "darakhul-halfling",
  toh_halfling_heritage: "darakhul-halfling",
  humanhalf_elf_heritage: "darakhul-human",
  toh_humanhalf_elf_heritage: "darakhul-human",
  kobold_heritage: "darakhul-kobold",
  toh_kobold_heritage: "darakhul-kobold",
  tiefling_heritage: "darakhul-tiefling",
  toh_tiefling_heritage: "darakhul-tiefling",
  trollkin_heritage: "darakhul-trollkin",
  toh_trollkin_heritage: "darakhul-trollkin",
  ravenfolk: "darakhul-ravenfolk",
  toh_ravenfolk: "darakhul-ravenfolk",
  gearforged: "gearforged",
  toh_gearforged: "gearforged",
  dwarf_chassis: "gearforged-dwarf",
  toh_dwarf_chassis: "gearforged-dwarf",
  gnome_chassis: "gearforged-gnome",
  toh_gnome_chassis: "gearforged-gnome",
  kobold_chassis: "gearforged-kobold",
  toh_kobold_chassis: "gearforged-kobold",
  human_chassis: "warforged",
  toh_human_chassis: "warforged",
  toh_drow: "drow",
  delver: "delver",
  toh_delver: "delver",
  fever_bit: "fever-bit",
  toh_fever_bit: "fever-bit",
  purified: "purified",
  toh_purified: "purified",
};

// Every race id with a plate of its own, for the test that walks them.
export function raceFamilyIds(): string[] {
  return Object.keys(RACE_FAMILY);
}

export function raceFamily(raceId: string | null | undefined): string | null {
  const id = String(raceId ?? "").trim().toLowerCase().replace(/[\s-]/g, "_");
  return RACE_FAMILY[id] ?? null;
}

// ---- classes ----

// The SRD twelve plus the artificer and the six-per-genre original classes
// are all painted in three genders, so a neutral character in a genre class
// draws its own neutral plate rather than falling through to the genre lead.
const SRD_CLASS_IDS = new Set([
  "artificer",
  "barbarian",
  "bard",
  "cleric",
  "druid",
  "fighter",
  "monk",
  "paladin",
  "ranger",
  "rogue",
  "sorcerer",
  "warlock",
  "wizard",
]);

// Three-gender plates like the genre classes': the content pack's classes from
// other books (Level Up's Marshal, Black Flag's Mechanist), painted so their
// cards no longer fall to the hooded stranger (issue #116).
const GENRE_CLASS_IDS = new Set([
  "marshal", "mechanist",
  "netrunner", "street_samurai", "rigger", "fixer", "esper", "trauma_doc",
  "machinist", "aeronaut", "alchemist", "gadgeteer", "aether_channeler", "steam_knight",
  "exorcist", "occultist", "survivor", "slayer", "parapsychologist", "apostate",
  "detective", "alienist", "grifter", "enforcer", "muckraker", "spirit_medium",
  "scavenger", "road_warrior", "aberrant", "salvage_tech", "waste_preacher", "packmaster",
  "witch_hunter", "plague_doctor", "grave_knight", "penitent", "dirgesinger", "vermin_lord",
]);

function classPlate(classId: string, gender: PlaceholderGender): string | null {
  const id = String(classId ?? "").trim().toLowerCase().replace(/[\s-]/g, "_");
  if (SRD_CLASS_IDS.has(id)) {
    return `${id}-${gender}`;
  }
  if (GENRE_CLASS_IDS.has(id)) {
    return `${id}-${gender}`;
  }
  return null;
}

// ---- genres ----

// Genre ids are snake_case (src/lib/genres.ts) and plate ids are kebab, but
// some callers only have the preset's display name to hand: join-preview.ts
// sends "High fantasy" rather than high_fantasy. Spaces and underscores both
// fold to a hyphen so either spelling resolves.
function genreSlug(genre: string | null | undefined): string {
  return String(genre ?? "").trim().toLowerCase().replace(/[\s_]+/g, "-");
}

// Only the settings whose raceHint says everyone is human got a styled lead,
// because the others accept any SRD race and so are served by the 66 race
// plates already.
const GENRE_LEADS = new Set(["mystery", "horror", "cyberpunk", "post-apocalyptic"]);

// ---- the resolvers ----

// `gender` is here because the creation payload has it (createSheetSchema)
// and the portrait prompt uses it, but a saved CharacterSheet does not carry
// it and no table stores it - so in practice every sheet resolves neutral
// today. Persisting it is what would make the masculine and feminine plates
// reachable; the field stays on the type so that change is one line here.
export type CharacterLook = {
  race?: string | null;
  class?: string | null;
  gender?: string | null;
  genre?: string | null;
};

// The species whose plate shows a face no human one can stand in for: a
// bull's, a cat's, a bird's, a reptile's, a goblin's, a machine's head, and
// skin, tusks, horns or fins no human has. The class plates are all painted
// human, so a minotaur fighter drew a human fighter (0.31.1 playtest), and an
// orc, a tiefling or a triton in any class drew one too. A species that
// passes for human in the class's gear (an elf, a dwarf, a halfling, a
// gnome, an aasimar) keeps the class plate, as does one whose own plate
// shows little of its face (a centaur, a fairy).
const OWN_FACE_FAMILIES = new Set([
  "aarakocra", "acid-cap", "alseid", "bhain-kwai", "boghaid", "bugbear",
  "catfolk", "darakhul-derro", "darakhul-dragonborn", "darakhul-drow",
  "darakhul-dwarf", "darakhul-elf", "darakhul-gnome", "darakhul-halfling",
  "darakhul-human", "darakhul-kobold", "darakhul-ravenfolk",
  "darakhul-tiefling", "darakhul-trollkin", "derro", "dragonborn", "drow",
  "erina", "favored", "firbolg", "gearforged", "gearforged-dwarf",
  "gearforged-gnome", "gearforged-kobold", "genasi", "genasi-air",
  "genasi-earth", "genasi-fire", "genasi-water", "goblin", "goliath",
  "half-orc", "hobgoblin", "kenku", "kobold", "lizardfolk", "malkin",
  "minotaur", "morel", "mushroomfolk", "orc", "owlfolk", "pantheran",
  "rabbitfolk", "satarre", "satyr", "serpentfolk", "shade", "tabaxi",
  "tiefling", "tortle", "triton", "warforged",
]);

// Whether a species' own plate beats the class's (OWN_FACE_FAMILIES).
export function raceShowsOwnFace(raceId: string | null | undefined): boolean {
  const family = raceFamily(raceId);
  return family !== null && OWN_FACE_FAMILIES.has(family);
}

// Class, then race, then the genre's own lead, then a plain adventurer. Class
// wins over race because the gear is what a player recognises their character
// by, and because a wizard reads as a wizard at 44 pixels where a half-elf
// does not read as a half-elf. A species with a face of its own
// (OWN_FACE_FAMILIES) is the exception: a minotaur reads as a minotaur at any
// size, and as a human in the class plate.
export function characterPlaceholder(look: CharacterLook): string {
  // A workshop species may carry pictures of its own (issue 1375), which only
  // the server can read and only to those who share a table with its author:
  // its face route answers with one, or with the plate below.
  const brewed = homebrewSpeciesId(look.race);
  if (brewed) {
    return speciesFaceUrl(brewed, look);
  }
  const gender = normalizeGender(look.gender);
  const family = raceFamily(look.race);

  const byClass = look.class && !raceShowsOwnFace(look.race) ? classPlate(look.class, gender) : null;
  if (byClass) {
    return `${BASE}/character-class/${byClass}.webp`;
  }

  const slug = genreSlug(look.genre);
  // The wasteland's raceHint calls a half-orc a mutant (src/lib/genres.ts),
  // and a fantasy half-orc is the wrong picture for that; it has a lead of
  // its own.
  if (family === "half-orc" && slug === "post-apocalyptic") {
    return `${BASE}/character-genre/post-apocalyptic-mutant-${gender}.webp`;
  }
  if (family) {
    return `${BASE}/character-race/${family}-${gender}.webp`;
  }

  if (GENRE_LEADS.has(slug)) {
    return `${BASE}/character-genre/${slug}-${gender}.webp`;
  }

  return `${BASE}/character/${gender}.webp`;
}

// ---- NPC roles ----

// NPCs carry a role rather than a class or a race: what they do is what a
// silhouette can show. The ids are the plate file stems; the labels are what
// the cast editor's picker offers (src/app/workshop/cast/NpcEditorFields.tsx),
// and a role typed by hand that matches none of these still saves as text.
export type NpcRoleOption = { id: string; label: string };

// The twelve setting-neutral roles, offered at every table.
const GENERIC_NPC_ROLES: NpcRoleOption[] = [
  { id: "merchant", label: "Merchant" },
  { id: "guard", label: "Guard" },
  { id: "innkeeper", label: "Innkeeper" },
  { id: "noble", label: "Noble" },
  { id: "priest", label: "Priest" },
  { id: "scholar", label: "Scholar" },
  { id: "thief", label: "Thief" },
  { id: "soldier", label: "Soldier" },
  { id: "commoner", label: "Commoner" },
  { id: "mercenary", label: "Mercenary" },
  { id: "ruler", label: "Ruler" },
  { id: "outcast", label: "Outcast" },
];

// The faces a table meets in the genres the fantasy roles cannot stand in
// for, keyed by the genre slug so a cyberpunk cast is offered its fixer
// before its innkeeper.
const GENRE_NPC_ROLES: Record<string, NpcRoleOption[]> = {
  cyberpunk: [
    { id: "cyberpunk-fixer", label: "Fixer" },
    { id: "cyberpunk-corp-exec", label: "Corporate exec" },
    { id: "cyberpunk-street-doc", label: "Street doc" },
  ],
  steampunk: [
    { id: "steampunk-foreman", label: "Works foreman" },
    { id: "steampunk-airship-captain", label: "Airship captain" },
    { id: "steampunk-inventor", label: "Inventor" },
  ],
  "post-apocalyptic": [
    { id: "post-apocalyptic-elder", label: "Settlement elder" },
    { id: "post-apocalyptic-water-baron", label: "Water baron" },
    { id: "post-apocalyptic-caravan-guard", label: "Caravan guard" },
  ],
  horror: [
    { id: "horror-cult-elder", label: "Cult elder" },
    { id: "horror-priest", label: "Village priest" },
    { id: "horror-warden", label: "Asylum warden" },
  ],
  mystery: [
    { id: "mystery-inspector", label: "Inspector" },
    { id: "mystery-socialite", label: "Socialite" },
    { id: "mystery-informant", label: "Informant" },
  ],
};

const NPC_ROLES = new Set(
  [...GENERIC_NPC_ROLES, ...Object.values(GENRE_NPC_ROLES).flat()].map((role) => role.id),
);

// The picker's list for a table in `genre`: that setting's own roles first,
// then the twelve everyone gets. Every id here resolves to a plate.
export function npcRoleOptions(genre: string | null | undefined): NpcRoleOption[] {
  return [...(GENRE_NPC_ROLES[genreSlug(genre)] ?? []), ...GENERIC_NPC_ROLES];
}

// The label a stored role id shows on a card, or the text itself when it is
// one the catalog does not know (the editor accepts free text).
export function npcRoleLabel(role: string | null | undefined): string {
  const id = String(role ?? "").trim().toLowerCase().replace(/[\s_]/g, "-");
  const known = [...GENERIC_NPC_ROLES, ...Object.values(GENRE_NPC_ROLES).flat()].find(
    (entry) => entry.id === id,
  );
  return known ? known.label : String(role ?? "").trim();
}

// An NPC with no role recorded, or one the catalog does not know, draws one
// of the twelve neutral roles by a hash of their name. Guessing a role out of
// free text would be the same unreliable keyword-matching that made a
// creature type unusable; hashing gives a cast list twelve different faces
// that stay put per NPC, which reads better than twenty identical commoners
// and claims no more than a name already does.
//
// What else is recorded about them comes next, never guessed: a role that is
// one of the enemy roles (a bandit, an archer) draws its plate for their race
// and presentation (enemyNpcPlaceholder), and a recorded race with no role
// plate draws that race's portrait, so an elf ally on the board is an elf.
// The name a person's stand-in face is picked by: the one it was first
// picked from, kept through a rename (npcs.face_seed), so renaming someone
// never swaps the face the table knows. Absent (an older server's roster),
// their name, as before.
export function npcFaceSeed(npc: { name: string; faceSeed?: string | null }): string {
  return npc.faceSeed || npc.name;
}

export function npcPlaceholder(
  role: string | null | undefined,
  seed = "",
  look: EnemyNpcLook = {},
): string {
  const id = String(role ?? "").trim().toLowerCase().replace(/[\s_]/g, "-");
  if (NPC_ROLES.has(id)) {
    return `${BASE}/npc/${id}.webp`;
  }
  const enemyRole = enemyNpcPlaceholder(role, look);
  if (enemyRole) {
    return enemyRole;
  }
  const family = raceFamily(recordedRace(look.race));
  if (family) {
    return `${BASE}/character-race/${family}-${normalizePresentation(look.presentation, look.gender)}.webp`;
  }
  if (seed) {
    return `${BASE}/npc/${GENERIC_NPC_ROLES[hash(seed) % GENERIC_NPC_ROLES.length].id}.webp`;
  }
  return `${BASE}/npc/commoner.webp`;
}

// ---- enemy NPCs by race and presentation ----

// The thirteen enemy NPC roles (scripts/placeholder-set.mjs ENEMY_ROLE_PLATES):
// the humanoid foes drawn by what they do at the table, one painted token
// each under monster/. MONSTER_FAMILIES maps stat blocks and names onto them.
const ENEMY_ROLES = new Set([
  "bandit", "cultist", "assassin", "necromancer", "dark-knight", "archer",
  "gladiator", "pirate", "battle-shaman", "alchemical-saboteur",
  "executioner", "houndmaster", "tyrant",
  // The SRD NPC blocks painted once, not per race (scripts/placeholder-set.mjs
  // SRD_NPC_ROLE_PLATES): with a recorded race they draw that race's portrait.
  "acolyte", "berserker", "mage", "tribal-warrior", "veteran",
]);

// The roles painted again for each common race and presentation, under
// enemy-npc/<role>-<race>-<presentation>.webp. Every enemy role is covered for
// the four most common races, by design; a rarer race (a drow bandit) draws
// its race portrait rather than a human face in its place.
export const ENEMY_NPC_VARIANT_ROLES = [
  "bandit", "cultist", "archer", "dark-knight",
  "assassin", "necromancer", "gladiator", "pirate", "battle-shaman",
  "alchemical-saboteur", "executioner", "houndmaster", "tyrant",
] as const;
export const ENEMY_NPC_VARIANT_RACES = ["human", "elf", "dwarf", "half-orc"] as const;
const ENEMY_NPC_VARIANT_ROLE_SET = new Set<string>(ENEMY_NPC_VARIANT_ROLES);

// A recorded race id (the SRD ids characters use, or the plain word) onto the
// race column it is painted in. Subraces share their race's column: a wood
// elf bandit and a high elf bandit are the same elf bandit. Drow are not
// elves here: they read as their own people, and get their own face or none.
const ENEMY_NPC_RACE: Record<string, string> = {
  human: "human",
  variant_human: "human",
  elf: "elf",
  high_elf: "elf",
  wood_elf: "elf",
  dwarf: "dwarf",
  hill_dwarf: "dwarf",
  mountain_dwarf: "dwarf",
  half_orc: "half-orc",
};

function raceKey(race: string | null | undefined): string {
  return String(race ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

// A race the table actually recorded. Blank and "unknown" (the AI DM's word
// for unspecified, as with gender) mean none.
function recordedRace(race: string | null | undefined): string | null {
  const key = raceKey(race);
  return key && key !== "unknown" ? key : null;
}

// How someone looks, which is not always their gender: an explicit
// presentation wins, else the same mapping the character plates use
// (normalizeGender), so Male draws masculine, Female feminine, anything else
// neutral.
export function normalizePresentation(
  presentation: string | null | undefined,
  gender?: string | null,
): PlaceholderGender {
  const value = String(presentation ?? "").trim().toLowerCase();
  if (value === "masculine" || value === "feminine" || value === "neutral") {
    return value;
  }
  return normalizeGender(gender);
}

export type EnemyNpcLook = {
  // The NPC's recorded race, never one guessed from a name.
  race?: string | null;
  // masculine / feminine / neutral, when recorded apart from gender.
  presentation?: string | null;
  // The sheet's gender (src/lib/gender.ts), used when presentation is blank.
  gender?: string | null;
};

// The plate for an enemy NPC role, given what is recorded about who they are.
// Most specific first, and never a face that contradicts the record:
//   1. the role painted for this race and presentation (enemy-npc/);
//   2. a recorded race the role was not painted for: that race's own portrait
//      (character-race/), so a tiefling bandit is a tiefling, not a human;
//   3. no race recorded: the role's own token from monster/, as before.
// Returns null when `role` is not one of the enemy roles.
export function enemyNpcPlaceholder(
  role: string | null | undefined,
  look: EnemyNpcLook = {},
): string | null {
  const id = familyOf(role);
  if (!id || !ENEMY_ROLES.has(id)) {
    return null;
  }
  const race = recordedRace(look.race);
  if (race) {
    const presentation = normalizePresentation(look.presentation, look.gender);
    const column = ENEMY_NPC_RACE[race];
    if (column && ENEMY_NPC_VARIANT_ROLE_SET.has(id)) {
      return `${BASE}/enemy-npc/${id}-${column}-${presentation}.webp`;
    }
    // The plain word ("dwarf", which no character sheet uses but a GM types)
    // is not a race id raceFamily knows; its column names the same portrait.
    // Only a role not painted per race reaches this with a column.
    const family = raceFamily(race) ?? column;
    if (family) {
      return `${BASE}/character-race/${family}-${presentation}.webp`;
    }
  }
  return platePath(id, look);
}

// A monster draws its own creature family's plate when one is painted, else
// the genre's boss plate when it is the centrepiece of a fight, else its SRD
// creature type. Among the generic plates threat is checked first because a
// CR 18 humanoid warlord wants the boss plate, not the generic raider one;
// a painted family plate beats the boss plate because "this is a lich" says
// more than "this is the big one" (a CR 21 lich used to draw the genre boss).
export const BOSS_CR_FLOOR = 11;

const BOSS_GENRES = new Set([
  "high-fantasy", "dark-fantasy", "horror", "mystery",
  "cyberpunk", "steampunk", "post-apocalyptic",
]);

// The reskinned genres paint some creature types their own way: a construct
// in a cyberpunk world is a combat mech, not a stone golem, and the bestiary
// there really is full of reskinned constructs (src/lib/bestiary/*.json).
// Where a genre has two plates for one type the seed (the monster's slug or
// name) picks, so a roster of drones and mechs is not one picture repeated.
// Types not listed here draw the fantasy plate for the type, which is still
// the honest answer for a beast or an ooze in any setting.
const GENRE_TYPE_PLATES: Record<string, Record<string, string[]>> = {
  cyberpunk: {
    construct: ["cyberpunk-combat-mech", "cyberpunk-security-drone"],
    humanoid: ["cyberpunk-cyberpsycho"],
  },
  steampunk: {
    construct: ["steampunk-automaton", "steampunk-boiler-golem"],
    elemental: ["steampunk-aether-wraith"],
    undead: ["steampunk-aether-wraith"],
  },
  "post-apocalyptic": {
    humanoid: ["post-apocalyptic-feral-mutant"],
    monstrosity: ["post-apocalyptic-feral-mutant"],
    construct: ["post-apocalyptic-scrap-hound"],
    beast: ["post-apocalyptic-rad-swarm"],
  },
  horror: {
    undead: ["horror-revenant", "horror-wraith"],
    aberration: ["horror-flesh-thing"],
    monstrosity: ["horror-flesh-thing"],
  },
};

// ---- creature families ----

// Plates painted for one creature in particular, keyed by its SRD 5.1 /
// Open5e monster slug, which is what an encounter enemy and a bestiary entry
// both carry (EncounterEnemy.slug, BestiaryEntry.slug). The value is the
// plate's file stem under monster/. A key that is not its own value is an
// alias: a variant that is plainly the same creature and so shares the
// plate. Only add an alias when a player would call the picture right for
// it; a creature that merely sits in the same type (a winged kobold, a
// giant wolf spider, a brass dragon) keeps its type plate until it is
// painted. Enemy NPC roles (the bandit, the dark knight) sit in the same
// table: they are keyed by the role's own name and reached from the SRD NPC
// stat blocks that play the role.
export const MONSTER_FAMILIES: Readonly<Record<string, string>> = {
  // The first 24, one plate each.
  "animated-armor": "animated-armor",
  "brown-bear": "brown-bear",
  "earth-elemental": "earth-elemental",
  gargoyle: "gargoyle",
  "gelatinous-cube": "gelatinous-cube",
  ghoul: "ghoul",
  "giant-rat": "giant-rat",
  "giant-spider": "giant-spider",
  gnoll: "gnoll",
  "green-hag": "green-hag",
  "hell-hound": "hell-hound",
  hobgoblin: "hobgoblin",
  imp: "imp",
  kobold: "kobold",
  lich: "lich",
  mimic: "mimic",
  minotaur: "minotaur",
  mummy: "mummy",
  owlbear: "owlbear",
  "rust-monster": "rust-monster",
  stirge: "stirge",
  troll: "troll",
  werewolf: "werewolf",
  zombie: "zombie",
  // Aliases: the same creature under another SRD slug.
  ghast: "ghoul",
  "black-bear": "brown-bear",
  "polar-bear": "brown-bear",
  spider: "giant-spider",
  rat: "giant-rat",
  "mummy-lord": "mummy-lord",
  // The second 24.
  "air-elemental": "air-elemental",
  ankheg: "ankheg",
  basilisk: "basilisk",
  bulette: "bulette",
  chuul: "chuul",
  cloaker: "cloaker",
  crocodile: "crocodile",
  "flesh-golem": "flesh-golem",
  ghost: "ghost",
  "giant-poisonous-snake": "giant-poisonous-snake",
  "giant-scorpion": "giant-scorpion",
  "giant-shark": "giant-shark",
  griffon: "griffon",
  harpy: "harpy",
  hydra: "hydra",
  "iron-golem": "iron-golem",
  otyugh: "otyugh",
  roper: "roper",
  "swarm-of-rats": "swarm-of-rats",
  treant: "treant",
  "vampire-spawn": "vampire-spawn",
  "water-elemental": "water-elemental",
  "will-o-wisp": "will-o-wisp",
  wyvern: "wyvern",
  // The later 72.
  androsphinx: "androsphinx",
  azer: "azer",
  "barbed-devil": "barbed-devil",
  "bearded-devil": "bearded-devil",
  "black-pudding": "black-pudding",
  boar: "boar",
  centaur: "centaur",
  "chain-devil": "chain-devil",
  chimera: "chimera",
  "cloud-giant": "cloud-giant",
  cockatrice: "cockatrice",
  darkmantle: "darkmantle",
  "death-dog": "death-dog",
  "dragon-turtle": "dragon-turtle",
  drider: "drider",
  dryad: "dryad",
  duergar: "duergar",
  "dust-mephit": "dust-mephit",
  ettercap: "ettercap",
  ettin: "ettin",
  "fire-giant": "fire-giant",
  "flying-sword": "flying-sword",
  "frost-giant": "frost-giant",
  "giant-bat": "giant-bat",
  "giant-eagle": "giant-eagle",
  "giant-octopus": "giant-octopus",
  glabrezu: "glabrezu",
  grick: "grick",
  "guardian-naga": "guardian-naga",
  gynosphinx: "gynosphinx",
  hezrou: "hezrou",
  hippogriff: "hippogriff",
  homunculus: "homunculus",
  "horned-devil": "horned-devil",
  "ice-devil": "ice-devil",
  kraken: "kraken",
  lamia: "lamia",
  marilith: "marilith",
  medusa: "medusa",
  merfolk: "merfolk",
  merrow: "merrow",
  nalfeshnee: "nalfeshnee",
  "night-hag": "night-hag",
  pegasus: "pegasus",
  "pit-fiend": "pit-fiend",
  pseudodragon: "pseudodragon",
  "purple-worm": "purple-worm",
  quasit: "quasit",
  rakshasa: "rakshasa",
  remorhaz: "remorhaz",
  roc: "roc",
  "saber-toothed-tiger": "saber-toothed-tiger",
  sahuagin: "sahuagin",
  satyr: "satyr",
  "sea-hag": "sea-hag",
  shrieker: "shrieker",
  "spirit-naga": "spirit-naga",
  "stone-giant": "stone-giant",
  "storm-giant": "storm-giant",
  "swarm-of-bats": "swarm-of-bats",
  "swarm-of-insects": "swarm-of-insects",
  "tyrannosaurus-rex": "tyrannosaurus-rex",
  unicorn: "unicorn",
  "violet-fungus": "violet-fungus",
  vrock: "vrock",
  warhorse: "warhorse",
  xorn: "xorn",
  "young-black-dragon": "young-black-dragon",
  "young-blue-dragon": "young-blue-dragon",
  "young-gold-dragon": "young-gold-dragon",
  "young-silver-dragon": "young-silver-dragon",
  "young-white-dragon": "young-white-dragon",
  // Core SRD batch 1.
  goblin: "goblin",
  orc: "orc",
  bugbear: "bugbear",
  lizardfolk: "lizardfolk",
  drow: "drow",
  wolf: "wolf",
  "dire-wolf": "dire-wolf",
  worg: "worg",
  ogre: "ogre",
  "hill-giant": "hill-giant",
  manticore: "manticore",
  skeleton: "skeleton",
  shadow: "shadow",
  specter: "specter",
  wight: "wight",
  wraith: "wraith",
  vampire: "vampire",
  "ogre-zombie": "ogre-zombie",
  "minotaur-skeleton": "minotaur-skeleton",
  "warhorse-skeleton": "warhorse-skeleton",
  "fire-elemental": "fire-elemental",
  werebear: "werebear",
  wereboar: "wereboar",
  wererat: "wererat",
  weretiger: "weretiger",
  balor: "balor",
  oni: "oni",
  "stone-golem": "stone-golem",
  aboleth: "aboleth",
  tarrasque: "tarrasque",
  "young-red-dragon": "young-red-dragon",
  "young-green-dragon": "young-green-dragon",
  "young-brass-dragon": "young-brass-dragon",
  "young-bronze-dragon": "young-bronze-dragon",
  "young-copper-dragon": "young-copper-dragon",
  // Core SRD batch 2.
  "bone-devil": "bone-devil",
  dretch: "dretch",
  erinyes: "erinyes",
  lemure: "lemure",
  nightmare: "nightmare",
  succubusincubus: "succubusincubus",
  // The name its stat block carries, "Succubus/Incubus", which a form is
  // found by: the slash keys as a hyphen and missed the slug above.
  "succubus-incubus": "succubusincubus",
  couatl: "couatl",
  deva: "deva",
  planetar: "planetar",
  solar: "solar",
  djinni: "djinni",
  efreeti: "efreeti",
  "ice-mephit": "ice-mephit",
  "invisible-stalker": "invisible-stalker",
  "magma-mephit": "magma-mephit",
  magmin: "magmin",
  salamander: "salamander",
  "steam-mephit": "steam-mephit",
  "clay-golem": "clay-golem",
  "rug-of-smothering": "rug-of-smothering",
  "shield-guardian": "shield-guardian",
  "gibbering-mouther": "gibbering-mouther",
  behir: "behir",
  doppelganger: "doppelganger",
  gorgon: "gorgon",
  "phase-spider": "phase-spider",
  "winter-wolf": "winter-wolf",
  "gray-ooze": "gray-ooze",
  "ochre-jelly": "ochre-jelly",
  "shambling-mound": "shambling-mound",
  "awakened-shrub": "awakened-shrub",
  "blink-dog": "blink-dog",
  sprite: "sprite",
  grimlock: "grimlock",
  "deep-gnome-svirfneblin": "deep-gnome-svirfneblin",
  "half-red-dragon-veteran": "half-red-dragon-veteran",
  // Core SRD batch 3: the plain beasts.
  ape: "ape",
  "axe-beak": "axe-beak",
  baboon: "baboon",
  badger: "badger",
  "blood-hawk": "blood-hawk",
  camel: "camel",
  cat: "cat",
  "constrictor-snake": "constrictor-snake",
  crab: "crab",
  deer: "deer",
  "draft-horse": "draft-horse",
  elephant: "elephant",
  elk: "elk",
  "flying-snake": "flying-snake",
  frog: "frog",
  "giant-ape": "giant-ape",
  "giant-badger": "giant-badger",
  "giant-centipede": "giant-centipede",
  "giant-constrictor-snake": "giant-constrictor-snake",
  "giant-crab": "giant-crab",
  "giant-elk": "giant-elk",
  "giant-fire-beetle": "giant-fire-beetle",
  "giant-frog": "giant-frog",
  "giant-goat": "giant-goat",
  "giant-hyena": "giant-hyena",
  "giant-lizard": "giant-lizard",
  "giant-owl": "giant-owl",
  "giant-sea-horse": "giant-sea-horse",
  "giant-toad": "giant-toad",
  "giant-vulture": "giant-vulture",
  "giant-wasp": "giant-wasp",
  "giant-weasel": "giant-weasel",
  "giant-wolf-spider": "giant-wolf-spider",
  goat: "goat",
  hawk: "hawk",
  hyena: "hyena",
  jackal: "jackal",
  "killer-whale": "killer-whale",
  lion: "lion",
  lizard: "lizard",
  mammoth: "mammoth",
  mastiff: "mastiff",
  mule: "mule",
  owl: "owl",
  panther: "panther",
  plesiosaurus: "plesiosaurus",
  pony: "pony",
  quipper: "quipper",
  raven: "raven",
  rhinoceros: "rhinoceros",
  "riding-horse": "riding-horse",
  "sea-horse": "sea-horse",
  tiger: "tiger",
  triceratops: "triceratops",
  vulture: "vulture",
  weasel: "weasel",
  // Aliases for the new families: the same creature under another SRD
  // slug, or the plain word a DM types for it.
  // Every age of a painted dragon colour has its own plate: a hatchling in
  // its eggshell, the young head, an adult with more horns, and a weathered
  // ancient on a darker background of the same hue.
  "red-dragon-wyrmling": "red-dragon-wyrmling",
  "adult-red-dragon": "adult-red-dragon",
  "ancient-red-dragon": "ancient-red-dragon",
  "green-dragon-wyrmling": "green-dragon-wyrmling",
  "adult-green-dragon": "adult-green-dragon",
  "ancient-green-dragon": "ancient-green-dragon",
  "brass-dragon-wyrmling": "brass-dragon-wyrmling",
  "adult-brass-dragon": "adult-brass-dragon",
  "ancient-brass-dragon": "ancient-brass-dragon",
  "bronze-dragon-wyrmling": "bronze-dragon-wyrmling",
  "adult-bronze-dragon": "adult-bronze-dragon",
  "ancient-bronze-dragon": "ancient-bronze-dragon",
  "copper-dragon-wyrmling": "copper-dragon-wyrmling",
  "adult-copper-dragon": "adult-copper-dragon",
  "ancient-copper-dragon": "ancient-copper-dragon",
  "black-dragon-wyrmling": "black-dragon-wyrmling",
  "adult-black-dragon": "adult-black-dragon",
  "ancient-black-dragon": "ancient-black-dragon",
  "blue-dragon-wyrmling": "blue-dragon-wyrmling",
  "adult-blue-dragon": "adult-blue-dragon",
  "ancient-blue-dragon": "ancient-blue-dragon",
  "gold-dragon-wyrmling": "gold-dragon-wyrmling",
  "adult-gold-dragon": "adult-gold-dragon",
  "ancient-gold-dragon": "ancient-gold-dragon",
  "silver-dragon-wyrmling": "silver-dragon-wyrmling",
  "adult-silver-dragon": "adult-silver-dragon",
  "ancient-silver-dragon": "ancient-silver-dragon",
  "white-dragon-wyrmling": "white-dragon-wyrmling",
  "adult-white-dragon": "adult-white-dragon",
  "ancient-white-dragon": "ancient-white-dragon",
  // SRD 5.1 lists the beetle, centipede, spider and wasp swarms as variants
  // of the swarm of insects.
  "swarm-of-beetles": "swarm-of-insects",
  "swarm-of-centipedes": "swarm-of-insects",
  "swarm-of-spiders": "swarm-of-insects",
  "swarm-of-wasps": "swarm-of-insects",
  // One shark covers the reef, hunter and giant sharks.
  shark: "giant-shark",
  "reef-shark": "giant-shark",
  "hunter-shark": "giant-shark",
  bat: "giant-bat",
  eagle: "giant-eagle",
  octopus: "giant-octopus",
  scorpion: "giant-scorpion",
  "poisonous-snake": "giant-poisonous-snake",
  "giant-crocodile": "crocodile",
  "giant-boar": "boar",
  "awakened-tree": "treant",
  gryphon: "griffon",
  "t-rex": "tyrannosaurus-rex",
  merman: "merfolk",
  mermaid: "merfolk",
  sphinx: "androsphinx",
  // Enemy NPC roles, by the role's own name.
  bandit: "bandit",
  cultist: "cultist",
  assassin: "assassin",
  necromancer: "necromancer",
  "dark-knight": "dark-knight",
  archer: "archer",
  gladiator: "gladiator",
  pirate: "pirate",
  "battle-shaman": "battle-shaman",
  "alchemical-saboteur": "alchemical-saboteur",
  executioner: "executioner",
  houndmaster: "houndmaster",
  tyrant: "tyrant",
  // The SRD NPC stat blocks that are no enemy role above, each its own face.
  acolyte: "acolyte",
  berserker: "berserker",
  mage: "mage",
  "tribal-warrior": "tribal-warrior",
  veteran: "veteran",
  // ...from the SRD NPC stat block that plays the role. A stat block maps
  // only where the role is plainly what it is: a hired mage is not a
  // necromancer nor a temple priest a battle shaman, so those draw the plain
  // mage above and the NPC roster's priest (SRD_ROLE_NPC_PLATES).
  "bandit-captain": "bandit",
  thug: "executioner",
  "cult-fanatic": "cultist",
  spy: "assassin",
  knight: "dark-knight",
  scout: "archer",
  druid: "battle-shaman",
  archmage: "tyrant",
  // ...and from the names a DM gives them.
  brigand: "bandit",
  highwayman: "bandit",
  "bandit-leader": "bandit",
  "cult-leader": "cultist",
  poisoner: "assassin",
  blackguard: "dark-knight",
  "death-knight": "dark-knight",
  "black-knight": "dark-knight",
  crossbowman: "archer",
  corsair: "pirate",
  "pirate-captain": "pirate",
  buccaneer: "pirate",
  shaman: "battle-shaman",
  alchemist: "alchemical-saboteur",
  saboteur: "alchemical-saboteur",
  torturer: "executioner",
  headsman: "executioner",
  "beast-handler": "houndmaster",
  beastmaster: "houndmaster",
  "kennel-master": "houndmaster",
  overlord: "tyrant",
};

// A name or slug as a family key: lowercase, words hyphenated, and the run
// number an encounter adds ("Ghoul 2", "Ghoul #2", src/lib/dm/encounter-logic.ts)
// and a parenthetical ("Imp (unbound)") dropped, so "Giant Rat 3" is
// giant-rat, with the weapon a copy may show after its number ("Ghoul 2,
// spear", src/lib/dm/kit-logic.ts). Only ever looked up in MONSTER_FAMILIES, never trusted alone.
function familyKey(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/\s+#?\d{1,3}(?:,\s+[^,]+)?$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function familyOf(value: string | null | undefined): string | null {
  const key = familyKey(value);
  return key ? (MONSTER_FAMILIES[key] ?? null) : null;
}

// The SRD NPC stat blocks the NPC roster already paints: an enemy guard is
// the same guard a table meets at the gate, so it draws that plate instead of
// a second painting of one role. Values name the group as well as the plate
// (platePath), since these live under npc/ and not monster/.
const SRD_ROLE_NPC_PLATES: Readonly<Record<string, string>> = {
  guard: "npc/guard",
  noble: "npc/noble",
  priest: "npc/priest",
  commoner: "npc/commoner",
};

function npcRoleOf(value: string | null | undefined): string | null {
  const key = familyKey(value);
  return key && Object.prototype.hasOwnProperty.call(SRD_ROLE_NPC_PLATES, key) ? (SRD_ROLE_NPC_PLATES[key] ?? null) : null;
}

// The roles painted once per presentation. Every foe carries a gender (what
// the GM said, else a pick stored when it arrived, src/lib/actor-sex-logic.ts)
// and a 3D board view draws its model from it, so one face per role agreed
// with that gender half the time: a guardsman the GM had just introduced as
// a man drew the roster's woman guard. Keyed by the stem the lookup reaches;
// a value may be an NPC roster plate where that roster already paints the
// presentation. Named people whose card says who they are (The Colonel,
// Granny Underhill) and creatures are not here and keep one plate.
// The stems whose three plates are the stem with the presentation after it.
const PRESENTED_STEMS = [
  "acolyte", "berserker", "mage", "tribal-warrior", "veteran", "mystery-constable", "mystery-heir",
  "mystery-poacher", "mystery-prizefighter", "mystery-smuggler", "mystery-fixer", "mystery-occultist",
  "mystery-night-clerk", "mystery-puppetmaster", "mystery-magnate", "steampunk-constable", "steampunk-chirurgeon",
  "steampunk-union-buster", "steampunk-stokehold-bruiser", "steampunk-airship-lookout", "steampunk-foreign-agent",
  "steampunk-navvy", "steampunk-engine-prophet", "steampunk-cathedral-engineer", "steampunk-campaigner",
  "steampunk-pugilist", "steampunk-bodysnatcher", "post-apocalyptic-tunnel-scav", "post-apocalyptic-shelter-medic",
  "post-apocalyptic-crater-brute", "post-apocalyptic-chem-fiend", "post-apocalyptic-atomic-priest",
  "post-apocalyptic-old-soldier", "post-apocalyptic-champion", "post-apocalyptic-tech-shaman",
  "cyberpunk-data-cultist", "cyberpunk-gutter-punk", "cyberpunk-wirehead", "cyberpunk-alley-crusher",
  "cyberpunk-stim-slammer", "cyberpunk-signal-prophet", "cyberpunk-deacon", "cyberpunk-solo",
  "cyberpunk-arena-champion", "cyberpunk-netrunner",
];

export const ROLE_PRESENTATION_PLATES: Readonly<Record<string, Readonly<Record<PlaceholderGender, string>>>> = {
  ...Object.fromEntries(
    PRESENTED_STEMS.map((stem) => [stem, { masculine: `${stem}-masculine`, feminine: `${stem}-feminine`, neutral: `${stem}-neutral` }]),
  ),
  // A role whose one face was an NPC roster plate keeps it for that presentation.
  "npc/guard": { masculine: "guard-masculine", feminine: "npc/guard", neutral: "guard-neutral" },
  "npc/noble": { masculine: "noble-masculine", feminine: "npc/noble", neutral: "noble-neutral" },
  "npc/commoner": { masculine: "npc/commoner", feminine: "commoner-feminine", neutral: "commoner-neutral" },
  "npc/priest": { masculine: "npc/priest", feminine: "priest-feminine", neutral: "priest-neutral" },
  "npc/mystery-inspector": { masculine: "npc/mystery-inspector", feminine: "mystery-investigator-feminine", neutral: "mystery-investigator-neutral" },
  "npc/steampunk-inventor": { masculine: "npc/steampunk-inventor", feminine: "steampunk-aetherist-feminine", neutral: "steampunk-aetherist-neutral" },
  "npc/post-apocalyptic-caravan-guard": { masculine: "post-apocalyptic-sniper-masculine", feminine: "npc/post-apocalyptic-caravan-guard", neutral: "post-apocalyptic-sniper-neutral" },
  "npc/cyberpunk-street-doc": { masculine: "npc/cyberpunk-street-doc", feminine: "cyberpunk-ripperdoc-feminine", neutral: "cyberpunk-ripperdoc-neutral" },
  "npc/cyberpunk-corp-exec": { masculine: "cyberpunk-fixer-masculine", feminine: "npc/cyberpunk-corp-exec", neutral: "cyberpunk-fixer-neutral" },
};

// A plate stem as a path: under monster/ unless the stem names its group,
// and the presentation's own plate where the role is painted per presentation.
function platePath(stem: string, look: EnemyNpcLook = {}): string {
  const presented = Object.prototype.hasOwnProperty.call(ROLE_PRESENTATION_PLATES, stem) ? ROLE_PRESENTATION_PLATES[stem] : undefined;
  const plate = presented ? presented[normalizePresentation(look.presentation, look.gender)] : stem;
  return plate.includes("/") ? `${BASE}/${plate}.webp` : `${BASE}/monster/${plate}.webp`;
}

// The genres whose bestiaries (src/lib/bestiary/*.json) keep the SRD stat
// block and rename the creature: a cyberpunk giant-rat is a Sump Rat, a
// horror werewolf is The Good Doctor, a mystery mimic is The Locked Chest.
// A painted fantasy rat is the wrong picture for a sump rat, and in horror
// and mystery the plate would give away what the name is hiding. So in these
// genres the family plate is drawn only when the name on the card is the
// SRD creature itself (a DM who spawns a plain "Troll" gets the troll), and a
// reskin keeps the genre's own type plate. Dark fantasy renames too (a Plague
// Rat, The Hollow Saint), but its creatures are the fantasy creatures under
// grimmer names, so it draws family plates like high fantasy does.
const RESKIN_GENRES = new Set(["cyberpunk", "steampunk", "post-apocalyptic", "horror", "mystery"]);

// ---- genre enemy tokens ----

// Enemies painted for one genre in particular: a cyberpunk ganger, a
// steampunk sky pirate, a post-apocalyptic burrower. They are only ever
// looked up in their own genre, so a corporate squad never turns up in a
// fantasy dungeon. Within the genre a token is reached two ways:
//   names: the whole name on the card (the genre bestiary's reskin name, or
//          the plain words a DM would type), normalised like a family key
//          with a leading "The" dropped, so "The Poisoner" and "Poisoner 2"
//          both land. Never a word inside a longer name.
//   slugs: the SRD stat block, where that genre's bestiary
//          (src/lib/bestiary/<genre>.json) plays that block as exactly this
//          enemy, so an encounter that renames it still gets the token.
// A token beats the fantasy family plate, the boss plate and the genre's
// type plate: in its genre it is the most specific picture there is.
export type GenreEnemyTable = { names: Record<string, string[]>; slugs: Record<string, string> };

export const GENRE_ENEMY_TOKENS: Readonly<Record<string, GenreEnemyTable>> = {
  cyberpunk: {
    names: {
      "cyberpunk-scrap-urchin": ["Scrap Urchin"],
      "cyberpunk-rooftop-spotter": ["Rooftop Spotter"],
      "cyberpunk-corpo-samurai": ["Corpo Samurai"],
      "cyberpunk-wetwork-specialist": ["Wetwork Specialist"],
      "cyberpunk-sewer-operative": ["Sewer Cell Operative"],
      "cyberpunk-ai-architect": ["AI Architect"],
      "cyberpunk-organ-harvester": ["Organ Harvester"],
      "cyberpunk-blood-bank-runner": ["Blood-Bank Runner"],
      "cyberpunk-oyabun": ["Yakuza Oyabun"],
      "cyberpunk-braindance-queen": ["Braindance Queen"],
      "cyberpunk-lockdown-warden": ["Lockdown Warden"],
      "cyberpunk-furnace-foreman": ["Furnace-Line Foreman"],
      "cyberpunk-board-chairman": ["Board Chairman"],
      "cyberpunk-immortality-baron": ["Immortality Baron"],
      "cyberpunk-ceo": ["The CEO"],
      "cyberpunk-valkyrie": ["Corporate Valkyrie"],
      "cyberpunk-uploaded-founder": ["The Uploaded Founder"],
      "cyberpunk-full-borg": ["Full-Borg Heavy"],
      "cyberpunk-regen-escapee": ["Regen-Vat Escapee"],
      "cyberpunk-foundry-boss": ["Foundry Boss"],
      "cyberpunk-cryo-juggernaut": ["Cryo-Rig Juggernaut"],
      "cyberpunk-optic-camo-assassin": ["Optic-Camo Assassin"],
      "cyberpunk-vat-heavy": ["Vat-Grown Heavy"],
      "cyberpunk-overdose-shambler": ["Overdose Shambler"],
      "cyberpunk-chassis-frame": ["Chassis Frame"],
      "cyberpunk-corrupted-upload": ["Corrupted Upload"],
      "cyberpunk-deadman-protocol": ["Deadman Protocol"],
      "cyberpunk-vault-preserver": ["Vault Preserver"],
      "cyberpunk-legacy-ai": ["Legacy AI Fragment"],
      "cyberpunk-black-ice-reaper": ["Black-Ice Reaper"],
      "cyberpunk-drone-blade": ["Rogue Drone Blade"],
      "cyberpunk-exo-suit": ["Empty Exo-Suit"],
      "cyberpunk-bodyguard-automaton": ["Bodyguard Automaton"],
      "cyberpunk-riot-hulk": ["Riot Suppression Hulk"],
      "cyberpunk-vault-guardian": ["Vault Guardian"],
      "cyberpunk-siegebreaker": ["Siegebreaker Mech"],
      "cyberpunk-cyber-hound": ["Cyber-Hound"],
      "cyberpunk-attack-mastiff": ["Attack Mastiff Mk II"],
      "cyberpunk-cyber-mastiff": ["Cyber-Mastiff"],
      "cyberpunk-cryo-hound": ["Cryo-Hound"],
      "cyberpunk-ad-drone": ["Siren Ad-Drone"],
      "cyberpunk-maintenance-crawler": ["Maintenance Crawler"],
      "cyberpunk-ledge-sentry": ["Ledge Sentry Unit"],
      "cyberpunk-vending-unit": ["Trapped Vending Unit"],
      "cyberpunk-courier-interceptor": ["Courier Interceptor"],
      "cyberpunk-glitch-stalker": ["Glitch Stalker"],
      "cyberpunk-freeze-sentinel": ["Freeze-Ray Sentinel"],
      "cyberpunk-gunship-chimera": ["Gunship Chimera"],
      "cyberpunk-swarm-core": ["Self-Repair Swarm Core"],
      "cyberpunk-undernet-oracle": ["Undernet Oracle"],
      "cyberpunk-maglev-serpent": ["Maglev Serpent"],
      "cyberpunk-plasma-djinn": ["Plasma Djinn"],
      "cyberpunk-twin-core-walker": ["Twin-Core Walker"],
      "cyberpunk-demolition-mech": ["Demolition Mech"],
      "cyberpunk-repo-unit": ["Repo Unit"],
      "cyberpunk-guardian-seraph": ["Guardian Seraph Unit"],
      "cyberpunk-strike-drone": ["Strike Drone Heavy"],
      "cyberpunk-orbital-gunship": ["Orbital Gunship 'Dragon'"],
      "cyberpunk-deep-server": ["The Deep Server"],
      "cyberpunk-data-cultist": ["Data-Cult Initiate"],
      "cyberpunk-gutter-punk": ["Gutter Punk"],
      "cyberpunk-wirehead": ["Wirehead Screamer"],
      "cyberpunk-alley-crusher": ["Alley Crusher"],
      "cyberpunk-stim-slammer": ["Combat-Stim Slammer"],
      "cyberpunk-signal-prophet": ["Signal Prophet"],
      "cyberpunk-deacon": ["Chapel-of-Chrome Deacon"],
      "cyberpunk-solo": ["Ex-Military Solo"],
      "cyberpunk-arena-champion": ["Arena Champion"],
      "cyberpunk-netrunner": ["Rogue Netrunner"],
      "cyberpunk-corp-squad": [
        "Corpo Rent-a-Cop", "Corpo Enforcer", "Merc Trooper", "Corp Squad", "Corporate Tactical Squad",
        "Corporate Security", "Corp Security", "Security Trooper", "Tactical Squad",
      ],
      "cyberpunk-gang": ["Street Ganger", "Gang Boss", "Chromed Bruiser", "Ganger", "Gang Bruiser", "Gang Shooter", "Gang Member"],
      "cyberpunk-synth": ["Face-Dancer", "Synth", "Synthetic Infiltrator", "Android", "Replicant", "Combat Synth"],
      "cyberpunk-microdrone": ["Spy Microdrone", "Surveillance Microdrone", "Microdrone"],
      "cyberpunk-walking-turret": ["Walking Turret", "Mobile Gun Turret", "Autonomous Walking Turret"],
    },
    // guard is the Corpo Rent-a-Cop; bandit and bandit-captain are the
    // Street Ganger and the Gang Boss.
    slugs: { guard: "cyberpunk-corp-squad", bandit: "cyberpunk-gang", "bandit-captain": "cyberpunk-gang" },
  },
  steampunk: {
    names: {
      "steampunk-gear-gremlin": ["Gear Gremlin"],
      "steampunk-sootling": ["Sootling"],
      "steampunk-wired-cadaver": ["Wired Cadaver"],
      "steampunk-clockwork-saber": ["Clockwork Saber"],
      "steampunk-dock-strangler": ["Dock Strangler"],
      "steampunk-late-foreman": ["The Late Foreman"],
      "steampunk-engine-hound": ["Glacier Engine Hound"],
      "steampunk-tunneling-beast": ["Tunneling Engine Beast"],
      "steampunk-cloaked-agent": ["Aether-Cloaked Agent"],
      "steampunk-difference-guard": ["Difference-Engine Guard"],
      "steampunk-clockmakers-knife": ["The Clockmaker's Knife"],
      "steampunk-manifold-horror": ["The Manifold Horror"],
      "steampunk-leviathan-engine": ["The Leviathan Engine"],
      "steampunk-steam-knight": ["Steam Knight"],
      "steampunk-peer": ["The Peer of the Realm"],
      "steampunk-constable": ["Watch Constable", "City Watch Constable"],
      "steampunk-chirurgeon": ["Guild Chirurgeon", "Chirurgeon"],
      "steampunk-union-buster": ["Union Buster", "Strikebreaker"],
      "steampunk-stokehold-bruiser": ["Stokehold Bruiser", "Stoker"],
      "steampunk-airship-lookout": ["Airship Lookout"],
      "steampunk-foreign-agent": ["Foreign Agent"],
      "steampunk-navvy": ["Piston-Armed Navvy", "Navvy"],
      "steampunk-engine-prophet": ["Engine Prophet"],
      "steampunk-cathedral-engineer": ["Cathedral Engineer"],
      "steampunk-campaigner": ["Crimean Campaigner", "Old Campaigner"],
      "steampunk-pugilist": ["Exhibition Pugilist"],
      "steampunk-bodysnatcher": ["Bodysnatcher"],
      "steampunk-sky-pirate": ["Sky Pirate Captain", "Ironclad Marine", "Sky Pirate", "Air Pirate", "Boarding Marine"],
      "steampunk-surgeon": ["Rogue Surgeon", "Mad Doctor", "Galvanist", "Mad Scientist"],
      "steampunk-clockwork-spider": ["Clockwork Spider", "Brass Spider", "Clockwork Arachnid"],
      "steampunk-repair-swarm": ["Repair Swarm", "Clockwork Repair Swarm", "Repair Beetle Swarm"],
      "steampunk-galvanic-corpse": ["Galvanic Revenant", "Galvanic Corpse", "Reanimated Laborer", "Reanimated Labourer"],
      // Humanlike bosses, which the boiler-machine boss plate got wrong.
      "steampunk-magnate": [
        "The Colonial Magnate", "The Perpetual Chairman", "The Royal Society's Shadow", "The Opium Magnate",
        "Ice-Trade Baron", "Industrial Magnate", "Magnate", "Mastermind", "Tycoon", "Robber Baron",
      ],
    },
    // bandit-captain is the Sky Pirate Captain.
    slugs: { "bandit-captain": "steampunk-sky-pirate" },
  },
  "post-apocalyptic": {
    names: {
      "post-apocalyptic-junkyard-imp": ["Junkyard Imp"],
      "post-apocalyptic-junta-trooper": ["Junta Trooper"],
      "post-apocalyptic-overpass-troll": ["Overpass Troll"],
      "post-apocalyptic-contract-ghost": ["Contract Ghost"],
      "post-apocalyptic-vault-director": ["The Vault Director"],
      "post-apocalyptic-dune-warlord": ["Warlord of the Dunes"],
      "post-apocalyptic-winter-warlord": ["Winter Warlord"],
      "post-apocalyptic-blood-baron": ["The Blood Baron"],
      "post-apocalyptic-ash-walker": ["Ash Walker"],
      "post-apocalyptic-dead-commander": ["Dead Commander"],
      "post-apocalyptic-haywire-exo-rig": ["Haywire Exo-Rig"],
      "post-apocalyptic-supply-crate": ["Trapped Supply Crate"],
      "post-apocalyptic-statue-sentinel": ["Statue Sentinel"],
      "post-apocalyptic-camo-assassin": ["Camo-Field Assassin"],
      "post-apocalyptic-guardian-automaton": ["Guardian Automaton"],
      "post-apocalyptic-loader-mech": ["Berserk Loader Mech"],
      "post-apocalyptic-bunker-guardian": ["Bunker Guardian"],
      "post-apocalyptic-war-machine": ["War Machine Prime"],
      "post-apocalyptic-firestorm-engine": ["The Firestorm Engine"],
      "post-apocalyptic-tunnel-scav": ["Tunnel Scav"],
      "post-apocalyptic-shelter-medic": ["Shelter Medic"],
      "post-apocalyptic-crater-brute": ["Crater Brute"],
      "post-apocalyptic-chem-fiend": ["Chem-Fiend"],
      "post-apocalyptic-atomic-priest": ["Atomic Priest"],
      "post-apocalyptic-old-soldier": ["Old-World Soldier"],
      "post-apocalyptic-champion": ["Thunderdome Champion", "Pit Champion"],
      "post-apocalyptic-tech-shaman": ["Tech-Shaman"],
      "post-apocalyptic-raider": ["Road Raider", "Raid Boss", "Warlord's Enforcer", "Raider", "Marauder", "Armored Scavenger"],
      "post-apocalyptic-hazmat": ["Hazmat Trooper", "Hazmat Soldier", "Decon Trooper"],
      "post-apocalyptic-stalker": ["Rad-Feral", "Feral Cannibal", "Pit Feeder", "Contaminated Stalker", "Irradiated Ghoul", "Stalker"],
      "post-apocalyptic-burrower": ["Acid Burrower", "Road Shark", "Mutant Burrower", "Burrower"],
      "post-apocalyptic-ambush-plant": ["Compost Colossus", "Mutant Plant", "Ambush Plant"],
      "post-apocalyptic-predator": [
        "Rad-Rat", "Waste Hound", "Alpha Waste Hound", "Mutant Alpha", "Two-Headed Coyote", "Nuclear-Winter Wolf",
        "Wasteland Predator", "Mutant Quadruped",
      ],
    },
    // The bestiary's reskins of each block: the raiders, the corporeal
    // undead (rad-ferals and cannibals, not the shades and echoes), the two
    // burrowers, the shambling mound, and every four-legged hunter, which
    // otherwise drew the insect swarm the genre paints for beasts.
    slugs: {
      bandit: "post-apocalyptic-raider",
      "bandit-captain": "post-apocalyptic-raider",
      zombie: "post-apocalyptic-stalker",
      ghoul: "post-apocalyptic-stalker",
      ghast: "post-apocalyptic-stalker",
      ankheg: "post-apocalyptic-burrower",
      bulette: "post-apocalyptic-burrower",
      "shambling-mound": "post-apocalyptic-ambush-plant",
      "violet-fungus": "post-apocalyptic-ambush-plant",
      "giant-rat": "post-apocalyptic-predator",
      rat: "post-apocalyptic-predator",
      wolf: "post-apocalyptic-predator",
      worg: "post-apocalyptic-predator",
      "dire-wolf": "post-apocalyptic-predator",
      "winter-wolf": "post-apocalyptic-predator",
      "death-dog": "post-apocalyptic-predator",
      jackal: "post-apocalyptic-predator",
      hyena: "post-apocalyptic-predator",
      "giant-hyena": "post-apocalyptic-predator",
      mastiff: "post-apocalyptic-predator",
      panther: "post-apocalyptic-predator",
      lion: "post-apocalyptic-predator",
      tiger: "post-apocalyptic-predator",
      "saber-toothed-tiger": "post-apocalyptic-predator",
    },
  },
  // Horror goes by name only: its bestiary hides what a thing is behind its
  // name, and a stat block's token would give that away (a commoner is a
  // possessed villager only when the card says so).
  horror: {
    names: {
      "horror-possessed": ["Smiling Neighbor", "Possessed", "Possessed Villager", "Possessed Commoner"],
      "horror-doll": ["Doll", "Sinister Doll", "Porcelain Doll", "Haunted Doll"],
      "horror-fungal-host": ["Fungal Host", "Spore Host", "Infested Host"],
      "horror-parasite-swarm": ["The Skittering", "Parasite Swarm", "Crawling Parasite Swarm", "Crawling Swarm"],
      "horror-cellar-bones": ["Cellar Bones"],
      "horror-quarry-man": ["Quarry Man"],
      "horror-revival-preacher": ["Revival Preacher"],
      "horror-wrong-door": ["The Wrong Door"],
      "horror-landlord": ["The Landlord"],
      "horror-yard-warden": ["The Warden of the Yard"],
      "horror-granny": ["Granny Underhill"],
      "horror-good-doctor": ["The Good Doctor"],
      "horror-night-caller": ["The Night Caller"],
      "horror-retired-occultist": ["The Retired Occultist"],
      "horror-butchers-mistake": ["The Butcher's Mistake"],
      "horror-quiet-man": ["The Quiet Man"],
      "horror-coat-on-hook": ["The Coat on the Hook"],
      "horror-man-behind-curtain": ["The Man Behind the Curtain"],
      "horror-old-family": ["The Old Family"],
      "horror-first-founder": ["The First Founder"],
      "horror-archivist": ["The Archivist"],
    },
    slugs: {},
  },
  mystery: {
    names: {
      "mystery-hired-gun": ["Hired Rough", "Loan Shark's Muscle", "Foreign Legionnaire", "Hired Gun", "Gunman"],
      "mystery-burglar": ["The Unseen Burglar", "Burglar", "Masked Burglar", "Cat Burglar", "Cracksman"],
      "mystery-poisoner": ["Poisoner"],
      "mystery-occult-enforcer": ["Secret Society Member", "Society Grandmaster", "Occult Enforcer", "Occult Society Enforcer", "Society Enforcer"],
      "mystery-constable": ["Constable", "Police Constable", "Watch Constable", "Policeman"],
      "mystery-heir": ["Belligerent Heir", "Heir", "Disgraced Heir"],
      "mystery-curate": ["Parish Curate", "Curate"],
      "mystery-poacher": ["Poacher-Turned-Informant", "Poacher"],
      "mystery-prizefighter": ["Prizefighter", "The Ring Champion", "Ring Champion", "Bare-Knuckle Boxer", "Pugilist"],
      "mystery-smuggler": ["Smuggling Ring Leader", "Smuggler", "Smuggler Captain"],
      "mystery-colonel": ["The Colonel", "Retired Colonel"],
      "mystery-baronet": ["The Duelist Baronet", "Duelist Baronet", "Baronet", "Duelist"],
      "mystery-occultist": ["The Consulting Occultist", "Consulting Occultist", "Occultist"],
      "mystery-fixer": ["The Bishop's Fixer", "Bishop's Fixer"],
      "mystery-sewer-waif": ["Sewer Waif", "Street Urchin", "Urchin"],
      "mystery-walled-up-victim": ["The Walled-Up Victim"],
      "mystery-resurrection-man": ["The Resurrection Man", "Grave Robber", "Body Snatcher"],
      "mystery-opera-ghost": ["The Opera Ghost"],
      "mystery-moor-hound": ["The Moor Hound"],
      "mystery-asylum-escapee": ["The Asylum Escapee", "Asylum Escapee"],
      "mystery-fortune-teller": ["The Fortune Teller"],
      "mystery-family-curse": ["The Family Curse"],
      "mystery-disinherited": ["The Disinherited"],
      "mystery-sculptors-secret": ["The Sculptor's Secret"],
      "mystery-ferryman-brothers": ["The Ferryman Brothers"],
      "mystery-gamekeeper": ["The Gamekeeper"],
      "mystery-undercroft-tenant": ["The Undercroft Tenant"],
      "mystery-night-clerk": ["The Night Clerk"],
      "mystery-clockwork-butler": ["The Clockwork Butler"],
      "mystery-opera-cloak": ["The Opera Cloak"],
      "mystery-puppetmaster": ["The Puppetmaster"],
      "mystery-magnate": ["The Untouchable Magnate"],
      "mystery-patriarch": ["The Patriarch"],
      "mystery-founder": ["The Founder in the Vault"],
    },
    // bandit and thug are the Hired Rough and the Loan Shark's Muscle,
    // assassin is The Poisoner, cultist and cult-fanatic are the society.
    slugs: {
      bandit: "mystery-hired-gun",
      thug: "mystery-hired-gun",
      assassin: "mystery-poisoner",
      cultist: "mystery-occult-enforcer",
      "cult-fanatic": "mystery-occult-enforcer",
    },
  },
  // Dark fantasy draws the fantasy family plates (see RESKIN_GENRES), so its
  // tokens come by name only and a plain cultist stays a cultist.
  "dark-fantasy": {
    names: {
      "dark-fantasy-penitent": ["Flagellant Champion", "Penitent of the Pit", "Penitent", "Penitent Executioner", "Flagellant"],
      "dark-fantasy-plague-soldier": ["Plague Soldier", "Plague Trooper"],
    },
    slugs: {},
  },
};

// A token's English names as a table may write them: with and without "The"
// ("The Skittering", "Skittering", "the Burglar"), spelled on the table. The
// name a monster has is looked up as written.
function genreNameSpellings(name: string): string[] {
  const bare = familyKey(name).replace(/^the-/, "");
  return [familyKey(name), bare, `the-${bare}`];
}

const GENRE_ENEMY_LOOKUP: Record<string, { names: Map<string, string>; slugs: Record<string, string> }> =
  Object.fromEntries(
    Object.entries(GENRE_ENEMY_TOKENS).map(([genre, table]) => [
      genre,
      {
        names: new Map(
          Object.entries(table.names).flatMap(([plate, names]) =>
            names.flatMap((name) => genreNameSpellings(name).map((spelling) => [spelling, plate] as const)),
          ),
        ),
        slugs: table.slugs,
      },
    ]),
  );

// Which genre token, if any, this monster draws: its name first, then its
// stat block, and only in the genre that painted it.
function genreEnemyPlate(genre: string, slug: string | null | undefined, name: string | null | undefined): string | null {
  const table = GENRE_ENEMY_LOOKUP[genre];
  if (!table) {
    return null;
  }
  const byName = table.names.get(familyKey(name));
  if (byName) {
    return byName;
  }
  const key = familyKey(slug);
  return key && Object.prototype.hasOwnProperty.call(table.slugs, key) ? (table.slugs[key] ?? null) : null;
}

// ---- reskins that are still the creature ----

// The guard above is right for a Chassis Frame (an android, not a skeleton)
// and for The Good Doctor (the plate would give the werewolf away), but it
// also sent a cyberpunk Sump Rat to the generic beast and a steampunk Bridge
// Troll to the generic giant while a painted rat and a painted troll sat
// unused. These are the genre bestiaries' reskins (src/lib/bestiary/*.json)
// whose painted fantasy plate is still the right picture: each was checked
// against the shipped plate, not only its description. A reskin is left out
// when the plate shows the wrong thing for the setting (a machine drawn as an
// animal, medieval dress on a modern person, an elf or an orc standing in for
// a human role) or when it would show more than the card does today: the
// creatures a table meets as somebody else, which the reveal (reveal_enemy)
// shows once the table has seen them. In every one of these genres that is
// MET_AS_A_PERSON below (a GM puts a townsman on the table for a werewolf
// until it changes, whatever the setting), so steampunk's Sewer Guildsman,
// Understudy, Cabaret Queen and Night Shift and the wasteland's Moon-Howler,
// Sewer King's Agent and Skin-Taker are not here: they drew the wererat, the
// doppelganger, the lamia, the vampire spawn and the werewolf from the first
// round. Horror and mystery also keep the mimic's chest shut and their
// medusas veiled. The ones left in say what they are on their own card: The
// Informant is "literally rat-faced", a Harbor Witch, a Canal Crone and a Bog
// Witch are a witch and a crone, a strongbox called Trapped has already
// bitten, and the two widows outside horror and mystery wear no veil (the SRD
// medusa has no disguise of her own). scripts/test-placeholders.mjs holds
// every genre to this.
// Keyed by the whole name on the card, as the genre tokens are, so a GM's own
// rename of the same stat block still keeps the genre's plate. The value on
// the left is the plate's file stem under monster/; it need not be the stat
// block's own plate (a Feral Guard Dog fights as a wolf and is drawn as the
// mastiff).
export const GENRE_FAMILY_REUSE: Readonly<Record<string, Readonly<Record<string, string[]>>>> = {
  cyberpunk: {
    "npc/cyberpunk-street-doc": ["Ripperdoc Intern"],
    "npc/cyberpunk-corp-exec": ["Corporate Fixer"],
    "giant-rat": ["Sump Rat"],
    mastiff: ["Feral Guard Dog"],
    shadow: ["Blackout Ghost"],
    "will-o-wisp": ["Stray Arc-Node"],
    "fire-elemental": ["Reactor Breach"],
    "air-elemental": ["Turbine Ghost"],
  },
  steampunk: {
    "npc/steampunk-inventor": ["Rogue Aetherist"],
    "giant-rat": ["Boiler Rat"],
    bandit: ["Sky-Dock Footpad"],
    cultist: ["Aether Devotee"],
    wolf: ["Moor Wolf"],
    gnoll: ["Smog Jackal"],
    shadow: ["Smog Wraith"],
    "rust-monster": ["Corrosion Beetle"],
    magmin: ["Firebox Sprite"],
    specter: ["Factory Ghost"],
    imp: ["Contract Homunculus"],
    "giant-spider": ["Cable Spinner"],
    "animated-armor": ["Parade Automaton"],
    harpy: ["Foghorn Siren"],
    gargoyle: ["Foundry Grotesque"],
    mimic: ["Trapped Strongbox"],
    ogre: ["Steam-Lifter Brute"],
    "will-o-wisp": ["Stray Aether Charge"],
    griffon: ["Courier Gryphon"],
    ankheg: ["Tunnel Borer Beast"],
    "gelatinous-cube": ["Solvent Mass"],
    "hell-hound": ["Furnace Hound"],
    basilisk: ["Vitrifying Lizard"],
    "phase-spider": ["Aether-Phase Spider"],
    manticore: ["Ornithopter Beast"],
    mummy: ["The Exhibition Piece"],
    "green-hag": ["Canal Crone"],
    ettin: ["The Boiler Twins"],
    ghost: ["The Lady of the Gallery"],
    couatl: ["Aetheric Guardian"],
    troll: ["Bridge Troll"],
    wraith: ["The Collier's Shade"],
    "flesh-golem": ["The Galvanist's Man"],
    "fire-elemental": ["Boiler Burst"],
    "water-elemental": ["Canal Surge"],
    "earth-elemental": ["Quarry Golem"],
    "air-elemental": ["Turbine Djinn"],
    salamander: ["Forge Master"],
    medusa: ["The Daguerreotype Widow"],
    wyvern: ["Dirigible Raptor"],
    chimera: ["The Vivisection"],
    "stone-giant": ["Viaduct Titan"],
    "spirit-naga": ["The Séance Serpent"],
    "bone-devil": ["The Repossessor"],
    "fire-giant": ["The Ironmaster"],
    "clay-golem": ["Foundry Colossus"],
    "stone-golem": ["The Bank Guardian"],
    aboleth: ["The Thing in the Waterworks"],
    behir: ["The Rail Serpent"],
    djinni: ["The Weather Engine's Spirit"],
    efreeti: ["The Furnace Sultan"],
    "adult-red-dragon": ["The Firedrake of the Yards"],
  },
  "post-apocalyptic": {
    "npc/post-apocalyptic-caravan-guard": ["Overpass Sniper"],
    cultist: ["Doomsayer"],
    stirge: ["Blood Wasp"],
    "giant-poisonous-snake": ["Glass Viper"],
    "giant-centipede": ["Pipe Crawler"],
    gnoll: ["Howler"],
    shadow: ["Fallout Shade"],
    "rust-monster": ["Oxide Beast"],
    specter: ["Echo of the Fall"],
    "giant-spider": ["Silo Spinner"],
    harpy: ["Screech Mutant"],
    ogre: ["Muta-Hulk"],
    "will-o-wisp": ["Reactor Ghost"],
    "ochre-jelly": ["Chem-Spill Mass"],
    "hell-hound": ["Furnace Hound"],
    minotaur: ["Maze Mutant"],
    "phase-spider": ["Blink Stalker"],
    basilisk: ["Glass-Gaze Lizard"],
    manticore: ["Spine-Launcher"],
    "green-hag": ["Bog Witch"],
    ettin: ["Fused Twins"],
    ghost: ["Vault Echo"],
    "black-pudding": ["Toxic Bloom"],
    chuul: ["Harbor Horror"],
    troll: ["Rad-Troll"],
    wraith: ["Ground-Zero Shade"],
    "flesh-golem": ["Lab-Stitched Brute"],
    "fire-elemental": ["Living Firestorm"],
    "earth-elemental": ["Rubble Walker"],
    otyugh: ["Dump Dweller"],
    medusa: ["Glass Widow"],
    wyvern: ["Ridge Terror"],
    "stone-giant": ["Quarry Titan"],
    hydra: ["Chem-Hydra"],
    "tyrannosaurus-rex": ["Gene-Vault Rex"],
    "fire-giant": ["Foundry Tyrant"],
    treant: ["Elder Overgrowth"],
    aboleth: ["The Reservoir Mind"],
    behir: ["Pipeline Serpent"],
    efreeti: ["Reactor Djinn"],
    "storm-giant": ["The Storm Caller"],
    "purple-worm": ["The Deep Devourer"],
  },
  horror: {
    "npc/horror-warden": ["Chapel Warden"],
    "giant-rat": ["Wall Rat"],
    bandit: ["Road Vulture"],
    stirge: ["Attic Leech"],
    "giant-poisonous-snake": ["Bed Serpent"],
    zombie: ["The Returned"],
    wolf: ["Treeline Watcher"],
    "violet-fungus": ["Basement Bloom"],
    shadow: ["The Long Dark"],
    "gray-ooze": ["Drain Sludge"],
    "rust-monster": ["Lock-Eater"],
    darkmantle: ["Ceiling Smother"],
    ghoul: ["Graveyard Regular", "The Thing in the Well"],
    specter: ["Cold Spot"],
    quasit: ["Nursery Whisperer"],
    imp: ["Contract Familiar"],
    "giant-spider": ["Loft Weaver"],
    "animated-armor": ["The Standing Suit"],
    harpy: ["The Crying Woman"],
    "death-dog": ["Two-Headed Stray"],
    "will-o-wisp": ["Marsh Light"],
    gargoyle: ["Church Roof Watcher"],
    "ochre-jelly": ["The Spreading Stain"],
    "rug-of-smothering": ["Parlor Rug"],
    ghost: ["The Previous Tenant"],
    mummy: ["The Museum Piece"],
    "hell-hound": ["The Black Dog"],
    "phase-spider": ["Between-Walls Thing"],
    basilisk: ["The Garden Keeper"],
    minotaur: ["The Hedge Warden"],
    manticore: ["The Steeple Beast"],
    ettin: ["The Brothers Grole"],
    "black-pudding": ["The Cellar Dark"],
    chuul: ["The Lake Warden"],
    troll: ["The Bridge Keeper"],
    wraith: ["The Harvest Shade"],
    "shambling-mound": ["The Compost Heap"],
    "flesh-golem": ["The Doctor's Son"],
    otyugh: ["The Thing Below the Privy"],
    roper: ["The Cave Mouth"],
    "invisible-stalker": ["The House Guest"],
    drider: ["The Spinner in the Belfry"],
    "giant-ape": ["The Orchard Terror"],
    hydra: ["The Bog Mother"],
    "spirit-naga": ["The Returning Serpent"],
    "bone-devil": ["The Debt Collector"],
    treant: ["The Hanging Tree"],
    aboleth: ["The Memory in the Reservoir"],
    "guardian-naga": ["The Crypt's Keeper"],
    behir: ["The Mine Serpent"],
    "purple-worm": ["The God Below"],
  },
  mystery: {
    "npc/mystery-inspector": ["Rival Investigator"],
    "giant-rat": ["Dockside Rat"],
    zombie: ["The Exhumed"],
    mastiff: ["Estate Hound"],
    shadow: ["The Follower"],
    specter: ["The Study's Chill"],
    imp: ["The Patron's Errand-Thing"],
    "giant-spider": ["Conservatory Horror"],
    "animated-armor": ["The Hall Suit"],
    wererat: ["The Informant"],
    "will-o-wisp": ["The Marsh Lantern"],
    gargoyle: ["The Courthouse Grotesque"],
    "sea-hag": ["The Harbor Witch"],
    ghoul: ["The Crypt Dweller"],
    "phase-spider": ["The Impossible Intruder"],
    mummy: ["The Expedition's Cargo"],
    "hell-hound": ["The Hound of the Fen"],
    manticore: ["The Menagerie Escape"],
    ghost: ["The First Wife"],
    wraith: ["The Judge's Shade"],
    "flesh-golem": ["The Surgeon's Assistant"],
    "spirit-naga": ["The Séance Spirit"],
    "bone-devil": ["The Creditor"],
    "clay-golem": ["The Foundry Watchman"],
    aboleth: ["The Thing in the Cistern"],
    "guardian-naga": ["The Museum Guardian"],
  },
};

const GENRE_FAMILY_REUSE_LOOKUP: Record<string, Map<string, string>> = Object.fromEntries(
  Object.entries(GENRE_FAMILY_REUSE).map(([genre, table]) => [
    genre,
    new Map(
      Object.entries(table).flatMap(([plate, names]) =>
        names.flatMap((name) => genreNameSpellings(name).map((spelling) => [spelling, plate] as const)),
      ),
    ),
  ]),
);

// Which family plate, if any, this monster draws. The slug is the real
// answer when the caller has it; a name only counts when the whole name is a
// family (a homebrew monster called "Owlbear"), never a word inside one.
function familyPlate(genre: string, slug: string | null | undefined, name: string | null | undefined): string | null {
  const reused = GENRE_FAMILY_REUSE_LOOKUP[genre]?.get(familyKey(name));
  if (reused) {
    return reused;
  }
  const fromName = familyOf(name) ?? npcRoleOf(name);
  const family = familyOf(slug) ?? npcRoleOf(slug) ?? fromName;
  if (!family) {
    return null;
  }
  if (RESKIN_GENRES.has(genre) && fromName !== family) {
    return null;
  }
  return family;
}

// ---- creatures met as somebody else ----

// The SRD creatures a table meets as a person until it sees otherwise: the
// lycanthropes in the shape they were born in, the vampire and its spawn
// among the living, and every creature whose stat block lets it look like
// someone else (the doppelganger's and the succubus's Shapechanger, the oni's
// and the night hag's Change Shape, a hag's Illusory Appearance, the
// rakshasa's and the lamia's disguise self at will). The medusa is here for
// the veil horror and mystery give her: her own block hides nothing. By the
// family's plate stem. One list for its three readers: the plates a reskin
// may not reuse (GENRE_FAMILY_REUSE), the person a withheld plate is drawn as
// (monsterPlaceholder) and the true form Turn the Faithless shows
// (src/lib/dm/true-form-logic.ts).
export const MET_AS_A_PERSON: ReadonlySet<string> = new Set([
  "werewolf", "wererat", "wereboar", "werebear", "weretiger", "vampire", "vampire-spawn",
  "doppelganger", "oni", "lamia", "succubusincubus", "night-hag", "sea-hag", "green-hag", "rakshasa", "medusa",
]);

// Whether a stat block is one of them, or null for a block with no painted
// family (somebody's own, a pack's), which the list cannot speak for.
export function metAsAPerson(slug: string | null | undefined): boolean | null {
  const family = familyOf(slug);
  return family ? MET_AS_A_PERSON.has(family) : null;
}

// ---- revealed enemies ----

// What a disguised enemy looks like once the table has seen it
// (reveal_enemy, src/lib/dm/reveal-tools.ts), where the stat block's own
// plate is the wrong picture: horror's Wrong Door fights as a mimic, and the
// mimic's plate is a treasure chest; a cyberpunk Immortality Baron fights as
// a vampire, and his setting explains him with science, not a cape. By genre,
// then by the whole name on the card, spelled and matched as
// GENRE_ENEMY_TOKENS names are. Any other revealed enemy draws its stat
// block's family plate.
export const REVEALED_ENEMY_PLATES: Readonly<Record<string, Record<string, string[]>>> = {
  horror: { "horror-wrong-door-revealed": ["The Wrong Door"] },
  cyberpunk: {
    "cyberpunk-board-chairman-revealed": ["Board Chairman"],
    "cyberpunk-immortality-baron-revealed": ["Immortality Baron"],
    "cyberpunk-sewer-operative-revealed": ["Sewer Cell Operative"],
  },
  "post-apocalyptic": { "post-apocalyptic-blood-baron-revealed": ["The Blood Baron"] },
};

const REVEALED_ENEMY_LOOKUP: Record<string, Map<string, string>> = Object.fromEntries(
  Object.entries(REVEALED_ENEMY_PLATES).map(([genre, plates]) => [
    genre,
    new Map(
      Object.entries(plates).flatMap(([plate, names]) =>
        names.flatMap((name) => genreNameSpellings(name).map((spelling) => [spelling, plate] as const)),
      ),
    ),
  ]),
);

// The plate a revealed enemy draws, or null when the reveal has no other
// face to show: its own revealed plate in its genre, else the stat block's
// family. Never a person known by what they do (ENEMY_ROLES: a Road Vulture
// is a bandit, with nothing behind it), and never from the name of a stat
// block somebody wrote.
function revealedPlate(genre: string, slug: string | null | undefined, name: string | null | undefined): string | null {
  if (ownStatBlock(slug)) {
    return null;
  }
  const own = REVEALED_ENEMY_LOOKUP[genre]?.get(familyKey(name));
  if (own) {
    return own;
  }
  const family = familyOf(slug);
  return family && !ENEMY_ROLES.has(family) ? family : null;
}

export type MonsterLook = {
  cr?: number | null;
  genre?: string | null;
  // Keeps a monster on the same plate where a genre offers two.
  seed?: string | null;
  // The SRD / Open5e slug of the stat block it fights with (giant-rat for a
  // cyberpunk Sump Rat), when the caller has one.
  slug?: string | null;
  // The name the table sees, for the reskin guard and for a monster with no
  // slug at all.
  name?: string | null;
  // The table has seen what a disguised creature really is (reveal_enemy,
  // src/lib/dm/reveal-tools.ts): draw the creature it fights as.
  revealed?: boolean | null;
} & EnemyNpcLook;

// A stat block somebody wrote (a homebrew or Workshop monster, slug
// "homebrew:<id>"). Its name is the author's to choose and says nothing
// about what it looks like: a construct called "Bandit" is not the
// rulebook bandit. The Bestiary tells its author the creature type is the
// picture until it has a portrait, so its type decides.
function ownStatBlock(slug: string | null | undefined): boolean {
  return typeof slug === "string" && slug.startsWith("homebrew:");
}

// Order: the genre's own enemy token (in that genre only), then the
// creature's own family plate, then the genre's boss plate at
// CR 11 and up, then the genre's plate for the type, then the type. A
// monster fighting with its own stat block skips the first two, which are
// found by name (ownStatBlock). A picture somebody supplied for this
// monster in particular (a world pack's art) beats all of these, and is
// applied by the caller (MonsterTile's `art`), since it is not a plate.
export function monsterPlaceholder(
  type: string | null | undefined,
  options: MonsterLook = {},
): string {
  const slug = genreSlug(options.genre);
  // A disguise that has come off (The Good Doctor has turned into the wolf):
  // past the genre token and the reskin guard that kept the surprise, in
  // every genre, since the GM decides what was a disguise. An enemy with no
  // other face to show draws as before (revealedPlate).
  const unmasked = options.revealed ? revealedPlate(slug, options.slug, options.name) : null;
  if (unmasked) {
    return `${BASE}/monster/${unmasked}.webp`;
  }
  if (!ownStatBlock(options.slug)) {
    const token = genreEnemyPlate(slug, options.slug, options.name);
    if (token) {
      return platePath(token, options);
    }
    const family = familyPlate(slug, options.slug, options.name);
    if (family) {
      // An enemy NPC role with a recorded race draws that race's face
      // (enemyNpcPlaceholder); with none it is the role token, as before.
      return enemyNpcPlaceholder(family, options) ?? platePath(family, options);
    }
    // Nothing painted for it, and the table recorded who it is: that
    // race's own face. A werewolf entered as "Sister Anne, an elf woman"
    // drew the genre's one plate for a humanoid, like every other
    // disguised creature beside her, and a person drawn that way was a
    // tell. Before the boss plate: a recorded person is not "the big one"
    // until revealed.
    // A creature met as a person is drawn as one with no race recorded too.
    // Its plate is withheld to reach here, and what was left said "monster"
    // as plainly: mystery's Impostor drew the plate for a monstrosity, a
    // maned beast, horror's Lady of the Manor the flesh-thing and a steampunk
    // Sewer Guildsman the fantasy orc that stands for a humanoid.
    const person = raceFamily(recordedRace(options.race)) ?? (metAsAPerson(options.slug) ? "human" : null);
    if (person) {
      return `${BASE}/character-race/${person}-${normalizePresentation(options.presentation, options.gender)}.webp`;
    }
  }
  if (typeof options.cr === "number" && options.cr >= BOSS_CR_FLOOR && BOSS_GENRES.has(slug)) {
    return `${BASE}/monster/${slug}-boss.webp`;
  }
  const kind = normalizeCreatureType(type) ?? "monstrosity";
  const own = GENRE_TYPE_PLATES[slug]?.[kind];
  if (own?.length) {
    return `${BASE}/monster/${own[hash(options.seed || kind) % own.length]}.webp`;
  }
  return `${BASE}/monster/${kind}.webp`;
}

// ---- a creature in another form ----

// The picture of a creature while a spell or a feature holds it in another
// form (Polymorph, True Polymorph, Shapechange, Wild Shape): the form's own
// plate, else the plate of the form's creature type. `form` is the name the
// form table gives it (src/lib/srd/beast-forms.ts: "Brown Bear"), and it is
// the creature itself, so its plate is drawn in every genre: an ogre turned
// into a goat is a goat in a cyberpunk alley too. Nothing of what it was is
// asked, which is why this is not monsterPlaceholder with more options: the
// token, the race, the boss plate and the reveal all belong to the creature
// under the form, and they are what drew an ogre on a goat.
export function formPlaceholder(
  form: string | null | undefined,
  type: string | null | undefined,
  options: Pick<MonsterLook, "genre" | "seed"> = {},
): string {
  const family = familyOf(form);
  if (family) {
    // A form that is one of the roles painted per presentation (a Veteran,
    // a Mage) has no bare plate; with no presentation asked it is neutral.
    return platePath(family);
  }
  return monsterPlaceholder(type ?? "beast", { genre: options.genre, seed: options.seed || form });
}

// A creature turned to mist (Gaseous Form, Wind Walk) is a cloud to look at,
// whoever it was and whatever shape a spell had already put it in. `own` is
// the picture it would draw otherwise: a creature drawn as the vampire is
// the one creature with a mist of its own (SRD 5.1, the vampire's
// Shapechanger and Misty Escape), and its cloud is the red one. A vampire
// behind a disguise, a portrait or another name draws the plain cloud, so
// the mist gives nothing away that its token had not.
export function mistPlaceholder(own?: string | null): string {
  return `${BASE}/monster/${own?.endsWith("/monster/vampire.webp") ? "vampire-mist" : "mist-form"}.webp`;
}

// ---- campaigns, maps and the workshop ----

// Three plates per genre, picked by a hash of the campaign id so a table keeps
// the same cover between renders and between clients rather than shuffling on
// every mount.
const COVER_VARIANTS = 3;

const COVER_GENRES = new Set([
  "high-fantasy", "dark-fantasy", "mystery", "horror",
  "cyberpunk", "steampunk", "post-apocalyptic", "custom",
]);

export function campaignPlaceholder(genre: string | null | undefined, seed = ""): string {
  const slug = genreSlug(genre);
  const known = COVER_GENRES.has(slug) ? slug : "custom";
  const variant = (hash(seed || known) % COVER_VARIANTS) + 1;
  return `${BASE}/campaign/${known}-${variant}.webp`;
}

// ---- maps ----

// A place's kind of scene (an ambience bed, src/lib/ambience/catalog.ts)
// picks its plate, whatever language the place was named in. A kind with
// several plates draws one by hash, so every plate stays reachable. A place
// with no kind, or a kind no plate shows, draws one of a reskinned genre's
// own plates, and in fantasy the journey plate, which says "somewhere on the
// road" and nothing more.
//
// A genre's own table runs before the shared one, so a mystery town is the
// back alley and not a fantasy village.
type ScenePlates = Partial<Record<string, string[]>>;

const SHARED_SCENE_PLATES: ScenePlates = {
  dungeon: ["dungeon"],
  cave: ["cavern"],
  mine: ["cavern"],
  crypt: ["crypt"],
  graveyard: ["crypt"],
  sewer: ["sewer"],
  ruins: ["ruins"],
  temple: ["temple"],
  forest: ["forest"],
  deep_forest: ["deep-forest"],
  jungle: ["deep-forest"],
  swamp: ["swamp"],
  desert: ["desert", "wasteland"],
  mountain: ["mountain-pass"],
  tundra: ["tundra"],
  coast: ["coast"],
  ship: ["ship-deck"],
  town: ["village"],
  city: ["city-gate"],
  market: ["market"],
  crowd: ["market", "arena"],
  tavern: ["tavern"],
  keep: ["castle-hall", "throne-room"],
  library: ["library"],
  forge: ["laboratory"],
  arcane: ["laboratory"],
};

const GENRE_SCENE_PLATES: Record<string, ScenePlates> = {
  cyberpunk: {
    town: ["cyberpunk-neon-alley"],
    city: ["cyberpunk-neon-alley"],
    market: ["cyberpunk-neon-alley"],
    crowd: ["cyberpunk-neon-alley"],
    keep: ["cyberpunk-arcology"],
    library: ["cyberpunk-server-farm"],
    arcane: ["cyberpunk-server-farm"],
    forge: ["cyberpunk-server-farm"],
    sewer: ["cyberpunk-undercity"],
    dungeon: ["cyberpunk-undercity"],
    mine: ["cyberpunk-undercity"],
    cave: ["cyberpunk-undercity"],
  },
  steampunk: {
    forge: ["steampunk-factory"],
    mine: ["steampunk-factory"],
    ship: ["steampunk-airship-dock"],
    coast: ["steampunk-airship-dock"],
    river: ["steampunk-airship-dock"],
    keep: ["steampunk-clockwork-vault"],
    library: ["steampunk-clockwork-vault"],
    arcane: ["steampunk-clockwork-vault"],
    dungeon: ["steampunk-clockwork-vault"],
    town: ["steampunk-gaslit-street"],
    city: ["steampunk-gaslit-street"],
    market: ["steampunk-gaslit-street"],
    crowd: ["steampunk-gaslit-street"],
  },
  "post-apocalyptic": {
    city: ["post-apocalyptic-overpass"],
    ruins: ["post-apocalyptic-overpass"],
    river: ["post-apocalyptic-overpass"],
    town: ["post-apocalyptic-scrap-market"],
    market: ["post-apocalyptic-scrap-market"],
    crowd: ["post-apocalyptic-scrap-market"],
    dungeon: ["post-apocalyptic-shelter"],
    keep: ["post-apocalyptic-shelter"],
    cave: ["post-apocalyptic-shelter"],
    mine: ["post-apocalyptic-shelter"],
    plains: ["post-apocalyptic-dead-highway"],
    desert: ["post-apocalyptic-dead-highway"],
  },
  horror: {
    keep: ["horror-manor"],
    library: ["horror-manor"],
    tavern: ["horror-manor"],
    dungeon: ["horror-asylum"],
    temple: ["horror-crypt-chapel"],
    crypt: ["horror-crypt-chapel"],
    graveyard: ["horror-graveyard"],
  },
  mystery: {
    dungeon: ["mystery-precinct"],
    keep: ["mystery-parlour"],
    library: ["mystery-parlour"],
    tavern: ["mystery-parlour"],
    town: ["mystery-back-alley"],
    city: ["mystery-back-alley"],
    sewer: ["mystery-back-alley"],
    crypt: ["mystery-morgue"],
    graveyard: ["mystery-morgue"],
  },
};

export type MapLook = {
  // The place's ambience bed, or nothing when it has none.
  scene?: string | null;
  genre?: string | null;
};

export function mapPlaceholder(look: MapLook, seed = ""): string {
  const slug = genreSlug(look.genre);
  const scene = look.scene ?? "";
  const own = GENRE_SCENE_PLATES[slug];
  const plates = (scene && (own?.[scene] ?? SHARED_SCENE_PLATES[scene])) || null;
  if (plates) {
    return `${BASE}/map/${plates[hash(seed || scene) % plates.length]}.webp`;
  }
  if (own) {
    const genrePlates = [...new Set(Object.values(own).flat())] as string[];
    return `${BASE}/map/${genrePlates[hash(seed || slug) % genrePlates.length]}.webp`;
  }
  return `${BASE}/misc/journey.webp`;
}

// ---- the workshop ----

const WORKSHOP_ROOMS = new Set([
  "workshop", "maps", "cast", "bestiary", "encounters",
  "lore", "storyboard", "tables", "themes", "rulesets",
  "region", "party", "factions", "homebrew", "plugin", "share",
]);

export function workshopPlaceholder(room: string | null | undefined): string {
  const id = String(room ?? "").trim().toLowerCase();
  return `${BASE}/workshop/${WORKSHOP_ROOMS.has(id) ? id : "workshop"}.webp`;
}

const MISC_TILES = new Set([
  "party", "quest", "faction", "treasure", "chapter", "session", "journey", "empty",
]);

export function miscPlaceholder(id: string | null | undefined): string {
  const key = String(id ?? "").trim().toLowerCase();
  return `${BASE}/misc/${MISC_TILES.has(key) ? key : "empty"}.webp`;
}

// The eight sigils a player can take as an avatar, picked by a hash of the
// user id so somebody who has never chosen one still looks like themselves
// everywhere they appear.
const AVATAR_SIGILS = ["wolf", "raven", "stag", "dragon", "tower", "oak", "ship", "flame"];

export function avatarPlaceholder(seed: string | null | undefined): string {
  const key = String(seed ?? "").trim();
  const sigil = AVATAR_SIGILS[hash(key || "wolf") % AVATAR_SIGILS.length];
  return `${BASE}/avatar/${sigil}.webp`;
}
