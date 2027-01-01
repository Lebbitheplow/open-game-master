// A narrator's first messages kept on its own disk and put back instead of
// read again (src/lib/dm/prompt-snapshot.ts).
//
// A turn's first message holds the rules and the tools, and llama.cpp reads
// the whole prompt again when it changes: a fight's start and end, the first
// turn after the server restarts. On a BC-250 that was 33K to 42K tokens, 80
// to 125 seconds each, and more than half of all the time its narrator spent
// in a measured session (2026-11-14). A llama-server started with
// --slot-save-path saves a slot's prompt to a file and restores it in
// seconds. Real turns here, against a fake one that keeps what it was asked:
//   - a server that offers no slot actions is called as it always was;
//   - one that does has the table's turns pinned to a slot and the claims
//     reader to another, each first message saved once, and restored before
//     the call that needs it: a fight's end, the next fight's start, a server
//     restart;
//   - a snapshot the server lost, or one that turned out not to be reused,
//     is written again;
//   - a server that forgets a first message its slot still held has it saved
//     after a turn's first call and put back after every turn;
//   - after a turn the next one's prompt is read ahead up to the lines told
//     after the transcript, and the turn's first call opens on it, message
//     for message; one that does not (a sheet changed in between) sends its
//     own prompt, with the rules put back for a server that cannot go back;
//   - the story's snapshot is written after any read-ahead that had much to
//     read, not after one that went on from the last;
//   - what changed of the state is told after the transcript until there is
//     much of it, and only then is the state read again;
//   - a companion's answer to a question and an out-of-character answer are
//     read on the table's own slot, from the first messages of its turns.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { call, fakeModel, held, reply, settleQueue } from "./lib/enforce-narrator.mjs";

// The suites' setup turns the warm-up off; a first message is saved where one
// would be sent ahead.
process.env.DM_TURN_WARMUP = "1";

const { RIGHT_NOW_HEADING, THIS_MOMENT_HEADING, THIS_ROUND_HEADING } = await import("../src/lib/prompt-boundary.ts");
const { test, finish } = suite("test-enforce-prompt-snapshot");
const { fileToWrite, helperSlotFor, slotActionsOffered, slotIsEmpty, snapshotFileName, storyFileName, tableTurnSlot, turnSlotFor, TABLE_PLAYS_MS, withEntry, withoutFile, SNAPSHOT_FILES, STORY_FILES } =
  await import("../src/lib/dm/prompt-snapshot-logic.ts");

// ---- the choices, on their own ----

await test("A table's turns take one slot and everything else the server's last; one slot is shared.", () => {
  assert.equal(turnSlotFor(1, 0), 0);
  assert.equal(helperSlotFor(1), null);
  assert.deepEqual([turnSlotFor(2, 0), turnSlotFor(2, 1), helperSlotFor(2)], [0, 0, 1]);
  assert.deepEqual([turnSlotFor(3, 0), turnSlotFor(3, 1), turnSlotFor(3, 2), helperSlotFor(3)], [0, 0, 0, 2]);
  assert.deepEqual([turnSlotFor(4, 0), turnSlotFor(4, 1), turnSlotFor(4, 2), helperSlotFor(4)], [0, 1, 0, 3]);
});

await test("With slots to spare each reader's instructions keep a slot of their own, and a short call takes the last.", () => {
  const long = (key) => ({ key, chars: 9_000 });
  const holds = new Map();
  assert.equal(helperSlotFor(6, long("claims"), holds), 2);
  holds.set(2, { key: "claims", at: 1 });
  assert.equal(helperSlotFor(6, long("items"), holds), 3, "the item reader took the claims reader's slot");
  holds.set(3, { key: "items", at: 2 });
  assert.equal(helperSlotFor(6, long("speakers"), holds), 4);
  holds.set(4, { key: "speakers", at: 3 });
  assert.equal(helperSlotFor(6, long("claims"), holds), 2, "a reader is sent back to the slot that holds its instructions");
  assert.equal(helperSlotFor(6, { key: "parting", chars: 1_500 }, holds), 5, "a short call takes the last slot");
  assert.equal(helperSlotFor(6, long("fourth"), holds), 2, "with every slot held, the one used longest ago");
  assert.equal(helperSlotFor(2, long("claims"), new Map()), 1);
  assert.deepEqual([helperSlotFor(3, long("claims"), new Map()), helperSlotFor(3, { key: "parting", chars: 1_500 }, new Map())], [1, 2], "on three slots the readers have one and the short calls the last");
});

await test("A first message is saved to the file that holds it, else an unused name, else the one used longest ago; one entry per file and per first message.", () => {
  const name = (index) => snapshotFileName("ogm-ab", index);
  assert.equal(fileToWrite([], "k1", "ogm-ab"), name(0));
  let entries = [{ file: name(0), key: "k1", at: 5 }];
  assert.equal(fileToWrite(entries, "k1", "ogm-ab"), name(0));
  assert.equal(fileToWrite(entries, "k2", "ogm-ab"), name(1));
  entries = Array.from({ length: SNAPSHOT_FILES }, (_, index) => ({ file: name(index), key: `k${index}`, at: 10 + index }));
  entries[2].at = 1;
  assert.equal(fileToWrite(entries, "new", "ogm-ab"), name(2), "the file used longest ago is the one written over");
  const next = withEntry(entries, { file: name(2), key: "new", at: 99 });
  assert.equal(next.length, SNAPSHOT_FILES);
  assert.ok(!next.some((entry) => entry.key === "k2"), "the first message the file held is still listed");
  assert.equal(withoutFile(next, name(2)).length, SNAPSHOT_FILES - 1);
});

await test("A story is saved among the stories' own files, one a table at play, and never takes a first message's file: six files of rules and two of stories a narrator.", () => {
  assert.equal(SNAPSHOT_FILES, 6);
  assert.equal(STORY_FILES, 2);
  const rules = Array.from({ length: SNAPSHOT_FILES }, (_, index) => ({ file: snapshotFileName("ogm-ab", index), key: `k${index}`, at: 10 + index }));
  const first = fileToWrite(rules, "story-a", "ogm-ab", undefined, true);
  assert.equal(first, storyFileName("ogm-ab", 0), "a story took a first message's file");
  const withOne = [...rules, { file: first, key: "story-a", at: 50, story: true }];
  assert.equal(fileToWrite(withOne, "story-a", "ogm-ab", undefined, true), first, "a table's story was not written over itself");
  const second = fileToWrite(withOne, "story-b", "ogm-ab", undefined, true);
  assert.equal(second, storyFileName("ogm-ab", 1));
  const full = [...withOne, { file: second, key: "story-b", at: 60, story: true }];
  // A third table at play takes the story used longest ago, never a rules file.
  assert.equal(fileToWrite(full, "story-c", "ogm-ab", undefined, true), first);
  // And a first message is written over the first message used longest ago,
  // however old the stories are.
  assert.equal(fileToWrite([...full.map((entry) => (entry.story ? { ...entry, at: 1 } : entry))], "new-rules", "ogm-ab"), snapshotFileName("ogm-ab", 0));
});

await test("A server says it saves slots by refusing an unknown action by name; a slot that has read nothing means the server restarted.", () => {
  assert.equal(slotActionsOffered(400, '{"error":{"code":400,"message":"Invalid action"}}'), true);
  assert.equal(slotActionsOffered(501, '{"error":{"message":"This server does not support slots action. Start it with `--slot-save-path`"}}'), false);
  assert.equal(slotActionsOffered(404, "Not Found"), false);
  assert.equal(slotIsEmpty([{ id: 0, id_task: -1, n_prompt_tokens: 0 }], 0), true);
  assert.equal(slotIsEmpty([{ id: 0, id_task: 12, n_prompt_tokens: 31000 }, { id: 1, id_task: -1 }], 0), false);
  assert.equal(slotIsEmpty(null, 0), false, "a server that does not list its slots is taken at the app's word");
});

// ---- real turns ----

const hero = (world, name) =>
  world.addHero({ name, class: "fighter", level: 1, maxHp: 10, abilities: { str: 16 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1 }] });

// Any custom address may be a hosted service that bills each request and
// keeps nothing between them (review, 2026-12-27): "local" by its address
// said nothing. Only a server that answers the slot questions is read ahead.
await test("A server that offers no slot actions is called as it always was: no slot named, no progress asked, nothing saved, the prompt in the order it had, and nothing but the rules ever sent ahead.", async () => {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  const plain = await fakeModel();
  plain.pointAt(world);
  const brom = hero(world, "Brom");
  const sent = [];
  for (const line of ["I walk on.", "I walk further.", "I rest by the road."]) {
    plain.script([reply({ text: `The road runs on under a grey sky. ${line}` })]);
    await plain.turn(world, line, brom.id, brom.userId);
    await settleQueue(world.campaignId);
    // Past the check the turn's end schedules, and any request it sends.
    await new Promise((resolve) => setTimeout(resolve, 1_900));
    sent.push(...plain.requests);
  }
  assert.ok(sent.length >= 3);
  assert.ok(sent.every((request) => request.id_slot === undefined), "a server that never offered slots was sent id_slot");
  const turns = sent.filter((request) => !/The table is reading/.test(String(request.messages.at(-1).content)));
  assert.equal(turns.length, 3, "a turn made more calls than its one reply");
  for (const request of turns) {
    assert.ok(!request.messages.some((message) => String(message.content).startsWith(RIGHT_NOW_HEADING)), "a server that never showed it keeps a slot was given the new order");
    const moment = request.messages.find((message) => String(message.content).startsWith(THIS_MOMENT_HEADING));
    assert.ok(moment && String(moment.content).includes("Date and time: "), "the date left the moment of a narrator that is not read ahead");
  }
  // What goes ahead of a turn, if anything: the rules alone (two messages),
  // as before. Never the state and the transcript.
  const ahead = sent.filter((request) => /The table is reading/.test(String(request.messages.at(-1).content)));
  assert.ok(ahead.every((request) => request.messages.length === 2), `the next turn's prompt was sent ahead to a server that keeps no slot: ${ahead.map((request) => request.messages.length)}`);
  assert.equal(globalThis.__odmKeptStates?.has(world.campaignId) ?? false, false, "a server that keeps no slot had its state kept");
  plain.close();
});

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const alden = hero(world, "Alden Veyr");
const model = await fakeModel({ slots: 2 });
model.pointAt(world);

const head = (request) => request.messages[0].content;
// Sent ahead: the rules alone, or after a turn the next turn's prompt up to
// the lines told after the transcript (src/lib/dm/turn-ahead.ts), closed by
// the same short message.
const sentAhead = (request) => /The table is reading/.test(String(request.messages.at(-1).content));
// Past the turn's end, the check the table's events schedule after it, any
// warm-up, and a save posted as the turn ended.
const quiet = async (narrator = model, table = world) => {
  await settleQueue(table.campaignId);
  let seen = -1;
  const until = Date.now() + 8_000;
  while (Date.now() < until) {
    if (!globalThis.__odmTurnHeadChecks?.size && !globalThis.__odmTurnWarmups?.size && seen === narrator.slotLog.length) {
      break;
    }
    seen = narrator.slotLog.length;
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
};
const actions = () => model.slotLog.map((entry) => `${entry.action}:${entry.slot}:${entry.after}${entry.ok ? "" : ":refused"}`);
const fresh = () => {
  model.slotLog.length = 0;
};
// A pack of many things, each with a name of its own: more than is told after
// the transcript, so the state is written afresh.
const { patchSheet } = await import("../src/lib/db/sheets.ts");
const carry = (id, count) =>
  patchSheet(id, { equipment: Array.from({ length: count }, (_, index) => ({ name: `Sealed letter to the harbour master, number ${index + 1}`, qty: 1, tags: [] })) });
// A fight begun by the model with the goblin quicker than Alden: the call
// after the start plays the goblin, held until the fight exists.
async function ambush(name) {
  const attack = held(reply());
  world.dice(20, 1);
  model.script([
    reply({ calls: [call("start_encounter", { enemies: [{ monster: "goblin", name }], distanceFeet: 5 })] }),
    attack.entry,
    reply({ text: "The goblin's blade whistles past Alden's ear." }),
  ]);
  const turn = model.turn(world, "I climb into the loft.", alden.id, alden.userId);
  // Wait for the fight itself, as long as a slow runner needs: the turn's
  // first call can sit behind a warm-up still restoring the prompt, and on a
  // Windows runner 10 seconds ran out with no fight begun.
  const until = Date.now() + 30_000;
  while ((model.requests.length < 2 || world.enemies().length === 0) && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const [goblin] = world.enemies();
  assert.ok(goblin, "no fight started");
  attack.entry.calls = [call("enemy_attack", { enemyId: goblin.id, targetCharacterId: alden.id })];
  world.clearDice();
  world.dice(2);
  attack.release();
  await turn;
  world.clearDice();
  await quiet();
  return goblin;
}

let calm = "";
let fighting = "";
let calmFile = "";
let fightFile = "";

await test("A table's turns are pinned to a slot and the claims reader to another; a first message is saved once, when the turn that read it ends.", async () => {
  model.script([reply({ text: "The barn door hangs open on one hinge." })]);
  await model.turn(world, "I look the barn over.", alden.id, alden.userId);
  await quiet();
  const turnCalls = model.requests.filter((request) => !sentAhead(request));
  assert.ok(turnCalls.length >= 1);
  assert.ok(model.requests.every((request) => request.id_slot === 0), `a turn's call went to another slot: ${model.requests.map((request) => request.id_slot)}`);
  assert.ok(model.readerRequests.length >= 1, "the claims reader read nothing");
  assert.ok(model.readerRequests.every((request) => request.id_slot === 1), "the claims reader was not sent to the helper slot");
  assert.deepEqual(actions().map((line) => line.split(":").slice(0, 2).join(":")), ["save:0"], "the first message was not saved once");
  calm = head(turnCalls[0]);
  calmFile = model.slotLog[0].file;

  fresh();
  model.script([reply({ text: "Swallows wheel out of the rafters." })]);
  await model.turn(world, "I step inside.", alden.id, alden.userId);
  await quiet();
  assert.deepEqual(actions(), [], "a first message the slot holds, with a snapshot, was saved or restored again");
});

await test("A fight's first message is read once and saved; the fight's end, and the next fight's start, restore instead of reading.", async () => {
  fresh();
  const goblin = await ambush("Loft Goblin");
  const [, played] = model.requests;
  fighting = head(played);
  // The rules stay in a fight (issue 1401): on this window the tools do not,
  // so the fight's prompt start is still a snapshot of its own.
  assert.equal(fighting, calm, "the rules changed with the fight");
  assert.notDeepEqual(played.tools, model.requests[0].tools, "a 64K window was given one list for both sides");
  // Read once (nothing to restore yet), saved to a file of its own after.
  assert.equal(model.slotLog.filter((entry) => entry.action === "restore").length, 0);
  const saves = model.slotLog.filter((entry) => entry.action === "save");
  assert.equal(saves.length, 1, `the fight's first message was saved ${saves.length} times`);
  fightFile = saves[0].file;
  assert.notEqual(fightFile, calmFile, "the fight's snapshot was written over the other one");

  // Alden's blow ends the fight: the call after it has the first message of
  // no fight, restored from its snapshot before the call goes.
  fresh();
  kit.setEnemy(goblin.id, { maxHp: 3, currentHp: 3 });
  kit.place(alden.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  world.dice(15, 4);
  model.script([
    reply({ calls: [call("pc_attack", { characterId: alden.id, targetEnemyId: goblin.id, weapon: "Longsword" })] }),
    reply({ text: "The goblin folds over the blade and is still." }),
  ]);
  await model.turn(world, "I run it through.", alden.id, alden.userId);
  world.clearDice();
  await quiet();
  assert.equal(world.encounter(), null, "the fight did not end");
  // The turn keeps the fight's tool list to its end (turn.ts
  // keepsToolsThroughFightEnd), so the call after the blow still has the
  // fight's first message and nothing is restored mid-turn; the swap happens
  // once, ahead of the next turn.
  assert.equal(head(model.requests[1]), fighting);
  assert.deepEqual(actions(), ["restore:0:2"], "the first message of no fight was not restored ahead of the next turn, after the turn's two calls");
  assert.equal(model.slotLog[0].file, calmFile);

  // The next fight starts from the fight's snapshot.
  fresh();
  await ambush("Rafter Goblin");
  assert.equal(head(model.requests[1]), fighting);
  assert.deepEqual(actions(), ["restore:0:1"], "the next fight's first message was read again, or saved again");
  assert.equal(model.slotLog[0].file, fightFile);
});

await test("A fight that ends between turns has the next turn's first message restored ahead, and a restarted server gets it back before the turn's first call.", async () => {
  fresh();
  model.script([]);
  await kit.endFight();
  await quiet();
  assert.deepEqual(model.slotLog.map((entry) => `${entry.action}:${entry.file}`), [`restore:${calmFile}`]);
  assert.ok(model.requests.length <= 1 && model.requests.every(sentAhead), "more than the one short request went out between turns");

  // The server was restarted: its slots are empty, whatever the app last sent.
  fresh();
  model.slots.restart();
  model.script([reply({ text: "Dust hangs in the light from the loft door." })]);
  await model.turn(world, "I catch my breath.", alden.id, alden.userId);
  await quiet();
  assert.equal(head(model.requests[0]), calm);
  assert.deepEqual(actions(), ["restore:0:0"], "a restarted server was left to read the prompt again");
});

// The live table of 2026-12-12: two tables on a two-slot server just
// restarted, and a turn's restore queued 76 seconds behind the other table's
// warm-up on its slot. It waited inside "setting the scene", which may take
// 90, and the turn was stopped before its first call.
await test("A restore that waits on the narrator's slot longer than the scene may take to set is a wait on the model: the turn is not stopped for it.", async () => {
  const { configureDmWatchdog, DM_WATCHDOG_DEFAULTS } = await import("../src/lib/dm/queue.ts");
  const { requestDmTurn } = await import("../src/lib/dm/loop.ts");
  const { listRecentMessages } = await import("../src/lib/db/messages.ts");
  const { DM_HALTED_PREFIX } = await import("../src/lib/campaign-types.ts");
  fresh();
  model.slots.restart();
  // Setting the scene may take 4.5 s on this clock, a wait on the narrator 12.5 s.
  configureDmWatchdog({ checkMs: 20, graceMs: 150, scale: 0.05 });
  model.slots.restoreAfter(6_500);
  try {
    model.script([reply({ text: "The loft is quiet again." })]);
    // Through the table's own queue, where the watchdog keeps its clock.
    world.say("player", "I listen at the hatch.", world.sheet(alden.id));
    await requestDmTurn(world.campaignId);
    await quiet();
    const told = listRecentMessages(world.campaignId, 20);
    assert.deepEqual(
      told.filter((message) => message.authorType === "system" && message.content.startsWith(DM_HALTED_PREFIX)).map((message) => message.content),
      [],
      "the turn was stopped while its prompt was put back",
    );
    assert.equal(told.filter((message) => message.authorType === "dm").at(-1)?.content, "The loft is quiet again.");
    assert.deepEqual(actions(), ["restore:0:0"]);
  } finally {
    model.slots.restoreAfter(0);
    configureDmWatchdog(DM_WATCHDOG_DEFAULTS);
  }
});

await test("A snapshot the server lost, or one a call did not reuse, is written again.", async () => {
  // Lost: the restore is refused, the call goes on, and the turn's end saves.
  fresh();
  model.slots.loseFiles();
  model.slots.restart();
  model.script([reply({ text: "A cart rattles past outside." })]);
  await model.turn(world, "I listen.", alden.id, alden.userId);
  await quiet();
  // Saved after the read-ahead that follows the turn's one call.
  assert.deepEqual(actions(), ["restore:0:0:refused", "save:0:2"]);

  // Not reused: the restored file held another prompt after all.
  fresh();
  model.slots.restart();
  model.slots.cached = 0;
  model.script([reply({ text: "The cart's rattle fades down the lane." })]);
  await model.turn(world, "I wait.", alden.id, alden.userId);
  model.slots.cached = 20_000;
  await quiet();
  assert.deepEqual(actions(), ["restore:0:0", "save:0:2"], "a snapshot no call reused was kept");
});

// A recurrent model's server goes back only to a checkpoint, and a turn's
// later calls push the one at the first message's end out (2026-12-22).
// The read-ahead after a turn is where that shows (the arc run of
// 2026-12-26): the slot holds the turn's prompt and the server reuses none
// of it. From then on the slot is put back before each read-ahead, and saved
// again when the read-ahead had much to read with the state standing as it
// stood a turn before, so the file follows the story: one file put back 178
// times held the first turn's prompt, and every turn read all behind the
// rules again. A state that has just changed is not saved: with the state
// before the transcript that is most turns of ordinary play, a gigabyte
// written each time for a file the next change makes stale.
await test("A server that forgets what a turn left in its slot has its rules saved clean by the read-ahead that showed it, a story of its own saved after a read-ahead that had much to read, and either put back before each read-ahead and each turn that needs it.", async () => {
  fresh();
  model.script([reply({ text: "The lane is quiet again." })]);
  await model.turn(world, "I wait a while longer.", alden.id, alden.userId);
  // The read-ahead after the turn reuses nothing: the turn's calls pushed
  // the checkpoints out. It read from the first token, so its slot holds
  // the checkpoint at the end of the rules for certain, and that is what is
  // saved: the file written earlier came from a slot that went on from a
  // turn, and is not trusted to hold it.
  model.slots.cached = 0;
  await quiet();
  assert.deepEqual(actions(), ["save:0:2"], "the slot was not saved after the read-ahead that found it forgotten");
  assert.equal(model.slotLog[0].file, calmFile, "the rules were not saved again, clean, to their own file");
  assert.equal(model.requests.filter(sentAhead).length, 1, "the next turn was not read ahead once");

  // The state stood for a turn, and the read-ahead after it had 10,000
  // tokens to read behind the rules it was given back: the story is saved,
  // to a file of the stories' own. A story never takes a table's rules file.
  fresh();
  model.slots.cached = 20_000;
  model.script([reply({ text: "A dog barks, far off." })]);
  await model.turn(world, "I listen for the dog.", alden.id, alden.userId);
  await quiet();
  assert.deepEqual(actions(), ["restore:0:1", "save:0:2"], "the rules were not put back before the read-ahead, or the story was not saved after it");
  assert.equal(model.slotLog[0].file, calmFile);
  const file = model.slotLog[1].file;
  assert.match(file, /-story-\d\.bin$/, "the story was not saved to a story's file");
  assert.ok(file !== calmFile && file !== fightFile, "the story was saved over a snapshot of the rules");

  // Read ahead already: the next turn's first call waits on nothing and
  // restores nothing. After it the story is put back, and the read-ahead has
  // little to read (29,000 of 30,000 reused), so nothing is written.
  fresh();
  model.slots.cached = 29_000;
  model.script([reply({ text: "The dog falls silent." })]);
  await model.turn(world, "I wait for it to bark again.", alden.id, alden.userId);
  await quiet();
  assert.deepEqual(actions(), ["restore:0:1"], "the turn restored over what was read ahead, or its end did not put the slot back");
  assert.equal(model.slotLog[0].file, file);
  assert.equal(model.requests.filter(sentAhead).length, 1);

  // The story moved on (a read-ahead with 10,000 tokens to read): the file
  // is written again, after the request, with its checkpoint.
  fresh();
  model.slots.cached = 20_000;
  model.script([reply({ text: "Only the wind now." })]);
  await model.turn(world, "I keep listening.", alden.id, alden.userId);
  await quiet();
  assert.deepEqual(actions(), ["restore:0:1", "save:0:2"], "a read-ahead with much to read did not have the slot saved again");
  assert.deepEqual(model.slotLog.map((entry) => entry.file), [file, file], "the story's snapshot took a second file");

  // Restarted while the table read: the turn's own prompt goes on from the
  // story's file, so that is what is put back before its first call, and it
  // reads only what follows. (With the rules put back it read the state and
  // the whole transcript again, and the read-ahead had bought nothing.)
  fresh();
  model.slots.cached = 29_000;
  model.slots.restart();
  model.script([reply({ text: "Nothing moves in the yard." })]);
  await model.turn(world, "I look into the yard.", alden.id, alden.userId);
  await quiet();
  assert.deepEqual(actions(), ["restore:0:0", "restore:0:1"]);
  assert.equal(model.slotLog[0].file, file, "a restarted server was given the rules where the turn went on from the story");
  assert.equal(model.slotLog[1].file, file);

  // The state changes (a note the party writes down): that is told after the
  // transcript, so what was read ahead still stands and nothing is sent.
  fresh();
  model.slots.cached = 20_000;
  const { insertNote } = await import("../src/lib/db/notes.ts");
  const { publishEphemeral } = await import("../src/lib/events.ts");
  const sent = model.requests.filter(sentAhead).length;
  insertNote({ campaignId: world.campaignId, characterId: null, authorUserId: alden.userId, visibility: "public", status: "active", title: "The yard", body: "The yard gate sticks.", seq: 1 });
  publishEphemeral(world.campaignId, "notes_changed", {});
  await new Promise((resolve) => setTimeout(resolve, 1_800));
  await quiet();
  assert.deepEqual([actions(), model.requests.filter(sentAhead).length], [[], sent], "one note had the state and the transcript read again");

  // More changes than follow a transcript well: the state is written afresh.
  // What is read ahead then does not go on from the story's file, so the
  // rules' is put back for its checkpoint at their end; and what was read is
  // saved at once, since the next turns go on from it. (Saved only once the
  // state had stood a turn, a table that changes it every turn never was.)
  fresh();
  const carried = [...world.sheet(alden.id).equipment];
  carry(alden.id, 60);
  publishEphemeral(world.campaignId, "notes_changed", {});
  await new Promise((resolve) => setTimeout(resolve, 1_800));
  await quiet();
  assert.deepEqual(model.slotLog.map((entry) => entry.action), ["restore", "save"], "a state written afresh was not read ahead from the rules, or not saved");
  assert.equal(model.slotLog[0].file, calmFile, "the story's stale snapshot was put back for a prompt that does not go on from it");
  assert.equal(model.slotLog[1].file, file, "the story's snapshot was not written again");
  assert.ok(model.requests.filter(sentAhead).at(-1).messages.some((message) => String(message.content).includes("The yard gate sticks.")));
  fresh();
  model.slots.cached = 29_000;
  model.script([reply({ text: "It gives at the second pull." })]);
  await model.turn(world, "I pull harder.", alden.id, alden.userId);
  await quiet();
  assert.deepEqual(actions(), ["restore:0:1"], "the turn after did not go on from the story's snapshot");
  assert.equal(model.slotLog[0].file, file);
  patchSheet(alden.id, { equipment: carried });
});

// Full epic run 2027-01-01 (#45): a read-ahead had reused 66,130 tokens, and
// the three calls of the turn that followed each reused none.
await test("A server that loses the prompt between two calls of a turn is given the saved one back before the next call, and each call after that.", async () => {
  fresh();
  model.slots.cached = 0;
  const looks = (reason) => reply({ calls: [call("request_roll", { kind: "skill_check", skill: "perception", characterId: alden.id, dc: 10, by: "none", reason })] });
  const second = held(looks("Alden looks at the gate"));
  const third = held(reply({ text: "The gate stands open a hand's width, and nobody is behind it." }));
  world.dice(12, 13);
  model.script([looks("Alden listens at the gate"), second.entry, third.entry]);
  // The turn's own calls so far: the ones on the table's slot.
  const asked = async (count) => {
    for (const until = Date.now() + 30_000; model.requests.filter((request) => request.id_slot === 0 && !sentAhead(request)).length < count && Date.now() < until; ) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  const turn = model.turn(world, "I go to the gate, and I listen and look.", alden.id, alden.userId);
  await asked(2);
  // What the slot was given back is reused.
  model.slots.cached = 29_000;
  second.release();
  await asked(3);
  third.release();
  await turn;
  world.clearDice();
  await quiet();
  assert.deepEqual(actions().slice(0, 2), ["restore:0:1", "restore:0:2"], "the prompt was not put back before the second call and the third");
  assert.ok(model.slotLog.slice(0, 2).every((entry) => /-story-\d\.bin$/.test(entry.file)), "the rules were put back where the story's file serves");
  // The next turn is believed again.
  fresh();
  model.script([reply({ text: "The yard is empty." })]);
  await model.turn(world, "I step through.", alden.id, alden.userId);
  await quiet();
  assert.deepEqual(actions(), ["restore:0:1"], "a turn whose prompt was reused had it put back in the middle");
});

await test("What is read ahead after a turn is what the next turn's first call opens on, message for message, behind the same tools and on the table's slot.", async () => {
  const play = async (line, script) => {
    model.script(script);
    await model.turn(world, line, alden.id, alden.userId);
    world.clearDice();
    await quiet();
    return { first: model.requests.find((request) => !sentAhead(request)), ahead: model.requests.filter(sentAhead).at(-1) };
  };
  const opensOn = (what, ahead, first) => {
    assert.ok(ahead, `nothing was read ahead before ${what}`);
    const prefix = ahead.messages.slice(0, -1);
    assert.ok(prefix.length >= 3, `only the rules were read ahead before ${what}`);
    assert.deepEqual(first.messages.slice(0, prefix.length), prefix, `the turn's first call does not open on what was read ahead before ${what}`);
    assert.deepEqual(first.tools, ahead.tools, `${what} was read ahead behind other tools`);
    assert.ok(ahead.max_tokens <= 16, `the read-ahead asked for ${ahead.max_tokens} tokens; it needs none`);
    assert.equal(ahead.id_slot, 0);
    return first.messages[prefix.length];
  };
  let last = await play("I sweep the loft floor.", [reply({ text: "Dust rises in the slanting light." })]);
  // A line of chat, then a turn whose calls move the party and pay a hero:
  // the sheets' numbers, the place and the purse stand before the transcript
  // as the turn left them.
  for (const [what, line, script] of [
    ["a line of chat", "I lean on the broom.", [reply({ text: "The broom creaks." })]],
    ["a move and a payment", "I go down to the yard.", [reply({ calls: [call("move_party", { location: "The Yard", layoutDescription: "Packed earth between the barn and the well.", connections: ["The Barn"] }), call("modify_gold", { characterId: alden.id, coins: "+2 gp", reason: "Found in the straw" })] }), reply({ text: "The yard is bright after the loft." })]],
    ["the turn after the move", "I draw water from the well.", [reply({ text: "The bucket comes up cold." })]],
  ]) {
    const next = await play(line, script);
    const now = opensOn(what, last.ahead, next.first);
    assert.ok(String(now.content).startsWith(RIGHT_NOW_HEADING), `the lines of right now do not follow what was read ahead before ${what}`);
    // The state went ahead with the transcript: both of its messages.
    assert.ok(String(last.ahead.messages[2].content).startsWith(THIS_MOMENT_HEADING), `the state was not read ahead before ${what}`);
    last = next;
  }
  // Into a fight and through a round of it: the round follows what was read
  // ahead, which carries the fight's rules after the rules.
  const goblin = await ambush("Yard Goblin");
  const begun = model.requests.filter(sentAhead).at(-1);
  kit.place(alden.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  world.dice(2);
  const swing = await play("I swing at it.", [reply({ calls: [call("pc_attack", { characterId: alden.id, targetEnemyId: goblin.id, weapon: "Longsword" })] }), reply({ text: "The blade bites the fence post." })]);
  const round = opensOn("a fight turn", begun, swing.first);
  assert.ok(String(round.content).startsWith(THIS_ROUND_HEADING), "the round does not follow what was read ahead in a fight");
  assert.ok(String(begun.messages[1].content).startsWith("=== THIS FIGHT ==="), "the fight's rules were not read ahead after the rules");
  await kit.endFight();
  await quiet();
});

// A player's own edit to a sheet goes straight to the database here, as a
// change the table hears nothing of would: nothing reads ahead again, and the
// turn finds out. One figure is told after the transcript; more than a turn is
// told there, and its prompt and the one sent ahead are apart.
await test("A sheet changed between turns: a figure is told on top of what was read ahead; with much changed the turn sends its own prompt, the rules are put back for a server that cannot go back, and the debug line names the message where the two parted.", async () => {
  const { listRecentMessages } = await import("../src/lib/db/messages.ts");
  model.script([reply({ text: "The well is deep, and the water black." })]);
  await model.turn(world, "I look down the well.", alden.id, alden.userId);
  await quiet();
  const ahead = model.requests.filter(sentAhead).at(-1);
  assert.ok(ahead, "nothing was read ahead");
  patchSheet(alden.id, { currentHp: 5 });
  model.script([reply({ text: "Alden winces." })]);
  await model.turn(world, "I lean on the well's edge.", alden.id, alden.userId);
  const told = model.requests.find((request) => !sentAhead(request)).messages;
  assert.deepEqual(told.slice(0, ahead.messages.length - 1), ahead.messages.slice(0, -1), "one figure of a sheet had the turn read the state and the transcript again");
  assert.match(String(told[ahead.messages.length - 1].content), /CHANGED SINCE THE GAME STATE ABOVE[^]*HP 5\//, "the turn is not told the sheet as it stands");
  await quiet();
  const prefix = model.requests.filter(sentAhead).at(-1).messages.slice(0, -1);
  const carried = [...world.sheet(alden.id).equipment];
  patchSheet(alden.id, { currentHp: 4 });
  carry(alden.id, 120);
  const said = [];
  const log = console.log;
  process.env.DM_DEBUG = "1";
  console.log = (...words) => said.push(words.join(" "));
  fresh();
  try {
    model.script([reply({ text: "Alden sits, a hand pressed to his ribs." })]);
    await model.turn(world, "I sit down on the well's edge.", alden.id, alden.userId);
  } finally {
    console.log = log;
    delete process.env.DM_DEBUG;
  }
  const first = model.requests.find((request) => !sentAhead(request));
  const parted = prefix.findIndex((message, index) => message.content !== first.messages[index]?.content);
  assert.ok(parted >= 2 && String(prefix[parted].content).startsWith(THIS_MOMENT_HEADING), `the two parted at message ${parted}: the fixture proves nothing`);
  assert.ok(String(first.messages[parted].content).includes("HP 4/"), "the turn's own prompt does not have the sheet as it stands");
  assert.deepEqual(first.messages.slice(0, parted), prefix.slice(0, parted));
  assert.ok(
    said.some((line) => line.includes(`[dm-debug] read-ahead: the turn's prompt parts from what was sent ahead at message ${parted} of ${prefix.length}`)),
    `the debug line did not name message ${parted}: ${said.filter((line) => line.includes("read-ahead")).join(" / ")}`,
  );
  // This server forgets (the case above): left on the slot the read-ahead
  // filled, the call would read everything from the first token.
  assert.equal(actions()[0], "restore:0:0", "the rules were not put back before the turn's first call");
  assert.equal(model.slotLog[0].file, calmFile);
  assert.equal(listRecentMessages(world.campaignId, 5).filter((message) => message.authorType === "dm").at(-1)?.content, "Alden sits, a hand pressed to his ribs.");
  await quiet();
  // And the turn that opens on what was sent ahead says so.
  process.env.DM_DEBUG = "1";
  console.log = (...words) => said.push(words.join(" "));
  said.length = 0;
  try {
    model.script([reply({ text: "The rope creaks." })]);
    await model.turn(world, "I rest a moment.", alden.id, alden.userId);
  } finally {
    console.log = log;
    delete process.env.DM_DEBUG;
  }
  assert.ok(said.some((line) => /read-ahead: the turn's prompt opens on all \d+ messages sent ahead/.test(line)), "a turn that opened on what was sent ahead did not say so");
  patchSheet(alden.id, { equipment: carried });
  await quiet();
});

await test("Between turns nothing is read ahead twice, a small change waits for the turn that is told it, and a large one is read ahead again.", async () => {
  const { insertNote } = await import("../src/lib/db/notes.ts");
  const { publishEphemeral } = await import("../src/lib/events.ts");
  model.script([reply({ text: "The well rope swings." })]);
  await model.turn(world, "I sit on the well's edge.", alden.id, alden.userId);
  await quiet();
  const sent = model.requests.filter(sentAhead).length;
  // The table hears something that changes nothing the narrator holds.
  publishEphemeral(world.campaignId, "typing", { userId: alden.userId });
  await new Promise((resolve) => setTimeout(resolve, 1_800));
  await quiet();
  assert.equal(model.requests.filter(sentAhead).length, sent, "the same prompt was read ahead twice");
  // A note the party writes down is told with the next turn.
  insertNote({ campaignId: world.campaignId, characterId: null, authorUserId: alden.userId, visibility: "public", status: "active", title: "The well", body: "The well's rope is new.", seq: 1 });
  publishEphemeral(world.campaignId, "notes_changed", {});
  await new Promise((resolve) => setTimeout(resolve, 1_800));
  await quiet();
  assert.equal(model.requests.filter(sentAhead).length, sent, "one note had the state and the transcript read again");
  const carried = [...world.sheet(alden.id).equipment];
  carry(alden.id, 60);
  publishEphemeral(world.campaignId, "notes_changed", {});
  await new Promise((resolve) => setTimeout(resolve, 1_800));
  await quiet();
  patchSheet(alden.id, { equipment: carried });
  const again = model.requests.filter(sentAhead);
  assert.equal(again.length, sent + 1, "a state with much changed was not read ahead");
  assert.ok(again.at(-1).messages.some((message) => String(message.content).includes("The well's rope is new.")));
});

// The read-ahead builds the next turn's prompt from the table as it stands.
// It ran the upkeep a turn's opening runs, so someone a person had archived
// came back between turns because the GM's last reply named them, with no
// turn played (review, 2026-12-27). The turn's opening still does it, once.
await test("Reading ahead changes nothing a person set: someone archived stays archived until a turn's own opening brings them back.", async () => {
  const { listNpcs, setNpcArchived, upsertNpc } = await import("../src/lib/db/npcs.ts");
  upsertNpc({ campaignId: world.campaignId, name: "Old Marta" });
  const marta = () => listNpcs(world.campaignId).find((npc) => npc.name === "Old Marta");
  setNpcArchived(marta().id, true);
  // (script() empties the list of requests, so every read-ahead counted
  // below followed this turn.)
  model.script([reply({ text: "Old Marta waves from the gate and goes back to her hens." })]);
  await model.turn(world, "I look toward the gate.", alden.id, alden.userId);
  await quiet();
  const ahead = model.requests.filter(sentAhead);
  assert.ok(ahead.length >= 1 && ahead.at(-1).messages.some((message) => String(message.content).includes("Old Marta waves")), "the turn that named her was not read ahead with its transcript");
  assert.equal(marta().archived, true, "the read-ahead brought back someone a person had archived");
  model.script([reply({ text: "The gate stands open." })]);
  await model.turn(world, "I walk to the gate.", alden.id, alden.userId);
  await quiet();
  assert.equal(marta().archived, false, "the turn's opening no longer brings back someone the story has just named");
});

// A player who answers while the read-ahead is still reading: the turn's own
// first helper call (the read of the players' words for a parting) is a call
// on the same narrator, and the read-ahead gave way to it as to another
// table's turn. The turn then read the state and the transcript itself
// (review, 2026-12-27).
await test("A turn that starts while its own read-ahead is in flight does not stop it with its opening's helper calls: it waits for it and goes on from it.", async () => {
  const two = await fakeModel({ slots: 2 });
  const table = await openWorld({ gameSettings: { ttsEnabled: false } });
  two.pointAt(table);
  const brom = hero(table, "Brom Ash");
  hero(table, "Cael Ash");
  const settle = async () => {
    await settleQueue(table.campaignId);
    for (let seen = -1; seen !== two.requests.length || globalThis.__odmTurnHeadChecks?.size || globalThis.__odmTurnWarmups?.size; ) {
      seen = two.requests.length;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  };
  two.script([reply({ text: "The ford runs high." })]);
  await two.turn(table, "I walk down to the ford.", brom.id, brom.userId);
  await settle();
  // The next turn ends, and the read-ahead after it is still being read.
  const reading = held(reply());
  two.script([reply({ text: "The water is cold and fast." }), reading.entry]);
  await two.turn(table, "I test the water with my boot.", brom.id, brom.userId);
  const until = Date.now() + 8_000;
  while (!two.requests.some(sentAhead) && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const ahead = two.requests.find(sentAhead);
  assert.ok(ahead && ahead.messages.length > 3, "no prefix was being read ahead: the fixture proves nothing");
  const warming = globalThis.__odmTurnWarmups.get(table.campaignId);
  assert.ok(warming, "the read-ahead is not in flight");
  // The player answers, and speaks of parting, or the reader is never asked
  // (parting-words.ts). It is asked first, and held long enough for the
  // read-ahead's watch to have looked several times.
  const parting = two.holdParting();
  two.parting([]);
  two.script([reply({ text: "Brom wades in to the knee." })]);
  const turn = two.turn(table, "I go across alone.", brom.id, brom.userId);
  await parting.reached;
  await new Promise((resolve) => setTimeout(resolve, 900));
  assert.equal(warming.control.controller.signal.aborted, false, "the turn's own parting read stopped its read-ahead");
  parting.release();
  // The turn now waits on the read-ahead; it is let finish.
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(two.requests.filter((request) => !sentAhead(request)).length, 0, "the turn did not wait for its read-ahead");
  reading.release();
  await turn;
  const first = two.requests.find((request) => !sentAhead(request));
  const prefix = ahead.messages.slice(0, -1);
  assert.deepEqual(first.messages.slice(0, prefix.length), prefix, "the turn did not open on what was read ahead");
  assert.ok(String(first.messages[prefix.length].content).startsWith(RIGHT_NOW_HEADING));
  await settle();
  two.close();
});

// A read-ahead that has not begun to read because another table's call is
// before it on the narrator: the turn waited up to three minutes on a request
// that was itself waiting (review, 2026-12-27).
await test("A turn does not wait on a read-ahead that has read nothing because another table's call is before it: the read-ahead is stopped and the turn goes.", async () => {
  const { asInteractive } = await import("../src/lib/dm/inference-gate.ts");
  const { storyRouteKey } = await import("../src/lib/dm/model.ts");
  const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
  model.script([reply({ text: "The bucket swings on its rope." })]);
  await model.turn(world, "I set the bucket down.", alden.id, alden.userId);
  await quiet();
  // The read-ahead after the next turn is held up putting its snapshot back
  // (this server forgets), and before it can read, another table's turn is
  // on the narrator.
  model.slots.restoreAfter(1_500);
  let release = () => {};
  const other = new Promise((resolve) => (release = resolve));
  try {
    model.script([reply({ text: "Water slops over the rim." })]);
    await model.turn(world, "I fill it again.", alden.id, alden.userId);
    const until = Date.now() + 6_000;
    while (!globalThis.__odmTurnWarmups?.get(world.campaignId) && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const warming = globalThis.__odmTurnWarmups.get(world.campaignId);
    assert.ok(warming && warming.prefix && !warming.reading, "no read-ahead was waiting to read: the fixture proves nothing");
    // The player answers at once: the turn comes to wait on its read-ahead.
    fresh();
    model.script([reply({ text: "Alden drinks from his cupped hands." })]);
    const began = Date.now();
    const turn = model.turn(world, "I drink.", alden.id, alden.userId);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const held = asInteractive(storyRouteKey(getCampaignById(world.campaignId).settings), () => other);
    await turn;
    assert.ok(Date.now() - began < 20_000, `the turn waited ${Date.now() - began} ms on a read-ahead that was not reading`);
    assert.equal(warming.control.controller.signal.aborted, true, "the read-ahead that had read nothing was not stopped");
    assert.equal(model.requests.filter(sentAhead).length, 0, "the read-ahead was sent while another table's call was on the narrator");
    release();
    await held;
  } finally {
    release();
    model.slots.restoreAfter(0);
  }
  await quiet();
});

// What is noted of a prompt sent ahead: a digest a message, never its words
// (the state it would hold is the GM's alone), and nothing once the table no
// longer plays. The state the next prompts stand on is kept in words, in
// memory only, and goes with the rest.
await test("What is noted of the prompts sent ahead holds no word of them, and that and the state kept go when the table ends, is deleted or returns to its lobby.", async () => {
  const { setCampaignStatus, deleteCampaign } = await import("../src/lib/db/campaigns.ts");
  const stores = () => ["__odmTurnsAheadable", "__odmTurnsAhead", "__odmTurnsParted", "__odmTurnsRead", "__odmStoriesSaved", "__odmSlotsAhead", "__odmKeptStates", "__odmStatesBuiltAhead"].filter((name) => globalThis[name]?.has(world.campaignId));
  model.script([reply({ text: "The yard is still." })]);
  await model.turn(world, "I stand in the yard.", alden.id, alden.userId);
  await quiet();
  assert.ok(stores().includes("__odmKeptStates") && stores().includes("__odmTurnsAheadable"), `nothing was noted of the read-ahead: ${stores()}`);
  const noted = JSON.stringify(["__odmTurnsAhead", "__odmStoriesSaved", "__odmSlotsAhead"].map((name) => globalThis[name]?.get(world.campaignId) ?? null));
  assert.ok(!/GAME STATE|Alden|yard/i.test(noted), "a note of what was sent ahead holds words of the prompt");
  setCampaignStatus(world.campaignId, "lobby");
  assert.deepEqual(stores(), [], "a table back in its lobby is still noted");
  // Back at play, a turn notes it again; ended, it goes; and deleted.
  setCampaignStatus(world.campaignId, "active");
  model.script([reply({ text: "A swallow crosses the yard." })]);
  await model.turn(world, "I watch the sky.", alden.id, alden.userId);
  await quiet();
  assert.ok(stores().length > 0);
  setCampaignStatus(world.campaignId, "ended");
  assert.deepEqual(stores(), []);
  setCampaignStatus(world.campaignId, "active");
  const gone = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(gone);
  const cole = hero(gone, "Cole Veyr");
  model.script([reply({ text: "The lane is empty." })]);
  await model.turn(gone, "I look down the lane.", cole.id, cole.userId);
  await quiet(model, gone);
  assert.ok(globalThis.__odmKeptStates.has(gone.campaignId));
  deleteCampaign(gone.campaignId);
  assert.equal(["__odmTurnsAheadable", "__odmTurnsAhead", "__odmTurnsRead", "__odmStoriesSaved", "__odmSlotsAhead", "__odmKeptStates", "__odmStatesBuiltAhead"].some((name) => globalThis[name]?.has(gone.campaignId)), false, "a deleted table is still noted");
});

// A table still gathering has its rules read while its players choose
// heroes: once, the rules alone, only on a server that puts prompts back, and
// never while another table plays on the narrator.
await test("A lobby is read ahead once, the rules alone and never a table's state, not while another table plays, and a table back in its lobby after play is not read ahead again.", async () => {
  const { setCampaignStatus } = await import("../src/lib/db/campaigns.ts");
  const { publishEphemeral } = await import("../src/lib/events.ts");
  const lobby = await fakeModel({ slots: 2 });
  const aheadOn = (narrator) => narrator.requests.filter(sentAhead);
  const heard = async (table, narrator) => {
    publishEphemeral(table.campaignId, "typing", {});
    await new Promise((resolve) => setTimeout(resolve, 1_900));
    for (let seen = -1; seen !== narrator.requests.length || globalThis.__odmTurnWarmups?.size || globalThis.__odmAheadPreparing?.size; ) {
      seen = narrator.requests.length;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  };
  const gathering = await openWorld({ status: "lobby", gameSettings: { ttsEnabled: false } });
  lobby.pointAt(gathering);
  lobby.script([]);
  // Nobody has a hero yet: nothing is read.
  await heard(gathering, lobby);
  assert.equal(aheadOn(lobby).length, 0, "a lobby with no hero was read ahead");
  hero(gathering, "Dara Finch");
  await heard(gathering, lobby);
  assert.equal(aheadOn(lobby).length, 1, "the rules were not read while the table gathered");
  assert.equal(aheadOn(lobby)[0].messages.length, 2, "more than the rules was sent for a table with no turn yet");
  // Whatever else the lobby hears changes nothing the narrator holds:
  // nothing more is sent. (A second hero changes the rules and the tools of
  // this table, and those are read, once, as any change of them is.)
  await heard(gathering, lobby);
  await heard(gathering, lobby);
  assert.equal(aheadOn(lobby).length, 1, "the lobby was read again with nothing changed");

  // Another table plays on the same narrator. What the app remembers of that
  // is gone after a restart; the turns themselves say it.
  const playing = await openWorld({ gameSettings: { ttsEnabled: false } });
  lobby.pointAt(playing);
  const fenn = hero(playing, "Fenn Ash");
  lobby.script([reply({ text: "The road runs north." })]);
  await lobby.turn(playing, "I walk north.", fenn.id, fenn.userId);
  await settleQueue(playing.campaignId);
  await heard(playing, lobby);
  const second = await openWorld({ status: "lobby", gameSettings: { ttsEnabled: false, narrationLength: "short" } });
  lobby.pointAt(second);
  hero(second, "Gale Finch");
  for (const name of ["__odmTurnHeads", "__odmTurnsRead", "__odmSlotsAhead", "__odmKeptStates"]) {
    globalThis[name]?.clear();
  }
  // (A new script empties the list of requests.)
  lobby.script([]);
  await heard(second, lobby);
  assert.deepEqual(lobby.requests.map((request) => request.messages.length), [], "a table still gathering took the narrator from one that plays");

  // The table that played goes back to its lobby: a hero edited there sends
  // nothing of its state ahead (and the rules are held already).
  setCampaignStatus(playing.campaignId, "lobby");
  const after = lobby.requests.length;
  await heard(playing, lobby);
  assert.ok(lobby.requests.slice(after).every((request) => request.messages.length === 2), "a table back in its lobby had its state sent ahead");
  lobby.close();
});

// The two waits of a new campaign's first minutes (arc run of 2026-12-28): the
// rules read while the heroes were chosen were read again by the opening turn,
// which had one tool more, and the read-ahead after it read all 62,957 tokens
// again to find out that this server keeps nothing a turn left.
await test("The opening turn goes on from the rules its lobby read, and a server found to have kept nothing is stopped and given them back instead of reading everything again.", async () => {
  const { setCampaignStatus, setStoryArc } = await import("../src/lib/db/campaigns.ts");
  const { normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");
  const { publishEphemeral } = await import("../src/lib/events.ts");
  const server = await fakeModel({ slots: 2 });
  const table = await openWorld({ status: "lobby", gameSettings: { ttsEnabled: false } });
  server.pointAt(table);
  server.script([]);
  const mira = hero(table, "Mira Sand");
  server.slots.cached = 0;
  publishEphemeral(table.campaignId, "typing", {});
  await new Promise((resolve) => setTimeout(resolve, 1_900));
  await quiet(server, table);
  const lobby = server.requests.filter(sentAhead);
  assert.equal(lobby.length, 1, "the rules were not read while the table gathered");
  assert.equal(server.slotLog.map((entry) => entry.action).join(), "save", "the rules read in the lobby were not saved");
  const rules = server.slotLog[0].file;

  // It begins: the plan of the story is written before the first turn.
  setStoryArc(table.campaignId, normalizeStoryArc({ version: 3, premise: "A salt road, and what walks it.", stakes: "The wells fail.", antagonist: "The Salt Reeve", beats: ["reaches the well", "learns who salted it", "finds the Reeve's house", "frees the road"].map((step, index) => ({ text: `The party ${step}`, status: index ? "pending" : "active", act: 1 })), acts: 1, finale: "The road is freed.", saga: null, cast: [], events: [], subArcs: [], worldArcs: [], updatedAt: "2026-10-13T00:00:00.000Z" }));
  setCampaignStatus(table.campaignId, "active");
  server.slotLog.length = 0;
  server.slots.cached = 20_000;
  // The turn's calls push out what the server could go back to: the first
  // request after it is told nothing was kept, and after a restore 20,000.
  server.slots.progress = (body) => (!sentAhead(body) ? null : server.slotLog.some((entry) => entry.action === "restore") ? 20_000 : 0);
  server.script([reply({ text: "The salt road runs white to the hills." })]);
  const began = Date.now();
  await server.turn(table, "I shade my eyes and look down the road.", mira.id, mira.userId);
  await quiet(server, table);
  const opening = server.requests.find((request) => !sentAhead(request));
  assert.deepEqual(opening.tools.map((tool) => tool.function.name), lobby[0].tools.map((tool) => tool.function.name), "the opening turn has other tools than its lobby read");
  assert.deepEqual([opening.tools, opening.messages[0]], [lobby[0].tools, lobby[0].messages[0]], "the opening turn does not open on what its lobby read");
  assert.ok(opening.tools.some((tool) => tool.function.name === "complete_beat"));
  assert.equal(opening.return_progress, true, "a slow read of a first turn is silent, and is given up on as a dead server's is");

  const ahead = server.requests.filter(sentAhead);
  assert.deepEqual([ahead.length, server.slots.stopped], [2, 1], "the read-ahead that found nothing kept was not stopped, or not sent again");
  assert.deepEqual(ahead[1].messages, ahead[0].messages);
  assert.ok(ahead.every((request) => request.return_progress === true), "what was kept was not asked");
  assert.deepEqual(server.slotLog.map((entry) => entry.action), ["restore", "save"], "the rules were not put back for the second try, or the story not saved after it");
  assert.equal(server.slotLog[0].file, rules);
  assert.match(server.slotLog[1].file, /-story-\d\.bin$/);
  assert.ok(Date.now() - began < 15_000, "the read-ahead waited for the server to read everything again");

  // Known from then on: put back before each read-ahead, and not asked again.
  server.slotLog.length = 0;
  server.script([reply({ text: "A cart comes slowly up it." })]);
  await server.turn(table, "I wait for the cart.", mira.id, mira.userId);
  await quiet(server, table);
  assert.equal(server.slotLog[0]?.action, "restore");
  server.close();
  table.close();
});

// The slow turn of the run of 2026-12-29: a read-ahead waited behind the
// reader that closes a scene, a newer one took its place, and both went out.
// The server had kept nothing the newer one could go on from, and the next
// turn read 58,565 tokens in front of its player, 125 seconds.
async function replacedWhileItWaits(whenRead, then) {
  const { asInteractive } = await import("../src/lib/dm/inference-gate.ts");
  const { storyRouteKey } = await import("../src/lib/dm/model.ts");
  const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
  const { insertFact } = await import("../src/lib/db/facts.ts");
  const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
  const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
  const { warmNextTurnFor } = await import("../src/lib/dm/turn-finalize.ts");
  const server = await fakeModel({ slots: 2 });
  const table = await openWorld({ gameSettings: { ttsEnabled: false } });
  server.pointAt(table);
  const mira = hero(table, "Mira Sand");
  server.slots.cached = 0;
  server.script([reply({ text: "The salt road runs white to the hills." })]);
  await server.turn(table, "I shade my eyes and look down the road.", mira.id, mira.userId);
  await quiet(server, table);
  assert.ok(server.slotLog.some((entry) => entry.action === "save"), "the rules were not saved: the fixture proves nothing");
  // Nothing it was sent since went back in a prompt: whether it can is not known.
  const { getAppSetting, setAppSetting } = await import("../src/lib/db/app-settings.ts");
  setAppSetting("promptSnapshots", Object.fromEntries(Object.entries(getAppSetting("promptSnapshots", {})).filter(([, value]) => value !== true)));
  server.slots.cached = 20_000;
  server.slots.progress = () => (server.slotLog.some((entry) => entry.action === "restore") ? 20_000 : 0);
  server.slotLog.length = 0;
  server.script([]);

  let release = () => {};
  const reader = new Promise((resolve) => (release = resolve));
  const held = asInteractive(storyRouteKey(getCampaignById(table.campaignId).settings), () => reader);
  const waiting = async (not) => {
    for (const until = Date.now() + 6_000; Date.now() < until; ) {
      const warming = globalThis.__odmTurnWarmups?.get(table.campaignId);
      if (warming && warming !== not) return warming;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail("no read-ahead came to wait");
  };
  const note = (text) => insertFact({ campaignId: table.campaignId, category: "world", subject: "The road", fact: text, knownBy: "party", source: "manual", pinned: true });
  insertCampaignMessage({ campaignId: table.campaignId, seq: allocateSeq(table.campaignId), authorType: "dm", content: "The third marker lies on its side in the salt." });
  warmNextTurnFor(table.campaignId);
  const older = await waiting(null);
  await new Promise((resolve) => setTimeout(resolve, 300));
  // More has changed than is told beside the state: it is written afresh.
  for (let index = 0; index < 40; index += 1) note(`Marker ${index} was moved in the night by hands nobody saw, and the cairn beside it was opened and closed again.`);
  warmNextTurnFor(table.campaignId);
  const newer = await waiting(older);
  whenRead?.(server, newer);
  release();
  await held;
  await older.done;
  await newer.done;
  await quiet(server, table);
  await then({ server, table, mira, ahead: server.requests.filter(sentAhead) });
  server.close();
  table.close();
}

await test("A read-ahead replaced while it waits is never sent, and the newer one is given the rules back when the server kept nothing.", async () => {
  await replacedWhileItWaits(null, ({ server, ahead }) => {
    assert.deepEqual([ahead.length, server.slots.stopped], [2, 1], "the replaced read-ahead was sent, or the newer one was not sent again");
    assert.deepEqual(ahead[0].messages, ahead[1].messages, "two different prompts were read ahead");
    assert.equal(server.slotLog[0]?.action, "restore", "the rules were not put back");
  });
});

await test("A read-ahead with a state written afresh, stopped before it was read, leaves a slot the next turn puts the rules back in.", async () => {
  const stopAsItIsRead = (server, newer) => {
    server.slots.progress = () => {
      newer.control.controller.abort();
      return 0;
    };
  };
  await replacedWhileItWaits(stopAsItIsRead, async ({ server, table, mira, ahead }) => {
    assert.deepEqual([ahead.length, server.slotLog.length], [1, 0], "the read-ahead was not stopped as it was read: the fixture proves nothing");
    server.slots.progress = null;
    server.script([reply({ text: "Forty markers stand where forty never stood." })]);
    await server.turn(table, "I count the markers.", mira.id, mira.userId);
    assert.equal(server.slotLog[0]?.action, "restore", "the player's turn read the whole prompt again");
  });
});

await test("With no snapshots to put back, every table that plays keeps a slot of its own; with more tables than slots none is pinned.", () => {
  const tables = new Map();
  assert.equal(tableTurnSlot(tables, "a", 3, 0), 0);
  assert.equal(tableTurnSlot(tables, "b", 3, 1_000), 1, "two tables were put on one slot");
  assert.equal(tableTurnSlot(tables, "a", 3, 2_000), 0);
  assert.equal(helperSlotFor(3, { key: "claims", chars: 9_000 }, new Map(), 2), 2, "a helper took a table's slot");
  assert.equal(tableTurnSlot(tables, "c", 3, 3_000), null, "a third table on two turn slots");
  assert.equal(tableTurnSlot(tables, "a", 3, 4_000), null, "a pinned table beside unpinned ones loses its prompt to them");
  // The other two stopped playing: the slots are given out again.
  assert.equal(tableTurnSlot(tables, "a", 3, 4_001 + TABLE_PLAYS_MS), 0);
  assert.equal(tables.size, 1);
  assert.equal(tableTurnSlot(new Map(), "a", 1, 0), null);
});

await test("Two tables on two slots and no --slot-save-path: neither is pinned to the other's slot, and the helpers are left to the server too.", async () => {
  const twin = await fakeModel({ slots: 2, noSlotSave: true });
  const slotsOf = async (name) => {
    const own = await openWorld({ gameSettings: { ttsEnabled: false } });
    twin.pointAt(own);
    const hand = hero(own, name);
    const read = twin.readerRequests.length;
    twin.script([reply({ text: `The road runs on under ${name}'s feet.` })]);
    await twin.turn(own, "I walk on.", hand.id, hand.userId);
    await settleQueue(own.campaignId);
    return { turn: twin.requests.map((request) => request.id_slot), helpers: twin.readerRequests.slice(read).map((request) => request.id_slot) };
  };
  const first = await slotsOf("Orla");
  assert.ok(first.turn.length && first.turn.every((slot) => slot === 1), `the only table's turn went to ${first.turn}`);
  // The first table's read-ahead follows its turn behind play, pinned to the
  // slot it had as the only table. On a loaded runner it landed after the
  // second table's count had begun and was taken for that table's turn: it
  // is let land first.
  for (let seen = -1; seen !== twin.requests.length + twin.readerRequests.length; ) {
    seen = twin.requests.length + twin.readerRequests.length;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const second = await slotsOf("Pell");
  assert.ok(second.turn.length && second.turn.every((slot) => slot === undefined), `the second table's turn was pinned to ${second.turn}`);
  assert.ok(second.helpers.length && second.helpers.every((slot) => slot === undefined), `a helper was pinned to ${second.helpers}`);
  twin.close();
});

for (const slots of [2, 3]) {
  await test(`${slots} slots and no --slot-save-path: turns keep the last slot, which the server empties last, helper calls the others, and nothing is saved or put back.`, async () => {
    const twin = await fakeModel({ slots, noSlotSave: true });
    const twinWorld = await openWorld({ gameSettings: { ttsEnabled: false } });
    twin.pointAt(twinWorld);
    const brom = hero(twinWorld, "Brom Tay");
    // A server that forgets as well: nothing here can be put back for it.
    twin.slots.cached = 0;
    for (const words of ["I walk on.", "I walk further."]) {
      twin.script([reply({ text: `The road runs on under a grey sky. ${words}` })]);
      await twin.turn(twinWorld, words, brom.id, brom.userId);
      await settleQueue(twinWorld.campaignId);
      assert.ok(twin.requests.length >= 1 && twin.requests.every((request) => request.id_slot === slots - 1), "a turn's call left its slot");
      assert.ok(twin.readerRequests.length >= 1, "the claims reader read nothing");
      const helperSlots = twin.readerRequests.map((request) => request.id_slot);
      assert.ok(helperSlots.every((slot) => slot >= 0 && slot < slots - 1), `a helper call went to slots ${helperSlots}`);
    }
    assert.deepEqual(twin.slotLog, [], "a save or a restore was tried on a server that has none");
    twin.close();
  });
}

// A question to a companion is answered with no tool loop, and went out on
// whatever slot was believed to hold its prompt: with the app just started
// none was named, and after a restart, a fight or a change of the rules the
// whole prompt was read on the helpers' slot and again on the table's.
await test("A question to a companion and one out of character are read on the table's own slot, from the same first messages as a turn.", async () => {
  const talk = await fakeModel({ slots: 2 });
  const talkWorld = await openWorld({ gameSettings: { ttsEnabled: false } });
  talk.pointAt(talkWorld);
  const arin = hero(talkWorld, "Arin Tay");
  const joined = await talkWorld.invoke("add_companion", { name: "Maren", class: "fighter", race: "human", level: 1, kind: "party", gender: "Female", personality: "Careful." });
  assert.ok(joined.ok, joined.error);
  talkWorld.say("dm", "A book and a shield lie on the table.");
  const play = async (line, text) => {
    talk.slotLog.length = 0;
    talk.script([reply({ text })]);
    await talk.turn(talkWorld, line, arin.id, arin.userId);
    await quiet(talk, talkWorld);
    const asked = talk.requests.filter((request) => !sentAhead(request));
    assert.ok(asked.length >= 1 && asked.every((request) => request.id_slot === 0), `"${line}" was sent to slot ${asked.map((request) => request.id_slot)}`);
    return asked[0];
  };
  const answer = JSON.stringify({ answer: "I could not say." });
  // The app's first call to this narrator.
  const first = await play('"Maren, is the book magical?"', answer);
  assert.match(first.messages.at(-1).content, /^Answer this as "Maren"/, "the question took another path: the fixture proves nothing");
  assert.equal(first.tool_choice, "none");
  const turn = await play("I sit down.", "The bench creaks.");
  const second = await play('"Maren, is the shield old?"', answer);
  const aside = await play("(ooc) @GM how does cover work here?", "Half cover adds two to AC.");
  assert.match(aside.messages.at(-1).content, /out of character/, "the aside took another path: the fixture proves nothing");
  const next = await play("I stand up again.", "The bench creaks once more.");
  for (const [what, request] of [["the first answer", first], ["the second answer", second], ["the aside", aside], ["the turn after", next]]) {
    assert.deepEqual(request.tools, turn.tools, `${what} was read behind other tools`);
    assert.deepEqual(request.messages.slice(0, 2), turn.messages.slice(0, 2), `${what} does not open on the rules and the standing state`);
    // The state stands before the transcript, and the lines of right now
    // follow it (prompt.ts nowLast).
    assert.equal(request.messages.filter((message) => String(message.content).startsWith(THIS_MOMENT_HEADING)).length, 1, `${what} has no moment, or two`);
    assert.ok(String(request.messages[2].content).startsWith(THIS_MOMENT_HEADING), `${what} does not have the moment before the transcript`);
    assert.equal(request.messages.filter((message) => String(message.content).startsWith(RIGHT_NOW_HEADING)).length, 1, `${what} has no lines of right now, or two`);
  }

  // The server restarted: the answer has the first message put back.
  talk.slots.restart();
  await play('"Maren, is the door open?"', answer);
  assert.deepEqual(talk.slotLog.map((entry) => `${entry.action}:${entry.slot}:${entry.after}`), ["restore:0:0"], "a restarted server was left to read the prompt again");

  // Advice has a prompt of its own, a few hundred words with nothing of the
  // turn's in it, and takes nothing the table's slot keeps.
  talk.script([reply({ text: JSON.stringify(["I would leave the book."]) })]);
  await talk.turn(talkWorld, '"Maren, should we take the book?"', arin.id, arin.userId);
  await quiet(talk, talkWorld);
  const [advice] = talk.requests;
  assert.equal(advice.messages.length, 1);
  assert.ok(advice.messages[0].content.length < 4_000);
  assert.equal(advice.id_slot, 1, "advice was read over the turn's prompt");
  talk.close();
});

process.env.DM_TURN_WARMUP = "0";
model.close();
finish();
