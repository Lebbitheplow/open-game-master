// The state a local narrator holds is left as it read it, and what changed
// since is told after the transcript (src/lib/dm/kept-state-logic.ts,
// src/lib/dm/prompt.ts stateOnKept).
//
// In a recorded campaign of 240 turns (2026-12-28) one changed line of the
// state had the narrator read the rest of it and the whole transcript again
// before nearly every second turn, a minute and a half in seven turns. So:
//
//  1. nothing that changed goes untold, whatever changed: each line of the
//     state as it stands is in the state as it was read or in the changes;
//  2. each is told under its own heading with that heading's mark, so a
//     secret is never told as one of the table's facts;
//  3. what only fell out of a list says nothing; what is no longer true does;
//  4. the state is written afresh once the changes are long, a fight begins or
//     ends, or the transcript begins elsewhere;
//  5. an answer the whole table reads never stands on a state that holds what
//     the storyteller or one player alone knows;
//  6. no other narrator's prompt has any of it;
//  7. played over a recorded chapter's changes, in the order they came, the
//     narrator keeps most of what it read.
//
// Usage: node scripts/test-kept-state.mjs
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

process.env.OPENAI_COMPAT_CONTEXT = "131072";
const { CHANGED_HEADING, CHANGES_AHEAD_TOKENS, CHANGES_IN_TURN_TOKENS, stateChanges } = await import("../src/lib/dm/kept-state-logic.ts");
const { forgetKeptState, keepState, keepStateBuiltAhead, keptStateOf } = await import("../src/lib/dm/kept-state.ts");
const { RIGHT_NOW_HEADING, THIS_ROUND_HEADING } = await import("../src/lib/prompt-boundary.ts");
const { buildDmMessages } = await import("../src/lib/dm/prompt.ts");
const { nextTurnPrefix } = await import("../src/lib/dm/turn-state.ts");
const { normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");
const { getCampaignById, listMembers, setStoryArc } = await import("../src/lib/db/campaigns.ts");
const { listSheets, patchSheet } = await import("../src/lib/db/sheets.ts");
const { setAmbience } = await import("../src/lib/db/ambience.ts");
const { upsertNpc } = await import("../src/lib/db/npcs.ts");
const { insertFact } = await import("../src/lib/db/facts.ts");
const { insertRoll } = await import("../src/lib/db/rolls.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

// ---- the words, on their own ----

const PEOPLE = "Tracked NPCs (attitude is server-authoritative and changes only through set_attitude):";
const FACTS = "Established facts (server-tracked canon; never contradict these):";
const SECRETS = "GM-only facts (players do not know these; never state them outright):";
const PARTY = "Party (their hit points, slots and purse are told under \"Party, as they stand now\"):";
const long = (word) => `${word} `.repeat(30).trim();
const hero = (name, ...lines) => [`- ${name} (wizard 4, elf) characterId=${name.toLowerCase()}`, ...lines.map((line) => `  ${line}`)].join("\n");

await test("a state that reads the same is told no changes, and a short section that changed is told whole", () => {
  const state = ["Campaign: The Glass Waste", "Current scene: The Dusk-Road Yard", "Sound now playing: Now playing: market."];
  assert.deepEqual(stateChanges(state, state), []);
  const moved = [state[0], "Current scene: The Glass Waste", state[2]];
  assert.deepEqual(stateChanges(state, moved), ["Current scene: The Glass Waste"]);
  // One that is new, and one that stopped.
  assert.deepEqual(stateChanges(state, [state[0], state[1], "Weather: a glass wind."]), ["Weather: a glass wind.", "No longer so: Sound now playing: Now playing: market."]);
});

await test("of a long list only the changed entries are told, under the list's name and mark", () => {
  const kept = [`${SECRETS}\n- Isk: ${long("owes")}\n- Ode: ${long("lies")}\n- The well: ${long("salt")}`, `${FACTS}\n- [place] ${long("gate")}\n- [npc] Wren: ${long("smith")}`];
  const fresh = [kept[0].replace(`- Ode: ${long("lies")}`, `- Ode: ${long("told the truth")}`), kept[1]];
  const [said, ...rest] = stateChanges(kept, fresh);
  assert.deepEqual(rest, []);
  const [heading, ...lines] = said.split("\n");
  assert.match(heading, /^GM-only facts \(players do not know these\):$/, "the changed secret lost its mark");
  assert.deepEqual(lines, [`- Ode: ${long("told the truth")}`]);
});

await test("a fact past its list's room is let go in silence, and one struck off the record is said to be", () => {
  const facts = ["Ibbeth keeps the lamp", "The gate shuts at dusk", "Wren owes Isk a blade"].map((fact) => `- [promise] ${fact}, ${long("and so")}`);
  const kept = [`${FACTS}\n${facts.join("\n")}`];
  const fresh = [`${FACTS}\n${facts.slice(1).join("\n")}\n- [npc] Sarnivax: ${long("came")}`];
  assert.deepEqual(stateChanges(kept, fresh), [`Established facts (server-tracked canon):\n- [npc] Sarnivax: ${long("came")}`]);
  const [struck] = stateChanges(kept, fresh, (entry) => entry === facts[0]);
  assert.match(struck, /\nNo longer listed: \[promise\] Ibbeth keeps the lamp/);
  // The same when the whole list went.
  assert.deepEqual(stateChanges(kept, []), []);
  assert.match(stateChanges(kept, [], (entry) => entry === facts[0])[0], /^Established facts.*\nNo longer listed: \[promise\] Ibbeth/);
});

await test("of a hero's sheet only the lines that changed are told, with whose they are, and a line that went is said to have gone", () => {
  const gear = `Equipment (complete inventory): ${long("lantern,")}`;
  const kept = [`${PARTY}\n${hero("Sarnivax", "Conditions: poisoned", gear, `Spells: ${long("light,")}`)}\n${hero("Ode", gear)}`];
  const fresh = [`${PARTY}\n${hero("Sarnivax", `${gear} rope`, `Spells: ${long("light,")}`)}\n${hero("Ode", gear)}`];
  const [said] = stateChanges(kept, fresh);
  assert.match(said, /^Party[^\n]*:\n- Sarnivax [^\n]*characterId=sarnivax\n {2}Equipment \(complete inventory\): [^\n]* rope\n {2}No longer so: Conditions: poisoned$/);
});

await test("a planned event the plan holds back for room is not called gone, and one taken off it is", () => {
  const event = (id) => `- [${id}] set piece: ${id}'s errand | ${long("waits")} ${long("longer")}`;
  const plan = "GM story arc, where it stands now (secret):";
  const kept = [`${plan}\n4. [NOW] ${long("step")}\n${event("ev4")}\n${event("ev5")}\n${event("ev6")}`];
  const [said] = stateChanges(kept, [`${plan}\n4. [NOW] ${long("step")}\n${event("ev4")}\n${event("ev7")}\n   (1 more planned and held back for room: ev5.)`]);
  assert.ok(said.includes("[ev7]"));
  assert.ok(!said.includes("No longer listed: [ev5]"), "a planned event was told as gone");
  assert.ok(said.includes("No longer listed: [ev6]"));
});

// Whatever changes, in whatever order: a line of the state as it stands is in
// the state as it was read, or told. Seeded, so a failure can be run again.
await test("over 3,000 changes at random no line of the state goes untold, and none is told that did not change", () => {
  let seed = 20261228;
  const pick = (count) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % count;
  };
  const names = ["Isk", "Wren", "Ibbeth", "Ode", "Sarnivax", "Veydra", "Marl", "Tamsin"];
  const make = {
    [PEOPLE]: (name) => `- ${name}: ${["wary", "warm", "hostile"][pick(3)]} toward the party, ${long(name)}`,
    [FACTS]: (name) => `- [npc] ${name}: ${long(["lost a ring", "keeps bees"][pick(2)])}`,
    [SECRETS]: (name) => `- [secret] ${name}: ${long(["serves the Reeve", "is dying"][pick(2)])}`,
    [PARTY]: (name) => hero(name, `HP ${pick(30)}/30 | AC ${10 + pick(3)}`, `Equipment (complete inventory): ${long("rope,")} ${pick(4)}`, ...(pick(2) ? ["Conditions: prone"] : [])),
  };
  const headings = Object.keys(make);
  const draw = () => headings.flatMap((heading) => (pick(9) ? [[heading, ...names.filter(() => pick(4)).map(make[heading])].join("\n")] : []));
  const linesOf = (state) => new Set(state.flatMap((section) => section.split("\n").slice(1)));
  let kept = draw();
  for (let turn = 0; turn < 3_000; turn += 1) {
    const fresh = draw();
    const said = stateChanges(kept, fresh).join("\n\n");
    const [had, told] = [linesOf(kept), new Set(said.split("\n"))];
    for (const line of linesOf(fresh)) {
      assert.ok(had.has(line) || told.has(line), `turn ${turn}: not told: ${line.slice(0, 120)}`);
    }
    if (pick(4) === 0) {
      kept = fresh;
    }
  }
});

// ---- the prompt built on it ----

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const campaignId = world.campaignId;
const [sarnivax, ode] = [["Sarnivax", "wizard"], ["Ode", "cleric"]].map(([name, kind]) =>
  world.addHero({ name, class: kind, level: 5, spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } }, known: [], prepared: ["Bless", "Cure Wounds", "Shield"], cantrips: ["Light"] } }),
);
const CAST = ["Isk", "Wren", "Ibbeth", "Marl", "Tamsin", "Osric", "Hedda", "Corvin"];
const arcAt = (step, rung) => normalizeStoryArc({
  version: 3,
  premise: "Whoever holds the third lamp holds the road through the Glass Waste.",
  stakes: "The wells of Veydra go to salt.",
  antagonist: "The Salt Reeve",
  beats: Array.from({ length: 9 }, (_, index) => ({ text: `The party learns the ${index + 1}th thing the old makers left under the flats`, status: index < 2 ? "done" : index === 2 ? "active" : "pending", act: 1, ...(index === 2 ? { waypoints: [{ kind: "place", text: "Reach the second lamp", done: step > 0 }, { kind: "place", text: "Open the chamber beneath it", done: step > 1 }, { kind: "npc", text: "Hear what Ibbeth wants of it", done: false }] } : {}) })),
  acts: 1,
  finale: "The third lamp is lit, or broken.",
  saga: null,
  cast: CAST.map((name, index) => ({ id: `c${index}`, name, role: "villager", agenda: "wants the road kept open and says so to nobody", status: "active", notes: "" })),
  events: CAST.map((name, index) => ({ id: `ev${index + 1}`, kind: "setpiece", name: `${name}'s errand`, detail: `${name} asks for help with a matter at the wells, and what follows is not what was promised.`, trigger: `The party speaks with ${name}.`, actHint: null, status: "pending" })),
  subArcs: [],
  worldArcs: [["The Reeve's tithe", rung], ["The glass wind", 0]].map(([name, at], index) => ({ id: `w${index}`, name, driver: "The Salt Reeve", rungs: ["A cart is stopped", "A well is closed", "The gate is shut", "The road is taken"], rung: at, stance: "unaware", cadence: 3, status: "building" })),
  updatedAt: "2026-12-28T00:00:00.000Z",
});
setStoryArc(campaignId, arcAt(0, 0));
const feeling = (name, attitude) => upsertNpc({ campaignId, name, attitude, trait: "speaks low and never of the lamps", location: "The Dusk-Road Yard" });
CAST.forEach((name) => feeling(name));
const fact = (subject, words) => insertFact({ campaignId, category: "npc", subject, fact: words, source: "manual" });
CAST.forEach((name, index) => fact(name, `${name} lost a brother to the flats in the year of the ${index + 1}th lamp and has not walked them since.`));

const line = (seq, authorType, content) => ({ id: `m${seq}`, seq, authorType, characterId: authorType === "player" ? sarnivax.id : null, content, intent: null });
const history = [line(1, "player", "I look over the yard."), line(2, "dm", "Glass grit hisses over the stones."), line(3, "player", "I ask Isk about the road.")];
const stateNow = (extra = {}) => ({
  campaign: getCampaignById(campaignId), members: listMembers(campaignId), sheets: listSheets(campaignId), encounter: null, recentRolls: [],
  storySummary: "They came by the Dusk-Road.", contextLimitTokens: 131_072, npcs: [], stateAfterRules: true, momentApart: true, readAhead: true, ...extra,
});
const keptFrom = (state) => ({ state: { ...state.stateRead, forTable: false }, changesTokens: CHANGES_AHEAD_TOKENS });
const indexOf = (messages, heading) => messages.findIndex((message) => String(message.content).startsWith(heading));
const told = (messages) => String(messages[Math.max(indexOf(messages, RIGHT_NOW_HEADING), indexOf(messages, THIS_ROUND_HEADING))].content);
const before = (messages) => messages.slice(0, Math.max(indexOf(messages, RIGHT_NOW_HEADING), indexOf(messages, THIS_ROUND_HEADING))).map((message) => message.content);

await test("a change is told after the transcript until there is much of it, the transcript begins elsewhere, or a fight begins: then the state is written afresh", () => {
  const first = stateNow();
  const read = buildDmMessages(first, history);
  assert.ok(first.stateRead, "a table that is read ahead has no state to keep");
  const kept = keptFrom(first);
  const hurt = listSheets(campaignId).map((sheet) => ({ ...sheet, currentHp: 3 }));

  const small = stateNow({ sheets: hurt, keptState: kept });
  const next = buildDmMessages(small, history);
  assert.deepEqual(before(next), before(read), "one figure changed what stands before the transcript");
  assert.ok(told(next).startsWith(`${RIGHT_NOW_HEADING}\n\n${CHANGED_HEADING}\n\nParty, as they stand now:`), "the change is not the first thing told after the transcript");
  assert.ok(told(next).includes("HP 3/"));
  assert.equal(small.stateRead, kept.state, "the state kept was replaced by one nobody read");
  // As main told it: the state says it, and nothing is said of a change.
  const plain = buildDmMessages(stateNow({ sheets: hurt }), history);
  assert.ok(before(plain).join().includes("HP 3/") && !told(plain).includes(CHANGED_HEADING));

  const carrying = hurt.map((sheet) => ({ ...sheet, equipment: Array.from({ length: 60 }, (_, index) => ({ name: `A sealed letter to the lamp keeper, number ${index}`, qty: 1 })) }));
  for (const [what, extra, turns] of [
    ["much changed", { sheets: carrying, keptState: kept }, history],
    ["the transcript begins elsewhere", { sheets: hurt, keptState: { ...kept, state: { ...kept.state, transcriptFrom: "m0 " } } }, history],
    ["a fight's state was kept", { sheets: hurt, keptState: { ...kept, state: { ...kept.state, fight: true } } }, history],
  ]) {
    const state = stateNow(extra);
    const afresh = buildDmMessages(state, turns);
    assert.ok(!told(afresh).includes(CHANGED_HEADING), `${what}: the state was not written afresh`);
    assert.ok(before(afresh).join().includes("HP 3/"));
    assert.deepEqual(state.stateRead.moment, state.stateParts.moment, `${what}: the state it wrote is not the one kept`);
  }
  // A turn whose player answered at once is told more than a read-ahead is.
  assert.ok(CHANGES_IN_TURN_TOKENS > CHANGES_AHEAD_TOKENS);
  assert.ok(told(buildDmMessages(stateNow({ sheets: carrying.map((sheet) => ({ ...sheet, equipment: sheet.equipment.slice(0, 25) })), keptState: { ...kept, changesTokens: CHANGES_IN_TURN_TOKENS } }), history)).includes(CHANGED_HEADING));
});

await test("no narrator that is not read ahead has any of it, whatever is kept for the table", () => {
  const first = stateNow();
  buildDmMessages(first, history);
  const hurt = listSheets(campaignId).map((sheet) => ({ ...sheet, currentHp: 3 }));
  for (const other of [{ readAhead: false }, { readAhead: false, momentApart: false }, { readAhead: false, stateAfterRules: false, momentApart: false }]) {
    const state = stateNow({ ...other, sheets: hurt, keptState: keptFrom(first) });
    assert.deepEqual(buildDmMessages(state, history), buildDmMessages(stateNow({ ...other, sheets: hurt }), history));
    assert.equal(state.stateRead, undefined);
  }
});

await test("the engine's note on the last turn is told once, after the transcript, and never stands in the state", () => {
  const note = { category: "party", subject: "Refused last turn", fact: "Last turn the engine refused a gift.", pinned: false, knownBy: "dm", passing: true };
  const built = buildDmMessages(stateNow({ facts: [note] }), history);
  assert.match(told(built), /GM-only facts \(players do not know these; never state them outright\):\n- \[[^\]]+\] Refused last turn: Last turn the engine refused a gift\./);
  assert.ok(!before(built).join().includes("refused a gift"));
  // Any other narrator reads it where it always stood.
  const other = buildDmMessages(stateNow({ readAhead: false, momentApart: false, facts: [note] }), history);
  assert.ok(other[1].content.includes("refused a gift"));
});

// ---- played ----

const model = await fakeModel({ slots: 2 });
model.pointAt(world);
const CHARS_A_TOKEN = 3.9;
const tokens = (messages) => Math.round(messages.reduce((sum, message) => sum + String(message.content).length, 0) / CHARS_A_TOKEN);
// Some 2,000 characters of telling, no two passages alike: a turn that says
// again what the last one said is sent back to be told otherwise.
const WORDS = "glass wind grit lantern cart wheel post cairn road shadow stair basin copper rope salt well gate ember canvas boot ridge pillar dust kettle blanket mule harness ledger chalk hinge thorn cloak whistle anvil bucket mortar shutter feather needle barrel candle saddle marrow pebble ribbon timber velvet willow copse gutter hollow kindling lattice meadow nettle orchard parchment quarry rafter sickle tallow urn vellum wicket yoke".split(" ");
let drawn = 7;
const telling = () =>
  Array.from({ length: 34 }, () => {
    const words = Array.from({ length: 9 }, () => WORDS[(drawn = (drawn * 48_271) % 2_147_483_647) % WORDS.length]);
    return `${words[0][0].toUpperCase()}${words[0].slice(1)} ${words.slice(1).join(" ")}.`;
  }).join(" ");
const play = async (said, calls = [], who = sarnivax, told = telling()) => {
  model.script([...(calls.length ? [reply({ calls })] : []), reply({ text: told })]);
  await model.turn(world, said, who.id, who.userId);
  await settleQueue(campaignId);
  return model.requests[0].messages;
};

await test("an answer the whole table reads never stands on a state that holds what one player alone knows", async () => {
  await play("I count the carts in the yard.");
  assert.equal(keptStateOf(campaignId).forTable, true, "a state with nothing private in it was not kept as the table's");
  const cover = await play("(ooc) @GM how does cover work here?", [], sarnivax, "Half cover adds two to AC.");
  assert.match(String(cover.at(-1).content), /out of character/, "the aside took another path: the fixture proves nothing");

  insertFact({ campaignId, category: "npc", subject: "Ode", fact: "Ode carries the brand of the Reeve's own house.", knownBy: [ode.id], source: "manual" });
  forgetKeptState(campaignId);
  await play("I count them again.");
  const kept = keptStateOf(campaignId);
  assert.ok(JSON.stringify(kept.standing).includes("the brand of the Reeve"), "the fixture proves nothing");
  assert.equal(kept.forTable, false);
  const aside = await play("(ooc) @GM and three-quarters cover?", [], sarnivax, "Five.");
  assert.ok(!JSON.stringify(aside).includes("the brand of the Reeve"), "what one player alone knows was told in an answer the table reads");
  assert.equal(keptStateOf(campaignId), kept, "the aside replaced the state the turns stand on");
});

// Twelve turns of one chapter of the recorded campaign (its read-aheads 0381
// to 0503): what changed in the state in each, as the captured prompts show
// it, made at this table in the same order, with the state and a transcript of
// about the same length. Before: the state written afresh each time, as 0.51.0
// did. After: as it is kept now.
await test("over a recorded chapter's changes the narrator keeps most of what it read", async () => {
  const roll = (detail, total) => insertRoll({ campaignId, characterId: sarnivax.id, requestedBy: "dm", kind: "skill_check", detail, dc: 12, visibility: "public", result: { expression: "1d20", total, dice: [total], modifier: 0 } });
  const hp = (sheet, currentHp) => patchSheet(sheet.id, { currentHp });
  const sound = (bed) => setAmbience(campaignId, { bed, music: null, held: [], updatedAt: "" });
  const move = (name, words) => call("move_party", { name, layoutDescription: words });
  const refused = call("grant_item", { characterId: "nobody-at-this-table", item: "Brass Key", tags: [], qty: 1, reason: "Handed over" });
  const recorded = [
    ["a wound and a roll", () => (hp(sarnivax, 14), roll("perception", 15))],
    ["a wound healed, a gift refused, a fact", () => (hp(sarnivax, 19), fact("Isk", "Isk saw the second lamp lit a week ago."), roll("insight", 9)), [refused]],
    ["a step of the plan, a walk", () => (setStoryArc(campaignId, arcAt(1, 0)), roll("survival", 17)), [move("The Flats East of the Lamp", "Cracked glass to the horizon, one cairn, and a line of old posts leading east.")]],
    ["the camp, a slot spent", () => (sound("campfire"), hp(ode, 20))],
    ["talk", () => {}],
    ["a front moves, a fact", () => (setStoryArc(campaignId, arcAt(1, 1)), fact("Wren", "Wren will not go under the ground."), hp(sarnivax, 22))],
    ["a second walk", () => (sound("ruins"), roll("athletics", 11)), [refused, move("The Foot of the Second Lamp", "A black pillar, taller than any house, with a stair cut round it and a door at its foot.")]],
    ["a step of the plan", () => (setStoryArc(campaignId, arcAt(2, 1)), roll("arcana", 18))],
    ["a roll", () => roll("investigation", 7)],
    ["into the chamber, someone met", () => (sound("dungeon"), feeling("Ibbeth", "friendly"), hp(ode, 26), roll("perception", 13)), [move("The Chamber Beneath the Lamp", "A round room of black glass, a dry basin, and four doors, three of them shut.")]],
    ["a door opened", () => roll("sleight of hand", 16)],
    ["talk again", () => {}],
  ];
  const sums = { before: 0, after: 0, whole: 0 };
  const kept = [];
  let last = null;
  for (const [what, change, calls = []] of [["the chapter opens", () => {}], ...recorded]) {
    change();
    const opened = await play(`We go on (${what}).`, calls);
    const stands = keptStateOf(campaignId);
    forgetKeptState(campaignId);
    const old = await nextTurnPrefix(campaignId, opened[0].content);
    keepState(campaignId, stands);
    const now = await nextTurnPrefix(campaignId, opened[0].content);
    keepStateBuiltAhead(campaignId);
    assert.ok(old && now, `nothing could be sent ahead after ${what}`);
    if (last) {
      // What is read again: everything from the first message that differs.
      const again = (from, to) => tokens(to.slice(to.findIndex((message, index) => message.content !== from[index]?.content)));
      const read = [again(last.old, old), again(last.now, now)];
      sums.before += read[0];
      sums.after += read[1];
      sums.whole += tokens(now.slice(1));
      kept.push(1 - read[1] / tokens(now.slice(1)));
      console.log(`  ${what}: read again ${read[0]} tokens before, ${read[1]} after, of ${tokens(now.slice(1))} behind the rules`);
    }
    last = { old, now };
  }
  kept.sort((a, b) => a - b);
  console.log(`  12 turns together: ${sums.before} tokens read again before, ${sums.after} after; the middle turn kept ${Math.round(kept[6] * 100)}% of what stands behind the rules`);
  // Replayed over the campaign's 237 captured prompts the same rule reads a
  // quarter to a third of what was read. The floor leaves room for a longer
  // line here and there, not for a line that has the state read every turn.
  assert.ok(sums.after < sums.before * 0.35, `${sums.after} of ${sums.before} tokens are still read again`);
  assert.ok(kept[6] > 0.85, `the middle turn kept ${Math.round(kept[6] * 100)}% of what was read`);
});

model.close();
world.close();
console.log(`PASS: ${passed} checks: the state is read once, and what changed is told.`);
