// How a fight opens, who fights in it and what is left after it, by the book
// (arc run 2027-01-01): each creature notices a hidden party for itself; a
// prisoner, a clerk and somebody charmed are no soldiers of the party's, and
// its friends leave a sleeping man alone; the challenge asked for is the one
// that comes; people who were talking start close; the purse is paid once; a
// dropped axe is out of the hand and "both" means both.
import assert from "node:assert/strict";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine } from "./lib/enforce-narrator.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-fight-opening-book");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const ai = await aiEngine(world);
const { listTokens, getBattleMapForEncounter } = await import("../src/lib/db/battle-maps.ts");
const { upsertNpc, getNpcByName } = await import("../src/lib/db/npcs.ts");
const { handleNpcState } = await import("../src/lib/dm/npc-state-tools.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { plainTrade } = await import("../src/lib/dm/party-npcs-fight-logic.ts");
const { leavesBe } = await import("../src/lib/dm/wits.ts");
const { hideRefusal } = await import("../src/lib/dm/hide-traits.ts");
const { patchEnemyHp } = await import("../src/lib/db/encounters.ts");
const { PURSE_REASON } = await import("../src/lib/dm/fight-purse.ts");

const hero = (name, more = {}) =>
  world.addHero({ user: world.addUser(name.toLowerCase()), name, class: "fighter", level: 3, maxHp: 60, gold: 10, abilities: { str: 16, dex: 10 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1 }], ...more });
const fen = hero("Fen", { class: "rogue", abilities: { str: 10, dex: 18 }, equipment: [{ name: "Longbow", qty: 1 }, { name: "Arrow", qty: 40 }] });
const hedda = hero("Hedda", { equipment: [{ name: "Handaxe", qty: 2, equipped: true }, { name: "Shield", qty: 1 }] });

const state = (args) => handleNpcState(world.campaign(), JSON.stringify(args));
const foes = () => world.enemies().filter((row) => row.xp > 0);
const row = (name) => world.enemies().find((each) => each.displayName === name);
async function open(args, ...faces) {
  await kit.endFight();
  ai.fresh();
  world.clearDice();
  world.dice(...faces);
  const started = await ai.invoke("start_encounter", { summary: "The fight", ...args });
  world.clearDice();
  assert.equal(started.ok, true, JSON.stringify(started));
  return started.result;
}
const surprised = () => world.encounter().surprisedIds;

await test("Every foe notices a party in hiding for itself, though the GM called the whole side surprised (SRD 5.1, Surprise)", async () => {
  world.patch(fen.id, { conditions: [], conditionMeta: {} });
  await kit.endFight();
  world.say("dm", "The deck is dark. Two men lean on the rail.");
  world.say("player", "We creep along the wall.", fen);
  // The foes' initiative, then the heroes' Stealth, 19 and 12: the lowest is
  // the one that counts, over a zombie's passive Perception and under a wolf's.
  const args = { enemies: [{ monster: "wolf" }, { monster: "zombie" }], surprised: "enemies", unseen: [fen.id, hedda.id] };
  const result = await open(args, 1, 1, 15, 12, 3, 3);
  assert.deepEqual(kit.lastRolls(20).filter((roll) => roll.characterId && /stealth/i.test(JSON.stringify(roll))).map((roll) => roll.total), [19, 12], "each rolled their Stealth once");
  const [wolf, zombie] = ["wolf", "zombie"].map((slug) => world.enemies().find((each) => each.slug === slug));
  assert.ok(surprised().includes(zombie.id), `a zombie that notices nothing: ${JSON.stringify(result.ambush ?? result)}`.slice(0, 900));
  assert.ok(!surprised().includes(wolf.id), `a wolf that heard the noisiest of them loses no turn: ${JSON.stringify(result)}`.slice(0, 1200));
});

await test("A side caught out by a friend in plain sight is the story's to say", async () => {
  world.say("dm", "Coxon smiles and pours the wine.");
  world.say("player", "I draw on him without a word.", fen);
  await open({ enemies: [{ monster: "guard" }], surprised: "enemies" });
  assert.deepEqual(surprised(), [foes()[0].id]);
});

await test("A clerk, a freed prisoner and a charmed man stand there as commoners and keep out of it; a sellsword fights", async () => {
  const fights = (word) => ["guard", "scout", "knight", "captain"].includes(word);
  const plain = (role, trait = "") => plainTrade({ role, trait }, fights);
  for (const role of ["customs clerk", "Clerk", "the ferryman", "apprentice chart-keeper's scribe"]) assert.equal(plain(role), true, role);
  for (const role of ["sellsword", "captain of the guard", "merchant guard", "", "Söldner", "smuggler"]) assert.equal(plain(role), false, role);
  // The storyteller writes the trade into the trait, as the run did.
  for (const trait of ["Customs clerk who keeps the sealed freight; flat, clipped answers", "Retired chart-keeper of thirty-one years; ink-stained fingers"]) assert.equal(plain("", trait), true, trait);
  for (const trait of ["Scarred smuggler who robbed the clerk.", "Former merchant turned pirate, quick to laugh", "Quiet; watches the door"]) assert.equal(plain("", trait), false, trait);
  await kit.endFight();
  for (const [name, trait] of [["Wendel Ash", "Customs clerk, flat answers"], ["Dorn Hale", "A sellsword with one ear"], ["Mildred Pike", "A smuggler, tired of running"]]) {
    upsertNpc({ campaignId: world.campaignId, name, trait });
  }
  state({ name: "Mildred Pike", custody: "captive", heldBy: "Fen" });
  state({ name: "Mildred Pike", custody: "free" });
  for (const name of ["Wendel Ash", "Dorn Hale", "Mildred Pike"]) state({ name, withParty: true });
  await open({ enemies: [{ monster: "guard" }] });
  const inOrder = (name) => world.encounter().order.some((entry) => entry.enemyId === row(name)?.id);
  assert.equal(row("Wendel Ash")?.slug, "commoner", JSON.stringify(world.enemies().map((each) => [each.displayName, each.slug])));
  assert.equal(row("Mildred Pike")?.slug, "commoner");
  assert.notEqual(row("Dorn Hale")?.slug, "commoner");
  assert.deepEqual([inOrder("Wendel Ash"), inOrder("Mildred Pike"), inOrder("Dorn Hale")], [false, false, true]);
  // Charmed in the last fight and brought along, he is a friend for as long as
  // the spell has him, and no soldier of theirs; free of it he is as before.
  kit.setEnemy(row("Dorn Hale").id, { conditions: ["charmed"], conditionMeta: { charmed: { source: "Fen", rounds: 600 } } });
  await open({ enemies: [{ monster: "guard" }] });
  assert.deepEqual([row("Dorn Hale").conditions, inOrder("Dorn Hale")], [["charmed"], false]);
  kit.setEnemy(row("Dorn Hale").id, { conditions: [] });
  await open({ enemies: [{ monster: "guard" }] });
  assert.equal(inOrder("Dorn Hale"), true);
});

await test("A friend of the party leaves a man asleep alone when nobody told them otherwise, and takes the one still standing", async () => {
  const dorn = row("Dorn Hale");
  const [guard] = foes();
  const fight = world.encounter();
  const sleeping = { conditions: ["unconscious"] };
  assert.equal(leavesBe(fight, dorn, sleeping), true);
  assert.equal(leavesBe(fight, dorn, { conditions: ["prone"] }), false);
  assert.equal(leavesBe(fight, guard, sleeping), false, "a foe shows no such mercy to the party");
  // One of the Cast who gave up and is held: nobody finishes them either.
  upsertNpc({ campaignId: world.campaignId, name: "Sully Crane" });
  assert.equal(leavesBe(fight, dorn, { conditions: [], npcId: getNpcByName(world.campaignId, "Sully Crane").id }), false);
  state({ name: "Sully Crane", custody: "captive", heldBy: "Fen" });
  assert.equal(leavesBe(fight, dorn, { conditions: [], npcId: getNpcByName(world.campaignId, "Sully Crane").id }), true);
  const tools = await import("../src/lib/dm/encounter-tools.ts");
  const { onPersonsTurn } = await import("../src/lib/dm/invoke.ts");
  kit.openField();
  kit.place(dorn.id, 8, 8);
  kit.place(guard.id, 9, 8);
  kit.setEnemy(guard.id, { conditions: ["unconscious"], maxHp: 40, currentHp: 40 });
  const sheets = world.sheets();
  world.dice(18, 5, 5, 5, 5);
  onPersonsTurn(world.campaign(), (turn) => tools.autoActSkippedEnemies(world.campaign(), turn, world.encounter(), [dorn.id], sheets, new Map(sheets.map((sheet) => [sheet.id, sheet]))));
  world.clearDice();
  assert.equal(kit.enemy(guard.id).currentHp, 40, "Dorn cut a sleeping man");
});

await test("A listed creature asked for at another challenge comes at that challenge, under the name it was given", async () => {
  const result = await open({ enemies: [{ monster: "bandit", name: "Jory the Lamplighter", cr: 2 }, { monster: "bandit" }] });
  const boss = world.enemies().find((each) => /Lamplighter/.test(each.displayName));
  const plain = foes().find((each) => each.id !== boss?.id);
  assert.ok(boss, JSON.stringify(world.enemies().map((each) => each.displayName)));
  assert.equal(boss.stats.cr, 2);
  assert.equal(plain.stats.cr, 0.125, "the one asked for as printed is as printed");
  assert.ok(boss.maxHp >= 40, `a boss of 2 stands more than one arrow: ${boss.maxHp} hit points`);
  assert.match(JSON.stringify(result), /Scaled from challenge 1\/8 to the 2/, JSON.stringify(result).slice(0, 700));
});

await test("People who were talking start at talking distance; a stranger, and a distance the story gave, are as before", async () => {
  const apart = (name) => {
    const tokens = listTokens(getBattleMapForEncounter(world.encounter().id).id);
    const [me, them] = [tokens.filter((token) => token.kind === "pc"), tokens.find((token) => token.refId === row(name).id)];
    return 5 * Math.min(...me.map((token) => Math.max(Math.abs(token.x - them.x), Math.abs(token.y - them.y))));
  };
  await kit.endFight();
  for (const name of ["Wendel Ash", "Dorn Hale", "Mildred Pike"]) state({ name, withParty: false });
  upsertNpc({ campaignId: world.campaignId, name: "Bren Coxon" });
  const bren = getNpcByName(world.campaignId, "Bren Coxon");
  const foe = { monster: "bandit", name: "Bren Coxon" };
  world.say("dm", "The quay is empty but for a rope maker mending a line.");
  await open({ enemies: [foe], scene: "plains" });
  const far = apart("Bren Coxon");
  assert.ok(far > 15, `a stranger across the quay: ${far} ft`);
  await kit.endFight();
  insertCampaignMessage({
    campaignId: world.campaignId,
    seq: allocateSeq(world.campaignId),
    authorType: "dm",
    content: 'Bren sits down on the step beside them. "You have my word," he says.',
    speech: [{ line: "You have my word,", speaker: { kind: "npc", id: bren.id, name: bren.name } }],
  });
  world.say("player", '"Your word was no good last time," I say, and go for my knife.', fen);
  await open({ enemies: [foe], scene: "plains" });
  assert.ok(apart("Bren Coxon") <= 15, `two people talking stood ${apart("Bren Coxon")} ft apart`);
  await open({ enemies: [foe], scene: "plains", distanceFeet: 60 });
  assert.ok(apart("Bren Coxon") >= 50, "the story's own distance stands");
  await kit.endFight();
  state({ name: "Bren Coxon", withParty: true });
  world.say("dm", "They walk on in silence.");
  world.say("dm", "Nobody speaks.");
  await open({ enemies: [foe], scene: "plains" });
  assert.ok(apart("Bren Coxon") <= 15, "one who walked with them turns on them from across a field");
});

// ---- what is left after it -----------------------------------------------

const gold = () => world.sheet(hedda.id).gold;
async function win(before = async () => undefined) {
  await open({ enemies: [{ monster: "bandit", name: "Deck Hand" }] });
  await before();
  for (const enemy of foes()) patchEnemyHp(enemy.id, 0, "dead");
  const ended = await ai.invoke("end_encounter", { outcome: "victory" });
  assert.equal(ended.ok, true, JSON.stringify(ended));
  return ended.result;
}
const pay = (args) => ai.invoke("modify_gold", { characterId: hedda.id, ...args });

await test("The purse the server paid is not paid again a turn later, however the GM words it; another sum is", async () => {
  await win();
  const { listAuditSince } = await import("../src/lib/db/sheet-audit.ts");
  const share = listAuditSince(world.campaignId, world.campaign().createdAt).findLast((entry) => entry.characterId === hedda.id && entry.reason === PURSE_REASON);
  assert.ok(share, "the server paid Hedda's share");
  const held = gold();
  ai.fresh();
  world.say("player", "I pocket my share.", hedda);
  // The run's own words, and two more.
  for (const reason of ["Hedda's share of the coin found on the fallen Grey Passage crew", "coins from the Deck Hand's pockets"]) {
    const again = await pay({ delta: 4, reason });
    assert.match(again.error ?? "", /was paid as the fight ended/, reason);
  }
  const same = await pay({ delta: Number(share.delta.copper) / 100, reason: "her cut" });
  assert.match(same.error ?? "", /was paid as the fight ended/, "the same sum under no name at all");
  const split = await ai.invoke("party_award", { characterIds: [fen.id, hedda.id], gold: 6, reason: "the coin on the fallen, shared out" });
  assert.match(split.error ?? "", /was paid as the fight ended.*party_award again without gold/, JSON.stringify(split));
  assert.equal(gold(), held);
  const rolled = await ai.invoke("roll_treasure", { cr: 1, individual: true, reason: "the pockets of the dead" });
  assert.match(rolled.error ?? "", /already: nothing was rolled/, JSON.stringify(rolled));
  // What is not the purse goes through: another sum for another reason, and
  // one the GM says is another.
  const harbour = await pay({ delta: 37, reason: "the harbourmaster pays for the bells" });
  assert.equal(harbour.ok, true, harbour.error);
  const more = await pay({ delta: 5, reason: "a second purse sewn in the Deck Hand's coat", additional: true });
  assert.equal(more.ok, true, more.error);
});

await test("Coin the GM already took off them while the fight was on is the purse: the server adds none at its end", async () => {
  await win(async () => {
    const taken = await pay({ delta: 6, reason: "cut from the Deck Hand's belt", additional: true });
    assert.equal(taken.ok, true, taken.error);
  });
  const { listAuditSince } = await import("../src/lib/db/sheet-audit.ts");
  const { getLatestEndedEncounter } = await import("../src/lib/db/encounters.ts");
  const since = getLatestEndedEncounter(world.campaignId).createdAt;
  const paid = listAuditSince(world.campaignId, since).filter((entry) => entry.kind === "modify_gold" && entry.characterId === hedda.id);
  assert.deepEqual(paid.map((entry) => entry.reason), ["cut from the Deck Hand's belt"]);
});

// ---- hands, hiding, and a line of fire -----------------------------------

const axes = () => world.sheet(hedda.id).equipment.find((item) => item.name === "Handaxe");

await test("One axe of a pair let fall leaves that hand empty, and both are taken up with one word", async () => {
  await kit.endFight();
  world.patch(hedda.id, { equipment: [{ name: "Handaxe", qty: 2, equipped: true }, { name: "Crossbow, Light", qty: 1 }] });
  const first = await world.invoke("handle_item", { characterId: hedda.id, action: "drop", item: "Handaxe", qty: 1 });
  assert.equal(first.ok, true, first.error);
  assert.deepEqual([axes().qty, Boolean(axes().equipped)], [1, false], "the other axe is still in the fist");
  const second = await world.invoke("handle_item", { characterId: hedda.id, action: "drop", item: "Handaxe", qty: 1 });
  assert.equal(second.ok, true, second.error);
  const both = await world.invoke("handle_item", { characterId: hedda.id, action: "pick_up", item: "Handaxe", qty: 2 });
  assert.equal(both.ok, true, both.error);
  assert.equal(axes().qty, 2, JSON.stringify(both));
  await world.invoke("handle_item", { characterId: hedda.id, action: "drop", item: "Handaxe", qty: 1 });
  const more = await world.invoke("handle_item", { characterId: hedda.id, action: "pick_up", item: "Handaxe", qty: 2 });
  assert.match(JSON.stringify(more), /Only 1 lay there, not 2/);
});

await test("A hidden hero's Hide says they are hidden already, not that somebody sees them", async () => {
  await open({ enemies: [{ monster: "guard" }], scene: "plains" }, 1, 15, 10);
  kit.openField();
  const [guard] = foes();
  kit.place(fen.id, 4, 5);
  kit.place(guard.id, 10, 5);
  const seen = hideRefusal(world.campaign(), world.encounter().id, world.sheet(fen.id));
  assert.match(seen.error, /sees them clearly/);
  world.patch(fen.id, { conditions: ["hidden"] });
  const hidden = hideRefusal(world.campaign(), world.encounter().id, world.sheet(fen.id));
  assert.match(hidden.error, /^Fen is already hidden\./);
  world.patch(fen.id, { conditions: [] });
});

await test("A walk for a clear line that still has the named friend in it says so, with the square that is clear", async () => {
  const [guard] = foes();
  kit.place(hedda.id, 7, 5);
  kit.giveTurn(fen.id);
  // Whoever the dice put first has gone.
  const { markEnemyActed } = await import("../src/lib/dm/can-act.ts");
  const fight = world.encounter();
  for (const each of world.enemies()) markEnemyActed(fight, each.id);
  kit.saveEncounter(fight);
  world.say("dm", "The guard lifts his spear.");
  world.say("player", "I move to where Hedda isn't between me and the guard.", fen);
  ai.fresh();
  const walked = await ai.invoke("move_token", { token: fen.id, x: 4, y: 6 });
  assert.equal(walked.ok, true, walked.error);
  kit.place(fen.id, 4, 5);
  const back = await ai.invoke("move_token", { token: fen.id, x: 3, y: 5 });
  assert.equal(back.ok, true, back.error);
  assert.match(back.result.stillInTheWay ?? "", /Hedda still stands between Fen and Guard/, JSON.stringify(back.result));
  const [, x, y] = back.result.stillInTheWay.match(/clear from \((\d+),(\d+)\)/) ?? [];
  const { creatureCover } = await import("../src/lib/dm/attack-spatial.ts");
  kit.place(fen.id, Number(x), Number(y));
  assert.equal(creatureCover(world.encounter().id, fen.id, guard.id), null, "the square offered is clear");
  // A walk whose words name nobody says nothing of it.
  kit.place(fen.id, 4, 5);
  world.say("dm", "He waits.");
  world.say("player", "I step back.", fen);
  const quiet = await ai.invoke("move_token", { token: fen.id, x: 3, y: 5 });
  assert.equal(quiet.result?.stillInTheWay, undefined);
});

await finish();
world.close();
