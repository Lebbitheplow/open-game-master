// The PDF reader's worker is handed to pdf.js only once it has answered
// (src/lib/pdf-import/worker-start-logic.ts has why: an import that sat on
// "Opening the book..." for good in the desktop app). Each way a worker can
// fail to start is held here with a stand-in for the worker; the same fault
// in a real browser is scenario 158 (pdf-import-worker-refused).
// Pure: no database, no server.
import assert from "node:assert/strict";
import fs from "node:fs";
import { suite } from "./lib/enforce-harness.mjs";

const { answeringWorker } = await import("../src/lib/pdf-import/worker-start-logic.ts");

const { test, finish } = suite("test-pdf-worker-start");

// A worker as the page sees one: something that hears and can be stopped.
class StandIn extends EventTarget {
  stopped = 0;
  terminate() {
    this.stopped += 1;
  }
}

await test("A worker that speaks is the one handed over, still running, and what it says next is pdf.js's to hear.", async () => {
  const worker = new StandIn();
  const start = answeringWorker(() => worker, 5_000);
  // pdf.js's worker posts "ready" once its script has run.
  worker.dispatchEvent(new MessageEvent("message", { data: { sourceName: "worker", targetName: "main", action: "ready" } }));
  assert.equal(await start, worker);
  // A later error is neither swallowed here nor a reason to stop the worker.
  const later = new Event("error", { cancelable: true });
  worker.dispatchEvent(later);
  assert.equal(later.defaultPrevented, false);
  assert.equal(worker.stopped, 0);
});

await test("A worker the page's policy refused (it comes back from the constructor and reports an error afterwards) is stopped and not used.", async () => {
  const worker = new StandIn();
  const start = answeringWorker(() => worker, 5_000);
  // What Chromium sends for a blob worker under script-src 'self': a plain
  // event with no message, after the constructor has returned.
  const refusal = new Event("error", { cancelable: true });
  queueMicrotask(() => worker.dispatchEvent(refusal));
  await assert.rejects(start, /reported an error before it answered/);
  assert.equal(worker.stopped, 1);
  assert.equal(refusal.defaultPrevented, true, "the failure is answered here, not left as an uncaught page error");
});

await test("A worker that cannot be made at all (an engine that throws) is not used, and the engine's reason is kept.", async () => {
  const denied = new DOMException("Access to the script is denied by the document's Content Security Policy.", "SecurityError");
  await assert.rejects(
    answeringWorker(() => {
      throw denied;
    }, 5_000),
    (error) => error === denied,
  );
});

await test("A worker that neither speaks nor fails is given up on after the wait, and stopped.", async () => {
  const worker = new StandIn();
  await assert.rejects(answeringWorker(() => worker, 40), /did not answer within 40 ms/);
  assert.equal(worker.stopped, 1);
});

await test("The reader hands pdf.js no worker it has not heard from.", () => {
  // read-pdf.ts runs only in a page (scenario 158 drives it); held here is
  // that the fault's own line, a bare `workerPort = new Worker(...)`, is gone.
  const source = fs.readFileSync(new URL("../src/lib/pdf-import/read-pdf.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /workerPort\s*=\s*new Worker\(/);
});

finish();
