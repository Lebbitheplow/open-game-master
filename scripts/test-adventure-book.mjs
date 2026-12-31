// The adventure book: a workshop read out in story order, set as a PDF in
// the book's own typefaces, and read back the way the PDF importer reads a
// published adventure. Pure and offline: the bundle is a fixture, the
// pictures are drawn here, the fonts are the ones the browser fetches.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { PDFDocument } from "pdf-lib";
import { crc32, deflateSync } from "node:zlib";

register("./lib/register-alias.mjs", import.meta.url);

const { adventureBookOf, readingOrder, tableOf, pregenOf } = await import("../src/lib/book/book-logic.ts");
const { completeBook } = await import("../src/lib/book/book-model.ts");
const { collectionBook } = await import("../src/lib/book/book-collection-logic.ts");
const { draftedProvenance, importedProvenance } = await import("../src/lib/provenance/provenance-logic.ts");
const { entryOf, groupedEntries } = await import("../src/lib/book/book-entry-logic.ts");
const { statBlockOf, averageOf, crLabel } = await import("../src/lib/book/book-statblock-logic.ts");
const { breakLines, proseBlocks, splitByCoverage } = await import("../src/lib/book/book-type.ts");
const { buildAdventureBookPdf } = await import("../src/lib/book/book-pdf.ts");
const { workshopBundleSchema, WORKSHOP_BUNDLE_KIND, WORKSHOP_BUNDLE_VERSION } = await import("../src/lib/workshop/bundle-schema.ts");
const { readPdfInNode } = await import("./lib/pdf-read-node.mjs");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

// A picture: a soft gradient, as PNG and as the data URL a bundle carries.
function png(width, height, tint) {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * (width * 3 + 1) + 1 + x * 3;
      rows[at] = Math.round(tint[0] * (0.5 + x / width / 2));
      rows[at + 1] = Math.round(tint[1] * (0.5 + y / height / 2));
      rows[at + 2] = tint[2];
    }
  }
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const bytes = new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]));
  return { bytes, url: `data:image/png;base64,${Buffer.from(bytes).toString("base64")}` };
}

const cover = png(300, 400, [120, 60, 30]);
const map = png(480, 320, [40, 90, 60]);
const face = png(120, 120, [150, 110, 80]);

const card = (kind, title, body, extra = {}) => ({ kind, title, body, edges: [], routes: [], links: {}, x: 0, y: 0, ...extra });

const bundle = workshopBundleSchema.parse({
  kind: WORKSHOP_BUNDLE_KIND,
  version: WORKSHOP_BUNDLE_VERSION,
  manifest: { name: "The Lantern Under Saltmere", blurb: "A drowned shrine, a missing lamplighter and the thing that keeps the light.", version: "1.0.0", author: "A. Writer", homepage: "", inspiredBy: "Original work", rightsHolder: "" },
  genre: "high_fantasy",
  theme: "",
  premise: "Every night for forty years the lamp on Saltmere's sea wall has been lit. Three nights ago it went dark.",
  targetParty: { size: 4, level: 3 },
  houseRulesText: "",
  variantRules: {},
  lore: [
    { category: "history", title: "The Lamplighters' Oath", body: "Whoever keeps the lamp swears to **never** let it fail.", tags: [], visibility: "party", pinned: false, image: map.url, style: "parchment" },
    { category: "other", title: "What the drowned want", body: "The light keeps them asleep.", tags: [], visibility: "dm", pinned: false, image: "", style: "plain" },
  ],
  locations: [{ name: "The Sea Wall", layoutDescription: "A crumbling wall of black stone, slick with spray.", connections: ["Saltmere"], map: 0, ambience: null, partOf: null }],
  npcs: [
    { name: "Wenna Hale", attitude: "friendly", trait: "Talks to the gulls.", location: "Saltmere", role: "the old lamplighter", gender: "Female", race: "human", aliases: [], personality: "Stubborn, warm", goals: "Find her apprentice", relations: "", portrait: face.url, statBlock: "" },
    { name: "The Pale Keeper", attitude: "hostile", trait: "Wears the apprentice's coat.", location: "", role: "the drowned thing", gender: "", race: "", aliases: [], personality: "", goals: "Put the light out for good", relations: "", portrait: "", statBlock: "Pale Keeper" },
  ],
  encounters: [{ name: "Drowned on the stair", enemies: [{ monster: "Drowned One", count: 3 }], battlefield: "Narrow wet steps; the sea below.", notes: "They try to drag a lit torch into the water.", map: { map: 0 } }],
  tables: [{ name: "What washes up", entries: [{ min: 1, max: 2, text: "A lamp glass, cracked" }, { min: 3, max: 4, text: "A boot with a foot in it" }, { min: 5, max: 6, text: "Nothing, and the gulls go quiet" }], noReplacement: false }],
  maps: [{ name: "The Stair", notes: "Each square is 5 feet.", tags: [], width: 10, height: 8, terrain: "", ambient: "night", theme: "field", lights: [], seed: 1, backdrop: map.url }],
  storyboard: [
    card("backstory", "The oath", "Forty years ago the first keeper made a bargain."),
    card("hook", "A dark lamp", "Wenna begs the party to relight the lamp.", { edges: [2], links: { npc: 0 } }),
    card("event", "Up the sea wall", "The climb is slick.", { edges: [3, 4], routes: [{ to: 3, kind: "choice", label: "they take the stair" }, { to: 4, kind: "choice", label: "they climb the rocks" }], links: { location: 0 } }),
    card("encounter", "The drowned stair", "Grey hands rise from the water.", { edges: [5], links: { encounter: 0 } }),
    card("event", "The rocks", "A longer way round.", { edges: [5] }),
    card("npc_moment", "The Pale Keeper", "It is waiting by the lamp.", { links: { npc: 1 } }),
    card("secret", "The apprentice lives", "He is asleep in the lamp room, dreaming the drowned awake."),
  ],
  monsters: [],
  homebrew: [{ kind: "item", name: "Keeper's Lamp", data: { desc: "While lit, undead within 30 feet have disadvantage on attack rolls.", rarity: "uncommon" } }],
  pregens: [{ name: "Tamsin", level: 3, role: "pc", sheet: createSheetSchema.parse({
    name: "Tamsin",
    race: "halfling",
    class: "rogue",
    level: 3,
    abilities: { str: 8, dex: 17, con: 12, int: 13, wis: 10, cha: 14 },
    maxHp: 21,
    ac: 14,
    speed: 25,
    hitDice: { die: "d8", total: 3, spent: 0 },
    proficiencies: { saves: ["dex", "int"], skills: ["stealth", "sleight-of-hand"], languages: ["common"], tools: [], armor: ["light armor"], weapons: ["simple weapons"] },
    equipment: [{ name: "Shortsword", qty: 1 }, { name: "Dagger", qty: 2 }],
    features: [{ name: "Sneak Attack", source: "class", level: 1 }],
  }) }],
});

const baseStats = {
  ac: 12,
  maxHp: 22,
  dexMod: 1,
  speed: "20 ft., swim 30 ft.",
  attacks: [{ name: "Grasp", toHit: 4, damage: "1d6+2", type: "bludgeoning", mode: "melee", reach: 5 }],
  traits: ["Waterlogged: The drowned one has resistance to fire damage.", "Reaction: Drag Under. When a creature within 5 feet misses it, it pulls that creature 5 feet toward the water."],
  resist: "fire",
  immune: "poison",
  vulnerable: "",
  conditionImmune: "poisoned",
  cr: 1,
  xp: 200,
  size: "Medium",
  type: "undead",
  alignment: "neutral evil",
  abilities: { str: 14, dex: 12, con: 15, int: 4, wis: 8, cha: 5 },
  senses: { darkvision: 60, passivePerception: 9 },
};
const drowned = statBlockOf("Drowned One", baseStats);
const keeper = statBlockOf("Pale Keeper", {
  ac: 14,
  maxHp: 52,
  dexMod: 2,
  speed: "30 ft.",
  attacks: [],
  traits: [],
  resist: "",
  immune: "",
  vulnerable: "",
  conditionImmune: "",
  cr: 3,
  xp: 700,
  printed: {
    traits: [{ name: "Light Hunger", desc: "The keeper knows where every lit flame within a mile is.", engine: "text" }],
    actions: [{ name: "Chill Touch", desc: "Melee Spell Attack: +5 to hit, reach 5 ft., one target. Hit: 13 (3d8) cold damage.", engine: "runs" }],
    reactions: [],
    legendary: [],
  },
}, { hitDice: "8d8+16" });
const creatures = { "drowned one": { name: "Drowned One", xp: 200, cr: 1 }, "pale keeper": { name: "Pale Keeper", xp: 700, cr: 3 } };
const book = adventureBookOf(bundle, {
  cover: cover.url,
  creatures: [drowned, keeper],
  creatureOf: (ref) => creatures[ref.toLowerCase()] ?? null,
  pregenPortraits: [face.url],
});

await test("scenes read in the order the arrows run, and two routes meet after both", () => {
  assert.deepEqual(book.scenes.map((scene) => scene.title), ["Up the sea wall", "The drowned stair", "The rocks", "The Pale Keeper", "The apprentice lives"]);
  assert.deepEqual(book.scenes.map((scene) => scene.number), [1, 2, 3, 4, 5]);
  assert.deepEqual(book.background.map((scene) => scene.title), ["The oath"]);
  assert.deepEqual(book.hooks.map((scene) => scene.title), ["A dark lamp"]);
  assert.deepEqual(book.hooks[0].leads, [{ kind: "then", label: "", to: 1, title: "Up the sea wall" }]);
  assert.deepEqual(book.scenes[0].leads.map((lead) => [lead.kind, lead.label, lead.to]), [["choice", "they take the stair", 2], ["choice", "they climb the rocks", 3]]);
});

await test("a loop is broken at its earliest card, and nothing is lost", () => {
  const loop = [card("event", "A", "", { edges: [1] }), card("event", "B", "", { edges: [2] }), card("event", "C", "", { edges: [0] })];
  assert.deepEqual(readingOrder(loop), [0, 1, 2]);
});

await test("a place is told where the story first stands in it; a fight carries its roster and difficulty", () => {
  const climb = book.scenes[0];
  assert.equal(climb.place?.name, "The Sea Wall");
  assert.equal(climb.place?.map, map.url, "the place's map is shown the first time");
  const stair = book.scenes[1];
  assert.deepEqual(stair.fight?.roster, [{ name: "Drowned One", count: 3 }]);
  assert.equal(stair.fight?.xp, 600);
  assert.equal(stair.fight?.difficulty, "hard", "1,200 adjusted XP against a hard threshold of 900 for four level 3 characters");
  assert.equal(stair.fight?.map, "", "the same map is not printed twice in the chapters");
  assert.deepEqual(book.places, [], "every place was told in a scene");
  assert.deepEqual(book.fights, [], "every fight was told in a scene");
  assert.equal(book.cast[1].statBlock, "Pale Keeper");
  assert.equal(book.handouts.length, 1);
  assert.equal(book.gmLore.length, 1);
  assert.deepEqual(book.maps.map((entry) => entry.name), ["The Stair"]);
});

await test("tables, shelf entries and pregens read as a book prints them", () => {
  assert.deepEqual(tableOf("t", [{ min: 1, max: 3, text: "a" }, { min: 4, max: 6, text: "b", ref: { name: "Goblin" } }]), { name: "t", die: "d6", rows: [{ range: "1–3", text: "a" }, { range: "4–6", text: "Goblin" }] });
  assert.equal(book.tables[0].die, "d6");
  assert.deepEqual(book.entries, [{ name: "Keeper's Lamp", kind: "item", line: "Adventuring gear, uncommon", lines: [], text: "While lit, undead within 30 feet have disadvantage on attack rolls.", parts: [], after: "", higher: "", credit: [] }]);
  const tamsin = pregenOf(bundle.pregens[0], "");
  assert.equal(tamsin.summary, "Level 3 Halfling Rogue");
  assert.equal(tamsin.skills, "Stealth, Sleight Of Hand");
  assert.equal(tamsin.equipment, "Shortsword, Dagger ×2");
  assert.equal(tamsin.abilities[1].mod, "+3");
});

const lineOf = (entry, label) => entry.lines.find((row) => row.label === label)?.text ?? "";

await test("every kind of homebrew prints its own rules, not only its description", () => {
  const spell = entryOf({ kind: "spell", name: "Lamp Oil", data: { level: 2, school: "evocation", casting_time: "1 action", range: "60 feet", components: "V, S, M", material: "a drop of oil", duration: "1 minute", concentration: true, desc: "Oil burns.", higher_level: "One more square." } });
  assert.equal(spell.line, "2nd-level evocation");
  assert.equal(lineOf(spell, "Range:"), "60 feet");
  assert.equal(lineOf(spell, "Components:"), "V, S, M (a drop of oil)");
  assert.equal(lineOf(spell, "Duration:"), "Concentration, up to 1 minute");
  assert.equal(spell.higher, "One more square.");

  const sword = entryOf({ kind: "item", name: "Tide Blade", data: { itemKind: "weapon", rarity: "rare", requiresAttunement: true, weapon: { damage: "1d8 slashing", properties: ["versatile (1d10)"], kind: "melee" }, weaponRiders: { bonus: 1 }, desc: "" } });
  assert.equal(sword.line, "Weapon, rare (requires attunement)", "attunement as the workshop saves it");
  assert.equal(lineOf(sword, "Damage:"), "1d8 + 1 slashing");

  const klass = entryOf({ kind: "class", name: "Lampwright", data: { desc: "", hitDie: 8, saves: ["dex", "int"], skillChoices: { count: 2, from: ["arcana", "sleight_of_hand"] }, armor: ["light"], weapons: ["simple"], tools: [], casterType: "half", spellAbility: "int", spellListFrom: "wizard", subclassLevel: 3, levels: { 3: [{ n: "Glass Eye", d: "You see in the dark." }], 1: [{ n: "Wick", d: "You carry a flame." }] } } });
  assert.deepEqual(klass.parts.map((part) => [part.level, part.name]), [[1, "Wick"], [3, "Glass Eye"]], "a class with no description is its features, by level");
  assert.equal(lineOf(klass, "Hit Die:"), "d8");
  assert.equal(lineOf(klass, "Skills:"), "Choose 2 from Arcana, Sleight of hand");

  const path = entryOf({ kind: "archetype", name: "Order of Salt", data: { desc: "Salt.", classSlug: "homebrew:@class:Lampwright", levels: { 3: [{ n: "Brine", d: "It stings." }] }, spells: { 3: ["Fog Cloud", "Shield"] } } });
  assert.equal(path.line, "Lampwright", "a subclass says whose it is");
  assert.deepEqual(path.lines, [{ label: "Spells at level {level}:", level: 3, text: "Fog Cloud, Shield" }]);

  const species = entryOf({ kind: "race", name: "Tidefolk", data: { desc: "", traits: "***Gills.*** You breathe water.", size: "Medium", speed: { walk: 30, swim: 30 }, languages: ["Common"], bonusLanguages: 1, vision: "Darkvision 60 ft.", asi: [{ attributes: ["Constitution"], value: 2 }], asiChoice: { count: 1, amount: 1 } } });
  assert.equal(lineOf(species, "Ability Scores:"), "Constitution +2; +1 to one ability of your choice");
  assert.equal(lineOf(species, "Speed:"), "30 ft., swim 30 ft.");
  assert.match(species.after, /Gills/, "a species with no description prints its traits");

  const background = entryOf({ kind: "background", name: "Wrecker", data: { desc: "You lit false lamps.", skill_proficiencies: "Deception", tool_proficiencies: "", languages: "", equipment: "A lamp", feature: "False Light", feature_desc: "Ships trust you." } });
  assert.deepEqual(background.parts, [{ name: "False Light", text: "Ships trust you." }]);

  const pool = entryOf({ kind: "option_pool", name: "Lamp Tricks", data: { desc: "", noun: "trick", options: [{ id: "a", name: "Flare", d: "It blinds.", req: { level: 5 } }] } });
  assert.deepEqual(pool.parts, [{ name: "Flare", text: "It blinds.", level: 5 }]);

  const trap = entryOf({ kind: "hazard", name: "Oil Slick", data: { desc: "", hazardKind: "trap", trap: { kind: "mechanical", trigger: "Stepping on the plate", spot: { dc: 13, skill: "perception" }, disarm: { dc: 12, how: "wedge the plate" }, summary: "DC 13 Dexterity save or fall prone." } } });
  assert.equal(trap.line, "Trap, mechanical");
  assert.equal(lineOf(trap, "To notice:"), "DC 13 Perception");
  assert.equal(lineOf(trap, "In play:"), "DC 13 Dexterity save or fall prone.");

  const rune = entryOf({ kind: "enhancement", name: "Salt Rune", data: { desc: "", noun: "rune", appliesTo: ["melee", "shield"] } });
  assert.equal(lineOf(rune, "Goes on:"), "a melee weapon, a shield");
  const tongue = entryOf({ kind: "language", name: "Gullspeech", data: { desc: "", speakers: "gulls", sound: "all vowels", dictionary: "kee: fish" } });
  assert.equal(lineOf(tongue, "Spoken by:"), "gulls");
  assert.deepEqual(tongue.parts, [{ name: "Dictionary", text: "kee: fish", own: true }]);
  assert.deepEqual(groupedEntries([trap, spell, klass]).map((group) => group.title), ["Classes", "Spells", "Hazards"], "kinds in a rulebook's order");
});

// The parts of a workshop a bundle carries beside its plain rows.
const squares = ".".repeat(80);
const world = {
  doc: {
    entries: {
      "location:#0": { article: "The wall was built by a drowned king, one stone a night.", hiddenTruth: "The king is still inside it." },
      "npc:#0": { article: "", hiddenTruth: "She put the lamp out herself." },
    },
    secrets: [
      { id: "sec_lamp", title: "The lamp is hungry", notes: "It has been burning names." },
      { id: "sec_card", title: "The apprentice lives", notes: "On its card." },
    ],
  },
  images: {},
  entryImages: { "location:#0": map.url },
};
const rich = workshopBundleSchema.parse({
  ...bundle,
  factions: [{ name: "The Lamplighters", blurb: "They keep the light.", goal: "Keep it lit", attitude: "friendly", members: ["Wenna Hale"] }],
  npcs: bundle.npcs.map((npc, index) => (index === 0 ? { ...npc, personality: JSON.stringify({ drive: 2, diligence: 0, boldness: -1, warmth: 1, empathy: 0, composure: 0 }), goals: JSON.stringify({ ambition: "Die in her own bed", session: { text: "Find her apprentice", progress: 1, target: 3 } }), relations: JSON.stringify([{ npcName: "The Pale Keeper", score: -3 }]) } : npc)),
  maps: [...bundle.maps, { name: "The Lamp Room", notes: "", tags: [], width: 10, height: 8, terrain: squares, ambient: "dim", theme: "dungeon", lights: [], seed: 4, backdrop: "" }],
  overworld: { seed: 3, width: 20, height: 10, terrain: "p".repeat(200), notes: "The coast.", anchors: [{ location: 0, x: 4, y: 5 }] },
  realms: [{ ref: "", name: "Saltmere Coast" }, { ref: "isles", name: "The Isles", map: { seed: 9, width: 10, height: 10, terrain: "w".repeat(100) } }],
  storyboard: bundle.storyboard.map((entry) => (entry.kind === "secret" ? { ...entry, links: { secret: "sec_card" } } : entry)),
  clues: [
    { revelation: 6, text: "Snoring behind the lamp room door", target: { kind: "location", index: 0, name: "" } },
    { revelation: null, text: "A receipt for forty barrels of oil", target: { kind: "item", index: null, name: "A soaked ledger" } },
  ],
  clocks: [{ name: "The tide", segments: 6, filled: 2, attach: { kind: "faction", index: 0 }, fills: "The lower town floods.", pace: "day" }],
});
const richBook = adventureBookOf({ ...rich, world }, { cover: "", creatures: [], creatureOf: () => null, pregenPortraits: [], mapSeedKeys: ["", "map-42"] });

await test("clues, clocks, drawn maps, every land's map and what WorldForge keeps are all in the book", () => {
  const secret = richBook.scenes.find((scene) => scene.kind === "secret");
  assert.deepEqual(secret.clues, [{ text: "Snoring behind the lamp room door", where: "The Sea Wall" }]);
  assert.deepEqual(richBook.clues, [{ text: "A receipt for forty barrels of oil", where: "A soaked ledger" }]);
  assert.deepEqual(richBook.clocks, [{ name: "The tide", segments: 6, filled: 2, fills: "The lower town floods.", pace: "day", about: "The Lamplighters" }]);
  assert.deepEqual(richBook.maps.map((entry) => entry.name), ["The Stair", "The Lamp Room", "Saltmere Coast", "The Isles"]);
  const room = richBook.drawn[richBook.maps[1].image];
  assert.equal(room.kind, "battle");
  assert.equal(room.seedKey, "map-42", "dressed as its author sees it");
  assert.deepEqual(richBook.drawn[richBook.maps[2].image].places, [{ id: "0", name: "The Sea Wall", x: 4, y: 5, partOf: "", connections: ["Saltmere"] }]);
  const wall = richBook.scenes.find((scene) => scene.place)?.place;
  assert.match(wall.description, /slick with spray[^]*drowned king/, "a place's arrival text, then its full account");
  assert.equal(wall.truth, "The king is still inside it.");
  assert.equal(wall.picture, map.url);
  assert.equal(richBook.cast[0].truth, "She put the lamp out herself.");
  assert.deepEqual(richBook.gmLore.map((entry) => entry.title), ["What the drowned want", "The lamp is hungry"], "a secret no card uses is read with the GM's lore, and one a card uses is not told twice");
});

await test("a person's stored personality, goals and ties read as words, never as their JSON", () => {
  const [wenna, keeperOfIt] = richBook.cast;
  assert.equal(wenna.goals, "Die in her own bed; Find her apprentice");
  assert.equal(wenna.relations, "The Pale Keeper (sworn enemy)");
  assert.match(wenna.personality, /^very \w+, \w+, \w+$/);
  assert.equal(keeperOfIt.goals, "Put the light out for good", "plain words stay as written");
});

await test("a stat block written out from the compact lines, and one kept in its book's words", () => {
  assert.equal(drowned.subtitle, "Medium undead, neutral evil");
  assert.deepEqual(drowned.sections.map((section) => section.title), ["", "Actions", "Reactions"]);
  assert.equal(drowned.sections[1].entries[0].text, "Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6+2) bludgeoning damage.");
  assert.deepEqual(drowned.sections[2].entries[0].name, "Drag Under");
  assert.ok(drowned.details.some((detail) => detail.label === "Challenge" && detail.text === "1 (200 XP)"));
  assert.ok(drowned.details.some((detail) => detail.label === "Senses" && detail.text === "darkvision 60 ft., passive Perception 9"));
  assert.equal(keeper.hp, "52 (8d8+16)");
  assert.deepEqual(keeper.sections.map((section) => section.title), ["", "Actions"]);
  assert.equal(averageOf("2d6+3"), 10);
  assert.equal(crLabel(0.25), "1/4");
});

await test("lines break at spaces, Chinese breaks anywhere, and each character finds a face", () => {
  const faces = {
    serif: { widthOf: (text, size) => text.length * size * 0.5, covers: (cp) => cp < 0x2e80 },
    bold: { widthOf: (text, size) => text.length * size * 0.55, covers: (cp) => cp < 0x2e80 },
    italic: { widthOf: (text, size) => text.length * size * 0.5, covers: (cp) => cp < 0x2e80 },
    display: { widthOf: (text, size) => text.length * size * 0.6, covers: (cp) => cp < 0x400 },
    displayBold: { widthOf: (text, size) => text.length * size * 0.6, covers: (cp) => cp < 0x400 },
    cjk: { widthOf: (text, size) => text.length * size, covers: (cp) => cp >= 0x2e80 },
  };
  const span = (text, font = "serif") => ({ text, font, size: 10, color: [0, 0, 0] });
  const lines = breakLines(faces, [span("one two three four five six")], { width: 60, align: "justify" });
  assert.deepEqual(lines.map((line) => line.pieces.map((piece) => piece.text).join(" ")), ["one two", "three four", "five six"]);
  assert.equal(lines[1].width, 60, "a justified line fills the column");
  assert.equal(lines[0].width, 35, "a line that would open gaps wider than three spaces is set ragged");
  const chinese = breakLines(faces, [span("灯塔熄灭了三个夜晚")], { width: 40 });
  assert.equal(chinese.length, 3);
  assert.deepEqual(splitByCoverage(faces, span("Свет", "display")).map((part) => part.font), ["bold"], "the capitals have no Cyrillic, the serif does");
  assert.deepEqual(splitByCoverage(faces, span("Lamp 灯", "display")).map((part) => [part.font, part.text]), [["display", "Lamp "], ["cjk", "灯"]]);
  assert.deepEqual(proseBlocks("Intro **bold** here\n- one\n2. two\n# Head").map((block) => [block.kind, block.bullet]), [["p", ""], ["li", "•"], ["li", "2."], ["h", ""]]);
});

await test("a fallback face sets what the book's faces lack, Thai breaks between words, and right-to-left words read right to left", () => {
  const latin = (cp) => cp < 0x2e80 && !(cp >= 0x0590 && cp <= 0x0e7f);
  const faces = {
    serif: { widthOf: (text, size) => [...text].length * size * 0.5, covers: latin },
    bold: { widthOf: (text, size) => [...text].length * size * 0.55, covers: latin },
    italic: { widthOf: (text, size) => [...text].length * size * 0.5, covers: latin },
    display: { widthOf: (text, size) => [...text].length * size * 0.6, covers: (cp) => cp < 0x400 },
    displayBold: { widthOf: (text, size) => [...text].length * size * 0.6, covers: (cp) => cp < 0x400 },
    fallback1: { widthOf: (text, size) => [...text].length * size * 0.5, covers: (cp) => (cp >= 0x0590 && cp <= 0x0e7f) || cp >= 0x2e80 },
    cjk: { widthOf: (text, size) => [...text].length * size, covers: () => true },
  };
  const span = (text, font = "serif") => ({ text, font, size: 10, color: [0, 0, 0] });
  assert.deepEqual(splitByCoverage(faces, span("Lamp 灯", "display")).map((part) => [part.font, part.text]), [["display", "Lamp "], ["fallback1", "灯"]], "a real face before the browser's picture of the words, Latin kept in the book's face");
  const thai = "ผู้ใหญ่กำลังเดินทางไปที่นี่";
  const lines = breakLines(faces, [span(thai)], { width: 40 });
  assert.ok(lines.length > 1);
  assert.equal(lines.map((line) => line.pieces.map((piece) => piece.text).join("")).join(""), thai);
  assert.ok(lines.every((line) => !/^[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/u.test(line.pieces[0].text)), "no line starts with a vowel or tone mark torn from its letter");
  assert.ok(lines.every((line) => ["ผู้ใหญ่", "กำลัง", "เดิน", "ทาง", "ไป", "ที่", "นี่"].some((word) => line.pieces[0].text.startsWith(word))), "each line starts on a word");
  const hebrew = breakLines(faces, [span("Mira: שלום עולם.")], { width: 400, align: "justify" });
  assert.deepEqual(hebrew[0].pieces.map((piece) => piece.text), ["Mira: .", "עולם", "שלום"], "the Hebrew words turn round, the full stop lands at their left");
});

const font = (name) => new Uint8Array(readFileSync(new URL(`../public/assets/fonts/book/${name}.ttf`, import.meta.url)));
const fonts = { serif: font("book-serif"), bold: font("book-serif-bold"), italic: font("book-serif-italic"), display: font("book-display"), displayBold: font("book-display-bold") };
const images = new Map([cover, map, face].map((picture) => [picture.url, { bytes: picture.bytes, format: "png" }]));
const t = (key, vars = {}) => key.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? `{${name}}`));

const bytes = await buildAdventureBookPdf(book, { fonts, images, t, locale: "en", pageSize: "letter" });
if (process.env.BOOK_OUT) writeFileSync(process.env.BOOK_OUT, bytes);

await test("the book is a real PDF with its title, author and pages", async () => {
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getTitle(), "The Lantern Under Saltmere");
  assert.equal(doc.getAuthor(), "A. Writer");
  assert.ok(doc.getPageCount() >= 9, `pages: ${doc.getPageCount()}`);
  const [width, height] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];
  assert.deepEqual([width, height], [612, 792]);
});

await test("the PDF importer reads the book back: scenes, creatures and the page numbers between them", async () => {
  const read = await readPdfInNode(bytes);
  const text = read.pages.map((page) => page.runs.map((run) => run.s).join(" ")).join("\n");
  assert.ok(read.pages.some((page) => page.boxes.length), "the shaded boxes read as boxes, as a published book's sidebars do");
  assert.ok(read.pages.some((page) => page.pictures.length), "the pictures read as pictures");
  const cover = read.pages[0].runs.map((run) => run.s).join(" ");
  assert.match(cover, /Made with Open Game Master/, "the cover carries the maker's mark");
  for (const words of ["The Lantern Under Saltmere", "Contents", "Introduction", "Up the sea wall", "The drowned stair", "Drowned One", "Armor Class", "Wenna Hale", "Keeper's Lamp", "Tamsin", "System Reference Document 5.1", "What washes up"]) {
    assert.ok(text.includes(words), `the book says "${words}"`);
  }
  assert.ok(/If they take the stair: 2\. The drowned stair \(page \d+\)/.test(text.replace(/\s+/g, " ")), "a choice names its scene and page");
  assert.doesNotMatch(text, /undefined|NaN|\{\w+\}/);
});

const lines = [
  ["spell", "Lamp Oil", { level: 2, school: "evocation", casting_time: "1 action", range: "60 feet", components: "V, S", duration: "1 minute", desc: "Oil burns.", higher_level: "One more square." }],
  ["class", "Lampwright", { desc: "", hitDie: 8, saves: ["dex", "int"], armor: ["light"], weapons: ["simple"], levels: { 1: [{ n: "Wick", d: "You carry a flame." }] } }],
  ["race", "Tidefolk", { desc: "", traits: "***Gills.*** You breathe water.", size: "Medium", speed: { walk: 30 }, languages: "Common" }],
  ["hazard", "Oil Slick", { desc: "", hazardKind: "trap", trap: { kind: "mechanical", trigger: "A plate", summary: "Save or fall." } }],
].map(([kind, name, data]) => entryOf({ kind, name, data }));
const paintedImages = new Map([...images, ...Object.keys(richBook.drawn).map((token) => [token, { bytes: map.bytes, format: "png" }])]);
const wordsOf = async (pdf) => (await readPdfInNode(pdf)).pages.map((page) => page.runs.map((run) => run.s).join(" ")).join("\n").replace(/\s+/g, " ");

await test("the printed book holds all of it, with a painted map in its place", async () => {
  const pdf = await buildAdventureBookPdf({ ...richBook, entries: lines }, { fonts, images: paintedImages, t, locale: "en", pageSize: "letter" });
  if (process.env.BOOK_OUT) writeFileSync(process.env.BOOK_OUT.replace(/\.pdf$/, "-rich.pdf"), pdf);
  const text = await wordsOf(pdf);
  for (const words of ["Clues that lead here:", "Snoring behind the lamp room door", "More Clues", "Progress Clocks", "When it fills: The lower town floods.", "The truth, for the GM: The king is still inside it.", "The Lamp Room", "The Isles", "Species", "Classes", "Wick (Level 1).", "Gills. You breathe water.", "Casting Time: 1 action", "At Higher Levels. One more square.", "In play: Save or fall."]) {
    assert.ok(text.includes(words), `the book says "${words}"`);
  }
  assert.doesNotMatch(text, /\*/, "no stray marks from the SRD's bold italic");
  assert.doesNotMatch(text, /undefined|NaN|\{\w+\}|"drive"|\{"/);
});

await test("a homebrew collection is its cover, contents, entries and credits, with no story around them", async () => {
  const shelf = [
    { id: "s", kind: "spell", name: "Lamp Oil", data: { level: 2, school: "evocation", desc: "Oil burns." } },
    { id: "b", kind: "spell", name: "Borrowed Spark", data: { level: 1, desc: "A spark.", provenance: importedProvenance({ format: "pasted text" }) } },
    { id: "m", kind: "monster", name: "Oil Hound", data: { desc: "It drinks lamps dry.", provenance: draftedProvenance() }, monster: { name: "Oil Hound", stats: baseStats, extraDamagePerRound: 0 } },
  ];
  const made = collectionBook(shelf, { title: "Salt and Oil", author: "A. Writer" });
  assert.deepEqual(made.entries.map((entry) => entry.name), ["Lamp Oil"], "an entry with no known licence stays out");
  const pdf = await buildAdventureBookPdf(made, { fonts, images: new Map(), t, locale: "en", pageSize: "letter" });
  if (process.env.BOOK_OUT) writeFileSync(process.env.BOOK_OUT.replace(/\.pdf$/, "-collection.pdf"), pdf);
  const text = await wordsOf(pdf);
  for (const words of ["Salt and Oil", "A homebrew collection", "Oil Hound", "It drinks lamps dry.", "Parts of this entry were drafted by an AI model.", "Lamp Oil", "This collection is community-created content", "System Reference Document 5.1"]) assert.ok(text.includes(words), `the collection says "${words}"`);
  assert.doesNotMatch(text, /Introduction|Appendix|adventure for|This adventure/);
});

await test("an A4 book in another language is set on A4 with the reader's words", async () => {
  const french = (key, vars = {}) => t(key === "Contents" ? "Sommaire" : key, vars);
  const a4 = await buildAdventureBookPdf({ ...book, scenes: [], cast: [], creatures: [] }, { fonts, images, t: french, locale: "fr", pageSize: "a4" });
  const doc = await PDFDocument.load(a4);
  assert.equal(Math.round(doc.getPage(1).getWidth()), 595);
  const read = await readPdfInNode(a4);
  assert.ok(read.pages.some((page) => page.runs.some((run) => run.s.includes("Sommaire"))));
});

await test("every line the book and a homebrew collection print has its words in all six languages", async () => {
  const asked = new Set();
  const listen = (key, vars = {}) => {
    asked.add(key);
    return t(key, vars);
  };
  await buildAdventureBookPdf(book, { fonts, images, t: listen, locale: "en", pageSize: "letter" });
  const shelf = [
    { id: "class", kind: "class", name: "Tidecaller", data: { desc: "Waves.", hitDie: 8, casterType: "pact" } },
    { id: "hazard", kind: "hazard", name: "Undertow", data: { desc: "It pulls.", trigger: "Entering the water" } },
  ];
  await buildAdventureBookPdf(collectionBook(shelf, { title: "Salt", author: "" }), { fonts, images, t: listen, locale: "en", pageSize: "letter" });
  assert.ok(asked.size > 40, `${asked.size} lines`);
  for (const language of ["de", "es", "fr", "ru", "tr", "zh"]) {
    const { messages } = JSON.parse(readFileSync(new URL(`../src/lib/i18n/${language}.json`, import.meta.url), "utf8"));
    // The credits' legal lines stay as they are written, and an item's line is its own words.
    const lacking = [...asked].filter((key) => !(key in messages) && !/^This (adventure is|work includes) |^Adventuring gear, /.test(key));
    assert.deepEqual(lacking, [], language);
  }
});

await test("words no typeface of the book has are drawn by the browser's own fonts, not left as empty boxes", async () => {
  const drawn = [];
  const rasterizer = {
    widthOf: (text, size) => [...text].length * size,
    draw: async (text) => {
      drawn.push(text);
      return { bytes: face.bytes, format: "png" };
    },
  };
  const chinese = { ...book, title: "盐沼下的灯", scenes: book.scenes.slice(0, 1).map((scene) => ({ ...scene, title: "爬上海堤", body: "海堤很滑。Lamp glass." })) };
  const pdf = await buildAdventureBookPdf(chinese, { fonts, images, t, locale: "zh", pageSize: "a4", rasterizer });
  assert.ok(drawn.some((text) => text.includes("爬上海堤")), `drawn: ${drawn.slice(0, 5).join(" | ")}`);
  assert.ok(drawn.every((text) => !/[A-Za-z]/.test(text)), "Latin words stay real text in the book's typeface");
  assert.ok((await PDFDocument.load(pdf)).getPageCount() > 3);
});

await test("a book from a host older than clues, clocks and whole homebrew entries is still set", async () => {
  const without = (row, ...keys) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
  const scene = (row) => without({ ...row, place: row.place && without(row.place, "truth", "picture") }, "clues");
  const older = {
    ...without(richBook, "clues", "clocks", "drawn"),
    background: richBook.background.map(scene),
    hooks: richBook.hooks.map(scene),
    scenes: richBook.scenes.map(scene),
    places: richBook.places.map((row) => without(row, "truth", "picture")),
    cast: richBook.cast.map((row) => without(row, "article", "truth")),
    factions: richBook.factions.map((row) => without(row, "truth")),
    handouts: richBook.handouts.map((row) => without(row, "truth")),
    gmLore: richBook.gmLore.map((row) => without(row, "truth")),
    entries: [{ name: "Lamp Oil", kind: "spell", line: "Level 2 evocation", text: "Oil burns." }],
  };
  const pdf = await buildAdventureBookPdf(completeBook(older), { fonts, images, t, locale: "en", pageSize: "letter" });
  assert.ok((await wordsOf(pdf)).includes("Oil burns."));
});

console.log(`adventure book: ${passed} passed`);
