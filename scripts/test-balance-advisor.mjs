// The workshop's balance advisor for spells, items and feats
// (src/lib/workshop/balance-*-logic.ts): every part shown against the
// published ones, an overall read, one suggestion per part far out of line,
// and never a refusal. With the content pack, the calibration: SRD 5.1's own
// spells and items read as their own level and rarity most of the time, the
// pack's feats as about one ability score increase, and the shipped
// baselines are the ones the pack builds.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
import { fileURLToPath } from "node:url";

register("./lib/register-alias.mjs", import.meta.url);

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const packPath = process.env.CONTENT_DB_PATH ?? path.join(root, "data", "content", "open5e.sqlite");
const hasPack = fs.existsSync(packPath);

const { adviseHomebrew, BALANCE_BASELINES } = await import("../src/lib/workshop/balance-advice.ts");
const { readSpell, spellReadLevel, areaTargets } = await import("../src/lib/workshop/balance-spell-logic.ts");
const { readItem, itemReadRarity, priceBand, RARITIES } = await import("../src/lib/workshop/balance-item-logic.ts");
const { readFeat, featWorth } = await import("../src/lib/workshop/balance-feat-logic.ts");
const { spreadOf, fitLinear, predict, verdictOf } = await import("../src/lib/workshop/balance-stats-logic.ts");

let passed = 0;
async function test(name, run) {
  await run();
  passed += 1;
  console.log(`  ok  ${name}`);
}

const fireball = (level, dice = "8d6") => ({
  level,
  school: "evocation",
  range: "150 feet",
  duration: "Instantaneous",
  desc: `A bright streak flashes to a point you choose. Each creature in a 20-foot-radius sphere centered on that point must make a Dexterity saving throw. A target takes ${dice} fire damage on a failed save, or half as much damage on a successful one.`,
  mech: { resolution: "save", save: "dex", halfOnSave: true, damageType: "fire", area: true, areaFeet: 20, areaShape: "sphere", dice: { base: dice, baseLevel: level } },
});

// ---- the arithmetic ----

await test("a spread is the middle and the 10th to 90th percentile; a verdict needs three to compare with", () => {
  assert.deepEqual(spreadOf([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), { median: 6, low: 2, high: 10, n: 11 });
  assert.equal(verdictOf(12, spreadOf([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])), "high");
  assert.equal(verdictOf(1.5, spreadOf([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])), "low");
  assert.equal(verdictOf(5, spreadOf([5, 6])), "none");
});

await test("a line through several parts finds the weights it was built from, and says what each part pushed", () => {
  const xs = [[0, 1], [1, 0], [2, 1], [3, 0], [4, 1], [5, 0]];
  const ys = xs.map(([a, b]) => 1 + 2 * a + 0.5 * b);
  const fit = fitLinear(xs, ys, 0);
  const { value, pushes } = predict(fit, [6, 1]);
  assert.ok(Math.abs(value - 13.5) < 1e-6, String(value));
  assert.ok(pushes[0] > pushes[1]);
});

await test("a plain +1, +2 or +3 weapon reads as the rarity SRD 5.1 prints for it: uncommon, rare, very rare", () => {
  const blade = (bonus) => readItem({ desc: "A blade.", itemKind: "magic_item", weapon: { category: "martial", kind: "melee", damage: "1d8 slashing", base: "Longsword" }, weaponRiders: { bonus } }, "Blade");
  assert.deepEqual([1, 2, 3].map((bonus) => itemReadRarity(blade(bonus), BALANCE_BASELINES.items)), ["uncommon", "rare", "very rare"]);
});

await test("an area catches creatures by its shape and size: a 20-foot sphere four, a 60-foot cone six, a 100-foot line four", () => {
  assert.equal(areaTargets("sphere", 20), 4);
  assert.equal(areaTargets("cone", 60), 6);
  assert.equal(areaTargets("line", 100), 4);
  assert.equal(areaTargets("sphere", 200), 8, "capped at the most a fight fields");
});

// ---- spells ----

await test("a spell is read part by part: damage on one target, creatures reached, range, duration, the save", () => {
  const read = readSpell(fireball(3));
  assert.equal(read.kind, "damage");
  assert.equal(read.damage, 28);
  assert.equal(read.targets, 4);
  assert.equal(read.rangeFeet, 150);
  assert.equal(read.rounds, 0);
  assert.equal(read.resolve, "save");
});

await test("more dice read higher; a modest blast reads near 3rd; the same blast at 1st reads above it, with a suggestion", () => {
  const read = (data) => spellReadLevel(readSpell(data), BALANCE_BASELINES.spells);
  assert.ok(read(fireball(3, "4d6")) < read(fireball(3, "8d6")));
  assert.ok(Math.abs(read(fireball(3, "5d6")) - 3) <= 1, `read ${read(fireball(3, "5d6"))}`);
  // SRD 5.1's own Fireball (8d6 in a 20-foot sphere) is the famous strong
  // 3rd-level spell, and reads so.
  assert.ok(read(fireball(3)) > 3, `read ${read(fireball(3))}`);
  const at3 = adviseHomebrew("spell", "", fireball(3, "5d6"));
  assert.notEqual(at3.tone, "unread");
  const at1 = adviseHomebrew("spell", "", fireball(1));
  assert.equal(at1.tone, "over", at1.read);
  assert.match(at1.read, /Reads as a \d(?:st|nd|rd|th)-level spell, though it is a 1st-level spell\./);
  assert.ok(at1.suggestions.length >= 1);
  const damage = at1.factors.find((factor) => factor.id === "damage");
  assert.equal(damage.verdict, "high");
  assert.ok(damage.median && damage.range, "the factor carries the set's median and range");
  assert.ok(damage.bar && damage.bar.value >= damage.bar.high);
});

await test("every part is shown with what pushed the read; a spell with nothing to weigh is said so, not guessed", () => {
  const advice = adviseHomebrew("spell", "", fireball(3));
  for (const id of ["damage", "targets", "range", "duration", "concentration", "resolve"]) {
    assert.ok(advice.factors.some((factor) => factor.id === id), `no ${id}`);
  }
  assert.ok(advice.factors.find((factor) => factor.id === "damage").push !== undefined);
  assert.match(advice.basis, /SRD 5\.1 spells of the same level/);
  const light = adviseHomebrew("spell", "", { level: 0, range: "Touch", duration: "1 hour", desc: "You touch one object that is no larger than 10 feet in any dimension. The object sheds bright light.", mech: { resolution: "utility" } });
  assert.equal(light.tone, "unread");
  assert.match(light.read, /no level to read/);
  assert.ok(light.factors.some((factor) => factor.id === "range"));
});

await test("a condition that takes a creature out of the fight at 1st level is flagged, with the repeat save offered", () => {
  const advice = adviseHomebrew("spell", "", { level: 1, range: "60 feet", duration: "Concentration, up to 1 minute", concentration: true, desc: "A creature must succeed on a Wisdom saving throw or be paralyzed for the duration.", mech: { resolution: "save", save: "wis", condition: { name: "paralyzed" } } });
  assert.equal(advice.factors.find((factor) => factor.id === "conditions").verdict, "high");
  assert.ok(advice.suggestions.some((line) => /repeat the save/.test(line)));
});

await test("a damage spell that always lands is flagged above 1st level", () => {
  const advice = adviseHomebrew("spell", "", { level: 4, range: "120 feet", duration: "Instantaneous", desc: "A beam strikes one creature you can see for 10d8 force damage.", mech: { resolution: "auto", damageType: "force", dice: { base: "10d8", baseLevel: 4 } } });
  assert.ok(advice.suggestions.some((line) => /always lands/.test(line)), JSON.stringify(advice.suggestions));
});

// ---- items ----

const sword = (bonus, rarity, extra = {}) => ({ desc: "A fine blade.", itemKind: "magic_item", rarity, requiresAttunement: false, weapon: { name: "Longsword", base: "Longsword" }, weaponRiders: { bonus }, ...extra });

await test("a +1 sword reads uncommon and is priced in the uncommon band", () => {
  const advice = adviseHomebrew("item", "Moonlit Blade", sword(1, "uncommon"));
  assert.equal(itemReadRarity(readItem(sword(1, "uncommon")), BALANCE_BASELINES.items), "uncommon");
  assert.match(advice.read, /Reads as uncommon, as it is marked, worth about 101 to 500 gp\./);
  assert.ok(advice.factors.some((factor) => factor.id === "weaponBonus" && factor.push !== undefined));
});

await test("a +3 sword with fire dice marked common reads far above it, with a suggestion and a price", () => {
  const strong = sword(3, "common", { weaponRiders: { bonus: 3, extra: [{ dice: "2d6", type: "fire" }] } });
  const advice = adviseHomebrew("item", "Sunbrand", strong);
  assert.equal(advice.tone, "over");
  assert.match(advice.read, /though it is marked common/);
  assert.ok(advice.suggestions.length);
  assert.ok(RARITIES.indexOf(itemReadRarity(readItem(strong), BALANCE_BASELINES.items)) >= 2);
});

await test("a strong item that asks no attunement is told most items like it do", () => {
  const ring = { desc: "", itemKind: "magic_item", rarity: "rare", requiresAttunement: false, effects: [{ kind: "ac_bonus", amount: 2 }, { kind: "save_bonus", amount: 2 }, { kind: "resistance", types: ["fire", "cold"] }] };
  const advice = adviseHomebrew("item", "Ring of Wards", ring);
  const attune = advice.factors.find((factor) => factor.id === "attunement");
  assert.equal(attune.verdict, "high", JSON.stringify(advice));
  assert.ok(advice.suggestions.some((line) => /attunement/.test(line)));
});

await test("an item whose power is only in its words is not weighed, and says how to make it weighed", () => {
  const advice = adviseHomebrew("item", "Lucky Coin", { desc: "Once a day you may reroll a die.", itemKind: "magic_item", rarity: "rare" });
  assert.equal(advice.tone, "unread");
  assert.match(advice.read, /lives in its words/);
});

await test("price bands follow the rarity, halved for something used up; a legendary item has none", () => {
  assert.deepEqual(priceBand("common", false), { low: 50, high: 100 });
  assert.deepEqual(priceBand("rare", false), { low: 501, high: 5000 });
  assert.deepEqual(priceBand("rare", true), { low: 251, high: 2500 });
  assert.equal(priceBand("legendary", false), null);
  const potion = adviseHomebrew("item", "Potion of Mending", { desc: "", itemKind: "magic_item", rarity: "", heals: "4d4+4" });
  assert.match(potion.read, /Reads as \w+/);
});

// ---- feats ----

await test("+1 to a score and two benefits is about one feat; nothing is worth nothing; a pile of grants is too much", () => {
  const usual = { desc: "Increase your Dexterity score by 1, to a maximum of 20. You can stand up from prone using only 5 feet of movement. You have advantage on checks to climb." };
  assert.ok(Math.abs(featWorth(readFeat(usual)) - 1) <= 0.35, String(featWorth(readFeat(usual))));
  assert.equal(adviseHomebrew("feat", "", usual).tone, "typical");
  const empty = adviseHomebrew("feat", "", { desc: "" });
  assert.equal(empty.tone, "unread");
  const pile = {
    desc: "Increase one ability score of your choice by 2. You gain proficiency in three skills of your choice. You can cast misty step once.",
    effects: [{ kind: "ac_bonus", amount: 1 }, { kind: "resistance", types: ["fire", "cold"] }],
    uses: { count: 2, recharge: "short", action: "bonus", effect: { kind: "damage", dice: "3d8", type: "force", save: "dex" } },
  };
  const advice = adviseHomebrew("feat", "", pile);
  assert.equal(advice.tone, "over");
  assert.match(advice.read, /Worth about [\d.]+ ability score increases/);
  assert.ok(advice.suggestions.length >= 2);
  const worth = advice.factors.find((factor) => factor.id === "worth");
  assert.ok(worth.median && worth.range, "compared with the pack's feats");
});

// ---- never a refusal ----

await test("garbage in reads as nothing to weigh and never throws", () => {
  for (const kind of ["spell", "item", "feat"]) {
    for (const data of [{}, { level: "x", mech: 5, effects: "no", uses: [], weaponRiders: { bonus: "lots" } }, { desc: 42, rarity: null }]) {
      const advice = adviseHomebrew(kind, "", data);
      assert.ok(typeof advice.read === "string" && advice.read.length > 0);
    }
  }
});

await test("the words go through the reader's translator", () => {
  const seen = [];
  adviseHomebrew("spell", "", fireball(1), (key, vars) => {
    seen.push(key);
    return key.replace(/\{(\w+)\}/g, (_, name) => String(vars?.[name] ?? ""));
  });
  assert.ok(seen.includes("Reads as {read}, though it is {own}."));
});

// ---- calibration, with the content pack ----

if (hasPack) {
  process.env.CONTENT_DB_PATH = packPath;
  const { balanceBaselines } = await import("./build-balance-baselines.mjs");
  const { DatabaseSync } = await import("node:sqlite");
  const { spellMechFor, parseSpellMech } = await import("../src/lib/srd/spell-mechanics.ts");
  const { itemMechanicsOf } = await import("../src/lib/workshop/catalog-mechanics.ts");
  const { packFeatText } = await import("../src/lib/srd/feat-text.ts");
  const { LEVEL_UP_DOCUMENTS } = await import("../src/lib/content/needs-logic.ts");
  const db = new DatabaseSync(packPath, { readOnly: true });

  await test("the shipped baselines are the ones the content pack builds (node scripts/build-balance-baselines.mjs)", async () => {
    const built = await balanceBaselines(packPath);
    assert.deepEqual(JSON.parse(JSON.stringify(built)), BALANCE_BASELINES);
  });

  await test("SRD 5.1's damage and healing spells read as their own level most of the time, and nearly always within one", () => {
    let read = 0;
    let exact = 0;
    let near = 0;
    for (const row of db.prepare("SELECT name, level, concentration, data_json FROM spells WHERE document_slug = 'wotc-srd'").all()) {
      const data = JSON.parse(row.data_json);
      const mech = spellMechFor([row.name]) ?? parseSpellMech({ desc: data.desc ?? "", higherLevel: data.higher_level ?? "", duration: data.duration ?? "" });
      const level = spellReadLevel(readSpell({ level: row.level, desc: data.desc ?? "", higher_level: data.higher_level ?? "", range: data.range ?? "", duration: data.duration ?? "", concentration: row.concentration === 1, runsAs: row.name, ...(mech ? { mech } : {}) }), BALANCE_BASELINES.spells);
      if (level === null) continue;
      read += 1;
      if (level === row.level) exact += 1;
      if (Math.abs(level - row.level) <= 1) near += 1;
    }
    console.log(`      spells: ${read} of the SRD's spells deal damage or heal and are read; ${Math.round((exact / read) * 100)}% read as their own level, ${Math.round((near / read) * 100)}% within one`);
    assert.ok(read >= 55, String(read));
    assert.ok(exact / read >= 0.45, `${exact}/${read}`);
    assert.ok(near / read >= 0.78, `${near}/${read}`);
  });

  await test("SRD 5.1's magic items with mechanics read as their own rarity often, and nearly always within one step", () => {
    let read = 0;
    let exact = 0;
    let near = 0;
    for (const row of db.prepare("SELECT name, kind, rarity, document_slug, data_json FROM items WHERE kind = 'magic_item' AND document_slug = 'wotc-srd'").all()) {
      const data = JSON.parse(row.data_json);
      const item = readItem({ desc: data.desc ?? "", rarity: row.rarity, ...(itemMechanicsOf({ name: row.name, source: row.document_slug, kind: row.kind, data }) ?? {}) }, row.name);
      if (!item.weighed || !item.rarity) continue;
      const rarity = itemReadRarity(item, BALANCE_BASELINES.items);
      read += 1;
      const off = Math.abs(RARITIES.indexOf(rarity) - RARITIES.indexOf(item.rarity));
      if (off === 0) exact += 1;
      if (off <= 1) near += 1;
    }
    console.log(`      items: ${read} SRD magic items carry mechanics the table runs; ${Math.round((exact / read) * 100)}% read as their own rarity, ${Math.round((near / read) * 100)}% within one step`);
    assert.ok(read >= 120, String(read));
    assert.ok(exact / read >= 0.4, `${exact}/${read}`);
    assert.ok(near / read >= 0.85, `${near}/${read}`);
  });

  await test("the pack's feats mostly read as about one ability score increase", () => {
    const rows = db.prepare("SELECT name, document_slug, data_json FROM feats").all().filter((row) => !LEVEL_UP_DOCUMENTS.has(row.document_slug));
    const one = rows.filter((row) => {
      const text = packFeatText(JSON.parse(row.data_json));
      const worth = featWorth(readFeat({ desc: text.desc }));
      return worth >= 0.45 && worth <= 1.6;
    }).length;
    console.log(`      feats: ${Math.round((one / rows.length) * 100)}% of ${rows.length} pack feats read as about one ability score increase`);
    assert.ok(one / rows.length >= 0.7, `${one}/${rows.length}`);
  });
} else {
  console.log("  (no content pack: the calibration against SRD 5.1's own spells, items and feats is skipped)");
}

console.log(`balance advisor: ${passed} tests passed.`);
