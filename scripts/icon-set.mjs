// Painted icons, class emblems and UI glyphs. Spells and special abilities
// share the effect glyphs in src/lib/battlemap and have no per-name art.
//
// Consumed by scripts/generate-icons.mjs. `buildIconList()` reads data and
// returns the list; the prompt assembly is pure.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { register } from "node:module";
import { GLYPH_NEGATIVE, GLYPH_STYLE, UI_GLYPHS } from "./glyph-set.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

// The one style every icon shares. The subject sits on flat black and is cut
// out, so the app draws the plate (dark disc, gold rim, rarity ribbon) and
// every icon matches, whatever it depicts.
export const ICON_STYLE =
  "painted fantasy game icon, hand painted digital illustration, bold readable silhouette, rich colour with a soft inner glow, " +
  "subtle dark outline, isolated on a plain flat black background, centred, the whole subject visible with empty margin, " +
  "no text, no letters, no frame, no border";

export const slugify = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// School colour so a whole spell list reads as one palette.
// Colour only. A shape hint ("a shield or ward") turned every abjuration
// spell into the same blue shield; the spell's own name carries the shape.
const SCHOOL_HINT = {
  abjuration: "in cool blue tones",
  conjuration: "in violet tones",
  divination: "in pale gold tones",
  enchantment: "in rose pink tones",
  evocation: "in bright elemental colours",
  illusion: "in shimmering purple tones",
  necromancy: "in sickly green and black tones",
  transmutation: "in amber tones",
};

const CLASS_TONE = {
  artificer: "brass, gears and arcane blue", barbarian: "red rage and iron", bard: "gold and music", cleric: "holy gold and white",
  druid: "green leaves and antlers", fighter: "steel and crimson", monk: "orange and white, ki energy", paladin: "silver and gold light",
  ranger: "forest green and a bow", rogue: "shadow black and a dagger", sorcerer: "raw crimson and violet magic", warlock: "eldritch violet and green",
  wizard: "arcane blue and a tome",
};

const BASIC_ACTIONS = [
  ["unarmed-strike","Unarmed strike","a bare fist with simple wrist wraps punching forward"],
  ["natural-attack","Natural attack","three short golden motion strokes converging into a neutral physical impact burst"],
  ["attack", "Attack", "a sword striking, a bright arc of steel"],
  ["cast", "Cast a spell", "a hand releasing a swirl of arcane light"],
  ["dodge", "Dodge", "a shadowy figure sidestepping a blade with motion lines"],
  ["dash", "Dash", "a running figure with speed lines and dust"],
  ["disengage", "Disengage", "a figure stepping back behind a raised shield"],
  ["help", "Help", "two hands clasping in support with a warm glow"],
  ["hide", "Hide", "a hooded figure fading into shadow"],
  ["ready", "Ready", "an hourglass beside a raised blade"],
  ["grapple", "Grapple", "two arms locked in a wrestling hold"],
  ["shove", "Shove", "a palm strike pushing a figure back"],
  ["use-object", "Use an object", "a hand pulling a lever"],
  ["end-turn", "End turn", "a simple hourglass with sand run through"],
  ["search", "Search", "a hand holding a lantern up to a dark corner, its light falling on a hidden latch"],
  ["escape", "Escape", "a hand wrenching free of a loosening coil of rope"],
  ["stand-up", "Stand up", "a warrior in shining silver armour rising from one knee to stand tall, a bright golden glow rising behind"],
];

const CONDITION_SUBJECT = {
  blinded: "a closed eye with a dark blindfold", charmed: "a heart with a hypnotic spiral", deafened: "an ear with a strike through it",
  frightened: "a screaming face in a cold blue glow", grappled: "a clenched hand gripping an arm", incapacitated: "a slumped figure with swirling stars",
  invisible: "a faint translucent outline of a figure", paralyzed: "a rigid figure bound in crackling energy", petrified: "a figure turned to grey stone",
  poisoned: "a skull over a green drop of poison", prone: "a figure fallen flat, seen from above", restrained: "a figure bound in chains and rope",
  stunned: "a face with spinning stars and a lightning jolt", unconscious: "a figure lying down with closed eyes and a dim halo", exhaustion: "a figure slumped over, sweating, with a dim lantern",
  concentrating: "a glowing third eye with rings of focus", dodging: "a figure sidestepping with motion lines", raging: "a roaring face wreathed in red fire",
  hidden: "a hooded figure half in shadow", blessed: "a golden halo of light with small stars", hasted: "a figure blurred with speed and lightning",
  slowed: "a figure sunk in thick blue treacle with a clock", cursed: "a black skull with violet flames", marked: "a red target reticle on a figure",
  shielded: "a glowing blue shield of force", flying: "a pair of spread wings", burrowing: "a claw digging through earth",
};

// Genre class tones and the word the emblem prompt uses for the setting.
const GENRE_TONE = {
  cyberpunk: "chrome, neon cyan and magenta on black", "dark-fantasy": "ash grey, dried blood red and cold silver",
  horror: "bone white, candle gold and deep shadow", mystery: "sepia, brass and fog grey",
  "post-apocalyptic": "rust, dust and radiation green", steampunk: "brass, copper, oak and steam",
};
const GENRE_WORD = {
  cyberpunk: "cyberpunk", "dark-fantasy": "dark fantasy", horror: "gothic horror", mystery: "victorian mystery",
  "post-apocalyptic": "post apocalyptic wasteland", steampunk: "steampunk",
};

const SKILL_SUBJECT = {
  acrobatics: "a figure mid backflip", "animal-handling": "an open hand calming a horse's muzzle", arcana: "a glowing arcane sigil over an open book",
  athletics: "a climbing arm gripping a ledge", deception: "a smiling theatre mask hiding a frowning one", history: "an unrolled ancient scroll with a broken seal",
  insight: "an eye within a heart", intimidation: "a clenched gauntlet casting a long shadow", investigation: "a magnifying glass over a footprint",
  medicine: "a bandaged hand and a herb sprig", nature: "an oak leaf and an acorn", perception: "a wide open eye with rays",
  performance: "a lute with a flourish of notes", persuasion: "two hands shaking over a coin", religion: "a holy symbol with a beam of light",
  "sleight-of-hand": "a hand palming a coin", stealth: "a soft boot print fading into shadow", survival: "a compass over a campfire",
};

// [id, label, subject] per glyph group.
const GLYPHS = {
  ability: [
    ["str", "Strength", "a flexed arm of iron"], ["dex", "Dexterity", "a feather balanced on a fingertip"], ["con", "Constitution", "a stout heart of stone"],
    ["int", "Intelligence", "a glowing brain with gears"], ["wis", "Wisdom", "an owl's eye"], ["cha", "Charisma", "a crowned smiling mask with a glow"],
  ],
  coin: [
    ["cp", "Copper", "a single copper coin, top down"], ["sp", "Silver", "a single silver coin, top down"], ["ep", "Electrum", "a single pale gold electrum coin, top down"],
    ["gp", "Gold", "a single gold coin, top down"], ["pp", "Platinum", "a single platinum coin, top down"], ["purse", "Purse", "a leather coin purse with a gold drawstring, coins spilling"],
  ],
  die: [
    ["d4", "d4", "a single four sided die, a pyramid, bone white with red pips"], ["d6", "d6", "a single six sided die, bone white with red pips"],
    ["d8", "d8", "a single eight sided die, bone white with red pips"], ["d10", "d10", "a single ten sided die, bone white with red pips"],
    ["d12", "d12", "a single twelve sided die, bone white with red pips"], ["d20", "d20", "a single twenty sided die, bone white with red numerals"],
    ["d100", "d100", "a pair of ten sided percentile dice, bone white with red numerals"],
  ],
  rest: [
    ["short", "Short rest", "a bedroll and a small campfire under an hourglass"], ["long", "Long rest", "a tent under a crescent moon and stars"],
    ["exhaustion", "Exhaustion", "a slumped figure leaning on a staff"], ["inspiration", "Inspiration", "a bright spark above an open hand"],
    ["death-save", "Death save", "a skull with a heartbeat line across it"], ["level-up", "Level up", "a rising star with a laurel"],
    ["hp", "Hit points", "a red heart with a soft glow"], ["temp-hp", "Temporary hit points", "a heart wrapped in a pale blue shield"],
    ["ac", "Armour class", "a kite shield with a rivet border"], ["speed", "Speed", "a winged boot"], ["initiative", "Initiative", "a drawn sword with an hourglass"],
    ["spell-slot", "Spell slot", "a glowing faceted gem in a socket"], ["xp", "Experience", "a gold star with a laurel below"],
    ["concentration-break", "Concentration broken", "a cracked third eye"], ["proficiency", "Proficiency", "a wax seal with a check mark"],
  ],
  sky: [
    ["clear", "Clear", "a bright sun in a clear sky"], ["cloudy", "Cloudy", "a sun half behind a cloud"], ["overcast", "Overcast", "a heavy grey cloud bank"],
    ["fog", "Fog", "pale fog rolling over low ground"], ["rain", "Rain", "a dark cloud with falling rain"], ["storm", "Storm", "a black cloud with lightning"],
    ["snow", "Snow", "a cloud with falling snowflakes"], ["wind", "Wind", "curling gusts of wind"], ["heat", "Heat", "a sun with shimmering heat rays"], ["cold", "Cold", "an icy snowflake with frost"],
  ],
  daypart: [
    ["night", "Night", "a crescent moon and stars"], ["dawn", "Dawn", "a sun rising over a horizon in pink"], ["morning", "Morning", "a low bright sun with birds"],
    ["day", "Day", "a high noon sun"], ["dusk", "Dusk", "a sun setting in orange"], ["evening", "Evening", "a first star over a dark horizon"],
  ],
  climate: [
    ["temperate", "Temperate", "an oak tree in a green field"], ["arid", "Arid", "a sun over sand dunes and a cactus"], ["boreal", "Boreal", "a snow laden pine"],
    ["tropical", "Tropical", "a palm and a hibiscus flower"], ["blighted", "Blighted", "a dead tree under a sickly green sky"],
  ],
  mount: [
    ["riding-horse", "Riding horse", "a horse's head in profile"], ["warhorse", "Warhorse", "an armoured horse's head in profile"], ["pony", "Pony", "a shaggy pony's head"],
    ["draft-horse", "Draft horse", "a heavy horse's head with a collar"], ["camel", "Camel", "a camel's head in profile"], ["mastiff", "Mastiff", "a mastiff's head"],
    ["elk", "Elk", "an elk's head with antlers"], ["griffon", "Griffon", "a griffon's head in profile"], ["wagon", "Wagon", "a covered wagon from the side"], ["boat", "Boat", "a small rowing boat from the side"],
  ],
  sense: [
    ["darkvision", "Darkvision", "an eye glowing in darkness"], ["blindsight", "Blindsight", "a closed eye with sound rings"], ["tremorsense", "Tremorsense", "a foot with ripples in the ground"],
    ["truesight", "Truesight", "an eye with a golden iris and rays"], ["passive-perception", "Passive perception", "a half open eye"],
  ],
  pace: [["slow", "Slow pace", "a tortoise"], ["normal", "Normal pace", "a walking boot"], ["fast", "Fast pace", "a hare"]],
  quest: [
    ["active", "Active quest", "an unrolled scroll with a red wax seal"], ["done", "Completed quest", "a scroll with a gold check mark"],
    ["failed", "Failed quest", "a torn scroll with a black cross"], ["hidden", "Hidden quest", "a rolled scroll bound with a dark ribbon"],
  ],
  attitude: [
    ["hostile", "Hostile", "a red crossed pair of blades"], ["wary", "Wary", "an amber narrowed eye"], ["neutral", "Neutral", "grey balanced scales"],
    ["friendly", "Friendly", "a green open hand"], ["allied", "Allied", "two gold hands clasped"],
  ],
};

const ITEM_KIND_HINT = {
  weapon: "a weapon, steel and wood, at a slight angle",
  armor: "a piece of armour, worn steel and leather",
  gear: "an adventurer's item, worn and practical",
  magic_item: "a magic item, glowing faintly with enchantment",
};

function readJson(rel) {
  return JSON.parse(readFileSync(path.join(ROOT, rel), "utf8"));
}

function entry(group, key, label, subject, extra = {}) {
  return {
    id: `${group}-${slugify(key)}`,
    group,
    key,
    label,
    subject,
    prompt: `${subject}, ${ICON_STYLE}`,
    ...extra,
  };
}

// A UI glyph (tab, workshop system, menu verb): the small-size style, on
// Qwen Image (scripts/glyph-set.mjs).
function glyphEntry(group, key, label, subject, extra = {}) {
  return { ...entry(group, key, label, subject, extra), prompt: `${subject}, ${GLYPH_STYLE}`, negative: GLYPH_NEGATIVE, model: "qwen" };
}

export async function buildIconList() {
  const list = [];

  for (const [school, hint] of Object.entries(SCHOOL_HINT)) {
    list.push(entry("family", `spell-${school}`, `${school} spell`, `a symbol of ${school} magic, ${hint}`));
  }

  // Weapons and armour from the SRD tables.
  register("./lib/register-alias.mjs", import.meta.url);
  const { SRD_WEAPONS } = await import("../src/lib/srd/weapons.ts");
  const { SRD_ARMOR } = await import("../src/lib/srd/armor.ts").catch(() => ({ SRD_ARMOR: [] }));
  for (const w of SRD_WEAPONS) {
    list.push(entry("item", w.name, w.name, `a ${w.name.toLowerCase()}, ${ITEM_KIND_HINT.weapon}, ${w.kind === "ranged" ? "a ranged weapon" : "a melee weapon"}`, { kind: "weapon" }));
  }
  for (const a of SRD_ARMOR || []) {
    const name = /armor|shield|mail/i.test(a.name) ? a.name : `${a.name} armor`;
    list.push(entry("item", a.name, a.name, `${name.toLowerCase()}, ${ITEM_KIND_HINT.armor}`, { kind: "armor" }));
  }

  // Adventuring gear, SRD magic items from the content pack.
  const dbPath = path.join(ROOT, "data", "content", "open5e.sqlite");
  // Named paintings ship even without a local content pack. Never render
  // a second version from a pack row when rebuilding the catalogue.
  const namedItems = readJson("src/lib/named-item-art.json");
  const namedSizes = new Map(["workshop-and-items-2026-12-30", "magic-items-2026-12-30"].flatMap(batch =>
    readJson("docs/art/" + batch + ".json").records.map(row => [row.id, row.export])
  ));
  for (const [slug, label] of Object.entries(namedItems)) {
    const { width, height } = namedSizes.get(slug);
    list.push(entry("item", slug, label, label, { kind: "magic_item", externalArt: true, width, height }));
  }
  if (existsSync(dbPath)) {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const have = new Set(list.filter((e) => e.group === "item").map((e) => e.key.toLowerCase()));
    const items = db.prepare("select slug, name, kind, category, rarity from items where document_slug = ? order by kind, name").all("wotc-srd");
    for (const it of items) {
      if (have.has(it.name.toLowerCase()) || Object.hasOwn(namedItems, it.slug)) continue;
      if (it.kind === "weapon" || it.kind === "armor") continue;
      const rarity = it.rarity && it.rarity !== "" ? `${it.rarity} rarity` : "";
      list.push(entry("item", it.slug, it.name, `${it.name.toLowerCase()}, ${ITEM_KIND_HINT[it.kind] || ITEM_KIND_HINT.gear}${rarity ? `, ${rarity}` : ""}`, { kind: it.kind, category: it.category, rarity: it.rarity }));
    }
    db.close();
  }
  for (const [kind, hint] of Object.entries(ITEM_KIND_HINT)) {
    list.push(entry("family", `item-${kind}`, `${kind.replace("_", " ")}`, `a symbol of ${hint}`));
  }

  const features = readJson("src/lib/srd/class-features.json");
  for (const classId of Object.keys(features.classes)) {
    list.push(entry("family", `class-${classId}`, classId, `the emblem of the ${classId} class, ${CLASS_TONE[classId] || "steel and gold"}`));
  }

  // Classes the content pack brings from other books (Level Up's Marshal,
  // Black Flag's Mechanist), the only class cards without an emblem (issue
  // #116).
  list.push(entry("family", "class-marshal", "marshal", "the emblem of the marshal class, a war banner over crossed longswords, steel and crimson with gold"));
  list.push(entry("family", "class-mechanist", "mechanist", "the emblem of the mechanist class, interlocking brass gears around a wrench, brass and arcane blue"));

  for (const genre of Object.keys(GENRE_TONE)) {
    const klasses = readJson(`src/lib/classes/${genre}.json`).classes;
    for (const klass of klasses) {
      const tone = GENRE_TONE[genre];
      list.push(entry("family", `class-${klass.id}`, klass.name, `the emblem of the ${klass.name.toLowerCase()}, a ${GENRE_WORD[genre]} character class, ${tone}`, { genre }));
    }
  }

  // Sheet, log and picker glyphs: skills, abilities, coins, dice, rests,
  // sky and time, mounts, senses, paces, quest and faction states, the
  // session tabs and the workshop systems. Small, so the app never falls
  // back to a Lucide outline where a painted glyph sits beside painted icons.
  const skills = readJson("src/lib/srd/skills.json").skills;
  for (const skill of skills) {
    list.push(entry("glyph", `skill-${skill.id}`, skill.name, `a symbolic icon representing the ${skill.name.toLowerCase()} skill, ${SKILL_SUBJECT[skill.id] || "a symbol of the skill"}, a wordless pictogram`));
  }
  for (const [group, table] of Object.entries(GLYPHS)) {
    for (const [id, label, subject] of table) {
      list.push(entry("glyph", `${group}-${id}`, label, `${subject}, a wordless pictogram`));
    }
  }
  // The UI chrome: session tabs, workshop systems and menu verbs, drawn to
  // be read at 16 to 28 pixels.
  for (const [group, table] of Object.entries(UI_GLYPHS)) {
    for (const [id, label, subject] of table) {
      list.push(glyphEntry("glyph", `${group}-${id}`, label, subject));
    }
  }

  // Ambience cues, for the DM's sound picker and the scene bar.
  const catalog = readFileSync(path.join(ROOT, "src/lib/ambience/catalog.ts"), "utf8");
  // Ids with an underscore (deep_forest, door_slam) are painted under the
  // hyphenated name GameIcon asks for.
  for (const m of catalog.matchAll(/id: "([a-z_-]+)",\s*layer: "([a-z]+)",\s*label: "([^"]+)"/g)) {
    const [, rawId, layer, label] = m;
    const id = rawId.replace(/_/g, "-");
    const what = layer === "sting" ? `the sound of ${label.toLowerCase()}, a single dramatic moment` : `${label.toLowerCase()}, a place or a mood`;
    list.push(entry("glyph", `cue-${id}`, label, `a symbolic icon evoking ${what}, painted in muted tones`, { layer }));
  }

  // Conditions and basic actions.
  for (const [id, subject] of Object.entries(CONDITION_SUBJECT)) {
    list.push(entry("condition", id, id, subject));
  }
  for (const [id, label, subject] of BASIC_ACTIONS) {
    list.push(entry("action", id, label, subject));
  }
  for (const { id, label, subject } of readJson("scripts/card-art-subjects.json")) {
    list.push(entry("action", id, label, subject));
  }
  for (const { id, label, subject } of readJson("scripts/natural-strike-subjects.json")) {
    list.push(entry("action", id, label, subject));
  }
  // Rectangular genre paintings are authored separately from the square
  // ComfyUI icons. Keep them in the catalogue so rebuilding the index keeps them.
  for (const { id, label, subject, genre } of readJson("scripts/genre-action-subjects.json")) {
    list.push(entry("action", id, label, subject, { genre, externalArt: true }));
  }

  // Named setting equipment is authored in both card and inventory sizes.
  // Replace the table's square entry as well, so a rebuild keeps the painting.
  for (const { id, cardId, label, subject, kind, genre } of readJson("scripts/genre-equipment-subjects.json")) {
    const item = entry("item", id, label, subject, { kind, genre, externalArt: true, width: 256, height: 256 });
    const existing = list.findIndex((icon) => icon.id === item.id);
    if (existing >= 0) list[existing] = item;
    else list.push(item);
    list.push(entry("action", cardId, label, subject, { genre, externalArt: true, width: 256, height: 128 }));
  }

  // Shared gear has separate genre exports so the fantasy set stays intact.
  for (const { id, cardId, label, subject, kind, genre } of [
    ...readJson("scripts/shared-genre-equipment-subjects.json"),
    ...readJson("scripts/extended-genre-equipment-subjects.json"),
  ]) {
    list.push(entry("item", id, label, subject, { kind, genre, externalArt: true, width: 256, height: 256 }));
    list.push(entry("action", cardId, label, subject, { genre, externalArt: true, width: 256, height: 128 }));
  }

  // Approved circular exports are independent of both item hover art and
  // rectangular action cards; generator runs must preserve them.
  for (const { id, label } of ["inventory-2026-11-16", "core-equipment-2026-11-18"].flatMap(name => readJson(`docs/art/${name}.json`).records)) {
    list.push(entry("inventory", id, label, label, { externalArt: true, width: 256, height: 256 }));
  }

  // Damage types, for the log and the delivery table's chips.
  for (const [type, subject] of Object.entries({
    fire: "a flame", cold: "a snowflake of ice", lightning: "a lightning bolt", acid: "a dripping green drop", poison: "a skull and a green vial",
    necrotic: "a withered black hand", radiant: "a blazing sun", force: "a violet arcane burst", psychic: "a glowing brain with rings",
    thunder: "a shockwave ring", bludgeoning: "a heavy mace head", piercing: "an arrowhead", slashing: "a curved blade",
  })) {
    list.push(entry("family", `damage-${type}`, `${type} damage`, `a symbol of ${type} damage, ${subject}`));
  }

  // Icons the model kept writing words into get a picture description that
  // never mentions their name (scripts/icon-subjects.json).
  const overrides = existsSync(path.join(ROOT, "scripts/icon-subjects.json")) ? readJson("scripts/icon-subjects.json").subjects : {};
  for (const e of list) {
    if (overrides[e.id]) {
      // Keep the category's look: the school colour for a spell, the class or
      // setting palette for a feature, the kind's palette for an option.
      const tone =
        e.group === "spell" ? `a magical spell effect ${SCHOOL_HINT[e.school] || ""}`
        : e.group === "feature" ? CLASS_TONE[e.classId] || GENRE_TONE[e.genre] || "steel and gold"
        : e.group === "feat" ? "a heroic talent, warm gold and steel tones"
        : e.group === "option" ? { maneuver: CLASS_TONE.fighter, invocation: CLASS_TONE.warlock, metamagic: CLASS_TONE.sorcerer }[e.kind] || "steel and gold"
        : e.group === "item" ? ITEM_KIND_HINT[e.kind] || ITEM_KIND_HINT.gear
        : "";
      e.subject = overrides[e.id];
      e.prompt = `a symbolic icon of ${overrides[e.id]}${tone ? `, ${tone}` : ""}, a wordless pictogram, ${ICON_STYLE}`;
    }
  }

  // The legacy paths that now draw a circular painting (src/lib/icons.ts
  // sends them to icons/inventory) keep no file of their own: a copy there
  // shipped the same bytes twice in every app, and a generator rebuild must
  // not paint the superseded artwork back.
  const replaced = new Set(Object.keys(readJson("src/lib/legacy-inventory-art.json")).map(key => key.replace("/", "-")));
  for (let at = list.length - 1; at >= 0; at -= 1) if (replaced.has(list[at].id)) list.splice(at, 1);

  // The same key can occur in several groups (for example item-gear).
  // Only the fully qualified ids with authored art bypass the generator.
  const identities = readJson("docs/art/identity-icons/prompts.json");
  const ids = new Set();
  for (const e of list) {
    const subject = identities.subjects[e.id];
    if (subject) {
      e.subject = subject;
      e.prompt = identities.style + subject;
      e.externalArt = true;
      e.width = e.height = 128;
    }
    if (ids.has(e.id)) throw new Error(`duplicate icon id ${e.id}`);
    ids.add(e.id);
  }
  return list;
}
