// The player's and the DM's screens against what the second visual check
// found (/tmp/odm-enf2/look): every number a card or a chip shows comes from
// the engine's own pure functions, and every picture a screen asks for is a
// file that exists. Pure: no server, no database beyond the content pack
// when one is installed (the spell rows; the baked answers stand in without).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const ROOT = path.resolve(import.meta.dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const onDisk = (src) => existsSync(path.join(PUBLIC, src.replace(/^\//, "")));

const { deriveHand, FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");
const { reactionCards, withReactions } = await import("../src/lib/battlemap/hand-react.ts");
const { characterHealthWord } = await import("../src/lib/battlemap/view-stage.ts");
const { healthWord } = await import("../src/lib/battlemap/health-words.ts");
const { allGlyphIds, conditionIconKey, glyphIconKey } = await import("../src/lib/battlemap/condition-glyphs.ts");
const { listedAbilityGlyph } = await import("../src/lib/battlemap/ability-glyphs.ts");
const { iconCandidates, iconPath } = await import("../src/lib/icons.ts");
const { cardArtwork, handCardArtwork } = await import("../src/lib/battlemap/card-art.ts");
const { describeAdjudicationResult } = await import("../src/lib/dm/catalog-result.ts");
const { knownZoneCells } = await import("../src/lib/battlemap/zone-known.ts");
const { resolveAttackWeapon, weaponAttackProfile } = await import("../src/lib/dm/attack-logic.ts");
const { computeSheetDerived } = await import("../src/lib/srd/index.ts");
const { combatRiders } = await import("../src/lib/srd/feature-effects.ts");
const { findSpellByName, spellDamageFor } = await import("../src/lib/content/index.ts");
const { bundledSpellFacts } = await import("../src/lib/srd/spell-facts.ts");
const { thirdCasterPickRefusal } = await import("../src/app/campaigns/[campaignId]/level-up-preview.ts");
const { isWornGear } = await import("../src/components/sheet/sheet-state.ts");
const { RESOURCE_DEFS, populateResources } = await import("../src/lib/srd/class-resources.ts");
const { classFeaturesFor, subclassNamesFor } = await import("../src/lib/srd/features.ts");
const { GENRE_AUTHORED } = await import("../src/lib/srd/authored-effects-genre.ts");
const { AUTHORED_TABLE } = await import("../src/lib/srd/authored-effects.ts");

let passed = 0;
function test(name, fn) {
  try {
    fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
  passed += 1;
}

function sheet(overrides = {}) {
  return {
    id: "s1", campaignId: "c1", userId: "u1", libraryCharacterId: null,
    name: "Kael", race: "human", class: "fighter", subclass: "", background: "", alignment: "", gender: "",
    level: 5, xp: 0,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 10 },
    maxHp: 44, currentHp: 44, tempHp: 0, ac: 16, acOverride: false, speed: 30,
    hitDice: { die: "d10", total: 5, spent: 0 }, classes: [], hitDicePools: null,
    proficiencies: { saves: ["str", "con"], skills: ["athletics"], expertise: [], languages: [], tools: [], armor: [], weapons: ["simple", "martial"] },
    equipment: [], gold: 0, copper: 0, feats: [], features: [], spellcasting: null,
    conditions: [], conditionMeta: {}, resources: {}, wildShape: null, pets: [], exhaustion: 0,
    deathSaves: null, concentratingOn: null, portrait: null, notes: "", backstory: "",
    isCompanion: false, companionKind: null, personality: "", createdAt: "", updatedAt: "",
    ...overrides,
  };
}

// The facts the Hand fetches for a spell: the pack's row when installed, the
// bundled checklist otherwise (whose missing prose sends both the card and
// the engine to the same baked answers).
function factsFor(names) {
  const out = {};
  for (const name of names) {
    const entry = findSpellByName(name);
    const bundled = bundledSpellFacts(name);
    const text = (value) => (typeof value === "string" ? value : "");
    out[name.toLowerCase()] = {
      level: entry?.level ?? bundled?.level ?? 1,
      school: entry?.school ?? "",
      castingTime: entry ? text(entry.data.casting_time) : "1 action",
      range: entry ? text(entry.data.range) : "",
      desc: entry ? text(entry.data.desc) : "",
      higherLevel: entry ? text(entry.data.higher_level) : "",
      concentration: entry?.concentration ?? bundled?.concentration ?? false,
    };
  }
  return out;
}

// ---- 1: one Shield while the prompt is up ----

test("the reaction prompt's Shield replaces the prepared Shield card, so the hand shows it once", () => {
  const prompt = [{ id: "reaction:shield", name: "Shield", cost: "reaction", intent: { card: "reaction" } }];
  const hand = [
    { id: "spell:shield", name: "Shield", cost: "reaction", intent: { card: "reaction" } },
    { id: "spell:fire bolt", name: "Fire Bolt", cost: "action", intent: { card: "spell" } },
  ];
  const merged = withReactions(prompt, hand);
  assert.deepEqual(merged.map((card) => card.id), ["reaction:shield", "spell:fire bolt"]);
  assert.equal(withReactions([], hand), hand, "no prompt, the hand as it was");
});

// ---- 3: health words against the effective maximum ----

test("a character at full hit points under exhaustion 4 reads unharmed, not bloodied", () => {
  const tired = sheet({ maxHp: 40, currentHp: 20, exhaustion: 4 });
  assert.equal(healthWord(20, 40), "bloodied", "the stored maximum would say bloodied");
  assert.equal(characterHealthWord(tired), "unharmed");
  assert.equal(characterHealthWord({ ...tired, currentHp: 0 }), "down");
});

// ---- 4: a magic weapon swings as the engine swings it ----

test("an attuned Berserker Axe is an attack card with the engine's die, bonus and riders", () => {
  const brann = sheet({ equipment: [{ name: "Berserker Axe", qty: 1, equipped: true, attuned: true }] });
  const card = deriveHand(brann).find((entry) => entry.id === "attack:berserker axe");
  assert.ok(card, "the axe has a card");
  const resolved = resolveAttackWeapon(brann.equipment, brann.proficiencies.weapons, "Berserker Axe");
  const profile = weaponAttackProfile(computeSheetDerived(brann), brann.proficiencies.weapons, resolved, {
    riders: combatRiders(brann),
    martialArts: false,
  });
  assert.equal(card.toHit, profile.toHit);
  assert.equal(card.damage, profile.damageExpression);
  assert.equal(card.damageType, "slashing");
  assert.equal(profile.magicBonus, 1, "the +1 rides along");
});

// ---- 6 and 7: every picture a screen asks for exists ----

test("the actual dealt unarmed card uses the genre fist, with its original fantasy fallback", () => {
  const card = deriveHand(sheet(), FRESH_TURN).find((entry) => entry.name === "Unarmed strike");
  assert.ok(card, "an unequipped character is dealt an unarmed strike");
  assert.equal(card.icon.key, "unarmed-strike");
  for (const genre of ["cyberpunk", "steampunk", "mystery", "horror", "post_apocalyptic"]) {
    const src = iconCandidates(cardArtwork(card.icon, genre))[0];
    assert.equal(src, `/assets/icons/action/${genre.replaceAll("_", "-")}-attack.webp`);
    assert.ok(onDisk(src));
  }
  for (const genre of [undefined, "high_fantasy", "dark_fantasy", "custom"]) {
    assert.equal(cardArtwork(card.icon, genre), card.icon);
  }
});

test("the painted icon index matches the icon folders, so no screen asks for a missing file", () => {
  const index = JSON.parse(readFileSync(path.join(ROOT, "src", "lib", "painted-icons.json"), "utf8"));
  const scales = JSON.parse(readFileSync(path.join(ROOT, "src", "lib", "inventory-genre-scales.json"), "utf8"));
  const inventory = JSON.parse(readFileSync(path.join(ROOT, "src", "lib", "inventory-art.json"), "utf8"));
  assert.ok(!index.item && !index.inventory, "the equipment folders are already indexed by their framing tables");
  index.item = [...Object.keys(scales.genre), ...Object.keys(scales.named)].sort();
  index.inventory = Object.keys(inventory).sort();
  for (const [kind, slugs] of Object.entries(index)) {
    const files = readdirSync(path.join(PUBLIC, "assets", "icons", kind))
      .filter((file) => file.endsWith(".webp"))
      .map((file) => file.slice(0, -5))
      .sort();
    assert.deepEqual(slugs, files, `${kind}: the painting index does not match the shipped files`);
  }
});

test("every Hand card's icon is a file that exists (Search, Escape, Stand up, Flurry of Blows included)", () => {
  const fighter = sheet({ conditions: ["grappled", "prone"], equipment: [{ name: "Longsword", qty: 1 }, { name: "Chain Mail", qty: 1, equipped: true }] });
  const monk = sheet({
    class: "monk",
    features: [{ name: "Martial Arts" }, { name: "Ki" }, { name: "Flurry of Blows" }, { name: "Patient Defense" }, { name: "Step of the Wind" }],
    resources: { ki: { max: 5, used: 0 } },
  });
  const rogue = sheet({ class: "rogue", features: [{ name: "Cunning Action" }, { name: "Sneak Attack" }], equipment: [{ name: "Shortbow", qty: 1 }] });
  const missing = [];
  for (const hero of [fighter, monk, rogue]) {
    for (const card of deriveHand(hero, FRESH_TURN)) {
      const tries = iconCandidates(card.icon);
      if (tries.length && !onDisk(tries[0])) missing.push(`${card.name}: ${tries[0]}`);
      // A basic action has no family to fall back on: its own must exist.
      if (card.icon.kind === "action" && !tries.length) missing.push(`${card.name}: no icon at all`);
    }
  }
  assert.deepEqual(missing, []);
  assert.ok(onDisk(iconPath("action", "search")));
  assert.ok(onDisk(iconPath("action", "escape")));
  assert.ok(onDisk(iconPath("action", "stand-up")));
  assert.ok(onDisk(iconPath("feature", "Flurry of Blows")));
});

test("every feature the Hand deals by name resolves to a known effect", () => {
  // An innate spell counter (a tiefling's Hellish Rebuke) is painted as its spell.
  const manifest = JSON.parse(readFileSync(path.join(ROOT, "src", "lib", "srd", "manifest", "spells.json"), "utf8"));
  const spellNames = new Set((Array.isArray(manifest) ? manifest : manifest.spells ?? Object.values(manifest)).map((spell) => spell.n.toLowerCase()));
  const names = new Set(["Flurry of Blows", "Uncanny Dodge", "Deflect Missiles", "Slow Fall", "Cutting Words", "Protection"]);
  for (const def of RESOURCE_DEFS) {
    if (def.passive || def.into || def.id === "ki" || def.id === "sub_superiority_dice" || def.effect.kind === "recover_slots") continue;
    if (!spellNames.has(def.displayName.toLowerCase())) names.add(def.displayName);
  }
  for (const entry of [...Object.values(AUTHORED_TABLE), ...GENRE_AUTHORED.map((row) => row.entry)]) {
    for (const spend of entry.spends ?? []) {
      if (spend.gm || spend.fight === "out" || spend.does.kind === "choose") continue;
      names.add(spend.pool?.id === "channel_divinity" ? `Channel Divinity: ${spend.name}` : spend.name);
    }
    for (const reaction of entry.reactions ?? []) names.add(reaction.name);
  }
  names.add("Channel Divinity");
  assert.deepEqual([...names].filter((name) => listedAbilityGlyph(name) === "unknown"), [], "the Hand must not wait for the passive feature index");
  const read = (file) => JSON.parse(readFileSync(path.join(ROOT, "src/lib", file), "utf8"));
  for (const { name } of read("srd/authored-feats.json").feats) names.add(name);
  for (const { traits } of read("srd/races.json").races) for (const trait of traits) names.add(trait);
  for (const file of ["srd/class-features.json", "classes/feature-names.json"]) {
    for (const id of Object.keys(read(file).classes)) {
      for (const subclass of ["", ...subclassNamesFor(id)]) {
        for (const { name } of classFeaturesFor(id, subclass, 20)) names.add(name);
      }
    }
  }
  const bare = [...names].filter((name) => iconPath("feature", name) === iconPath("glyph", "spell-unknown"));
  assert.deepEqual(bare, []);
});

test("the Hand, small cards and sheet agree on the 60 prototype abilities", () => {
  const expected = new Map([
    ["fighter/Disarming Attack", "disarm"],
    ["fighter/Pushing Attack", "push"],
    ["fighter/Trip Attack", "knockdown"],
    ["fighter/Menacing Attack", "fear"],
    ["cleric/Radiance of the Dawn", "radiant"],
    ["cleric/Turn Undead", "turn"],
    ["cleric/Preserve Life", "heal"],
    ["cleric/Twilight Sanctuary", "guard"],
    ["cleric/Destructive Wrath", "buff"],
    ["netrunner/ICE Pick", "guard"],
    ["esper/Feedback Loop", "psychic"],
    ["packmaster/Blood Bond", "intercept"],
    ["steam_knight/Intercept Protocol", "intercept"],
    ["fighter/Precision Attack", "buff"],
    ["fighter/Feinting Attack", "buff"],
    ["fighter/Goading Attack", "debuff"],
    ["fighter/Distracting Strike", "buff"],
    ["fighter/Maneuvering Attack", "move"],
    ["fighter/Grappling Strike", "restrain"],
    ["fighter/Lunging Attack", "buff"],
    ["fighter/Quick Toss", "physical"],
    ["fighter/Sweeping Attack", "physical"],
    ["monk/Quivering Palm", "debuff"],
    ["monk/Cloak of Shadows", "stealth"],
    ["street_samurai/Whirl of Edges", "physical"],
    ["alchemist/Corrosive Focus", "acid"],
    ["detective/Nemesis Study", "buff"],
    ["enforcer/Working Class Hero", "buff"],
    ["muckraker/Investigated", "detection"],
    ["rogue/Psychic Whispers", "utility"],
    ["penitent/Ashen Hymn", "debuff"],
    ["exorcist/Candlelight Vigil", "guard"],
    ["spirit_medium/Direct the Procession", "command"],
    ["packmaster/Command Beast", "command"],
    ["machinist/Wind-Up Ally", "command"],
    ["cleric/Read Thoughts", "detection"],
    ["cleric/Cloak of Shadows", "stealth"],
    ["cleric/Invoke Duplicity", "utility"],
    ["cleric/Knowledge of the Ages", "buff"],
    ["cleric/Charm Animals and Plants", "debuff"],
    ["cleric/Arcane Abjuration", "turn"],
    ["cleric/Balm of Peace", "heal"],
    ["cleric/Order's Demand", "disarm"],
    ["cleric/Path to the Grave", "debuff"],
    ["paladin/Sacred Weapon", "buff"],
    ["paladin/Vow of Enmity", "buff"],
    ["paladin/Abjure Enemy", "fear"],
    ["paladin/Nature's Wrath", "restrain"],
    ["paladin/Watcher's Will", "guard"],
    ["paladin/Turn the Tide", "heal"],
    ["paladin/Inspiring Smite", "guard"],
    ["paladin/Champion Challenge", "debuff"],
    ["paladin/Turn the Unholy", "turn"],
    ["paladin/Abjure the Extraplanar", "turn"],
    ["paladin/Turn the Faithless", "turn"],
    ["paladin/Control Undead", "command"],
    ["paladin/Emissary of Peace", "buff"],
    ["paladin/Conquering Presence", "fear"],
    ["paladin/Peerless Athlete", "buff"],
    ["paladin/Dreadful Aspect", "fear"],
  ]);
  const maneuvers = JSON.parse(readFileSync(path.join(ROOT, "src/lib/srd/options.json"), "utf8")).options
    .filter((option) => option.k === "maneuver").map((option) => `Maneuver: ${option.n}`);
  const hit = { characterId: "s1", attacker: "Foe", attackerId: "e2", attack: "Bolt", type: "fire", ranged: true, source: "attack", spell: "Fire Bolt", hit: true, hits: 1, damage: 7, answered: [] };
  const seen = new Set();
  const riders = new Set();
  for (const id of new Set([...expected.keys()].map((key) => key.split("/")[0]))) {
    const subclasses = subclassNamesFor(id);
    for (const subclass of subclasses.length ? subclasses : [""]) {
      const classes = [{ id, level: 20, subclass }];
      const features = classFeaturesFor(id, subclass, 20).map(({ name }) => ({ name, classId: id }));
      if (subclass === "Battle Master") features.push(...maneuvers.map((name) => ({ name, classId: id })));
      const resources = populateResources(features, 20, { str: 3, dex: 2, con: 2, wis: 3, int: 3, cha: 3 }, {}, classes);
      const hero = sheet({ class: id, level: 20, subclass, features, classes, resources, conditions: ["quiet court"] });
      const party = [hero, { id: "s2", name: "Ally" }];
      const cards = [
        ...deriveHand(hero, FRESH_TURN),
        ...reactionCards(hero, FRESH_TURN, [hit], party),
        ...reactionCards(hero, FRESH_TURN, [{ ...hit, characterId: "s2" }], party, undefined, { s2: 5 }),
      ];
      for (const card of cards) {
        const key = `${id}/${card.name}`;
        if (["feature", "option", "feat"].includes(card.icon.kind)) {
          assert.ok(card.glyph && card.glyph !== "unknown", key);
          const [src] = iconCandidates(handCardArtwork(card));
          assert.equal(iconCandidates(card.icon)[0], src, key);
          assert.ok(onDisk(src), src);
        }
        if (!expected.has(key)) continue;
        assert.equal(card.glyph, expected.get(key), key);
        if (subclass === "Battle Master" && card.intent.card === "rider" && card.intent.rider === card.name) {
          assert.equal(iconPath("feature", `Maneuver: ${card.name}`), iconCandidates(handCardArtwork(card))[0], key);
          riders.add(card.name);
        }
        seen.add(key);
      }
    }
  }
  assert.deepEqual([...expected.keys()].filter((key) => !seen.has(key)), []);
  assert.equal(riders.size, 13);
  assert.equal(expected.size, 60);
});

test("every condition glyph id resolves to an existing painting", () => {
  const missing = allGlyphIds().filter((id) => !onDisk(iconPath("condition", glyphIconKey({ id }))));
  assert.deepEqual(missing, []);
  for (const condition of ["exhaustion 2", "Hidden", "searing metal", "in a maze", "poisoned weapon", "a story curse"]) {
    assert.ok(onDisk(iconPath("condition", conditionIconKey(condition))), condition);
  }
});

// ---- 8: console result lines read cleanly ----

test("console result lines say each thing once, name the save, and the lair's action", () => {
  const area = describeAdjudicationResult({
    ok: true, dc: 15, saveAbility: "dex", damageRolled: 24,
    results: [{ target: "Goblin 1", success: false, save: 4, damage: 24, health: "dead", dead: true }],
  }).map((line) => line.text);
  assert.ok(area.includes("DEX save, DC 15"), area.join(" | "));
  assert.ok(area.includes("Goblin 1: failed the save (4), 24 damage, dead"), area.join(" | "));
  assert.ok(!area.some((line) => /^Dc:/.test(line)));
  const lair = describeAdjudicationResult({ ok: true, round: 2, note: "The lair acts on initiative 20 of round 2: the ceiling cracks.", lairActions: [] }).map((line) => line.text);
  assert.deepEqual(lair, ["The lair acts on initiative 20 of round 2: the ceiling cracks."]);
  assert.deepEqual(describeAdjudicationResult({ ok: true, round: 3 }).map((line) => line.text), ["Round 3"]);
  assert.ok(describeAdjudicationResult({ ok: true, hp: "4/7", damageType: "sonic" }).some((line) => line.text === "Damage type: sonic"));
});

test("console result lines leave out the orders and ids written for the model", () => {
  const start = describeAdjudicationResult({
    ok: true,
    encounterId: "e1",
    difficulty: "medium for this party",
    map: "A tactical battle map was generated; positions appear in GAME STATE on your next call.",
    surprise: "Surprised: Pell. The server skips their turns for the first round. Narrate the ambush landing.",
    next: "Now call request_roll with kind=initiative for EACH character: Pell (characterId=3107f662-1ffb). Combat begins once every initiative is in.",
  }).map((line) => line.text);
  assert.ok(start.includes("Surprised: Pell. The server skips their turns for the first round."), start.join(" | "));
  assert.ok(start.includes("Waiting on initiative from Pell. Combat begins once every initiative is in."), start.join(" | "));
  assert.ok(!start.some((line) => /characterId|GAME STATE|Narrate|Now call/.test(line)), start.join(" | "));
});

// ---- 11: the level-up picker refuses what the server refuses ----

test("the level-up picker refuses an Eldritch Knight's second off-school spell with the engine's sentence", () => {
  const schools = { "Charm Person": "enchantment", "Find Familiar": "conjuration", Shield: "abjuration" };
  const base = { classId: "fighter", subclass: "Eldritch Knight", level: 3, known: [], schoolOf: (name) => schools[name] };
  assert.equal(thirdCasterPickRefusal({ ...base, picks: ["Shield"], adding: "Charm Person" }), null);
  assert.match(thirdCasterPickRefusal({ ...base, picks: ["Shield", "Charm Person"], adding: "Find Familiar" }), /An Eldritch Knight of level 3 learns abjuration and evocation spells/);
  assert.equal(thirdCasterPickRefusal({ ...base, classId: "wizard", subclass: "", picks: ["Charm Person"], adding: "Find Familiar" }), null);
});

// ---- 12: players see the spell areas they know ----

test("a player sees a darkness area whole when they cast it, stand in it, or see its edge, and nothing of one they cannot", () => {
  const width = 10;
  const darkness = { cells: [44, 45, 54, 55], casterId: "wren" };
  const explored = new Set([42, 43, 52, 53]);
  assert.deepEqual(knownZoneCells(darkness, explored, width, { characterId: "rook", cell: 0 }), darkness.cells, "the edge is in sight");
  assert.deepEqual(knownZoneCells(darkness, new Set([0, 1]), width, { characterId: "wren", cell: 0 }), darkness.cells, "the caster's own");
  assert.deepEqual(knownZoneCells(darkness, new Set(), width, { characterId: "rook", cell: 45 }), darkness.cells, "standing in it");
  assert.deepEqual(knownZoneCells(darkness, new Set([0, 1]), width, { characterId: "rook", cell: 0 }), [], "far off and unseen");
  assert.deepEqual(knownZoneCells(darkness, explored, width, null), [], "the DM's view filters by its own explored set (all squares)");
});

// ---- 15: only worn gear offers the wear toggle ----

test("a potion offers no wear toggle; armor, a ring, a magic weapon and a wand held to use it do", () => {
  // Held, and a held wand is a focus in hand (src/lib/dm/cast-rules.ts).
  assert.equal(isWornGear({ name: "Wand of Magic Missiles" }), true);
  assert.equal(isWornGear({ name: "Potion of Healing" }), false);
  assert.equal(isWornGear({ name: "Chain Mail" }), true);
  assert.equal(isWornGear({ name: "Ring of Protection" }), true);
  assert.equal(isWornGear({ name: "Berserker Axe" }), true);
});

test("an item in the table for its attunement alone offers wear only where wearing or holding it means something", () => {
  // Nothing reads whether a Crystal Ball is worn; it is attuned to, not put on.
  for (const name of ["Crystal Ball", "Candle of Invocation", "Talisman of the Sphere"]) {
    assert.equal(isWornGear({ name }), false, name);
  }
  assert.equal(isWornGear({ name: "Ring of Spell Storing" }), true, "a ring has a finger");
  // One in hand is a focus (src/lib/dm/cast-rules.ts), and the sheet cannot
  // always see the tag that says so.
  assert.equal(isWornGear({ name: "Rod of Absorption" }), true, "a rod is held");
  assert.equal(isWornGear({ name: "Staff of Thunder and Lightning" }), true, "a staff is held");
  assert.equal(isWornGear({ name: "Crystal Ball", tags: ["rod"] }), true, "a stored focus tag still counts");
  // An item whose own text puts it on keeps the toggle though no engine reads
  // its effect: whether it is worn is whether its magic is on. SRD 5.1, Wings
  // of Flying: "While wearing this cloak"; an Ioun Stone "orbits your head".
  for (const name of ["Wings of Flying", "Ioun Stone", "Deepstone Cestus", "Soulbound Wraps", "Devil Shark Mask", "Knight-Sergeant's Surcoat"]) {
    assert.equal(isWornGear({ name }), true, name);
  }
  // Held, pressed or carried, never put on: a Cube of Force's charges need
  // no wear toggle, and one that works "while wearing or carrying" it works
  // from the pack.
  for (const name of ["Cube of Force", "Gem of Seeing", "Wind Fan", "Locket of Dragon Vitality", "Beads of Contemplation"]) {
    assert.equal(isWornGear({ name }), false, name);
  }
});

test("only gear with somewhere to be worn or held offers it, in any language: a weapon, a staff held as a focus; never a rope, arrows or a key", () => {
  assert.equal(isWornGear({ name: "Longsword" }), true);
  assert.equal(isWornGear({ name: "Spada lunga", srdName: "Longsword" }), true);
  assert.equal(isWornGear({ name: "Cotta di maglia", srdName: "Chain Mail" }), true);
  assert.equal(isWornGear({ name: "Bastone", tags: ["staff"] }), true);
  for (const name of ["Rope, hempen (50 feet)", "Arrows (20)", "Frecce", "Rusty key", "Chiave arrugginita", "Bag", "Candle"]) {
    assert.equal(isWornGear({ name }), false, name);
  }
  assert.equal(isWornGear({ name: "a sealed vial", tags: ["staff"], identified: false }), false, "an unidentified item tells nothing");
});

// ---- 16: spell card previews are the engine's dice ----

test("every spell card's dice are the dice the engine rolls (Web and its kin deal none)", () => {
  const names = ["Web", "Heat Metal", "Hypnotic Pattern", "Blindness/Deafness", "Spirit Guardians", "Entangle", "Fireball", "Magic Missile"];
  const cantrips = ["Eldritch Blast", "Shocking Grasp", "Fire Bolt"];
  const caster = sheet({
    class: "wizard",
    level: 5,
    abilities: { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 10 },
    spellcasting: {
      ability: "int",
      slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } },
      prepared: names,
      known: [],
      cantrips,
    },
  });
  const cards = deriveHand(caster, FRESH_TURN, { spells: factsFor([...names, ...cantrips]) });
  const wrong = [];
  for (const card of cards.filter((entry) => entry.intent.card === "spell")) {
    const engine = spellDamageFor({ spell: card.name, casterLevel: caster.level, slotLevel: card.intent.slotLevel ?? undefined });
    // A buff's aura (Spirit Guardians) names its dice in the card's line,
    // not as damage the card deals to its target.
    if (card.type === "ward" && engine) {
      if (!card.dice.includes(engine.dice)) wrong.push(`${card.name}: card line ${card.dice} engine ${engine.dice}`);
      continue;
    }
    if (!card.heals && (card.damage ?? null) !== (engine?.dice ?? null)) {
      wrong.push(`${card.name}: card ${card.damage} engine ${engine?.dice ?? null}`);
    }
  }
  assert.deepEqual(wrong, []);
  const web = cards.find((card) => card.name === "Web");
  assert.equal(web.damage, null, "Web deals no damage");
  assert.ok(!/2d4/.test(web.dice), web.dice);
  const grasp = cards.find((card) => card.name === "Shocking Grasp");
  assert.equal(grasp.melee, true, "a touch spell is a melee spell attack");
  assert.equal(grasp.range, "Touch");
});

console.log(`hand-look: ${passed} tests passed`);
