// Sweep, modelio (1): every tool definition a model is handed, in every
// profile and at every door, against the strictest readers, and the token
// budgets each window profile keeps.
//
// A generator, not a list: the rows are the sets the turn's own builders
// return (scripts/lib/sweep-modelio-tools.mjs toolUniverse), so a tool or an
// argument added next month is linted the day it lands.
//
//   A. Schema lint (lintTool): arrays have items, objects have properties,
//      every node a type, no empty or mistyped enum, required inside
//      properties, defaults of the node's type, sane bounds, legal names.
//      0.32.0 shipped heal.targets with no items and llama.cpp's gpt-oss
//      template failed every call that carried the tools (#861).
//   B. Reader limits: a function description within OpenAI's 1,024
//      characters, a set within its 128 tools, an MCP schema within the
//      65,536 bytes the Codex adapter raises its cap to, an MCP description
//      within the 2,048 characters Claude Code keeps, and no JSON Schema
//      keyword outside the ones already reviewed (a new keyword fails here
//      until someone has checked it against the strict readers).
//   C. Budgets: the trimmed set on a 48K window and the full set on a 64K
//      one with every optional family switched on (scripts/test-prompt-window.mjs
//      measures a default table), and the compact set at the narration and
//      combat floors (src/lib/story-window.ts) over
//      a matrix of tables: the first call of a turn offers the richest
//      compact set, with room to spare for one more argument.
import assert from "node:assert/strict";

process.env.OPENAI_COMPAT_CONTEXT = "16384";
process.env.DM_THINKING = "0";

const { openWorld, dice, clearDice, diceLog, hasPack } = await import("./lib/enforce-world.mjs");
const { suite } = await import("./lib/enforce-harness.mjs");
const { call, fakeModel, reply } = await import("./lib/enforce-narrator.mjs");
const { toolUniverse, lintTool, keywordCensus, toolShape, everythingOn } = await import("./lib/sweep-modelio-tools.mjs");

const { test, gap, finish } = suite("test-enforce-sweep-modelio-schema");

// What fails today, keyed by row id. A row with an entry runs through gap()
// and fails the suite the day it starts holding; a row without one runs
// through test().
const KNOWN = {};

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
world.addHero({ class: "fighter", level: 3 });
const universe = await toolUniverse(world);

// ---- A. schema lint ---------------------------------------------------------

// One row per issue, whatever the number of sets that carry the tool: the
// chat door's rows are keyed by code and path, the workbench's by code (its
// open objects are one decision, not eight).
const lintRows = new Map();
let linted = 0;
for (const set of [...universe.sets, ...universe.mcp]) {
  const workbench = set.id === "mcp/workbench";
  for (const tool of set.tools) {
    linted += 1;
    for (const issue of lintTool(tool)) {
      const id = workbench ? `lint:mcp-workbench:${issue.code}` : `lint:chat:${issue.code}:${issue.path}`;
      const row = lintRows.get(id) ?? { id, sets: new Set(), says: new Set() };
      row.sets.add(set.id);
      row.says.add(`${issue.path}: ${issue.say}`);
      lintRows.set(id, row);
    }
  }
}

await test(`the walk covers the whole catalogue (${universe.byName.size} tools, ${linted} definitions over ${universe.sets.length + universe.mcp.length} sets)`, () => {
  assert.ok(universe.byName.size >= 90, `only ${universe.byName.size} tools were found`);
  for (const set of [...universe.sets, ...universe.mcp]) {
    assert.ok(set.tools.length > 0, `${set.id} is empty`);
  }
});

for (const row of lintRows.values()) {
  const say = `${[...row.says].join(" | ")} (in ${[...row.sets].join(", ")})`;
  if (KNOWN[row.id]) {
    await gap(row.id, KNOWN[row.id], () => assert.fail(say));
  } else {
    await test(row.id, () => assert.fail(`a schema shape a strict reader refuses, with no entry in KNOWN: ${say}`));
  }
}
// A known lint row that no longer appears has closed: gap() says so.
for (const id of Object.keys(KNOWN).filter((key) => key.startsWith("lint:") && !lintRows.has(key))) {
  await gap(id, KNOWN[id], () => {});
}

await test("every tool in every set lints clean but for the rows above", () => {
  assert.ok(linted > 400, `${linted} definitions linted`);
});

// ---- B. reader limits -------------------------------------------------------

const OPENAI_DESCRIPTION_MAX = 1_024;
const OPENAI_TOOLS_MAX = 128;
const CODEX_SCHEMA_MAX_BYTES = 65_536;
const CLAUDE_MCP_DESCRIPTION_MAX = 2_048;
// The keywords reviewed against the strict readers. A keyword outside the
// list (oneOf, $ref, pattern, format, const, nullable, default) fails until
// it is checked and added: the gpt-oss template branches on oneOf, default
// and nullable, and a provider that validates its body refuses a key it does
// not know.
const KEYWORDS = {
  chat: ["type", "properties", "required", "description", "enum", "items", "additionalProperties", "minimum", "maximum", "minItems", "maxItems"],
  mcp: ["type", "properties", "required", "description", "enum", "items", "additionalProperties", "minimum", "maximum", "minItems", "maxItems", "maxLength"],
};

async function row(id, fn) {
  if (KNOWN[id]) await gap(id, KNOWN[id], fn);
  else await test(id, fn);
}

let limitRows = 0;
for (const set of universe.sets) {
  limitRows += 1;
  await row(`limit:chat:count-128:${set.id}`, () => {
    const names = set.tools.map((tool) => tool.function.name);
    assert.ok(names.length <= OPENAI_TOOLS_MAX, `${set.id} offers ${names.length} tools, over the ${OPENAI_TOOLS_MAX} one request takes`);
  });
  if (set.id !== "full/waiting") {
    limitRows += 1;
    await row(`limit:chat:unique-names:${set.id}`, () => {
      const names = set.tools.map((tool) => tool.function.name);
      const repeated = names.filter((name, index) => names.indexOf(name) !== index);
      assert.deepEqual(repeated, [], `${set.id} offers a name twice`);
    });
  }
  limitRows += 1;
  await row(`limit:chat:keywords:${set.id}`, () => {
    const strange = [...keywordCensus(set.tools).keys()].filter((key) => !KEYWORDS.chat.includes(key));
    assert.deepEqual(strange, [], `${set.id} uses JSON Schema keywords nobody has checked against the strict readers`);
  });
  for (const tool of set.tools) {
    const { name, description } = toolShape(tool);
    const id = `limit:chat:description-1024:${set.id}:${name}`;
    if ((description ?? "").length <= OPENAI_DESCRIPTION_MAX && !KNOWN[id]) {
      continue;
    }
    limitRows += 1;
    await row(id, () => {
      assert.ok((description ?? "").length <= OPENAI_DESCRIPTION_MAX, `${name}'s description is ${description.length} characters in ${set.id}, over ${OPENAI_DESCRIPTION_MAX}`);
    });
  }
}
await test("every function description in the full and trimmed sets is within 1,024 characters", () => {
  const over = universe.sets
    .filter((set) => !set.id.startsWith("compact/"))
    .flatMap((set) => set.tools.map(toolShape).filter((tool) => (tool.description ?? "").length > OPENAI_DESCRIPTION_MAX).map((tool) => `${set.id}:${tool.name} ${tool.description.length}`));
  assert.deepEqual(over, []);
});
for (const set of universe.mcp) {
  limitRows += 1;
  await row(`limit:mcp:schema-bytes:${set.id}`, () => {
    const over = set.tools.map((tool) => [tool.name, Buffer.byteLength(JSON.stringify(tool.inputSchema))]).filter(([, bytes]) => bytes > CODEX_SCHEMA_MAX_BYTES);
    assert.deepEqual(over, [], `${set.id}: an input schema past the ${CODEX_SCHEMA_MAX_BYTES} bytes the Codex adapter allows (src/lib/harness/adapters/codex.ts)`);
  });
  limitRows += 1;
  await row(`limit:mcp:description-2048:${set.id}`, () => {
    const over = set.tools.filter((tool) => tool.description.length > CLAUDE_MCP_DESCRIPTION_MAX).map((tool) => `${tool.name} ${tool.description.length}`);
    assert.deepEqual(over, [], `${set.id}: a description Claude Code cuts at ${CLAUDE_MCP_DESCRIPTION_MAX} characters`);
  });
  limitRows += 1;
  await row(`limit:mcp:keywords:${set.id}`, () => {
    const strange = [...keywordCensus(set.tools).keys()].filter((key) => !KEYWORDS.mcp.includes(key));
    assert.deepEqual(strange, [], `${set.id} uses JSON Schema keywords nobody has checked`);
  });
  limitRows += 1;
  await row(`limit:mcp:root-object:${set.id}`, () => {
    const wrong = set.tools.filter((tool) => tool.inputSchema?.type !== "object" || typeof tool.inputSchema.properties !== "object").map((tool) => tool.name);
    assert.deepEqual(wrong, [], `${set.id}: an inputSchema that is not an object with properties`);
  });
}

// ---- C. budgets -------------------------------------------------------------

const { estimateTokens } = await import("../src/lib/dm/context-budget.ts");
const { MIN_LEAN_ROOM_TOKENS, MIN_STORY_ROOM_TOKENS } = await import("../src/lib/dm/model-tuning-logic.ts");
const turnModule = await import("../src/lib/dm/turn-tools.ts");
const { requestTokens } = await import("../src/lib/dm/request-fit.ts");
const { getDmTurn, getLatestDmTurnId } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");

// Every row the 2026-11-09 repair closed runs as a test. The compact rows
// measure each table at the window src/lib/story-window.ts promises for it.
const BUDGET_KNOWN = {};

const cost = (tools) => estimateTokens(JSON.stringify(tools));
const larger = (campaign, image, lean) => Math.max(cost(turnModule.dmTurnTools(campaign, false, image, lean)), cost(turnModule.dmTurnTools(campaign, true, image, lean)));
const budgetLines = [];

async function budgetRow(id, fn) {
  if (BUDGET_KNOWN[id]) await gap(id, BUDGET_KNOWN[id], fn);
  else await test(id, fn);
}

{
  const plain = world.campaign();
  const every = everythingOn(plain);
  // A table that switched pop scares on: the server makes its scares from a
  // picture and a startling sting, so it is offered what any other table is
  // and the guard holds there too (issue 1343).
  const scary = { ...every, settings: { ...every.settings, imageGenerationEnabled: true, popScares: true } };
  // The busiest table with the GM's secrets, clues and clocks on (src/lib/
  // dm/story-tool.ts): read_card answers "clues" and "clocks" and
  // story_mark is offered, both only where the table has any, so the row
  // gives the table some before it is measured.
  const storyPrep = async () => {
    const { insertStoryClue } = await import("../src/lib/db/story-clues.ts");
    const { insertStoryClock } = await import("../src/lib/db/story-clocks.ts");
    insertStoryClue(plain.id, { revelationId: "", text: "A torn page in the reeve's ledger", target: null });
    insertStoryClock(plain.id, { name: "The ritual at the weir", segments: 6, attachKind: "threat", attachId: "", fills: "the dead rise.", pace: "day" });
  };
  // Every workshop feature at once on that table (the workshop build-out):
  // its clues and clocks (above), a hero whose homebrew feat holds feature
  // actions and whose class teaches an option pool (src/lib/srd/feature-
  // actions.ts, workshop-pools.ts), and lore found by its other names
  // (src/lib/dm/lore-keys-logic.ts). The actions and pools ride the tools a
  // table already has and lore keys pick what the lore block already holds,
  // so the row proves the whole set costs the model what story_mark does.
  const everything = async () => {
    const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
    const { insertLoreEntry } = await import("../src/lib/db/lore.ts");
    const { setLoreAliases } = await import("../src/lib/db/world-forge.ts");
    const wave = { name: "Cinder Wave", activation: "action", cost: { kind: "use" }, range: { kind: "self" }, target: { kind: "area", shape: "cone", feet: 15 }, steps: [{ kind: "save", ability: "dex", dc: { from: "cha" }, onSuccess: "half" }, { kind: "damage", dice: "3d6", type: "fire" }] };
    createHomebrew(world.owner.id, { kind: "feat", name: "Ashborn Adept", data: { desc: "Fire answers you.", prerequisite: "", uses: { count: 2, recharge: "short", action: "bonus", effect: { kind: "none" } }, actions: [wave] } });
    createHomebrew(world.owner.id, { kind: "option_pool", name: "Ember Secrets", data: { desc: "Secrets of the ash.", noun: "Secret", options: [{ id: "ash-sight", name: "Ash Sight", d: "You see through smoke.", actions: [{ ...wave, name: "Ash Gout" }] }] } });
    world.addHero({ class: "warlock", level: 5, feats: ["Ashborn Adept"], features: [{ name: "Secret: Ash Sight", source: "Ember Secrets", description: "You see through smoke." }] });
    const lore = insertLoreEntry({ campaignId: plain.id, category: "other", title: "The weir", body: "Where the ritual waits.", tags: [] });
    setLoreAliases(plain.id, lore.id, ["the old dam", "Millbrook weir"]);
  };
  // And with ranked factions and a god (src/lib/dm/faction-ranks-logic.ts):
  // adjust_reputation names whose favour only on a table with a god, so the
  // row gives the table one before it is measured.
  const gods = async () => {
    const { insertFaction } = await import("../src/lib/db/factions.ts");
    insertFaction(plain.id, { name: "The Reed Court", ranks: [{ at: 2, name: "Friend", priceShift: -10 }, { at: 4, name: "Sworn Blade", gift: { name: "Reed signet" } }] });
    insertFaction(plain.id, { name: "The Morning Lord", kind: "deity", values: { honours: ["laid_to_rest"], abhors: ["necromancy"] }, ranks: [{ at: 2, name: "Devout", blessing: { name: "Dawn's Grace", modifiers: [{ field: "save", mode: "add", value: 1 }] } }] });
  };
  for (const [label, campaign, image, before] of [["default", plain, false], ["every-family", every, true], ["every-family-scares", scary, true], ["every-family-scares-story", scary, true, storyPrep], ["every-workshop-feature", scary, true, everything], ["every-family-scares-story-gods", scary, true, gods]]) {
    if (before) await before();
    const leanTokens = larger(campaign, image, true);
    const fullTokens = larger(campaign, image, false);
    const leanSpare = 48_000 - leanTokens - MIN_LEAN_ROOM_TOKENS;
    const fullSpare = 64_000 - fullTokens - MIN_STORY_ROOM_TOKENS;
    budgetLines.push(`48K trimmed (${label}): ${leanTokens} tokens, ${leanSpare} spare; 64K full (${label}): ${fullTokens} tokens, ${fullSpare} spare`);
    await budgetRow(`budget:lean-48k:${label}`, () => {
      assert.ok(leanSpare >= 1_500, `the trimmed set is ${leanTokens} tokens at a ${label} table: ${leanSpare} spare on a 48K window, under the 1,500 the guard keeps`);
    });
    await budgetRow(`budget:full-64k:${label}`, () => {
      assert.ok(fullSpare >= 3_000, `the full set is ${fullTokens} tokens at a ${label} table: ${fullSpare} spare on a 64K window, under the 3,000 the guard keeps`);
    });
  }
  // Who did it (src/lib/dm/faction-tools.ts PLACE_NOTE): a table with a
  // faction is offered faction_note's place, state and by, paid for with the
  // two sentences of adjust_reputation the factions block already says. The
  // gods row above measured the busiest table with them on; this one holds
  // that they were on, and that the trimmed set did not grow past what the
  // sentences gave back by more than the 8 tokens the row had to spare.
  await budgetRow("budget:lean-48k:every-family-scares-story-gods-place-fields", () => {
    const tools = turnModule.dmTurnTools(scary, false, true, true);
    const note = tools.find((tool) => tool.function.name === "faction_note");
    assert.deepEqual(Object.keys(note.function.parameters.properties), ["faction", "note", "secret", "place", "state", "by"]);
    assert.deepEqual(note.function.parameters.properties.by.enum, ["party", "world"]);
    const spare = 48_000 - larger(scary, true, true) - MIN_LEAN_ROOM_TOKENS;
    budgetLines.push(`48K trimmed with faction_note's place fields on: ${spare} spare (1,508 before them)`);
    assert.ok(spare >= 1_500, `${spare} spare with the place fields on`);
  });
  // The living world (src/lib/world): a place held, a clock that changes a
  // place, news untold. It is read by code, so once the table has a faction
  // (and with it faction_note's place fields, measured above) a place that
  // changes adds no tool and no field: the busiest table costs the same with
  // a changed place as without (the GAME STATE line it adds is written only
  // for a place that changed).
  await budgetRow("budget:lean-48k:every-family-scares-story-living-world", async () => {
    const before = [larger(scary, true, true), larger(scary, true, false)];
    const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
    const { insertFaction } = await import("../src/lib/db/factions.ts");
    const { changePlace } = await import("../src/lib/world/place-changes.ts");
    const { insertStoryClock } = await import("../src/lib/db/story-clocks.ts");
    const town = upsertCurrentLocation({ campaignId: plain.id, name: "Millbrook" });
    const faction = insertFaction(plain.id, { name: "The Iron Hand", goal: "take the valley" });
    assert.ok(!("error" in changePlace(plain.id, { locationId: town.id, kind: "held", faction: faction.id, why: "the gates opened", by: "gm" })));
    insertStoryClock(plain.id, { name: "The siege", segments: 4, attachKind: "faction", attachId: faction.id, fills: "the town falls.", pace: "day", placeEffect: { place: "Millbrook", state: "razed", faction: "" } });
    assert.deepEqual([larger(scary, true, true), larger(scary, true, false)], before, "the living world added tool definitions");
  });
}

// The compact windows the docs promise (src/lib/story-window.ts,
// docs/text-backends.md): "24K (-c 24576): narration, exploration and checks
// on the compact tool set, for a party of four", and 40K for fights (-c 40960). One first call per table of
// the matrix, at the window its moment is promised.
const { MIN_NARRATION_WINDOW, MIN_COMBAT_WINDOW, windowFlag, windowLabel } = await import("../src/lib/story-window.ts");
const REPLY_FLOOR = 1_024;
// Room for one more argument with a sentence of description on a core tool.
const COMPACT_SPARE = 120;

const WIZARD = {
  class: "wizard",
  level: 5,
  abilities: { int: 16 },
  spellcasting: {
    ability: "int",
    slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } },
    prepared: ["Magic Missile", "Fireball", "Shield"],
    known: [],
    cantrips: ["Fire Bolt"],
    spellbook: ["Magic Missile", "Fireball", "Shield"],
  },
};
const FIGHTER = (level) => ({ class: "fighter", level });
const QUIET = "I look around the crossroads.";
const SWING = "I attack the goblin with my longsword.";

const TABLES = [
  // The table scripts/test-tool-profiles.mjs measures: one level 1 fighter.
  { id: "lone-fighter-1", party: [FIGHTER(1)], line: QUIET },
  { id: "lone-fighter-3", party: [FIGHTER(3)], line: QUIET },
  { id: "lone-fighter-11", party: [FIGHTER(11)], line: QUIET },
  { id: "lone-wizard-5", party: [WIZARD], line: QUIET },
  { id: "fighter-and-wizard", party: [FIGHTER(3), WIZARD], line: QUIET },
  { id: "four-heroes", party: [FIGHTER(5), WIZARD, { class: "rogue", level: 5 }, { class: "cleric", level: 5 }], line: QUIET },
  { id: "shop-words-fighter-1", party: [FIGHTER(1)], line: "I want to buy a sturdy rope and sell my old boots." },
  { id: "shop-words-fighter-3", party: [FIGHTER(3)], line: "I want to buy a sturdy rope and sell my old boots." },
  { id: "journey-words-fighter-3", party: [FIGHTER(3)], line: "We saddle the horses and travel the road north, watching for traps." },
  { id: "fight-fighter-1", party: [FIGHTER(1)], line: SWING, fight: [{ monster: "goblin", count: 1 }] },
  { id: "fight-fighter-3", party: [FIGHTER(3)], line: SWING, fight: [{ monster: "goblin", count: 2 }] },
  { id: "fight-fighter-and-wizard", party: [FIGHTER(3), WIZARD], line: SWING, fight: [{ monster: "goblin", count: 2 }] },
  { id: "fight-four-heroes", party: [FIGHTER(5), WIZARD, { class: "rogue", level: 5 }, { class: "cleric", level: 5 }], line: SWING, fight: [{ monster: "goblin", count: 4 }] },
];

const model = await fakeModel();
const names = (tools) => tools.map((tool) => tool.function.name).sort();
let budgetRows = 0;

for (const table of TABLES) {
  const window = windowFlag(table.fight ? MIN_COMBAT_WINDOW : MIN_NARRATION_WINDOW);
  const label = `${windowLabel(window).toLowerCase()}${table.fight ? "-fight" : ""}`;
  const id = `budget:compact-${label}:${table.id}`;
  budgetRows += 1;
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false } });
  const heroes = table.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  model.pointAt(tableWorld);
  if (table.fight) {
    await tableWorld.beginFight(table.fight, { heroFaces: { [heroes[0].id]: 20 } });
  }
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, table.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  const campaign = tableWorld.campaign();
  const inFight = Boolean(tableWorld.encounter());
  const intent = turn?.contextTrace?.profile?.intent ?? [];
  const richest = turnModule.compactTurnTools(campaign, inFight, false, turnModule.profileSignals(campaign, listSheets(tableWorld.campaignId), inFight), intent).tools;
  const need = first ? requestTokens(first.messages, richest) : null;
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  const offered = first ? names(first.tools) : [];
  const shed = names(richest).filter((name) => !offered.includes(name));
  budgetLines.push(
    `${label} compact ${table.id}: profile ${turn?.contextTrace?.profile?.name}, intent [${intent.join(", ")}], richest set ${richest.length} tools / ${cost(richest)} tokens, ` +
      (first ? `call ${need} tokens, ${spare} spare of ${window - REPLY_FLOOR}; offered ${offered.length}${shed.length ? `, shed ${shed.length}: ${shed.join(", ")}` : ""}` : `NO CALL SENT: ${String(turn?.error ?? "").slice(0, 160)}`),
  );
  await budgetRow(id, () => {
    assert.equal(turn?.contextTrace?.profile?.name, "compact", `${table.id}: a ${window} window plays on the compact profile`);
    assert.ok(first, `${table.id}: the turn was refused for room on a ${window} window: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.deepEqual(shed, [], `${table.id}: the first call of the turn gave up ${shed.length} of the ${richest.length} tools its compact set offers (the call needs ${need} tokens of the ${window - REPLY_FLOOR} a ${window} window leaves)`);
    assert.ok(spare >= COMPACT_SPARE, `${table.id}: the compact call is ${need} tokens, ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves; under ${COMPACT_SPARE}, the next argument on a core tool sheds tools`);
  });
}
// A prepared fight's notes in the game state (issue 1500, step 2): the
// busiest table of the matrix, every optional family on, in a fight, on the
// 48K window the trimmed set is promised. Two tables alike but for a note
// that fills the form. What the note adds to the first call of a turn is
// its own words and the one line that labels them, and it costs the call no
// tool.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
  const { applyTemplateExtras } = await import("../src/lib/dm/template-apply.ts");
  const { fightNote, fightNoteLine, TEMPLATE_NOTES_MAX } = await import("../src/lib/dm/encounter-template-logic.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const notes = "Skirmish from the treeline; never close with armoured foes; scatter when the shaman drops. ".repeat(10).slice(0, TEMPLATE_NOTES_MAX);
  const line = fightNoteLine(fightNote(notes));
  const measure = async (prepared) => {
    const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
    const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
    model.pointAt(tableWorld);
    await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
    if (prepared) {
      // The plan laid on the fight as a GM's Deploy and
      // run_prepared_encounter lay it, which is where the note is copied.
      const template = insertEncounterTemplate({
        campaignId: tableWorld.campaignId,
        name: "The treeline",
        enemies: busiest.fight,
        battlefield: "",
        map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
        notes,
        extras: {},
        createdByUserId: tableWorld.owner.id,
      });
      applyTemplateExtras(tableWorld.campaign(), tableWorld.owner.id, template);
    }
    model.script([reply({ text: "The moment holds. What do you do?" })]);
    await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
    const first = model.requests.find((body) => Array.isArray(body.tools));
    const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
    const measured = {
      profile: turn?.contextTrace?.profile?.name,
      error: String(turn?.error ?? "").slice(0, 200),
      need: first ? requestTokens(first.messages, first.tools) : null,
      offered: first ? names(first.tools) : [],
      carries: first ? JSON.stringify(first.messages).includes(JSON.stringify(line).slice(1, -1)) : false,
      // The same call with the note's line taken out: what the note costs is
      // read off one table. Two tables' fights differ by chance (the board
      // generated, who rolled what for initiative), which moved the count
      // between them by up to 25 tokens and failed this row one run in five.
      needWithoutNote: first ? requestTokens(JSON.parse(JSON.stringify(first.messages).split(JSON.stringify(line).slice(1, -1)).join("")), first.tools) : null,
    };
    tableWorld.close();
    return measured;
  };
  const plain = await measure(false);
  const noted = await measure(true);
  const added = noted.need === null || noted.needWithoutNote === null ? null : noted.need - noted.needWithoutNote;
  const spare = noted.need === null ? null : window - REPLY_FLOOR - noted.need;
  budgetLines.push(
    `48K trimmed, four heroes in a prepared fight with ${notes.length} characters of notes: call ${noted.need} tokens (${plain.need} without the notes, ${added} added; the line itself is ${estimateTokens(line)}), ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:prepared-fight-notes", () => {
    assert.equal(plain.profile, "lean", `a ${window} window plays on the trimmed profile: ${plain.error}`);
    assert.equal(noted.profile, "lean", `a ${window} window plays on the trimmed profile: ${noted.error}`);
    assert.ok(plain.need !== null && noted.need !== null, `a turn was refused for room: ${plain.error} ${noted.error}`);
    assert.equal(plain.carries, false, "a fight nobody prepared carries no notes");
    assert.equal(noted.carries, true, "the prepared fight's notes are in the first call of the turn");
    assert.deepEqual(noted.offered, plain.offered, "the notes cost the call a tool");
    assert.ok(added <= estimateTokens(line) + 16, `the notes added ${added} tokens to the call; the line itself is ${estimateTokens(line)}`);
    assert.ok(spare >= 1_500, `with the notes the call is ${noted.need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// A prepared fight names its leader (issue 1501, ruling 3): the same busiest
// table, its four goblins laid from a plan that names one of them. The mark
// is the engine's own: a column on the enemy that morale, the rally and the
// wits read. The storyteller is told nothing of it and has no tool or field
// for it, so the call costs what the same fight costs unprepared.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
  const { applyTemplateExtras } = await import("../src/lib/dm/template-apply.ts");
  const { listEnemies } = await import("../src/lib/db/encounters.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  applyTemplateExtras(
    tableWorld.campaign(),
    tableWorld.owner.id,
    insertEncounterTemplate({
      campaignId: tableWorld.campaignId,
      name: "The treeline",
      enemies: busiest.fight,
      battlefield: "",
      map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
      notes: "",
      extras: { leader: { slot: 1 } },
      createdByUserId: tableWorld.owner.id,
    }),
  );
  const named = listEnemies(tableWorld.encounter().id).filter((enemy) => enemy.leads);
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  tableWorld.close();
  const sent = first ? JSON.stringify(first.messages) : "";
  // The mark itself, as a row or a view would carry it. (The words "leader"
  // and "leads" are in every call already: the party has a lead.)
  const said = ['leads\\":', "names it the leader", "prepared fight names"].filter((words) => sent.includes(words));
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /leader|leads/i.test(name)) : [];
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  budgetLines.push(
    `48K trimmed, four heroes in a prepared fight that names one of its four goblins the leader: call ${need} tokens, 0 of them for the leader, ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:prepared-fight-leader", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.equal(named.length, 1, "the plan's leader is marked on this table");
    assert.deepEqual(said, [], "the storyteller's call says nothing of who leads");
    assert.deepEqual(fields, [], "a named leader is no tool and no field of one");
    assert.ok(spare >= 1_500, `the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// The author's leader and nerve answers (issue 1500, step 4: "The model never
// sees them"): the same busiest table, its four goblins laid from a plan
// that names a leader and gives all three answers, the leader's own block
// giving three more. They are the engine's: a column on the fight and a field
// on the enemy's block that morale, the rally, the wits and the opening board
// read. The storyteller is told nothing and has no tool or field for them,
// so the call costs what the same fight costs with nothing said.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
  const { applyTemplateExtras } = await import("../src/lib/dm/template-apply.ts");
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const { getEncounterLeadWays, listEnemies } = await import("../src/lib/db/encounters.ts");
  const { sideLeadWays } = await import("../src/lib/dm/lead-ways.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  applyTemplateExtras(
    tableWorld.campaign(),
    tableWorld.owner.id,
    insertEncounterTemplate({
      campaignId: tableWorld.campaignId,
      name: "The treeline",
      enemies: busiest.fight,
      battlefield: "",
      map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
      notes: "",
      extras: { leader: { slot: 1 }, leadWays: { shows: "found", falls: "next" } },
      createdByUserId: tableWorld.owner.id,
    }),
  );
  // The leader's own block answers too, as a Workshop creature's copy would.
  const [leader] = listEnemies(tableWorld.encounter().id).filter((enemy) => enemy.leads);
  if (leader) {
    getDatabase()
      .prepare("UPDATE encounter_enemies SET stat_json = ? WHERE id = ?")
      .run(JSON.stringify({ ...leader.stats, leadWays: { shows: "plain", stands: "front", falls: "hold" } }), leader.id);
  }
  const answers = sideLeadWays(tableWorld.encounter(), listEnemies(tableWorld.encounter().id));
  const stored = getEncounterLeadWays(tableWorld.encounter().id);
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  tableWorld.close();
  const sent = first ? JSON.stringify(first.messages) : "";
  // The answers as a row, a block or a view would carry them, and as the
  // Workshop words them. (Whole labels: "fight on" alone is in every call.)
  const said = ["leadWays", "lead_ways", 'shows\\":', 'stands\\":', 'falls\\":', "Plain to see", "has to find it", "next one takes over", "They fight on"].filter((words) => sent.includes(words));
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /leadWays|lead_ways|^shows$|^stands$|^falls$/i.test(name)) : [];
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  budgetLines.push(
    `48K trimmed, four heroes in a prepared fight whose plan and whose leader both say how the side is led: call ${need} tokens, 0 of them for the answers, ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:author-leader-nerve", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.deepEqual(stored, { shows: "found", falls: "next" }, "the plan's answers are on this table's fight");
    assert.deepEqual(answers, { shows: "found", stands: "front", falls: "next" }, "and the engine reads the plan's first, then the leader's own");
    assert.deepEqual(said, [], "the storyteller's call says nothing of how the side is led");
    assert.deepEqual(fields, [], "the answers are no tool and no field of one");
    assert.ok(spare >= 1_500, `the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// The same answers on a faction's page (issue 1500, step 4's faction and
// culture pickers): the busiest table in a prepared fight that names a
// faction which says all three and nothing of how it fights. The engine reads
// them off the fight's row; the call carries no word of them and no tool and
// no field for them. (The faction's name is in the call as any faction of
// the table is, named or not by a fight.)
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
  const { applyTemplateExtras } = await import("../src/lib/dm/template-apply.ts");
  const { createWorldEntity } = await import("../src/lib/db/world-forge.ts");
  const { listEnemies } = await import("../src/lib/db/encounters.ts");
  const { sideLeadWays } = await import("../src/lib/dm/lead-ways.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  const faction = createWorldEntity(tableWorld.campaignId, { typeId: "t_faction", name: "The Sworn Company of the Ashen Ford", tagline: "They hold the crossing.", leadWays: { shows: "found", stands: "front", falls: "next" } });
  applyTemplateExtras(
    tableWorld.campaign(),
    tableWorld.owner.id,
    insertEncounterTemplate({
      campaignId: tableWorld.campaignId,
      name: "The ford",
      enemies: busiest.fight,
      battlefield: "",
      map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
      notes: "",
      extras: { source: faction.entity?.ref },
      createdByUserId: tableWorld.owner.id,
    }),
  );
  const answers = sideLeadWays(tableWorld.encounter(), listEnemies(tableWorld.encounter().id));
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  tableWorld.close();
  const sent = first ? JSON.stringify(first.messages) : "";
  const said = ["leadWays", "lead_ways", "prepared_source", 'shows\\":', 'stands\\":', 'falls\\":', "Plain to see", "has to find it", "next one takes over", "They fight on"].filter((words) => sent.includes(words));
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /leadWays|lead_ways|^shows$|^stands$|^falls$/i.test(name)) : [];
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  budgetLines.push(
    `48K trimmed, four heroes in a prepared fight that names a faction which says how its sides are led: call ${need} tokens, 0 of them for the answers, ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:faction-leader-nerve", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.deepEqual(answers, { shows: "found", stands: "front", falls: "next" }, "the engine reads the faction's answers on this table's fight");
    assert.deepEqual(said, [], "the storyteller's call says nothing of how the side is led");
    assert.deepEqual(fields, [], "the answers are no tool and no field of one");
    assert.ok(spare >= 1_500, `the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}

// A fighting style from above (the factions design, step 1: "Fighting style
// is inherited, and a group's own always wins"): the busiest table in a
// prepared fight that names a vassal with no word of its own, which serves,
// by a hidden tie, an overlord that says how it fights at full length and
// how its sides are led. The server walks the chain when the fight begins;
// the call carries the one line a fight's faction already had (the
// faction-in-a-fight row above), under the vassal's name, and no tool, no
// field and no other word for where it came from. What the line costs is
// read off this call, with and without it.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
  const { applyTemplateExtras } = await import("../src/lib/dm/template-apply.ts");
  const { createWorldEntity, getWorldDoc, saveWorldDoc } = await import("../src/lib/db/world-forge.ts");
  const { readLink } = await import("../src/lib/worldforge/model.ts");
  const { sourceTacticsLine } = await import("../src/lib/dm/fight-prep-logic.ts");
  const { COMPANY_TACTICS_MAX } = await import("../src/lib/worldforge/company.ts");
  const { listEnemies } = await import("../src/lib/db/encounters.ts");
  const { sideLeadWays } = await import("../src/lib/dm/lead-ways.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const name = "The Sworn Company of the Ashen Ford and its Outriders of the Far Bank".slice(0, 80).trimEnd();
  const tactics = `${"Hold the ford behind shields while the slingers work the far bank, and break for the boats ".repeat(3)}`.slice(0, COMPANY_TACTICS_MAX - 1).trimEnd().concat(".");
  const line = sourceTacticsLine({ name, tactics });
  const inJson = JSON.stringify(line).slice(1, -1);
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  const vassal = createWorldEntity(tableWorld.campaignId, { typeId: "t_faction", name, tagline: "They hold the crossing." });
  const lord = createWorldEntity(tableWorld.campaignId, { typeId: "t_faction", name: "The River Crown", tagline: "It rules the river.", tactics, leadWays: { shows: "found", stands: "front", falls: "next" } });
  const doc = getWorldDoc(tableWorld.campaignId);
  saveWorldDoc(tableWorld.campaignId, { ...doc, links: [...doc.links, readLink({ id: "l_serves", from: vassal.entity?.ref, to: lord.entity?.ref, label: "serves", veracity: "hidden" })] });
  applyTemplateExtras(
    tableWorld.campaign(),
    tableWorld.owner.id,
    insertEncounterTemplate({
      campaignId: tableWorld.campaignId,
      name: "The ford",
      enemies: busiest.fight,
      battlefield: "",
      map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
      notes: "",
      extras: { source: vassal.entity?.ref },
      createdByUserId: tableWorld.owner.id,
    }),
  );
  const answers = sideLeadWays(tableWorld.encounter(), listEnemies(tableWorld.encounter().id));
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  tableWorld.close();
  const sent = first ? JSON.stringify(first.messages) : "";
  const carries = sent.includes(inJson);
  const rest = sent.split(inJson).join("");
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const added = need !== null && carries ? need - requestTokens(JSON.parse(rest), first.tools) : null;
  const said = estimateTokens(line);
  // A tie as a row, a view or a card would carry it, and the engine's words for it.
  const told = ["serves", "servesFirst", "serves_first", "member of", "prepared_source", "groupTies", 'first\\":'].filter((words) => rest.includes(words));
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((field) => /serves|memberOf|member_of|overlord|inherit|groupTie/i.test(field)) : [];
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  budgetLines.push(
    `48K trimmed, four heroes in a prepared fight that names a vassal whose overlord says how they fight at full length (${tactics.length} characters, a name of ${name.length}): call ${need} tokens (${added} of them the one line, itself ${said}, the same a faction's own text costs; 0 for the tie), ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:inherited-fighting-style", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(vassal.entity && lord.entity, "the groups were not made");
    assert.equal(carries, true, "how the overlord fights is in the first call of the turn, under the vassal's name");
    assert.equal(rest.includes("slingers work the far bank"), false, "it is said once, in its own line");
    assert.deepEqual(answers, { shows: "found", stands: "front", falls: "next" }, "the engine reads the overlord's answers on this table's fight");
    assert.deepEqual(told, [], "the call says something of the tie");
    assert.deepEqual(fields, [], "the tie is no tool and no field of one");
    assert.ok(added !== null && added > 0 && added <= said + 16, `the line added ${added} tokens to the call; the line itself is ${said}`);
    assert.ok(spare >= 1_500, `with the line the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}

// A full shelf of factions (the factions design, step 4; ruled in the dev
// chat, 2026-12-29: "the AI gets full details only for the groups that
// matter in the scene", and "Wherever the storyteller is told a group's
// power, it is told the reach with it"): the busiest table in a fight, on a
// campaign with fourteen factions, each with a blurb, a goal and a reach,
// one of them named in the last line of play. The block lists twelve, as it
// always has: the one that matters whole, the other eleven by name,
// standing and power alone. Both numbers are read off this one call: as it
// was sent, and with the block it would have carried before this step put
// back in its place (every line whole, and no reach).
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { insertFaction, listFactions } = await import("../src/lib/db/factions.ts");
  const { factionAttention, factionsBlockFor } = await import("../src/lib/dm/faction-attention.ts");
  const { FACTION_REACHES, renderFactionsForPrompt } = await import("../src/lib/dm/faction-logic.ts");
  const { getParty } = await import("../src/lib/db/party.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  const SHELF = 14;
  const blurb = (index) => `The ${index + 1}th company of the coast keeps its own ledgers, its own oaths and its own quarrels, and has outlived three charters, two fires and a plague by trusting nobody from outside its walls.`;
  const goal = (index) => `Buy the harbour court before the spring assize, ruin house ${index + 1} quietly, and have a friend on the bench when the charter is read.`;
  for (let index = 0; index < SHELF; index += 1) {
    insertFaction(tableWorld.campaignId, { name: `The Ledger Company ${String.fromCharCode(65 + index)}`, blurb: blurb(index), goal: goal(index), power: (index % 5) + 1, reach: FACTION_REACHES[index % FACTION_REACHES.length] });
  }
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  tableWorld.say("dm", "A runner in the colours of The Ledger Company C watches the fight from the wall.");
  const after = factionsBlockFor(tableWorld.campaignId);
  const { named, settle } = factionAttention(tableWorld.campaignId);
  const party = getParty(tableWorld.campaignId);
  const unsized = listFactions(tableWorld.campaignId).map((faction) => ({ ...faction, reach: "" }));
  const before = renderFactionsForPrompt(unsized, party.reputation, true, { named, settle }, { favour: party.favour, patrons: party.patrons, characters: [] });
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  tableWorld.close();
  const inJson = (text) => JSON.stringify(text).slice(1, -1);
  const sent = first ? JSON.stringify(first.messages) : "";
  const carries = sent.split(inJson(after)).length === 2;
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const was = need !== null && carries ? requestTokens(JSON.parse(sent.split(inJson(after)).join(inJson(before))), first.tools) : null;
  const listed = (block) => block.split("\n").filter((line) => line.startsWith("- "));
  const whole = listed(after).filter((line) => line.includes("GOAL (GM-only)"));
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((field) => /reach|preset|scene_faction/i.test(field)) : [];
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  budgetLines.push(
    `48K trimmed, four heroes in a fight on a campaign with ${SHELF} factions, each with a blurb (${blurb(0).length} characters), a goal (${goal(0).length}) and a reach, one named in the last line: call ${need} tokens; the same call with every listed faction's whole line and no reach, as before this step, ${was} (${was === null || need === null ? "?" : was - need} fewer now; the block itself ${estimateTokens(before)} then, ${estimateTokens(after)} now), ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:full-shelf-of-factions", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.equal(carries, true, "the factions block is in the first call of the turn, once");
    assert.equal(listed(before).length, 12, "twelve were listed before");
    assert.equal(listed(after).length, 12, "and twelve are listed now: no more lines than before");
    assert.deepEqual(whole.map((line) => line.slice(2).split(" (")[0]), ["The Ledger Company C"], "the one group in the scene keeps its whole line");
    assert.match(whole[0], /\| power 3\/5 in a region$/, "with its reach after its power");
    assert.ok(listed(after).filter((line) => !line.includes("GOAL")).every((line) => / \| power \d\/5 (in|across) [a-z ]+$/.test(line)), "the rest say who they are to the party and how strong");
    assert.deepEqual(fields, [], "reach is no tool and no field of one");
    assert.ok(was !== null && need < was, `the call is ${need} tokens; before this step it was ${was}`);
    assert.ok(estimateTokens(after) < estimateTokens(before), "the block itself is smaller");
    assert.ok(spare >= 1_500, `the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}

// Mixed kit and the prize (issue 1500, part 3): the busiest table against
// four copies of a Workshop creature armed from its author's list. The kit is
// the engine's own: the storyteller gets no tool, no field and no word for
// it, and reads only what it always read, the creatures' names, which now end
// in the weapon each one shows ("Ash Raider 3, quarterstaff"). The list here
// is of the table's longest melee names, so this is the most the names cost.
// The same creature with nothing in its hands to swap fields unarmed, which
// shows a block with no weapon costs nothing. What the names cost is read off
// the armed table itself, the same call with the weapons taken out of the
// names: two tables' fights differ by chance (their maps, their dice), which
// is more than the names weigh (the engine-morale row below reads its words
// the same way).
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { createHomebrewMonster } = await import("../src/lib/bestiary/homebrew-monsters.ts");
  const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");
  const { listEnemies } = await import("../src/lib/db/encounters.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tactics = "Armed with what came to hand: quarterstaffs, greatclubs, morningstars, and one greatsword.";
  const blade = { name: "Scimitar", toHit: 4, damage: "1d6+2", type: "slashing", mode: "melee", reach: 5 };
  const teeth = { name: "Bite", toHit: 4, damage: "1d6+2", type: "piercing", mode: "melee", reach: 5 };
  const measure = async (attack) => {
    const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
    const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
    const base = draftFromCr("Ash Raider", 0.25);
    createHomebrewMonster(tableWorld.owner.id, { ...base, stats: { ...base.stats, attacks: [attack], tactics } }, "");
    model.pointAt(tableWorld);
    await tableWorld.beginFight([{ monster: "Ash Raider", count: 4 }], { heroFaces: { [heroes[0].id]: 20 } });
    const fielded = listEnemies(tableWorld.encounter().id);
    model.script([reply({ text: "The moment holds. What do you do?" })]);
    await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
    const first = model.requests.find((body) => Array.isArray(body.tools));
    const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
    tableWorld.close();
    const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /kit|prize/i.test(name)) : [];
    const sent = first ? JSON.stringify(first.messages) : "";
    // Longest first, so no weapon's name is cut out of a longer one's.
    const suffixes = [...new Set(fielded.map((enemy) => enemy.displayName.replace(/^Ash Raider \d+/, "")).filter(Boolean))].sort((a, b) => b.length - a.length);
    return {
      armed: fielded.filter((enemy) => enemy.stats.kit).length,
      prizes: fielded.filter((enemy) => enemy.stats.kit?.prize).length,
      suffix: fielded.reduce((sum, enemy) => sum + estimateTokens(enemy.displayName.replace(/^Ash Raider \d+/, "")), 0),
      sent,
      needUnnamed: first ? requestTokens(JSON.parse(suffixes.reduce((text, suffix) => text.split(JSON.stringify(suffix).slice(1, -1)).join(""), sent)), first.tools) : null,
      fields,
      offered: first ? first.tools.map((tool) => tool.function.name) : [],
      need: first ? requestTokens(first.messages, first.tools) : null,
      profile: turn?.contextTrace?.profile?.name,
      error: String(turn?.error ?? "").slice(0, 200),
    };
  };
  const plain = await measure(teeth);
  const armed = await measure(blade);
  const added = armed.need === null || armed.needUnnamed === null ? null : armed.need - armed.needUnnamed;
  const spare = armed.need === null ? null : window - REPLY_FLOOR - armed.need;
  budgetLines.push(
    `48K trimmed, four heroes against four copies armed from their kind's kit: call ${armed.need} tokens (${added} of them the weapons in their names; ${plain.need} on another table with the same four unarmed), ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:mixed-kit-names", () => {
    assert.equal(plain.profile, "lean", `a ${window} window plays on the trimmed profile: ${plain.error}`);
    assert.equal(armed.profile, "lean", `a ${window} window plays on the trimmed profile: ${armed.error}`);
    assert.ok(plain.need !== null && armed.need !== null, `a turn was refused for room: ${plain.error} ${armed.error}`);
    assert.equal(plain.armed, 0, "a creature with nothing to swap fields as printed");
    assert.equal(armed.armed, 4, "every copy drew from the kit");
    assert.equal(armed.prizes, 1, "one copy holds the prize");
    assert.deepEqual(armed.fields, [], "the kit is no tool and no field of one");
    assert.deepEqual(armed.offered, plain.offered, "the kit cost the call a tool");
    assert.ok(!/\\"kit\\":|\\"prize\\":/.test(armed.sent), "the storyteller's call carries no kit field");
    // Each name is said a handful of times in a call (the order, the state, the board).
    assert.ok(added !== null && added > 0 && added <= armed.suffix * 8 + 16, `the names added ${added} tokens to the call; the four weapons are ${armed.suffix} said once`);
    assert.ok(spare >= 1_500, `with armed copies the call is ${armed.need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// Magic items on enemies, step 1 (issue 1500: "Placed by the author only, as
// a picked catalog item"): the same busiest table, its four goblins laid from
// a plan that places as much as a plan can mean: a +1 weapon, a weapon of
// another kind at +2, two healing potions and a wand. The items are the
// engine's: a list on each carrier's own block. The storyteller is given no
// tool and no field for them, and no word of them in its call but a magic
// weapon's own name where the block's attack is said. That cost is read off
// this one call, the same messages with the two names put back to the
// block's own (two fights rolled apart differ by more than the names weigh).
// The two lines said when something happens are weighed beside it: the
// drink, and what the fallen leave.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
  const { applyTemplateExtras } = await import("../src/lib/dm/template-apply.ts");
  const { listEnemies } = await import("../src/lib/db/encounters.ts");
  const { carriedLine, drinkLine } = await import("../src/lib/dm/carried-logic.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  applyTemplateExtras(
    tableWorld.campaign(),
    tableWorld.owner.id,
    insertEncounterTemplate({
      campaignId: tableWorld.campaignId,
      name: "The treeline",
      enemies: busiest.fight,
      battlefield: "",
      map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
      notes: "",
      extras: {
        overrides: [
          { slot: 0, items: [{ name: "Scimitar +1" }, { name: "Potion of Healing" }] },
          { slot: 1, items: [{ name: "Wand of Magic Missiles" }] },
          { slot: 2, items: [{ name: "Potion of Healing" }] },
          { slot: 3, items: [{ name: "Longsword +2" }] },
        ],
      },
      createdByUserId: tableWorld.owner.id,
    }),
  );
  const fielded = listEnemies(tableWorld.encounter().id);
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  tableWorld.close();
  const sent = first ? JSON.stringify(first.messages) : "";
  const carriers = fielded.filter((enemy) => enemy.stats.carried?.length);
  const inHand = fielded.flatMap((enemy) => enemy.stats.attacks.map((attack) => attack.name)).filter((name) => /\+[12]$/.test(name));
  // What only a carried thing would put in a call: the list's own name as a
  // row or a view would carry it, and the things nobody wields.
  const said = ['carried\\":', 'items\\":', "Potion of Healing", "Wand of Magic Missiles", "drinks its"].filter((words) => sent.includes(words));
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /carried|carries|potion|^items$/i.test(name)) : [];
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const needPlain = first ? requestTokens(JSON.parse(sent.split("Scimitar +1").join("Scimitar").split("Longsword +2").join("Scimitar")), first.tools) : null;
  const added = need === null || needPlain === null ? null : need - needPlain;
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  const drink = estimateTokens(drinkLine("Goblin 1", { name: "Potion of Healing" }, 7));
  const left = estimateTokens(carriedLine(carriers.map((enemy) => ({ displayName: enemy.displayName, stats: enemy.stats }))) ?? "");
  budgetLines.push(
    `48K trimmed, four heroes in a prepared fight whose plan places a +1 weapon, a +2 weapon, two healing potions and a wand on its four goblins: call ${need} tokens (${added} of them the two magic weapons' names), ${spare} spare of ${window - REPLY_FLOOR}; a drink's line is ${drink} tokens when it happens, and what all four leave is ${left} at the fight's end`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:placed-items", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.equal(carriers.length, 4, "every placed creature carries what the plan gave it");
    assert.deepEqual(inHand.sort(), ["Longsword +2", "Scimitar +1"], "the two weapons are written into their holders' attack lines");
    assert.deepEqual(said, [], "the storyteller's call says nothing of what is carried");
    assert.deepEqual(fields, [], "the items are no tool and no field of one");
    assert.ok(added !== null && added >= 0 && added <= 24, `the weapons' names added ${added} tokens to the call`);
    assert.ok(drink <= 24 && left <= 80, `the drink's line is ${drink} tokens and the fallen's ${left}`);
    assert.ok(spare >= 1_500, `the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// Magic items on enemies, step 2 (issue 1500: "Random items, rolled at spawn
// and capped by the party's level and the creature's challenge rating"): the
// same busiest table with the roll switched on and every lot a hit, which is
// the most the rule ever gives it: each of the four goblins is found with a
// thing. The lots are thrown by the rule's own door (rolled-items.ts
// fieldRolledItems) on the fight as it was begun, with their faces named,
// since the harness that begins a fight queues the heroes' dice behind the
// enemies'. A goblin's challenge rating caps what it carries at a common
// thing, so here that is a Potion of Healing each, and the call says no word
// of it: the cost is read off this one call, as nothing in it to take away.
// A rolled +N weapon would say its name where the block's attack is said, as
// a placed one does; that is weighed in the row above. The two lines said
// when something happens are weighed beside the call.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { listEnemies } = await import("../src/lib/db/encounters.ts");
  const { carriedLine, drinkLine } = await import("../src/lib/dm/carried-logic.ts");
  const { fieldRolledItems } = await import("../src/lib/dm/rolled-items.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  const was = process.env.ENEMY_ITEMS;
  process.env.ENEMY_ITEMS = "rolled";
  clearDice();
  diceLog();
  // One lot each, one chance in twenty, and each the one. A content pack has
  // more than one common thing, so there a second lot says which.
  dice(...(hasPack ? [1, 1, 1, 1, 1, 1, 1, 1] : [1, 1, 1, 1]));
  fieldRolledItems(tableWorld.campaign(), tableWorld.encounter().id, listEnemies(tableWorld.encounter().id).map((enemy) => enemy.id));
  const lots = diceLog().map((die) => die.sides);
  const unthrown = clearDice();
  process.env.ENEMY_ITEMS = was;
  const fielded = listEnemies(tableWorld.encounter().id);
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  tableWorld.close();
  const sent = first ? JSON.stringify(first.messages) : "";
  const carriers = fielded.filter((enemy) => enemy.stats.carried?.length);
  const things = carriers.flatMap((enemy) => enemy.stats.carried.map((item) => item.name));
  const said = ['carried\\":', 'items\\":', "drinks its", ...new Set(things)].filter((words) => sent.includes(words));
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /carried|carries|potion|rarity|^items$/i.test(name)) : [];
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  const drink = estimateTokens(drinkLine("Goblin 1", { name: "Potion of Healing" }, 7));
  const left = estimateTokens(carriedLine(carriers.map((enemy) => ({ displayName: enemy.displayName, stats: enemy.stats }))) ?? "");
  budgetLines.push(
    `48K trimmed, four heroes against four goblins each found with a rolled thing (${[...new Set(things)].join(", ") || "nothing"}): call ${need} tokens, none of them the things', ${spare} spare of ${window - REPLY_FLOOR}; a drink's line is ${drink} tokens when it happens, and what all four leave is ${left} at the fight's end`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:rolled-items", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    if (hasPack) {
      assert.deepEqual([lots.length, lots.filter((_, index) => index % 2 === 0), unthrown], [8, [20, 20, 20, 20], 0], "one lot for each goblin, and one to say which thing");
    } else {
      assert.deepEqual([lots, unthrown], [[20, 20, 20, 20], 0], "one lot for each goblin, and none to say which thing");
    }
    assert.equal(carriers.length, 4, "every goblin was found with a thing");
    if (hasPack) {
      assert.equal(new Set(things).size, 1, `the first common thing of the pack, for each: ${things.join(", ")}`);
    } else {
      assert.deepEqual([...new Set(things)], ["Potion of Healing"], "a goblin's challenge rating caps it at a common thing");
    }
    assert.deepEqual(said, [], "the storyteller's call says nothing of what is carried");
    assert.deepEqual(fields, [], "the items are no tool and no field of one");
    assert.ok(drink <= 24 && left <= 80, `the drink's line is ${drink} tokens and the fallen's ${left}`);
    assert.ok(spare >= 1_500, `the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// Morale in the game state (issue 1501, step 1): the same busiest table, in a
// fight where every enemy has broken, which is the most the rule ever says:
// one word on each enemy's line and the one line that tells the GM the fight
// is over to end. A fight where nobody breaks is the plain table: it carries
// neither, so the rule costs it nothing.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { listEnemies, setEnemyBroken } = await import("../src/lib/db/encounters.ts");
  const { ALL_BROKEN_LINE } = await import("../src/lib/dm/morale-logic.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const WORD = " | broken";
  const inJson = (text) => JSON.stringify(text).slice(1, -1);
  const measure = async (broken) => {
    const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
    const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
    model.pointAt(tableWorld);
    await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
    const fielded = listEnemies(tableWorld.encounter().id);
    if (broken) {
      // As the damage code marks them (src/lib/dm/morale.ts).
      for (const enemy of fielded) {
        setEnemyBroken(enemy.id, true);
      }
    }
    model.script([reply({ text: "The moment holds. What do you do?" })]);
    await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
    const first = model.requests.find((body) => Array.isArray(body.tools));
    const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
    const sent = first ? JSON.stringify(first.messages) : "";
    const measured = {
      profile: turn?.contextTrace?.profile?.name,
      error: String(turn?.error ?? "").slice(0, 200),
      need: first ? requestTokens(first.messages, first.tools) : null,
      offered: first ? names(first.tools) : [],
      enemies: fielded.length,
      words: sent.split(inJson(WORD)).length - 1,
      carriesLine: sent.includes(inJson(ALL_BROKEN_LINE)),
      // The same call with the rule's words taken out, read off one table
      // (two tables' fights differ by chance: the prepared-fight-notes row).
      needWithout: first ? requestTokens(JSON.parse(sent.split(inJson(ALL_BROKEN_LINE)).join("").split(inJson(WORD)).join("")), first.tools) : null,
    };
    tableWorld.close();
    return measured;
  };
  const plain = await measure(false);
  const routed = await measure(true);
  const added = routed.need === null || routed.needWithout === null ? null : routed.need - routed.needWithout;
  const said = estimateTokens(ALL_BROKEN_LINE) + routed.enemies * estimateTokens(WORD);
  const spare = routed.need === null ? null : window - REPLY_FLOOR - routed.need;
  budgetLines.push(
    `48K trimmed, four heroes in a fight where all ${routed.enemies} enemies have broken: call ${routed.need} tokens (${plain.need} with nobody broken, ${added} added; the words themselves are ${said}), ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:engine-morale", () => {
    assert.equal(plain.profile, "lean", `a ${window} window plays on the trimmed profile: ${plain.error}`);
    assert.equal(routed.profile, "lean", `a ${window} window plays on the trimmed profile: ${routed.error}`);
    assert.ok(plain.need !== null && routed.need !== null, `a turn was refused for room: ${plain.error} ${routed.error}`);
    assert.equal(plain.words, 0, "a fight where nobody broke says nothing of morale");
    assert.equal(plain.carriesLine, false, "a fight where nobody broke says nothing of morale");
    assert.equal(routed.words, routed.enemies, "each broken enemy's line carries the one word");
    assert.equal(routed.carriesLine, true, "with every enemy broken the state tells the GM to end the fight");
    assert.deepEqual(routed.offered, plain.offered, "morale cost the call a tool");
    assert.ok(added <= said + 16, `morale added ${added} tokens to the call; its words are ${said}`);
    assert.ok(spare >= 1_500, `with every enemy broken the call is ${routed.need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// Rally (issue 1501, step 3): the same busiest table. What every call pays is
// one more value in take_action's action list and the one word that names it
// beside enemyId; there is no tool and no field of its own. What a fight pays
// when it happens is said once each: the sentence the morale report ends on,
// naming the leader who can rally, and the rally's own result, here at its
// longest, with every other enemy of the table rolling.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { listEnemies } = await import("../src/lib/db/encounters.ts");
  const { moraleReport } = await import("../src/lib/dm/morale-logic.ts");
  const { rallyReport } = await import("../src/lib/dm/rally-logic.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  const fielded = listEnemies(tableWorld.encounter().id);
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  tableWorld.close();
  const takeAction = first?.tools.find((tool) => tool.function.name === "take_action");
  const actions = takeAction?.function.parameters.properties.action.enum ?? [];
  const beside = takeAction?.function.parameters.properties.enemyId.description ?? "";
  // The same call with the word taken out of the two places that carry it.
  const without = first
    ? first.tools.map((tool) => {
        if (tool.function.name !== "take_action") return tool;
        const copy = JSON.parse(JSON.stringify(tool));
        copy.function.parameters.properties.action.enum = actions.filter((action) => action !== "rally");
        copy.function.parameters.properties.enemyId.description = beside.replace("Escape, Wake, Search or Rally", "Escape, Wake or Search");
        return copy;
      })
    : [];
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const needWithout = first ? requestTokens(first.messages, without) : null;
  const added = need === null || needWithout === null ? null : need - needWithout;
  const [leader, ...others] = fielded.map((enemy) => enemy.displayName);
  const rolled = others.map((name, index) => ({ name, total: 10 + index, back: index % 2 === 0 }));
  const result = estimateTokens(rallyReport(leader, 5, rolled));
  const broke = others.map((name, index) => ({ name, total: index, broke: true }));
  const sentence = estimateTokens(moraleReport({ cause: "half", dc: 10 }, broke, false, leader)) - estimateTokens(moraleReport({ cause: "half", dc: 10 }, broke, false));
  const spare = need === null ? null : window - REPLY_FLOOR - need - result - sentence;
  budgetLines.push(
    `48K trimmed, four heroes in a fight, with rally in take_action: call ${need} tokens (${needWithout} without the word, ${added} added); when it happens the morale report says ${sentence} more and a rally of ${others.length} says ${result}, ${spare} spare of ${window - REPLY_FLOOR} after both`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:enemy-rally", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(takeAction, "the fight's first call offers take_action");
    assert.equal(actions.filter((action) => action === "rally").length, 1, "rally is one value in take_action's action list");
    assert.ok(beside.includes("Escape, Wake, Search or Rally"), `enemyId names the rally among an enemy's actions: ${beside}`);
    assert.ok(!names(first.tools).some((name) => /rally/i.test(name)), "rally is no tool of its own");
    assert.ok(!Object.keys(takeAction.function.parameters.properties).some((name) => /rally/i.test(name)), "rally is no field of its own");
    assert.ok(added > 0 && added <= 8, `rally added ${added} tokens to every call of a fight`);
    assert.ok(sentence > 0 && sentence <= 24, `the morale report's rally sentence is ${sentence} tokens`);
    assert.ok(spare >= 1_500, `with the rally's words the call is ${need + result + sentence} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// Wits (issue 1501, step 4): the same busiest table, with a hero already hurt
// so the enemies have one to finish. The reading is the engine's alone: the
// badge on the board, the turn the server plays, the monster's own small call
// in assisted mode. So the storyteller's call carries none of its words, no
// tool and no field for it, and costs what it cost before.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { listEnemies } = await import("../src/lib/db/encounters.ts");
  const { WITS_WORDS } = await import("../src/lib/dm/intent.ts");
  const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  // The table set and the enemies' likely marks the GM's board shows, so the
  // reading is live on it.
  const stage = async () => {
    const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
    const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
    model.pointAt(tableWorld);
    await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
    tableWorld.patch(heroes[1].id, { currentHp: 3 });
    return { tableWorld, heroes, badges: buildPlayerMapView(tableWorld.campaignId, tableWorld.owner.id)?.intents?.length ?? 0 };
  };
  // About one fight in thirty opens with every enemy out of the party's sight
  // and no mark to show, which says nothing of the call: it is laid out again.
  let staged = await stage();
  for (let again = 0; again < 5 && staged.badges === 0; again += 1) {
    staged.tableWorld.close();
    staged = await stage();
  }
  const { tableWorld, heroes, badges } = staged;
  const fielded = listEnemies(tableWorld.encounter().id);
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  tableWorld.close();
  const sent = first ? JSON.stringify(first.messages) + JSON.stringify(first.tools) : "";
  const inJson = (text) => JSON.stringify(text).slice(1, -1);
  const said = [...Object.values(WITS_WORDS), "How it fights", "Likely target"].filter((words) => sent.includes(inJson(words)));
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /wits|likely/i.test(name)) : [];
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  budgetLines.push(
    `48K trimmed, four heroes in a fight with one of them hurt and ${badges} of the ${fielded.length} enemies showing a likely mark on the board: call ${need} tokens, 0 of them for wits, ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:enemy-wits", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(badges > 0, "the board shows the enemies' likely marks, so wits were read on this table");
    assert.deepEqual(said, [], "the storyteller's call says nothing of wits");
    assert.deepEqual(fields, [], "wits are no tool and no field of one");
    assert.ok(spare >= 1_500, `the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// Leaders the party has to find (issue 1501, step 5): the same busiest table.
// The study is a player's, pressed on a Hand card and rolled by the engine,
// and the passive Perception of a rally is the engine's too: the storyteller
// is offered no tool, no field and no word for either, so its call costs what
// it cost before. What a fight pays is said once when it happens: a study's
// result, and the sentence a rally's report ends on, here at its longest with
// all four heroes catching who called.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { listEnemies } = await import("../src/lib/db/encounters.ts");
  const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
  const { studyNote, rallyNoticeNote } = await import("../src/lib/dm/leader-logic.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  const fielded = listEnemies(tableWorld.encounter().id);
  // The reading is live on this table: the party's screens either mark a
  // leader or are dealt the Study card.
  const view = activePublicEncounter(tableWorld.campaignId);
  const live = view?.leaderUnread === true || (view?.enemies ?? []).some((enemy) => enemy.leader);
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  tableWorld.close();
  const sent = first ? JSON.stringify(first.messages) + JSON.stringify(first.tools) : "";
  const said = ["studies the enemy", "leads them", "marked as the leader", "who called", "name no leader"].filter((words) => sent.toLowerCase().includes(words));
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /leader|study/i.test(name)) : [];
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const leader = fielded[0].displayName;
  const study = estimateTokens(studyNote("Hero 1", 14, { found: "leader", id: fielded[0].id, name: leader }));
  const notice = estimateTokens(rallyNoticeNote(leader, heroes.map((_, index) => `Hero ${index + 1}`)));
  const spare = need === null ? null : window - REPLY_FLOOR - need - study - notice;
  budgetLines.push(
    `48K trimmed, four heroes in a fight whose enemy the party can read for a leader: call ${need} tokens, 0 of them for the leader; when it happens a study says ${study} and a rally four heroes catch says ${notice} more, ${spare} spare of ${window - REPLY_FLOOR} after both`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:find-the-leader", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(live, "the party's screens mark a leader or deal the Study card, so the side was read on this table");
    assert.deepEqual(said, [], "the storyteller's call says nothing of finding a leader");
    assert.deepEqual(fields, [], "finding the leader is no tool and no field of one");
    assert.ok(study > 0 && study <= 48, `a study's result is ${study} tokens`);
    assert.ok(notice > 0 && notice <= 48, `the rally's notice is ${notice} tokens`);
    assert.ok(spare >= 1_500, `with both said the call is ${need + study + notice} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// Where the leader stands (issue 1501, step 5): the same busiest table with a
// captain over the enemies, so the board stood a leader behind its own as the
// fight opened. That is a trade of squares on the board and nothing else: the
// storyteller's call has no tool and no field for it, and the board it is
// sent is the one it was always sent.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { listEnemies } = await import("../src/lib/db/encounters.ts");
  const { leaderOf } = await import("../src/lib/dm/morale-logic.ts");
  const { getBattleMapForEncounter, listTokens } = await import("../src/lib/db/battle-maps.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  model.pointAt(tableWorld);
  await tableWorld.beginFight([...busiest.fight, { monster: "bandit-captain", count: 1 }], { heroFaces: { [heroes[0].id]: 20 } });
  const fielded = listEnemies(tableWorld.encounter().id);
  const leaderId = leaderOf(fielded.map((enemy) => ({ id: enemy.id, cr: enemy.cr })));
  const tokens = listTokens(getBattleMapForEncounter(tableWorld.encounter().id).id);
  const party = tokens.filter((token) => token.kind === "pc");
  const tiles = (id) => {
    const token = tokens.find((entry) => entry.refId === id);
    return Math.min(...party.map((hero) => Math.max(Math.abs(hero.x - token.x), Math.abs(hero.y - token.y))));
  };
  const behind = leaderId !== null && fielded.every((enemy) => tiles(enemy.id) <= tiles(leaderId));
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  tableWorld.close();
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /leader|stands/i.test(name)) : [];
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  budgetLines.push(
    `48K trimmed, four heroes in a fight whose ${fielded.length} enemies opened with their captain stood behind them: call ${need} tokens, 0 of them for where it stands, ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:leader-stands", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(behind, "the board stood the captain behind the ones it leads, so the rule ran on this table");
    assert.deepEqual(fields, [], "where a leader stands is no tool and no field of one");
    assert.ok(spare >= 1_500, `the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// The table's own languages (issue 1609): the same busiest table with two
// workshop languages at the longest they can be written. While neither is in
// play the call carries nothing of them; with every enemy speaking both it
// carries the one block, and no tool and no field.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
  const { languagesBlockFor } = await import("../src/lib/dm/table-languages.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const LONGEST = ["Rivermouth", "Saltmarsh"].map((word) => ({
    name: `${word} trade tongue of the old ferries`.slice(0, 40).trim(),
    speakers: "Ferry crews, toll keepers and the reed cutters who live along the lower river",
    sound: 'Soft and rolling, with long vowels: "sela" is water, "orrun" is a boat, "venn" is thank you and "tasca" is a toll.',
  }));
  const measure = async (spoken) => {
    const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
    const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
    for (const { name, speakers, sound } of LONGEST) {
      createHomebrew(tableWorld.owner.id, { kind: "language", name, data: { desc: "x".repeat(2_000), speakers, sound } });
    }
    // One of the four follows both, the case with the most to say: the block
    // also tells the GM to whisper what matters.
    getDatabase()
      .prepare("UPDATE character_sheets SET proficiencies_json = json_set(proficiencies_json, '$.languages', json(?)) WHERE id = ?")
      .run(JSON.stringify(LONGEST.map((language) => language.name)), heroes[0].id);
    model.pointAt(tableWorld);
    await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
    if (spoken) {
      getDatabase()
        .prepare("UPDATE encounter_enemies SET stat_json = json_set(stat_json, '$.languages', ?) WHERE encounter_id = ?")
        .run(LONGEST.map((language) => language.name).join(", "), tableWorld.encounter().id);
    }
    const block = languagesBlockFor(tableWorld.campaign(), { heroes: tableWorld.sheets(), text: "", npcs: [], place: "", forTable: false });
    model.script([reply({ text: "The moment holds. What do you do?" })]);
    await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
    const first = model.requests.find((body) => Array.isArray(body.tools));
    const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
    const sent = first ? JSON.stringify(first.messages) : "";
    const inJson = JSON.stringify(block).slice(1, -1);
    const measured = {
      profile: turn?.contextTrace?.profile?.name,
      error: String(turn?.error ?? "").slice(0, 200),
      need: first ? requestTokens(first.messages, first.tools) : null,
      offered: first ? names(first.tools) : [],
      block,
      carries: Boolean(block) && sent.includes(inJson),
      named: LONGEST.some((language) => sent.includes(language.speakers)),
      stable: JSON.stringify(first?.messages[0] ?? null).includes("Languages in play"),
      needWithout: first && block ? requestTokens(JSON.parse(sent.split(inJson).join("")), first.tools) : null,
    };
    tableWorld.close();
    return measured;
  };
  const plain = await measure(false);
  const spoken = await measure(true);
  const added = spoken.need === null || spoken.needWithout === null ? null : spoken.need - spoken.needWithout;
  const said = estimateTokens(spoken.block);
  const spare = spoken.need === null ? null : window - REPLY_FLOOR - spoken.need;
  budgetLines.push(
    `48K trimmed, four heroes in a fight where every enemy speaks two workshop languages at full length: call ${spoken.need} tokens (${plain.need} with neither in play, ${added} added; the words themselves are ${said}), ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:workshop-languages", () => {
    assert.equal(plain.profile, "lean", `a ${window} window plays on the trimmed profile: ${plain.error}`);
    assert.equal(spoken.profile, "lean", `a ${window} window plays on the trimmed profile: ${spoken.error}`);
    assert.ok(plain.need !== null && spoken.need !== null, `a turn was refused for room: ${plain.error} ${spoken.error}`);
    assert.equal(plain.block, "", "a language not in play writes a block");
    assert.equal(plain.named, false, "a language not in play is described in the call");
    assert.equal(spoken.carries, true, "the languages spoken here are in the first call of the turn");
    assert.equal(spoken.stable, false, "the block stands with the rules a local model keeps cached");
    assert.deepEqual(spoken.offered, plain.offered, "the languages cost the call a tool");
    assert.match(spoken.block, /only Hero 1 understands it\. Write every line spoken in it as \[/);
    assert.doesNotMatch(spoken.block, /_/, "the lines are written where they are said: the block names no tool");
    assert.ok(added <= said + 16, `the languages added ${added} tokens to the call; their words are ${said}`);
    assert.ok(spare >= 1_500, `with two languages in play the call is ${spoken.need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// Preferred weapons (issue 1500, step 3): the same busiest table, in a
// prepared fight whose notes name the attack its enemies reach for. The pick
// is the server's alone, made inside enemy_attack when the storyteller names
// no attack, and the rule writes no word anywhere. So the call carries the
// notes' own line as step 2 left it, and no tool and no field for the
// preference.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const { listEnemies } = await import("../src/lib/db/encounters.ts");
  const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
  const { applyTemplateExtras } = await import("../src/lib/dm/template-apply.ts");
  const { fightNote, fightNoteLine } = await import("../src/lib/dm/encounter-template-logic.ts");
  const { preferredSwing } = await import("../src/lib/dm/preferred-attack.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const notes = "Shortbows from the treeline until the heroes close, then the scimitar.";
  const line = fightNoteLine(fightNote(notes));
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  const template = insertEncounterTemplate({
    campaignId: tableWorld.campaignId,
    name: "The treeline",
    enemies: busiest.fight,
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes,
    extras: {},
    createdByUserId: tableWorld.owner.id,
  });
  applyTemplateExtras(tableWorld.campaign(), tableWorld.owner.id, template);
  // The blade first and the bow second on every block, whatever pack is
  // loaded: the bow is then no creature's pick but by the notes.
  getDatabase()
    .prepare("UPDATE encounter_enemies SET stat_json = json_set(stat_json, '$.attacks', json(?)) WHERE encounter_id = ?")
    .run(
      JSON.stringify([
        { name: "Scimitar", toHit: 4, damage: "1d6+2", type: "slashing", mode: "melee", reach: 5 },
        { name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing", mode: "ranged", range: { normal: 80, long: 320 } },
      ]),
      tableWorld.encounter().id,
    );
  const fielded = listEnemies(tableWorld.encounter().id);
  // The reading is live on this table: what each enemy would reach for.
  const preferring = fielded.filter((enemy) => preferredSwing(tableWorld.encounter(), enemy, heroes[0].id, enemy.stats.attacks, () => true)?.name === "Shortbow").length;
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  tableWorld.close();
  const sent = first ? JSON.stringify(first.messages) : "";
  const inJson = JSON.stringify(line).slice(1, -1);
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /prefer/i.test(name)) : [];
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const needWithoutNote = first ? requestTokens(JSON.parse(sent.split(inJson).join("")), first.tools) : null;
  const noteCost = need === null || needWithoutNote === null ? null : need - needWithoutNote;
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  budgetLines.push(
    `48K trimmed, four heroes in a prepared fight whose notes name the attack ${preferring} of the ${fielded.length} enemies reach for: call ${need} tokens (${noteCost} of them the notes' own line, as before), 0 of them for the preference, ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:preferred-weapons", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.equal(preferring, fielded.length, "every enemy of this table reaches for the attack the notes name");
    assert.ok(sent.includes(inJson), "the prepared fight's notes are in the first call of the turn, as step 2 left them");
    assert.ok(noteCost <= estimateTokens(line) + 16, `the notes' line is ${estimateTokens(line)} tokens and took ${noteCost} of the call`);
    assert.deepEqual(fields, [], "the preference is no tool and no field of one");
    assert.ok(spare >= 1_500, `the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// How a Workshop creature fights (issue 1500; src/lib/dm/tactics-logic.ts):
// the same busiest table, in a fight nobody prepared where every enemy says
// how it fights at the full length the Workshop allows and no two say the
// same, which is the most the line ever holds: it is cut at the length of a
// prepared fight's notes. A fight of creatures that say nothing is the plain
// table: it carries no line, so the field costs it nothing.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { listEnemies } = await import("../src/lib/db/encounters.ts");
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const { MONSTER_TACTICS_MAX, tacticsLine } = await import("../src/lib/dm/tactics-logic.ts");
  const { TEMPLATE_NOTES_MAX } = await import("../src/lib/dm/encounter-template-logic.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const SAID = ["Shoots from the treeline and falls back", "Goes for whoever is casting and will not", "Keeps to the high ground and waits there", "Runs for the gate when the first one falls"].map((start) =>
    `${start} ${"until the party closes, then draws steel ".repeat(6)}`.slice(0, MONSTER_TACTICS_MAX - 1).trimEnd().concat("."),
  );
  const measure = async (said) => {
    const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
    const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
    model.pointAt(tableWorld);
    await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
    if (said) {
      // As a fight's copy of a Workshop creature holds it: on its block.
      const write = getDatabase().prepare("UPDATE encounter_enemies SET stat_json = json_set(stat_json, '$.tactics', ?) WHERE id = ?");
      listEnemies(tableWorld.encounter().id).forEach((enemy, index) => write.run(SAID[index % SAID.length], enemy.id));
    }
    const fielded = listEnemies(tableWorld.encounter().id);
    const line = tacticsLine(fielded);
    model.script([reply({ text: "The moment holds. What do you do?" })]);
    await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
    const first = model.requests.find((body) => Array.isArray(body.tools));
    const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
    const sent = first ? JSON.stringify(first.messages) : "";
    const inJson = JSON.stringify(line).slice(1, -1);
    const measured = {
      profile: turn?.contextTrace?.profile?.name,
      error: String(turn?.error ?? "").slice(0, 200),
      need: first ? requestTokens(first.messages, first.tools) : null,
      offered: first ? names(first.tools) : [],
      enemies: fielded.length,
      line,
      carries: Boolean(line) && sent.includes(inJson),
      // Anything of it anywhere else in the call (an enemy's own line, say).
      elsewhere: line ? sent.split(inJson).join("").includes("until the party closes") : sent.includes("How these creatures fight"),
      // The same call with the line taken out, read off one table (two
      // tables' fights differ by chance: the prepared-fight-notes row).
      needWithout: first && line ? requestTokens(JSON.parse(sent.split(inJson).join("")), first.tools) : null,
    };
    tableWorld.close();
    return measured;
  };
  const plain = await measure(false);
  const told = await measure(true);
  const added = told.need === null || told.needWithout === null ? null : told.need - told.needWithout;
  const said = estimateTokens(told.line);
  const spare = told.need === null ? null : window - REPLY_FLOOR - told.need;
  budgetLines.push(
    `48K trimmed, four heroes in a fight where all ${told.enemies} enemies say how they fight at full length: call ${told.need} tokens (${plain.need} with none saying it, ${added} added; the line itself is ${said}), ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:monster-tactics", () => {
    assert.equal(plain.profile, "lean", `a ${window} window plays on the trimmed profile: ${plain.error}`);
    assert.equal(told.profile, "lean", `a ${window} window plays on the trimmed profile: ${told.error}`);
    assert.ok(plain.need !== null && told.need !== null, `a turn was refused for room: ${plain.error} ${told.error}`);
    assert.equal(plain.line, "", "creatures that say nothing write a line");
    assert.equal(plain.elsewhere, false, "a fight of creatures that say nothing carries the line's words");
    assert.equal(told.carries, true, "how the creatures fight is in the first call of the turn");
    assert.equal(told.elsewhere, false, "it is said once, in its own line");
    assert.ok(told.line.endsWith("..."), "four kinds at full length are cut to the length of a fight's notes");
    assert.ok(told.line.length <= TEMPLATE_NOTES_MAX + 110, `the line is ${told.line.length} characters`);
    assert.deepEqual(told.offered, plain.offered, "the line costs the call a tool");
    assert.ok(added <= said + 16, `the line added ${added} tokens to the call; the line itself is ${said}`);
    assert.ok(spare >= 1_500, `with the line the call is ${told.need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// Which faction is in a fight (issue 1500; src/lib/dm/fight-prep-logic.ts):
// the same busiest table in a prepared fight with no notes, whose creatures
// say nothing of how they fight, and which names a faction that says it at
// the full length its page allows under the longest name the line keeps.
// That is the most this piece ever adds: with notes or a creature that says
// how it fights, the faction's text is not read at all. The cost is read
// off the one call (the call against itself with the line taken out), since
// two separately rolled fights differ by more than the line weighs.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
  const { applyTemplateExtras } = await import("../src/lib/dm/template-apply.ts");
  const { createWorldEntity } = await import("../src/lib/db/world-forge.ts");
  const { sourceTacticsLine } = await import("../src/lib/dm/fight-prep-logic.ts");
  const { COMPANY_TACTICS_MAX } = await import("../src/lib/worldforge/company.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const name = "The Sworn Company of the Ashen Ford and its Outriders of the Far Bank".slice(0, 80).trimEnd();
  const tactics = `${"Hold the ford behind shields while the slingers work the far bank, and break for the boats ".repeat(3)}`.slice(0, COMPANY_TACTICS_MAX - 1).trimEnd().concat(".");
  const line = sourceTacticsLine({ name, tactics });
  const inJson = JSON.stringify(line).slice(1, -1);
  const measure = async (named) => {
    const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
    const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
    model.pointAt(tableWorld);
    await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
    // The faction is on the table either way; only the fight's pointer differs.
    const faction = createWorldEntity(tableWorld.campaignId, { typeId: "t_faction", name, tagline: "They hold the crossing.", tactics });
    const template = insertEncounterTemplate({
      campaignId: tableWorld.campaignId,
      name: "The ford",
      enemies: busiest.fight,
      battlefield: "",
      map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
      notes: "",
      extras: named ? { source: faction.entity?.ref } : {},
      createdByUserId: tableWorld.owner.id,
    });
    applyTemplateExtras(tableWorld.campaign(), tableWorld.owner.id, template);
    model.script([reply({ text: "The moment holds. What do you do?" })]);
    await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
    const first = model.requests.find((body) => Array.isArray(body.tools));
    const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
    const sent = first ? JSON.stringify(first.messages) : "";
    const measured = {
      profile: turn?.contextTrace?.profile?.name,
      error: String(turn?.error ?? "").slice(0, 200),
      made: Boolean(faction.entity),
      need: first ? requestTokens(first.messages, first.tools) : null,
      offered: first ? names(first.tools) : [],
      tools: first ? JSON.stringify(first.tools) : "",
      carries: sent.includes(inJson),
      // Anything of the text anywhere else in the call.
      elsewhere: sent.split(inJson).join("").includes("slingers work the far bank"),
      needWithout: first && sent.includes(inJson) ? requestTokens(JSON.parse(sent.split(inJson).join("")), first.tools) : null,
    };
    tableWorld.close();
    return measured;
  };
  const plain = await measure(false);
  const named = await measure(true);
  const added = named.need === null || named.needWithout === null ? null : named.need - named.needWithout;
  const said = estimateTokens(line);
  const spare = named.need === null ? null : window - REPLY_FLOOR - named.need;
  budgetLines.push(
    `48K trimmed, four heroes in a prepared fight that names a faction saying how it fights at full length (${tactics.length} characters, a name of ${name.length}): call ${named.need} tokens (${added} of them the faction's line, itself ${said}; ${plain.need} on another table where the fight names nobody), ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:faction-in-a-fight", () => {
    assert.equal(plain.profile, "lean", `a ${window} window plays on the trimmed profile: ${plain.error}`);
    assert.equal(named.profile, "lean", `a ${window} window plays on the trimmed profile: ${named.error}`);
    assert.ok(plain.made && named.made, "the faction was not made");
    assert.ok(plain.need !== null && named.need !== null, `a turn was refused for room: ${plain.error} ${named.error}`);
    assert.equal(plain.carries, false, "a fight that names nobody reads a faction's text");
    assert.equal(plain.elsewhere, false, "a faction's text reached a call whose fight does not name it");
    assert.equal(named.carries, true, "how the faction fights is in the first call of the turn");
    assert.equal(named.elsewhere, false, "it is said once, in its own line");
    assert.equal(named.tools, plain.tools, "naming a faction changed a tool or a field of one");
    assert.deepEqual(named.offered, plain.offered, "the line costs the call a tool");
    assert.ok(added !== null && added > 0 && added <= said + 16, `the line added ${added} tokens to the call; the line itself is ${said}`);
    assert.ok(spare >= 1_500, `with the line the call is ${named.need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// A faction's usual company (issue 1500, part 2): the same busiest table,
// where a faction of the table's WorldForge lists the very creatures of the
// fight as its usual company, each with a job and a size. The list is the
// Workshop's alone: it fills a prepared fight's roster before play and is
// read by nothing in a turn. So the call carries no word of it, and no tool
// and no field for it.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { createWorldEntity, getWorldDoc, saveWorldDoc, worldView } = await import("../src/lib/db/world-forge.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  const made = createWorldEntity(tableWorld.campaignId, { typeId: "t_faction", name: "The Reed Clan" });
  // Straight into the stored document, so the row measures the same list
  // whatever pack is loaded: a job whose word no other part of a call uses.
  const doc = getWorldDoc(tableWorld.campaignId);
  const company = busiest.fight.map((row) => ({ ref: row.monster, job: "mounted", size: "many" }));
  if (made.entity) {
    doc.entries[made.entity.ref] = { ...doc.entries[made.entity.ref], company };
    saveWorldDoc(tableWorld.campaignId, doc);
  }
  const kept = made.entity ? worldView(tableWorld.campaignId).entities.find((entry) => entry.ref === made.entity.ref)?.entry.company ?? [] : [];
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  tableWorld.close();
  const sent = first ? JSON.stringify(first.messages) : "";
  // ("company" alone is the companions' own sentence in the system prompt,
  // and the faction's name is the faction's own line, there with or without one.)
  const said = sent.match(/usual company|mounted/gi) ?? [];
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /company|job/i.test(name)) : [];
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  budgetLines.push(`48K trimmed, four heroes fighting a faction's usual company (${kept.length} kind listed, each with a job): call ${need} tokens, 0 of them for the company, ${spare} spare of ${window - REPLY_FLOOR}`);
  budgetRows += 1;
  await budgetRow("budget:lean-48k:usual-company", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.deepEqual(kept, company, "the faction of this table keeps the company the row measures");
    assert.deepEqual(said, [], "no word of a usual company or its jobs is in the first call of the turn");
    assert.deepEqual(fields, [], "the company is no tool and no field of one");
    assert.ok(spare >= 1_500, `the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// A company's jobs in the fight (issue 1500, part 2: "the ranged keep back,
// the caster stays behind the line"): the same busiest table with every
// enemy an archer by its job, as a fight filled from a usual company fields
// them. The engine plays by the job where it picks an attack
// (src/lib/dm/job-swing.ts) and the storyteller is told nothing it was not
// told before: the row's job is in no line of the game state, and no tool
// and no field names it.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { listEnemies, setEnemyJob } = await import("../src/lib/db/encounters.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const measure = async (job) => {
    const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
    const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
    model.pointAt(tableWorld);
    await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
    if (job) {
      // As a prepared fight's plan marks them (src/lib/dm/template-apply.ts).
      for (const enemy of listEnemies(tableWorld.encounter().id)) {
        setEnemyJob(enemy.id, job);
      }
    }
    const jobs = listEnemies(tableWorld.encounter().id).map((enemy) => enemy.job ?? null);
    model.script([reply({ text: "The moment holds. What do you do?" })]);
    await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
    const first = model.requests.find((body) => Array.isArray(body.tools));
    const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
    tableWorld.close();
    const sent = first ? JSON.stringify(first.messages) : "";
    return {
      profile: turn?.contextTrace?.profile?.name,
      error: String(turn?.error ?? "").slice(0, 200),
      jobs,
      need: first ? requestTokens(first.messages, first.tools) : null,
      offered: first ? names(first.tools) : [],
      // The job's own words and the column's name.
      said: sent.match(/company_job|keeps? back|behind the line|"job"/gi) ?? [],
      fields: first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /company|job/i.test(name)) : [],
    };
  };
  const plain = await measure(null);
  const archers = await measure("ranged");
  const spare = archers.need === null ? null : window - REPLY_FLOOR - archers.need;
  budgetLines.push(
    `48K trimmed, four heroes fighting ${archers.jobs.length} enemies that are archers by their job: call ${archers.need} tokens (${plain.need} at a table of its own with no jobs), 0 of them for the jobs, ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:company-jobs", () => {
    assert.equal(plain.profile, "lean", `a ${window} window plays on the trimmed profile: ${plain.error}`);
    assert.equal(archers.profile, "lean", `a ${window} window plays on the trimmed profile: ${archers.error}`);
    assert.ok(plain.need !== null && archers.need !== null, `a turn was refused for room: ${plain.error} ${archers.error}`);
    assert.ok(archers.jobs.length > 0 && archers.jobs.every((job) => job === "ranged"), "every enemy of the fight the row measures has the job");
    assert.deepEqual(plain.jobs.filter(Boolean), [], "a fight nobody filled from a company has no jobs");
    assert.deepEqual(archers.said, [], "no word of a job is in the first call of the turn");
    assert.deepEqual(archers.fields, [], "a job is no tool and no field of one");
    assert.deepEqual(archers.offered, plain.offered, "the jobs change which tools the call offers");
    // Two tables' fights differ by chance (the prepared-fight-notes row), so
    // the two calls are held to the size of that chance and not to a token.
    assert.ok(Math.abs(archers.need - plain.need) <= 40, `with jobs the call is ${archers.need} tokens and ${plain.need} without`);
    assert.ok(spare >= 1_500, `the call is ${archers.need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// Everything the 0.51 pull requests put in the prompt, at one table: the rows
// above measure each alone. A private secret and ties from both ends in
// WorldForge, a leader of a faction, two Workshop languages at full length
// spoken by who is here, and in the fight a prepared plan with its notes full
// and its leader named, over creatures that also say how they fight (the
// notes take that line's place). The trimmed set on 48K, the full set on
// 64K, and the shop table on the compact set at the narration floor.
{
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
  const { insertFaction } = await import("../src/lib/db/factions.ts");
  const { upsertNpc } = await import("../src/lib/db/npcs.ts");
  const { getWorldDoc, revealSecret, saveWorldDoc } = await import("../src/lib/db/world-forge.ts");
  const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
  const { applyTemplateExtras } = await import("../src/lib/dm/template-apply.ts");
  const { fightNote, fightNoteLine, TEMPLATE_NOTES_MAX } = await import("../src/lib/dm/encounter-template-logic.ts");
  const LONGEST = ["Rivermouth", "Saltmarsh"].map((word) => ({
    name: `${word} trade tongue of the old ferries`.slice(0, 40).trim(),
    speakers: "Ferry crews, toll keepers and the reed cutters who live along the lower river",
    sound: 'Soft and rolling, with long vowels: "sela" is water, "orrun" is a boat, "venn" is thank you and "tasca" is a toll.',
  }));
  const spoken = LONGEST.map((language) => language.name);
  const notes = "Skirmish from the treeline; never close with armoured foes; scatter when the shaman drops. ".repeat(10).slice(0, TEMPLATE_NOTES_MAX);
  const measure = async (window, table) => {
    process.env.OPENAI_COMPAT_CONTEXT = String(window);
    const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...(table.fight ? everythingOn({ gameSettings: {} }).gameSettings : {}) } });
    const { campaignId } = tableWorld;
    const heroes = table.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
    const [mira, ivo] = ["Mira", "Ivo"].map((name) => upsertNpc({ campaignId, name, trait: "keeps the ferry and its tolls", location: "The ford" }));
    const court = insertFaction(campaignId, { name: "The Reed Court", goal: "hold every crossing of the river" });
    const link = (id, from, to, label) => ({ id, from, to, label, veracity: "hidden", oneway: false, rank: "" });
    saveWorldDoc(campaignId, {
      ...getWorldDoc(campaignId),
      links: [link("l1", `npc:${mira.id}`, `npc:${ivo.id}`, "parent of"), link("l2", `npc:${mira.id}`, `faction:${court.id}`, "leads")],
      secrets: [{ id: "s0", title: "Who paid for the ferry", subject: `npc:${mira.id}`, notes: "The toll buys the silence of the lower river.", knownBy: [`npc:${mira.id}`, `npc:${ivo.id}`], partyKnows: false }],
    });
    assert.ok(!("error" in revealSecret(campaignId, "s0", { title: "Who paid", body: "The Court did." }, [heroes[0].id])), "the secret was not told");
    for (const { name, speakers, sound } of LONGEST) {
      createHomebrew(tableWorld.owner.id, { kind: "language", name, data: { desc: "x".repeat(2_000), speakers, sound } });
    }
    getDatabase().prepare("UPDATE character_sheets SET proficiencies_json = json_set(proficiencies_json, '$.languages', json(?)) WHERE id = ?").run(JSON.stringify(spoken), heroes[0].id);
    model.pointAt(tableWorld);
    if (table.fight) {
      await tableWorld.beginFight(table.fight, { heroFaces: { [heroes[0].id]: 20 } });
      getDatabase()
        .prepare("UPDATE encounter_enemies SET stat_json = json_set(stat_json, '$.languages', ?, '$.tactics', ?) WHERE encounter_id = ?")
        .run(spoken.join(", "), "Shoots from the treeline and falls back until the party closes.", tableWorld.encounter().id);
      applyTemplateExtras(tableWorld.campaign(), tableWorld.owner.id, insertEncounterTemplate({
        campaignId, name: "The treeline", enemies: table.fight, battlefield: "",
        map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
        notes, extras: { leader: { slot: 1 } }, createdByUserId: tableWorld.owner.id,
      }));
    }
    // Two calls: what the first one's result adds must not have the second
    // refused for room.
    model.script([reply({ calls: [call("recall_story", { query: "the ferry" })] }), reply({ text: "The moment holds. What do you do?" })]);
    // In the fight the goblins speak the languages; at the shop a line names them.
    await model.turn(tableWorld, table.fight ? table.line : `${table.line} I ask Mira of it in ${spoken.join(" and in ")}.`, heroes[0].id, heroes[0].userId);
    const first = model.requests.find((body) => Array.isArray(body.tools));
    const turn = getDmTurn(getLatestDmTurnId(campaignId));
    const inFight = Boolean(tableWorld.encounter());
    const answered = model.requests.filter((body) => Array.isArray(body.tools)).length;
    const sent = first ? first.messages.map((message) => String(message.content)).join("\n") : "";
    const richest = turn?.contextTrace?.profile?.name === "compact"
      ? names(turnModule.compactTurnTools(tableWorld.campaign(), inFight, false, turnModule.profileSignals(tableWorld.campaign(), listSheets(campaignId), inFight), turn.contextTrace.profile.intent).tools)
      : [];
    const told = ["Only Hero 1: Who paid for the ferry", "leads The Reed Court", "child of Mira", ...LONGEST.map((language) => `- ${language.name} (${language.speakers})`), ...(table.fight ? [fightNoteLine(fightNote(notes))] : [])];
    const need = first ? requestTokens(first.messages, first.tools) : null;
    tableWorld.close();
    return {
      profile: turn?.contextTrace?.profile?.name,
      error: String(turn?.error ?? "").slice(0, 200),
      need,
      answered,
      spare: need === null ? null : window - REPLY_FLOOR - need,
      missing: told.filter((words) => !sent.includes(words)),
      tacticsToo: sent.includes("Shoots from the treeline"),
      shed: first ? richest.filter((name) => !names(first.tools).includes(name)) : [],
    };
  };
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  for (const [id, window, profile, table, floor] of [
    ["lean-48k", windowFlag(48_000), "lean", busiest, 1_500],
    ["full-64k", 64_000, "full", busiest, 3_000],
    [`compact-${windowLabel(windowFlag(MIN_NARRATION_WINDOW)).toLowerCase()}-shop`, windowFlag(MIN_NARRATION_WINDOW), "compact", TABLES.find((table) => table.id === "shop-words-fighter-1"), COMPACT_SPARE],
  ]) {
    const all = await measure(window, table);
    budgetLines.push(`${id}, every new text of 0.51 at one table: call ${all.need} tokens, ${all.spare} spare of ${window - REPLY_FLOOR}`);
    budgetRows += 1;
    await budgetRow(`budget:${id}:all-of-0-51`, () => {
      assert.equal(all.profile, profile, `a ${window} window plays on the ${profile} profile: ${all.error}`);
      assert.ok(all.need !== null, `the turn was refused for room: ${all.error}`);
      assert.ok(all.answered >= 2 && !all.error, `the turn's second call was refused for room: ${all.error}`);
      assert.deepEqual(all.missing, [], "the first call of the turn left out some of what the table holds");
      assert.equal(all.tacticsToo, false, "how the creatures fight is told beside the plan's notes");
      assert.deepEqual(all.shed, [], "the first call of the turn gave up tools its compact set offers");
      assert.ok(all.spare >= floor, `the call is ${all.need} tokens: ${all.spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves, under ${floor}`);
    });
  }
}
// The local ruler (the factions design, step 2): the busiest table of the
// matrix in a fight, standing in a town whose land names its ruler by a
// World link. Who rules is the server's to read (the law a companion
// reports to), so the storyteller has no tool and no field for it; what it
// is told is the ruler's name on the location line it already reads. What
// that costs is read off one call: the same call with the words taken out.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { insertFaction } = await import("../src/lib/db/factions.ts");
  const { insertKnownLocation, upsertCurrentLocation, setLocationParent } = await import("../src/lib/db/locations.ts");
  const { getWorldDoc, saveWorldDoc } = await import("../src/lib/db/world-forge.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  const land = insertKnownLocation({ campaignId: tableWorld.campaignId, name: "Vessen" });
  const town = upsertCurrentLocation({ campaignId: tableWorld.campaignId, name: "Marrowgate" });
  setLocationParent(tableWorld.campaignId, town.id, "Vessen");
  const crown = insertFaction(tableWorld.campaignId, { name: "the Crown of Vessen", power: 3 });
  const doc = getWorldDoc(tableWorld.campaignId);
  doc.links.push({ id: "l_ruler", from: `location:${land.id}`, to: `faction:${crown.id}`, label: "ruled by", veracity: "known", oneway: false, rank: "" });
  saveWorldDoc(tableWorld.campaignId, doc);
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(tableWorld.campaignId));
  tableWorld.close();
  const words = ", ruled by the Crown of Vessen";
  const sent = first ? JSON.stringify(first.messages) : "";
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const without = first ? requestTokens(JSON.parse(sent.split(words).join("")), first.tools) : null;
  const added = need === null || without === null ? null : need - without;
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /ruler|ruled/i.test(name)) : [];
  budgetLines.push(`48K trimmed, four heroes in a fight in a town whose land names its ruler: call ${need} tokens, ${added} of them for the ruler's name, ${spare} spare of ${window - REPLY_FLOOR}`);
  budgetRows += 1;
  await budgetRow("budget:lean-48k:local-ruler", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.equal(sent.split(words).length, 2, "the ruler is named once, on the location line");
    assert.ok(sent.includes(`Current location: Marrowgate (part of Vessen)${words}`), "the name rides the line the storyteller already reads");
    assert.deepEqual(fields, [], "who rules is no tool and no field of one");
    assert.ok(added <= estimateTokens(words) + 2, `the ruler's name added ${added} tokens to the call; the words are ${estimateTokens(words)}`);
    assert.ok(spare >= 1_500, `with the ruler named the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// Every group a scene can bring in at once (the factions design, steps 1, 2
// and 4 together): the busiest table in a prepared fight, in a town another
// group holds, in a land a third one rules, on a campaign with fourteen
// factions, each with a blurb, a goal and a reach. The fight names a vassal
// that fights as its overlord does, at full length; the fight's group, the
// ruler, the holder and the one named in the last line of play each keep a
// whole line, and the ruler's name and the town's state are told beside them.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { insertFaction, updateFaction } = await import("../src/lib/db/factions.ts");
  const { insertKnownLocation, upsertCurrentLocation, setLocationParent } = await import("../src/lib/db/locations.ts");
  const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
  const { applyTemplateExtras } = await import("../src/lib/dm/template-apply.ts");
  const { createWorldEntity, getWorldDoc, saveWorldDoc } = await import("../src/lib/db/world-forge.ts");
  const { parseRef, readLink } = await import("../src/lib/worldforge/model.ts");
  const { changePlace } = await import("../src/lib/world/place-changes.ts");
  const { factionsBlockFor } = await import("../src/lib/dm/faction-attention.ts");
  const { FACTION_REACHES } = await import("../src/lib/dm/faction-logic.ts");
  const { sourceTacticsLine } = await import("../src/lib/dm/fight-prep-logic.ts");
  const { COMPANY_TACTICS_MAX } = await import("../src/lib/worldforge/company.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  const campaignId = tableWorld.campaignId;
  const company = (index) => `The Ledger Company ${String.fromCharCode(65 + index)}`;
  const words = (index) => ({
    blurb: `The ${index + 1}th company of the coast keeps its own ledgers, its own oaths and its own quarrels, and has outlived three charters, two fires and a plague by trusting nobody from outside its walls.`,
    goal: `Buy the harbour court before the spring assize, ruin house ${index + 1} quietly, and have a friend on the bench when the charter is read.`,
    power: (index % 5) + 1,
    reach: FACTION_REACHES[index % FACTION_REACHES.length],
  });
  const tactics = `${"Hold the ford behind shields while the slingers work the far bank, and break for the boats ".repeat(3)}`.slice(0, COMPANY_TACTICS_MAX - 1).trimEnd().concat(".");
  // The last two on the shelf are the fight's: a vassal and its overlord.
  const shelf = Array.from({ length: 12 }, (_, index) => insertFaction(campaignId, { name: company(index), ...words(index) }));
  const [vassal, lord] = [12, 13].map((index) => createWorldEntity(campaignId, { typeId: "t_faction", name: company(index), tagline: words(index).blurb, ...(index === 13 ? { tactics } : {}) }).entity);
  updateFaction(parseRef(vassal.ref).id, words(12));
  updateFaction(parseRef(lord.ref).id, words(13));
  const land = insertKnownLocation({ campaignId, name: "Vessen" });
  const town = upsertCurrentLocation({ campaignId, name: "Marrowgate" });
  setLocationParent(campaignId, town.id, "Vessen");
  const doc = getWorldDoc(campaignId);
  saveWorldDoc(campaignId, {
    ...doc,
    links: [...doc.links, readLink({ id: "l_serves", from: vassal.ref, to: lord.ref, label: "serves" }), readLink({ id: "l_ruler", from: `location:${land.id}`, to: `faction:${shelf[10].id}`, label: "ruled by" })],
  });
  const held = changePlace(campaignId, { locationId: town.id, kind: "held", faction: shelf[11].id, by: "gm" });
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  applyTemplateExtras(
    tableWorld.campaign(),
    tableWorld.owner.id,
    insertEncounterTemplate({
      campaignId,
      name: "The ford",
      enemies: busiest.fight,
      battlefield: "",
      map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
      notes: "",
      extras: { source: vassal.ref },
      createdByUserId: tableWorld.owner.id,
    }),
  );
  tableWorld.say("dm", `A runner in the colours of ${company(2)} watches the fight from the wall.`);
  const block = factionsBlockFor(campaignId);
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(campaignId));
  tableWorld.close();
  const sent = first ? JSON.stringify(first.messages) : "";
  const inJson = (text) => JSON.stringify(text).slice(1, -1);
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  const listed = block.split("\n").filter((line) => line.startsWith("- "));
  const whole = listed.filter((line) => line.includes("GOAL (GM-only)")).map((line) => line.slice(2).split(" (")[0]);
  budgetLines.push(
    `48K trimmed, four heroes in a fight of a vassal that fights as its overlord does, in a town a second group holds in a land a third rules, on a campaign with 14 factions: call ${need} tokens (the factions block ${estimateTokens(block)} with ${whole.length} whole lines), ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:every-faction-of-a-scene", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(!("error" in held), held.error);
    assert.deepEqual([...whole].sort(), [company(2), company(10), company(11), company(12)], "the named one, the ruler, the holder and the fight's, and nobody else");
    assert.equal(listed.length, 9, "each whole line past the first stands in place of a group the party has nothing with");
    assert.equal(sent.split(inJson(block)).length, 2, "the block is in the first call of the turn, once");
    assert.ok(sent.includes(`Marrowgate (part of Vessen), ruled by ${company(10)}`), "the ruler is named where the party stands");
    assert.ok(sent.includes(inJson(sourceTacticsLine({ name: company(12), tactics }))), "and how the fight's group fights is told");
    assert.ok(spare >= 1_500, `the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// Where someone is from (the factions design, step 5; ruled in the dev chat,
// 2026-12-28: "several, with one first", "the optional homeland field" and
// "the AI gets full details only for the groups that matter in the scene"):
// the busiest table in a fight, on a world where one of the Cast has two
// cultures and a homeland another group rules. The storyteller has no tool
// and no field for any of it and the call it is sent says none of it; it
// reads the three sentences when it looks that person up, and what they add
// to that answer is read off the same answer with the ties taken away.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { createWorldEntity, getWorldDoc, saveWorldDoc } = await import("../src/lib/db/world-forge.ts");
  const { readLink } = await import("../src/lib/worldforge/model.ts");
  const { handleSearchLore } = await import("../src/lib/dm/lore-search.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  const campaignId = tableWorld.campaignId;
  const made = (input) => createWorldEntity(campaignId, input).entity;
  const mira = made({ typeId: "t_character", name: "Mira of the Ford", tagline: "A ferrywoman.", hiddenTruth: "She owes the ferry guild a season of crossings." });
  const folk = made({ typeId: "t_culture", name: "River Folk", text: "They live by the water." });
  const hill = made({ typeId: "t_culture", name: "Hill Clans", text: "They keep the high passes." });
  const orrin = made({ typeId: "t_location", name: "Orrin" });
  const reed = made({ typeId: "t_faction", name: "The Reed Clan", tagline: "They hold Orrin." });
  const plain = getWorldDoc(campaignId);
  const link = (id, from, to, label, extra = {}) => readLink({ id, from: from.ref, to: to.ref, label, ...extra });
  saveWorldDoc(campaignId, {
    ...plain,
    links: [
      ...plain.links,
      link("l_c1", mira, folk, "culture is", { first: true }),
      link("l_c2", mira, hill, "culture is"),
      link("l_home", mira, orrin, "homeland is"),
      link("l_rule", orrin, reed, "ruled by"),
    ],
  });
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(campaignId));
  const look = async () => JSON.stringify(await handleSearchLore(campaignId, JSON.stringify({ query: "Mira of the Ford" })));
  const answer = await look();
  // The same world with her three ties gone: the land keeps its ruler.
  saveWorldDoc(campaignId, { ...getWorldDoc(campaignId), links: getWorldDoc(campaignId).links.filter((entry) => entry.from !== mira.ref) });
  const before = await look();
  tableWorld.close();
  const words = "Cultures: River Folk (first), Hill Clans. Homeland: Orrin. A subject of The Reed Clan, who rules their homeland, Orrin.";
  const sent = first ? JSON.stringify(first.messages) : "";
  const need = first ? requestTokens(first.messages, first.tools) : null;
  const added = estimateTokens(answer) - estimateTokens(before);
  const spare = need === null ? null : window - REPLY_FLOOR - need - estimateTokens(answer);
  const told = ["Cultures: ", "Culture: ", "Homeland: ", "A subject of"].filter((part) => sent.includes(part));
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /culture|homeland|subject_?of|formerly/i.test(name)) : [];
  budgetLines.push(
    `48K trimmed, four heroes in a fight where one of the Cast has two cultures and a ruled homeland: call ${need} tokens, 0 of them for where she is from; looked up, her answer is ${estimateTokens(answer)} tokens, ${added} of them the three sentences (themselves ${estimateTokens(words)}), ${spare} spare of ${window - REPLY_FLOOR} with the answer read`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:cultures-homeland-subject", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.deepEqual(told, [], "the call says where she is from before anyone looks her up");
    assert.deepEqual(fields, [], "culture, homeland and whose subject are no tool and no field of one");
    assert.ok(answer.includes(words), `looked up, she is told whole: ${answer.slice(0, 400)}`);
    assert.equal(before.includes("Cultures: ") || before.includes("Homeland: ") || before.includes("A subject of"), false, "with the ties gone the answer says none of it");
    assert.ok(before.includes("Mira of the Ford"), "she is in the answer either way, so the difference is the sentences alone");
    assert.ok(added > 0 && added <= estimateTokens(words) + 4, `the three sentences added ${added} tokens to the answer; the words are ${estimateTokens(words)}`);
    assert.ok(spare >= 1_500, `with the answer read the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
// How the groups stand (the factions design, step 3; issue 1776: "the
// storyteller is told", "only the ties of the groups in the scene"): the
// busiest table in a fight in a town one group holds in a land another
// rules, with a third named in the lines, on a campaign with 12 factions
// where the ruler is the holder's enemy and the named one's ally, one group
// is outlawed in the town by a warrant, one in the land above it and one by a
// secret warrant. The holder is no outlaw in the town it holds. No tool and
// no field carries any of it: the cost is the marks and the ties on the
// lines of the block, read off the same block with them cut from each line.
{
  const window = windowFlag(48_000);
  process.env.OPENAI_COMPAT_CONTEXT = String(window);
  const { insertFaction } = await import("../src/lib/db/factions.ts");
  const { insertKnownLocation, upsertCurrentLocation, setLocationParent } = await import("../src/lib/db/locations.ts");
  const { getWorldDoc, saveWorldDoc } = await import("../src/lib/db/world-forge.ts");
  const { readLink } = await import("../src/lib/worldforge/model.ts");
  const { changePlace } = await import("../src/lib/world/place-changes.ts");
  const { factionsBlockFor } = await import("../src/lib/dm/faction-attention.ts");
  const { FACTION_REACHES } = await import("../src/lib/dm/faction-logic.ts");
  const busiest = TABLES.find((table) => table.id === "fight-four-heroes");
  const tableWorld = await openWorld({ gameSettings: { ttsEnabled: false, ...everythingOn({ gameSettings: {} }).gameSettings } });
  const heroes = busiest.party.map((hero, index) => tableWorld.addHero({ name: `Hero ${index + 1}`, ...hero }));
  const campaignId = tableWorld.campaignId;
  const company = (index) => `The Ledger Company ${String.fromCharCode(65 + index)}`;
  const shelf = Array.from({ length: 12 }, (_, index) =>
    insertFaction(campaignId, {
      name: company(index),
      blurb: `The ${index + 1}th company of the coast keeps its own ledgers, its own oaths and its own quarrels, and has outlived three charters, two fires and a plague by trusting nobody from outside its walls.`,
      goal: `Buy the harbour court before the spring assize, ruin house ${index + 1} quietly, and have a friend on the bench when the charter is read.`,
      power: (index % 5) + 1,
      reach: FACTION_REACHES[index % FACTION_REACHES.length],
    }),
  );
  const land = insertKnownLocation({ campaignId, name: "Vessen" });
  const town = upsertCurrentLocation({ campaignId, name: "Marrowgate" });
  setLocationParent(campaignId, town.id, "Vessen");
  const group = (index) => `faction:${shelf[index].id}`;
  const [ruler, holder, named] = [10, 11, 2];
  const doc = getWorldDoc(campaignId);
  const ruled = { ...doc, links: [...doc.links, readLink({ id: "l_ruler", from: `location:${land.id}`, to: group(ruler), label: "ruled by" })] };
  saveWorldDoc(campaignId, ruled);
  const held = changePlace(campaignId, { locationId: town.id, kind: "held", faction: shelf[holder].id, by: "gm" });
  tableWorld.say("dm", `A runner in the colours of ${company(named)} watches the fight from the wall.`);
  saveWorldDoc(campaignId, {
    ...ruled,
    links: [
      ...ruled.links,
      readLink({ id: "l_foe", from: group(ruler), to: group(holder), label: "enemy of" }),
      readLink({ id: "l_friend", from: group(ruler), to: group(named), label: "allied with" }),
      readLink({ id: "l_warrant", from: group(3), to: `location:${town.id}`, label: "outlawed in" }),
      readLink({ id: "l_quiet", from: group(4), to: `location:${town.id}`, label: "outlawed in", veracity: "hidden" }),
      readLink({ id: "l_old_warrant", from: group(5), to: `location:${town.id}`, label: "outlawed in" }),
      // The land's own warrant: it waits outside a town somebody occupies.
      readLink({ id: "l_land_warrant", from: group(6), to: `location:${land.id}`, label: "outlawed in" }),
    ],
  });
  const block = factionsBlockFor(campaignId);
  model.pointAt(tableWorld);
  await tableWorld.beginFight(busiest.fight, { heroFaces: { [heroes[0].id]: 20 } });
  model.script([reply({ text: "The moment holds. What do you do?" })]);
  await model.turn(tableWorld, busiest.line, heroes[0].id, heroes[0].userId);
  const first = model.requests.find((body) => Array.isArray(body.tools));
  const turn = getDmTurn(getLatestDmTurnId(campaignId));
  tableWorld.close();
  const sent = first ? JSON.stringify(first.messages) : "";
  const inJson = (text) => JSON.stringify(text).slice(1, -1);
  const need = first ? requestTokens(first.messages, first.tools) : null;
  // The same lines without what step 3 says on them.
  const bare = block.split("\n").map((line) => line.replace(/ \| (?:enemy of|allied with) .*$/, "").replace(/ \| outlawed here(?: \(secretly\))?$/, "")).join("\n");
  const added = estimateTokens(block) - estimateTokens(bare);
  const spare = need === null ? null : window - REPLY_FLOOR - need;
  const lineOf = (index) => block.split("\n").find((line) => line.startsWith(`- ${company(index)} `)) ?? "";
  const fields = first ? first.tools.flatMap((tool) => [tool.function.name, ...Object.keys(tool.function.parameters?.properties ?? {})]).filter((name) => /outlaw|allied|enem(y|ies)_?of|welcome_?in/i.test(name)) : [];
  budgetLines.push(
    `48K trimmed, four heroes in a fight in a held town of a ruled land, with two ties of the scene's groups and three groups outlawed here, on a campaign with 12 factions: call ${need} tokens (the factions block ${estimateTokens(block)}, ${added} of them the marks and the ties), ${spare} spare of ${window - REPLY_FLOOR}`,
  );
  budgetRows += 1;
  await budgetRow("budget:lean-48k:allies-enemies-outlaws", () => {
    assert.equal(turn?.contextTrace?.profile?.name, "lean", `a ${window} window plays on the trimmed profile: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(need !== null, `a turn was refused for room: ${String(turn?.error ?? "").slice(0, 200)}`);
    assert.ok(!("error" in held), held.error);
    assert.equal(/outlawed|welcome|enemy of|allied with/.test(bare), false, "cut from the lines, the block says none of it");
    assert.ok(lineOf(ruler).endsWith(` | enemy of ${company(holder)}, allied with ${company(named)}`) || lineOf(ruler).endsWith(` | allied with ${company(named)}, enemy of ${company(holder)}`), lineOf(ruler));
    assert.ok(lineOf(holder).endsWith(` | enemy of ${company(ruler)}`) && !lineOf(holder).includes("outlawed"), lineOf(holder));
    assert.ok(lineOf(named).endsWith(` | allied with ${company(ruler)}`), lineOf(named));
    assert.ok(lineOf(3).endsWith(" | outlawed here"), lineOf(3));
    assert.ok(lineOf(5).endsWith(" | outlawed here"), lineOf(5));
    assert.ok(lineOf(4).endsWith(" | outlawed here (secretly)"), lineOf(4));
    assert.ok(lineOf(6) && !lineOf(6).includes("outlawed"), lineOf(6));
    assert.equal(lineOf(3).includes("GOAL (GM-only)"), false, "a group off the scene keeps its short line under the mark");
    assert.deepEqual(fields, [], "allies, enemies and outlaws are no tool and no field of one");
    assert.equal(sent.split(inJson(block)).length, 2, "the block is in the first call of the turn, once");
    assert.ok(added > 0 && added <= 80, `the marks and the ties added ${added} tokens to the block`);
    assert.ok(spare >= 1_500, `the call is ${need} tokens: ${spare} spare of the ${window - REPLY_FLOOR} a ${window} window leaves`);
  });
}
model.close();
process.env.OPENAI_COMPAT_CONTEXT = "16384";

for (const line of budgetLines) {
  console.log(`  ${line}`);
}
console.log(`  rows: ${lintRows.size} lint findings over ${linted} definitions, ${limitRows} reader-limit rows, ${budgetRows + 4} budget rows; skipped 0`);

world.close();
finish();
