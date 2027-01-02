// What the narrator-seam suite shares on top of enforce-world.mjs: the
// engine reached as the AI reaches it (actor kind "ai", on an AI turn), and a
// whole DM turn run against a scripted fake model, so the turn loop's own
// rules (the order it runs a reply's calls in, the correction call it keeps
// in reserve, the prose it withholds) can be read from stored state without
// a real model.
//
// Import enforce-world.mjs first (it points the database at the scratch
// directory), then:
//
//   const ai = await aiEngine(world);
//   await ai.invoke("update_sheet", { characterId, level: 6, reason: "x" });
//
//   const model = await fakeModel();
//   await model.pointAt(world);
//   model.script([reply({ calls: [call("pc_attack", {...})] }), reply({ text: "..." })]);
//   const turn = await model.turn(world, "I swing at the goblin.");
//   await settleQueue(world.campaignId);   // after a route that queues work
//   model.close();
//
// failure(status, message) in a script fails that call with an HTTP error
// instead of answering it: model.script([reply({ calls }), failure(500)])
// is a backend that falls over partway through a turn.
//
// The claims reader (src/lib/dm/claims.ts) is answered apart from the
// script: each of its calls takes the next entry of model.claims([...]) (a
// list of claims, as the reader would reply), or none once those run out, so
// a scripted turn's replies are never spent on it. A new script also forgets
// the readings the server kept (src/lib/dm/claims.ts answers a passage it has
// read before from memory), so every passage a script holds is read.
import http from "node:http";
import { chatShapeErrors, unreadableCallArguments } from "./strict-chat-shape.mjs";
import { answerItemLook, answerReader, isItemLook, isItemRead, isReaderRequest } from "./claims-reader.mjs";

// The first words of the read that asks the players' words whether the party
// parts (party-split-logic.ts PARTING_PROMPT_START), spelled here so this
// helper loads before src/.
const PARTING_PROMPT_START = "You read what the players at a tabletop RPG table just said, and tell whether the party parts ways";
// The read that asks a split party's words whether anyone has come back
// together (party-rejoin-logic.ts REJOIN_PROMPT_START), spelled here as the
// parting read's is.
const REJOIN_PROMPT_START = "You read what the players at a tabletop RPG table just said, and tell whether characters who are apart come together";
// The read of a turn for a pop scare (src/lib/dm/scare-judge.ts
// SCARE_PROMPT_START), spelled here as the parting read's is.
const SCARE_PROMPT_START = "You read one passage a horror tabletop game's narrator just told the players";
// The prologue read before the first scene (src/lib/dm/prologue-logic.ts
// PROLOGUE_PROMPT_START): none, unless the test writes one with
// model.prologue(text).
const PROLOGUE_PROMPT_START = "You write the prologue a table hears before the first scene";
// The notes made for a scene between turns (src/lib/dm/scene-notes-logic.ts
// SCENE_NOTES_PROMPT_START): a call no test scripts, answered with none.
const SCENE_NOTES_PROMPT_START = "You prepare a tabletop RPG game master's private notes for the next scene";
// The read of who is not where a fight breaks out (src/lib/dm/fight-placement-
// logic.ts PLACEMENT_PROMPT_START), spelled here as the parting read's is.
const PLACEMENT_PROMPT_START = "A fight is breaking out in a tabletop game. You read the end of the story";
// The session recap's reads (src/lib/dm/session-recap-logic.ts PART_SYSTEM,
// partyRecapSystem, seatRecapSystem), spelled here as the others are. A
// session ending starts them in the background, so they are answered apart
// from a test's script.
// The read of a player's words for whether they cast a spell the story told
// with nothing behind it (src/lib/dm/cast-asked-logic.ts
// CAST_ASKED_PROMPT_START), spelled here as the others are.
// What a chapter's upkeep asks beside its summary (src/lib/dm/arc.ts): the
// saga's plan and its opening act at a table with no arc, the arc's refresh
// and the course check. Spelled here as the others are.
const CHAPTER_WORK_PROMPTS = [
  "You plot the secret story saga",
  "You are writing the opening act of the secret story saga",
  "You maintain the AI GM's secret story arc",
  "You are checking the secret story plan",
  "You condense one part of a chapter",
];
// The quest check at a chapter close (src/lib/dm/quest-check.ts
// QUEST_CHECK_SYSTEM), spelled here as the others are.
const QUEST_CHECK_PROMPT_START = "You keep the quest log of a D&D campaign true to its story";
const CAST_ASKED_PROMPT_START = "You read what a tabletop RPG player wrote for their own character and tell whether they cast one spell";
const RECAP_PART_START = "You condense one part of a tabletop RPG session";
const RECAP_PARTY_START = "Write the recap of session ";
// A message put into a player's language (src/lib/story-translation-logic.ts
// translationMessages), spelled here as the others are.
const TRANSLATION_PROMPT_START = "You translate a tabletop RPG story for the players at one table.";
const RECAP_SEAT_PATTERN = /^Write .+'s own recap of a tabletop RPG session/;

export function isRecapRead(body) {
  const system = String(body?.messages?.[0]?.content ?? "");
  return system.startsWith(RECAP_PART_START) || system.startsWith(RECAP_PARTY_START) || RECAP_SEAT_PATTERN.test(system);
}

// What the recap reads answer when a test scripts none: a short recap in the
// shape each read asks for.
function defaultRecapAnswer(body) {
  const system = String(body?.messages?.[0]?.content ?? "");
  if (system.startsWith(RECAP_PART_START)) return "The party met at the inn and set out.";
  if (system.startsWith(RECAP_PARTY_START)) {
    return "WHERE WE LEFT OFF:\nThe party stands at the gate, deciding whether to enter.\nIN SHORT:\n- The party met at the inn.\n- They set out for the gate.\nTHE FULL STORY:\nThe party met at the inn and set out for the gate.";
  }
  return "WHAT YOU DID:\n- You led the way to the gate.\nTHE REST OF THE TABLE:\n- The others followed.";
}

// The AI's door into the engine: an AI turn and actor kind "ai", the way a
// delegated turn or an AI share of an assisted session reaches it.
export async function aiEngine(world) {
  const { createDmTurn, getDmTurn } = await import("../../src/lib/db/dm-turns.ts");
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  let turn = createDmTurn(world.campaignId, []);
  return {
    turn: () => getDmTurn(turn.id),
    fresh: () => {
      turn = createDmTurn(world.campaignId, []);
      return turn;
    },
    invoke: (name, args = {}) =>
      invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name, args }),
  };
}

let callSeq = 0;

// One tool call as the model sends it.
export function call(name, args = {}) {
  callSeq += 1;
  return { id: `call_${name}_${callSeq}`, name, args };
}

// A call whose arguments are sent as this text, not as JSON of an object: a
// call the reply cap cut inside its arguments, say.
export function rawCall(name, raw) {
  return { ...call(name), raw };
}

// One model reply: prose, tool calls, or both.
// `thinking` streams ahead of the text as the model's reasoning, and
// `finish` is the reason the reply ended on ("length": cut at the output cap).
export function reply({ text = "", calls = [], thinking = "", finish = "stop" } = {}) {
  return { text, calls, ...(thinking ? { thinking } : {}), ...(finish !== "stop" ? { finish } : {}) };
}

// A call the backend fails instead of answering, as a server that falls over
// mid-turn does: an HTTP error with an OpenAI-style error body. The message
// reaches model-client's refusal heuristics at any status
// (src/lib/model-client.ts): one that mentions tools or functions, names an
// unsupported parameter, or asks for another route is retried by the client
// and spends the next scripted entry, as a real backend's refusal would. The
// default message matches none of them, so the turn sees the error.
export function failure(status = 500, message = "The backend fell over.") {
  return { text: "", calls: [], fail: { status, message } };
}

// A route queues its DM jobs and returns; this waits for the campaign's
// queue to run dry, as a reload of the page would find it.
export async function settleQueue(campaignId, ms = 30_000) {
  const { dmQueueDepth } = await import("../../src/lib/dm/queue.ts");
  const until = Date.now() + ms;
  while (dmQueueDepth(campaignId) > 0) {
    if (Date.now() > until) {
      throw new Error(`the GM queue for ${campaignId} never ran dry`);
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  // A turn that ends starts the history compaction without the queue
  // (src/lib/dm/compaction.ts compactHistoryInBackground, fire and forget). Its
  // read is a chat request like the narrator's, so one still running when the
  // next test scripts its replies takes the first of them.
  const compaction = globalThis.__odmCompaction?.get(campaignId);
  while (compaction?.inFlight) {
    if (Date.now() > until) {
      throw new Error(`the history compaction for ${campaignId} never finished`);
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

// A fake OpenAI-compatible server. Each /chat/completions request takes the
// next scripted reply (a plain narration once the script runs out) and every
// request body is kept, so a test can read what the turn loop sent.
//
// fakeModel({ slots: 2 }) is a llama-server started with --slot-save-path
// (src/lib/dm/prompt-snapshot.ts): it answers /props and /slots, saves and
// restores slots by file name, and keeps what was asked of it, in order with
// the chat requests, in model.slotLog. model.slots says what the test wants
// of it next: restart() empties the slots as a restarted server's are,
// loseFiles() forgets the files, restoreAfter(ms) keeps a restore waiting on
// its slot, and cached is what each reply reports reused. With progress set to
// a function, a request that asks for it (return_progress) is told first how
// much was kept, what the function answers; with nothing kept its reply takes
// 20 seconds, as a long read would, and model.slots.stopped counts the ones
// hung up on meanwhile. With noSlotSave it
// was started without --slot-save-path: it has the slots and not the actions.
//
// fakeModel({ counts: { share: 0.7 } }) is a llama-server that renders a
// request by its template and counts it (src/lib/dm/tool-cost.ts): it answers
// /props, /apply-template and /tokenize. Its template writes the tools at
// `share` of their JSON, each by name (not at all with ignoreTools), and it
// counts four characters a token. model.counted lists the counting paths it
// was asked; model.counts is the same object, for a test to change.
//
// It refuses what a strict backend refuses in a request's messages (a tool
// message that answers no call, a call left unanswered: strict-chat-shape.mjs)
// with a 400 that names the fault, as OpenAI does, so a turn that sends such
// a shape fails in whichever suite drives it. The request is kept all the
// same, and the faults are in model.shapeFaults. A permissive backend takes
// those shapes, which is how one shipped (issue 1417). fakeModel({ strict:
// false }) is such a backend, for a test whose model sends calls with no id.
// Either kind answers 500, in llama-server's words, to a request whose
// history holds a call with arguments that are no JSON (strict-chat-shape.mjs
// unreadableCallArguments).
export async function fakeModel({ slots = 0, counts = null, strict = true, noSlotSave = false } = {}) {
  const shapeFaults = [];
  const counted = [];
  let script = [];
  const slotLog = [];
  const slotState = { files: new Set(), restarted: false, cached: 20_000, progress: null, stopped: 0 };
  let served = 0;
  const requests = [];
  let readerScript = [];
  const readerRequests = [];
  let itemScript = [];
  const itemRequests = [];
  let lookScript = [];
  const lookRequests = [];
  let partingScript = [];
  const partingRequests = [];
  let wordScript = [];
  const wordRequests = [];
  const proposalRequests = [];
  let placementScript = [];
  const placementRequests = [];
  let castAskedScript = [];
  const castAskedRequests = [];
  let sceneNoteScript = [];
  const sceneNoteRequests = [];
  let prologueText = "";
  const prologueRequests = [];
  let scareScript = [];
  const scareRequests = [];
  let recapScript = [];
  const recapRequests = [];
  // model.chapterWork(): see the request handler.
  let chapterWork = null;
  const chapterRequests = [];
  let translator = null;
  const translationRequests = [];
  let partingGate = null;
  let rejoinScript = [];
  const rejoinRequests = [];
  const fallback = reply({ text: "The moment settles, and the table waits on the next move." });

  function sse(res, entry) {
    // A held reply (held() below) answers once the test lets it go, so the
    // turn is still running while the test acts.
    if (entry.held) {
      entry.held.then(() => sse(res, { ...entry, held: null }));
      return;
    }
    if (!res.headersSent) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
    }
    const deltas = [];
    if (entry.thinking) {
      deltas.push({ reasoning_content: entry.thinking });
    }
    if (entry.text) {
      deltas.push({ content: entry.text });
    }
    if (entry.calls.length) {
      deltas.push({
        tool_calls: entry.calls.map((toolCall, index) => ({
          index,
          id: toolCall.id,
          type: "function",
          function: { name: toolCall.name, arguments: toolCall.raw ?? JSON.stringify(toolCall.args) },
        })),
      });
    }
    for (const delta of deltas) {
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: entry.finish ?? "stop" }] })}\n\n`);
    if (slots) {
      // What a llama-server says it reused of the prompt.
      const usage = { prompt_tokens: slotState.prompt ?? 30_000, completion_tokens: 20, prompt_tokens_details: { cached_tokens: slotState.cached } };
      res.write(`data: ${JSON.stringify({ choices: [], usage })}\n\n`);
    }
    res.end("data: [DONE]\n\n");
  }

  // The slot endpoints of a llama-server that saves slots. An action it does
  // not know is refused by name, which is how the app tells it offers them.
  function slotEndpoints(req, res, body) {
    const url = new URL(req.url, "http://fake");
    const json = (status, value) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    // As a llama-server that hosts several models does (router mode, which
    // the desktop app's AI engine runs in): a request that names no model has
    // no slots to go to.
    if (!(req.method === "GET" ? url.searchParams.get("model") : body?.model)) {
      return json(400, { error: { code: 400, message: "model name is missing from the request", type: "invalid_request_error" } });
    }
    if (req.method === "GET" && url.pathname === "/props") {
      return json(200, { total_slots: slots, n_ctx: 65536 });
    }
    if (req.method === "GET" && url.pathname === "/slots") {
      return json(200, Array.from({ length: slots }, (_, id) => ({ id, id_task: slotState.restarted ? -1 : 7, n_prompt_tokens: slotState.restarted ? 0 : 30_000 })));
    }
    const action = /^\/slots\/(\d+)$/.exec(url.pathname);
    if (req.method === "POST" && action && noSlotSave) {
      return json(501, { error: { code: 501, message: "This server does not support slots action. Start it with `--slot-save-path`", type: "not_supported_error" } });
    }
    if (req.method === "POST" && action) {
      const kind = url.searchParams.get("action");
      const file = String(body?.filename ?? "");
      if (kind !== "save" && kind !== "restore") {
        return json(400, { error: { code: 400, message: "Invalid action", type: "invalid_request_error" } });
      }
      const known = kind === "save" || slotState.files.has(file);
      slotLog.push({ action: kind, slot: Number(action[1]), file, ok: known, after: requests.length });
      if (!known) {
        return json(400, { error: { code: 400, message: "Unable to restore slot: No available space in KV cache or invalid slot save file", type: "invalid_request_error" } });
      }
      slotState.files.add(file);
      slotState.restarted = false;
      const answer = () => json(200, { id_slot: Number(action[1]), filename: file, [kind === "save" ? "n_saved" : "n_restored"]: 30_000 });
      // A restore waits for the slot to finish what it is doing.
      return kind === "restore" && slotState.restoreAfterMs ? void setTimeout(answer, slotState.restoreAfterMs) : answer();
    }
    res.writeHead(404).end();
  }

  // The counting endpoints of a llama-server. True when the request was one.
  function countEndpoints(req, res, body) {
    const url = new URL(req.url, "http://fake");
    const json = (value) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
      return true;
    };
    if (req.method === "GET" && url.pathname === "/props" && !slots) {
      return json({ n_ctx: 65536 });
    }
    if (req.method === "POST" && url.pathname === "/apply-template") {
      counted.push("/apply-template");
      const said = (body?.messages ?? []).map((message) => String(message.content ?? "")).join("\n");
      const tools = Array.isArray(body?.tools) && !counts.ignoreTools ? body.tools : [];
      const names = tools.map((tool) => tool.function.name).join(" ");
      const size = Math.round(JSON.stringify(tools).length * counts.share);
      return json({ prompt: tools.length ? `${said}\n${names}${"x".repeat(Math.max(0, size - names.length))}` : said });
    }
    if (req.method === "POST" && url.pathname === "/tokenize") {
      counted.push("/tokenize");
      return json({ tokens: Array.from({ length: Math.ceil(String(body?.content ?? "").length / 4) }, () => 1) });
    }
    return false;
  }

  // A call made without streaming (the guard's rewrite, the whisper
  // backstop) takes one JSON completion, held like a streamed one.
  function completion(res, entry) {
    if (entry.held) {
      entry.held.then(() => completion(res, { ...entry, held: null }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: entry.text,
              ...(entry.calls.length
                ? {
                    tool_calls: entry.calls.map((toolCall) => ({
                      id: toolCall.id,
                      type: "function",
                      function: { name: toolCall.name, arguments: toolCall.raw ?? JSON.stringify(toolCall.args) },
                    })),
                  }
                : {}),
            },
          },
        ],
      }),
    );
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      if (!req.url.endsWith("/chat/completions")) {
        const text = Buffer.concat(chunks).toString("utf8");
        if (counts && countEndpoints(req, res, text ? JSON.parse(text) : null)) {
          return;
        }
        if (slots) {
          slotEndpoints(req, res, text ? JSON.parse(text) : null);
          return;
        }
        res.writeHead(404).end();
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      // The read for things and money changing hands (item-claims.ts) is
      // answered apart from the claims reader's: nothing moved, unless the
      // test says what with model.items([...]).
      if (isItemRead(body)) {
        itemRequests.push(body);
        answerReader(res, itemScript.shift() ?? []);
        return;
      }
      // The second look at a gain or a payment that read found: it stands,
      // unless the test says otherwise with model.looks([false, ...]).
      if (isItemLook(body)) {
        lookRequests.push(body);
        answerItemLook(res, lookScript.shift() ?? true);
        return;
      }
      // The read of a player's own words (player-word-read.ts) takes the
      // next entry of model.words([...]) when the test scripted one; with
      // none it is answered as the claims reader is, which that read cannot
      // use, so the engine falls back to its line-by-line rules.
      if (wordScript.length && String(body.messages?.[1]?.content ?? "").startsWith("Player's words:")) {
        wordRequests.push(body);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(wordScript.shift()) } }] }));
        return;
      }
      // The read of who is not at a fight as it opens: everyone is, unless the
      // test says with model.placement([[{ name, how, quote }], ...]), or with
      // the whole answer ({ apart, distance, unseen, ... }) in place of a list.
      if (String(body.messages?.[0]?.content ?? "").startsWith(PLACEMENT_PROMPT_START)) {
        placementRequests.push(body);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(((next) => (Array.isArray(next) ? { apart: next } : { apart: [], ...next }))(placementScript.shift() ?? [])) } }] }));
        return;
      }
      // The read of a player's words for a cast nothing paid for: not asked
      // for, unless the test says with model.castAsked([...]).
      if (String(body.messages?.[0]?.content ?? "").startsWith(CAST_ASKED_PROMPT_START)) {
        castAskedRequests.push(body);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(castAskedScript.shift() ?? { casts: false, on: null }) } }] }));
        return;
      }
      if (String(body.messages?.[0]?.content ?? "").startsWith(PROLOGUE_PROMPT_START)) {
        prologueRequests.push(body);
        (body.stream ? sse : completion)(res, reply({ text: prologueText || "None." }));
        return;
      }
      // The notes made for a scene between turns: none, unless the test
      // writes them with model.sceneNotes([...]).
      if (String(body.messages?.[0]?.content ?? "").startsWith(SCENE_NOTES_PROMPT_START)) {
        sceneNoteRequests.push(body);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(sceneNoteScript.shift() ?? {}) } }] }));
        return;
      }
      // The read of a turn for a pop scare: no scare, unless the test says
      // what the reader saw with model.scares([...]).
      if (String(body.messages?.[0]?.content ?? "").startsWith(SCARE_PROMPT_START)) {
        scareRequests.push(body);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(scareScript.shift() ?? { scare: false, sound: "none", picture: "" }) } }] }));
        return;
      }
      // The read of an ended session for the World tab's From play
      // (src/lib/dm/session-proposals.ts): it proposes nothing, so a
      // scripted turn's replies are never spent on it.
      if (String(body.messages?.[0]?.content ?? "").startsWith("You read part of a tabletop game session")) {
        proposalRequests.push(body);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "{}" } }] }));
        return;
      }
      // The quest check at a chapter close (src/lib/dm/quest-check.ts
      // QUEST_CHECK_SYSTEM): nothing finished and no job taken, so a scripted
      // turn's replies are never spent on it.
      if (String(body.messages?.[0]?.content ?? "").startsWith(QUEST_CHECK_PROMPT_START)) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify({ done: [], taken: null }) } }] }));
        return;
      }
      // The session recap's reads: a default recap, unless the test says what
      // each read answers with model.recaps([...]) (text, or a failure()).
      if (isRecapRead(body)) {
        recapRequests.push(body);
        const entry = recapScript.shift();
        if (entry?.fail) {
          res.writeHead(entry.fail.status, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: entry.fail.message, type: "server_error" } }));
          return;
        }
        const answer = typeof entry === "string" ? entry : defaultRecapAnswer(body);
        if (body.stream) {
          sse(res, reply({ text: answer }));
          return;
        }
        completion(res, reply({ text: answer }));
        return;
      }
      // A story message put into another language
      // (src/lib/dm/story-translation.ts): marked with the language, unless
      // the test says otherwise with model.translator((text, language) =>
      // string, failure() or a promise of either).
      if (String(body.messages?.[0]?.content ?? "").startsWith(TRANSLATION_PROMPT_START)) {
        translationRequests.push(body);
        const text = String(body.messages[1].content).replace(/^<text>\n|\n<\/text>$/g, "");
        const language = / into ([^.]+)\./.exec(body.messages[0].content)[1];
        Promise.resolve(translator ? translator(text, language) : `«${language}» ${text}`).then((answer) => {
          if (answer?.fail) {
            res.writeHead(answer.fail.status, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: { message: answer.fail.message, type: "server_error" } }));
            return;
          }
          (body.stream ? sse : completion)(res, reply({ text: answer }));
        });
        return;
      }
      if (isReaderRequest(body)) {
        readerRequests.push(body);
        // An entry given as { for, claims } answers only the read of a
        // passage holding those words; a read from some other turn still
        // in flight (another world's, finishing late on a slow runner) takes
        // the next plain entry, never it.
        const text = JSON.stringify(body.messages ?? []);
        const isKeyed = (entry) => typeof entry?.for === "string" && Array.isArray(entry.claims);
        const keyed = readerScript.findIndex((entry) => isKeyed(entry) && text.includes(JSON.stringify(entry.for).slice(1, -1)));
        const plain = readerScript.findIndex((entry) => !isKeyed(entry));
        const at = keyed >= 0 ? keyed : plain;
        const entry = at >= 0 ? readerScript.splice(at, 1)[0] : undefined;
        answerReader(res, isKeyed(entry) ? entry.claims : (entry ?? []));
        return;
      }
      // The read of the players' words for whether the party parts, as a
      // turn opens (src/lib/dm/party-split.ts readParting): nobody parts,
      // unless the test says who with model.parting([...]), so a scripted
      // turn's replies are never spent on it.
      if (String(body.messages?.[0]?.content ?? "").startsWith(PARTING_PROMPT_START)) {
        partingRequests.push(body);
        // Held (model.holdParting()), the turn waits here while it is still
        // being set up, before it has a row or a prompt.
        const gate = partingGate;
        partingGate = null;
        gate?.reached();
        Promise.resolve(gate?.released).then(() => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(partingScript.shift() ?? { who: [], done: false }) } }] }));
        });
        return;
      }
      // A chapter's upkeep (src/lib/dm/chapter-upkeep.ts), once a test has
      // asked for it with model.chapterWork(): its summary, and the story
      // plan a table with no arc is asked for, are answered apart from the
      // script. They run as steps behind play, so where they fall among a
      // test's turns is not the test's to count.
      if (chapterWork) {
        const system = String(body.messages?.[0]?.content ?? "");
        const answer = system.startsWith("You are closing a chapter of an ongoing")
          ? chapterWork.summary
          : CHAPTER_WORK_PROMPTS.some((start) => system.startsWith(start))
            ? "{}"
            : null;
        if (answer !== null) {
          chapterRequests.push(body);
          const send = () => {
            if (body.stream) {
              sse(res, reply({ text: answer }));
              return;
            }
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: answer } }] }));
          };
          // The summary waits on a hold a test set, as a slow model would.
          Promise.resolve(answer === chapterWork.summary ? chapterWork.gate : null).then(send);
          return;
        }
      }
      // And the read of a split party's words for a coming together
      // (src/lib/dm/party-rejoin.ts rejoinIfSaid): nobody has, unless the
      // test says who with model.rejoin([...]).
      if (String(body.messages?.[0]?.content ?? "").startsWith(REJOIN_PROMPT_START)) {
        rejoinRequests.push(body);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(rejoinScript.shift() ?? { who: [] }) } }] }));
        return;
      }
      requests.push(body);
      slotState.restarted = false;
      // llama-server reads each call of the history back as JSON before it
      // renders a template that takes arguments as an object, and answers a
      // call that is none with a 500 in these words, strict or not.
      const unread = unreadableCallArguments(body.messages);
      if (unread.length) {
        shapeFaults.push(...unread);
        console.error(`[fake model] refused a request llama-server refuses: ${unread.join("; ")}`);
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { code: 500, message: "Failed to parse tool call arguments as JSON: [json.exception.parse_error.101] parse error at line 1, column 38: syntax error while parsing value - unexpected end of input; expected '\"'", type: "server_error" } }));
        return;
      }
      const faults = strict ? chatShapeErrors(body.messages) : [];
      if (faults.length) {
        shapeFaults.push(...faults);
        console.error(`[fake model] refused a request a strict backend refuses: ${faults.join("; ")}`);
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: `Invalid request: ${faults[0]}.`, type: "invalid_request_error" } }));
        return;
      }
      const entry = script[served] ?? fallback;
      served += 1;
      if (entry.fail) {
        res.writeHead(entry.fail.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: entry.fail.message, type: "server_error" } }));
        return;
      }
      if (body.stream) {
        const kept = body.return_progress && slotState.progress ? slotState.progress(body) : null;
        if (kept !== null) {
          res.writeHead(200, { "Content-Type": "text/event-stream" });
          res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: "assistant", content: null }, finish_reason: null }], prompt_progress: { total: 30_000, cache: kept, processed: kept, time_ms: 0 } })}\n\n`);
          const reading = setTimeout(() => sse(res, entry), kept < 1_000 ? 20_000 : 0);
          res.on("close", () => {
            if (!res.writableEnded) {
              clearTimeout(reading);
              slotState.stopped += 1;
            }
          });
          return;
        }
        sse(res, entry);
        return;
      }
      completion(res, entry);
    });
  });
  // Node closes an idle keep-alive socket after five seconds; a test that
  // sets up a fight between two requests can take that long, and a request
  // written onto the socket as it closes fails before any reply. The
  // backend fetch retries that once, and this server never closes idle
  // sockets, so the suites do not depend on the timing either way.
  server.keepAliveTimeout = 0;
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
  // A context window stated up front, so no request goes to probe one.
  process.env.OPENAI_COMPAT_CONTEXT = process.env.OPENAI_COMPAT_CONTEXT ?? "65536";

  const campaigns = await import("../../src/lib/db/campaigns.ts");
  const { getDatabase } = await import("../../src/lib/db/core.ts");
  const messages = await import("../../src/lib/db/messages.ts");
  const { startDmTurn } = await import("../../src/lib/dm/turn.ts");

  return {
    requests,
    shapeFaults,
    counted,
    counts,
    readerRequests,
    proposalRequests,
    // What the read for hand-offs answers, one list of item claims per read
    // (none once they run out), and the reads it was sent.
    itemRequests,
    items: (entries) => {
      itemScript = [...entries];
      itemRequests.length = 0;
      globalThis.__odmItemReadings?.clear();
      globalThis.__odmItemLooks?.clear();
    },
    // What the second look at a gain or a payment answers, one per look:
    // true when the hand-off stands (the default), false when the thing was
    // not taken or the money not paid; and the looks it was sent.
    lookRequests,
    looks: (entries) => {
      lookScript = [...entries];
      lookRequests.length = 0;
      globalThis.__odmItemLooks?.clear();
    },
    // What the read of a player's words answers, one per read:
    // { acts, holds, declines, ends } (player-word-read.ts), and the reads
    // it was sent. A reading is kept by its words, so a test words each
    // line it wants read afresh differently.
    wordRequests,
    // What the pop scare read of each turn answers, in order.
    // What the read of a player's words says of a cast nothing paid for:
    // { casts, on } for each read, in order.
    castAsked: (entries) => {
      castAskedScript = [...entries];
      castAskedRequests.length = 0;
    },
    castAskedRequests,
    sceneNotes: (entries) => {
      sceneNoteScript = [...entries];
      sceneNoteRequests.length = 0;
    },
    sceneNoteRequests,
    prologue(text) {
      prologueText = text;
      prologueRequests.length = 0;
    },
    prologueRequests,
    placement: (entries) => {
      placementScript = [...entries];
      placementRequests.length = 0;
    },
    placementRequests,
    scares: (entries) => {
      scareScript = [...entries];
      scareRequests.length = 0;
    },
    scareRequests,
    // What the session recap's reads answer, in order (a string, or
    // failure(status) for a read that fails), and the reads it was sent.
    recapRequests,
    recaps: (entries) => {
      recapScript = [...entries];
      recapRequests.length = 0;
    },
    // Who answers the story's translations, and the requests they were sent.
    translationRequests,
    translator: (answer) => {
      translator = answer;
      translationRequests.length = 0;
    },
    words: (entries) => {
      wordScript = [...entries];
      wordRequests.length = 0;
    },
    // What the parting read answers, one per read:
    // { who: [{ name, way, to, near, quote }], done }.
    partingRequests,
    parting: (entries) => {
      partingScript = [...entries];
      partingRequests.length = 0;
    },
    // What the read of a split party's words answers, one per read:
    // { who: [{ name, with, quote }] }.
    rejoinRequests,
    rejoin: (entries) => {
      rejoinScript = [...entries];
      rejoinRequests.length = 0;
    },
    // The next parting read is held until release(): `reached` settles once
    // the turn is waiting on it, so a test can post while the turn opens.
    holdParting: () => {
      let release = () => {};
      let reached = () => {};
      const released = new Promise((resolve) => (release = resolve));
      const waiting = new Promise((resolve) => (reached = resolve));
      partingGate = { released, reached };
      // A post that does not speak of parting asks for no reading
      // (parting-words.ts): that is said, and not waited on for ever.
      const unasked = new Promise((_, reject) => setTimeout(() => reject(new Error("the parting reader was never asked: the post must speak of parting")), 60_000).unref());
      unasked.catch(() => {});
      return { reached: Promise.race([waiting, unasked]), release };
    },
    slotLog,
    slots: {
      restart: () => {
        slotState.restarted = true;
      },
      loseFiles: () => slotState.files.clear(),
      // How long a restore waits on the slot before it answers (0: at once).
      restoreAfter: (ms) => {
        slotState.restoreAfterMs = ms;
      },
      files: () => [...slotState.files],
      set cached(tokens) {
        slotState.cached = tokens;
      },
      set progress(answer) {
        slotState.progress = answer;
      },
      get stopped() {
        return slotState.stopped;
      },
      // The prompt's size as the server reports it. A table's estimate is
      // scaled to this figure (src/lib/dm/token-calibration.ts), so a test of
      // a small window sets one a prompt of that window can have.
      set prompt(tokens) {
        slotState.prompt = tokens;
      },
    },
    // What the claims reader answers, one list of claims per reader call,
    // or { for: "words", claims } for the read of the passage with those words.
    claims: (entries) => {
      readerScript = [...entries];
      readerRequests.length = 0;
      globalThis.__odmReaderReplies?.clear();
    },
    served: () => served,
    script: (entries) => {
      script = entries;
      served = 0;
      requests.length = 0;
      globalThis.__odmReaderReplies?.clear();
      globalThis.__odmItemReadings?.clear();
    },
    // From here on a chapter's upkeep is answered apart from the script:
    // its summary with `summary` (an object, sent as JSON), and the story
    // plan and the arc's own reads with "{}". `hold: true` keeps the summary
    // waiting, as a slow model would, until the release() it returns is
    // called. chapterRequests holds what was asked.
    chapterRequests,
    chapterWork: ({ summary = { title: "A Chapter", summary: "The party went on.", highlights: [], facts: [] }, hold = false } = {}) => {
      let release = () => {};
      const gate = hold
        ? new Promise((resolve) => {
            release = resolve;
          })
        : null;
      chapterWork = { summary: JSON.stringify(summary), gate };
      chapterRequests.length = 0;
      return { release };
    },
    // The world's campaign talks to this server, with no pictures to draw.
    pointAt: (world) => {
      // Only an admin's campaign runs on a backend address of its own
      // (src/lib/db/settings.ts), so this world's owner is one. Pointing the
      // server's own backend here instead would send every other world's
      // turns to the script too.
      getDatabase().prepare(`UPDATE users SET is_admin = 1 WHERE id = ?`).run(world.owner.id);
      campaigns.updateStorySettings(world.campaignId, {
        textProvider: "custom",
        customBaseUrl: baseUrl,
        customModel: "fake",
        imageGenerationEnabled: false,
        autoImages: false,
      });
    },
    // A player's line, then one whole DM turn. Returns the DM's message as
    // stored, or null when the turn wrote none.
    turn: async (world, line, characterId, userId = world.owner.id, extra = {}) => {
      const seq = campaigns.allocateSeq(world.campaignId);
      messages.insertCampaignMessage({
        campaignId: world.campaignId,
        seq,
        authorType: "player",
        userId,
        characterId,
        content: line,
        ...extra,
      });
      await startDmTurn(world.campaignId);
      const dm = messages.listRecentMessages(world.campaignId, 40).filter((entry) => entry.authorType === "dm");
      const last = dm[dm.length - 1];
      return last && last.seq > seq ? last : null;
    },
    // The tool results a request carried, keyed by the call id they answer,
    // in the order the conversation holds them.
    results: (request) =>
      request.messages
        .filter((message) => message.role === "tool")
        .map((message) => ({ id: message.tool_call_id, result: JSON.parse(message.content) })),
    close: () => server.close(),
  };
}

// A reply the fake model holds back until release() is called: the DM turn
// waits on it mid-stream, the way a slow model keeps a table waiting, while
// the test posts what players send in the meantime.
export function held(entry) {
  let release = () => {};
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  return { entry: { ...entry, held: gate }, release };
}
