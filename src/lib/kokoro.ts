import path from "node:path";
import { Worker } from "node:worker_threads";
import { kokoroDirectory, kokoroInstalled } from "./kokoro-install.ts";
import { builtinVoice, kokoroParts } from "./kokoro-logic.ts";

type Engine = {
  worker?: Worker;
  idle?: NodeJS.Timeout;
  queue: Promise<void>;
};

declare global {
  var __odmKokoroEngine: Engine | undefined;
}

function createWorker(engine: Engine) {
  const file = path.join(/*turbopackIgnore: true*/ process.cwd(), "src", "lib", "kokoro-worker.mjs");
  const worker = new Worker(file, { workerData: { directory: kokoroDirectory() }, execArgv: [] });
  worker.on("exit", () => {
    if (engine.worker === worker) engine.worker = undefined;
  });
  return worker;
}

// Only one request owns the worker at a time. Release its model after an
// idle spell so a paused table does not keep a second AI model in memory.
function render(engine: Engine, input: string, voice: string, speed: number) {
  clearTimeout(engine.idle);
  const worker = engine.worker ??= createWorker(engine);
  return new Promise<Buffer>((resolve, reject) => {
    const timer = setTimeout(failed, 120_000);
    function failed() { done(null); }
    function done(audio: Uint8Array | null) {
      clearTimeout(timer);
      worker.off("message", done);
      worker.off("error", failed);
      worker.off("exit", failed);
      if (!audio?.length) {
        engine.worker = undefined;
        void worker.terminate();
        reject(new Error("Built-in Kokoro could not read this passage."));
        return;
      }
      engine.idle = setTimeout(() => {
        if (engine.worker === worker) {
          engine.worker = undefined;
          void worker.terminate();
        }
      }, 5 * 60_000);
      engine.idle.unref();
      worker.unref();
      resolve(Buffer.from(audio));
    }
    worker.ref();
    worker.once("message", done);
    worker.once("error", failed);
    worker.once("exit", failed);
    worker.postMessage({ input, parts: kokoroParts(builtinVoice(voice)), speed });
  });
}

export function speakKokoro(input: string, voice: string, speed: number) {
  if (!kokoroInstalled()) throw new Error("Download built-in Kokoro in Admin > Speech first.");
  const engine: Engine = globalThis.__odmKokoroEngine ??= { queue: Promise.resolve() };
  const job = engine.queue.then(() => render(engine, input, voice, speed));
  engine.queue = job.then(() => {}, () => {});
  return job;
}
