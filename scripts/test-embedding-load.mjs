// Issue #1407: npm run fetch-model (and the setup step that runs it) loaded
// the model through embed(), so a cold download had the 20 s a turn's search
// waits, died with EmbedTimeout mid-file, and left the part on disk. Also
// here: the queue's hang ceiling, which read a slow first download as a hung
// one, and the sweep of parts a dead process left behind. Stub embedders
// throughout, so no model is downloaded.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  EmbedTimeout,
  configureEmbedTimeouts,
  embed,
  loadEmbeddingModel,
} from "../src/lib/embeddings.ts";
import { partWriter, sweepAbandonedParts } from "../src/lib/embedding-cache.ts";

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
  } finally {
    globalThis.__odmEmbedderPromise = undefined;
    globalThis.__odmEmbedderFailure = undefined;
    globalThis.__odmEmbedderProgressAt = undefined;
    globalThis.__odmEmbedTasks = undefined;
    configureEmbedTimeouts({ foregroundMs: 20_000, ceilingMs: 5 * 60_000, maxMs: 60 * 60_000 });
  }
  passed += 1;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const stubEmbedder = (texts) => Promise.resolve({ tolist: () => texts.map(() => new Array(384).fill(0.1)) });
// A model load that takes `ms`, as a cold download does.
const slowLoad = (ms) => wait(ms).then(() => stubEmbedder);

await test("fetching the model waits out a download longer than a turn's search budget", async () => {
  configureEmbedTimeouts({ foregroundMs: 50 });
  globalThis.__odmEmbedderPromise = slowLoad(200);
  // The old path: a turn's search gives up while the download runs.
  await assert.rejects(embed(["warm-up"]), EmbedTimeout);
  // The fetch path shares that download and waits for it.
  await loadEmbeddingModel();
  assert.equal(globalThis.__odmEmbedderFailure, undefined);
});

await test("an earlier failure's backoff does not stop someone fetching the model", async () => {
  globalThis.__odmEmbedderFailure = { at: Date.now(), failures: 1, permanent: false, error: new Error("offline earlier") };
  globalThis.__odmEmbedderPromise = slowLoad(10);
  await loadEmbeddingModel();
  assert.equal(globalThis.__odmEmbedderFailure, undefined);
  assert.equal((await embed(["after"]))[0].length, 384);
});

await test("a download that fails is reported, and the next load starts afresh", async () => {
  const failed = Promise.reject(new Error("connection reset"));
  globalThis.__odmEmbedderPromise = failed;
  await assert.rejects(loadEmbeddingModel(), /connection reset/);
  assert.equal(globalThis.__odmEmbedderPromise, undefined);
});

await test("a download still taking bytes past the ceiling is slow, not hung", async () => {
  configureEmbedTimeouts({ ceilingMs: 100 });
  globalThis.__odmEmbedderProgressAt = Date.now();
  const ticking = setInterval(() => {
    globalThis.__odmEmbedderProgressAt = Date.now();
  }, 30);
  try {
    globalThis.__odmEmbedderPromise = slowLoad(350);
    const [vector] = await embed(["indexed"], { background: true });
    assert.equal(vector.length, 384);
    assert.equal(globalThis.__odmEmbedderFailure, undefined);
  } finally {
    clearInterval(ticking);
  }
});

await test("a load that stops moving is still declared hung at the ceiling", async () => {
  configureEmbedTimeouts({ ceilingMs: 100 });
  globalThis.__odmEmbedderProgressAt = Date.now();
  globalThis.__odmEmbedderPromise = new Promise(() => {});
  void embed(["never"], { background: true }).catch(() => {});
  await wait(250);
  assert.match(String(globalThis.__odmEmbedderFailure?.error), /stopped answering/);
  assert.equal(globalThis.__odmEmbedTasks.running, false);
});

await test("a download that only trickles is declared hung once it has held the queue the longest a task may", async () => {
  configureEmbedTimeouts({ ceilingMs: 100, maxMs: 300 });
  globalThis.__odmEmbedderProgressAt = Date.now();
  const ticking = setInterval(() => {
    globalThis.__odmEmbedderProgressAt = Date.now();
  }, 30);
  try {
    globalThis.__odmEmbedderPromise = new Promise(() => {});
    void embed(["never"], { background: true }).catch(() => {});
    await wait(200);
    assert.equal(globalThis.__odmEmbedderFailure, undefined);
    await wait(250);
    assert.match(String(globalThis.__odmEmbedderFailure?.error), /stopped answering/);
    assert.equal(globalThis.__odmEmbedTasks.running, false);
  } finally {
    clearInterval(ticking);
  }
});

await test("a part names the process writing it", () => {
  assert.equal(partWriter("model.onnx.tmp.4242.k3j9x"), 4242);
  assert.equal(partWriter("model.onnx"), null);
  assert.equal(partWriter("tokenizer.json"), null);
});

await test("the sweep removes parts a dead process left and keeps every live download and finished file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-embedding-cache-"));
  try {
    const onnx = path.join(dir, "Xenova", "all-MiniLM-L6-v2", "onnx");
    fs.mkdirSync(onnx, { recursive: true });
    const file = (name) => {
      fs.writeFileSync(path.join(onnx, name), "x");
      return path.join(onnx, name);
    };
    const dead = file("model.onnx.tmp.900001.ab12");
    const live = file("model.onnx.tmp.900002.cd34");
    const mine = file(`model.onnx.tmp.${process.pid}.ef56`);
    const done = file("model.onnx");
    const removed = sweepAbandonedParts(dir, (pid) => pid === 900002);
    assert.deepEqual(removed, [dead]);
    assert.equal(fs.existsSync(dead), false);
    for (const kept of [live, mine, done]) assert.equal(fs.existsSync(kept), true, kept);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

await test("no cache folder yet is nothing to sweep", () => {
  assert.deepEqual(sweepAbandonedParts(path.join(os.tmpdir(), "odm-no-such-cache", String(process.pid))), []);
});

console.log(`test-embedding-load: ${passed} tests passed`);
