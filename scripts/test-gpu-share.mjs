// One machine for the storyteller and ComfyUI (issue 1403).
//
// A map or a fight's portraits are queued from inside a turn, and a turn can
// start while a picture is half painted. On one graphics card too small for
// both, each model's memory was then moved out for the other's over and
// over: the picture froze and the storyteller fell to a quarter of a token a
// second. Held here:
// - which storyteller and ComfyUI are one machine, and which of those share
//   one dedicated card (src/lib/gpu-share-logic.ts);
// - a picture waits for the storyteller to fall quiet, a turn or upkeep,
//   for a bounded time, and never where the storyteller is elsewhere;
// - on one dedicated card a turn stops a picture being painted, only a job
//   of ours is ever stopped, the picture is painted again after the turn,
//   and ComfyUI is asked to move its models out once the pictures are done;
// - a machine whose memory holds both stops nothing and unloads nothing;
// - upkeep waits for a picture being painted, for a bounded time, and a
//   turn's call never waits;
// - the requests ComfyUI is sent for all of it (src/lib/comfyui.ts).
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-gpu-share-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
delete process.env.OLLAMA_BASE_URL;

register("./lib/register-alias.mjs", import.meta.url);

const logic = await import("../src/lib/gpu-share-logic.ts");
const share = await import("../src/lib/gpu-share.ts");
const { comfySharing, paintBesideStoryteller } = await import("../src/lib/comfy-beside-storyteller.ts");
const { generateComfyImage } = await import("../src/lib/comfyui.ts");
const { imageVariantsSettled } = await import("../src/lib/image-variants.ts");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// What must happen is waited for, however slow the runner; only what must
// not happen is given a fixed time to happen in.
async function until(what, done, limitMs = 15_000) {
  for (let waited = 0; !done(); waited += 5) {
    assert.ok(waited < limitMs, `timed out waiting for ${what}`);
    await sleep(5);
  }
}
const forget = () => {
  globalThis.__odmGpuShare = undefined;
  globalThis.__odmComfyCards = undefined;
  globalThis.__odmMediaStats = undefined;
};
// A storyteller call that runs until released.
function held(host, turn) {
  let release = () => {};
  const done = share.duringStorytellerCall(host, turn, () => new Promise((resolve) => (release = resolve)));
  return { release: () => (release(), done) };
}

const COMFY = "http://127.0.0.1:8188";
const CARD = { name: "NVIDIA GeForce RTX 3070 Ti", memoryGb: 8, ramGb: 32, torch: "", comfyui: "" };
const POOL = { name: "AMD Radeon 8060S Graphics", memoryGb: 120, ramGb: 125, torch: "", comfyui: "" };
const FAST = { quietMs: 60, pollMs: 10, maxWaitMs: 5_000 };

let passed = 0;
async function test(name, fn) {
  forget();
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

// ---- which machine, which card ----------------------------------------------------

await test("a host that will not list its network interfaces still gets its turns and pictures", () => {
  // A locked-down container refuses the list, and the throw ended the turn
  // that asked (a contributor's find, 2027-01-02).
  const listed = os.networkInterfaces;
  delete globalThis.__odmGpuShare;
  os.networkInterfaces = () => {
    throw new Error("uv_interface_addresses returned Unknown system error 1");
  };
  try {
    assert.equal(share.onOneMachine("127.0.0.1", "http://localhost:8188"), true);
    assert.equal(share.onOneMachine("192.168.7.20", "http://localhost:8188"), false);
  } finally {
    os.networkInterfaces = listed;
    delete globalThis.__odmGpuShare;
  }
});

await test("addresses on one machine are told from addresses on two", () => {
  assert.equal(logic.hostOfUrl("http://LocalHost:8080/v1"), "localhost");
  assert.equal(logic.hostOfUrl("127.0.0.1:8188"), "127.0.0.1");
  assert.equal(logic.hostOfUrl("http://[::1]:8188"), "::1");
  assert.equal(logic.hostOfUrl(""), "");
  assert.equal(logic.hostOfUrl("http://"), "");

  assert.ok(logic.sameMachine("localhost", "127.0.0.1"), "two loopback names");
  assert.ok(logic.sameMachine("::1", "127.0.0.1"));
  assert.ok(logic.sameMachine("host.docker.internal", "host.docker.internal"), "the same name twice");
  assert.ok(logic.sameMachine("192.168.7.20", "localhost", ["192.168.7.20"]), "the server's own address beside a loopback name");
  assert.ok(!logic.sameMachine("192.168.7.20", "localhost"), "another machine's address");
  assert.ok(!logic.sameMachine("192.168.7.20", "192.168.7.21", ["192.168.7.20"]));
  assert.ok(!logic.sameMachine("api.openai.com", "127.0.0.1"));
  assert.ok(!logic.sameMachine("", "127.0.0.1"), "no storyteller of the server's own");
  assert.ok(!logic.sameMachine("", ""));
});

await test("one dedicated card is told from a machine whose memory holds both", () => {
  assert.equal(logic.cardSharing({ beside: false, card: { memoryGb: 8, unified: false } }), "apart");
  assert.equal(logic.cardSharing({ beside: true, card: { memoryGb: 8, unified: false } }), "card");
  assert.equal(logic.cardSharing({ beside: true, card: { memoryGb: 24, unified: false } }), "card", "a card is filled by the storyteller sized for it");
  assert.equal(logic.cardSharing({ beside: true, card: { memoryGb: 120, unified: true } }), "machine");
  assert.equal(logic.cardSharing({ beside: true, card: null }), "machine", "a ComfyUI that says nothing of its card");
  assert.equal(logic.cardSharing({ beside: true, card: { memoryGb: 0, unified: false } }), "machine");

  // As the route reads it: the storyteller's host against ComfyUI's address.
  assert.equal(comfySharing(COMFY, CARD, "localhost"), "card");
  assert.equal(comfySharing(COMFY, POOL, "localhost"), "machine");
  assert.equal(comfySharing(COMFY, { ...CARD, name: "Apple M3", memoryGb: 64, ramGb: 64 }, "127.0.0.1"), "machine", "a Mac's one pool");
  assert.equal(comfySharing(COMFY, { ...CARD, name: "cpu", memoryGb: 32, ramGb: 32 }, "127.0.0.1"), "machine", "ComfyUI on the processor");
  assert.equal(comfySharing(COMFY, CARD, "api.openai.com"), "apart");
  assert.equal(comfySharing(COMFY, CARD, ""), "apart", "an agent program");
  assert.equal(comfySharing("http://192.168.7.44:8188", CARD, "localhost"), "apart", "ComfyUI on another machine");

  assert.equal(share.storytellerHost({ provider: "custom", baseUrl: "http://127.0.0.1:8080/v1" }), "127.0.0.1");
  assert.equal(share.storytellerHost({ provider: "local", baseUrl: "" }), "127.0.0.1", "Ollama where model-client dials it");
  assert.equal(share.storytellerHost({ provider: "harness", baseUrl: "" }), "");
});

await test("the wait for quiet is bounded and bridges the gaps inside a turn", () => {
  assert.deepEqual(logic.quietCheck({ busy: true, quietMs: 0, waitedMs: 0 }), { wait: true, ms: 250 });
  assert.deepEqual(logic.quietCheck({ busy: false, quietMs: 400, waitedMs: 0 }), { wait: true, ms: 250 }, "a gap between a turn's calls is not quiet yet");
  assert.deepEqual(logic.quietCheck({ busy: false, quietMs: logic.QUIET_MS - 100, waitedMs: 0 }), { wait: true, ms: 100 });
  assert.deepEqual(logic.quietCheck({ busy: false, quietMs: logic.QUIET_MS, waitedMs: 0 }), { wait: false });
  assert.deepEqual(logic.quietCheck({ busy: true, quietMs: 0, waitedMs: logic.MAX_QUIET_WAIT_MS }), { wait: false }, "painted anyway, late");
});

// ---- who is using the machine -----------------------------------------------------

await test("a storyteller's calls are seen from the ComfyUI beside it, and from no other", async () => {
  assert.deepEqual(share.storytellerBeside(COMFY), { known: false, busy: false, turn: false, quietMs: Number.POSITIVE_INFINITY });
  const upkeep = held("localhost", false);
  assert.deepEqual({ ...share.storytellerBeside(COMFY), quietMs: 0 }, { known: true, busy: true, turn: false, quietMs: 0 });
  const turn = held("127.0.0.1", true);
  assert.equal(share.storytellerBeside(COMFY).turn, true);
  assert.equal(share.storytellerBeside("http://192.168.7.44:8188").known, false, "a ComfyUI on another machine");
  await turn.release();
  assert.equal(share.storytellerBeside(COMFY).turn, false);
  assert.equal(share.storytellerBeside(COMFY).busy, true, "the upkeep is still running");
  await upkeep.release();
  const after = share.storytellerBeside(COMFY);
  assert.ok(after.known && !after.busy && after.quietMs < 1_000, JSON.stringify(after));

  // A call that throws is still counted out.
  await assert.rejects(share.duringStorytellerCall("localhost", true, async () => Promise.reject(new Error("backend down"))));
  assert.equal(share.storytellerBeside(COMFY).busy, false);
  // An agent program has no host: nothing is counted.
  await share.duringStorytellerCall("", true, async () => {});
});

await test("upkeep waits for a picture being painted beside it, and not for long", async () => {
  assert.equal(share.pictureBeside("localhost"), false);
  let finish = () => {};
  const painting = share.whilePainting(COMFY, () => new Promise((resolve) => (finish = resolve)));
  assert.equal(share.pictureBeside("localhost"), true);
  assert.equal(share.pictureBeside("api.openai.com"), false);
  assert.equal(share.pictureBeside(""), false);

  const waiting = share.waitForPictures("127.0.0.1", { pollMs: 10 });
  await sleep(80);
  finish();
  await painting;
  const waited = await waiting;
  assert.ok(waited >= 70 && waited < 4_000, `upkeep waited ${waited} ms for the picture`);
  assert.equal(await share.waitForPictures("127.0.0.1", { pollMs: 10 }).then((ms) => ms < 1_000), true, "nothing painting, nothing to wait for");

  // A picture that never finishes holds upkeep only so long.
  const stuck = share.whilePainting(COMFY, () => new Promise((resolve) => (finish = resolve)));
  const capped = await share.waitForPictures("localhost", { pollMs: 10, maxWaitMs: 60 });
  assert.ok(capped >= 60 && capped < 4_000, `upkeep gave up after ${capped} ms`);
  finish();
  await stuck;
});

// ---- the picture, painted through a ComfyUI that only records -----------------------

// `paints(id)`: whether that job is painted yet. `running`: the jobs ComfyUI
// says it is painting; ours unless told otherwise.
function door({ device = CARD, paints = () => true, running, done = () => undefined } = {}) {
  const log = [];
  let queued = 0;
  return {
    log,
    told: () => log.filter((entry) => entry[0] === "tell").map((entry) => [entry[1], entry[2]]),
    queuedAt: () => log.filter((entry) => entry[0] === "queue").map((entry) => entry[2]),
    queue: async () => {
      queued += 1;
      log.push(["queue", `p${queued}`, Date.now()]);
      return `p${queued}`;
    },
    finished: async (id, givesWay) => {
      for (;;) {
        await sleep(10);
        if (paints(id)) return { id };
        if (givesWay && (await givesWay())) return null;
      }
    },
    done: async (id) => done(id),
    running: async () => (running ? running() : [`p${queued}`]),
    tell: async (pathname, body) => {
      log.push(["tell", pathname, body]);
    },
    device: async () => {
      log.push(["device"]);
      return device;
    },
  };
}
const seen = async (host = "localhost") => share.duringStorytellerCall(host, true, async () => {});

await test("with no storyteller beside it a picture is painted as ever, and ComfyUI is asked nothing new", async () => {
  const comfy = door();
  const started = Date.now();
  const { picture } = await paintBesideStoryteller(COMFY, comfy, FAST);
  assert.deepEqual(picture, { id: "p1" });
  assert.ok(Date.now() - started < 2_000, "it waited for nobody");
  assert.deepEqual(comfy.log.map((entry) => entry[0]), ["queue"], "no card asked for, nothing unloaded");
});

await test("a picture queued inside a turn waits for the storyteller to fall quiet", async () => {
  for (const turn of [true, false]) {
    forget();
    const call = held("localhost", turn);
    const comfy = door();
    const painting = paintBesideStoryteller(COMFY, comfy, FAST);
    await sleep(150);
    assert.deepEqual(comfy.log, [], turn ? "the picture started while a turn was writing" : "the picture started while upkeep was running");
    const releasedAt = Date.now();
    await call.release();
    const { began } = await painting;
    assert.ok(comfy.queuedAt()[0] - releasedAt >= FAST.quietMs - 5, "queued in the gap between two calls of one turn");
    assert.ok(began >= releasedAt, "the wait is counted as painting time");
  }
});

await test("a storyteller on another machine holds no picture up", async () => {
  const call = held("narrator.example", true);
  const comfy = door();
  const started = Date.now();
  await paintBesideStoryteller(COMFY, comfy, FAST);
  assert.ok(Date.now() - started < 2_000, "it waited on a storyteller that is not beside it");
  assert.deepEqual(comfy.log.map((entry) => entry[0]), ["queue"]);
  await call.release();
});

await test("a storyteller that never falls quiet still gets its pictures, late", async () => {
  const call = held("localhost", false);
  const comfy = door();
  const started = Date.now();
  await paintBesideStoryteller(COMFY, comfy, { ...FAST, maxWaitMs: 120 });
  const waited = Date.now() - started;
  assert.ok(waited >= 120 && waited < 4_000, `painted after ${waited} ms`);
  await call.release();
});

await test("on one dedicated card a turn stops the picture, which is painted again after it", async () => {
  await seen();
  let turn;
  const comfy = door({ paints: (id) => id === "p2" });
  const painting = paintBesideStoryteller(COMFY, comfy, FAST);
  await until("the first painting", () => comfy.queuedAt().length === 1);
  turn = held("localhost", true);
  await until("the stop", () => comfy.told().length === 2);
  assert.deepEqual(comfy.told(), [["/interrupt", { prompt_id: "p1" }], ["/free", { unload_models: true }]], "our own job stopped, and the card's memory given back");
  await sleep(FAST.quietMs + 80);
  assert.equal(comfy.queuedAt().length, 1, "not queued again while the turn runs");
  const releasedAt = Date.now();
  await turn.release();
  const { picture, began } = await painting;
  assert.deepEqual(picture, { id: "p2" });
  assert.ok(comfy.queuedAt()[1] - releasedAt >= FAST.quietMs - 5);
  assert.ok(began >= releasedAt, "the stopped painting is not counted in the picture's time");
  assert.deepEqual(comfy.told().at(-1), ["/free", { unload_models: true }], "unloaded once the picture is done");
  assert.equal(comfy.told().length, 3);
});

await test("a job of ours still waiting in ComfyUI's queue is taken out of it, and nobody else's is stopped", async () => {
  await seen();
  const comfy = door({ paints: (id) => id === "p2", running: () => ["someone-elses"] });
  const painting = paintBesideStoryteller(COMFY, comfy, FAST);
  await until("the first painting", () => comfy.queuedAt().length === 1);
  const turn = held("localhost", true);
  await until("the stop", () => comfy.told().length === 2);
  assert.deepEqual(comfy.told()[0], ["/queue", { delete: ["p1"] }]);
  assert.ok(!comfy.told().some(([pathname]) => pathname === "/interrupt"), "another program's picture was interrupted");
  await turn.release();
  await painting;
});

await test("upkeep does not stop a picture, only a turn does", async () => {
  await seen();
  let painted = false;
  const comfy = door({ paints: () => painted });
  const painting = paintBesideStoryteller(COMFY, comfy, FAST);
  await until("the painting", () => comfy.queuedAt().length === 1);
  const upkeep = held("localhost", false);
  await sleep(120);
  assert.deepEqual(comfy.told(), [], "upkeep stopped a picture");
  painted = true;
  await painting;
  assert.equal(comfy.queuedAt().length, 1);
  await upkeep.release();
});

await test("the next turn's first call, sent ahead, stops a picture as the turn would", async () => {
  await seen();
  const comfy = door({ paints: (id) => id === "p2" });
  const painting = paintBesideStoryteller(COMFY, comfy, FAST);
  await until("the first painting", () => comfy.queuedAt().length === 1);
  // As src/lib/dm/model.ts counts a call with turnAhead: a turn's.
  const ahead = held("localhost", true);
  await until("the stop", () => comfy.told().length === 2);
  assert.deepEqual(comfy.told()[0], ["/interrupt", { prompt_id: "p1" }]);
  await ahead.release();
  await painting;
});

await test("a machine whose memory holds both stops nothing and unloads nothing", async () => {
  for (const device of [POOL, null]) {
    forget();
    await seen();
    let painted = false;
    const comfy = door({ device, paints: () => painted });
    const painting = paintBesideStoryteller(COMFY, comfy, FAST);
    await until("the painting", () => comfy.queuedAt().length === 1);
    const turn = held("localhost", true);
    await sleep(120);
    assert.deepEqual(comfy.told(), [], device ? "a unified pool's picture was stopped" : "a picture was stopped on a card nobody described");
    painted = true;
    await painting;
    assert.deepEqual(comfy.told(), [], "nothing is unloaded where both fit");
    assert.equal(comfy.queuedAt().length, 1);
    await turn.release();
  }
});

await test("a picture stopped twice is painted through the third time", async () => {
  await seen();
  const comfy = door({ paints: () => false });
  let painted = false;
  comfy.finished = async (id, givesWay) => {
    for (;;) {
      await sleep(10);
      if (painted) return { id };
      if (givesWay && (await givesWay())) return null;
    }
  };
  const painting = paintBesideStoryteller(COMFY, comfy, FAST);
  const interrupts = () => comfy.told().filter(([pathname]) => pathname === "/interrupt").length;
  for (const round of [1, 2]) {
    await until(`painting ${round}`, () => comfy.queuedAt().length === round);
    const turn = held("localhost", true);
    await until(`stop ${round}`, () => interrupts() === round && comfy.told().length === round * 2);
    await turn.release();
  }
  await until("the third painting", () => comfy.queuedAt().length === 3);
  const turn = held("localhost", true);
  await sleep(150);
  assert.equal(comfy.told().filter(([pathname]) => pathname === "/interrupt").length, 2, "stopped a third time: a quick table would never see its pictures");
  painted = true;
  const { picture } = await painting;
  assert.deepEqual(picture, { id: "p3" });
  await turn.release();
  assert.equal(logic.MAX_YIELDS, 2);
});

await test("a picture finished just as it was stopped is taken, not painted twice", async () => {
  await seen();
  const comfy = door({ paints: () => false, done: (id) => ({ id, late: true }) });
  const painting = paintBesideStoryteller(COMFY, comfy, FAST);
  await until("the painting", () => comfy.queuedAt().length === 1);
  const turn = held("localhost", true);
  const { picture } = await painting;
  assert.deepEqual(picture, { id: "p1", late: true });
  assert.equal(comfy.queuedAt().length, 1);
  await turn.release();

  // A stopped job reads as a failed one: that is not the picture failing.
  forget();
  await seen();
  const stopped = door({
    paints: (id) => id === "p2",
    done: () => {
      throw new Error("ComfyUI failed to run the workflow.");
    },
  });
  const again = paintBesideStoryteller(COMFY, stopped, FAST);
  await until("the first painting", () => stopped.queuedAt().length === 1);
  const next = held("localhost", true);
  await until("the stop", () => stopped.told().length === 2);
  await next.release();
  assert.deepEqual((await again).picture, { id: "p2" });
});

await test("ComfyUI keeps its models between two pictures and lets go after the last", async () => {
  await seen();
  globalThis.__odmMediaStats = new Map([["gpu", { waiting: 1, running: 1, lastWaitMs: 0, lastRunMs: 0, superseded: 0 }]]);
  const first = door();
  await paintBesideStoryteller(COMFY, first, FAST);
  assert.deepEqual(first.told(), [], "unloaded with another picture waiting behind it");
  globalThis.__odmMediaStats.get("gpu").waiting = 0;
  const last = door();
  await paintBesideStoryteller(COMFY, last, FAST);
  assert.deepEqual(last.told(), [["/free", { unload_models: true }]]);
});

// ---- the same, as requests to a ComfyUI --------------------------------------------

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

await test("ComfyUI is asked which job runs, told to stop ours by its id, and to move its models out", async () => {
  const realFetch = globalThis.fetch;
  const repoCwd = process.cwd();
  process.chdir(dir);
  const calls = [];
  const stopped = new Set();
  let queued = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ at: Date.now(), method: init?.method ?? "GET", path: url.pathname, body, redirect: init?.redirect });
    const json = (value) => Response.json(value);
    if (url.origin !== COMFY) return new Response("elsewhere", { status: 500 });
    if (url.pathname === "/system_stats") {
      return json({ system: { ram_total: 32 * 1024 ** 3 }, devices: [{ name: "cuda:0 NVIDIA GeForce RTX 3070 Ti : cudaMallocAsync", type: "cuda", vram_total: 8 * 1024 ** 3 }] });
    }
    if (url.pathname === "/object_info/CheckpointLoaderSimple") {
      return json({ CheckpointLoaderSimple: { input: { required: { ckpt_name: [["model.safetensors"]] } } } });
    }
    if (url.pathname === "/prompt") {
      queued += 1;
      return json({ prompt_id: `p${queued}` });
    }
    if (url.pathname === "/queue" && !init?.method) {
      // As ComfyUI lists a running job: [number, id, graph, extra, outputs].
      return json({ queue_running: [[4, `p${queued}`, {}, {}, []]], queue_pending: [] });
    }
    if (url.pathname === "/interrupt") {
      stopped.add(body?.prompt_id);
      return new Response(null, { status: 200 });
    }
    if (url.pathname === "/free" || url.pathname === "/queue") return new Response(null, { status: 200 });
    if (url.pathname.startsWith("/history/")) {
      const id = url.pathname.split("/").pop();
      if (stopped.has(id)) return json({ [id]: { status: { status_str: "error", completed: false }, outputs: {} } });
      // The first painting takes until it is stopped; the second is quick.
      return id === "p1"
        ? json({})
        : json({ [id]: { status: { completed: true }, outputs: { 7: { images: [{ filename: "out.png", subfolder: "", type: "output" }] } } } });
    }
    if (url.pathname === "/view") return new Response(PNG, { headers: { "content-type": "image/png" } });
    return new Response("not found", { status: 404 });
  };
  try {
    await seen("127.0.0.1");
    const painting = generateComfyImage({ url: COMFY, checkpoint: "model.safetensors", prompt: "a tavern", mode: "fast", aspect: "square", seed: 9 });
    const until = async (what, done) => {
      for (let waited = 0; !done(); waited += 25) {
        assert.ok(waited < 15_000, `timed out waiting for ${what}`);
        await sleep(25);
      }
    };
    const posted = (pathname) => calls.filter((call) => call.method === "POST" && call.path === pathname);
    await until("the first painting", () => posted("/prompt").length === 1);
    const turn = held("localhost", true);
    await until("the stop", () => posted("/free").length === 1);
    assert.deepEqual(posted("/interrupt").map((call) => call.body), [{ prompt_id: "p1" }]);
    assert.deepEqual(posted("/free")[0].body, { unload_models: true });
    assert.ok(calls.findIndex((call) => call.path === "/queue") < calls.findIndex((call) => call.path === "/interrupt"), "ComfyUI was told to interrupt before it was asked whose job runs");
    await sleep(300);
    assert.equal(posted("/prompt").length, 1, "painted again while the turn was still writing");
    await turn.release();
    const image = await painting;
    assert.equal(posted("/prompt").length, 2);
    assert.deepEqual(posted("/prompt")[0].body.prompt, posted("/prompt")[1].body.prompt, "the same picture, seed and all, is what is painted again");
    assert.equal(posted("/free").length, 2, "unloaded again once the picture was done");
    assert.ok(calls.every((call) => call.redirect === "manual"), "a request to ComfyUI would follow a redirect");
    assert.equal(image.backend, "comfyui");
    assert.ok(image.elapsedSeconds < 5, `the picture's own time, not the turn's: ${image.elapsedSeconds}s`);
    assert.ok(fs.existsSync(path.join(dir, "public", image.url)));
  } finally {
    globalThis.fetch = realFetch;
    process.chdir(repoCwd);
  }
});

// The picture's smaller copies are written in the background.
await imageVariantsSettled();
removeTempDir(dir);
console.log(`gpu-share: ${passed} passed`);
