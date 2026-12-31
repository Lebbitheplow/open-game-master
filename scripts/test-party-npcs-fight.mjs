// Everyone the party travels with is at its fights
// (src/lib/dm/party-npcs-fight.ts). Live play opened a fight with two wolves
// and Brakk alone on the board, while the captain, two guards and two chained
// prisoners stood around the fire: they shouted orders, nobody could strike
// them, and none of them took a turn.
import assert from "node:assert/strict";
import { clearDice, dice, openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-party-npcs-fight");
const logic = await import("../src/lib/dm/party-npcs-fight-logic.ts");
const { DEFAULT_NPC_STATE } = await import("../src/lib/dm/npc-state-logic.ts");
const { handleNpcState } = await import("../src/lib/dm/npc-state-tools.ts");
const { upsertNpc, getNpcByName } = await import("../src/lib/db/npcs.ts");
const { standingOn } = await import("../src/lib/dm/combatant.ts");
const encounters = await import("../src/lib/db/encounters.ts");
const { getBattleMapForEncounter, listTokens, moveToken } = await import("../src/lib/db/battle-maps.ts");

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const brakk = world.addHero({ name: "Brakk", race: "half-orc", class: "barbarian" });
const state = (args) => handleNpcState(world.campaign(), JSON.stringify(args));

// ---- Pure rules ----------------------------------------------------------

await test("a free hand fights at the party's level, a prisoner or the disarmed as a commoner, the dead not at all", () => {
  assert.deepEqual(logic.allyField({ ...DEFAULT_NPC_STATE, withParty: true }), { block: null, conditions: [], down: false });
  assert.equal(logic.allyField({ ...DEFAULT_NPC_STATE, disarmed: true }).block, "commoner");
  const chained = logic.allyField({ ...DEFAULT_NPC_STATE, custody: "captive", heldBy: "Mara", restraint: "chained" });
  assert.deepEqual(chained, { block: "commoner", conditions: ["restrained", "incapacitated"], down: false }, "in bonds: struck, does nothing");
  assert.deepEqual(logic.allyField({ ...DEFAULT_NPC_STATE, condition: "unconscious" }).conditions, ["unconscious"]);
  assert.equal(logic.allyField({ ...DEFAULT_NPC_STATE, condition: "dead" }), null);
});

await test("an ally with no block of their own is a sturdier soldier as the party grows, never a guard with 11 hit points at every level", async () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 8, 9, 20].map(logic.allyBlockAt), ["guard", "scout", "scout", "bandit-captain", "bandit-captain", "veteran", "veteran", "gladiator", "gladiator"]);
  const { resolveMonster } = await import("../src/lib/bestiary/index.ts");
  let hp = 0;
  for (const level of [1, 2, 4, 9]) {
    const block = resolveMonster(logic.allyBlockAt(level), world.campaign().gameSettings);
    assert.ok(block && block.stats.maxHp > hp, `level ${level}: ${block?.stats.maxHp} hit points after ${hp}`);
    assert.ok(block.stats.attacks.length, "and has something to strike with");
    assert.ok(block.stats.cr <= level, "and does not outshine the heroes");
    hp = block.stats.maxHp;
  }
  // What they do serves when it is as strong, and not past the party.
  assert.equal(logic.roleBlockServes({ cr: 2 }, { cr: 0.5 }, 3), true, "a priest at third level");
  assert.equal(logic.roleBlockServes({ cr: 6 }, { cr: 0.5 }, 3), false, "a mage of the sixth challenge beside third-level heroes");
  assert.equal(logic.roleBlockServes({ cr: 0.125 }, { cr: 3 }, 7), false, "a town guard at seventh level");
});

await test("the scene names a friend by a name, an alias or the one word that is theirs, never by a title or a shared name", () => {
  const cast = [{ names: ["Mother Quill"] }, { names: ["Captain Ibbeth"] }, { names: ["Hessa Thorn"] }, { names: ["Orlai Thorn", "the ferryman"] }];
  const named = (...scene) => logic.spokenOf(cast, scene).map(({ person }) => person.names[0]);
  assert.deepEqual(named("Isk holds Quill's hand as the glass begins to sing."), ["Mother Quill"]);
  assert.deepEqual(named("The captain shouts. Captain Vorr runs; a mother weeps. Mother Superior prays."), [], "titles are nobody");
  assert.deepEqual(named("A thorn in the hand. Thorn grins."), [], "a name two of them share is neither");
  assert.deepEqual(named("The ferryman spits."), ["Orlai Thorn"]);
  assert.deepEqual(named("They are quilled things."), [], "whole words only");
});

await test("what the fight did to an ally is what their record says after it", () => {
  const up = { ...DEFAULT_NPC_STATE, withParty: true };
  assert.equal(logic.stateAfterFight(up, { status: "dead", currentHp: 0 }).condition, "dead");
  assert.equal(logic.stateAfterFight(up, { status: "alive", currentHp: 0 }).condition, "unconscious");
  assert.equal(logic.stateAfterFight(up, { status: "alive", currentHp: 4 }), up);
  assert.equal(logic.stateAfterFight({ ...up, condition: "unconscious" }, { status: "alive", currentHp: 4 }).condition, "up", "healed in the fight");
});

await test("the NPCs who travel with the party open a fight beside the heroes, not on a spawn spot across the board", async () => {
  const { generateBattleMap, spotsBesideParty, spotsForTokens } = await import("../src/lib/battlemap/generate.ts");
  const far = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  // Seed 2, one hero and two allies against a wolf: the party's spawn spots
  // run down the whole western band, and the spot left for the captain was
  // eleven squares from the hero and nearer the wolf (a CI run caught it).
  const board = generateBattleMap({ seed: 2, scene: null, pcCount: 3, enemyCount: 1 });
  const taken = new Set();
  const party = spotsForTokens(board, board.pcSpawns, 3, taken);
  const [wolf] = spotsForTokens(board, board.enemySpawns, 1, taken);
  const hero = [...party].sort((a, b) => far(a, wolf) - far(b, wolf))[0];
  const leftOver = party.filter((spot) => spot !== hero);
  assert.ok(leftOver.some((spot) => far(spot, hero) >= far(spot, wolf)), "the board this test pins still scatters its spawn spots");
  for (const spot of leftOver) taken.delete(spot.y * board.width + spot.x);
  const allies = spotsBesideParty(board, [hero], [1, 1], taken);
  assert.equal(allies.length, 2);
  for (const spot of allies) {
    assert.ok(far(spot, hero) <= 2, `an ally stands beside the hero: ${JSON.stringify({ spot, hero })}`);
    assert.ok(far(spot, hero) < far(spot, wolf), "and nearer the hero than the wolf");
  }
  assert.notDeepEqual(allies[0], allies[1], "each on a square of its own");
});

// ---- A fight ------------------------------------------------------------

await test("the captain and the prisoner on the cart are on the board on the party's side; someone left behind is not", async () => {
  upsertNpc({ campaignId: world.campaignId, name: "Capitana Mara" });
  state({ name: "Capitana Mara", withParty: true });
  upsertNpc({ campaignId: world.campaignId, name: "Aldren" });
  state({ name: "Aldren", custody: "captive", heldBy: "Brakk", restraint: "chained" });
  upsertNpc({ campaignId: world.campaignId, name: "Ada", location: "the farm" });
  const fight = await world.beginFight([{ monster: "wolf" }]);
  const rows = encounters.listEnemies(fight.id);
  const mara = rows.find((row) => row.displayName === "Capitana Mara");
  const aldren = rows.find((row) => row.displayName === "Aldren");
  assert.ok(mara && aldren, rows.map((row) => row.displayName).join(", "));
  assert.ok(!rows.some((row) => row.displayName === "Ada"), "someone not with the party is not at its fight");
  assert.equal(mara.npcId, getNpcByName(world.campaignId, "Capitana Mara").id);
  assert.equal(mara.xp, 0, "nobody earns anything for an ally");
  assert.deepEqual(aldren.conditions, ["restrained", "incapacitated"]);
  const party = standingOn(world.campaignId, fight, "party").map((combatant) => combatant.name ?? combatant.id);
  assert.ok(party.some((name) => /Mara/.test(String(name))), `on the party's side: ${party.join(", ")}`);
  const foes = standingOn(world.campaignId, fight, "foe");
  assert.equal(foes.length, 1, "only the wolf is a foe");
  const map = getBattleMapForEncounter(fight.id);
  const tokens = listTokens(map.id);
  assert.ok(tokens.some((token) => token.refId === mara.id), "the captain has a token");
  const hero = tokens.find((token) => token.refId === brakk.id);
  const her = tokens.find((token) => token.refId === mara.id);
  const wolf = tokens.find((token) => token.refId === foes[0].id);
  const far = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  assert.ok(far(her, hero) < far(her, wolf), "she stands with the party, not among the wolves");
  assert.ok(far(her, hero) <= 2, `she stands beside the hero: ${far(her, hero)} squares off`);
  assert.ok(fight.order.some((entry) => entry.enemyId === mara.id) || encounters.getActiveEncounter(world.campaignId).order.some((entry) => entry.enemyId === mara.id), "she has a place in the order");
});

await test("a turn of the captain's nobody played is a plain attack on the wolf; the prisoner in bonds does nothing", async () => {
  const tools = await import("../src/lib/dm/encounter-tools.ts");
  const { onPersonsTurn } = await import("../src/lib/dm/invoke.ts");
  const fight = world.encounter();
  const rows = encounters.listEnemies(fight.id);
  const mara = rows.find((row) => row.displayName === "Capitana Mara");
  // Arc run 2026-12-28: three allies held back in every round of every fight.
  // Side by side with the wolf: the board is drawn from the fight's own id,
  // and on some a wall hides the wolf from anywhere she can walk to this turn.
  const tokenOf = (row) => listTokens(getBattleMapForEncounter(fight.id).id).find((token) => token.refId === row.id);
  moveToken(tokenOf(mara).id, 8, 8, 0);
  moveToken(tokenOf(rows.find((row) => row.slug === "wolf")).id, 9, 8, 0);
  const sheets = world.sheets();
  // Her d20: a miss, so the wolf is alive for the next case. A hard enough
  // hit kills it and the fight is over.
  dice(2);
  onPersonsTurn(world.campaign(), (turn) => tools.autoActSkippedEnemies(world.campaign(), turn, world.encounter(), [mara.id], sheets, new Map(sheets.map((sheet) => [sheet.id, sheet]))));
  assert.equal(clearDice(), 0, "her attack took the die");
  const { listRecentMessages } = await import("../src/lib/db/messages.ts");
  const note = listRecentMessages(world.campaignId, 5).map((message) => message.content).find((content) => /resolve automatically/.test(content)) ?? "";
  assert.match(note, /Capitana Mara attacks Wolf with /, note);
});

await test("an ally killed in the fight is dead in their record; the wolves still end it as a victory", async () => {
  const fight = world.encounter();
  const rows = encounters.listEnemies(fight.id);
  const mara = rows.find((row) => row.displayName === "Capitana Mara");
  encounters.patchEnemyHp(mara.id, 0, "dead");
  for (const wolf of rows.filter((row) => row.slug === "wolf")) {
    encounters.patchEnemyHp(wolf.id, 0, "dead");
  }
  const ended = await world.invoke("end_encounter", { outcome: "victory" });
  assert.ok(ended.ok, JSON.stringify(ended));
  assert.equal(getNpcByName(world.campaignId, "Capitana Mara").state.condition, "dead");
  assert.equal(getNpcByName(world.campaignId, "Aldren").state.condition, "up");
  assert.doesNotMatch(JSON.stringify(ended.result), /bondsClosed/, "an ally is not mourned as a foe");
});

await test("some of the party go on: who travels with it stays behind, is not at the fight there, and comes when all go", async () => {
  const sven = world.addHero({ name: "Sven", race: "human", class: "fighter" });
  assert.ok((await world.invoke("move_party", { name: "Cortile" })).ok);
  upsertNpc({ campaignId: world.campaignId, name: "Teren" });
  state({ name: "Teren", withParty: true });
  assert.equal(getNpcByName(world.campaignId, "Teren").location, "Cortile");
  // Live play: Brakk went to the gate with two soldiers; the captain, her
  // guards and the prisoners on the cart were dragged there with him.
  assert.ok((await world.invoke("move_party", { name: "Porta", characterIds: [brakk.id] })).ok);
  assert.equal(getNpcByName(world.campaignId, "Teren").location, "Cortile", "a split leaves him where he was");
  assert.equal(getNpcByName(world.campaignId, "Aldren").location, "Cortile", "and the prisoner on the cart");
  const fight = await world.beginFight([{ monster: "wolf" }]);
  const names = encounters.listEnemies(fight.id).map((row) => row.displayName);
  assert.ok(!names.includes("Teren") && !names.includes("Aldren"), `left in the courtyard, not at the gate's fight: ${names.join(", ")}`);
  for (const row of encounters.listEnemies(fight.id)) {
    encounters.patchEnemyHp(row.id, 0, "dead");
  }
  assert.ok((await world.invoke("end_encounter", { outcome: "victory" })).ok);
  assert.ok((await world.invoke("move_party", { name: "Cortile", characterIds: [brakk.id, sven.id] })).ok);
  assert.ok((await world.invoke("move_party", { name: "Strada" })).ok);
  assert.equal(getNpcByName(world.campaignId, "Teren").location, "Strada", "the whole party moving takes him along again");
});

// Audit 2026-12-06, E8. The fight's end wrote an NPC's record only for the
// rows on the party's side, so a tracked NPC the party killed as a foe stayed
// "hostile, at The Chapel" on the roster: the line that names who fell lasts
// one day of world time (foe-return.ts lastFightBlock), and after it nothing
// told the GM she was dead.
await test("a foe's record takes only a death from the fight: one knocked out, fled or still standing is as the record had them", () => {
  const up = { ...DEFAULT_NPC_STATE };
  assert.equal(logic.foeStateAfterFight(up, { status: "dead" }).condition, "dead");
  assert.equal(logic.foeStateAfterFight(up, { status: "fled" }), up);
  assert.equal(logic.foeStateAfterFight(up, { status: "alive" }), up);
  const held = { ...DEFAULT_NPC_STATE, custody: "captive", heldBy: "Brakk", restraint: "bound" };
  assert.deepEqual(logic.foeStateAfterFight(held, { status: "dead" }), { ...held, condition: "dead" }, "the rest of the record stands");
});

await test("a tracked NPC killed in a fight as a foe is dead in their record, and the roster still says so days later; one who fled or was knocked out is not", async () => {
  const { npcRosterForPrompt } = await import("../src/lib/dm/social-tools.ts");
  for (const name of ["Sister Anne", "Brother Osric", "Warden Hale"]) {
    upsertNpc({ campaignId: world.campaignId, name, attitude: "hostile", location: "The Chapel" });
  }
  const fight = await world.beginFight([
    { monster: "cultist", name: "Sister Anne" },
    { monster: "cultist", name: "Brother Osric" },
    { monster: "cultist", name: "Warden Hale" },
  ]);
  const rows = encounters.listEnemies(fight.id);
  const row = (name) => rows.find((entry) => entry.displayName === name);
  for (const name of ["Sister Anne", "Brother Osric", "Warden Hale"]) {
    assert.equal(row(name)?.npcId, getNpcByName(world.campaignId, name).id, `${name}'s row is not linked to their record`);
    assert.notEqual(fight.sides?.[row(name).id], "party", `${name} stands with the party`);
  }
  encounters.patchEnemyHp(row("Sister Anne").id, 0, "dead");
  encounters.patchEnemyHp(row("Brother Osric").id, row("Brother Osric").currentHp, "fled");
  // Knocked out for capture: at 0 hit points and alive (knockout.ts).
  encounters.patchEnemyHp(row("Warden Hale").id, 0, "alive");
  encounters.patchEnemyConditions(row("Warden Hale").id, ["unconscious"], { unconscious: { source: "knocked out" } });
  const ended = await world.invoke("end_encounter", { outcome: "victory" });
  assert.ok(ended.ok, JSON.stringify(ended));
  assert.equal(getNpcByName(world.campaignId, "Sister Anne").state.condition, "dead", "killed as a foe, alive on her record");
  assert.equal(getNpcByName(world.campaignId, "Brother Osric").state.condition, "up", "a foe who fled is dead on the record");
  assert.equal(getNpcByName(world.campaignId, "Warden Hale").state.condition, "up", "a foe knocked out for capture is dead on the record");
  assert.doesNotMatch(JSON.stringify(ended.result.alliesFallen ?? ""), /Sister Anne/, "a foe is not told as an ally fallen");
  // Two days on the last fight's own line is gone: the roster is what says it.
  assert.ok((await world.invoke("pass_time", { amount: 2, unit: "days", reason: "the road north" })).ok);
  const listed = npcRosterForPrompt(world.campaignId).find((npc) => npc.name === "Sister Anne");
  assert.ok(listed, "the dead NPC is gone from the roster, which reads as never having been tracked");
  assert.match(listed.state, /\bdead\b/, `her roster line: ${JSON.stringify(listed)}`);
  assert.doesNotMatch(npcRosterForPrompt(world.campaignId).find((npc) => npc.name === "Brother Osric").state, /dead/);
});

// Issue 1466: a magistrate left at the lock workshop (withParty never
// cleared), her prisoner, and a man the watch cuffed all stood on the party's
// side of every later fight, because a keeper nobody tracked was taken for a
// hero and the travellers' places followed the party on every move.
await test("issue 1466: a prisoner the watch holds, and a keeper set down elsewhere with hers, are at no later fight; the party's own prisoner is", async () => {
  const { handleSetNpc } = await import("../src/lib/dm/social-tools.ts");
  assert.ok((await world.invoke("move_party", { name: "Mallowcross" })).ok);
  for (const name of ["Rusk Vell", "Elin Ward", "Caelan Voss", "Tam the Smuggler"]) {
    upsertNpc({ campaignId: world.campaignId, name, location: "Mallowcross" });
  }
  state({ name: "Rusk Vell", custody: "captive", heldBy: "the Mallowcross watch", restraint: "chained", condition: "unconscious" });
  state({ name: "Elin Ward", withParty: true });
  state({ name: "Caelan Voss", custody: "captive", heldBy: "Elin Ward", restraint: "bound" });
  state({ name: "Tam the Smuggler", custody: "captive", heldBy: "Brakk", restraint: "bound" });
  assert.ok((await world.invoke("move_party", { name: "the upstream lock workshop" })).ok);
  assert.ok((await world.invoke("move_party", { name: "Valebridge" })).ok);
  handleSetNpc(world.campaign(), JSON.stringify({ name: "Elin Ward", location: "the upstream lock workshop" }));
  assert.ok((await world.invoke("move_party", { name: "Chainhouse Low Landing" })).ok);
  const fight = await world.beginFight([{ monster: "giant crab" }]);
  const names = encounters.listEnemies(fight.id).map((row) => row.displayName);
  for (const absent of ["Rusk Vell", "Elin Ward", "Caelan Voss"]) {
    assert.ok(!names.includes(absent), `${absent} is not at the landing's fight: ${names.join(", ")}`);
  }
  assert.ok(names.includes("Tam the Smuggler"), `the party's own prisoner is: ${names.join(", ")}`);
  assert.equal(getNpcByName(world.campaignId, "Rusk Vell").location, "Mallowcross");
  assert.equal(getNpcByName(world.campaignId, "Rusk Vell").state.condition, "unconscious", "his record is untouched");
  assert.equal(getNpcByName(world.campaignId, "Caelan Voss").state.heldBy, "Elin Ward");
  for (const row of encounters.listEnemies(fight.id)) {
    encounters.patchEnemyHp(row.id, 0, "dead");
  }
  assert.ok((await world.invoke("end_encounter", { outcome: "victory" })).ok);
});

// Issue 1544: three senseless, bound captives were handed to the Sharia city
// watch and left there, and still rolled initiative on the party's side of a
// wolf fight and a harpy fight hours down the road, each posting "is
// incapacitated and loses its turn" every round. The watch was no tracked NPC.
await test("issue 1544: captives handed to a watch nobody tracks are at neither of the next two fights; the party's own prisoner and a travelling keeper's are at both", async () => {
  const tools = await import("../src/lib/dm/encounter-tools.ts");
  const { onPersonsTurn } = await import("../src/lib/dm/invoke.ts");
  const { listRecentMessages } = await import("../src/lib/db/messages.ts");
  const npc = (name) => getNpcByName(world.campaignId, name);
  assert.ok((await world.invoke("move_party", { name: "Sharia" })).ok);
  const captives = ["Bram Kessel", "Freight-yard raider 2", "Freight-yard raider 3"];
  for (const name of [...captives, "Sergeant Odo", "Pell", "Warden Ysolt", "Nim", "Dace"]) {
    upsertNpc({ campaignId: world.campaignId, name, location: "Sharia" });
  }
  // Taken on the road and dragged along: the party's own, travelling with it.
  for (const name of captives) {
    assert.ok(state({ name, custody: "captive", heldBy: "the party", restraint: "bound", condition: "unconscious", withParty: true }).ok);
  }
  // The record the reporter's backup held: a keeper nobody tracks, withParty false.
  assert.ok(state({ name: "Bram Kessel", heldBy: "Sharia city watch", withParty: false }).ok);
  // And the handover as a GM sends it, the new keeper and nothing else:
  // parting from the party goes with it.
  for (const name of captives.slice(1)) {
    const handed = state({ name, heldBy: "Sharia city watch" });
    assert.ok(handed.ok, JSON.stringify(handed));
    assert.equal(npc(name).state.withParty, false, `${name} was handed over and still travels with the party`);
    assert.match(handed.note, /stays here with them when the party moves/, handed.note);
  }
  // A tracked keeper who travels with the party, and her prisoner.
  state({ name: "Sergeant Odo", withParty: true });
  state({ name: "Pell", custody: "captive", heldBy: "Sergeant Odo", restraint: "bound" });
  // A tracked keeper who stays in Sharia, and hers: handed to her off the road.
  state({ name: "Nim", custody: "captive", heldBy: "Brakk", restraint: "chained", withParty: true });
  const toWarden = state({ name: "Nim", heldBy: "Warden Ysolt" });
  assert.equal(npc("Nim").state.withParty, false, "handed to a keeper who stays behind");
  assert.match(toWarden.note, /Warden Ysolt does not travel with the party/, toWarden.note);
  // The party's own prisoner, senseless and bound, and one handed from hero
  // to travelling keeper, who goes on with the party.
  state({ name: "Dace", custody: "captive", heldBy: "Brakk", restraint: "bound", condition: "unconscious", withParty: true });
  assert.ok(state({ name: "Dace", heldBy: "Sergeant Odo" }).ok);
  assert.equal(npc("Dace").state.withParty, true, "a keeper who travels with the party keeps them with it");

  let lostLines = [];
  for (const [place, monster] of [["the wolf road", "wolf"], ["the harpy cliffs", "giant crab"]]) {
    assert.ok((await world.invoke("move_party", { name: place })).ok);
    const fight = await world.beginFight([{ monster }]);
    const rows = encounters.listEnemies(fight.id);
    const names = rows.map((row) => row.displayName);
    for (const absent of [...captives, "Warden Ysolt", "Nim"]) {
      assert.ok(!names.includes(absent), `${absent} is not at the fight at ${place}: ${names.join(", ")}`);
      assert.equal(npc(absent).location, "Sharia", `${absent} stayed in Sharia`);
    }
    for (const present of ["Sergeant Odo", "Pell", "Dace"]) {
      assert.ok(names.includes(present), `${present} is at the fight at ${place}: ${names.join(", ")}`);
      assert.equal(npc(present).location, place);
    }
    const live = encounters.getActiveEncounter(world.campaignId);
    const dace = rows.find((row) => row.displayName === "Dace");
    const pell = rows.find((row) => row.displayName === "Pell");
    assert.ok(!live.order.some((entry) => [dace.id, pell.id].includes(entry.enemyId)), "one bound or senseless with the party has no place in the order (issue 1786)");
    assert.ok(dace.conditions.includes("unconscious") && dace.currentHp === 0);
    // Two rounds walk past the two who cannot act: each is said once.
    const sheets = world.sheets();
    for (let round = 0; round < 2; round += 1) {
      const now = encounters.getActiveEncounter(world.campaignId);
      now.legendary.lost = [dace.id, pell.id];
      encounters.saveEncounter(now);
      onPersonsTurn(world.campaign(), (turn) => tools.autoActSkippedEnemies(world.campaign(), turn, encounters.getActiveEncounter(world.campaignId), [], sheets, new Map(sheets.map((sheet) => [sheet.id, sheet]))));
    }
    lostLines = listRecentMessages(world.campaignId, 200).map((message) => message.content).filter((content) => /loses its turn/.test(content));
    for (const row of rows.filter((each) => live.sides[each.id] !== "party")) {
      encounters.patchEnemyHp(row.id, 0, "dead");
    }
    assert.ok((await world.invoke("end_encounter", { outcome: "victory" })).ok);
  }
  // One line each per fight, where every round of both fights posted them.
  const said = (name) => lostLines.join(" ").split(`${name} is `).length - 1;
  assert.equal(said("Dace"), 2, `Dace's lost turn is said once a fight: ${lostLines.join(" | ")}`);
  assert.equal(said("Pell"), 2, `Pell's lost turn is said once a fight: ${lostLines.join(" | ")}`);
  assert.equal(npc("Bram Kessel").state.condition, "unconscious", "the watch's prisoner is as the record had him");
});

// Arc run 2026-12-28, G177: a hero held Mother Quill's hand as the fight
// around her began, and she had no token: the hero stood beside the boss.
await test("a friend the scene has beside the party has a token on its side; one across town, one nobody spoke of and one who is no friend have none", async () => {
  const { insertCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const setNpcRole = (id, role) => getDatabase().prepare(`UPDATE npcs SET role = ? WHERE id = ?`).run(role, id);
  const narrate = (content) => insertCampaignMessage({ campaignId: world.campaignId, seq: (listRecentMessages(world.campaignId, 1)[0]?.seq ?? 0) + 1000, authorType: "dm", content, speech: [] });
  assert.ok((await world.invoke("move_party", { name: "The Convergence" })).ok);
  const place = "The Convergence";
  upsertNpc({ campaignId: world.campaignId, name: "Mother Quill", attitude: "friendly", location: place });
  upsertNpc({ campaignId: world.campaignId, name: "Silent Wen", attitude: "friendly", location: place });
  upsertNpc({ campaignId: world.campaignId, name: "Doran Pike", attitude: "friendly", location: "The Harbour" });
  upsertNpc({ campaignId: world.campaignId, name: "Sour Ketta", attitude: "indifferent", location: place });
  setNpcRole(upsertNpc({ campaignId: world.campaignId, name: "Sergeant Bly", attitude: "friendly", location: place }).id, "guard");
  narrate("Brakk takes Quill's hand. Ketta watches from the niche, Sergeant Bly draws steel, and Doran Pike is far away at the harbour.");
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "wolf" }], summary: "A wolf in the glass" });
  assert.ok(started.ok, JSON.stringify(started));
  const fight = world.encounter();
  const rows = encounters.listEnemies(fight.id);
  const names = rows.map((row) => row.displayName);
  assert.ok(names.includes("Mother Quill") && names.includes("Sergeant Bly"), names.join(", "));
  for (const absent of ["Silent Wen", "Doran Pike", "Sour Ketta"]) {
    assert.ok(!names.includes(absent), `${absent} is not in the scene: ${names.join(", ")}`);
  }
  const row = (name) => rows.find((each) => each.displayName === name);
  assert.equal(fight.sides[row("Mother Quill").id], "party");
  assert.ok(listTokens(getBattleMapForEncounter(fight.id).id).some((token) => token.refId === row("Mother Quill").id), "she has a token");
  assert.match(started.result.alliesNote, /Mother Quill keeps out of the fighting until you play them/, started.result.alliesNote);
  assert.match(started.result.alliesNote, /Sergeant Bly takes part|and Sergeant Bly take part|Sergeant Bly and .* take part/, started.result.alliesNote);
  // She is no fighter: owed no turn, and nobody is woken for one.
  assert.ok(fight.legendary.aside.includes(row("Mother Quill").id));
  assert.ok(!fight.legendary.helpless?.includes(row("Mother Quill").id));
  assert.ok(!fight.order.some((entry) => entry.enemyId === row("Mother Quill").id), "nor a place in the order she never uses");
  const { holdForEnemies } = await import("../src/lib/dm/enemies-due.ts");
  assert.deepEqual(holdForEnemies(world.campaign(), world.encounter(), [row("Mother Quill").id]), []);
  // Nor does the wolf the server plays go for her, close as she is, while a
  // fighter stands: the blow nobody chose killed her in the first round.
  const { rankFoes } = await import("../src/lib/dm/wits-turn.ts");
  const { standingOn } = await import("../src/lib/dm/combatant.ts");
  const ranked = rankFoes(world.campaign(), world.encounter(), row("Wolf"), standingOn(world.campaignId, world.encounter(), "party")).map((aim) => aim.id);
  // Behind everyone who fights: only those with no turn at all share the end.
  const outOfIt = new Set(world.encounter().legendary.aside);
  assert.ok(ranked.slice(ranked.indexOf(row("Mother Quill").id)).every((id) => outOfIt.has(id)), "nobody who fights is ranked after her");
  assert.ok(ranked.length > 1);
  // Until the GM has her strike: from then on she takes her turns.
  const tokenOf = (name) => listTokens(getBattleMapForEncounter(fight.id).id).find((token) => token.refId === row(name).id);
  moveToken(tokenOf("Mother Quill").id, 8, 8, 0);
  moveToken(tokenOf("Wolf").id, 9, 8, 0);
  const struck = await world.invoke("enemy_attack", { enemyId: row("Mother Quill").id, targetCharacterId: row("Wolf").id });
  assert.ok(struck.ok, JSON.stringify(struck));
  assert.ok(!world.encounter().legendary.aside?.includes(row("Mother Quill").id));
  assert.ok(world.encounter().order.some((entry) => entry.enemyId === row("Mother Quill").id), "she takes her place in the order with it");
  encounters.patchEnemyHp(row("Wolf").id, 0, "dead");
  assert.ok((await world.invoke("end_encounter", { outcome: "victory" })).ok);
});

// Issue 1786: a bound prisoner held a place in the order, "lost their turn"
// round after round, and was the nearest and the weakest mark on the board.
await test("issue 1786: a bound prisoner is on the board with no turn, no foe goes for them, and the table is told why; cut loose, they take their place", async () => {
  const { listRecentMessages } = await import("../src/lib/db/messages.ts");
  const { rankFoes } = await import("../src/lib/dm/wits-turn.ts");
  assert.ok((await world.invoke("move_party", { name: "The Old Mill" })).ok);
  upsertNpc({ campaignId: world.campaignId, name: "Rugo", location: "The Old Mill" });
  assert.ok(state({ name: "Rugo", custody: "captive", heldBy: "Brakk", restraint: "bound", withParty: true }).ok);
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "wolf" }], summary: "A wolf at the mill" });
  assert.ok(started.ok, JSON.stringify(started));
  assert.match(started.result.alliesNote, /Rugo \(bound\)/);
  assert.match(started.result.alliesNote, /only when the story gives that foe a reason/);
  if (!world.encounter().orderReady) {
    await world.rollInitiative?.();
  }
  const row = (name) => encounters.listEnemies(world.encounter().id).find((each) => each.displayName === name);
  const seated = (name) => world.encounter().order.some((entry) => entry.enemyId === row(name).id);
  assert.ok(!seated("Rugo"), "no place in the order");
  assert.ok(listTokens(getBattleMapForEncounter(world.encounter().id).id).some((token) => token.refId === row("Rugo").id), "and still on the board");
  const said = () => listRecentMessages(world.campaignId, 40).map((message) => message.content).join("\n");
  assert.match(said(), /Rugo is bound and takes no turns\./, "the table reads why");
  // The nearest and the most hurt, and still the last a foe would go for.
  const tokenOf = (id) => listTokens(getBattleMapForEncounter(world.encounter().id).id).find((token) => token.refId === id);
  moveToken(tokenOf(row("Rugo").id).id, 8, 8, 0);
  moveToken(tokenOf(row("Wolf").id).id, 9, 8, 0);
  encounters.patchEnemyHp(row("Rugo").id, 1, "alive");
  const ranked = rankFoes(world.campaign(), world.encounter(), row("Wolf"), standingOn(world.campaignId, world.encounter(), "party")).map((aim) => aim.id);
  assert.ok(ranked.indexOf(row("Rugo").id) > ranked.indexOf(brakk.id), "the wolf goes for the one who fights");
  // Reinforcements are weighed against the party, not against who stands with it.
  const freed = state({ name: "Rugo", custody: "free", withParty: true });
  assert.match(freed.note, /takes a place in the order/, freed.note);
  assert.ok(seated("Rugo") && !row("Rugo").conditions.includes("restrained"), JSON.stringify(row("Rugo").conditions));
  const tied = state({ name: "Rugo", custody: "captive", heldBy: "Brakk", restraint: "bound" });
  assert.match(tied.note, /no turn and no place in the order/, tied.note);
  assert.ok(!seated("Rugo") && row("Rugo").conditions.includes("incapacitated"));
  // Cut loose on the board alone (a condition taken off), and the record says
  // so after the fight.
  encounters.patchEnemyConditions(row("Rugo").id, []);
  encounters.patchEnemyHp(row("Wolf").id, 0, "dead");
  assert.ok((await world.invoke("end_encounter", { outcome: "victory" })).ok);
  assert.equal(getNpcByName(world.campaignId, "Rugo").state.restraint, "none", "no longer bound after the fight");
});

// Beside 1786: the party's own people were counted among the foes when
// reinforcements were weighed.
await test("issue 1786: allies are weighed as nobody's foes when reinforcements come", async () => {
  assert.ok((await world.invoke("move_party", { name: "The Pass" })).ok);
  for (const name of ["Vesh", "Orla", "Tamm", "Ruk"]) {
    upsertNpc({ campaignId: world.campaignId, name, location: "The Pass" });
    assert.ok(state({ name, withParty: true }).ok);
  }
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "rat" }], summary: "Rats" });
  assert.ok(started.ok, JSON.stringify(started));
  const rows = () => encounters.listEnemies(world.encounter().id);
  const allies = rows().filter((row) => world.encounter().sides[row.id] === "party");
  assert.ok(allies.length >= 4, `${allies.length} allies`);
  const more = await world.invoke("add_enemies", { enemies: [{ monster: "rat" }] });
  assert.ok(more.ok, `one more rat beside one rat: ${JSON.stringify(more)}`);
  for (const row of rows().filter((each) => !allies.some((ally) => ally.id === each.id))) {
    encounters.patchEnemyHp(row.id, 0, "dead");
  }
  assert.ok((await world.invoke("end_encounter", { outcome: "victory" })).ok);
});

finish();
