// A fight a companion's automatic turn wins is paid once, to everyone at it
// (issues 1491 and 1492). The server's swing for a companion
// (src/lib/dm/encounter-tools.ts companionAutoAct) handed pc_attack the
// companion's sheet alone, so the victory that blow brought paid the whole
// fight's XP to the companion. The close of the DM turn then walked on the
// copy of the fight it read before the swing, wrote it back as running, and
// the narrator's end_encounter paid the fight a second time.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-companion-victory-xp");

const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { insertCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { createCompanionUser } = await import("../src/lib/db/users.ts");
const { createSheet, markSheetAsCompanion, setCompanionCommander } = await import("../src/lib/db/sheets.ts");
const { createDmTurn, getDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { getEncounter } = await import("../src/lib/db/encounters.ts");
const tools = await import("../src/lib/dm/encounter-tools.ts");
const { registerDmWaker } = await import("../src/lib/dm/wake.ts");

registerDmWaker(() => {});

// Kara and Bram, two players' characters, then Tamsin, a companion the GM
// plays, against one goblin at 1 hit point standing next to her. Kara and
// Bram end their turns, and the turn is Tamsin's.
async function table() {
  const world = await openWorld({ campaign: { maxPlayers: 8 } });
  const kit = await combatKit(world);
  const kara = world.addHero({ name: "Kara", abilities: { dex: 10, con: 10, wis: 10 } });
  const bram = world.addHero({ name: "Bram", abilities: { dex: 10, con: 10, wis: 10 } });
  const bot = createCompanionUser("Tamsin");
  const made = createSheet(world.campaignId, bot.id, 1, {
    ...world.sheet(kara.id),
    name: "Tamsin",
    class: "ranger",
    level: 1,
    abilities: { str: 16, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    proficiencies: TRAINED,
    equipment: [{ name: "Longsword", qty: 1 }],
    hitDice: { die: "d10", total: 1, spent: 0 },
  }, undefined, { companion: true });
  markSheetAsCompanion(made.id, "party", "steady");
  setCompanionCommander(made.id, null);
  await kit.fight(1, { heroFaces: { [kara.id]: 19, [bram.id]: 18, [made.id]: 15 }, enemyFace: 1 });
  const [goblin] = world.enemies();
  kit.setEnemy(goblin.id, { currentHp: 1 });
  kit.place(made.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  assert.equal(kit.endTurn(world.owner.id), true, "Kara's turn ends");
  assert.equal(kit.endTurn(world.sheet(bram.id).userId), true, "Bram's turn ends");
  const encounter = world.encounter();
  assert.equal(encounter.order[encounter.turnIndex].characterId, made.id, "the turn is Tamsin's");
  return { world, kit, kara: world.sheet(kara.id), bram: world.sheet(bram.id), tamsin: world.sheet(made.id), goblin: world.enemies()[0], encounterId: encounter.id };
}

// A DM turn whose model played nothing for Tamsin: its narration posted and
// the turn order settled, as finalize() does. The backstop takes her swing.
function dmTurnEnds(world) {
  const turn = createDmTurn(world.campaignId, [], "ai");
  insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "dm", content: "The goblin wavers." });
  // Her d20, then her longsword's d8.
  world.dice(19, 6);
  tools.advanceAfterTurn(world.campaign(), getDmTurn(turn.id));
}

await test("The fight Tamsin's automatic swing wins pays its XP to everyone at it, not to her alone", async () => {
  const { world, kit, kara, bram, tamsin, goblin } = await table();
  const before = new Map([kara, bram, tamsin].map((sheet) => [sheet.id, sheet.xp]));
  assert.ok(goblin.xp > 0, "the goblin is worth XP");
  dmTurnEnds(world);
  assert.equal(kit.enemy(goblin.id)?.status, "dead", "Tamsin's swing felled the goblin");
  const each = Math.floor(goblin.xp / 3);
  for (const sheet of [kara, bram, tamsin]) {
    assert.equal(world.sheet(sheet.id).xp - before.get(sheet.id), each, `${sheet.name}'s share of the fight`);
  }
});

await test("The fight her swing won stays over: the turn does not move on, and end_encounter pays nothing more", async () => {
  const { world, kara, bram, tamsin, encounterId } = await table();
  const told = new Set(listRecentMessages(world.campaignId, 50).map((message) => message.id));
  dmTurnEnds(world);
  assert.equal(world.encounter(), null, "the fight was written back as running");
  assert.equal(getEncounter(encounterId)?.outcome, "victory");
  const after = new Map([kara, bram, tamsin].map((sheet) => [sheet.id, world.sheet(sheet.id).xp]));
  assert.equal(
    listRecentMessages(world.campaignId, 50).some((message) => !told.has(message.id) && /It is now .*'s turn|round \d/i.test(message.content)),
    false,
    "the table was told a turn of the fight that was over",
  );
  const ended = await world.invoke("end_encounter", { outcome: "victory" });
  assert.equal(ended.result?.xpAwarded, undefined, JSON.stringify(ended));
  for (const sheet of [kara, bram, tamsin]) {
    assert.equal(world.sheet(sheet.id).xp, after.get(sheet.id), `${sheet.name} was paid the fight again`);
  }
  assert.equal(world.encounter(), null);
});

await test("A copy of a fight read while it ran does not set it running again once it has ended", async () => {
  const { world, kit, encounterId } = await table();
  const stale = world.encounter();
  const ended = await world.invoke("end_encounter", { outcome: "truce" });
  assert.equal(ended.ok, true, ended.error);
  kit.saveEncounter({ ...stale, round: stale.round + 1 });
  assert.equal(world.encounter(), null, "the stale copy reopened the fight");
  assert.equal(getEncounter(encounterId)?.status, "ended");
  assert.equal(getEncounter(encounterId)?.outcome, "truce");
});

finish();
