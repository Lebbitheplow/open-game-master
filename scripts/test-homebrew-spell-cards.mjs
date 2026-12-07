// A spell written in the workshop plays from the Hand as the cast tools
// resolve it, and its editor shows only the fields something reads. Each
// case is one the workshop got wrong: a heal card that ignored the healing
// the DM gave as a number, a cantrip whose authored dice never grew with the
// caster, a casting time written "Action" that dropped the card while the
// cast guard allowed the spell, healing fields offered for a buff that the
// heal tool refuses, and a condition that could not be cleared by its name.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

register("./lib/register-jsx.mjs", import.meta.url);

const { deriveHand, FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");
const { reactionCards } = await import("../src/lib/battlemap/hand-react.ts");
const { mechSpellDamage } = await import("../src/lib/srd/spell-dice.ts");
const { effectiveSpellPreview } = await import("../src/lib/workshop/spell-preview.ts");
const { SpellMechFields } = await import("../src/app/workshop/homebrew/SpellMechFields.tsx");
const { namedOrNone } = await import("../src/app/workshop/homebrew/MechGroup.tsx");
const { textKey } = await import("../src/lib/language/text-logic.ts");
const { forgetSpellPools, handSpellCache, handSummonCache, lookupCache, poolCache, rememberHandSpell } = await import("../src/components/sheet/spell-pool-cache.ts");
const { checkSpellMech } = await import("../src/lib/homebrew/spell-mech-schema.ts");

let passed = 0;
function test(name, fn) {
  try {
    fn();
  } catch (error) {
    console.error(`FAIL: ${name}`);
    throw error;
  }
  passed += 1;
}

function sheet(overrides = {}) {
  return {
    id: "s1", campaignId: "c1", userId: "u1", libraryCharacterId: null,
    name: "Mira", race: "human", class: "cleric", subclass: "", background: "", alignment: "", gender: "",
    level: 5, xp: 0,
    abilities: { str: 8, dex: 14, con: 14, int: 12, wis: 18, cha: 14 },
    maxHp: 30, currentHp: 30, tempHp: 0, ac: 12, acOverride: false, speed: 30,
    hitDice: { die: "d8", total: 5, spent: 0 }, classes: [], hitDicePools: null,
    proficiencies: { saves: ["wis", "cha"], skills: [], expertise: [], languages: [], tools: [], armor: [], weapons: ["simple"] },
    equipment: [], gold: 0, copper: 0, feats: [], features: [],
    spellcasting: {
      ability: "wis",
      slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } },
      prepared: [],
      known: [],
      cantrips: [],
    },
    conditions: [], conditionMeta: {}, resources: {}, wildShape: null, pets: [], exhaustion: 0,
    deathSaves: null, concentratingOn: null, portrait: null, notes: "", backstory: "",
    isCompanion: false, companionKind: null, personality: "", createdAt: "", updatedAt: "",
    ...overrides,
  };
}

// A workshop spell as the Hand's lookup hands it over (HandSpells.tsx toFact).
function fact(fields) {
  return { level: 1, school: "evocation", castingTime: "1 action", range: "60 feet", desc: "", higherLevel: "", concentration: false, ...fields };
}

function cardOf(name, spellFact, overrides = {}) {
  const spells = spellFact.level === 0 ? { cantrips: [name], prepared: [] } : { prepared: [name], cantrips: [] };
  const { spellcasting = {}, ...rest } = overrides;
  const hero = sheet(rest);
  hero.spellcasting = { ...hero.spellcasting, ...spells, ...spellcasting };
  return deriveHand(hero, FRESH_TURN, { spells: { [textKey(name)]: spellFact } }).find((entry) => entry.name === name);
}

test("A heal spell the DM gave a number heals that number on its card, more from a higher slot, with no modifier.", () => {
  const mend = fact({ level: 2, desc: "A creature you touch is mended.", mech: { resolution: "heal", healing: { flat: 20, perSlotLevel: 5 } } });
  const card = cardOf("Stitchlight", mend);
  assert.ok(card, "no card for the heal spell");
  assert.equal(card.damage, "20", `the card reads "${card.damage}"`);
  // From a 3rd level slot (the 2nd level slots spent): one level above.
  const upcast = cardOf("Stitchlight", mend, { spellcasting: { slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 3 }, 3: { max: 2, used: 0 } } } });
  assert.equal(upcast.damage, "25");
});

test("The workshop preview says the number a heal block heals, and what a slot above adds.", () => {
  const { line } = effectiveSpellPreview({ desc: "A creature you touch is mended.", level: 2, mech: { resolution: "heal", healing: { flat: 20, perSlotLevel: 5 } } });
  assert.match(line, /^heals 20, \+5 per slot level above/);
});

test("A cantrip's authored dice grow at 5th, 11th and 17th level, as one read from its words does.", () => {
  const mech = { resolution: "attack", attack: "ranged", damageType: "cold", dice: { base: "1d8", baseLevel: 0 } };
  const at = (casterLevel) => mechSpellDamage({ spell: "Frost Flick", mech, spellLevel: 0, casterLevel, desc: "", higherLevel: "" })?.dice;
  assert.deepEqual([at(1), at(4), at(5), at(11), at(17)], ["1d8", "1d8", "2d8", "3d8", "4d8"]);
  const twoDice = { ...mech, dice: { base: "1d6+1d4", baseLevel: 0 } };
  assert.equal(mechSpellDamage({ spell: "x", mech: twoDice, spellLevel: 0, casterLevel: 11, desc: "", higherLevel: "" })?.dice, "3d6+3d4");
  // Eldritch Blast's kind grows by beams, not dice.
  const beams = { ...mech, dice: { base: "1d10", baseLevel: 0 }, attacks: { count: 1, byCasterLevel: true } };
  assert.equal(mechSpellDamage({ spell: "x", mech: beams, spellLevel: 0, casterLevel: 11, desc: "", higherLevel: "" })?.dice, "1d10");
  assert.match(cardOf("Frost Flick", fact({ level: 0, mech })).damage ?? "", /^2d8/, "the card of a 5th level caster");
});

test("A casting time the cast guard reads as an action deals a card, whatever its spelling; minutes and hours deal none.", () => {
  const mech = { resolution: "attack", attack: "ranged", damageType: "cold", dice: { base: "2d8", baseLevel: 1 } };
  for (const castingTime of ["Action", "an action", "1 Action", "1 action"]) {
    assert.ok(cardOf("Frost Lance", fact({ castingTime, mech })), `"${castingTime}" dealt no card`);
  }
  assert.equal(cardOf("Frost Lance", fact({ castingTime: "1 bonus action", mech })).cost, "bonus");
  for (const castingTime of ["1 minute", "10 minutes", "8 hours"]) {
    assert.equal(cardOf("Frost Lance", fact({ castingTime, mech })), undefined, `"${castingTime}" dealt a card`);
  }
});

const editor = (data) => renderToStaticMarkup(createElement(SpellMechFields, { data, onChange: () => {} }));

test("The editor offers no slot upcast for a cantrip's dice, and says they grow with the caster.", () => {
  const dice = { resolution: "attack", dice: { base: "1d8", baseLevel: 0 } };
  const cantrip = editor({ level: 0, mech: dice });
  assert.doesNotMatch(cantrip, /Per slot level above/);
  assert.match(cantrip, /rolls them twice at 5th level, three times at 11th and four times at 17th/);
  assert.match(editor({ level: 1, mech: { ...dice, dice: { base: "1d8", baseLevel: 1 } } }), /Per slot level above/);
});

test("Healing, a pool, revival and hit points each turn are offered for a heal spell only; ending conditions for a buff too.", () => {
  // Each group opens on what it already holds.
  const heal = editor({ level: 1, mech: { resolution: "heal", healing: { flat: 10 } } });
  for (const label of ["Heals a flat", "Shared pool", "Regained each turn", "Revives the dead", "No modifier on the healing"]) {
    assert.match(heal, new RegExp(label), `a heal spell lacks "${label}"`);
  }
  const buff = editor({ level: 1, mech: { resolution: "buff", buff: { condition: "warded", target: "self", rounds: 10 }, cures: { conditions: ["poisoned"] } } });
  for (const label of ["Heals a flat", "Shared pool", "Regained each turn", "Revives the dead", "No modifier on the healing"]) {
    assert.doesNotMatch(buff, new RegExp(label), `a buff offers "${label}", which nothing reads`);
  }
  assert.match(buff, /Ends on the target/);
  assert.match(editor({ level: 3, mech: { resolution: "utility", dispel: true } }), /Ends spells \(dispel\)/);
});

test("A buff's temporary hit points take a number per slot level above, which cast_buff adds.", () => {
  const buff = (tempHp) => editor({ level: 1, mech: { resolution: "buff", buff: { condition: "warded", target: "self", rounds: 10, ...(tempHp ? { tempHp } : {}) } } });
  assert.match(buff({ base: 5 }), /Temp HP per slot level/);
  assert.doesNotMatch(buff(null), /Temp HP per slot level/, "shown before there are temporary hit points to scale");
});

test("Clearing a condition's name clears the condition, so the spell still saves.", () => {
  assert.equal(namedOrNone({ name: "restrained", rounds: 10 }, { name: undefined }), undefined);
  assert.deepEqual(namedOrNone({ name: "restrained" }, { rounds: 10 }), { name: "restrained", rounds: 10 });
  assert.deepEqual(namedOrNone({}, { name: "prone" }), { name: "prone" });
});

test("A workshop copy that runs as Shield comes up when an attack hits, under its own name, and its fan card says so.", () => {
  const ward = fact({ castingTime: "1 reaction, which you take when you are hit by an attack", runsAs: "Shield", desc: "A pane of glass turns the blow." });
  const hero = sheet({ class: "wizard", spellcasting: { ability: "int", slots: { 1: { max: 4, used: 0 } }, prepared: ["Ward of Glass"], known: [], cantrips: [] } });
  const hit = { id: "h1", characterId: hero.id, attacker: "Goblin", attackerId: "g1", attack: "Scimitar", type: "slashing", ranged: false, source: "attack", hit: true, hits: 1, damage: 5, answered: [] };
  const turn = { ...FRESH_TURN, myTurn: false };
  const spells = { [textKey("Ward of Glass")]: ward };
  const card = reactionCards(hero, turn, [hit], [hero], "you", undefined, [], undefined, undefined, spells).find((entry) => entry.name === "Ward of Glass");
  assert.ok(card, "no reaction card for the copy of Shield");
  assert.equal(card.intent.spell, "Ward of Glass", "the copy is cast under its own name");
  assert.ok(!card.disabled, card.disabled);
  const fan = deriveHand(hero, FRESH_TURN, { spells }).find((entry) => entry.name === "Ward of Glass");
  assert.match(fan?.disabled ?? "", /comes up when an attack hits you/);
});

test("A workshop spell attack set to melee (touch) with a touch or 5-foot range is a melee spell attack on its card; a longer range is a reach, as Thorn Whip's is.", () => {
  const mech = { resolution: "attack", attack: "melee", damageType: "necrotic", dice: { base: "3d6", baseLevel: 1 } };
  for (const range of ["Touch", "5 feet", "Self"]) {
    assert.match(JSON.stringify(cardOf("Grave Grip", fact({ range, mech }))), /Melee spell attack: a creature beside you/, range);
  }
  // A copy of a reach spell keeps its reach: it plays as the published one.
  assert.doesNotMatch(JSON.stringify(cardOf("Vine Lash", fact({ range: "30 feet", mech }))), /Melee spell attack/);
  const ranged = cardOf("Grave Grip", fact({ range: "5 feet", mech: { ...mech, attack: "ranged" } }));
  assert.doesNotMatch(JSON.stringify(ranged), /Melee spell attack/);
});

test("An area spell's shape the DM picked lays its template on the card when the words name none.", () => {
  const mech = { resolution: "save", save: "dex", halfOnSave: true, damageType: "cold", dice: { base: "3d6", baseLevel: 1 }, area: true, areaFeet: 15, areaShape: "cone" };
  const card = cardOf("Frost Fan", fact({ range: "Self", desc: "Frost bursts from your hands.", mech }));
  assert.equal(card.area?.blast?.shape, "cone", JSON.stringify(card.area));
  assert.equal(card.area.blast.feet, 15);
  assert.equal(card.area.pick, "direction", "a cone points from the caster");
  const sphere = cardOf("Frost Fan", fact({ range: "90 feet", desc: "Frost bursts.", mech: { ...mech, areaFeet: 20, areaShape: "sphere" } }));
  assert.equal(sphere.area?.pick, "point");
  assert.ok("mech" in checkSpellMech(mech), "the schema drops or refuses the shape");
  assert.equal(checkSpellMech(mech).mech.areaShape, "cone");
  assert.ok("error" in checkSpellMech({ ...mech, areaShape: "hexagon" }), "a shape the engine cannot lay is refused");
  // Unticked, "Fills an area" lays no template, though its hidden shape stays stored.
  assert.equal(cardOf("Frost Fan", fact({ range: "Self", desc: "Frost bursts from your hands.", mech: { ...mech, area: undefined } })).area ?? null, null);
});

test("The editor offers an area's shape only once the spell fills an area.", () => {
  const save = { resolution: "save", save: "dex", areaFeet: 15 };
  assert.match(editor({ level: 1, mech: { ...save, area: true } }), /Area shape/);
  assert.doesNotMatch(editor({ level: 1, mech: { ...save, area: undefined, targets: { count: 2 } } }), /Area shape/);
});

// Audit F11: a workshop spell edited mid-session kept its old Hand card. The
// Hand kept what it looked up (and "not found") in maps of its own for the
// page's life, and the workshop's save cleared only the spell pickers' maps.
test("a workshop spell saved mid-session is looked up again for its Hand card", () => {
  const fact = { level: 1, school: "evocation", castingTime: "1 action", range: "60 feet", desc: "", higherLevel: "", concentration: false };
  rememberHandSpell("table-1|ember lash", fact);
  assert.equal(handSpellCache.get("table-1|ember lash"), fact);
  // A miss is asked again: the spell may be written a minute later, or the
  // request may simply have been refused.
  rememberHandSpell("table-1|not written yet", null);
  assert.equal(handSpellCache.has("table-1|not written yet"), false, "a miss was remembered for the page's life");
  handSummonCache.set("hero-1|ember lash", null);
  poolCache.set("wizard|1", []);
  lookupCache.set("table-1|ember lash", null);
  forgetSpellPools();
  assert.deepEqual([handSpellCache.size, handSummonCache.size, poolCache.size, lookupCache.size], [0, 0, 0, 0], "the workshop's save clears the Hand's maps with the pickers'");

  const hand = fs.readFileSync(new URL("../src/app/campaigns/[campaignId]/HandSpells.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(hand, /new Map<string, (?:SpellFact|SummonCatalogue)/, "the Hand keeps spell maps of its own, which no save clears");
  assert.match(hand, /rememberHandSpell\(/);
  const panel = fs.readFileSync(new URL("../src/app/workshop/homebrew/HomebrewPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /draft\.kind === "spell" \|\| draft\.kind === "class"\) forgetSpellPools\(\)/);
});

console.log(`test-homebrew-spell-cards: ${passed} passed`);
