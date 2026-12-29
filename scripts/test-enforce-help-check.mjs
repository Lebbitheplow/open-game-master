// An ally's help on an ordinary check gives advantage (SRD 5.1, Working
// Together), and an advantage claim the server does not grant is said back,
// never dropped (arc run 2026-12-26, #6).
//
// In a four-hero campaign the GM claimed help on the roll three times
// (advantageSource "help") and each rolled one d20 with nothing said; five
// more helped checks carried no claim at all, the player having written
// "(Arcana, Vesh helping)" beside the check. Help worked only after
// take_action help, which an NPC travelling with the party cannot take.
//   - a claim that names an ally who is there rolls two d20s, and the table
//     reads who helped;
//   - so does a check the roller's player marked as helped, with no claim;
//   - an ally who is down, elsewhere, or untrained with the tool gives
//     nothing, and the answer says why;
//   - in a fight a hero's Help stays the Help action, and an allied creature
//     with no sheet spends its action for the round;
//   - a claim from any other source comes back with where the server reads
//     that source from.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-help-check");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { alliesNamedIn, helpRuling, offersHelpTo, saysAllyHelps } = await import("../src/lib/dm/help-claim-logic.ts");
const { claimedAdvantage } = await import("../src/lib/dm/pc-attack-options.ts");

const ilvane = world.addHero({ name: "Ilvane Merrow", class: "wizard", level: 3, abilities: { int: 16 } });
const tobin = world.addHero({ name: "Tobin Brackenhelm", class: "cleric", level: 3, abilities: { wis: 16 } });
const pip = world.addHero({ name: "Pip Tansy", class: "rogue", level: 3, abilities: { dex: 16 } });
world.patch(pip.id, { proficiencies: { ...pip.proficiencies, tools: ["thieves' tools"] } });
world.patch(tobin.id, { proficiencies: { ...tobin.proficiencies, tools: [] } });

const model = await fakeModel();
model.pointAt(world);

const lastRoll = () => listRecentRolls(world.campaignId, 1)[0];
const d20s = (roll) => roll.breakdown.terms.find((term) => term.kind === "dice" && term.sides === 20)?.dice.length ?? 0;
const rollResult = (index = 1) => model.results(model.requests[index]).at(-1)?.result ?? {};
const systemLines = () => listRecentMessages(world.campaignId, 12).filter((message) => message.authorType === "system").map((message) => message.content);
let told = 0;
// One request_roll and the narration after it: the turn of a player's line.
async function rolled(line, sheet, args, faces = [7, 15]) {
  model.script([reply({ calls: [call("request_roll", { kind: "skill_check", characterId: sheet.id, ...args })] }), reply({ text: `The work goes on by lamplight, page ${(told += 1)}.` })]);
  model.claims([]);
  world.dice(faces);
  await model.turn(world, line, sheet.id, sheet.userId);
  world.clearDice();
  return rollResult();
}

// ---- the reader (pure) ----

const TABLE = [
  { id: "tobin", name: "Tobin Brackenhelm" },
  { id: "pip", name: "Pip Tansy" },
  { id: "vesh", name: "Vesh" },
];

await test("An ally is found by whole name or first name, in the claims the run's GM sent.", () => {
  assert.deepEqual(alliesNamedIn("Tobin helps read the old church hand", TABLE).map((ally) => ally.id), ["tobin"]);
  assert.deepEqual(alliesNamedIn("Tobin Brackenhelm throws his whole weight beside her shoulder", TABLE).map((ally) => ally.id), ["tobin"]);
  assert.deepEqual(alliesNamedIn("Vesh knows the scriptorium's shelves and what survived the flood", TABLE).map((ally) => ally.id), ["vesh"]);
  assert.deepEqual(alliesNamedIn("her friend holds the lamp", TABLE), []);
  // A first name two people share names neither.
  assert.deepEqual(alliesNamedIn("Corl holds the boat", [{ id: "a", name: "Corl Sedge" }, { id: "b", name: "Corl the Younger" }]), []);
});

await test("What says an ally helps, in the run's own lines, and what does not.", () => {
  const vesh = TABLE[2];
  const tobinAlly = TABLE[0];
  const pipAlly = TABLE[1];
  for (const [line, ally] of [
    ["Grusha sets her shoulder to the door. (Athletics, Tobin helping)", tobinAlly],
    ["Ilvane searches the pulped shelves. (Investigation, Vesh helping)", vesh],
    ["(Religion, with Vesh helping)", vesh],
    ["(Arcana, with Tobin helping)", tobinAlly],
    ["(Arcana, with advantage from Vesh's help)", vesh],
    ["(Arcana, DC 20 as before, with advantage from Pip's Help and Guidance from Tobin)", pipAlly],
    ["Reading the second journal's margin notes with Vesh's help for the words of Osseth's binding rite", vesh],
    ["with Guidance on her and Vesh holding the page (Help). Arcana, to finish the rite.", vesh],
    ["with Vesh beside her taking the Help action", vesh],
    ["Tobin helps Grusha heave the door back", tobinAlly],
  ]) {
    assert.equal(saysAllyHelps(line, ally, TABLE), true, line);
  }
  for (const [line, ally] of [
    ["(Arcana, DC 20 as before, with advantage from Pip's Help and Guidance from Tobin)", tobinAlly],
    ["Tobin reads the inscriptions aloud, with Vesh confirming each word", vesh],
    ["Ilvane works alone, without Tobin's help.", tobinAlly],
    ["No help from Vesh this time: she is watching the door.", vesh],
    ["Vesh says nothing. I could use some help here.", vesh],
    ["Tobin holds the lamp while Pip keeps watch.", tobinAlly],
  ]) {
    assert.equal(saysAllyHelps(line, ally, TABLE), false, line);
  }
  assert.equal(offersHelpTo("I help Ilvane with the ledgers and hold the lamp.", { name: "Ilvane Merrow" }, TABLE), true);
  assert.equal(offersHelpTo("Tobin assists Ilvane Merrow at the desk.", { name: "Ilvane Merrow" }, TABLE), true);
  assert.equal(offersHelpTo("I cannot help Ilvane from here.", { name: "Ilvane Merrow" }, TABLE), false);
  assert.equal(offersHelpTo("I help myself to the bread.", { name: "Ilvane Merrow" }, TABLE), false);
});

const able = (id, name, kind = "hero", more = {}) => ({ id, name, kind, cannot: null, trainedWith: () => true, ...more });
const base = { roller: { id: "ilvane", name: "Ilvane" }, claimed: false, claimReason: "", reason: "", rollerLines: [], otherLines: [], inFight: false };

await test("The ruling: who may help, and what a claim that is not granted says.", () => {
  assert.equal(helpRuling({ ...base, candidates: [able("tobin", "Tobin")] }), null, "nobody claimed help");
  const given = helpRuling({ ...base, claimed: true, claimReason: "Tobin helps read the old church hand", candidates: [able("tobin", "Tobin")] });
  assert.equal(given.granted && given.helper.id, "tobin");
  const unnamed = helpRuling({ ...base, claimed: true, claimReason: "a second pair of eyes", candidates: [able("tobin", "Tobin"), able("pip", "Pip", "hero", { cannot: "is at 0 hit points" })] });
  assert.equal(unnamed.granted, false);
  assert.match(unnamed.note, /names no ally who is with Ilvane\. Name who helps \(Tobin\) in advantageReason/);
  const down = helpRuling({ ...base, claimed: true, claimReason: "Pip steadies the page", candidates: [able("pip", "Pip", "hero", { cannot: "is at 0 hit points" })] });
  assert.equal(down.granted, false);
  assert.match(down.note, /Pip is at 0 hit points/);
  // SRD 5.1, Working Together: no help with a tool they are not trained with.
  const untrained = helpRuling({ ...base, claimed: true, claimReason: "Tobin holds the lock steady", tool: "thieves' tools", candidates: [able("tobin", "Tobin", "hero", { trainedWith: () => false })] });
  assert.match(untrained.note, /Tobin is not trained with thieves' tools/);
  // In a fight a hero's Help is their action, taken on their own turn.
  const fighting = helpRuling({ ...base, inFight: true, claimed: true, claimReason: "Tobin helps", candidates: [able("tobin", "Tobin")] });
  assert.equal(fighting.granted, false);
  assert.match(fighting.note, /in a fight Help is Tobin's action: on Tobin's own turn send take_action help .* targetCharacterId ilvane/);
  // An allied creature with no sheet has no take_action: its Help is ruled here.
  const ally = helpRuling({ ...base, inFight: true, rollerLines: ["(Arcana, with advantage from Vesh's help)"], candidates: [able("tobin", "Tobin"), able("vesh", "Vesh", "combatant")] });
  assert.equal(ally.granted && ally.helper.id, "vesh");
  assert.equal(ally.saidBy, "player");
  // The second of two named who can help is taken when the first cannot.
  const second = helpRuling({ ...base, claimed: true, claimReason: "Pip and Tobin both lean in", candidates: [able("pip", "Pip", "hero", { cannot: "is not with Ilvane" }), able("tobin", "Tobin")] });
  assert.equal(second.granted && second.helper.id, "tobin");
});

await test("A claim set aside says where the server reads that source from, for a check and for an attack, and help on a save is told it is for checks.", () => {
  for (const source of ["condition", "cover", "light", "range", "help", "flanking", "feature", "spell", "inspiration"]) {
    for (const on of ["check", "attack"]) {
      const claim = claimedAdvantage({ requested: "advantage", source, reason: "the fiction", byAi: true, on });
      assert.equal(claim.requested, "none");
      assert.ok(claim.note.startsWith(`the advantage claimed from ${source} was set aside: `) && claim.note.length > 70, claim.note);
    }
  }
  assert.match(claimedAdvantage({ requested: "disadvantage", source: "light", reason: "", byAi: true, on: "check" }).note, /send by 'sight', and seenIn/);
  assert.match(claimedAdvantage({ requested: "advantage", source: "help", reason: "Tobin", byAi: true, on: "attack" }).note, /take_action help with targetCharacterId and targetEnemyId/);
  assert.equal(claimedAdvantage({ requested: "advantage", source: "other", reason: "high ground", byAi: true }).requested, "advantage");
  assert.equal(claimedAdvantage({ requested: "advantage", source: "help", reason: "", byAi: false }).requested, "advantage", "a person at the console rules freely");
});

// ---- at the table ----

await test("F30: the GM claims Tobin's help on Ilvane's History check: two d20s, the answer says so, and the table reads who helped.", async () => {
  const result = await rolled("Ilvane reads the sinking's papers by the window.", ilvane, {
    skill: "history",
    difficulty: "moderate",
    advantage: "advantage",
    advantageSource: "help",
    advantageReason: "Tobin helps read the old church hand",
    reason: "Ilvane reads the sinking's papers",
  });
  assert.equal(d20s(lastRoll()), 2, "one d20 was rolled for a helped check");
  assert.equal(lastRoll().advantage, "advantage");
  assert.ok(result.conditionEffects?.includes("with Tobin Brackenhelm's help: advantage (Working Together)"), JSON.stringify(result));
  assert.equal(result.advantageNote, undefined);
  assert.ok(systemLines().includes("With Tobin Brackenhelm's help, Ilvane Merrow rolls History with advantage."), systemLines().join(" | "));
});

await test("F125: the player marks the help beside the check and the GM's call carries none: the server gives it all the same.", async () => {
  const result = await rolled("Ilvane lays the journal open on the cradle. (Arcana, with Tobin helping)", ilvane, { skill: "arcana", difficulty: "hard", reason: "Ilvane compares the gap in the rite with the relic's sigil" });
  assert.equal(d20s(lastRoll()), 2);
  assert.ok(result.conditionEffects?.some((note) => note.startsWith("with Tobin Brackenhelm's help")), JSON.stringify(result));
});

await test("A check nobody helps with rolls one d20 and says nothing of help.", async () => {
  const result = await rolled("Ilvane reads on alone while Tobin keeps the door. (History)", ilvane, { skill: "history", difficulty: "moderate", reason: "reading on" }, [9]);
  assert.equal(d20s(lastRoll()), 1);
  assert.equal(result.advantageNote, undefined);
  assert.ok(!(result.conditionEffects ?? []).some((note) => note.includes("help")));
});

await test("A claim of help that names nobody who is there rolls one d20, and the answer names who could help.", async () => {
  const result = await rolled("Ilvane studies the residue.", ilvane, { skill: "arcana", difficulty: "moderate", advantage: "advantage", advantageSource: "help", advantageReason: "the ferryman steadies the boat", reason: "the residue" }, [9]);
  assert.equal(d20s(lastRoll()), 1);
  assert.match(result.advantageNote, /was not given: advantageReason names no ally who is with Ilvane Merrow\. Name who helps \(Tobin Brackenhelm, Pip Tansy\)/);
});

await test("An ally at 0 hit points helps nobody, and the answer says so.", async () => {
  world.patch(tobin.id, { currentHp: 0 });
  const result = await rolled("Ilvane reads the plans.", ilvane, { skill: "history", difficulty: "moderate", advantage: "advantage", advantageSource: "help", advantageReason: "Tobin helps", reason: "the plans" }, [9]);
  world.patch(tobin.id, { currentHp: world.sheet(tobin.id).maxHp });
  assert.equal(d20s(lastRoll()), 1);
  assert.match(result.advantageNote, /Tobin Brackenhelm is at 0 hit points/);
});

await test("A tool check is helped only by one trained with the tool (SRD 5.1, Working Together).", async () => {
  const lock = { kind: "ability_check", ability: "dex", tool: "thieves' tools", difficulty: "moderate", advantage: "advantage", advantageSource: "help", reason: "the lock" };
  const untrained = await rolled("Ilvane tries the lock with Pip's picks.", ilvane, { ...lock, advantageReason: "Tobin holds the lamp close" }, [9]);
  assert.equal(d20s(lastRoll()), 1);
  assert.match(untrained.advantageNote, /Tobin Brackenhelm is not trained with thieves' tools and cannot help with it/);
  await rolled("Ilvane tries the lock again.", ilvane, { ...lock, advantageReason: "Pip guides her hands" });
  assert.equal(d20s(lastRoll()), 2);
});

await test("Someone who travels with the party helps as a hero does; someone who does not is not found, and the answer says who is.", async () => {
  await world.invoke("set_npc", { name: "Vesh", attitude: "friendly", gender: "Female" });
  const stranger = await rolled("Ilvane searches the pulped shelves. (Investigation, Vesh helping)", ilvane, { skill: "investigation", difficulty: "moderate", advantage: "advantage", advantageSource: "help", advantageReason: "Vesh knows the scriptorium's shelves", reason: "searching the shelves" }, [9]);
  assert.equal(d20s(lastRoll()), 1, "an NPC who is not with the party helped");
  assert.match(stranger.advantageNote, /names no ally who is with Ilvane Merrow/);
  await world.invoke("npc_state", { name: "Vesh", withParty: true });
  const result = await rolled("Ilvane searches the shelves once more. (Investigation, Vesh helping)", ilvane, { skill: "investigation", difficulty: "moderate", reason: "searching the shelves again" });
  assert.equal(d20s(lastRoll()), 2);
  assert.ok(result.conditionEffects?.includes("with Vesh's help: advantage (Working Together)"), JSON.stringify(result));
  assert.ok(systemLines().includes("With Vesh's help, Ilvane Merrow rolls Investigation with advantage."));
});

await test("Every other source the server reads itself comes back as a note, advantage and disadvantage alike; Inspiration held is spent as useInspiration spends it.", async () => {
  const lit = await rolled("Ilvane squints at the far wall.", ilvane, { skill: "perception", difficulty: "moderate", by: "sight", advantage: "disadvantage", advantageSource: "light", advantageReason: "the lamp is guttering", reason: "the far wall" }, [9]);
  assert.equal(d20s(lastRoll()), 1);
  assert.match(lit.advantageNote, /the disadvantage claimed from light was set aside: light is read from the call's own fields/);
  const save = model.script([reply({ calls: [call("request_roll", { kind: "saving_throw", ability: "con", dc: 12, characterId: ilvane.id, advantage: "advantage", advantageSource: "help", advantageReason: "Tobin steadies her", reason: "the cold" })] }), reply({ text: "The cold bites and passes." })]);
  void save;
  model.claims([]);
  world.dice([9]);
  await model.turn(world, "Ilvane grits her teeth against the cold.", ilvane.id, ilvane.userId);
  world.clearDice();
  assert.equal(d20s(lastRoll()), 1);
  assert.match(rollResult().advantageNote, /Help is for an ability check or an attack, never this roll/);
  await world.invoke("set_condition", { characterId: ilvane.id, condition: "inspiration" });
  const before = world.sheet(ilvane.id);
  const inspired = await rolled("Ilvane reads the last page.", ilvane, { skill: "history", difficulty: "moderate", advantage: "advantage", advantageSource: "inspiration", advantageReason: "she spends her Inspiration", reason: "the last page" });
  assert.equal(d20s(lastRoll()), 2, `Inspiration held was not spent for advantage: ${JSON.stringify(inspired)} / ${JSON.stringify(before.resources)}`);
  assert.equal(inspired.advantageNote, undefined);
});

// ---- in a fight ----

await test("In a fight a hero's Help is their action (take_action help), and an allied creature spends its action for the round: once.", async () => {
  await world.beginFight([{ monster: "goblin", count: 1 }]);
  const vesh = world.enemies().find((enemy) => enemy.displayName === "Vesh");
  assert.ok(vesh, `Vesh is not on the board: ${world.enemies().map((enemy) => enemy.displayName).join(", ")}`);
  // Ilvane acts first and nobody before her: an ally whose turn came and was
  // left takes it herself (ally-turn-logic.ts), and has no action to help with.
  const { saveEncounter } = await import("../src/lib/db/encounters.ts");
  const fight = world.encounter();
  const at = (entry) => (entry.characterId === ilvane.id ? 0 : entry.enemyId === vesh.id ? 2 : 1);
  saveEncounter({ ...fight, order: [...fight.order].sort((one, other) => at(one) - at(other)), turnIndex: 0, legendary: { ...fight.legendary, due: [], acted: undefined, handoff: undefined } });
  const rite = { skill: "arcana", difficulty: "hard", reason: "Ilvane speaks the next line of the binding rite" };
  const hero = await rolled("Ilvane speaks the line. (Arcana, Tobin helping)", ilvane, rite, [9]);
  assert.equal(d20s(lastRoll()), 1, "a hero's Help in a fight was given without their action");
  assert.match(hero.advantageNote, /in a fight Help is Tobin Brackenhelm's action/);
  const helped = await rolled("Ilvane speaks the line again, with Vesh beside her taking the Help action. (Arcana, with advantage from Vesh's help)", ilvane, rite);
  assert.equal(d20s(lastRoll()), 2, `an ally's Help in a fight gave nothing: ${JSON.stringify(helped)}`);
  const again = await rolled("And once more. (Arcana, with advantage from Vesh's help)", ilvane, rite, [9]);
  assert.equal(d20s(lastRoll()), 1, "the ally helped twice in one round");
  assert.match(again.advantageNote, /Vesh has already taken its action this round, and Help is an action/);
  await world.invoke("end_encounter", { outcome: "victory" });
});

model.close();
await finish();
