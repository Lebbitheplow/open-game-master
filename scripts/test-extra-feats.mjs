// A feat beyond what the character earned, given whole and taken back whole
// (issue 1542, src/lib/srd/extra-feats.ts). Pure: the catalog is the shipped
// feats, read as the table reads them.
import assert from "node:assert/strict";
import { register } from "node:module";
import { suite } from "./lib/enforce-harness.mjs";
import { heroInput } from "./lib/enforce-world.mjs";

register("./lib/register-routes.mjs", import.meta.url);
const { test, finish } = suite("test-extra-feats");
const x = await import("../src/lib/srd/extra-feats.ts");
const { extraFeatContextFor } = await import("../src/lib/characters/extra-feats.ts");
const { featSpellAbility } = await import("../src/lib/srd/feat-spells.ts");
const { extraFeatsSchema } = await import("../src/lib/schemas/sheet.ts");

const context = extraFeatContextFor([]);
const table = "table-1";
const gm = { by: "Mara", campaignId: table };
const hero = (over = {}) => heroInput({ class: "fighter", maxHp: 44, abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 9 }, ...over });
// The keys a give and a take must leave as they were.
const strip = (sheet) => JSON.parse(JSON.stringify({ ...sheet, extraFeats: sheet.extraFeats?.length ? sheet.extraFeats : undefined, featChoices: Object.keys(sheet.featChoices ?? {}).length ? sheet.featChoices : undefined }));
const give = (sheet, feat, over = {}, level = 5) => {
  const out = x.changeExtraFeats(sheet, level, { give: [{ feat, ...over }] }, gm, context);
  assert.equal(out.ok, true, out.problems?.join("; "));
  return out.sheet;
};
const take = (sheet, feat, damageType, level = 5) => {
  const out = x.changeExtraFeats(sheet, level, { take: [{ feat, damageType }] }, gm, context);
  assert.equal(out.ok, true, out.problems?.join("; "));
  return out.sheet;
};

const KINDS = [
  ["Tough brings two hit points a level", "Tough", {}, (after, before) => assert.equal(after.maxHp, before.maxHp + 10)],
  ["a half-feat raises the score picked", "Athlete", { ability: "dex" }, (after) => assert.deepEqual([after.abilities.dex, after.abilities.str], [15, 16])],
  ["Resilient raises the score and trains its save", "Resilient", { ability: "wis" }, (after) => assert.deepEqual([after.abilities.wis, after.proficiencies.saves], [13, ["wis"]])],
  ["Skilled trains what was picked", "Skilled", { picks: { skills: ["arcana", "stealth"], tools: ["thieves' tools"] } }, (after) => assert.deepEqual([after.proficiencies.skills, after.proficiencies.tools], [["arcana", "stealth"], ["thieves' tools"]])],
  ["Linguist teaches three languages and its point", "Linguist", { picks: { languages: ["Elvish", "Dwarvish", "Orc"] } }, (after) => assert.deepEqual([after.proficiencies.languages, after.abilities.int], [["Common", "Elvish", "Dwarvish", "Orc"], 11])],
  ["Magic Initiate opens spell lists for a fighter", "Magic Initiate", { picks: { list: "wizard", cantrips: ["Light", "Mage Hand"], spells: ["Shield"] } }, (after) => {
    assert.deepEqual(after.spellcasting.cantrips, ["Light", "Mage Hand"]);
    assert.ok(after.spellcasting.known.includes("Shield"));
    assert.equal(featSpellAbility({ ...after, level: 5 }, "Shield"), "int");
  }],
  ["Elemental Adept names its type", "Elemental Adept", { picks: { damageType: "fire" } }, (after) => assert.ok(after.features.some((feature) => /fire/i.test(feature.name)))],
];
for (const [name, feat, over, holds] of KINDS) {
  await test(`${name}, and taking it back leaves the sheet as it was.`, () => {
    const before = hero();
    const after = give(before, feat, over);
    assert.deepEqual(after.feats, [feat]);
    assert.equal(after.extraFeats[0].by, "Mara");
    assert.equal(after.extraFeats[0].campaignId, table);
    assert.deepEqual(x.earnedFeats(after), []);
    holds(after, before);
    assert.ok(extraFeatsSchema.safeParse(after.extraFeats).success, "the entry does not fit its own schema");
    assert.deepEqual(strip(take(after, feat, over.picks?.damageType)), strip(before));
  });
}

await test("a Constitution point that turns the modifier moves the hit points of every level, both ways.", () => {
  const before = hero({ abilities: { con: 15 } });
  const after = give(before, "Resilient", { ability: "con" });
  assert.deepEqual([after.abilities.con, after.maxHp], [16, before.maxHp + 5]);
  assert.equal(take(after, "Resilient").maxHp, before.maxHp);
});

await test("what the hero already had stays when a feat that also gives it is taken back.", () => {
  const before = hero({ proficiencies: { saves: ["wis"], skills: ["arcana"], expertise: [], languages: ["Common"], tools: [], armor: [], weapons: [] } });
  const after = give(before, "Resilient", { ability: "wis" });
  assert.deepEqual(after.proficiencies.saves, ["wis"]);
  assert.deepEqual(take(after, "Resilient").proficiencies.saves, ["wis"]);
});

await test("a score at 20 is not raised, and taking the feat back does not lower it.", () => {
  const out = x.giveExtraFeat(hero({ abilities: { str: 20 } }), 5, { feat: "Athlete", ability: "str", by: "" }, context, "lenient");
  assert.equal(out.ok, true);
  assert.equal(out.sheet.abilities.str, 20);
  assert.equal(take(out.sheet, "Athlete").abilities.str, 20);
});

await test("two gifts that give the same thing: taking the first leaves it with the second.", () => {
  const light = give(hero(), "Lightly Armored", { ability: "str" });
  const both = x.giveExtraFeat(light, 5, { feat: "Moderately Armored", ability: "dex", by: "" }, context, "lenient").sheet;
  const left = take(both, "Lightly Armored");
  assert.deepEqual(left.feats, ["Moderately Armored"]);
  assert.equal(left.abilities.str, 16);
  assert.ok(left.proficiencies.armor.includes("medium") && left.proficiencies.armor.includes("shields"), left.proficiencies.armor.join(", "));
});

await test("picks left open are refused in words, and a feat is given once.", () => {
  const open = x.changeExtraFeats(hero(), 5, { give: [{ feat: "Skilled" }] }, gm, context);
  assert.equal(open.ok, false);
  assert.match(open.problems.join(" "), /Skilled/);
  const twice = x.changeExtraFeats(give(hero(), "Alert"), 5, { give: [{ feat: "Alert" }] }, gm, context);
  assert.equal(twice.ok, false);
  assert.match(twice.problems.join(" "), /Alert/);
  assert.equal(x.changeExtraFeats(hero(), 5, { give: [{ feat: "Not A Feat" }] }, gm, context).ok, false);
});

await test("Elemental Adept again for another type is allowed, and each is taken back by its type.", () => {
  const both = give(give(hero(), "Elemental Adept", { picks: { damageType: "fire" } }), "Elemental Adept", { picks: { damageType: "cold" } });
  assert.equal(both.feats.length, 2);
  const cold = take(both, "Elemental Adept", "fire");
  assert.deepEqual(cold.extraFeats.map((entry) => entry.picks.damageType), ["cold"]);
  assert.deepEqual(cold.feats, ["Elemental Adept"]);
});

await test("a sheet holds ten extra feats and says so at the eleventh.", () => {
  const ten = ["Tough", "Alert", "Lucky", "Charger", "Mobile", "Sentinel", "Sharpshooter", "Skulker", "Healer", "Dungeon Delver"].reduce((sheet, feat) => give(sheet, feat), hero());
  const over = x.changeExtraFeats(ten, 5, { give: [{ feat: "Savage Attacker" }] }, gm, context);
  assert.equal(over.ok, false);
  assert.match(over.problems[0], /10 extra feats/);
});

await test("a whole list written over the feats gives what is new, and takes back what an extra gave.", () => {
  const before = hero({ feats: ["Alert"] });
  const written = x.writeFeatList(before, 5, ["Alert", "Tough"], gm, context);
  assert.equal(written.maxHp, before.maxHp + 10);
  assert.deepEqual(x.earnedFeats(written), ["Alert"]);
  const back = x.writeFeatList(written, 5, ["Alert"], gm, context);
  assert.deepEqual(strip(back), strip(before));
  // An earned feat gone is the name alone.
  assert.deepEqual(x.writeFeatList(written, 5, ["Tough"], gm, context).feats, ["Tough"]);
});

await test("who a seat lets a feat in for: its own story, this table's own gift, one let in before.", () => {
  const brought = [{ feat: "Tough", by: "Ada" }, { feat: "Alert", by: "Mara", campaignId: table }, { feat: "Lucky", by: "Ada", allowedAt: [table] }];
  const states = (rule) => x.seatedExtras(brought, { campaignId: table, ownStory: false, ...rule }).map((entry) => entry.state ?? "in");
  assert.deepEqual(states({}), ["waiting", "in", "in"]);
  assert.deepEqual(states({ ownStory: true }), ["in", "in", "in"]);
  assert.deepEqual(states({ campaignId: "elsewhere" }), ["waiting", "waiting", "waiting"]);
  // What was decided on the seat it replaces stands, and that table's gifts stay.
  const held = [{ feat: "Tough", by: "Ada", state: "out" }, { feat: "Healer", by: "Mara", campaignId: table, gave: {} }];
  const again = x.seatedExtras([brought[0]], { campaignId: table, ownStory: false, held });
  assert.deepEqual(again.map((entry) => [entry.feat, entry.state ?? "in"]), [["Tough", "out"], ["Healer", "in"]]);
});

await test("a file or a bundle carries the feat and not the tables that let it in.", () => {
  const sheet = { extraFeats: [{ feat: "Tough", by: "Mara", campaignId: table, allowedAt: ["b"], gave: {} }, { feat: "Alert", by: "Ada", state: "waiting" }] };
  assert.deepEqual(x.travellingExtras(sheet).extraFeats, [{ feat: "Tough", by: "Mara", gave: {} }]);
});

const g = await import("../src/lib/characters/gift-draft-logic.ts");
const draftOf = (over) => ({ ...g.NO_GIFTS, ...over });

await test("a feat held for two damage types is never taken back by a guess.", () => {
  const both = give(give(hero(), "Elemental Adept", { picks: { damageType: "fire" } }), "Elemental Adept", { picks: { damageType: "cold" } });
  const asked = x.changeExtraFeats(both, 5, { take: [{ feat: "Elemental Adept" }] }, gm, context);
  assert.equal(asked.ok, false);
  assert.match(asked.problems.join(), /fire, cold/);
  // Held once, its name is enough.
  assert.deepEqual(take(take(both, "Elemental Adept", "cold"), "Elemental Adept").feats, []);
});

await test("an editor's draft sends only what changed, with blank picks left out.", () => {
  assert.equal(g.giftChangeOf(g.NO_GIFTS), null);
  const draft = draftOf({
    give: [
      { id: "1", feat: "Linguist", picks: { languages: ["", "Elvish"], tools: [] } },
      { id: "2", feat: "Resilient", ability: "wis" },
    ],
    take: [{ feat: "Elemental Adept", by: "Mara", picks: { damageType: "fire" } }],
  });
  assert.deepEqual(g.giftChangeOf(draft), {
    give: [{ feat: "Linguist", picks: { languages: ["Elvish"] } }, { feat: "Resilient", ability: "wis" }],
    take: [{ feat: "Elemental Adept", damageType: "fire" }],
  });
});

await test("Allow and Leave out answer one question: one mark lifts the other.", () => {
  const entry = { feat: "Tough", by: "Ada", state: "waiting" };
  const allowed = g.markExtra(g.NO_GIFTS, "allow", entry, true);
  assert.equal(g.isMarked(allowed, "allow", entry), true);
  const out = g.markExtra(allowed, "leaveOut", entry, true);
  assert.deepEqual([g.isMarked(out, "allow", entry), g.isMarked(out, "leaveOut", entry)], [false, true]);
  assert.deepEqual(g.markExtra(out, "leaveOut", entry, false), g.NO_GIFTS);
});

await test("a choosing half-feat starts on a score it can still raise, and any other on none.", () => {
  const abilities = { str: 20, dex: 14, con: 14, int: 10, wis: 12, cha: 9 };
  assert.equal(g.giveDraftOf("1", "Athlete", abilities, "").ability, "dex");
  assert.equal(g.giveDraftOf("1", "Tough", abilities, "").ability, undefined);
});

await test("each new feat is weighed against the hero the ones above it leave.", () => {
  const before = give(hero(), "Tough");
  const draft = draftOf({ give: [{ id: "1", feat: "Resilient", ability: "wis" }, { id: "2", feat: "Alert" }], take: [before.extraFeats[0]] });
  const { steps, last } = g.sheetsMet(before, 5, draft, context);
  assert.deepEqual(steps.map(({ met, after }) => [met.feats, after.feats]), [[[], ["Resilient"]], [["Resilient"], ["Resilient", "Alert"]]]);
  assert.deepEqual([last.maxHp, last.abilities.wis], [before.maxHp - 10, 13]);
});

await test("a prerequisite is read against the sheet as it stands.", () => {
  assert.equal(g.giftPrerequisite(hero(), 5, "Strength 13 or higher").state, "met");
  assert.equal(g.giftPrerequisite(hero({ abilities: { ...hero().abilities, str: 8 } }), 5, "Strength 13 or higher").state, "unmet");
});

finish();
