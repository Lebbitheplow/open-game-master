// What an adventure leaves its heroes, as the arc run of 2026-12-28 left it
// (#39): five acts, two bosses, level 10, a hundred gold each and not one
// magic item. The server leaves the treasure now and the storyteller tells it.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";
import { aiEngine, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { revertTurn } from "./lib/sweep-lifecycle.mjs";

const { test, finish } = suite("test-enforce-treasure");
const { WONDERS, actBossFell, carriesCoin, hoardGold, hoardItems, partyTier } = await import("../src/lib/dm/hoard-logic.ts");
const { leaveActHoard, treasureCall, treasureCalls } = await import("../src/lib/dm/hoard.ts");
const { itemMoves } = await import("../src/lib/dm/item-claims-logic.ts");
const { foeIsBoss } = await import("../src/lib/dm/arc-logic.ts");
const { magicItemNamed, matchMagicItem, isMagicItem } = await import("../src/lib/srd/magic-items.ts");
const { matchWeapon } = await import("../src/lib/srd/weapons.ts");
const { matchArmor } = await import("../src/lib/srd/armor.ts");
const { magicItemBonus } = await import("../src/lib/srd/item-row.ts");
const { applyEncounterCall } = await import("../src/lib/dm/encounter-tools.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { getActiveEncounter, listEnemies, patchEnemyHp } = await import("../src/lib/db/encounters.ts");
const { listMessagesPage } = await import("../src/lib/db/messages.ts");
const { listOpenItemProposals } = await import("../src/lib/db/item-proposals.ts");
const { setDmMode, setStoryArc } = await import("../src/lib/db/campaigns.ts");

const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const ARC = {
  premise: "The Waste wakes.",
  stakes: "All water.",
  acts: 1,
  beats: [
    { act: 1, text: "Search the sub-chamber.", status: "active" },
    { act: 1, text: "Face the warden.", status: "pending" },
  ],
  saga: {
    title: "The Lamps",
    plannedActs: 2,
    sagaIndex: 1,
    finaleBoss: { name: "The Curator", detail: "" },
    sketches: [
      { act: 1, milestone: "Open the cistern", boss: { name: "Warden Ibbeth", detail: "" }, allies: [], hooks: [], status: "detailed" },
      { act: 2, milestone: "End it", boss: { name: "The Curator", detail: "" }, allies: [], hooks: [], status: "sketch" },
    ],
  },
};

async function table(settings = {}, more = {}) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false, ...settings }, ...more });
  const fighter = world.addHero({ name: "Sarnivax", class: "fighter", level: 3, maxHp: 30, gold: 10, abilities: { str: 16, dex: 12 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1, equipped: true }, { name: "Chain Mail", qty: 1, equipped: true }] });
  const wizard = world.addHero({ user: world.addUser("ode"), name: "Ode", class: "wizard", level: 3, maxHp: 18, gold: 10, abilities: { int: 17, str: 8, dex: 14 }, equipment: [{ name: "Quarterstaff", qty: 1 }] });
  setStoryArc(world.campaignId, ARC);
  const heroes = () => [fighter, wizard].map((hero) => world.sheet(hero.id));
  const gold = () => heroes().map((hero) => hero.gold);
  const magic = () => heroes().flatMap((hero) => hero.equipment.filter((item) => isMagicItem(item) || magicItemBonus(item.name)).map((item) => item.name));
  const notes = () => listMessagesPage(world.campaignId, 0, 60).filter((message) => message.authorType === "system").map((message) => message.content);
  // A fight the storyteller opens, wins and ends, as the turn loop runs it.
  const win = (roster, outcome = "victory") => {
    const turn = createDmTurn(world.campaignId, [], "ai");
    const run = (name, args) => {
      const sheets = listSheets(world.campaignId);
      return applyEncounterCall(world.campaign(), turn, name, JSON.stringify(args), sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])), { realDiceUserIds: new Set(), toolCallId: null }).result;
    };
    const opened = run("start_encounter", { enemies: roster });
    assert.equal(opened.error, undefined, JSON.stringify(opened));
    if (outcome === "victory") {
      for (const enemy of listEnemies(getActiveEncounter(world.campaignId).id)) {
        patchEnemyHp(enemy.id, 0, "dead");
      }
    }
    return { turn, ended: run("end_encounter", { outcome }) };
  };
  return { world, fighter, wizard, heroes, gold, magic, notes, win };
}

const coins = (hero) => hero.gold * 100 + (hero.silver ?? 0) * 10 + (hero.copper ?? 0);

await test("every wonder a hoard may hold is one the engine runs, by its name", () => {
  for (const { name, rarity } of WONDERS) {
    assert.ok(magicItemNamed(name), name);
    assert.ok(["uncommon", "rare", "very rare"].includes(rarity), name);
  }
  assert.equal(new Set(WONDERS.map(({ name }) => name)).size, WONDERS.length);
});

await test("a hoard holds things its heroes can use, a different one for each, for whoever has least", async () => {
  const { heroes } = await table();
  const [fighter, wizard] = heroes();
  const cleric = { ...wizard, id: "c", class: "cleric", classes: [{ id: "cleric", level: 3 }], abilities: { ...wizard.abilities, int: 10, wis: 16 }, spellcasting: { ...wizard.spellcasting, ability: "wis" } };
  const rich = { ...fighter, id: "rich", equipment: [...fighter.equipment, { name: "Cloak of Protection", qty: 1 }, { name: "Longsword +1", qty: 1 }] };
  const party = [fighter, wizard, cleric, rich];
  const seen = new Set();
  for (let seed = 1; seed < 400; seed += 1) {
    for (const tier of [1, 2, 3, 4]) {
      const finds = hoardItems(party, tier, seeded(seed * 7 + tier));
      assert.equal(finds.length, tier === 4 ? 3 : 2);
      assert.equal(new Set(finds.map(({ characterId }) => characterId)).size, finds.length);
      assert.equal(new Set(finds.map(({ item }) => item)).size, finds.length);
      assert.ok(tier === 4 || !finds.some(({ characterId }) => characterId === "rich"), "the one with two waits");
      for (const { characterId, item } of finds) {
        seen.add(item);
        const hero = party.find(({ id }) => id === characterId);
        assert.notEqual(item, "Cloak of Protection", "the party has one");
        const arms = matchWeapon({ name: item }) ?? matchArmor({ name: item });
        if (magicItemBonus(item) && arms) {
          assert.ok(hero.equipment.some((held) => (matchWeapon(held) ?? matchArmor(held))?.name === arms.name), `${item} for ${hero.name}`);
          assert.ok(matchArmor({ name: item }) ? magicItemBonus(item) < tier || tier > 2 : magicItemBonus(item) <= tier + 1);
        } else {
          const needs = matchMagicItem({ name: item }).attunedBy;
          assert.ok(!needs?.classes || needs.classes.includes(hero.class), `${item} for a ${hero.class}`);
          assert.ok(!needs?.spellcaster || hero.spellcasting, `${item} for a ${hero.class}`);
        }
      }
    }
  }
  assert.ok(seen.has("Longsword +1") && seen.has("Pearl of Power") && seen.size > 25, [...seen].join(", "));
  assert.deepEqual([1, 4, 5, 10, 11, 17].map((level) => partyTier([{ level }])), [1, 1, 2, 2, 3, 4]);
  for (let seed = 1; seed < 50; seed += 1) {
    assert.ok(hoardGold(1, false, seeded(seed)) >= 40 && hoardGold(1, false, seeded(seed)) <= 240);
    assert.ok(hoardGold(1, true, seeded(seed)) >= 4 && hoardGold(1, true, seeded(seed)) <= 24);
  }
});

await test("the boss is the act's own, and the last act's is the saga's", () => {
  const fell = (act, ...names) => actBossFell(ARC, act, names, foeIsBoss);
  assert.equal(fell(1, "Bandit", "Warden Ibbeth"), true);
  assert.equal(fell(1, "The Curator"), false, "act two's boss");
  assert.equal(fell(2, "The Curator, unmade"), true);
  assert.equal(fell(1, "Warden"), false, "a warden at the gate is not her");
  assert.deepEqual(["humanoid", "undead", "beast", "ooze", "construct"].map(carriesCoin), [true, true, false, false, false]);
});

await test("a won fight leaves the foes' purse on the sheets and tells the storyteller so; wolves leave none", async () => {
  const { heroes, magic, notes, win } = await table();
  const before = heroes().map(coins);
  const { ended } = win([{ monster: "bandit", count: 2 }]);
  const after = heroes().map(coins);
  const share = after[0] - before[0];
  assert.ok(share >= 200 && share <= 1200, String(share));
  assert.equal(after[1] - before[1], share, "shared evenly");
  assert.match(ended.treasure, /put it on their sheets: do not grant, pay or roll any of it again/);
  assert.equal(notes().filter((note) => /^Found on the fallen: .+ each\.$/.test(note)).length, 1, notes().join(" | "));
  assert.deepEqual(magic(), []);
  const wolves = win([{ monster: "wolf", count: 2 }]);
  assert.equal(wolves.ended.treasure, undefined);
  const fled = win([{ monster: "bandit", count: 2 }], "party_fled");
  assert.equal(fled.ended.treasure, undefined);
  assert.deepEqual(heroes().map(coins), after);
});

await test("the act's boss leaves the act's hoard, once, and the act's close leaves it where no boss fell", async () => {
  const { world, gold, magic, notes, win } = await table();
  const { ended, turn } = win([{ monster: "bandit-captain", displayName: "Warden Ibbeth", name: "Warden Ibbeth" }]);
  assert.match(ended.treasure, /for (Sarnivax|Ode)\. The server has put it/);
  assert.equal(magic().length, 1, magic().join());
  assert.ok(gold().every((purse) => purse >= 30 && purse <= 130), gold().join());
  assert.ok(notes().some((note) => /^Treasure of Act I: .+ gp, .+ each; .+ for (Sarnivax|Ode)\.$/.test(note)), notes().join(" | "));
  const paid = [gold(), magic()];
  assert.equal(leaveActHoard(world.campaignId, "", 1, 1), null, "found already");
  assert.deepEqual([gold(), magic()], paid);
  // The narration's telling is not a find nobody recorded.
  const moves = itemMoves(treasureCalls(world.campaign(), turn.id));
  assert.ok(moves.some((move) => move.money && move.who === "*") && moves.some((move) => move.item === magic()[0]), JSON.stringify(moves));
  assert.match(leaveActHoard(world.campaignId, "", 2, 1), /do not grant/);
  assert.equal(magic().length, 2);
});

await test("a turn taken back gives its hoard back to the act", async () => {
  const { world, gold, magic } = await table();
  const turn = createDmTurn(world.campaignId, [], "ai");
  assert.ok(leaveActHoard(world.campaignId, turn.id));
  assert.equal(magic().length, 1);
  await revertTurn(world, turn.id);
  assert.deepEqual([gold(), magic()], [[10, 10], []]);
  assert.ok(leaveActHoard(world.campaignId, ""), "still there to find");
});

await test("the storyteller's roll_treasure finds the act's hoard, and a purse the fight left is not rolled twice", async () => {
  const { world, magic, gold, win } = await table();
  const engine = await aiEngine(world);
  const { result: found } = await engine.invoke("roll_treasure", { cr: 3, reason: "the drowned chest" });
  assert.match(found.treasure ?? "", /put it on their sheets/, JSON.stringify(found));
  assert.equal(magic().length, 1);
  const { turn } = win([{ monster: "bandit", count: 1 }]);
  const paid = gold();
  assert.equal(treasureCall(world.campaign(), turn, { cr: 0.125, individual: true }).repeat, true);
  assert.equal(treasureCall(world.campaign(), turn, { cr: 3 }), null, "a second hoard of the act is the storyteller's own to roll");
  assert.deepEqual(gold(), paid);
});

await test("the storyteller reads where the act's treasure lies until the party has found it, and again when the finding is taken back", async () => {
  const model = await fakeModel();
  const { world, fighter } = await table();
  model.pointAt(world);
  const [act1, act2] = ARC.saga.sketches;
  const lies = async (arc) => {
    setStoryArc(world.campaignId, arc);
    model.script([reply({ text: "Water drips somewhere below the grating, and the lamp hisses." })]);
    await model.turn(world, "I look about.", fighter.id, fighter.userId);
    const said = model.requests.at(-1).messages.map((message) => String(message.content)).join("\n");
    return said.match(/This act's treasure, not found yet: [^\n]*/)?.[0] ?? null;
  };
  const written = { ...ARC, saga: { ...ARC.saga, sketches: [{ ...act1, treasure: "the founder's iron coffer, under the sub-chamber's altar." }, act2] } };
  assert.equal(await lies(written), "This act's treasure, not found yet: the founder's iron coffer, under the sub-chamber's altar. When the party comes to it, call roll_treasure and tell them finding it.");
  assert.match(await lies(ARC), /with what Warden Ibbeth keeps\. When/, "a plan written before it was asked for");
  const finding = createDmTurn(world.campaignId, [], "ai");
  assert.match(treasureCall(world.campaign(), finding, { cr: 3 }).treasure, /Tell the party finding it/);
  assert.equal(await lies(written), null, "it has been found");
  model.close();
});

await test("a person who runs the game hands out their own treasure, and a table that approves its items is offered it", async () => {
  const human = await table();
  setDmMode(human.world.campaignId, "human", human.world.owner.id);
  assert.equal(human.win([{ monster: "bandit", count: 2 }]).ended.treasure, undefined);
  assert.equal(leaveActHoard(human.world.campaignId, "", 1, 1), null);
  assert.deepEqual(human.gold(), [10, 10]);
  const asked = await table({ inventoryApprovals: true });
  assert.match(leaveActHoard(asked.world.campaignId, "", 1, 1), /offered it to the players/);
  assert.deepEqual([asked.gold(), asked.magic()], [[10, 10], []]);
  assert.equal(listOpenItemProposals(asked.world.campaignId).length, 3);
});

await finish();
