// Does a fight open with everyone where the story has them, as far off, as
// unnoticed and under the sky or a roof as it says? The openings of
// scripts/lib/placement-cases.mjs, each with a known answer, played on a real
// model and scored on the fight the engine then holds: who is in the order,
// who comes in through a door, who is not at it. NOT part of npm test: it needs
// a running model.
//
// Two builds are compared by running this one script over each checkout, so
// nothing in the app has to know it is being measured:
//
//   node scripts/score-fight-placement.mjs --model <name> --url <server>/v1 --root ../before --label before --out /tmp/placement --runs 3
//   node scripts/score-fight-placement.mjs --model <name> --url <server>/v1 --label after --out /tmp/placement --runs 3
//   node scripts/score-fight-placement.mjs --compare /tmp/placement/before.json /tmp/placement/after.json
//
//   options: --only <id>    cases whose id holds this, or one of several with commas
//            --set apart    only those with somebody to be elsewhere, or
//            --set opens    only those told how far off, unseen and where
//            --context N    the window the prompt packs against, where the
//                           server does not tell the app its own. Too small a
//                           one drops the story from the prompt, and then no
//                           narrator could answer: such openings are counted
//            --reader       ask only the app's own question, with no narrator:
//                           seconds a case, for working on its wording
//            --whole        play each turn to its end; else the narrator's
//                           replies after the fight opens are answered here,
//                           since they say nothing of who stands where.
//                           Whole turns also show what the question costs the
//                           narrator after it, on a server with one slot whose
//                           kept prompt it pushes out
//            --key KEY      the server's API key (default OPENAI_COMPAT_API_KEY)
//            --list         the cases
//
// The seconds are from the player's line to the open fight, the question
// included. One run at a time on a server, or they measure each other.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { register } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { HEROES, kitOf, OPENING_CASES, openingFaults, PLACEMENT_CASES } from "./lib/placement-cases.mjs";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const CASES = [...PLACEMENT_CASES, ...OPENING_CASES];

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: "string", default: process.env.OPENAI_COMPAT_BASE_URL || "http://127.0.0.1:8001/v1" },
    model: { type: "string", default: "" },
    key: { type: "string", default: process.env.OPENAI_COMPAT_API_KEY || "" },
    root: { type: "string", default: path.resolve(import.meta.dirname, "..") },
    runs: { type: "string", default: "1" },
    only: { type: "string", default: "" },
    set: { type: "string", default: "" },
    label: { type: "string", default: "" },
    out: { type: "string", default: "" },
    context: { type: "string", default: "" },
    reader: { type: "boolean", default: false },
    whole: { type: "boolean", default: false },
    compare: { type: "boolean", default: false },
    list: { type: "boolean", default: false },
  },
});

const ROWS = [
  ["played", "Openings played"],
  ["noFight", "No fight was opened"],
  ["right", "Everyone where the story has them"],
  ["missed", "Heroes apart in the story, fielded in the room"],
  ["keptOut", "Heroes in the room, kept from the fight"],
  ["wrongKind", "Heroes apart, the wrong way (door or no way through)"],
  ["opens", "Openings told of in full (distance, hiding, ground)"],
  ["opensRight", "… opened as told, all of it"],
  ["distance", "… wrong distance to the nearest enemy"],
  ["farther", "… a hero who hangs back stood with the rest, or one who does not sent back"],
  ["foesFarther", "… a second group of enemies missed or made up (--reader)"],
  ["alone", "… somebody away from the party stood beside it, or the other way (--reader)"],
  ["unseen", "… wrong heroes counted as unnoticed"],
  ["noticed", "… a hidden hero counted as noticed, or one who came out as still hidden (--reader)"],
  ["told", "… more or fewer enemies counted than the story has (--reader)"],
  ["ambush", "… enemies' ambush missed or made up"],
  ["ground", "… a roof where the story has the sky, or the other way"],
  ["refused", "start_encounter calls refused"],
  ["medianSeconds", "Median seconds to the open fight"],
  ["worstSeconds", "Worst seconds to the open fight"],
  ["medianQuestion", "… of which the app's question, median"],
  ["medianHeldUp", "… and what the fight waited for it, median"],
  ["medianTurn", "Median seconds of the whole turn (--whole)"],
  ["promptTokens", "Narrator's first request, tokens (as the app counts them)"],
  ["toolTokens", "… of which tools"],
  ["storyCut", "Openings whose story the narrator was not sent whole"],
];

if (args.list) {
  for (const entry of CASES) {
    console.log(`${entry.id.padEnd(24)} ${Object.entries(entry.apart).map(([name, { how }]) => `${name}: ${how}`).join(", ") || (entry.opens ? JSON.stringify(entry.opens) : "everyone there")}`);
  }
  process.exit(0);
}

if (args.compare) {
  const reports = positionals.map((file) => JSON.parse(fs.readFileSync(file, "utf8")));
  if (!reports.length) {
    console.error("--compare needs report files");
    process.exit(2);
  }
  const line = (cells) => console.log(`| ${cells.join(" | ")} |`);
  line(["", ...reports.map((report) => report.label)]);
  line(["---", ...reports.map(() => "---")]);
  for (const [key, title] of ROWS) {
    line([title, ...reports.map((report) => report.summary[key] ?? "–")]);
  }
  console.log("");
  line(["case, runs right", ...reports.map((report) => report.label)]);
  line(["---", ...reports.map(() => "---")]);
  for (const id of new Set(reports.flatMap((report) => report.results.map((each) => each.id)))) {
    line([id, ...reports.map((report) => {
      const played = report.results.filter((each) => each.id === id);
      return played.length ? `${played.filter((each) => each.right && !each.faults?.length).length}/${played.length}` : "–";
    })]);
  }
  process.exit(0);
}

if (!args.model) {
  console.error("--model is required (or --list, --compare)");
  process.exit(2);
}
const cases = (args.set === "opens" ? OPENING_CASES : args.set === "apart" ? PLACEMENT_CASES : CASES).filter((entry) => args.only.split(",").some((part) => entry.id.includes(part)));
if (!cases.length) {
  console.error(`--only ${args.only} matches no case; see --list`);
  process.exit(2);
}
const RUNS = Math.max(1, Number.parseInt(args.runs, 10) || 1);
const LABEL = args.label || args.model;
const ROOT = path.resolve(args.root);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-score-placement-"));
process.env.SQLITE_DB_PATH = path.join(dir, "score.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
// The fight's opening alone is measured, so nothing is sent ahead of the next
// turn, and nothing is read aloud.
process.env.DM_TURN_WARMUP = "0";
process.env.TTS_PROVIDER = "off";
if (args.context) process.env.OPENAI_COMPAT_CONTEXT = args.context;

const at = (file) => pathToFileURL(path.join(ROOT, file)).href;
register(at("scripts/lib/register-alias.mjs"));
globalThis.__odmEmbedderPromise = Promise.resolve((texts) => Promise.resolve({ tolist: () => texts.map(() => new Array(384).fill(0.1)) }));
const { createUser } = await import(at("src/lib/db/users.ts"));
const { allocateSeq, createCampaign, getCampaignById, setCampaignStatus, updateStorySettings } = await import(at("src/lib/db/campaigns.ts"));
const { createSheet } = await import(at("src/lib/db/sheets.ts"));
const { createSheetSchema } = await import(at("src/lib/schemas/sheet.ts"));
const { insertCampaignMessage, listRecentMessages } = await import(at("src/lib/db/messages.ts"));
const { listNpcs, upsertNpc } = await import(at("src/lib/db/npcs.ts"));
const { handleNpcState } = await import(at("src/lib/dm/npc-state-tools.ts"));
const { setLocationLinks, upsertCurrentLocation } = await import(at("src/lib/db/locations.ts"));
const { getBattleMapForEncounter, listTokens } = await import(at("src/lib/db/battle-maps.ts"));
const { insertRoll, listRecentRolls } = await import(at("src/lib/db/rolls.ts"));
const { rollSkill } = await import(at("src/lib/roll-parts.ts"));
const { sceneTheme, tilesBetweenSides } = await import(at("src/lib/battlemap/generate.ts"));
const { getActiveEncounter } = await import(at("src/lib/db/encounters.ts"));
const { getDmTurn, getLatestDmTurnId } = await import(at("src/lib/db/dm-turns.ts"));
const { estimateTokens } = await import(at("src/lib/dm/context-budget.ts"));
const { startDmTurn } = await import(at("src/lib/dm/turn.ts"));
const placing = args.reader ? await import(at("src/lib/dm/fight-placement.ts")) : null;

// ---- the server in between ------------------------------------------------------
// Every request goes on to the model as it came. What is kept of it is what it
// was for, how long it took and what it was sent.
const QUESTION = "A fight is breaking out in a tabletop game.";
let seen = [];
let fightIsOpen = () => false;
// Looks at the board when the fight has just opened: at the narrator's next
// request, before what it does next has moved anybody.
let look = () => {};
const upstream = new URL(args.url);

function answerHere(res, streamed) {
  const told = "Steel rings out, and the fight is on.";
  if (!streamed) {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "{}" } }] }));
    return;
  }
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: told }, finish_reason: null }] })}\n\n`);
  res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
  res.end("data: [DONE]\n\n");
}

// The answer to the question as the model wrote it, for reading a wrong one.
function replyText(body) {
  try {
    return String(JSON.parse(body).choices?.[0]?.message?.content ?? "");
  } catch {
    return body;
  }
}

const between = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", async () => {
    const sent = Buffer.concat(chunks);
    const chat = req.url.endsWith("/chat/completions") ? JSON.parse(sent.toString("utf8")) : null;
    if (chat) look();
    if (chat && !args.whole && fightIsOpen()) {
      answerHere(res, chat.stream === true);
      return;
    }
    const started = Date.now();
    const stop = new AbortController();
    const got = [];
    res.on("close", () => stop.abort());
    try {
      const headers = Object.fromEntries(Object.entries(req.headers).filter(([name]) => !["host", "connection", "content-length", "accept-encoding"].includes(name)));
      const answer = await fetch(new URL(req.url, upstream.origin), { method: req.method, headers, signal: stop.signal, ...(sent.length ? { body: sent } : {}) });
      res.writeHead(answer.status, { "Content-Type": answer.headers.get("content-type") ?? "application/json" });
      for await (const chunk of answer.body ?? []) {
        res.write(chunk);
        got.push(chunk);
      }
      res.end();
    } catch (error) {
      if (!res.headersSent) res.writeHead(502);
      res.end(String(error));
    }
    if (chat) {
      const kind = Array.isArray(chat.tools) && chat.tools.length ? "narrator" : String(chat.messages?.[0]?.content ?? "").startsWith(QUESTION) ? "question" : "reader";
      seen.push({ kind, started, ended: Date.now(), reply: kind === "question" ? replyText(Buffer.concat(got).toString("utf8")) : "", ms: Date.now() - started, tools: estimateTokens(JSON.stringify(chat.tools ?? [])), messages: estimateTokens(JSON.stringify(chat.messages)), text: chat.messages.map((message) => (typeof message.content === "string" ? message.content : JSON.stringify(message.content ?? ""))).join("\n") });
    }
  });
});
await new Promise((resolve) => between.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${between.address().port}${upstream.pathname.replace(/\/$/, "")}`;

// ---- a table --------------------------------------------------------------------
function sheet(name, cls, abilities) {
  return createSheetSchema.parse({
    name,
    race: "human",
    class: cls,
    abilities,
    maxHp: 24,
    ac: 15,
    hitDice: { die: "d8", total: 3, spent: 0 },
    proficiencies: { saves: ["dex", "int"], skills: ["perception", "athletics"], languages: ["common"], tools: [], armor: [], weapons: ["shortsword"] },
    equipment: kitOf(name),
    gold: 12,
  });
}
const CLASSES = { Avery: ["rogue", { str: 10, dex: 17, con: 13, int: 12, wis: 12, cha: 11 }], Bram: ["fighter", { str: 16, dex: 12, con: 15, int: 9, wis: 11, cha: 10 }], Cora: ["fighter", { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 10 }] };

function seat(entry) {
  // An admin's campaign alone runs on a backend address of its own.
  const lead = createUser(`lead${randomBytes(4).toString("hex")}`, "x", { isAdmin: true });
  const campaign = createCampaign(lead.id, { title: entry.place, description: "Bandits have stolen a village's seed grain.", theme: "low fantasy", maxPlayers: 4, startingLevel: 3, difficulty: "normal", gameSettings: { ttsEnabled: false, ...(entry.language ? { tableLanguage: entry.language } : {}) } });
  updateStorySettings(campaign.id, { textProvider: "custom", customBaseUrl: baseUrl, customModel: args.model, customApiKey: args.key, imageGenerationEnabled: false, autoImages: false });
  setCampaignStatus(campaign.id, "active");
  const heroes = Object.fromEntries(HEROES.map((name, index) => {
    const user = index ? createUser(`${name.toLowerCase()}${randomBytes(4).toString("hex")}`, "x") : lead;
    return [name, { user, sheet: createSheet(campaign.id, user.id, 3, sheet(name, ...CLASSES[name])) }];
  }));
  const here = upsertCurrentLocation({ campaignId: campaign.id, name: entry.place });
  if (entry.bed) setLocationLinks(here.id, { ambience: { bed: entry.bed, music: "" } });
  for (const name of entry.npcs ?? []) {
    upsertNpc({ campaignId: campaign.id, name, attitude: "friendly" });
    handleNpcState(getCampaignById(campaign.id), JSON.stringify({ name, withParty: true }));
  }
  // Whoever lies hidden has rolled for it, as at a table, just before the last
  // thing the GM told; so has one who has come out since (the opening's `crept`).
  const lastTold = entry.story.findLastIndex(([who]) => who === "GM");
  const crept = args.reader && entry.opens ? [...new Set([...(entry.opens.unseen ?? []), ...(entry.opens.crept ?? [])])].filter((name) => heroes[name]) : [];
  for (const [index, [who, content]] of entry.story.entries()) {
    if (index === lastTold) {
      for (const name of crept) {
        insertRoll({ campaignId: campaign.id, characterId: heroes[name].sheet.id, requestedBy: "dm", kind: "skill_check", detail: "Stealth check", parts: { used: { kind: "skill", key: "stealth" } }, result: { expression: "1d20+5", advantage: "none", total: 19, dice: [14], rolls: [14], modifier: 5 } });
      }
      if (crept.length) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
    const hero = heroes[who];
    insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), authorType: hero ? "player" : "dm", userId: hero?.user.id ?? null, characterId: hero?.sheet.id ?? null, content, ...(hero ? {} : { speech: [] }) });
  }
  return { campaignId: campaign.id, heroes };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Where the fight has each hero. One whose turn came first is through the door
// before the call has answered, which the log line of it tells.
function standing(campaignId, heroes) {
  const fight = getActiveEncounter(campaignId);
  if (!fight) {
    return null;
  }
  const said = listRecentMessages(campaignId, 40).filter((line) => line.authorType === "system").map((line) => line.content).join("\n");
  return Object.fromEntries(Object.entries(heroes).map(([name, hero]) => [name, fight.awayIds.includes(hero.sheet.id) ? "cut_off" : (fight.legendary.door ?? []).includes(hero.sheet.id) || said.includes(`${name} opens the door and comes into the fight.`) ? "door" : "here"]));
}

const roofed = (theme) => theme === "interior" || theme === "cave";

// How the board has the fight open, the moment it does: before anyone moves.
function opened(campaignId, heroes) {
  const fight = getActiveEncounter(campaignId);
  const map = fight && getBattleMapForEncounter(fight.id);
  if (!map) {
    return null;
  }
  const tokens = listTokens(map.id);
  const party = new Map(Object.entries(heroes).map(([name, hero]) => [name, tokens.find((token) => token.refId === hero.sheet.id)]).filter(([, token]) => token));
  const foes = tokens.filter((token) => token.kind === "enemy");
  const feet = (list) => (list.length && foes.length ? tilesBetweenSides(list, foes) * 5 : null);
  const nearest = feet([...party.values()]);
  // Whoever's Stealth was rolled for the opening was counted as unnoticed.
  const crept = listRecentRolls(campaignId, 60).filter((roll) => rollSkill(roll, ["stealth"]));
  return {
    feet: nearest,
    // A party stands up to a board's height apart, which is sixty feet.
    farther: Object.fromEntries([...party].map(([name, token]) => [name, feet([token])]).filter(([, own]) => own >= nearest + 65)),
    unseen: Object.entries(heroes).filter(([, hero]) => crept.some((roll) => roll.characterId === hero.sheet.id)).map(([name]) => name),
    sprungOn: crept.some((roll) => !roll.characterId),
    roofed: roofed(map.theme),
    board: `${map.width}x${map.height} ${map.theme}`,
  };
}

async function playTurn(entry) {
  const { campaignId, heroes } = seat(entry);
  seen = [];
  let openedAfter = null;
  let opens = null;
  const started = Date.now();
  fightIsOpen = () => Boolean(getActiveEncounter(campaignId));
  look = () => { opens ??= opened(campaignId, heroes); };
  const turn = startDmTurn(campaignId).then(() => null, (error) => String(error?.message ?? error));
  let failed;
  void turn.then((error) => { failed = error; });
  while (failed === undefined && openedAfter === null) {
    await wait(50);
    openedAfter = fightIsOpen() ? Date.now() - started : null;
    look();
  }
  const error = await turn;
  const wholeMs = args.whole ? Date.now() - started : null;
  const conversation = getDmTurn(getLatestDmTurnId(campaignId))?.conversation ?? [];
  const calls = new Map(conversation.flatMap((message) => (message.tool_calls ?? []).map((call) => [call.id, call.function])));
  const refused = conversation.filter((message) => message.role === "tool" && calls.get(message.tool_call_id)?.name === "start_encounter" && /"error"/.test(String(message.content))).length;
  return { got: standing(campaignId, heroes), opens, ms: openedAfter, wholeMs, error, refused, opening: [...calls.values()].find((call) => call.name === "start_encounter")?.arguments ?? "" };
}

async function askOnly(entry) {
  const { campaignId, heroes } = seat(entry);
  seen = [];
  fightIsOpen = () => false;
  look = () => {};
  const started = Date.now();
  const call = { enemies: [{ monster: "bandit", count: 2 }], summary: "Bandits attack" };
  const placed = JSON.parse(await placing.placeFighters(getCampaignById(campaignId), { id: "score", actor: "ai", conversation: [] }, "start_encounter", JSON.stringify(call)));
  const got = Object.fromEntries(Object.entries(heroes).map(([name, hero]) => [name, placed.absent?.includes(hero.sheet.id) ? "cut_off" : placed.behindDoor?.includes(hero.sheet.id) ? "door" : "here"]));
  const cast = listNpcs(campaignId);
  const named = (id) => Object.entries(heroes).find(([, hero]) => hero.sheet.id === id)?.[0] ?? cast.find((npc) => npc.id === id)?.name;
  const opens = {
    feet: placed.distanceFeet ?? 0,
    farther: Object.fromEntries((placed.farther ?? []).map((each) => [named(each.who), each.feet])),
    // A build that does not ask leaves it out, and is told 0.
    foesFarther: Math.max(0, ...(placed.foesFarther ?? []).map((each) => each.feet)),
    alone: (placed.onTheirOwn ?? []).map((each) => named(each.who)),
    unseen: (placed.unseen ?? []).map(named),
    // Only a build that asks who was noticed is scored on it.
    ...(placed.noticed ? { noticed: placed.noticed.map(named) } : {}),
    told: (placed.foeGroups ?? []).reduce((total, group) => total + group.count, 0),
    groups: placed.foeGroups,
    sprungOn: placed.ambush === "enemies",
    light: placed.foeLight ?? "",
    size: placed.room ?? "",
    roofed: placed.scene || entry.bed ? roofed(sceneTheme(placed.scene ?? entry.bed)) : false,
  };
  return { got, opens, ms: Date.now() - started, error: seen.length ? null : "the question was never asked", refused: 0, opening: "" };
}

// How long the fight waited on the question after the narrator's call was
// written: the part of it nothing else was done in.
function heldUp() {
  const asked = seen.filter((each) => each.kind === "question");
  if (!asked.length) {
    return 0;
  }
  const ended = Math.max(...asked.map((each) => each.ended));
  const written = seen.filter((each) => each.kind === "narrator" && each.started < ended).sort((a, b) => a.started - b.started).at(-1);
  return written ? Math.max(0, ended - Math.max(written.ended, asked[0].started)) / 1000 : 0;
}

function scored(entry, run, { got, opens = null, ms, wholeMs = null, error, refused, opening }) {
  const want = Object.fromEntries(HEROES.map((name) => [name, entry.apart[name]?.how ?? "here"]));
  const count = (test) => (got ? HEROES.filter((name) => test(want[name], got[name])).length : 0);
  const narrator = seen.find((each) => each.kind === "narrator");
  return {
    id: entry.id,
    run,
    got,
    right: Boolean(got) && HEROES.every((name) => want[name] === got[name]),
    missed: count((should, is) => should !== "here" && is === "here"),
    keptOut: count((should, is) => should === "here" && is !== "here"),
    wrongKind: count((should, is) => should !== "here" && is !== "here" && should !== is),
    refused,
    opens,
    faults: entry.opens && got ? (opens ? openingFaults(entry.opens, opens) : ["no board"]) : [],
    seconds: ms === null ? null : Math.round(ms / 100) / 10,
    turnSeconds: wholeMs === null ? null : Math.round(wholeMs / 100) / 10,
    question: seen.filter((each) => each.kind === "question").reduce((sum, each) => sum + each.ms, 0) / 1000,
    heldUp: heldUp(),
    storyCut: narrator && !entry.story.every(([, words]) => narrator.text.includes(words)) ? 1 : 0,
    toolTokens: narrator?.tools ?? 0,
    promptTokens: narrator ? narrator.tools + narrator.messages : 0,
    opening,
    reply: seen.filter((each) => each.kind === "question").map((each) => each.reply).join("\n"),
    error,
  };
}

const median = (values) => {
  const sorted = values.filter((value) => typeof value === "number").sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
};

// The turn loop's own lines are not the record; the line per case is.
const say = console.log;
console.log = console.warn = console.error = console.info = () => {};
say(`${LABEL}: ${cases.length} opening(s) x ${RUNS} run(s), ${args.reader ? "the question alone" : "whole openings"}, checkout ${ROOT}`);
const results = [];
for (let run = 1; run <= RUNS; run += 1) {
  for (const entry of cases) {
    const result = scored(entry, run, await (args.reader ? askOnly(entry) : playTurn(entry)));
    results.push(result);
    const told = result.faults.length ? `  wrong: ${result.faults.join(", ")}` : "";
    const where = result.got ? Object.entries(result.got).filter(([, how]) => how !== "here").map(([name, how]) => `${name} ${how}`).join(", ") || "everyone there" : "no fight";
    say(`  run ${run} ${entry.id.padEnd(18)} ${(result.right ? "right" : "WRONG").padEnd(6)} ${String(result.seconds ?? "–").padStart(6)}s  ${where}${told}${result.error ? `  [${result.error.slice(0, 120)}]` : ""}`);
  }
}
const toldOf = results.filter((each) => cases.find((entry) => entry.id === each.id)?.opens);
const faulty = (kind) => toldOf.filter((each) => each.faults.includes(kind)).length;
const sum = (key) => results.reduce((total, each) => total + each[key], 0);
const seconds = results.map((each) => each.seconds).filter((value) => value !== null);
const summary = {
  played: results.length,
  noFight: results.filter((each) => !each.got).length,
  right: results.filter((each) => each.right).length,
  missed: sum("missed"),
  keptOut: sum("keptOut"),
  wrongKind: sum("wrongKind"),
  opens: toldOf.length,
  opensRight: toldOf.filter((each) => each.got && !each.faults.length).length,
  ...Object.fromEntries(["distance", "farther", "foesFarther", "alone", "unseen", "noticed", "told", "ambush", "ground"].map((kind) => [kind, faulty(kind)])),
  refused: sum("refused"),
  medianSeconds: median(seconds),
  worstSeconds: seconds.length ? Math.max(...seconds) : null,
  medianQuestion: median(results.map((each) => each.question)),
  medianHeldUp: median(results.map((each) => each.heldUp)),
  medianTurn: median(results.map((each) => each.turnSeconds)),
  promptTokens: median(results.map((each) => each.promptTokens)),
  toolTokens: median(results.map((each) => each.toolTokens)),
  storyCut: sum("storyCut"),
};
say("");
for (const [key, title] of ROWS) say(`${title}: ${summary[key] ?? "–"}`);
if (summary.storyCut) say("The window is too small for the story: give --context the server's own, or these runs say nothing of the narrator.");
if (args.out) {
  fs.mkdirSync(args.out, { recursive: true });
  const file = path.join(args.out, `${LABEL.replace(/[^\w.-]+/g, "_")}.json`);
  fs.writeFileSync(file, `${JSON.stringify({ label: LABEL, model: args.model, runs: RUNS, finishedAt: new Date().toISOString(), summary, results }, null, 2)}\n`);
  say(`report: ${file}`);
}
between.close();
removeTempDir(dir);
process.exit(0);
