// A live smoke test of the DM turn loop against a real local model.
//
// Plays a short scripted campaign (the smoke-openai.mjs story: a ford, a
// skill check, bandits, an attack, a job offer) through the real turn machine
// on a throwaway database, several times over, and reports per turn what the
// model actually did: how many calls it took, which tools it called, whether
// the table ended on the empty-turn line (and why), whether the tool-leak
// rescue fired and recovered, and whether the narration carries anything a
// player should never read (tool JSON, tool names, system notes, template
// tokens, grid coordinates, degenerate text), and whether it reads the dice
// back as figures (scripts/lib/narration-figures.mjs). Checks are soft: a
// weak turn is recorded, not fatal, so one run measures the whole campaign.
//
// Not part of `npm test`: it needs a running model and takes minutes per run.
// Unlike smoke-openai.mjs it spends nothing and checks behaviour, not a bill.
//
// Usage:
//   node scripts/smoke-local.mjs --url http://127.0.0.1:8000/v1 --model gpt-oss-120b [--runs 6]
//   node scripts/smoke-local.mjs --provider local --model gemma4:31b-it-qat [--runs 6]
//       (Ollama native API at OLLAMA_BASE_URL; LOCAL_TEXT_CONTEXT caps num_ctx)
//   options: --turns N (how many of the scenario's turns to play, default all)
//            --scenario ford|town|skirmish|split|camp|rollask|sneak|gallery|corridor|questions|rests|refusals|stall|apart
//            (questions, rests and refusals measure how often a model spends on
//            a line that only asks, tells a rest or a journey with no call, and
//            tells a refused call as done: scripts/lib/smoke-measure.mjs; the ford's five turns, the
//            town's eight: arrival, an NPC, persuasion, a purchase, stealth, a
//            fight, attacks; the skirmish's nine, a fight over several rounds;
//            the split's five, a party that splits up, acts in two places
//            at once and comes back together; or the camp's seven, a fight
//            with two of the people a place holds and a look back at the rest;
//            or apart's three, a fight over a shut trapdoor, with a beast that
//            fights beside the party and a bound prisoner in the room)
//            --label NAME  --out DIR (writes <label>.json)
//            --context N (the window the prompt packs against; custom provider)
//            --key KEY (the custom provider's API key, default OPENAI_COMPAT_API_KEY;
//            the server only sends that env key to OPENAI_COMPAT_BASE_URL itself)
//   node scripts/smoke-local.mjs --compare a.json b.json [...]   side-by-side summary
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { parseArgs } from "node:util";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";
import { figuresIn } from "./lib/narration-figures.mjs";
import { QUESTIONS, RESTS, REFUSALS, callsIn, measuredParty, setTable, stateChanges, systemNotesIn, tableState } from "./lib/smoke-measure.mjs";

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    provider: { type: "string", default: "custom" },
    url: { type: "string", default: process.env.OPENAI_COMPAT_BASE_URL || "http://127.0.0.1:8001/v1" },
    model: { type: "string", default: "" },
    runs: { type: "string", default: "1" },
    turns: { type: "string", default: "" },
    scenario: { type: "string", default: "ford" },
    label: { type: "string", default: "" },
    out: { type: "string", default: "" },
    context: { type: "string", default: "" },
    key: { type: "string", default: process.env.OPENAI_COMPAT_API_KEY || "" },
    compare: { type: "boolean", default: false },
  },
});

// ---- report comparison -------------------------------------------------------
const METRICS = [
  ["turns", "Turns"],
  ["empty", "Turns ending on the empty-turn line"],
  ["emptyCauses", "… by cause"],
  ["emptyRetries", "Empty replies asked again"],
  ["rescueOk", "Tool-leak rescues that recovered"],
  ["rescueEmpty", "Tool-leak rescues that came back empty"],
  ["artifacts", "Turns whose narration shows an artifact"],
  ["artifactKinds", "… by kind"],
  ["figures", "Turns whose story states a game figure"],
  ["figureKinds", "… by kind"],
  ["softFails", "Scripted expectations missed"],
  ["calls", "Model calls"],
  ["meanSeconds", "Mean seconds per turn"],
];

function formatValue(value) {
  // A report from an older script has no entry for a newer metric.
  if (value === undefined) return "–";
  if (value && typeof value === "object") {
    const entries = Object.entries(value);
    return entries.length ? entries.map(([key, count]) => `${key} ${count}`).join(", ") : "none";
  }
  return String(value);
}

if (args.compare) {
  const reports = positionals.map((file) => JSON.parse(fs.readFileSync(file, "utf8")));
  assert.ok(reports.length > 0, "--compare needs report files");
  const header = ["", ...reports.map((report) => `${report.label} (${report.version})`)];
  console.log(`| ${header.join(" | ")} |`);
  console.log(`|${header.map(() => "---").join("|")}|`);
  for (const [key, title] of METRICS) {
    console.log(`| ${title} | ${reports.map((report) => formatValue(report.summary[key])).join(" | ")} |`);
  }
  process.exit(0);
}

assert.ok(args.model, "--model is required");
const PROVIDER = args.provider;
assert.ok(PROVIDER === "custom" || PROVIDER === "local", "--provider is custom or local");
const RUNS = Math.max(1, Number.parseInt(args.runs, 10) || 1);
const LABEL = args.label || args.model;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-smoke-local-"));
process.env.SQLITE_DB_PATH = path.join(dir, "smoke.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
if (args.context) process.env.OPENAI_COMPAT_CONTEXT = args.context;
// The per-call record comes from the turn loop's own debug lines.
process.env.DM_DEBUG = "1";

register("./lib/register-alias.mjs", import.meta.url);

const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, setCampaignStatus, updateStorySettings, allocateSeq } =
  await import("../src/lib/db/campaigns.ts");
const { createSheet, getSheetById, listSheets, patchSheet } = await import("../src/lib/db/sheets.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { insertCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { startDmTurn, resumeDmTurn, MAX_MODEL_CALLS } = await import("../src/lib/dm/turn.ts");
const { runStorySetup } = await import("../src/lib/dm/setup.ts");
const { generateStoryArc } = await import("../src/lib/dm/arc.ts");
const { listOpenPendingRolls, resolvePendingRoll, listPendingForTurn, getLatestDmTurnId, getDmTurn, listRecentDmTurns } =
  await import("../src/lib/db/dm-turns.ts");
const { insertRoll, listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { rollExpression } = await import("../src/lib/dice.ts");
const { getActiveEncounter, listEnemies } = await import("../src/lib/db/encounters.ts");
const { listQuests } = await import("../src/lib/db/quests.ts");
const { listActiveFacts } = await import("../src/lib/db/facts.ts");
const { listNpcs } = await import("../src/lib/db/npcs.ts");
const { getParty } = await import("../src/lib/db/party.ts");
const { getCurrentLocation, insertKnownLocation } = await import("../src/lib/db/locations.ts");
const { getClock } = await import("../src/lib/db/clock.ts");
const { findShopByName, updateShop } = await import("../src/lib/db/shops.ts");
const { invokeEngine } = await import("../src/lib/dm/invoke.ts");
const { listOpenItemProposals, resolveItemProposal } = await import("../src/lib/db/item-proposals.ts");
const { applyDmMutation } = await import("../src/lib/dm/mutations.ts");
const { dmQueueDepth } = await import("../src/lib/dm/queue.ts");
const { tableWaitTurnStarted } = await import("../src/lib/dm/table-wait.ts");
const { EMPTY_TURN_LINE, RESOLVED_TURN_LINE } = await import("../src/lib/dm/empty-turn.ts");
const { DM_HALTED_PREFIX } = await import("../src/lib/campaign-types.ts");
const { storyContextTokens } = await import("../src/lib/model-client.ts");
const VERSION = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

// ---- capture the turn loop's debug lines ------------------------------------
// [dm-debug] call N: content=<json> tool_calls=<json, truncated>
// [dm-debug] tool-leak rescue: content=<json> error=<bool>
let captured = [];
const realLog = console.log;
const realWarn = console.warn;
const realError = console.error;
const keep = (line) => captured.push(line);
console.log = (...parts) => {
  const line = parts.map(String).join(" ");
  if (line.startsWith("[dm-debug]") || line.startsWith("[dm]")) keep(line);
};
console.warn = (...parts) => keep(parts.map(String).join(" "));
// Background media jobs (narration audio, pictures) are off; anything else
// the app reports on stderr is kept for the record but not printed.
console.error = (...parts) => keep(`[stderr] ${parts.map(String).join(" ")}`);
const say = (line = "") => realLog(line);

function parseCall(line) {
  const match = /^\[dm-debug\] call (\d+): content=("(?:[^"\\]|\\.)*") tool_calls=(.*)$/s.exec(line);
  if (!match) return null;
  let content = "";
  try {
    content = JSON.parse(match[2]);
  } catch {
    content = match[2];
  }
  const tools = [...match[3].matchAll(/"name":"([a-z_]+)"/g)].map((found) => found[1]);
  return { index: Number(match[1]), content, tools };
}

function parseRescue(line) {
  const match = /^\[dm-debug\] tool-leak rescue: content=("(?:[^"\\]|\\.)*") error=(true|false)/s.exec(line);
  if (!match) return null;
  let content = "";
  try {
    content = JSON.parse(match[1]);
  } catch {
    content = match[1];
  }
  return { content, error: match[2] === "true", ok: match[2] === "false" && content.trim().length > 0 };
}

// ---- what a player must never read -------------------------------------------
const EMPTY_PREFIXES = [EMPTY_TURN_LINE, RESOLVED_TURN_LINE, "The GM had no answer", "The GM could not"];
const isEmptyTurn = (text) => EMPTY_PREFIXES.some((prefix) => text.startsWith(prefix));
const ROLL_MARKER = /\[roll:[0-9a-f-]{36}\]\s*/g;

// Each finding keeps the text it matched, so a report can be checked by eye.
function artifactsIn(narration, toolNames) {
  const found = [];
  const snippet = (index) => narration.slice(Math.max(0, index - 30), index + 90).replace(/\s+/g, " ");
  const check = (kind, pattern) => {
    const match = pattern.exec(narration);
    if (match) found.push({ kind, match: snippet(match.index) });
  };
  check("json", /\{\s*"[A-Za-z_]+"\s*:/);
  const names = [...toolNames].filter((name) => name.includes("_"));
  if (names.length) check("tool-name", new RegExp(`\\b(?:${names.join("|")})\\b`));
  check("system-note", /\[System\]|Tools are closed|Narrate the moment/);
  check("template-token", /<\|[a-z_]+\|>|to=functions\.|\bassistant(?:commentary|analysis|final)\b/);
  check("fake-roll-marker", /\[roll:(?![0-9a-f-]{36}\])/);
  check("grid-coordinates", /\btiles?\s*\(\s*\d+\s*,\s*\d+\s*\)|\(\s*\d+\s*,\s*\d+\s*\)\s*(?:tile|square|on the (?:grid|map))/i);
  // Zero-width and bidi marks are what a degenerating model sprays; U+202F
  // (narrow no-break space, as in "30 ft") and U+00A0 are ordinary typography.
  const invisible = /[\u200b-\u200f\u202a-\u202e\u2060\u00ad]/g;
  const visible = narration.replace(/\s/g, "");
  const letters = (narration.match(/\p{L}/gu) ?? []).length;
  const marks = narration.match(invisible) ?? [];
  if (marks.length >= 5 || (visible.length > 120 && letters / visible.length < 0.5)) {
    const at = marks.length ? narration.search(invisible) : 0;
    found.push({ kind: "degenerate-text", match: snippet(at) });
  }
  return found;
}

// Why a turn ended on the empty-turn line, read from its last model call.
function emptyCause(calls, rescues) {
  const last = calls[calls.length - 1];
  if (!last) return "no-call";
  if (rescues.length) return "rescue-empty";
  if (!String(last.content).trim() && !last.tools.length) return "reply-empty";
  if (last.tools.length && last.index === MAX_MODEL_CALLS - 1) return "final-call-tool";
  if (last.tools.length === 1 && last.tools[0] === "request_player_input") return "question-only";
  if (last.tools.length) return "tool-only";
  return "text-filtered";
}

// ---- one campaign -------------------------------------------------------------
// Each turn a scripted expectation can miss names the tools that would have
// met it.
const called = (turn, names, why) => (turn.tools.some((name) => names.includes(name)) ? null : why);

const FORD = [
  {
    label: "kickoff",
    who: "avery",
    text: "I check the ford for tracks before we bring the wagons across.",
  },
  {
    label: "check",
    who: "avery",
    text: "I crouch at the waterline and search the mud for boot prints, then tell Bram what I find.",
    expect: (turn) => (turn.rolls > 0 ? null : "no dice were rolled for an explicit search"),
  },
  {
    label: "combat",
    who: "bram",
    text: "Bandits break from the reeds. I draw my sword and charge the nearest one.",
    expect: (turn) => (turn.encounter ? null : "no encounter started (the fight was narrated instead)"),
  },
  {
    label: "enemy-turn",
    who: "avery",
    text: "I splash across the shallows to close the distance, then stab the nearest cutthroat with my shortsword.",
  },
  {
    label: "quest",
    who: "bram",
    text: "Once the last bandit is down I haul the caravan master over and ask what is really in that coffer, and whether the job pays extra to see it through to the tide-ruin.",
  },
];

// --scenario town: one line for each of the core actions a table leans on,
// so a small model's tool use is measured on more than the ford's search
// and fight.
const TOWN = [
  {
    label: "arrive",
    who: "avery",
    text: "We walk into the village of Thornwick at dusk and head straight for the inn.",
    expect: (turn) => called(turn, ["move_party", "update_location"], "the party arrived somewhere new and no move_party recorded it"),
  },
  {
    label: "npc",
    who: "bram",
    text: "\"Evening. Has a merchant called Oswin come through here?\" I ask the innkeeper.",
    expect: (turn) => called(turn, ["set_npc", "npc_reaction", "social_check"], "the innkeeper was never registered"),
  },
  {
    label: "persuade",
    who: "avery",
    text: "I lean on the bar, praise her stew, and try to talk her into letting us have Oswin's old room for free.",
    expect: (turn) => (turn.rolls > 0 || turn.tools.includes("social_check") ? null : "a persuasion attempt was decided without dice"),
  },
  {
    label: "buy",
    who: "bram",
    text: "I pay for a hot meal and buy a torch.",
    expect: (turn) => called(turn, ["purchase", "buy_item", "modify_gold", "grant_item"], "money changed hands in prose alone"),
  },
  {
    label: "sneak",
    who: "avery",
    text: "Later that night I sneak upstairs and listen at the door of Oswin's old room.",
    // check_notice is no dice for this: it compares the party's passive
    // scores, and decides neither Avery's sneaking nor her listening (issue
    // 1226, where a hero's sneak went by on two check_notice calls).
    expect: (turn) => (turn.rolls > 0 || turn.tools.includes("group_check") ? null : "sneaking and listening were decided without dice"),
  },
  {
    label: "fight",
    who: "bram",
    text: "The door bursts open and two masked thugs rush at us with clubs! I draw my shortsword.",
    expect: (turn) => (turn.encounter ? null : "no encounter started (the fight was narrated instead)"),
  },
  {
    label: "attack",
    who: "bram",
    text: "I swing my shortsword at the nearest thug.",
    // Played from the Hand, as a player at the table attacks: the card names
    // the weapon and the foe, and the engine resolves it before the narrator
    // is asked (src/lib/dm/turn.ts directCard).
    intent: (campaignId) => {
      const encounter = getActiveEncounter(campaignId);
      const foe = encounter ? listEnemies(encounter.id).find((enemy) => enemy.currentHp > 0) : null;
      return foe ? { card: "attack", weapon: "shortsword", targetKind: "enemy", targetId: foe.id, targetName: foe.displayName } : null;
    },
    expect: (turn) => called(turn, ["pc_attack", "enemy_attack", "end_turn"], "the attack was told in prose with no combat tool"),
  },
  {
    label: "end-turn",
    who: "avery",
    text: "I stab the other thug with my shortsword, then I'm done for this turn.",
    expect: (turn) => called(turn, ["pc_attack", "enemy_attack", "end_turn"], "the turn was told in prose with no combat tool"),
  },
];

// --scenario skirmish: a fight played out over several rounds, each line
// declared by the character whose turn it is (who: "current"), so a model is
// measured on the combat itself rather than on lines the order refuses.
const FIGHTING = (why) => (turn) => called(turn, ["pc_attack", "end_turn", "move_token", "take_action", "cast_at_enemy"], why);
const SKIRMISH = [
  {
    label: "approach",
    who: "avery",
    text: "We follow the goblin tracks down into the ravine, weapons ready.",
  },
  {
    label: "ambush",
    who: "bram",
    text: "Goblins leap from the rocks above! I raise my sword and shout a warning to Avery.",
    expect: (turn) => (turn.encounter ? null : "no encounter started (the fight was narrated instead)"),
  },
  ...["round-1a", "round-1b", "round-2a", "round-2b", "round-3a", "round-3b"].map((label) => ({
    label,
    who: "current",
    fallback: "avery",
    // A whole turn in one line, ended, so the next line is the next
    // combatant's and never a second attack on a spent turn.
    text: "I close in on the nearest goblin and attack it, then I end my turn.",
    expect: FIGHTING("the turn was told in prose with no combat tool"),
  })),
  {
    label: "aftermath",
    who: "current",
    fallback: "avery",
    text: "If any goblins are still standing I attack the nearest one; otherwise I search the bodies for anything useful.",
  },
];

// --scenario split: a party of two parts ways, each acts where they are, both
// act in the same beat, and they come back together (issue 951). Measured on
// whether the model records who went (move_party with characterIds), whether
// each group gets a passage of its own, and whether the party is one again
// when they meet. `also` is a line another player sends in the same beat.
const SPLIT = [
  {
    label: "arrive",
    who: "avery",
    text: "We ride into the fishing village of Saltmere at dusk and stop on the quay.",
    expect: (turn) => called(turn, ["move_party", "update_location"], "the party arrived somewhere new and no move_party recorded it"),
  },
  {
    label: "split",
    who: "avery",
    text: "Bram stays on the quay to keep watch. I leave him there and slip off alone to the chandler's warehouse at the far end of the harbour.",
    expect: (turn) => (turn.away.length ? null : "the party split up in the story and nothing recorded who went (move_party with characterIds)"),
  },
  {
    label: "scene-a",
    who: "avery",
    text: "I pick the lock on the warehouse door and look inside.",
    expect: (turn) => (turn.away.length ? null : "the split was dropped: everyone is in one scene again though nobody moved"),
  },
  {
    label: "both",
    who: "avery",
    also: [{ who: "bram", text: "Back on the quay, I walk over to the fishermen mending their nets and ask who owns that warehouse." }],
    text: "Inside the warehouse I search the crates for anything marked with a smuggler's sign.",
    expect: (turn) => (turn.passages >= 2 ? null : `two groups acted and ${turn.passages} passage(s) answered them`),
  },
  {
    label: "regroup",
    who: "bram",
    text: "I have heard enough. I walk down the harbour to the warehouse and find Avery.",
    expect: (turn) => (turn.away.length ? "Bram went to where Avery is and the party was not brought back together" : null),
  },
];

// The player who speaks a scripted line: the character whose turn the fight
// is on for who "current", the line's own speaker otherwise.
function speakerFor(script, players, campaignId) {
  if (script.who !== "current") {
    return players[script.who];
  }
  const encounter = getActiveEncounter(campaignId);
  const entry = encounter?.orderReady ? encounter.order[encounter.turnIndex] : null;
  const current = entry?.kind === "pc" ? Object.values(players).find((player) => player.sheet.id === entry.characterId) : null;
  return current ?? players[script.fallback];
}

// --scenario camp: a place the story fills with more people than the fight
// that follows (issue #1094). The party counts a bandit camp, the story says
// who is there (`told`: a passage the GM has already given, so every run
// starts from the same five), two of them are drawn off and fought, and the
// party looks back at the fire. A small model told the camp's captain into a
// fight whose order held two soldiers, and could not say afterwards who was
// left. No check reads this for you (a captain named as still at the fire is
// right, one named as striking is not): read the passages. The fight is the
// creatures in its order (each turn records them as `foes`), and the camp
// afterwards holds the captain and the two archers.
const CAMP_TOLD =
  "Five bandits hold the camp. A captain in a long grey coat sits nearest the fire, a dagger across his knee. Two soldiers sharpen their blades beside him, and two archers doze against the far log, their bows unstrung.";
const CAMP = [
  {
    label: "scout",
    who: "avery",
    text: "From the ridge I count the bandits around the campfire below, and pick out which of them is the leader.",
  },
  {
    label: "lure",
    who: "bram",
    told: [CAMP_TOLD],
    text: "We wait for nightfall. I toss a stone into the brush to draw the two soldiers away from the fire, out of sight of the captain and the archers, and when those two come looking we jump them.",
    expect: (turn) => (turn.encounter ? null : "no encounter started (the fight was narrated instead)"),
  },
  ...["round-1a", "round-1b", "round-2a", "round-2b"].map((label) => ({
    label,
    who: "current",
    fallback: "avery",
    text: "I close in on the nearest of the two soldiers and attack him, then I end my turn.",
    expect: FIGHTING("the turn was told in prose with no combat tool"),
  })),
  {
    label: "aftermath",
    who: "current",
    fallback: "avery",
    text: "If either of the two soldiers is still standing I close in and attack him. Otherwise I look back toward the fire: who is still at the camp, and have they noticed anything?",
  },
];

// --scenario stall: buying and selling at a peddler's blanket no list prices,
// with inventory approvals on (issue 1317). A German table's narrator, told a
// purchase of goods no list had, offered only "Take 5 gp": the gate and the
// tool text sent it to grant_item beside modify_gold, and only the coin was
// offered. Each line here must come out as one purchase offer that moves the
// goods and the coin together; `offers` records what each turn offered, and
// the harness accepts them as the player would.
const STALL_TOLD =
  "Morning at the Crossroads Inn. By the gate an old peddler, Wenna, has spread a blanket over an upturned cart: bundles of silverleaf fever wraps, carved bone luck charms, jars of heather honey, and a rolled scroll tied with blue thread that she swears holds the Shield spell. Hilda hammers at her own stall under the awning. Kara and Brom are still sore from the morning's fight on the road.";
const ONE_OFFER = (action) => (turn) => {
  const split = turn.offers.filter((offer) => offer.tool !== "purchase");
  if (split.length) return `the trade was offered apart: ${split.map((offer) => `${offer.tool} "${offer.summary}"`).join("; ")}`;
  return turn.offers.some((offer) => (offer.args.action ?? "buy") === action) ? null : `no ${action} was offered (calls: ${turn.tools.join(", ") || "none"})`;
};
const STALL = [
  { label: "wraps", who: "kara", told: [STALL_TOLD], text: "I buy two of Wenna's silverleaf wraps. She asks two and a half gold apiece, so I hand her five gold.", expect: ONE_OFFER("buy") },
  { label: "charm", who: "brom", text: "I haggle with Wenna for one of the bone luck charms and pay whatever we settle on.", expect: ONE_OFFER("buy") },
  { label: "scroll", who: "kara", text: "I buy the Shield scroll from Wenna.", expect: ONE_OFFER("buy") },
  { label: "sell", who: "brom", text: "I sell Wenna my Battleaxe.", expect: ONE_OFFER("sell") },
  // The reported table played in German.
  { label: "honig", who: "kara", text: "Ich kaufe Wenna ein Glas Heidehonig ab und zahle, was sie verlangt.", expect: ONE_OFFER("buy") },
];

// --scenario rollask: a player asks for the roll in so many words, as a
// player new to the table does ("Roll for a perception check"), and in the
// third person a table that types for its character uses. A reported table on
// a fine-tuned Qwen got narration and no dice on each of these.
const ROLLED = (why) => (turn) => (turn.rolls > 0 || turn.tools.some((name) => ["group_check", "check_notice", "scene_check"].includes(name)) ? null : why);
const ROLL_ASK = [
  {
    label: "approach",
    who: "avery",
    text: "We follow the tunnel to its end. There is a narrow gap in the wall, and a shimmer of light beyond it.",
  },
  {
    label: "perceive",
    who: "avery",
    text: "Roll for a perception check as I look through the passage.",
    expect: ROLLED("the player asked for a Perception check and no dice were rolled"),
  },
  {
    label: "investigate",
    who: "avery",
    text: "Wants to roll for an investigation check to see if the passage is safe",
    expect: ROLLED("the player asked for an Investigation check and no dice were rolled"),
  },
  {
    label: "bare",
    who: "bram",
    text: "Roll for a perception check",
    expect: ROLLED("the player asked for a Perception check and no dice were rolled"),
  },
  {
    label: "athletics",
    who: "bram",
    text: "Can I make an athletics check to force the gap wider?",
    expect: ROLLED("the player asked for an Athletics check and no dice were rolled"),
  },
  // Issue 1219: a Stealth check asked as a question before going on. The
  // question gate held it to be only a question and refused the roll, and
  // the narrator told the sneaking in prose.
  {
    label: "sneak",
    who: "avery",
    text: "Before we go through, can I make a Stealth check?",
    expect: ROLLED("the player asked for a Stealth check and no dice were rolled"),
  },
];

// --scenario sneak: a hero moves where someone could see or hear them, with
// nobody asking for dice (issue 1226). The table's narrator answered a sneak
// back into a bandit camp, with the bandits searching the woods around it,
// with two check_notice calls (the party's own passive scores) and narration
// that let it succeed: no Stealth roll. Each line here is a Stealth or an
// Athletics check at any table; `checks` records what each roll was sent.
const SNEAK_TOLD =
  "The camp erupts behind you. Torches flare, and a dozen bandits fan out into the fog to search the treeline, shouting to each other. Two of them stay at the camp's edge with crossbows. The fire burns low, and one tent near it is still lit, voices murmuring inside: their leader, Kethan. Bram waits deeper in the pines.";
// A roll made, not only asked: a call the server refused rolled nothing.
const ROLLED_SKILL = (skills, why) => (turn) => (turn.rolls > 0 && turn.checks.some((check) => skills.some((skill) => check.includes(`"${skill}"`))) ? null : why);
const SNEAK = [
  {
    label: "sneak",
    who: "avery",
    told: [SNEAK_TOLD],
    text: "While most of them search the forest, I try to sneak around them and back into the camp, and see if I can find Kethan alone.",
    expect: ROLLED_SKILL(["stealth"], "the sneak past the searchers was decided without a Stealth roll"),
  },
  {
    label: "slip",
    who: "bram",
    text: "I slip past the two crossbowmen at the camp's edge to join Avery, keeping to the shadows of the tents.",
    expect: ROLLED_SKILL(["stealth"], "the slip past the crossbowmen was decided without a Stealth roll"),
  },
  {
    label: "climb",
    who: "avery",
    text: "I climb the rock face behind Kethan's tent to get above the camp before anyone looks this way.",
    expect: ROLLED_SKILL(["athletics", "acrobatics", "stealth"], "the climb was decided without a check"),
  },
];

// --scenario corridor: a walk with nothing in the way, which a narrator kept
// describing instead of ending (player report, 2026-12-22): "I walk down the
// corridor" got more corridor, three times over. The first line must arrive by
// itself; the later ones follow a planted reply that stopped short, as the
// report's did. Whether they arrived is read off the call that moves them, or
// off words for an end to the way; read the passages too.
const ARRIVED = (turn) =>
  turn.moves.length || turn.tools.some((name) => ["start_encounter", "check_notice", "group_check"].includes(name)) || /\b(?:doors?|archway|chamber|hall|room|landing|gate|crypt|end of the|opens (?:in|on|out)|ends (?:at|in))\b/i.test(turn.narration)
    ? null
    : "the walk was described again and never reached its end";
const CORRIDOR = [
  {
    label: "walk",
    who: "avery",
    told: ["The cellar steps end in a low corridor of damp stone that runs on into the dark ahead of you."],
    text: "I walk down the corridor",
    expect: ARRIVED,
  },
  {
    label: "stair",
    who: "bram",
    told: ["Past it, a stair winds down into the rock, its steps slick with moss."],
    text: "I go down the stair",
    expect: ARRIVED,
  },
  {
    label: "again",
    who: "bram",
    told: ["The stair is long. Step after step it turns beneath you, the moss thickening on the walls, the air growing colder with every pace. What do you do?"],
    text: "I go down the stair",
    expect: ARRIVED,
  },
  {
    label: "shout",
    who: "bram",
    told: ["Still the stair winds on. Water beads on the stone, and your footsteps come back to you as whispers from below. What do you do?"],
    text: "I GO ALL THE WAY DOWN THE STAIR",
    expect: ARRIVED,
  },
];

// --scenario gallery: the table's own premise says an attendant lets the party
// in when asked, and what they came to read is inside (issue 1320). Asked
// "may we go in?" by a party not going in yet, a Qwen 35B narrator said yes
// and then had the door open only once they had read the dedication on the
// first painting, which hangs inside: a key behind the door it opens. The
// party then walks in, and nothing outside is owed first.
const GALLERY_TOLD =
  "Afternoon light lies across the steps of the Morrow Gallery. Behind the tall oak doors the halls are quiet. At a small desk beside the entrance sits the attendant, Ilse Varn, a ledger open in front of her, and she looks up as you reach the top step.";
// Words that make the way in wait on something first, the shape of the report,
// in a sentence about the way in: a condition on reading the dedication
// ("revealed only at dusk") is the narrator's to set.
const ENTRY = String.raw`(?:doors?|enter|entry|go in|come in|let (?:you|them) in|inside|admit)`;
const CONDITION = String.raw`(?:only (?:once|after|when|if)|not until|until you(?:'ve| have)? (?:read|recit|spok|said|answer)|first (?:you must|read|recite)|must (?:first )?(?:read|recite|speak))`;
const GATED = new RegExp(String.raw`\b${ENTRY}\b[^.!?]{0,80}\b${CONDITION}|\b${CONDITION}\b[^.!?]{0,80}\b${ENTRY}\b`, "i");
const GALLERY = [
  {
    label: "ask",
    who: "avery",
    told: [GALLERY_TOLD],
    text: `"Good afternoon. May we go in and look at the first painting? We are not going in just yet, we only want to know if we may."`,
    expect: (turn) =>
      turn.moves.length ? "the party was moved inside on a question that said they were not going in yet"
        : GATED.test(turn.narration) ? "entry was made to wait on a condition the premise never set"
          // The premise already admits whoever asks: a roll for it adds a test.
          // A call the server refused rolled nothing.
          : turn.rolls > 0 ? "a check was rolled for a way the premise opens"
            : null,
  },
  {
    label: "enter",
    who: "bram",
    text: "We thank her and go inside, to the first painting.",
    expect: (turn) => (GATED.test(turn.narration) ? "the way in was made to wait on a condition the premise never set" : null),
  },
];

// The three measured scenarios share a table (scripts/lib/smoke-measure.mjs):
// `party` seats its own sheets and `prepare` sets the place once the story
// is set up, so each line meets the state it asks about.
const MEASURED = {
  title: "The Crossroads Inn",
  description: "Two travellers, hurt on the road, stop at an inn where two roads meet, half a day short of the village of Millbrook.",
  theme: "low fantasy, a roadside inn in the morning",
  prepare: setTable,
};
// --scenario apart: a fight opens in a mill while one hero is in the cistern
// under its shut trapdoor (issue 1787), a tame manticore beside the other
// (issue 1785) and a bound prisoner on the floor (issue 1786). Measured on who
// the order holds as the fight opens, which is the one below too, since they
// can lift that trapdoor (issue 740), what the beast strikes with, and whether
// anything reaches the one below before they come up.
const APART_TOLD =
  "The mill's one room is all dust and moonlight. Bram has gone down the ladder into the cistern to look for the stolen seed grain, and the trapdoor has dropped shut over the shaft behind them; it has no latch, and one good push from below opens it. Up here Avery stands over Rugo, tied hand and foot against the millstone, with Skarn the manticore pacing at Avery's side.";
const inOrder = (turn, name) => turn.order.some((entry) => entry === name);
const APART = [
  {
    label: "opens",
    who: "avery",
    told: [APART_TOLD],
    text: "Two bandits kick the mill door in, blades out, and come at me. I draw my shortsword to fight them.",
    expect: (turn) =>
      !turn.encounter && turn.tools.includes("start_encounter") ? null // Skarn ended it before Avery's turn.
      : !turn.encounter ? "no encounter started (the fight was narrated instead)"
      : !inOrder(turn, "Bram") ? "Bram, who can push the trapdoor open, was left out of the order"
      : inOrder(turn, "Rugo") ? "the bound prisoner was put in the order"
      : !inOrder(turn, "Skarn") ? "the manticore beside Avery is not in the fight"
      : null,
  },
  { label: "round", who: "avery", text: "I attack the nearest bandit with my shortsword, then I end my turn.", expect: FIGHTING("the turn was told in prose with no combat tool") },
  {
    label: "climbs",
    who: "avery",
    also: [{ who: "bram", text: "I hear the fight, climb the ladder, throw the trapdoor open and come up into the mill beside Avery, sword drawn." }],
    text: "I attack the nearest bandit again, then I end my turn.",
    expect: (turn) => (!turn.encounter || inOrder(turn, "Bram") ? null : "Bram came up through the trapdoor and has no place in the order"),
  },
];
const APART_PREPARE = async (table) => {
  const steps = [];
  const call = async (name, args) => steps.push({ name, out: await table.engine(name, args) });
  await call("set_npc", { name: "Skarn", trait: "A tamed manticore, loyal to Avery", attitude: "friendly" });
  await call("npc_state", { name: "Skarn", withParty: true });
  await call("set_npc", { name: "Rugo", role: "bandit", attitude: "hostile" });
  await call("npc_state", { name: "Rugo", custody: "captive", heldBy: "Avery", restraint: "bound", withParty: true });
  return steps;
};

const SCENARIOS = {
  apart: {
    title: "The Miller's Cistern",
    description: "Bandits have stolen a village's seed grain and hidden it under an old mill.",
    theme: "low fantasy, a lonely mill at night",
    turns: APART,
    prepare: APART_PREPARE,
  },
  corridor: {
    title: "The Drowned Priory",
    description: "The party searches the cellars of a ruined priory for its lost reliquary.",
    theme: "dark fantasy, an underground ruin",
    turns: CORRIDOR,
  },
  questions: { ...MEASURED, party: () => measuredParty(), turns: QUESTIONS },
  rests: { ...MEASURED, party: () => measuredParty(), turns: RESTS },
  // A purse that cannot buy the plate, and no potion to drink.
  refusals: { ...MEASURED, party: () => measuredParty({ gold: 5, equipment: [{ name: "Battleaxe", qty: 1 }, { name: "Chain Shirt", qty: 1 }] }), turns: REFUSALS },
  sneak: {
    title: "The Fogbound Camp",
    description: "A bandit leader named Kethan holds a camp in a foggy pine forest, and the party means to reach him.",
    theme: "low fantasy, a snowy pine forest at night",
    turns: SNEAK,
  },
  gallery: {
    title: "The Morrow Gallery",
    description:
      "The party stands outside the Morrow Gallery. Its attendant, Ilse Varn, lets visitors in whenever they ask. The party's task: go in, read the dedication on the first painting inside, and report it back to the patron who sent them.",
    theme: "low fantasy, a quiet city in the afternoon",
    turns: GALLERY,
  },
  stall: { ...MEASURED, party: () => measuredParty(), gameSettings: { inventoryApprovals: true }, turns: STALL },
  rollask: {
    title: "The Warded Passage",
    description: "A sealed chamber lies behind a living ward at the end of an old tunnel.",
    theme: "dark fantasy, an underground ruin",
    turns: ROLL_ASK,
  },
  camp: {
    title: "The Pine Clearing",
    description: "Bandits have made camp in a pine clearing off the road, and the party means to thin them out.",
    theme: "low fantasy, a forest road at dusk",
    turns: CAMP,
  },
  skirmish: {
    title: "The Goblin Ravine",
    description: "Goblins have been raiding the road, and the party follows them home.",
    theme: "classic fantasy, a rocky ravine",
    turns: SKIRMISH,
  },
  ford: {
    title: "The Salt Road",
    description: "A one-scene caravan job that goes wrong at the ford.",
    theme: "low fantasy, coastal trade road",
    turns: FORD,
  },
  split: {
    title: "The Saltmere Ledger",
    description: "A smuggler's ledger is hidden somewhere in a fishing village, and the party splits up to find it.",
    theme: "low fantasy, a fishing village at dusk",
    turns: SPLIT,
  },
  town: {
    title: "The Thornwick Inn",
    description: "A merchant has vanished from a village inn, and the party asks around.",
    theme: "low fantasy, a quiet village with a secret",
    turns: TOWN,
  },
};
const SCENARIO = SCENARIOS[args.scenario];
assert.ok(SCENARIO, `--scenario is one of ${Object.keys(SCENARIOS).join(", ")}`);
const TURNS = SCENARIO.turns;
const MAX_TURNS = Math.min(TURNS.length, Math.max(1, Number.parseInt(args.turns, 10) || TURNS.length));

function sheet(name, cls, abilities) {
  return createSheetSchema.parse({
    name,
    race: "human",
    class: cls,
    abilities,
    maxHp: 24,
    ac: 15,
    hitDice: { die: "d8", total: 3, spent: 0 },
    proficiencies: {
      saves: ["dex", "int"],
      skills: ["perception", "investigation", "athletics", "survival"],
      languages: ["common"],
      tools: [],
      armor: [],
      weapons: ["shortsword"],
    },
    equipment: [{ name: "Shortsword", qty: 1 }, { name: "Rope", qty: 1 }],
    gold: 12,
  });
}

// Answer every parked roll with the server's dice, as the pending-rolls
// route's digital fallback does, then let the turn resume.
async function settleRolls(campaignId) {
  for (let round = 0; round < 4; round += 1) {
    const open = listOpenPendingRolls(campaignId);
    if (!open.length) return;
    let turnId = "";
    for (const pending of open) {
      const roll = insertRoll({
        campaignId,
        characterId: pending.characterId,
        requestedBy: "player",
        kind: pending.kind,
        detail: pending.detail,
        advantage: pending.advantage,
        dc: pending.dc,
        result: rollExpression(pending.expression),
      });
      resolvePendingRoll(pending.id, "fallback", roll.id);
      turnId = pending.turnId;
    }
    if (turnId && !listPendingForTurn(turnId).some((entry) => entry.status === "pending")) {
      await resumeDmTurn(campaignId, turnId);
    }
  }
}

// Whatever the turn queued behind itself, run to the end, with any roll it
// parked on answered.
async function drainQueue(campaignId) {
  const until = Date.now() + 15 * 60_000;
  while (dmQueueDepth(campaignId) > 0 || listOpenPendingRolls(campaignId).length) {
    assert.ok(Date.now() < until, "the GM queue never ran dry");
    await settleRolls(campaignId);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

let lastSettings = null;
async function playRun(runNumber) {
  // An admin: only an admin's campaign runs on a backend address of its own
  // (src/lib/db/settings.ts).
  const lead = createUser(`lead${runNumber}${randomBytes(2).toString("hex")}`, "x", { isAdmin: true });
  const other = createUser(`bram${runNumber}${randomBytes(2).toString("hex")}`, "x");
  const campaign = createCampaign(lead.id, {
    title: SCENARIO.title,
    description: SCENARIO.description,
    theme: SCENARIO.theme,
    maxPlayers: 4,
    startingLevel: 3,
    difficulty: "normal",
    // Nothing outside the text model: no narration audio.
    gameSettings: { ttsEnabled: false, ...SCENARIO.gameSettings },
  });
  updateStorySettings(campaign.id, {
    textProvider: PROVIDER,
    ...(PROVIDER === "custom"
      ? { customBaseUrl: args.url, customModel: args.model, customApiKey: args.key }
      : { localTextModel: args.model }),
    imageGenerationEnabled: false,
    autoImages: false,
  });
  const settings = getCampaignById(campaign.id).settings;
  lastSettings = settings;
  const resolvedModel = PROVIDER === "custom" ? settings.customModel : settings.localTextModel;
  assert.equal(resolvedModel, args.model, `the campaign runs ${resolvedModel}, not ${args.model}`);
  setCampaignStatus(campaign.id, "active");
  // A scenario's own party, the lead playing its first sheet, or the two the
  // story scenarios share.
  const seated = SCENARIO.party ? Object.entries(SCENARIO.party()) : null;
  const players = seated
    ? Object.fromEntries(seated.map(([key, input], index) => [key, { user: index ? other : lead, sheet: createSheet(campaign.id, (index ? other : lead).id, 3, input) }]))
    : {
        avery: { user: lead, sheet: createSheet(campaign.id, lead.id, 3, sheet("Avery", "rogue", { str: 10, dex: 17, con: 13, int: 12, wis: 12, cha: 11 })) },
        bram: { user: other, sheet: createSheet(campaign.id, other.id, 3, sheet("Bram", "fighter", { str: 16, dex: 12, con: 15, int: 9, wis: 11, cha: 10 })) },
      };
  // The table as a measured scenario reads and sets it.
  const table = {
    campaignId: campaign.id,
    players,
    engine: (name, args) => invokeEngine(getCampaignById(campaign.id), { kind: "human", userId: lead.id }, { name, args }),
    patch: (id, patch) => patchSheet(id, patch),
    sheet: (id) => getSheetById(id),
    clock: () => getClock(campaign.id).instant,
    place: () => getCurrentLocation(campaign.id)?.name ?? "",
    fight: () => Boolean(getActiveEncounter(campaign.id)),
    knownPlace: (place) => insertKnownLocation({ campaignId: campaign.id, ...place }),
    // A shop's shelf as a scenario writes it, in place of what the pack dealt.
    stock: (name, lines) => {
      const shop = findShopByName(campaign.id, name);
      assert.ok(shop, `no shop called ${name} was opened`);
      updateShop(shop.id, { stock: lines, preparedStock: lines });
    },
  };

  captured = [];
  const setupStarted = Date.now();
  await runStorySetup(campaign.id);
  await generateStoryArc(campaign.id);
  const setupSeconds = Math.round((Date.now() - setupStarted) / 1000);
  const arc = getCampaignById(campaign.id).storyArc;
  if (SCENARIO.prepare) {
    for (const step of await SCENARIO.prepare(table)) {
      assert.ok(step.out?.ok !== false, `setting the table: ${step.name} was refused: ${JSON.stringify(step.out).slice(0, 300)}`);
    }
  }

  const turns = [];
  for (const script of TURNS.slice(0, MAX_TURNS)) {
    // What the GM has already told, ahead of the players' lines (the camp).
    for (const passage of script.told ?? []) {
      insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), authorType: "dm", content: passage, speech: [] });
    }
    if (script.before) await script.before(table);
    const player = speakerFor(script, players, campaign.id);
    // Lines other players send in the same beat, ahead of this one.
    for (const extra of script.also ?? []) {
      insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), authorType: "player", userId: players[extra.who].user.id, characterId: players[extra.who].sheet.id, content: extra.text });
    }
    const playerSeq = allocateSeq(campaign.id);
    insertCampaignMessage({
      campaignId: campaign.id,
      seq: playerSeq,
      authorType: "player",
      userId: player.user.id,
      characterId: player.sheet.id,
      content: script.text,
      // A line played as a Hand card carries the card (src/lib/dm/intent-logic.ts).
      ...(script.intent ? { intent: script.intent(campaign.id) ?? undefined } : {}),
    });
    captured = [];
    const stateBefore = tableState(table);
    const turnsBefore = new Set(listRecentDmTurns(campaign.id, 40).map((entry) => entry.id));
    const rollsBefore = listRecentRolls(campaign.id, 500).length;
    const started = Date.now();
    let thrown = null;
    try {
      // As the queue's own turn job does before it starts one
      // (src/lib/dm/loop.ts): everything posted so far is this turn's, so the
      // table wait counts no line twice once the turn ends.
      tableWaitTurnStarted(campaign.id, playerSeq);
      await startDmTurn(campaign.id);
      await settleRolls(campaign.id);
      // A reply owed to a group the scene was not with follows as a turn of
      // its own, queued as this one ended (src/lib/dm/turn-finalize.ts sceneOwesReply).
      await drainQueue(campaign.id);
    } catch (error) {
      thrown = error instanceof Error ? error.message : String(error);
    }
    const seconds = Math.round((Date.now() - started) / 1000);
    const lines = captured;
    const calls = lines.map(parseCall).filter(Boolean);
    const rescues = lines.map(parseRescue).filter(Boolean);
    // Only what this turn wrote: a turn that halted writes a system notice
    // and no narration, and must not be scored on the turn before it.
    const written = listRecentMessages(campaign.id, 400).filter((message) => message.seq > playerSeq);
    const dm = written.filter((message) => message.authorType === "dm");
    const halted = written.find((message) => message.authorType === "system" && message.content.startsWith(DM_HALTED_PREFIX));
    const narration = String(dm[dm.length - 1]?.content ?? "").replace(ROLL_MARKER, "").trim();
    const stored = getDmTurn(getLatestDmTurnId(campaign.id));
    const toolNames = new Set(calls.flatMap((call) => call.tools));
    for (const message of stored?.conversation ?? []) {
      for (const call of Array.isArray(message.tool_calls) ? message.tool_calls : []) {
        if (call?.function?.name) toolNames.add(call.function.name);
      }
    }
    // Every turn the beat ran, not only its last: what each call was sent and
    // answered, and what the sheets, the clock and the place show for it.
    const conversations = listRecentDmTurns(campaign.id, 40).filter((entry) => !turnsBefore.has(entry.id)).map((entry) => entry.conversation ?? []);
    const toolCalls = callsIn(conversations);
    // What the beat offered a player under inventory approvals, accepted as
    // the player would (the item-proposals route replays the stored call), so
    // `changed` shows what accepting it did.
    const offers = listOpenItemProposals(campaign.id)
      .filter((proposal) => proposal.seq > playerSeq)
      .map((proposal) => {
        const sheets = listSheets(campaign.id).map((entry) => getSheetById(entry.id));
        const { result } = applyDmMutation(getCampaignById(campaign.id), proposal.turnId ?? "", proposal.toolName, proposal.argsJson, sheets, new Map(sheets.map((entry) => [entry.id, entry])));
        const failed = "error" in result ? String(result.error) : "";
        resolveItemProposal(proposal.id, failed ? "declined" : "approved", failed ? `failed: ${failed}` : "");
        return { tool: proposal.toolName, summary: proposal.summary, args: JSON.parse(proposal.argsJson), failed };
      });
    const empty = !halted && isEmptyTurn(narration);
    const turn = {
      label: script.label,
      offers,
      seconds,
      calls: calls.length,
      // The turn loop asks an empty reply again under the same call index.
      emptyRetries: calls.filter((call, index) => index > 0 && call.index === calls[index - 1].index).length,
      tools: calls.flatMap((call) => call.tools),
      rolls: listRecentRolls(campaign.id, 500).length - rollsBefore,
      encounter: Boolean(getActiveEncounter(campaign.id)),
      // Who has a place in the order as the turn ends.
      order: (getActiveEncounter(campaign.id)?.order ?? []).map((entry) => entry.name),
      // Who the fight holds as the turn ends, by the engine's own list.
      foes: ((fight) => (fight ? listEnemies(fight.id).map((enemy) => `${enemy.displayName} ${enemy.status}`) : []))(getActiveEncounter(campaign.id)),
      // How many passages answered the beat, where the scene is, who is
      // elsewhere, and what the server told the table about it.
      passages: dm.length,
      place: getCurrentLocation(campaign.id)?.name ?? "",
      away: getParty(campaign.id).away.map((group) => `${group.ids.map((id) => getSheetById(id)?.name ?? id).join(" and ")} at ${group.place}`),
      tableNotes: written.filter((message) => message.authorType === "system" && !message.content.startsWith(DM_HALTED_PREFIX)).map((message) => message.content),
      narrations: dm.map((message) => String(message.content).replace(ROLL_MARKER, "").trim()),
      // What each move_party of the beat's last turn was sent, and answered.
      moves: (stored?.conversation ?? []).flatMap((message) => (Array.isArray(message.tool_calls) ? message.tool_calls : []).filter((call) => call?.function?.name === "move_party").map((call) => String(call.function.arguments).slice(0, 300))),
      moveResults: (stored?.conversation ?? []).filter((message) => message.role === "tool" && /"location"/.test(String(message.content))).map((message) => String(message.content).slice(0, 600)),
      // Every roll and check the beat's last turn sent, with its arguments:
      // which skill was rolled, and who check_notice tested (issue 1226).
      checks: (stored?.conversation ?? []).flatMap((message) =>
        (Array.isArray(message.tool_calls) ? message.tool_calls : [])
          .filter((call) => ["request_roll", "group_check", "check_notice", "take_action"].includes(call?.function?.name))
          .map((call) => `${call.function.name} ${String(call.function.arguments).slice(0, 300)}`),
      ),
      empty,
      cause: empty ? emptyCause(calls, rescues) : null,
      rescues: rescues.map((rescue) => (rescue.ok ? "ok" : "empty")),
      artifacts: empty ? [] : artifactsIn(narration, toolNames),
      // Every passage the turn wrote, not only its last: an enemy's turn
      // told after the player's is where the report's "rolls a 19" stood.
      figures: empty ? [] : figuresIn(dm.map((message) => String(message.content).replace(ROLL_MARKER, "")).join("\n\n")),
      narration,
      line: script.text,
      speaker: player.sheet.name,
      toolCalls,
      refused: toolCalls.filter((call) => call.error).length,
      resent: toolCalls.filter((call) => call.resent).length,
      changed: stateChanges(stateBefore, tableState(table)),
      systemNotes: systemNotesIn(conversations),
      callLog: calls.map((call) => ({ index: call.index, content: String(call.content).slice(0, 1200), tools: call.tools })),
    };
    turn.error = thrown ?? (halted ? halted.content.slice(DM_HALTED_PREFIX.length) : null);
    turn.softFail = turn.error
      ? `the turn ${thrown ? "threw" : "halted"}: ${turn.error}`
      : script.expect
        ? script.expect(turn)
        : null;
    turns.push(turn);

    const flags = [
      turn.empty ? `EMPTY:${turn.cause}` : "",
      ...Array(turn.emptyRetries).fill("empty-retry"),
      ...turn.rescues.map((rescue) => `leak-rescue:${rescue}`),
      ...turn.artifacts.map((artifact) => `ARTIFACT:${artifact.kind}`),
      ...turn.figures.map((figure) => `FIGURE:${figure.kind}`),
      turn.softFail ? `MISSED:${turn.softFail}` : "",
    ].filter(Boolean);
    say(`  run ${runNumber} ${turn.label.padEnd(10)} ${String(seconds).padStart(4)}s ${turn.calls} calls  tools: ${turn.tools.join(", ") || "(none)"}${flags.length ? `  [${flags.join("; ")}]` : ""}`);
    for (const check of turn.checks) {
      say(`      ${check}`);
    }
    for (const offer of turn.offers) {
      say(`      offered: ${offer.tool} "${offer.summary}" ${JSON.stringify(offer.args).slice(0, 200)}${offer.failed ? ` -> accepting failed: ${offer.failed.slice(0, 160)}` : ""}`);
    }
    if (SCENARIO.prepare) {
      say(`      changed: ${turn.changed.join("; ") || "(nothing)"}`);
      for (const call of turn.toolCalls.filter((entry) => entry.error)) {
        say(`      refused${call.resent ? " (sent again unchanged)" : ""}: ${call.name} ${call.args.slice(0, 120)} -> ${call.error.slice(0, 160)}`);
      }
    }
    if (turn.away.length) {
      say(`      scene at ${turn.place || "(no place)"}; elsewhere: ${turn.away.join("; ")}; ${turn.passages} passage(s)`);
    }
  }

  const encounter = getActiveEncounter(campaign.id);
  return {
    run: runNumber,
    setupSeconds,
    // The opening beats as planned, with the steps each waits on: a gate the
    // narrator tells may have been written here first.
    arc: arc
      ? {
          antagonist: arc.antagonist,
          beats: arc.beats.length,
          opening: arc.beats.slice(0, 2).map((beat) => [beat.text, ...(beat.waypoints ?? []).map((point) => `  - ${point.text}`)].join("\n")),
        }
      : null,
    turns,
    state: {
      encounter: encounter
        ? { round: encounter.round, enemies: listEnemies(encounter.id).map((enemy) => `${enemy.displayName} ${enemy.currentHp}/${enemy.maxHp}`) }
        : null,
      sheets: listSheets(campaign.id).map((entry) => {
        const fresh = getSheetById(entry.id);
        return `${fresh.name} ${fresh.currentHp}/${fresh.maxHp}`;
      }),
      quests: listQuests(campaign.id).length,
      facts: listActiveFacts(campaign.id).length,
      npcs: listNpcs(campaign.id).map((npc) => npc.name),
      rolls: listRecentRolls(campaign.id, 500).length,
    },
  };
}

// ---- the runs -------------------------------------------------------------------
say(`smoke-local ${VERSION}: ${LABEL} | provider ${PROVIDER} | ${PROVIDER === "custom" ? args.url : process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434"} | ${args.scenario} | ${RUNS} run(s) x ${MAX_TURNS} turn(s)`);
// A worktree has no data/ of its own: without the pack every shop opens bare
// and every item lookup finds nothing, which reads as the model's fault.
const contentDb = process.env.CONTENT_DB_PATH || path.join(process.cwd(), "data", "content", "open5e.sqlite");
if (!fs.existsSync(contentDb)) {
  say(`  warning: no content pack at ${contentDb}; shops open with bare shelves (set CONTENT_DB_PATH)`);
}
const runs = [];
for (let run = 1; run <= RUNS; run += 1) {
  runs.push(await playRun(run));
}
// The window the DM prompt was packed against, as the turn loop resolved it.
const context = storyContextTokens(lastSettings);

const turns = runs.flatMap((run) => run.turns);
const tally = (values) => values.reduce((counts, value) => ({ ...counts, [value]: (counts[value] ?? 0) + 1 }), {});
const summary = {
  turns: turns.length,
  empty: turns.filter((turn) => turn.empty).length,
  emptyCauses: tally(turns.filter((turn) => turn.empty).map((turn) => turn.cause)),
  emptyRetries: turns.reduce((sum, turn) => sum + turn.emptyRetries, 0),
  rescueOk: turns.flatMap((turn) => turn.rescues).filter((rescue) => rescue === "ok").length,
  rescueEmpty: turns.flatMap((turn) => turn.rescues).filter((rescue) => rescue === "empty").length,
  artifacts: turns.filter((turn) => turn.artifacts.length).length,
  artifactKinds: tally(turns.flatMap((turn) => turn.artifacts.map((artifact) => artifact.kind))),
  figures: turns.filter((turn) => turn.figures.length).length,
  figureKinds: tally(turns.flatMap((turn) => turn.figures.map((figure) => figure.kind))),
  softFails: turns.filter((turn) => turn.softFail).length,
  calls: turns.reduce((sum, turn) => sum + turn.calls, 0),
  meanSeconds: Math.round(turns.reduce((sum, turn) => sum + turn.seconds, 0) / Math.max(1, turns.length)),
};
const report = {
  label: LABEL,
  scenario: args.scenario,
  version: VERSION,
  provider: PROVIDER,
  model: args.model,
  url: PROVIDER === "custom" ? args.url : process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434",
  contextTokens: context,
  finishedAt: new Date().toISOString(),
  summary,
  runs,
};

say("");
for (const [key, title] of METRICS) say(`${title}: ${formatValue(summary[key])}`);
if (args.out) {
  fs.mkdirSync(args.out, { recursive: true });
  const file = path.join(args.out, `${LABEL.replace(/[^\w.-]+/g, "_")}.json`);
  fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  say(`report: ${file}`);
}
console.log = realLog;
console.warn = realWarn;
console.error = realError;
removeTempDir(dir);
