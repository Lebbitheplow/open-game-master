// The NPC state sheet (src/lib/dm/npc-state-logic.ts): the server keeps whether
// a tracked NPC is free or a prisoner, what holds them, and whether they
// stand or are down, and the GM reads it on the roster every turn. Before it,
// a prisoner taken at a mill stayed "at the mill" in the record while the
// party marched him off, and was forgotten.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply, call } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-npc-state");
const logic = await import("../src/lib/dm/npc-state-logic.ts");
const { handleNpcState, npcStateTools } = await import("../src/lib/dm/npc-state-tools.ts");
const { rankNpcsForPrompt } = await import("../src/lib/dm/npc-rank-logic.ts");
const { upsertNpc, getNpcByName, listNpcs } = await import("../src/lib/db/npcs.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { dmTurnToolCatalogue } = await import("../src/lib/dm/turn-tools.ts");

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);
const brakk = world.addHero({ name: "Brakk", race: "half-orc", class: "barbarian" });

const state = (args) => handleNpcState(world.campaign(), JSON.stringify(args));
const sheetOf = (name) => getNpcByName(world.campaignId, name).state;

// ---- Pure rules ----------------------------------------------------------

await test("what somebody carries is told as what they carry, never as what they are (full epic run 2027-01-01)", () => {
  const carrying = { ...logic.DEFAULT_NPC_STATE, carries: ["the sealed ledger", "a brass whistle"] };
  assert.equal(logic.npcIsNow(carrying), "is now free and on their feet and carries the sealed ledger; a brass whistle");
  assert.equal(logic.npcIsNow({ ...carrying, condition: "wounded" }), "is now wounded and carries the sealed ledger; a brass whistle");
  assert.equal(logic.npcIsNow(logic.DEFAULT_NPC_STATE), "is now free and on their feet");
});

await test("a row written before the sheet reads as free, unbound and standing", () => {
  for (const raw of ["", null, undefined, "not json", "[]", '{"custody":"sideways"}']) {
    assert.deepEqual(logic.parseNpcState(raw), logic.DEFAULT_NPC_STATE);
  }
  assert.equal(logic.serializeNpcState(logic.DEFAULT_NPC_STATE), "", "the default keeps an empty column");
  assert.equal(logic.npcStateWords(logic.DEFAULT_NPC_STATE), "");
});

await test("a declared change keeps what it does not name, and freeing removes the bonds", () => {
  const taken = logic.applyNpcStatePatch(logic.DEFAULT_NPC_STATE, { custody: "captive", heldBy: "Mara", restraint: "bound" });
  assert.deepEqual(taken.state, { custody: "captive", heldBy: "Mara", restraint: "bound", condition: "up", withParty: false, disarmed: false, carries: [] });
  const hurt = logic.applyNpcStatePatch(taken.state, { condition: "wounded" });
  assert.equal(hurt.state.heldBy, "Mara");
  assert.equal(logic.npcStateWords(hurt.state), "prisoner of Mara, bound, wounded");
  const freed = logic.applyNpcStatePatch(hurt.state, { custody: "free" });
  assert.deepEqual(freed.state, { custody: "free", heldBy: "", restraint: "none", condition: "wounded", withParty: false, disarmed: false, carries: [], freedBy: "Mara" }, "who held them is remembered (party-npcs-fight.ts)");
  const handed = logic.applyNpcStatePatch(taken.state, { heldBy: "Brakk" });
  assert.equal(handed.state.heldBy, "Brakk", "a new keeper alone hands the prisoner over");
});

await test("a prisoner needs a keeper, and the dead stay dead", () => {
  assert.match(logic.applyNpcStatePatch(logic.DEFAULT_NPC_STATE, { custody: "captive" }).error, /heldBy/);
  const dead = logic.applyNpcStatePatch(logic.DEFAULT_NPC_STATE, { condition: "dead" }).state;
  assert.match(logic.applyNpcStatePatch(dead, { condition: "up" }).error, /dead/);
  assert.match(logic.applyNpcStatePatch(dead, { restraint: "bound" }).error, /dead/);
});

await test("a prisoner stays near the roster's head wherever the record puts them", () => {
  const roster = [
    { name: "Far Away", location: "Roccanera" },
    { name: "Rugo", location: "the old mill", inView: true },
    { name: "Here", location: "the square" },
  ];
  assert.deepEqual(
    rankNpcsForPrompt(roster, { location: "the square", text: "" }).map((npc) => npc.name),
    ["Rugo", "Here", "Far Away"],
  );
});

// ---- The tool ------------------------------------------------------------

await test("npc_state records a prisoner and refuses what it cannot apply, writing nothing", () => {
  upsertNpc({ campaignId: world.campaignId, name: "Uomo armato", location: "the old mill" });
  assert.ok(npcStateTools.some((tool) => tool.function.name === "npc_state"));
  const unknown = state({ name: "Nobody Here", custody: "free" });
  assert.equal(unknown.retry, true);
  assert.equal(state({ name: "Uomo armato" }).retry, true, "nothing changed is a call to fix");
  assert.equal(state({ name: "Uomo armato", restraint: "handcuffed" }).retry, true, "a value off the list");
  assert.match(state({ name: "Uomo armato", custody: "captive" }).error, /heldBy/);
  assert.deepEqual(sheetOf("Uomo armato"), logic.DEFAULT_NPC_STATE, "refusals wrote nothing");
  const taken = state({ name: "Uomo armato", custody: "captive", heldBy: "Mara", restraint: "bound" });
  assert.equal(taken.ok, true);
  assert.equal(taken.state, "prisoner of Mara, bound");
  assert.equal(sheetOf("Uomo armato").heldBy, "Mara");
  const freed = state({ name: "Uomo armato", custody: "free" });
  assert.equal(freed.state, "free and on their feet");
  assert.deepEqual(JSON.parse(getDatabase().prepare("SELECT state_json FROM npcs WHERE name = ?").get("Uomo armato").state_json), { ...logic.DEFAULT_NPC_STATE, freedBy: "Mara" }, "free, and remembered as having been held");
});

// ---- A whole turn --------------------------------------------------------

await test("the GM sees the prisoner on the roster on the next turn, with the tool on offer", async () => {
  assert.ok(dmTurnToolCatalogue(world.campaign()).some((tool) => tool.function.name === "npc_state"));
  upsertNpc({ campaignId: world.campaignId, name: "Aldren", location: "" });
  model.script([
    reply({ calls: [call("npc_state", { name: "Aldren", custody: "captive", heldBy: "Mara", restraint: "chained" })] }),
    reply({ text: "Mara snaps the irons shut on Aldren's wrists." }),
  ]);
  await model.turn(world, "We chain Aldren.", brakk.id);
  assert.equal(sheetOf("Aldren").restraint, "chained");
  model.script([reply({ text: "The road is quiet." })]);
  await model.turn(world, "We walk on.", brakk.id);
  const system = model.requests.at(-1).messages.map((message) => String(message.content ?? "")).join("\n");
  assert.match(system, /- Aldren: [a-z]+, prisoner of Mara, in chains/);
  assert.match(system, /call npc_state when the story changes it/, "the custody group and its rule ride while someone is tracked");
});

// ---- Who travels with the party ------------------------------

const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const placeOf = (name) => getNpcByName(world.campaignId, name).location;
const candidate = (id, state, extra = {}) => ({ id, name: id, state: { ...logic.DEFAULT_NPC_STATE, ...state }, ...extra });

await test("who follows the party: its travellers, its prisoners, and the prisoners of those who travel with it", () => {
  const followers = logic.partyFollowers([
    candidate("Mara", { withParty: true }),
    candidate("Aldren", { custody: "captive", heldBy: "Mara" }),
    candidate("Rugo", { custody: "captive", heldBy: "Brakk" }),
    candidate("Nera", {}),
    candidate("Held by Nera", { custody: "captive", heldBy: "Nera" }),
    candidate("Loop A", { custody: "captive", heldBy: "Loop B" }),
    candidate("Loop B", { custody: "captive", heldBy: "Loop A" }),
  ], ["Brakk"]);
  assert.deepEqual(followers.sort(), ["Aldren", "Mara", "Rugo"]);
});

// Issue 1466: a prisoner the town watch cuffed at Mallowcross was taken for
// the party's, because nobody tracked "the watch", and stood in every fight
// after it.
await test("a prisoner of someone the record does not know stays put; the party's own prisoners go, by any name it goes by", () => {
  const party = ["Mike Arden", "Ser Veyra"];
  const followers = logic.partyFollowers([
    candidate("Rusk", { custody: "captive", heldBy: "the Mallowcross watch", restraint: "chained", condition: "unconscious" }),
    candidate("By Mike", { custody: "captive", heldBy: "Mike" }),
    candidate("By both", { custody: "captive", heldBy: "Mike and Veyra" }),
    candidate("By the party", { custody: "captive", heldBy: "the party" }),
    candidate("Ser Veyra", {}),
    candidate("By the companion", { custody: "captive", heldBy: "Ser Veyra" }),
    candidate("Ward", {}),
    candidate("Voss", { custody: "captive", heldBy: "Ward" }),
    candidate("Rusk, taken along", { custody: "captive", heldBy: "the Mallowcross watch", withParty: true }),
  ], party);
  assert.deepEqual(followers.sort(), ["By Mike", "By both", "By the companion", "By the party", "Rusk, taken along"].sort());
  assert.equal(logic.keptByParty("Sergeant Mikel", party), false, "a name that only begins like a hero's is someone else");
  assert.equal(logic.keptByParty("Ser Aldo of the watch", party), false, "nor one that shares a title");
  assert.equal(logic.keptByParty("", party), false);
  assert.equal(logic.keptByParty("il gruppo", []), true);
  assert.equal(logic.keptByParty("the party's guards", []), true);
});

await test("when the party moves, its travellers and prisoners are moved with it and nobody else is", async () => {
  upsertCurrentLocation({ campaignId: world.campaignId, name: "Malfosso" });
  for (const name of ["Capitana Mara", "Prigioniero", "Nera"]) {
    upsertNpc({ campaignId: world.campaignId, name, location: "Malfosso" });
  }
  state({ name: "Capitana Mara", withParty: true });
  state({ name: "Prigioniero", custody: "captive", heldBy: "Capitana Mara", restraint: "bound" });
  upsertCurrentLocation({ campaignId: world.campaignId, name: "Roccanera road" });
  assert.equal(placeOf("Capitana Mara"), "Roccanera road");
  assert.equal(placeOf("Prigioniero"), "Roccanera road");
  assert.equal(placeOf("Nera"), "Malfosso");
  state({ name: "Prigioniero", custody: "free" });
  upsertCurrentLocation({ campaignId: world.campaignId, name: "Roccanera" });
  assert.equal(placeOf("Prigioniero"), "Roccanera road", "freed, he stays where he was let go");
  assert.equal(placeOf("Capitana Mara"), "Roccanera");
  assert.match(logic.npcStateWords(sheetOf("Capitana Mara")), /with the party/);
});

// ---- What they carry -----------------------------------------

await test("what an NPC carries is a short list of story things, replaced whole, and disarming is noted", () => {
  upsertNpc({ campaignId: world.campaignId, name: "Sergente" });
  const carried = state({ name: "Sergente", carries: ["the magistrate's order", "a cell key"], disarmed: true });
  assert.equal(carried.state, "disarmed, carries the magistrate's order; a cell key");
  assert.equal(state({ name: "Sergente", carries: ["the magistrate's order"] }).state, "disarmed, carries the magistrate's order", "the list is replaced, not added to");
  const tooMany = state({ name: "Sergente", carries: Array.from({ length: 9 }, (_, index) => `thing ${index}`) });
  assert.match(tooMany.error, /limit of 8/);
  const tooLong = state({ name: "Sergente", carries: ["x".repeat(61)] });
  assert.match(tooLong.error, /over 60 characters/);
  assert.deepEqual(sheetOf("Sergente").carries, ["the magistrate's order"], "a refusal wrote nothing");
  state({ name: "Sergente", carries: [], disarmed: false });
  assert.equal(logic.serializeNpcState(sheetOf("Sergente")), "", "emptied, the column is empty again");
});

// ---- A name the story reveals --------------------------------

await test("a revealed name renames the same person: who they are and their sheet stay, the old name still finds them", () => {
  const row = upsertNpc({ campaignId: world.campaignId, name: "Uomo armato del mulino", attitude: "hostile", trait: "a scar across the jaw" });
  const told = state({ name: "Uomo armato del mulino", revealedName: "Rugo", custody: "captive", heldBy: "Brakk", restraint: "bound" });
  assert.equal(told.npc, "Rugo");
  assert.equal(told.formerly, "Uomo armato del mulino");
  const rugo = getNpcByName(world.campaignId, "Rugo");
  assert.equal(rugo.id, row.id);
  assert.ok(rugo.aliases.includes("Uomo armato del mulino"));
  assert.equal(getNpcByName(world.campaignId, "Uomo armato del mulino").id, row.id, "the old name still finds him");
  assert.equal(rugo.attitude, "hostile");
  assert.equal(rugo.trait, "a scar across the jaw");
  assert.equal(rugo.state.heldBy, "Brakk");
});

await test("a revealed name another NPC already answers to is refused and nothing is written", () => {
  upsertNpc({ campaignId: world.campaignId, name: "Daro" });
  upsertNpc({ campaignId: world.campaignId, name: "Lo sconosciuto" });
  const refused = state({ name: "Lo sconosciuto", revealedName: "Daro", condition: "wounded" });
  assert.equal(refused.refused, "rules");
  const still = getNpcByName(world.campaignId, "Lo sconosciuto");
  assert.equal(still.name, "Lo sconosciuto");
  assert.equal(still.state.condition, "up", "the state was not written either");
});


// ---- The narration held to the record -------------------------

const guard = await import("../src/lib/dm/npc-state-guard-logic.ts");
const { readStateGuard } = await import("../src/lib/dm/npc-state-guard.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");

await test("the read is due only when someone named is held or down, a change shows, or the party moves holding someone", () => {
  const free = { name: "Nera", aliases: [], record: "" };
  const held = { name: "Rugo", aliases: [], record: "prisoner of Brakk, bound" };
  assert.equal(guard.stateGuardDue({ named: [free], narration: "Nera hands out the bread.", partyMoved: false, partyFollowed: false }), false);
  assert.equal(guard.stateGuardDue({ named: [], narration: "The road is empty.", partyMoved: false, partyFollowed: true }), false);
  assert.equal(guard.stateGuardDue({ named: [held], narration: "Rugo stares.", partyMoved: false, partyFollowed: true }), true);
  assert.equal(guard.stateGuardDue({ named: [free], narration: "Nera falls, svenuta.", partyMoved: false, partyFollowed: false }), true);
  assert.equal(guard.stateGuardDue({ named: [], narration: "You set off.", partyMoved: true, partyFollowed: true }), true);
  assert.deepEqual(guard.peopleNamed("Rugo grunts.", [held, free]).map((person) => person.name), ["Rugo"]);
});

await test("the reader's reply is held to the people asked about and to words really in the narration", () => {
  const people = [{ name: "Rugo", aliases: ["Uomo armato"], record: "prisoner of Brakk, bound" }];
  const narration = "Rugo afferra l'ascia e colpisce la guardia.";
  const reading = guard.parseStateReading(
    JSON.stringify({
      clashes: [
        { name: "Uomo armato", quote: "afferra l'ascia", problem: "he is bound" },
        { name: "Rugo", quote: "words not in the narration", problem: "x" },
        { name: "Somebody else", quote: "colpisce", problem: "x" },
      ],
      unrecorded: [{ name: "Rugo", change: "wounded" }, { name: "Rugo", change: "twice" }, { name: "Nobody", change: "dead" }],
    }),
    narration,
    people,
  );
  assert.deepEqual(reading.clashes, [{ name: "Rugo", quote: "afferra l'ascia", problem: "he is bound" }]);
  assert.deepEqual(reading.unrecorded, [{ name: "Rugo", change: "wounded" }]);
  // Full arc run 2026-12-28, #36: nothing contradicts a record that says only
  // "free, on their feet", and a foe of the running fight is the fight's.
  const curator = [{ name: "The Curator", aliases: [], record: "" }];
  const sat = "The Curator sits down on the step, wounded.";
  const found = JSON.stringify({ clashes: [{ name: "The Curator", quote: "sits down on the step", problem: "she is on her feet" }], unrecorded: [{ name: "The Curator", change: "wounded" }] });
  assert.deepEqual(guard.parseStateReading(found, sat, curator), { clashes: [], unrecorded: [{ name: "The Curator", change: "wounded" }] });
  assert.deepEqual(guard.parseStateReading(found, sat, curator, ["The Curator Ascendant"]), { clashes: [], unrecorded: [] });
  assert.equal(guard.parseStateReading("no json", narration, people), null);
  assert.equal(guard.parseStateReading('{"clashes":[]}', narration, people), null);
  assert.match(guard.stateGuardPrompt({ clashes: [], unrecorded: [{ name: "Rugo", change: "taken prisoner" }] }), /Call npc_state[\s\S]*Your narration stands/);
  assert.match(guard.stateGuardPrompt(reading), /narrate this moment again in full/);
});

await test("the guard asks nothing when nobody named is held, down or changing, and finds nothing when the reader fails", async () => {
  const turn = createDmTurn(world.campaignId, []);
  let asked = 0;
  const reader = async () => {
    asked += 1;
    return null;
  };
  assert.equal(await readStateGuard(world.campaign(), turn, ["Brakk"], "Nera hands out the bread.", [], reader), null);
  assert.equal(asked, 0, "no call for a quiet scene");
  assert.equal(await readStateGuard(world.campaign(), turn, ["Brakk"], "Aldren rattles his chains.", [], reader), null);
  assert.equal(asked, 1, "a held man named is read, and a failed read finds nothing");
});

await test("a capture the prose shows with no npc_state sends the narrator back once for the call, and the narration stands", async () => {
  upsertNpc({ campaignId: world.campaignId, name: "Bandito", location: "" });
  model.script([
    reply({ text: "Brakk stende il Bandito con un pugno e lo lega al carro." }),
    reply({ text: JSON.stringify({ clashes: [], unrecorded: [{ name: "Bandito", change: "knocked out and tied, prisoner of Brakk" }] }) }),
    reply({ calls: [call("npc_state", { name: "Bandito", custody: "captive", heldBy: "Brakk", restraint: "bound", condition: "unconscious" })] }),
  ]);
  await model.turn(world, "Lo stendo e lo lego.", brakk.id);
  const bandit = sheetOf("Bandito");
  assert.equal(bandit.custody, "captive");
  assert.equal(bandit.condition, "unconscious");
  const lastNarration = getDatabase()
    .prepare("SELECT content FROM campaign_messages WHERE campaign_id = ? AND author_type = 'dm' ORDER BY seq DESC LIMIT 1")
    .get(world.campaignId);
  assert.match(lastNarration.content, /lo lega al carro/);
});

await test("taken along with the party, a character left on the record elsewhere joins the party's place at once", () => {
  upsertCurrentLocation({ campaignId: world.campaignId, name: "the crossroads" });
  upsertNpc({ campaignId: world.campaignId, name: "Left at the mill", location: "the mill" });
  assert.equal(state({ name: "Left at the mill", custody: "captive", heldBy: "Brakk", withParty: true }).ok, true);
  assert.equal(placeOf("Left at the mill"), "the crossroads");
});

await test("issue 1466: a prisoner the watch holds stays where the party leaves him, and npc_state says how to take him along", () => {
  upsertCurrentLocation({ campaignId: world.campaignId, name: "Mallowcross" });
  upsertNpc({ campaignId: world.campaignId, name: "Rusk Vell", location: "Mallowcross" });
  const cuffed = state({ name: "Rusk Vell", custody: "captive", heldBy: "the Mallowcross watch", restraint: "chained", condition: "unconscious" });
  assert.match(cuffed.note, /stays here with them when the party moves; if the party takes Rusk Vell along, send withParty true/);
  upsertCurrentLocation({ campaignId: world.campaignId, name: "Valebridge" });
  assert.equal(placeOf("Rusk Vell"), "Mallowcross");
  const ours = state({ name: "Rusk Vell", heldBy: "Brakk" });
  assert.doesNotMatch(ours.note, /withParty true/, "a prisoner of the party needs no word");
  upsertCurrentLocation({ campaignId: world.campaignId, name: "Ternmarket" });
  assert.equal(placeOf("Rusk Vell"), "Ternmarket", "handed to Brakk, he goes along");
});

await test("issue 1466: someone set down at a place the party is not stops travelling with it, and so do their prisoners", async () => {
  const { handleSetNpc } = await import("../src/lib/dm/social-tools.ts");
  const setNpc = (args) => handleSetNpc(world.campaign(), JSON.stringify(args));
  upsertCurrentLocation({ campaignId: world.campaignId, name: "the upstream lock workshop" });
  for (const name of ["Elin Ward", "Caelan Voss"]) {
    upsertNpc({ campaignId: world.campaignId, name, location: "the upstream lock workshop" });
  }
  state({ name: "Elin Ward", withParty: true });
  state({ name: "Caelan Voss", custody: "captive", heldBy: "Elin Ward", restraint: "bound" });
  // Placed where the party stands, or "with the party": nothing changes.
  assert.doesNotMatch(setNpc({ name: "Elin Ward", location: "the upstream lock workshop" }).note, /no longer travel/);
  assert.doesNotMatch(setNpc({ name: "Elin Ward", location: "on the road with the party" }).note, /no longer travel/);
  assert.equal(sheetOf("Elin Ward").withParty, true);
  // The narrator walks the party on to Valebridge, then remembers she stayed.
  upsertCurrentLocation({ campaignId: world.campaignId, name: "Valebridge" });
  assert.equal(placeOf("Caelan Voss"), "Valebridge");
  const placed = setNpc({ name: "Elin Ward", location: "the upstream lock workshop" });
  assert.match(placed.note, /no longer travel with the party, and nor do the prisoners they hold/);
  assert.equal(sheetOf("Elin Ward").withParty, false);
  assert.equal(placeOf("Caelan Voss"), "the upstream lock workshop", "her prisoner stays in her custody, with her");
  assert.equal(sheetOf("Caelan Voss").heldBy, "Elin Ward", "custody untouched");
  upsertCurrentLocation({ campaignId: world.campaignId, name: "Ternmarket" });
  assert.equal(placeOf("Elin Ward"), "the upstream lock workshop");
  assert.equal(placeOf("Caelan Voss"), "the upstream lock workshop");
  // The party's own prisoner set down elsewhere is told, not let go.
  upsertNpc({ campaignId: world.campaignId, name: "Sedge", location: "Ternmarket" });
  state({ name: "Sedge", custody: "captive", heldBy: "Brakk" });
  assert.match(setNpc({ name: "Sedge", location: "the Chainhouse cells" }).note, /still the party's prisoner on the record[\s\S]*heldBy for whoever holds them now/);
  assert.equal(sheetOf("Sedge").heldBy, "Brakk");
});

await test("when the party moves, everyone going along is read for, not only its prisoners", async () => {
  const turn = createDmTurn(world.campaignId, []);
  upsertCurrentLocation({ campaignId: world.campaignId, name: "the river steps" });
  upsertNpc({ campaignId: world.campaignId, name: "Old Guide", location: "the river steps" });
  for (const npc of listNpcs(world.campaignId)) {
    if (npc.state.custody === "captive" && npc.name !== "Old Guide") state({ name: npc.name, custody: "free" });
  }
  state({ name: "Old Guide", withParty: true });
  let asked = null;
  const reader = async (messages) => {
    asked = messages.at(-1).content;
    return JSON.stringify({ clashes: [], unrecorded: [] });
  };
  await readStateGuard(world.campaign(), turn, ["Brakk"], "You leave the steps behind and take the north road.", [{ name: "move_party", args: { name: "the north road" } }], reader);
  assert.ok(asked, "a free traveller going along is worth the read");
  assert.match(asked, /- Old Guide: with the party/);
});

model.close();
finish();
