// An ally's turn (src/lib/dm/ally-turn-logic.ts). An NPC who travels with
// the party takes the field as an enemy row on the party's side, and in the
// arc run of 2026-12-26 GAME STATE spoke of her in a foe's words: "Vesh acts
// before Tobin ... any you leave make their default attack", "Foes still in
// this fight: 2 (The Wardenless, Vesh)", "Vesh fights FOR the party while it
// is dominated", "Enemies: ... Vesh ADJACENT", beside the director's "work a
// small surprise into the next scene". The model played a loyal ally as a
// puppet for two acts, reached for end_turn with her id and was told the id
// was unknown, and left unplayed she "does not attack this turn".
import assert from "node:assert/strict";
import { combatKit } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine } from "./lib/enforce-narrator.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-ally-turn");
const world = await openWorld({ gameSettings: { ttsEnabled: false, worldSimulation: true } });
const kit = await combatKit(world);
const { buildEncounterState } = await import("../src/lib/dm/turn-encounter-state.ts");
const { buildGameStateBlock } = await import("../src/lib/dm/prompt.ts");
const { upsertNpc } = await import("../src/lib/db/npcs.ts");
const { handleNpcState } = await import("../src/lib/dm/npc-state-tools.ts");
const { autoActSkippedEnemies } = await import("../src/lib/dm/encounter-tools.ts");
const { consumePendingSparks } = await import("../src/lib/dm/world-tick.ts");
const { getWorldTickJson, setWorldTickJson } = await import("../src/lib/db/campaigns.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { alliesDueLine, allyHoldsLine, foeEndTurnRefusal } = await import("../src/lib/dm/ally-turn-logic.ts");

const tobinUser = world.addUser("tobin");
const tobin = world.addHero({ user: tobinUser, name: "Tobin", class: "cleric", level: 3 });
assert.ok((await world.invoke("move_party", { name: "The Flooded Gallery" })).ok);
upsertNpc({ campaignId: world.campaignId, name: "Vesh", location: "The Flooded Gallery" });
handleNpcState(world.campaign(), JSON.stringify({ name: "Vesh", withParty: true }));
await world.beginFight([{ monster: "goblin" }]);
const vesh = world.enemies().find((enemy) => enemy.displayName === "Vesh");
const goblin = world.enemies().find((enemy) => enemy.id !== vesh?.id);
assert.ok(vesh && goblin, "setup: Vesh is fielded beside the party against a goblin");
assert.equal(world.encounter().sides[vesh.id], "party");

const block = () =>
  buildGameStateBlock({ campaign: world.campaign(), members: [], sheets: world.sheets(), encounter: buildEncounterState(world.campaignId, world.sheets()), recentRolls: [], storySummary: "" });
const due = (ids) => {
  const encounter = world.encounter();
  kit.saveEncounter({ ...encounter, turnIndex: encounter.order.findIndex((entry) => entry.characterId === tobin.id), turnBudget: null, legendary: { ...encounter.legendary, due: ids, acted: undefined, handoff: undefined } });
};
const lastNote = () => listRecentMessages(world.campaignId, 6).filter((message) => message.authorType === "system").at(-1)?.content ?? "";

await test("GAME STATE never calls a travelling ally dominated, a foe or an enemy in melee range.", () => {
  due([]);
  const text = block();
  assert.doesNotMatch(text, /dominated/i, "nothing says dominated of her");
  assert.match(text, new RegExp(`Vesh \\[enemyId=${vesh.id}\\] is an ALLY at the party's side of their own will, controlled by nobody`));
  assert.match(text, new RegExp(`- Vesh \\[enemyId=${vesh.id}\\] ALLY of the party `));
  assert.match(text, /Foes still in this fight: 1 \((?!.*Vesh)[^)]*\)/, "she is not counted among the foes");
  assert.match(text, /Beside the party in this fight: Vesh\. Never count or play them as a foe\./);
  assert.match(text, /=Vesh \(ally\)/, "the board's legend names her an ally");
  const ranges = text.split("\n").find((line) => line.startsWith("- Tobin:")) ?? "";
  assert.match(ranges, /Allies: Vesh /, ranges);
  assert.doesNotMatch(ranges, /Enemies:[^.]*Vesh/, ranges);
});

await test("Her turn is told in her own words: how to play her, how to hold her back, and what happens if she is left.", () => {
  due([vesh.id]);
  const text = block();
  const line = text.split("\n").find((entry) => entry.includes("fights beside the party")) ?? "";
  assert.match(line, new RegExp(`^Vesh \\[enemyId=${vesh.id}\\] fights beside the party, of their own will, and takes a turn before Tobin\\.`));
  assert.match(line, /enemy_attack with their enemyId against a foe/);
  assert.match(line, /end_turn with their enemyId as characterId when they hold back/);
  assert.match(line, /A turn you leave, they do as on the last one you played: strike a foe already within reach if they struck then \(never walking in\), hold back otherwise; never narrate a turn you leave\./);
  assert.match(line, /Tobin's turn comes after: a new turn in round/);
  assert.doesNotMatch(text, /Vesh[^\n]*any you leave make their default attack/, "the foes' cue is not hers");
  // With a foe due beside her, each has its own line.
  due([goblin.id, vesh.id]);
  const mixed = block();
  assert.match(mixed, new RegExp(`${goblin.displayName} \\[enemyId=${goblin.id}\\] acts before Tobin; the turn passed it outside your turn\\.`));
  assert.match(mixed, /Vesh \[enemyId=[^\]]+\] fights beside the party/);
  assert.equal(alliesDueLine([{ enemyId: "v", name: "Vesh" }, { enemyId: "c", name: "Corl" }], "Tobin").startsWith("Vesh [enemyId=v] and Corl [enemyId=c] fight beside the party, of their own will, and take their turns before Tobin."), true);
});

await test("A creature a Dominate spell holds keeps its own words.", () => {
  kit.setEnemy(goblin.id, { conditions: ["charmed"], conditionMeta: { charmed: { spell: "Dominate Monster", source: tobin.id } } });
  due([]);
  const text = block();
  assert.match(text, new RegExp(`${goblin.displayName} \\[enemyId=${goblin.id}\\] fights FOR the party while it is dominated`));
  assert.doesNotMatch(text, new RegExp(`${goblin.displayName} \\[enemyId=${goblin.id}\\] ALLY of the party`));
  kit.setEnemy(goblin.id, { conditions: [], conditionMeta: {} });
});

await test("The world's sparks wait out a fight unread, and are told in the scene after it.", () => {
  const spark = { kind: "surprise", text: "Work a small surprise into the next scene: a reversal, an odd discovery, an unexpected arrival, or a complication in whatever the party is doing." };
  const state = JSON.parse(getWorldTickJson(world.campaignId) || "{}");
  setWorldTickJson(world.campaignId, JSON.stringify({ ...state, sparks: [spark] }));
  assert.deepEqual(consumePendingSparks(world.campaignId), [], "nothing is told during the fight");
  assert.equal(JSON.parse(getWorldTickJson(world.campaignId)).sparks.length, 1, "and nothing is lost");
});

const ai = await aiEngine(world);

await test("end_turn with a foe's id says what to do with an enemy's turn instead.", async () => {
  due([goblin.id]);
  ai.fresh();
  const refused = await ai.invoke("end_turn", { characterId: goblin.id });
  const error = String(refused.error ?? refused.result?.error ?? "");
  assert.equal(error, foeEndTurnRefusal(goblin.displayName), JSON.stringify(refused));
  assert.match(error, /Play it with enemy_attack .*or leave it: it makes its default attack after your narration/);
});

await test("end_turn with an ally's id is taken: she holds back by the GM's choice, and the server then plays nothing for her.", async () => {
  due([vesh.id]);
  const turn = ai.fresh();
  const held = await ai.invoke("end_turn", { characterId: vesh.id });
  assert.equal(held.ok, true, JSON.stringify(held));
  assert.match(String(held.result?.note ?? ""), /^Vesh holds back this turn\. Say why in the story; their turn is over\./);
  const before = lastNote();
  autoActSkippedEnemies(world.campaign(), turn, world.encounter(), [vesh.id], world.sheets(), new Map(world.sheets().map((sheet) => [sheet.id, sheet])));
  assert.equal(lastNote(), before, "no line of the server's own for a turn the GM ended");
  // By her name too.
  kit.freshRound?.();
});

const playUnplayed = () => {
  const turn = ai.fresh();
  const sheets = world.sheets();
  autoActSkippedEnemies(world.campaign(), turn, world.encounter(), [vesh.id], sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
  return lastNote();
};
const newRound = () => {
  const encounter = world.encounter();
  kit.saveEncounter({ ...encounter, round: encounter.round + 1, reactionsUsed: [], legendary: { ...encounter.legendary, due: [vesh.id], acted: undefined, handoff: undefined } });
};

await test("Never played in this fight, she holds even with a foe at arm's length: an order to hold is heard until the GM plays her.", () => {
  kit.openField();
  kit.place(tobin.id, 2, 2);
  kit.place(vesh.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  kit.setEnemy(goblin.id, { currentHp: 40, maxHp: 40 });
  newRound();
  const hp = kit.enemy(goblin.id).currentHp;
  const note = playUnplayed();
  assert.match(note, /Vesh holds back this turn\./, note);
  assert.equal(kit.enemy(goblin.id).currentHp, hp, "the server did not swing for her");
});

await test("Once the GM has had her strike, a turn of hers nobody plays strikes again, from where she stands.", async () => {
  newRound();
  ai.fresh();
  const struck = await ai.invoke("enemy_attack", { enemyId: vesh.id, targetCharacterId: goblin.id });
  assert.equal(struck.ok, true, JSON.stringify(struck));
  assert.deepEqual(world.encounter().legendary.allyStruck, [vesh.id]);
  newRound();
  const note = playUnplayed();
  assert.match(note, new RegExp(`Vesh attacks ${goblin.displayName} with `), note);
  assert.deepEqual([kit.token(vesh.id).x, kit.token(vesh.id).y], [5, 5], "she did not move");
});

await test("Left unplayed with every foe out of reach, she holds her ground and never walks in.", () => {
  kit.place(vesh.id, 1, 1);
  kit.place(goblin.id, 18, 12);
  newRound();
  const note = playUnplayed();
  assert.match(note, new RegExp(allyHoldsLine("Vesh", "out_of_reach").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), note);
  assert.deepEqual([kit.token(vesh.id).x, kit.token(vesh.id).y], [1, 1], "she stays where she was told to stay");
  assert.doesNotMatch(note, /does not attack this turn/);
});

await test("Held back by the GM after striking, she holds on the turns nobody plays after it.", async () => {
  kit.place(vesh.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  newRound();
  ai.fresh();
  assert.equal((await ai.invoke("end_turn", { characterId: vesh.id })).ok, true);
  assert.equal(world.encounter().legendary.allyStruck, undefined);
  newRound();
  assert.match(playUnplayed(), /Vesh holds back this turn\./);
});

await test("One who is disarmed keeps out of the fighting, in words that say so.", () => {
  handleNpcState(world.campaign(), JSON.stringify({ name: "Vesh", disarmed: true }));
  kit.place(vesh.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  newRound();
  const note = playUnplayed();
  assert.match(note, /Vesh keeps out of the fighting\./, note);
});

await finish();
