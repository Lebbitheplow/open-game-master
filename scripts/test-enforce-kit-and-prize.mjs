// Mixed and scavenged kit, and the prize, in a real fight (issue 1500, part
// 3). A creature whose author wrote into How it fights that its kind is
// armed with more than the block prints fields copies that each hold one of
// those weapons: written into the copy's own stored block as the fight
// starts, and shown in its name. One copy holds the best of them, and it is
// the leader when the fight has one of that kind. The rule is
// src/lib/dm/kit-logic.ts, and scripts/test-kit-logic.mjs drives it alone.
//
// As ruled on the issue: done once, when the fight starts; the code that
// reads attacks sees an ordinary block; no tool, no field and no prompt word
// for the model.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";

const { test: run, finish } = suite("test-enforce-kit-and-prize");
// Every test leaves the table with no fight running, pass or fail, so one
// failure is one failure.
const test = (name, body) =>
  run(name, async () => {
    try {
      await body();
    } finally {
      close();
    }
  });
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { endEncounter, listEnemies, patchEnemyHp } = await import("../src/lib/db/encounters.ts");
const { getBattleMapForEncounter, listTokens } = await import("../src/lib/db/battle-maps.ts");
const { createHomebrewMonster } = await import("../src/lib/bestiary/homebrew-monsters.ts");
const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");
const { subscribe } = await import("../src/lib/events.ts");
const { autoEndOnVictory } = await import("../src/lib/dm/enemy-damage.ts");
const { unnumbered } = await import("../src/lib/dm/encounter-logic.ts");
const { weaponNamed } = await import("../src/lib/srd/weapons.ts");

const world = await openWorld({ gameSettings: { dmMode: "ai" } });
const kit = await combatKit(world);
for (const [name, heroClass] of [["Sword", "fighter"], ["Shield", "cleric"], ["Bow", "ranger"], ["Staff", "wizard"]]) {
  world.addHero({ class: heroClass, level: 5, name });
}

// A raider as its block prints it: a scimitar in hand and a shortbow.
const SCIMITAR = { name: "Scimitar", toHit: 4, damage: "1d6+2", type: "slashing", mode: "melee", reach: 5 };
const SHORTBOW = { name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing", mode: "ranged", range: { normal: 80, long: 320 } };
const SCAVENGED = "Armed with what came to hand: clubs, spears, and one longsword. They rush whoever stands alone.";
const brew = (name, tactics, attacks = [SCIMITAR, SHORTBOW]) => {
  const base = draftFromCr(name, 0.25);
  return createHomebrewMonster(world.owner.id, { ...base, stats: { ...base.stats, attacks, ...(tactics ? { tactics } : {}) } }, "");
};
brew("Ash Raider", SCAVENGED);
brew("Plain Raider", "They rush whoever stands alone.");
brew("Ash Wolf", "Clubs and spears, the author says, of a thing with teeth.", [{ name: "Bite", toHit: 4, damage: "1d6+2", type: "piercing", mode: "melee", reach: 5 }]);

const context = () => {
  const sheets = listSheets(world.campaignId);
  return { campaign: world.campaign(), turn: createDmTurn(world.campaignId, [], "ai"), sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set() };
};
// By the storyteller's own tools, as its turn loop calls them.
const call = (tool, args) => dispatchAdjudication(tool, JSON.stringify(args), context());
const start = (enemies) => call("start_encounter", { enemies, summary: "They come out of the smoke." });
const side = () => listEnemies(world.encounter().id);
function close() {
  const encounter = world.encounter();
  if (encounter) {
    endEncounter(encounter.id, "test");
  }
}
const KIT = ["Club", "Spear", "Longsword"];
const DICE = { Club: "1d4+2", Spear: "1d6+2", Longsword: "1d8+2" };
// A copy armed from the kit, whole: the note, the name, and the attack line.
function assertArmed(enemy) {
  const kit = enemy.stats.kit;
  assert.ok(kit && KIT.includes(kit.weapon), `${enemy.displayName} holds ${JSON.stringify(kit)}`);
  assert.ok(enemy.displayName.endsWith(`, ${kit.weapon.toLowerCase()}`), enemy.displayName);
  assert.equal(unnumbered(enemy.displayName).base, "Ash Raider");
  const [first, second] = enemy.stats.attacks;
  assert.equal(first.name, kit.weapon);
  // The weapon's die, the raider's own bonus and modifier.
  assert.equal(first.toHit, 4);
  assert.equal(first.damage.replace(/\s+/g, ""), DICE[kit.weapon]);
  assert.equal(first.type, weaponNamed(kit.weapon).damage.split(" ")[1]);
  // The bow it also carries is the block's own.
  assert.deepEqual(second, SHORTBOW);
  assert.equal(Boolean(kit.prize), kit.weapon === "Longsword");
}

await test("copies of a kind armed from a list each hold one of its weapons, in their block and in their name", async () => {
  const started = await start([{ monster: "Ash Raider", count: 5 }]);
  assert.equal(started.ok, true, JSON.stringify(started).slice(0, 300));
  const raiders = side();
  assert.equal(raiders.length, 5);
  raiders.forEach(assertArmed);
  // Numbered in one run, as ever: the weapon comes after the number.
  assert.deepEqual(raiders.map((enemy) => unnumbered(enemy.displayName).number).sort(), [1, 2, 3, 4, 5]);
  // The order and the board show the same names.
  const names = raiders.map((enemy) => enemy.displayName).sort();
  assert.deepEqual(world.encounter().order.filter((entry) => entry.kind === "enemy").map((entry) => entry.name).sort(), names);
  const map = getBattleMapForEncounter(world.encounter().id);
  if (map) {
    assert.deepEqual(listTokens(map.id).filter((token) => raiders.some((enemy) => enemy.id === token.refId)).map((token) => token.name).sort(), names);
  }
});

await test("exactly one copy holds the prize, fight after fight", async () => {
  for (let round = 0; round < 6; round += 1) {
    await start([{ monster: "Ash Raider", count: 4 }]);
    const held = side().filter((enemy) => enemy.stats.kit?.prize);
    assert.equal(held.length, 1, `round ${round}`);
    assert.equal(held[0].stats.kit.weapon, "Longsword");
    assert.ok(side().every((enemy) => enemy.stats.kit.prize || enemy.stats.kit.weapon !== "Longsword"));
    close();
  }
});

await test("who fights as printed: a kind whose text names no weapon, a creature of the books, a thing with no weapon to swap", async () => {
  await start([{ monster: "Plain Raider", count: 2 }, { monster: "goblin", count: 2 }, { monster: "Ash Wolf", count: 2 }]);
  for (const enemy of side()) {
    assert.equal(enemy.stats.kit, undefined, enemy.displayName);
    assert.ok(!enemy.displayName.includes(","), enemy.displayName);
  }
  assert.deepEqual(side().filter((enemy) => enemy.displayName.startsWith("Plain Raider")).map((enemy) => enemy.stats.attacks.map((attack) => attack.name)), [["Scimitar", "Shortbow"], ["Scimitar", "Shortbow"]]);
});

await test("the storyteller names the copy it sees, with or without its weapon, and the swing is the weapon it holds", async () => {
  await start([{ monster: "Ash Raider", count: 3 }]);
  const [first, second, third] = side();
  const hero = listSheets(world.campaignId)[0];
  // Each beside the hero on open ground, so whatever it drew reaches.
  kit.openField();
  kit.place(hero.id, 9, 4);
  [first, second, third].forEach((raider, index) => kit.place(raider.id, 8 + index, index === 1 ? 5 : 3));
  const short = (raider) => {
    const { base, number } = unnumbered(raider.displayName);
    return `${base} ${number}`;
  };
  for (const [raider, ref] of [[first, first.displayName], [second, short(second)]]) {
    kit.enemyTurn(raider.id);
    const out = await call("enemy_attack", { enemyId: ref, targetCharacterId: hero.id });
    assert.equal(out.attack, raider.stats.kit.weapon, `${ref}: ${JSON.stringify(out).slice(0, 300)}`);
  }
  // The weapon its block printed is gone from this copy: the stored block is the only truth.
  kit.enemyTurn(third.id);
  const old = await call("enemy_attack", { enemyId: third.id, targetCharacterId: hero.id, attack: "Scimitar" });
  assert.notEqual(old.attack, "Scimitar", JSON.stringify(old).slice(0, 300));
});

await test("a player's line, the board and a hidden copy's secret go by the name without the weapon too", async () => {
  await start([{ monster: "Ash Raider", count: 3 }]);
  const [first, second] = side();
  const { base, number } = unnumbered(second.displayName);
  const short = `${base} ${number}`;
  const hero = listSheets(world.campaignId)[0];
  // Turning the walk down and naming the foe is a turn taken, as it is for a
  // foe that shows no weapon.
  world.say("dm", "Who does it fall to?");
  world.say("player", `I won't move, longsword on ${short}.`, hero);
  const { playerWord } = await import("../src/lib/dm/player-word.ts");
  assert.equal(playerWord(world.campaignId, hero.id).declares, true, JSON.stringify(playerWord(world.campaignId, hero.id)));
  kit.openField();
  // Everyone off the square it is sent to: the fight's seed may have stood one
  // of them there.
  listTokens(getBattleMapForEncounter(world.encounter().id).id).forEach((token, index) => kit.place(token.refId, 1 + index, 2));
  const { handleTeleportToken } = await import("../src/lib/dm/map-tools.ts");
  const { sheets, sheetsById } = context();
  const jumped = handleTeleportToken(world.campaign(), JSON.stringify({ token: short, x: 6, y: 8 }), sheets, sheetsById);
  assert.ok(!jumped.error, `${short} is on the board and could not be moved: ${jumped.error}`);
  assert.deepEqual([kit.token(second.id).x, kit.token(second.id).y], [6, 8]);
  // Hidden from the table, it is not named by either name.
  const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
  const { hiddenFromSeat } = await import("../src/lib/table-delivery.ts");
  setTokenHidden(kit.token(second.id).id, true);
  const now = new Date(Date.now() + 1000).toISOString();
  const seen = JSON.stringify(hiddenFromSeat(world.campaignId, false, [{ type: "text", content: `${short} waits in the reeds. ${second.displayName} draws breath.`, createdAt: now }]));
  assert.ok(!seen.includes(short), `the table reads of the hidden copy: ${seen}`);
  const shown = JSON.stringify(hiddenFromSeat(world.campaignId, false, [{ type: "text", content: `${first.displayName} shouts.`, createdAt: now }]));
  assert.ok(shown.includes(first.displayName), shown);
});

await test("a spear lying in the scene is a thing to use, though a copy that shows a spear is in the fight", async () => {
  // The dice of this start are named, since two of them decided the case by
  // chance. The lot for the prize's holder falls as it will; each of the other
  // five draws the second of clubs and spears, so a spear is in the fight (one
  // start in thirty-two fielded none). Then initiative: the raiders' one die
  // low and the four heroes' high, so no raider is due before the hero. When
  // the raiders rolled above every hero and Sword was the first hero after
  // them, the turn given below was still held for their pass, and the action
  // was refused as "act before Sword".
  world.dice(null, 2, 2, 2, 2, 2, 1, 20, 20, 20, 20);
  await start([{ monster: "Ash Raider", count: 6 }]);
  assert.equal(world.clearDice(), 0, "a named die went unrolled: the start throws other dice now");
  const armed = side().find((enemy) => enemy.stats.kit.weapon === "Spear");
  assert.ok(armed);
  kit.openField();
  const hero = listSheets(world.campaignId).find((sheet) => sheet.name === "Sword");
  kit.place(hero.id, 9, 4);
  kit.place(armed.id, 10, 4);
  const { order } = world.encounter();
  kit.saveEncounter({ ...world.encounter(), order: [...order.filter((entry) => entry.characterId === hero.id), ...order.filter((entry) => entry.characterId !== hero.id)] });
  kit.giveTurn(hero.id);
  world.say("dm", "A broken spear juts from the mud at your feet.");
  world.say("player", "I kick the broken spear up into its face.", hero);
  const out = await call("take_action", { characterId: hero.id, action: "improvise", scene: "the spear", targetEnemyId: armed.id, reason: "kicks the spear into its face", skill: "athletics", damage: "1d10", damageType: "piercing", distanceFt: 5 });
  assert.equal(out.ok, true, out.error);
});

await test("reinforcements draw their own, and those already fighting keep what they hold", async () => {
  await start([{ monster: "Ash Raider", count: 2 }]);
  const before = new Map(side().map((enemy) => [enemy.id, enemy.displayName]));
  const more = await call("add_enemies", { enemies: [{ monster: "Ash Raider", count: 3 }], summary: "More of them." });
  assert.equal(more.ok, true, JSON.stringify(more).slice(0, 300));
  const all = side();
  assert.equal(all.length, 5);
  all.forEach(assertArmed);
  for (const [id, name] of before) {
    assert.equal(all.find((enemy) => enemy.id === id).displayName, name);
  }
  assert.deepEqual(all.map((enemy) => unnumbered(enemy.displayName).number).sort(), [1, 2, 3, 4, 5]);
});

await test("a prepared fight's named leader holds the prize, whoever the lot gave it to", async () => {
  for (let round = 0; round < 5; round += 1) {
    const template = insertEncounterTemplate({
      campaignId: world.campaignId,
      name: `Raid ${round}`,
      enemies: [{ monster: "Ash Raider", count: 4 }],
      battlefield: "",
      map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
      notes: "",
      extras: { leader: { slot: 2 } },
      createdByUserId: world.owner.id,
    });
    const ran = await call("run_prepared_encounter", { name: template.name });
    assert.equal(ran.ok, true, JSON.stringify(ran).slice(0, 300));
    const raiders = side();
    raiders.forEach(assertArmed);
    const leader = raiders.find((enemy) => enemy.leads);
    assert.ok(leader, "the plan named a leader");
    assert.equal(leader.stats.kit.prize, true, `round ${round}: ${raiders.map((enemy) => enemy.displayName).join(" | ")}`);
    assert.equal(raiders.filter((enemy) => enemy.stats.kit.prize).length, 1);
    assert.deepEqual(world.encounter().order.filter((entry) => entry.kind === "enemy").map((entry) => entry.name).sort(), raiders.map((enemy) => enemy.displayName).sort());
    close();
  }
});

await test("the storyteller and every screen are told the copies as the plan left them, not as the lots fell", async () => {
  const seen = [];
  const stop = subscribe(world.campaignId, (chunk) => seen.push(chunk), world.owner.id);
  try {
    for (let round = 0; round < 5; round += 1) {
      const template = insertEncounterTemplate({
        campaignId: world.campaignId,
        name: `Named ${round}`,
        enemies: [{ monster: "Ash Raider", count: 4 }],
        battlefield: "",
        map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
        notes: "",
        extras: { leader: { slot: 1 }, ...(round === 4 ? { overrides: [{ slot: 0, name: "Red Mara", hp: 30 }] } : {}) },
        createdByUserId: world.owner.id,
      });
      const ran = await call("run_prepared_encounter", { name: template.name });
      const rows = side();
      assert.deepEqual(ran.enemies.map((row) => [row.enemyId, row.name, row.hp]), rows.map((enemy) => [enemy.id, enemy.displayName, `${enemy.currentHp}/${enemy.maxHp}`]), `round ${round}`);
      const last = seen.filter((chunk) => /^event: encounter_updated$/m.test(chunk)).at(-1);
      for (const enemy of rows) {
        assert.ok(last.includes(JSON.stringify(enemy.displayName)), `round ${round}: a screen was never told of ${enemy.displayName}`);
      }
      close();
    }
  } finally {
    stop();
  }
});

const prizeHolder = () => side().find((enemy) => enemy.stats.kit?.prize);
await test("the fight won, the storyteller is told of the prize lying with the fallen, however the fight ended", async () => {
  await start([{ monster: "Ash Raider", count: 3 }]);
  const holder = prizeHolder();
  const { base, number } = unnumbered(holder.displayName);
  // Called off by the storyteller with the others standing: only the fallen's arms are there to take.
  patchEnemyHp(holder.id, 0, "dead");
  const ended = await call("end_encounter", { outcome: "enemies_fled" });
  assert.match(ended.prize ?? "", new RegExp(`^Among the fallen: ${base} ${number}'s longsword,.*grant_item`), JSON.stringify(ended).slice(0, 400));
  // Won by the last blow, with nobody calling end_encounter.
  await start([{ monster: "Ash Raider", count: 2 }]);
  side().forEach((enemy) => patchEnemyHp(enemy.id, 0, "dead"));
  const { campaign, turn, sheets, sheetsById } = context();
  assert.match(autoEndOnVictory(campaign, turn, world.encounter(), sheets, sheetsById).prize ?? "", /'s longsword/);
});

await test("a prize that got away, or a field the party left, is nobody's to find", async () => {
  await start([{ monster: "Ash Raider", count: 3 }]);
  const holder = prizeHolder();
  side().filter((enemy) => enemy.id !== holder.id).forEach((enemy) => patchEnemyHp(enemy.id, 0, "dead"));
  assert.equal((await call("end_encounter", { outcome: "enemies_fled" })).prize, undefined);
  await start([{ monster: "Ash Raider", count: 3 }]);
  patchEnemyHp(prizeHolder().id, 0, "dead");
  assert.equal((await call("end_encounter", { outcome: "party_fled" })).prize, undefined);
  await start([{ monster: "Plain Raider", count: 2 }]);
  side().forEach((enemy) => patchEnemyHp(enemy.id, 0, "dead"));
  assert.equal((await call("end_encounter", { outcome: "victory" })).prize, undefined);
});

await test("the storyteller is told nothing new: no field of the fight's result names the kit", async () => {
  const started = await start([{ monster: "Ash Raider", count: 3 }]);
  assert.ok(!("kit" in started) && !("prize" in started));
  assert.ok(!/"kit"|"prize"/.test(JSON.stringify(started)), JSON.stringify(started).slice(0, 400));
});

world.close();
finish();
