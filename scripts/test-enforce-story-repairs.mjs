// What a correction, a spent turn and an unanswered line do to the story the
// table reads (full arc run 2026-12-28, workstream A4), on real turns against
// a scripted model:
//   - a reply that tells a rest or hours the clock never saw, twice, is made
//     true by the server or noted for the GM, never published against the clock;
//   - a sound set beside a finished telling asks for no second telling;
//   - each result that spends something says what is left of the turn;
//   - a second hit told in the words of the first is told again, not lost;
//   - an out-of-character question about the dice is given the dice;
//   - a spell a hero does not have is answered at the table, not in the story.
import assert from "node:assert/strict";
import { openWorld, hasPack } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-story-repairs");
const { listActiveFacts } = await import("../src/lib/db/facts.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");

const model = await fakeModel();
const settings = { gameSettings: { ttsEnabled: false, narrationGuard: true, dmMode: "ai" } };
async function table(heroes) {
  const world = await openWorld(settings);
  model.pointAt(world);
  return { world, heroes: heroes.map((hero) => world.addHero(hero)) };
}
const said = (request) => (request?.messages ?? []).map((message) => String(message.content ?? ""));
const notes = (index) => said(model.requests[index]).filter((content) => content.startsWith("[System]")).join("\n---\n");
const results = (index) => model.results(model.requests[index]).map((entry) => entry.result);
const systemLines = (world) => listRecentMessages(world.campaignId, 40).filter((message) => message.authorType === "system").map((message) => message.content);
// A bow, so the board's distance is no part of the test.
const BOW = [{ name: "Longbow", qty: 1 }, { name: "Arrows", qty: 20 }];

// An open field with the foe ten squares off, whatever board was drawn.
async function ogreAt(world, heroId) {
  await world.beginFight([{ monster: "ogre", count: 1 }]);
  const kit = await combatKit(world);
  const [ogre] = world.enemies();
  kit.openField();
  kit.place(heroId, 2, 2);
  kit.place(ogre.id, 9, 2);
  kit.setEnemy(ogre.id, { ac: 8, maxHp: 200, currentHp: 200 });
  return ogre;
}

await test("Two swings: the first result says one attack is left, the second that none is, and an offer of one more is not read by the table.", async () => {
  const { world, heroes: [sarn] } = await table([{ name: "Sarnivax", class: "paladin", level: 5, equipment: BOW, abilities: { str: 18 } }]);
  const ogre = await ogreAt(world, sarn.id);
  const swing = () => call("pc_attack", { characterId: sarn.id, attacks: [{ targetEnemyId: ogre.id, weapon: "Longbow" }] });
  world.dice(12, 3);
  model.script([reply({ calls: [swing()] }), reply({ text: "The arrow bites into the ogre's thigh, and it bellows loud enough to shake dust from the beams. Sarnivax has one more swing in him this turn." })]);
  const first = await model.turn(world, "I shoot the ogre with my longbow.", sarn.id, sarn.userId);
  const [one] = results(1);
  assert.match(one.leftThisTurn ?? "", /^For you, not for the story, .*Sarnivax's turn still allows 1 attack left.*; move 30 ft\. Tell what happened and count nothing\.$/, JSON.stringify(one));
  assert.match(first.content, /one more swing/, "a swing that is still there is still offered");
  world.dice(13, 4);
  model.script([reply({ calls: [swing()] }), reply({ text: "A second shaft opens the ogre's belt and the hide under it, and the thing staggers a pace into the table. Sarnivax has one more swing in him this turn." })]);
  const second = await model.turn(world, "And I shoot the ogre again.", sarn.id, sarn.userId);
  const [two] = results(1);
  assert.match(two.leftThisTurn ?? "", / Offer no attack\./, JSON.stringify(two));
  assert.doesNotMatch(second.content, /one more swing/);
  assert.match(second.content, /staggers a pace into the table\./);
  world.close();
});

await test("A second hit told almost word for word like the first is told again, not dropped: the correction says the result is new and untold.", async () => {
  const { world, heroes: [isk] } = await table([{ name: "Isk", class: "monk", level: 5, equipment: BOW, abilities: { dex: 18 } }]);
  const ogre = await ogreAt(world, isk.id);
  const strike = () => call("pc_attack", { characterId: isk.id, attacks: [{ targetEnemyId: ogre.id, weapon: "Longbow" }] });
  const TOLD = "Isk's arrow lands square in the ogre's breastbone and the shock of it runs through the whole great body, and the ogre gives a step.";
  world.dice(15, 3);
  model.script([reply({ calls: [strike()] }), reply({ text: TOLD })]);
  await model.turn(world, "I shoot the ogre with my longbow.", isk.id, isk.userId);
  world.dice(15, 3);
  model.script([reply({ calls: [strike()] }), reply({ text: TOLD }), reply({ text: "The next blow goes in under the ribs, and something in there cracks." })]);
  const dm = await model.turn(world, "I shoot the ogre again.", isk.id, isk.userId);
  assert.match(notes(2), /new and still untold/);
  assert.doesNotMatch(notes(2), /resolve it with the tools/);
  assert.match(dm.content, /under the ribs/);
  world.close();
});

await test("A sound set beside a finished telling runs, and nobody asks the model to tell the moment a second time.", async () => {
  const { world, heroes: [ode] } = await table([{ name: "Ode", class: "rogue", level: 3 }]);
  model.script([
    reply({ text: "Rain finds the gaps in the roof and drums on the crates. Somewhere below, a chain drags once and stops.", calls: [call("set_ambience", { ambience: "rain" })] }),
    reply({ text: "Rain drums on the crates through the gaps in the roof, and a chain drags once below and stops." }),
  ]);
  const dm = await model.turn(world, "I stand still and listen.", ode.id, ode.userId);
  assert.equal(model.requests.length, 1, notes(1));
  assert.match(dm.content, /a chain drags once and stops/);
  world.close();
});

await test("A long rest told twice with nothing resting is given by the server when the players asked for it.", async () => {
  const { world, heroes: [wren] } = await table([{ name: "Wren", class: "druid", level: 3 }]);
  world.patch(wren.id, { currentHp: 5 });
  const quote = "sleep the whole night through";
  const told = `You bank the fire and ${quote}. Grey light finds the camp in the morning.`;
  model.script([reply({ text: told }), reply({ text: told })]);
  model.claims([{ for: quote, claims: [{ kind: "rested", rest: "long", quote }] }, { for: quote, claims: [{ kind: "rested", rest: "long", quote }] }]);
  await model.turn(world, "We make camp and take a long rest until morning.", wren.id, wren.userId);
  const left = listActiveFacts(world.campaignId).map((fact) => fact.fact ?? fact.content ?? "").join("\n");
  assert.ok(world.sheet(wren.id).currentHp > 5 || /rest/.test(left), `the sheet says ${world.sheet(wren.id).currentHp}; ${left}; ${model.requests.length} requests; ${notes(1)}`);
  world.close();
});

await test("Asked out of character about the dice, the GM is sent the dice the table saw, and nothing thrown behind the screen.", async () => {
  const { world, heroes: [ode] } = await table([{ name: "Ode", class: "rogue", level: 3 }]);
  world.dice(14);
  assert.ok((await world.invoke("request_roll", { characterId: ode.id, kind: "skill_check", skill: "stealth", reason: "past the lamp", dc: 12 })).ok);
  world.dice(9);
  await world.invoke("request_roll", { characterId: ode.id, kind: "skill_check", skill: "perception", reason: "the hidden wire", dc: 15, visibility: "dm" });
  world.clearDice();
  model.script([reply({ text: "One Stealth roll, a 14." })]);
  await model.turn(world, "(ooc) @GM What did I roll for stealth just now?", ode.id, ode.userId);
  const sent = said(model.requests[0]).findLast((content) => content.includes("The dice the table has seen most recently")) ?? "";
  assert.ok(sent, said(model.requests[0]).at(-1));
  assert.match(sent.split("The dice the table has seen most recently")[1], /Ode, skill check, stealth: 1d20\S* = 14 \(success\)/i);
  assert.doesNotMatch(sent, /perception/i);
  assert.match(sent, /never describe a roll/);
  world.close();
});

await test("Asked out of character about a level, the GM is sent every hero's level, the one they can take, and the one not earned yet.", async () => {
  const { world, heroes: [ode, fen] } = await table([{ name: "Ode", class: "rogue", level: 2 }, { name: "Fen", class: "bard", level: 3 }]);
  world.patch(ode.id, { xp: 900 });
  world.patch(fen.id, { xp: 950 });
  model.script([reply({ text: "Level 3, from your sheet." })]);
  // The run's: the player guessed one level too many, and the GM agreed.
  await model.turn(world, "(ooc) @GM We finished the act, so can I take level 4 now?", ode.id, ode.userId);
  const sent = said(model.requests[0]).at(-1);
  assert.match(sent, /Ode is level 2 with 900 XP and can take level 3 now, from the sheet; level 4 needs 2700 XP and is not earned yet\./);
  assert.match(sent, /Fen is level 3 with 950 XP; level 4 needs 2700 XP and is not earned yet\./);
  world.close();
});

await test("A spell the hero does not have is answered once at the table, and the model is told so before it writes.", async () => {
  if (!hasPack) {
    return;
  }
  const caster = { ability: "cha", cantrips: ["Eldritch Blast"], known: ["Hex"], prepared: [], slots: {}, spellbook: [] };
  const { world, heroes: [ode] } = await table([{ name: "Ode", class: "warlock", level: 3, spellcasting: caster }]);
  model.script([reply({ text: "The stair goes down into the dark, and nothing on it glows." })]);
  await model.turn(world, "Ode casts Detect Magic if she has it, and otherwise sends Ledger invisible down the stair.", ode.id, ode.userId);
  assert.deepEqual(systemLines(world).filter((line) => /Detect Magic/.test(line)), ["Ode does not have Detect Magic ready, so it is not cast and nothing is spent."]);
  assert.match(notes(0), /Ode does not have Detect Magic\. The table has been told so/);
  // The ones they have, a scroll of the other, and a question, get no line.
  world.patch(ode.id, { equipment: [{ name: "Scroll of Detect Magic", qty: 1 }] });
  for (const line of ["I cast Hex on the lamp.", "I cast Detect Magic from the scroll.", "Could I cast Detect Magic here?"]) {
    model.script([reply({ text: `The lamp gutters and steadies (${line.length}).` })]);
    await model.turn(world, line, ode.id, ode.userId);
  }
  assert.equal(systemLines(world).filter((line) => /does not have/.test(line)).length, 1, systemLines(world).join("\n"));
  world.close();
});

await test("A foe told as held when nothing holds it goes back for one correction; with one really stunned, nothing is said.", async () => {
  const { world, heroes: [ode] } = await table([{ name: "Ode", class: "rogue", level: 5, equipment: BOW }]);
  const ogre = await ogreAt(world, ode.id);
  const told = "The hold took after all. The ogre stands frozen in the lamplight, its club still lifted.";
  model.script([reply({ text: told }), reply({ text: "The ogre shifts its grip on the club and looks for a way past the lamp." })]);
  const freed = await model.turn(world, "I keep low and watch what the ogre does.", ode.id, ode.userId);
  assert.doesNotMatch(freed.content, /hold took|stands frozen/, freed.content);
  assert.match(freed.content, /looks for a way past/);
  (await combatKit(world)).setEnemy(ogre.id, { conditions: ["stunned"], currentHp: 200 });
  model.script([reply({ text: "The ogre stands stunned under the lamp, its jaw slack." })]);
  const held = await model.turn(world, "I keep low and wait for it to move.", ode.id, ode.userId);
  assert.match(held.content, /stands stunned/);
  world.close();
});

await test("A spell nobody asked a hero to cast is refused once, sent again it stands, and asked for or said yes to it is cast at once.", async () => {
  const caster = { ability: "wis", cantrips: ["Guidance"], known: [], prepared: [], slots: {}, spellbook: [] };
  const { world, heroes: [wren, ode] } = await table([{ name: "Wren", class: "druid", level: 3, spellcasting: caster }, { name: "Ode", class: "rogue", level: 3 }]);
  const guide = (reason = "a hand on Ode's shoulder") => call("cast_buff", { characterId: wren.id, spell: "Guidance", targetCharacterIds: [ode.id], reason });
  model.script([reply({ calls: [guide()] }), reply({ text: "The plates in the frames show seven lamps, and the third is scratched out." })]);
  await model.turn(world, "I look at the plates in the frames as we pass, to see which lamps they have drawn.", wren.id, wren.userId);
  assert.match(results(1)[0].error ?? "", /Wren's player did not ask for Guidance/);
  assert.equal(world.sheet(wren.id).concentration ?? null, null);
  model.script([reply({ calls: [guide()] }), reply({ calls: [guide("I send Ode off with what luck I have to give")] }), reply({ text: "A small warmth settles on Ode's shoulder." })]);
  await model.turn(world, "I send Ode off with what luck I have to give.", wren.id, wren.userId);
  assert.ok(results(1)[0].error, "asked once");
  assert.equal(results(2).at(-1).error, undefined, JSON.stringify(results(2).at(-1)));
  model.script([reply({ calls: [guide()] }), reply({ text: "Ode feels it settle again, light as a moth." })]);
  await model.turn(world, "I cast Guidance on Ode.", wren.id, wren.userId);
  assert.equal(results(1)[0].error, undefined, JSON.stringify(results(1)[0]));
  model.script([reply({ calls: [guide()] }), reply({ text: "The warmth settles on Ode once more." })]);
  await model.turn(world, "Yes, do it.", wren.id, wren.userId);
  assert.equal(results(1)[0].error, undefined, "a yes to the GM's offer was refused");
  world.close();
});

await test("A blow the server rolled for a foe after the last telling is told without a correction.", async () => {
  const { world, heroes: [isk] } = await table([{ name: "Isk", class: "monk", level: 5, maxHp: 60 }]);
  const ogre = await ogreAt(world, isk.id);
  (await combatKit(world)).place(ogre.id, 3, 2);
  world.say("dm", "The ogre looms over the table.");
  await new Promise((resolve) => setTimeout(resolve, 5));
  world.dice(18, 4, 4);
  const swung = await world.invoke("enemy_attack", { enemyId: ogre.id, targetCharacterId: isk.id });
  world.clearDice();
  assert.ok(swung.ok, JSON.stringify(swung));
  const quote = "The ogre's club slams into Isk's shoulder";
  const told = `${quote} and drives him back a step. Dust sifts down from the beams.`;
  model.script([reply({ text: told }), reply({ text: "Nothing happens." })]);
  model.claims([{ for: quote, claims: [{ kind: "hit", target: "Isk", quote }] }]);
  const dm = await model.turn(world, "I grit my teeth and look for its eyes.", isk.id, isk.userId);
  assert.equal(model.requests.length, 1, notes(1));
  assert.match(dm.content, /slams into Isk's shoulder/);
  world.close();
});

await test("The notes the server leaves the next turn are no facts of the world to a chapter's extraction or a search of the lore.", async () => {
  const { world, heroes: [isk] } = await table([{ name: "Isk", class: "monk", level: 5 }]);
  const { insertFact } = await import("../src/lib/db/facts.ts");
  const { factsOnFileFor } = await import("../src/lib/dm/fact-consolidation.ts");
  const { handleSearchLore } = await import("../src/lib/dm/lore-search.ts");
  const { noteRefusedCalls } = await import("../src/lib/dm/refused-calls.ts");
  const { notePassedOver } = await import("../src/lib/dm/left-out.ts");
  const { itemNoteSubject } = await import("../src/lib/dm/item-claims-logic.ts");
  noteRefusedCalls(world.campaign(), [{ name: "cast_buff", args: { characterId: isk.id, spell: "Guidance", reason: "lantern" }, result: { error: "Isk does not know Guidance." } }], [{ id: isk.id, name: "Isk" }]);
  notePassedOver(world.campaign(), [{ name: "Isk", content: "I ask the keeper about the lantern in the tower." }]);
  const note = (subject) => insertFact({ campaignId: world.campaignId, category: "party", subject, fact: `Your last narration told of the lantern (${subject}).`, knownBy: "dm", source: "manual" });
  for (const subject of ["Unstarted fight", "Unmoved arrival from Veydra", "Time told with no clock", "Story move: Isk and Ibbeth", itemNoteSubject("Lantern")]) {
    note(subject);
  }
  const secret = "Ibbeth lit the lantern herself and lies about it.";
  insertFact({ campaignId: world.campaignId, category: "npc", subject: "Ibbeth", fact: secret, knownBy: "dm", source: "manual" });
  assert.equal(listActiveFacts(world.campaignId).length, 8);
  const { shown, text } = await factsOnFileFor(world.campaignId, []);
  assert.equal(shown.length, 1, text);
  assert.match(text, /lies about it/);
  const found = JSON.stringify(await handleSearchLore(world.campaignId, JSON.stringify({ query: "lantern" })));
  assert.match(found, /lies about it/);
  assert.doesNotMatch(found, /last narration|does not know Guidance|asks? the keeper/);
  world.close();
});

await test("A speech an earlier scene gave comes back from another mouth inside a new paragraph: the table reads the new part alone.", async () => {
  const { world, heroes: [vesper] } = await table([{ name: "Vesper Ilmarin", class: "wizard", level: 4 }]);
  const BELLS = "But I'll tell you what I never said to a clerk, because you asked before anyone else did. Those crates the grey coats loaded at the weighbridge, I heard them off the deck before she left.";
  const turn = async (text, line) => {
    model.script([reply({ text })]);
    return (await model.turn(world, line, vesper.id, vesper.userId)).content;
  };
  await turn(`The clerk swallows before each sentence, his eyes on the rain. "${BELLS}"`, "I ask the clerk what he heard.");
  const now = `Bren wipes the rail and does not look up from it. "There's a fisher's wife on the outer moorings who keeps the tide-bell schedule. ${BELLS}" The quay comes up out of the rain behind him.`;
  assert.equal(await turn(now, "I ask the skipper who knows the bells."), "Bren wipes the rail and does not look up from it. \"There's a fisher's wife on the outer moorings who keeps the tide-bell schedule.\" The quay comes up out of the rain behind him.");
  world.close();
});

model.close();
finish();
