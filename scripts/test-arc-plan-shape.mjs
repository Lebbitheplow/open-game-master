// Act plans that hold together (the full campaign run of 2026-12-26).
//
// Act 3's plan came back with the opening of two beats left out. The lenient
// reader closed the reply at the first brace it met and dropped what was
// left; what it had read made an act whose beats were three waypoints, with
// no beat at the chapel and none that faced the villain. This suite holds
// the reply as the model wrote it and what the parsers now make of it, and
// the checks a plan is held to before it is kept: pure, no database.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ogm-arc-plan-shape-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.OPENAI_COMPAT_CONTEXT = "32768";
register("./lib/register-alias.mjs", import.meta.url);

const { parseJsonLeniently } = await import("../src/lib/dm/lenient-json.ts");
const {
  completeBeat,
  parseActDetailJson,
  parseArcExtensionJson,
  parseArcJson,
  parseOpeningActJson,
  parseSagaJson,
  parseSagaPlanJson,
  sagaWithOpeningAct,
  lengthProfile,
} = await import("../src/lib/dm/arc-logic.ts");
const { PLAN_SCHEMAS } = await import("../src/lib/dm/arc-schemas.ts");
const { unsupportedParamFromError } = await import("../src/lib/dm/sampling-logic.ts");

let passed = 0;
function ok(name) {
  passed += 1;
  console.log(`ok: ${name}`);
}

const text = (value) => JSON.stringify(value);
const step = (kind, words) => ({ kind, text: words });

// The reply of the run, cut to its shape: beat 1 whole, then the steps of
// beats 2 and 3 with the beats' own opening (`{"text": ..., "waypoints": [`)
// left out, each group still closed by the `]}` of the beat it had.
const BROKEN_ACT_3 =
  '{"beats": [{"text": "Ascending from the undercroft, the party finds Harrowmere already under water attack and encounters a thrall wearing Orsk\'s face walking the shore at night.", "waypoints": [{"kind": "place", "text": "The surface lake and Harrowmere\'s waterfront, reached from the undercroft entrance"}, {"kind": "npc", "text": "Alderman Besskara, who knows Orsk is among the missing"}, {"kind": "fight", "text": "The thrall wearing Orsk Ashtusk\'s form"}, {"kind": "narrative", "text": "Grusha discovers her brother Orsk is already gone"}]}, ' +
  '{"kind": "place", "text": "Pip locates the tide-relic anchor hidden in the thrall\'s chest cavity and destroys it"}, {"kind": "npc", "text": "Ferryman Corl, who rows the party back to the chapel site with knowledge of the bell\'s location"}, {"kind": "item", "text": "Maerin\'s final letter confirming she tried to free the Tidefather, not bind it"}]}, ' +
  '{"kind": "place", "text": "The chapel exterior above the drowned quarter, its entrance identified from the surface"}, {"kind": "narrative", "text": "The party realizes the ward has a gap"}, {"kind": "objective", "text": "Reach the shattered chapel and its bell chamber, where the Tidefather\'s prison lies below"}]}], ' +
  '"title": "The Tide Rises", "milestone": "Confront the thrall wearing Orsk\'s form, then reach the shattered chapel for the final choice", "finale": "The party holds the binding rite and decides the Tidefather\'s fate.", "bossEvent": {"kind": "setpiece", "name": "The Thrall of Orsk", "detail": "A shape wearing Grusha\'s brother\'s face walks the shoreline at dusk.", "trigger": "The first time the party sees a familiar face walking into the water", "actHint": 3}, "newEvents": [], "newCast": []}';

// ---- the reply of the run is not patched into an act --------------------------------
{
  assert.throws(() => JSON.parse(BROKEN_ACT_3));
  assert.equal(parseJsonLeniently(BROKEN_ACT_3), undefined, "steps left over after the object closed belong to beats the reply never opened");
  assert.equal(parseActDetailJson(BROKEN_ACT_3), null, "so the act is asked for again, not made of what was read");
  ok("the run's broken act 3 reply is unreadable, where it used to make an act with no ending");
}

// ---- the lenient reader reads to the end ----------------------------------------------
{
  // The root's brace closing one member early: the rest are still its keys.
  const earlyClose = '{"beats":[{"text":"One","waypoints":[]},{"text":"Two","waypoints":[]}]},"title":"The Tide Rises","finale":"x"}';
  assert.throws(() => JSON.parse(earlyClose));
  assert.deepEqual(parseJsonLeniently(earlyClose), { beats: [{ text: "One", waypoints: [] }, { text: "Two", waypoints: [] }], title: "The Tide Rises", finale: "x" });
  // Closers with nothing behind them lose nothing.
  assert.deepEqual(parseJsonLeniently('{"title":"x","hooks":[]}}'), { title: "x", hooks: [] });
  assert.deepEqual(parseJsonLeniently('{"title":"x","hooks":[]}],}'), { title: "x", hooks: [] });
  // Prose after the object is not the object's.
  assert.deepEqual(parseJsonLeniently('{"title":"x",} I hope this {helps}'), { title: "x" });
  // Structure nobody owns is a loss, whatever it is.
  assert.equal(parseJsonLeniently('{"beats":[]}, {"kind":"place","text":"The chapel"}]}'), undefined);
  assert.equal(parseJsonLeniently('{"beats":[]} ["a", "b"]}'), undefined);
  assert.equal(parseJsonLeniently('{"beats":[]} "title": "x"}'), undefined, "a key with no comma before it is not read on as one");
  ok("what follows the object is read on when it is its own keys, and makes the reply unreadable when it is anyone else's");
}

// ---- a waypoint is never a beat -------------------------------------------------------
{
  const beat = (words, ...steps) => ({ text: words, waypoints: steps });
  const good = [beat("The thrall walks the shore", step("fight", "The thrall")), beat("The chapel is reached", step("place", "The chapel"))];
  const withLoose = [...good, step("npc", "Ferryman Corl, who rows the party back")];
  const detail = (beats) => text({ beats, title: "The Tide Rises", milestone: "m", finale: "f", bossEvent: null, newEvents: [], newCast: [] });

  assert.equal(parseActDetailJson(detail(good)).beats.length, 2);
  assert.equal(parseActDetailJson(detail(withLoose)), null, "valid JSON with a step among its beats is still no act");
  assert.equal(parseArcExtensionJson(text({ beats: withLoose, finale: "f" })), null);
  assert.equal(parseOpeningActJson(text({ beats: withLoose, events: [] })), null);
  assert.equal(parseSagaJson(text({ premise: "p", act1Beats: withLoose, actPlan: [] }), lengthProfile("short")), null);
  assert.equal(parseArcJson(text({ premise: "p", acts: [{ beats: withLoose }] })), null, "nor inside the older nested shape");
  // A step written as a string of JSON is the same step.
  assert.equal(parseActDetailJson(detail([...good, text(step("item", "Maerin's final letter"))])), null);

  // What is still a beat: a bare sentence, a beat with no steps, and a beat
  // whose model wrote a kind beside its own steps.
  assert.deepEqual(parseActDetailJson(detail(["The thrall walks the shore", "The chapel is reached"])).beats, ["The thrall walks the shore", "The chapel is reached"]);
  assert.equal(parseActDetailJson(detail([{ text: "No steps" }, { text: "Nor here" }])).beats.length, 2);
  assert.equal(parseActDetailJson(detail([{ kind: "narrative", text: "Kind and steps", waypoints: [step("place", "The chapel")] }, good[1]])).beats.length, 2);
  assert.equal(parseActDetailJson(detail([{ kind: "scene", text: "A kind that is no waypoint's" }, good[1]])).beats.length, 2);
  ok("a beats entry with a waypoint's kind and no steps of its own makes the plan unreadable, in every parser that reads beats");
}

// ---- the reply schemas ------------------------------------------------------------------
// The subset of JSON Schema the planners' shapes use, checked the way a
// backend's structured outputs would.
function fits(schema, value, where = "reply") {
  if (schema.anyOf) {
    const tries = schema.anyOf.map((option) => fits(option, value, where));
    return tries.some((problem) => !problem) ? "" : tries[0];
  }
  if (schema.type === "null") return value === null ? "" : `${where}: not null`;
  if (schema.type === "string") {
    if (typeof value !== "string") return `${where}: not a string`;
    return schema.enum && !schema.enum.includes(value) ? `${where}: "${value}" is not one of ${schema.enum.join(", ")}` : "";
  }
  if (schema.type === "integer") return Number.isInteger(value) ? "" : `${where}: not a whole number`;
  if (schema.type === "array") {
    if (!Array.isArray(value)) return `${where}: not a list`;
    return value.map((entry, index) => fits(schema.items, entry, `${where}[${index}]`)).find(Boolean) ?? "";
  }
  if (schema.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return `${where}: not an object`;
    const missing = schema.required.find((key) => !(key in value));
    if (missing) return `${where}: no ${missing}`;
    const extra = Object.keys(value).find((key) => !(key in schema.properties));
    if (extra) return `${where}: ${extra} is not a field`;
    return Object.entries(schema.properties).map(([key, inner]) => fits(inner, value[key], `${where}.${key}`)).find(Boolean) ?? "";
  }
  return `${where}: a schema this check does not read`;
}
function strict(schema, where) {
  if (schema.anyOf) return schema.anyOf.forEach((option) => strict(option, where));
  if (schema.type === "array") return strict(schema.items, `${where}[]`);
  if (schema.type !== "object") return undefined;
  assert.equal(schema.additionalProperties, false, `${where}: allows no other fields`);
  assert.deepEqual(schema.required, Object.keys(schema.properties), `${where}: every field is required, which strict structured outputs ask`);
  for (const [key, inner] of Object.entries(schema.properties)) strict(inner, `${where}.${key}`);
  return undefined;
}

const boss = (name) => ({ name, detail: "x" });
const actPlan = [
  { title: "Water Walkers", place: "Harrowmere and the black lake", milestone: "The party finds the undercroft", boss: boss("The Tide-Spawn"), allies: [], hooks: [] },
  { title: "The Flooded Quarter", place: "The drowned old quarter", milestone: "The party learns the rite", boss: boss("The Wardenless"), allies: [], hooks: [] },
  { title: "The Shattered Chapel", place: "The chapel above the prison", milestone: "The final choice is made", boss: boss("The Tidefather"), allies: [], hooks: [] },
];
const plan = {
  title: "The Drowned Bell of Harrowmere",
  premise: "A bell that should be silent has begun to ring beneath the black lake.",
  stakes: "When the ward breaks, the Tidefather will rise.",
  antagonist: "The Tidefather, a deathless being bound beneath the drowned chapel.",
  actPlan,
  finale: "In the shattered chapel the party must choose.",
  finaleBoss: boss("The Tidefather"),
  cast: [{ name: "Ferryman Corl", role: "old ferryman", agenda: "row one last passenger across" }],
  subArcs: [{ name: "The Ferry Job", goal: "Find out what is pulling people into the water", hook: "The bell is a signal", beats: ["Talk to the families", "Row out at the hour the bell rings"] }],
};
const opening = {
  beats: [
    { text: "The party arrives on the evening ferry", waypoints: [step("place", "Harrowmere ferry house"), step("npc", "Ferryman Corl")] },
    { text: "The residue on the lake points above the old chapel", waypoints: [step("place", "Open lake above the old quarter")] },
    { text: "Three drowned corpses drag swimmers under", waypoints: [step("fight", "The Tide-Spawn")] },
  ],
  events: [{ kind: "ally", name: "Ferryman Corl", detail: "He rows the party out", trigger: "the first time the party asks", actHint: 1 }],
};
// Act 3 as the model should have written it.
const act3 = {
  beats: [
    { text: "A thrall wearing a lost face walks the shore at night", waypoints: [step("place", "Harrowmere waterfront"), step("fight", "The thrall wearing Orsk's face")] },
    { text: "Ferryman Corl rows the party back over the chapel", waypoints: [step("npc", "Ferryman Corl"), step("place", "The shattered chapel")] },
    { text: "The Tidefather rises through the gap in the ward", waypoints: [step("place", "The chapel altar"), step("fight", "The Tidefather")] },
  ],
  title: "The Tide Rises",
  milestone: "The final choice is made",
  finale: "The party decides the Tidefather's fate.",
  bossEvent: { kind: "setpiece", name: "The Tidefather", detail: "It rises through the gap in the ward", trigger: "when the party stands at the altar", actHint: 3 },
  newEvents: [],
  newCast: [],
};

{
  for (const [key, { name, schema }] of Object.entries(PLAN_SCHEMAS)) {
    assert.match(name, /^[a-z_]+$/, `${key}: a name every backend takes`);
    strict(schema, key);
  }
  assert.equal(fits(PLAN_SCHEMAS.saga.schema, plan), "");
  assert.equal(fits(PLAN_SCHEMAS.sequel.schema, { previousResolution: "The ward held.", ...plan }), "");
  assert.equal(fits(PLAN_SCHEMAS.openingAct.schema, opening), "");
  assert.equal(fits(PLAN_SCHEMAS.actDetail.schema, act3), "");
  assert.equal(fits(PLAN_SCHEMAS.actDetail.schema, { ...act3, bossEvent: null }), "");
  assert.equal(fits(PLAN_SCHEMAS.extension.schema, { beats: act3.beats, finale: "f", antagonist: "a", newEvents: [] }), "");
  assert.equal(fits(PLAN_SCHEMAS.replot.schema, { stakes: "s", antagonist: "a", actPlan, finale: "f", finaleBoss: null, keepEvents: ["ev1"], newCast: [] }), "");
  assert.equal(fits(PLAN_SCHEMAS.upgrade.schema, { title: "t", plannedActs: 3, sketches: actPlan, finaleBoss: boss("The Tidefather") }), "");
  assert.equal(fits(PLAN_SCHEMAS.waypointFill.schema, { beats: [{ beat: 10, waypoints: act3.beats[0].waypoints }] }), "");
  // The run's reply, as a backend holding the schema would have refused to write it.
  const loose = { ...act3, beats: [act3.beats[0], step("npc", "Ferryman Corl, who rows the party back")] };
  assert.match(fits(PLAN_SCHEMAS.actDetail.schema, loose), /beats\[1\]: no waypoints/);
  assert.match(fits(PLAN_SCHEMAS.actDetail.schema, { ...act3, beats: [{ ...act3.beats[0], waypoints: [step("scene", "x")] }] }), /"scene" is not one of place, npc, item, objective, fight, narrative/);
  ok("every planner's reply has a schema a strict backend takes, which the good replies fit and the run's broken one does not");
}

// ---- a backend's refusal of the schema names the field to drop ---------------------------
{
  assert.equal(unsupportedParamFromError('{"error":{"message":"Invalid schema for response_format \'act_detail\'","param":"response_format"}}'), "response_format");
  assert.equal(unsupportedParamFromError('{"error":{"message":"bad","param":"response_format.json_schema.schema"}}'), "response_format", "a place inside the schema gives up the whole field, not a leaf that is no field");
  assert.equal(unsupportedParamFromError('{"error":{"message":"bad","param":"text.format.schema"}}'), "text");
  assert.equal(unsupportedParamFromError("Unrecognized request argument supplied: response_format"), "response_format");
  ok("a refused schema is read as a field the next call goes without");
}

// ---- with a database and a scripted model -------------------------------------------------
const requests = [];
const script = { details: [], refuseSchema: false, silentWithSchema: false };
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    if (!req.url.endsWith("/chat/completions")) {
      res.writeHead(404).end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const system = String(body.messages?.[0]?.content ?? "");
    const user = String(body.messages?.[1]?.content ?? "");
    const kinds = [
      ["has finished the current act", "detail"],
      ["closing an act", "recap"],
      ["You plot the secret story saga", "plan"],
      ["writing the opening act", "opening"],
    ];
    const kind = kinds.find(([words]) => system.includes(words))?.[1] ?? "other";
    requests.push({ kind, system, user, format: body.response_format ?? null });
    if (script.refuseSchema && body.response_format) {
      res.writeHead(400, { "Content-Type": "application/json" }).end(text({ error: { message: "This server was built without grammar support: json_schema is not available." } }));
      return;
    }
    if (script.silentWithSchema && body.response_format) {
      res.writeHead(200, { "Content-Type": "application/json" }).end(text({ choices: [{ message: { content: "" }, finish_reason: "stop" }] }));
      return;
    }
    const replies = {
      detail: () => script.details.shift() ?? act3,
      recap: () => ({ title: "The Flooded Quarter", recap: "You learned the rite." }),
      plan: () => plan,
      opening: () => opening,
      other: () => "{}",
    };
    const content = replies[kind]();
    res.writeHead(200, { "Content-Type": "application/json" }).end(text({ choices: [{ message: { content: typeof content === "string" ? content : text(content) }, finish_reason: "stop" }] }));
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, setCampaignStatus, setStoryArc, updateStorySettings } = await import("../src/lib/db/campaigns.ts");
const { createSheet } = await import("../src/lib/db/sheets.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { ensureOpenChapter } = await import("../src/lib/db/chapters.ts");
const { generateStoryArc, planExhaustedArc } = await import("../src/lib/dm/arc.ts");

const lead = createUser(`lead${randomBytes(3).toString("hex")}`, "x", { isAdmin: true });
// Each table has a storyteller of its own (a model name of its own), so a
// schema one of them refused is still sent to the next.
let tables = 0;
function table(title, arc) {
  tables += 1;
  const campaign = createCampaign(lead.id, { title, description: "A test of the plan.", theme: "a drowned town", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: { ttsEnabled: false, campaignLength: "short" } });
  updateStorySettings(campaign.id, { textProvider: "custom", customBaseUrl: `http://127.0.0.1:${server.address().port}/v1`, customModel: `fake-${tables}`, imageGenerationEnabled: false, autoImages: false });
  setCampaignStatus(campaign.id, "active");
  createSheet(campaign.id, lead.id, 1, createSheetSchema.parse({
    name: "Grusha Ashtusk", race: "half_orc", class: "barbarian", abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 }, maxHp: 14, ac: 14,
    hitDice: { die: "d12", total: 1, spent: 0 },
    proficiencies: { saves: ["str", "con"], skills: ["athletics"], languages: ["common"], tools: [], armor: [], weapons: [] },
  }));
  if (arc) {
    setStoryArc(campaign.id, arc);
  }
  ensureOpenChapter(campaign.id);
  return { id: campaign.id, arc: () => getCampaignById(campaign.id).storyArc };
}
const sent = (kind) => requests.filter((request) => request.kind === kind);
// The saga with its first `acts` acts played out and the next still a sketch.
function playedThrough(acts) {
  let arc = sagaWithOpeningAct(parseSagaPlanJson(text(plan), lengthProfile("short")), parseOpeningActJson(text(opening)), lengthProfile("short"));
  const finish = () => {
    while (arc.beats.some((beat) => beat.status === "active")) {
      arc = completeBeat(arc, arc.beats.findIndex((beat) => beat.status === "active") + 1).arc;
    }
  };
  finish();
  for (let act = 2; act <= acts; act += 1) {
    arc = applyActDetail(arc, parseActDetailJson(text({ ...act3, title: actPlan[act - 1].title, bossEvent: null, beats: act3.beats.map((entry) => ({ ...entry, text: `${entry.text} (act ${act})` })) })));
    finish();
  }
  return arc;
}
const { applyActDetail } = await import("../src/lib/dm/arc-logic.ts");

try {
  // ---- the run's act 3: asked for again, and the act that comes back has its ending ----
  {
    const game = table("Broken act three", playedThrough(2));
    requests.length = 0;
    script.details = [BROKEN_ACT_3, act3];
    assert.equal(await planExhaustedArc(game.id), true);
    assert.equal(sent("detail").length, 2, "the broken reply cost one more call");
    assert.doesNotMatch(sent("detail")[0].user, /could not be read/);
    assert.match(sent("detail")[1].user, /Your last reply could not be read: it was not one well-formed JSON object of the shape asked for\. Write it again, whole\./);
    const beats = game.arc().beats.filter((beat) => beat.act === 3);
    assert.deepEqual(beats.map((beat) => beat.text), act3.beats.map((beat) => beat.text), "the act kept is the one written whole");
    assert.ok(beats.at(-1).waypoints.some((waypoint) => waypoint.kind === "fight" && /Tidefather/.test(waypoint.text)), "and its last beat faces the villain");
    assert.equal(game.arc().finale, act3.finale, "with the finale the broken reply's tail had lost");
    ok("act 3 of the run: the damaged plan is asked for again and the act has its ending");
  }

  // ---- twice unreadable: nothing is patched together, and the next close asks again ------
  {
    const before = playedThrough(2);
    const game = table("Broken twice", before);
    requests.length = 0;
    script.details = [BROKEN_ACT_3, BROKEN_ACT_3];
    assert.equal(await planExhaustedArc(game.id), false);
    assert.equal(sent("detail").length, 2, "one retry, never a loop");
    assert.equal(game.arc().acts, 2, "no act was made of the damage");
    assert.deepEqual(game.arc().beats.map((beat) => beat.text), before.beats.map((beat) => beat.text));
    ok("a plan damaged twice leaves the arc as it was, for the next ask");
  }

  // ---- the schema goes with every planner call ---------------------------------------------
  {
    const game = table("Schema sent", playedThrough(2));
    requests.length = 0;
    script.details = [];
    await planExhaustedArc(game.id);
    const format = sent("detail")[0].format;
    assert.equal(format.type, "json_schema");
    assert.equal(format.json_schema.name, "act_detail");
    assert.equal(format.json_schema.strict, true);
    assert.deepEqual(format.json_schema.schema, PLAN_SCHEMAS.actDetail.schema);

    const fresh = table("Schema on a fresh saga", null);
    requests.length = 0;
    await generateStoryArc(fresh.id);
    assert.equal(sent("plan")[0].format.json_schema.name, "saga_plan");
    assert.equal(sent("opening")[0].format.json_schema.name, "opening_act");
    assert.equal(fresh.arc().beats.length, 3);
    ok("each planner call carries the schema of its own reply");
  }

  // ---- a backend that will not take a schema is asked without one, from then on ----------
  {
    const game = table("Schema refused", playedThrough(1));
    requests.length = 0;
    script.details = [];
    script.refuseSchema = true;
    assert.equal(await planExhaustedArc(game.id), true, "the act is planned all the same");
    assert.deepEqual(sent("detail").map((request) => Boolean(request.format)), [true, false], "refused once, then asked without");
    assert.equal(game.arc().acts, 2);
    // The next act, same storyteller: the refusal is remembered.
    let arc = game.arc();
    while (arc.beats.some((beat) => beat.status === "active")) {
      arc = completeBeat(arc, arc.beats.findIndex((beat) => beat.status === "active") + 1).arc;
    }
    setStoryArc(game.id, arc);
    requests.length = 0;
    assert.equal(await planExhaustedArc(game.id), true);
    assert.deepEqual(sent("detail").map((request) => Boolean(request.format)), [false], "and never sent it again");
    script.refuseSchema = false;

    // One whose grammar leaves the model nothing to write answers 200 with
    // no text: no refusal to read, so the planner's own call asks again.
    const silent = table("Schema leaves it silent", playedThrough(1));
    requests.length = 0;
    script.silentWithSchema = true;
    assert.equal(await planExhaustedArc(silent.id), true);
    assert.deepEqual(sent("detail").map((request) => Boolean(request.format)), [true, false]);
    assert.doesNotMatch(sent("detail")[1].user, /could not be read/, "the model wrote nothing wrong: it is asked as it was, without the schema");
    script.silentWithSchema = false;
    ok("a storyteller without structured outputs still plans, and pays for the refusal once");
  }

  console.log(`test-arc-plan-shape: ${passed} checks passed`);
} finally {
  server.close();
  removeTempDir(dir);
}
