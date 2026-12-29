// Every field a tool tells the model about is one the server reads (issue
// 570).
//
// A tool is written down twice: the definition the model is given, and the
// zod schema its handler parses the call with. test-invoke-catalog.mjs holds
// the console's forms to the definitions; nothing held the definitions to
// the handlers. zod drops a key its schema does not name, so a field renamed
// in one of the two, or offered and never read, is lost without a word: the
// model sends it, the call goes through, and the table gets something else.
//
// So every field of every tool a turn can offer (toolUniverse) is sent to the
// tool in a shape no field takes, and the call's arguments are watched: the
// field passes when the code asks for it by name, or when the refusal names
// it. Copying a call from one step to the next proves nothing, so it does not
// count. A field no tool has is sent to each of them as well, and must come
// out unread, or this suite could not fail. The fields of a list's entries
// (pc_attack's attacks) are not walked: their handlers read copies of them.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { toolUniverse } from "./lib/sweep-modelio-tools.mjs";
import { baseArgs, modelDoor } from "./lib/sweep-modelio-fuzz.mjs";

const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { EMPTY_TEMPLATE_MAP } = await import("../src/lib/dm/encounter-template-logic.ts");

const { test, finish } = suite("test-tool-fields-read");

// Fields read only at a table this suite does not set, with where they are
// read. One that starts to be seen here fails until it is taken out.
const TAGGED = "the step of the story's beat a call ticks: read by the turn loop once the call has run (waypoint-tick.ts)";
const READ_ELSEWHERE = {
  "move_party.waypoint": TAGGED,
  "update_location.waypoint": TAGGED,
  "set_npc.waypoint": TAGGED,
  "npc_reaction.waypoint": TAGGED,
  "social_check.waypoint": TAGGED,
  "grant_item.waypoint": TAGGED,
  "purchase.waypoint": TAGGED,
  "end_encounter.waypoint": TAGGED,
  "recall_story.query": "needs a closed chapter (turn.ts)",
  "complete_beat.beat": "needs a story arc (arc.ts)",
  "end_scene.reason": "needs a structured scene under way (scene-tools.ts)",
  "modify_gold.additional": "read against an offer the player has already accepted (proposal-logic.ts)",
};

// ---- watching a call's arguments --------------------------------------------

const { parse, stringify } = JSON;
let copying = false;

// What a field under test holds: an object where a text, a number or a yes/no
// goes, a number where a list or an object goes. No reader takes either for
// the field left out, and a read is known by the value it was handed.
const ODD_OBJECT = { shape: ["none"] };
const ODD_NUMBER = 770077;
const oddFor = (schema) => (schema.type === "object" || schema.type === "array" ? ODD_NUMBER : ODD_OBJECT);
// The door puts a lone value where a list goes into one (arg-coerce.ts).
const isOdd = (value) => (Array.isArray(value) ? value.length === 1 && isOdd(value[0]) : Number(value) === ODD_NUMBER || (Array.isArray(value?.shape) && value.shape[0] === "none"));

// The merged tools hand a sibling a copy of the keys it takes
// (tool-merge-logic.ts pick): a copy, not a reader.
const PICK = /\bat pick \(.*tool-merge-logic\.ts/;

function watched(value, found) {
  if (!value || typeof value !== "object" || isOdd(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => watched(entry, found));
  }
  const inner = Object.fromEntries(Object.entries(value).map(([key, held]) => [key, watched(held, found)]));
  // The key a spread or Object.entries has just looked up: the read that
  // follows is the copy's, not a reader's.
  let listed = null;
  return new Proxy(inner, {
    getOwnPropertyDescriptor(target, key) {
      listed = key;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
    get(target, key, receiver) {
      const held = Reflect.get(target, key, receiver);
      if (!copying && listed !== key && typeof key === "string" && isOdd(held) && !PICK.test(new Error().stack)) found.read = true;
      listed = null;
      return held;
    },
  });
}

async function callWatched(run) {
  const found = { read: false };
  JSON.parse = (...args) => watched(parse(...args), found);
  JSON.stringify = (...args) => {
    copying = true;
    try {
      return stringify(...args);
    } finally {
      copying = false;
    }
  };
  try {
    return { out: await run(), read: found.read };
  } finally {
    JSON.parse = parse;
    JSON.stringify = stringify;
  }
}

// ---- the tables ---------------------------------------------------------------

// What a call needs besides its required arguments for its handler to read on:
// more calls to try the field in, after the plain one.
const OPENINGS = {
  apply_damage: ({ characterId, enemyId }) => [{ characterId }, { characterId, dice: "1d4" }, ...(enemyId ? [{ enemyId, dice: "1d4" }] : [])],
  move_token: ({ characterId }) => [{ token: "Mira", teleport: true, spell: "Misty Step", casterCharacterId: characterId }],
  handle_item: ({ characterId }) => [{ characterId }],
  set_condition: ({ characterId, enemyId }) => [{ characterId }, ...(enemyId ? [{ enemyId, condition: "exhaustion" }] : [])],
  run_prepared_encounter: () => [{ name: "Goblin pack" }],
  summon_pet: ({ rangerId }) => [{ characterId: rangerId, kind: "drake" }, { kind: "other", name: "Bramble" }],
};

async function table({ fight = null, place = null }) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  const mage = world.addHero({ class: "wizard", level: 5, abilities: { int: 16 }, name: "Mira", equipment: [{ name: "Rope", qty: 1 }] });
  const sword = world.addHero({ class: "fighter", level: 5, name: "Brann" });
  const ranger = world.addHero({ class: "ranger", subclass: "Drakewarden", level: 5, name: "Isolde" });
  insertEncounterTemplate({
    campaignId: world.campaignId,
    name: "Goblin pack",
    enemies: [{ monster: "goblin", count: 1 }],
    battlefield: "",
    map: EMPTY_TEMPLATE_MAP,
    notes: "",
    createdByUserId: world.owner.id,
  });
  if (place) {
    const moved = await world.invoke("move_party", { name: place });
    assert.ok(moved.ok, `the party stands somewhere: ${moved.error ?? ""}`);
  }
  if (fight) {
    const heroes = fight === "heroes";
    await world.beginFight([{ monster: "goblin", count: 2 }], {
      heroFaces: { [mage.id]: heroes ? 20 : 2, [sword.id]: heroes ? 19 : 1, [ranger.id]: heroes ? 18 : 1 },
      enemyFace: heroes ? 1 : 20,
    });
  }
  world.say("player", "I do it.", mage);
  return {
    door: await modelDoor(world),
    world,
    fixtures: { characterId: mage.id, characterName: "Mira", otherCharacterId: sword.id, rangerId: ranger.id, enemyId: fight ? world.enemies()[0].id : null },
  };
}

const tables = [await table({ fight: "heroes" }), await table({ fight: "goblins" }), await table({ place: "Millbrook" }), await table({})];
const universe = await toolUniverse(tables[3].world);

// A refusal that names the field, or quotes what it held.
const named = (error, field) => new RegExp(`(^|[^A-Za-z])${field}([^A-Za-z]|$)|\\[object Object\\]|${ODD_NUMBER}`).test(String(error ?? ""));

// Whether any of the tables sees the field read, and what each answered.
async function seenRead(name, tool, field, schema) {
  const answers = [];
  for (const { door, fixtures } of tables) {
    for (const opening of [{}, ...(OPENINGS[name]?.(fixtures) ?? [])]) {
      const args = { ...baseArgs(tool, fixtures), ...opening, [field]: oddFor(schema) };
      const { out, read } = await callWatched(() => door.call(name, args));
      if (read || named(out.error, field)) return { read: true, answers };
      answers.push(`${out.kind}: ${out.error ?? "done"}`);
    }
  }
  return { read: false, answers };
}

const NO_SUCH_FIELD = "zzNoSuchField";
const known = new Set();

for (const [name, tool] of universe.byName) {
  // The turn loop's own (tool-profiles.ts): it opens groups of tools and
  // never reaches a handler.
  if (name === "more_tools") continue;
  await test(`${name}: every field it offers is read`, async () => {
    const unread = [];
    for (const [field, schema] of Object.entries(tool.function.parameters?.properties ?? {})) {
      const key = `${name}.${field}`;
      known.add(key);
      const { read, answers } = await seenRead(name, tool, field, schema);
      if (read) {
        assert.ok(!(key in READ_ELSEWHERE), `${key} is read here now: take it out of READ_ELSEWHERE`);
      } else if (!(key in READ_ELSEWHERE)) {
        unread.push(`${key} is offered to the model and nothing here read it. Name it in the handler's schema, or take it out of the definition.\n      ${answers.join("\n      ")}`);
      }
    }
    assert.equal(unread.length, 0, `\n    ${unread.join("\n    ")}`);
    const control = await seenRead(name, tool, NO_SUCH_FIELD, { type: "string" });
    assert.equal(control.read, false, `${name} reads a field that does not exist, so this suite cannot tell when one goes unread`);
  });
}

await test("every field listed as read elsewhere is still offered", () => {
  assert.deepEqual(Object.keys(READ_ELSEWHERE).filter((key) => !known.has(key)), []);
});

finish();
