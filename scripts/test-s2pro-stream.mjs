// The native S2-Pro door (src/lib/s2pro-stream.ts): real chunked HTTP on
// loopback, a real encoder worker, and a stand-in encoder whose digest the
// test pins in its place. No request leaves this machine.
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, test, vi } from "vitest";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

// Frames of two sync bytes then the PCM as given, at the rate the native
// server generates (44,100 Hz mono), so the test can read back what the
// worker was handed.
const ENCODER = vi.hoisted(() => `export class Mp3Encoder {
  constructor(channels, rate, kbps) { if (channels !== 1 || rate !== 44100 || kbps !== 96) throw new Error("format"); }
  encodeBuffer(samples) {
    const frame = new Uint8Array(2 + samples.byteLength);
    frame.set([0xff, 0xfb]);
    frame.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), 2);
    return frame;
  }
  flush() { return new Uint8Array(0); }
}
`);
vi.mock("../src/lib/kokoro-assets.ts", async (importOriginal) => {
  const { createHash } = await import("node:crypto");
  const actual = await importOriginal();
  const stand = { bytes: Buffer.byteLength(ENCODER), sha256: createHash("sha256").update(ENCODER).digest("hex") };
  return { ...actual, ASSETS: actual.ASSETS.map((asset) => (asset.file === "runtime/lamejs.mjs" ? { ...asset, ...stand } : asset)) };
});
vi.mock("@/lib/app-config", () => ({}));
vi.mock("@/lib/model-registry/discovery", () => ({}));
vi.mock("@/lib/openai-images", () => ({}));

// The encoder is saved where built-in Kokoro keeps its files, under the
// working directory: a scratch one here.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-s2pro-"));
const cwd = process.cwd();
const originalFetch = globalThis.fetch;
process.chdir(dir);

const { ASSETS, kokoroAssetUrl } = await import("../src/lib/kokoro-assets.ts");
const assetUrl = kokoroAssetUrl(ASSETS.find(({ file }) => file === "runtime/lamejs.mjs"));
globalThis.fetch = async (asked, init) => {
  // The pinned download is answered by the stand-in; everything else — the
  // /v1/tts posts and the registry listings — goes to the loopback server.
  const askedUrl = String(asked?.url ?? asked);
  if (askedUrl === assetUrl) {
    return new Response(ENCODER);
  }
  return originalFetch(asked, init);
};

// A second 16-bit tone per fixture, so a chunk's payload says which request
// it came from.
const tone = (bytes, hz) => {
  const buf = Buffer.alloc(bytes);
  for (let i = 0; i < buf.length; i += 2) buf.writeInt16LE(Math.round(16000 * Math.sin((i * Math.PI * hz) / 44100)), i);
  return buf;
};
const pcmTwoFrames = tone(4608, 440);
const pcmOneFrame = tone(2304, 880);

// The server: a registry to list and a /v1/tts whose answer each test
// installs. Every path is its own (/v1a, /v1b, …), so the voice and clip
// caches never carry one test's answers into the next.
let registry = [{ name: "deeper-male" }];
let reply = () => undefined;
const requests = [];
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url ?? "/", "http://127.0.0.1");
  if (req.method === "GET" && pathname.endsWith("/voices")) {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ voices: registry }));
    return;
  }
  if (req.method === "POST" && pathname.endsWith("/tts")) {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString());
      requests.push({ body, headers: req.headers });
      reply(body, req, res);
    });
    return;
  }
  res.writeHead(404);
  res.end();
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const { describeSpeechFailure, resolveTtsBackend, speechEndpoint, synthesizeSpeech, synthesizeSpeechStream } = await import("../src/lib/tts-backend.ts");
const { renderSpeech } = await import("../src/lib/tts-render.ts");

const backendFor = (suffix = "a", over = {}) => ({
  provider: "s2pro",
  v1: `${base}/v1${suffix}`,
  model: "",
  apiKey: "",
  defaultVoice: "deeper-male",
  streaming: true,
  voiceTags: true,
  ...over,
});
const streamOpts = (onChunk, over = {}) => ({
  concurrency: 2,
  synthesizeStream: (text, voice, speed, backend) => synthesizeSpeechStream(text, voice, speed, backend),
  onChunk,
  ...over,
});
const audioOf = (chunk) => chunk.subarray(2);

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  globalThis.fetch = originalFetch;
  process.chdir(cwd);
  removeTempDir(dir);
});

test("the s2pro kind resolves to the native door, streaming and tag-reading", () => {
  const input = { provider: "s2pro", kokoroUrl: "", openaiUrl: "", s2proUrl: "", model: "ignored", apiKey: "k", voice: "deeper-male", sharedOpenAiKey: "" };
  const backend = resolveTtsBackend(input);
  // No models to pick, the server's own door, and the two manners only it has.
  assert.equal(backend.v1, "http://127.0.0.1:8010/v1");
  assert.equal(backend.model, "");
  assert.equal(backend.streaming, true);
  assert.equal(backend.voiceTags, true);
  assert.equal(speechEndpoint(backend), "http://127.0.0.1:8010/v1/tts");
  assert.equal(resolveTtsBackend({ ...input, s2proUrl: "https://s2.example:9000" }).v1, "https://s2.example:9000/v1");
});

test("the first words reach the table while the rest is still generating", async () => {
  registry = [{ name: "deeper-male" }];
  let releaseSecond;
  const secondHalf = new Promise((resolve) => {
    releaseSecond = resolve;
  });
  let held = false;
  reply = (body, req, res) => {
    res.writeHead(200, { "Content-Type": "audio/pcm" });
    res.write(pcmTwoFrames.subarray(0, 2304));
    held = true;
    secondHalf.then(() => {
      res.write(pcmTwoFrames.subarray(2304));
      res.end();
    });
  };
  const backend = backendFor("a", { apiKey: "spark-token" });
  const stream = synthesizeSpeechStream("The door creaks open.", "deeper-male", 1, backend);
  const first = await stream.next();
  assert.equal(first.done, false);
  // The server is still holding the response open, and the clip is already
  // on its way: audio arrived before the generation finished.
  assert.equal(held, true);
  assert.equal(requests.length, 1);
  const asked = requests[0].body;
  assert.equal(asked.text, "The door creaks open.");
  assert.equal(asked.voice, "deeper-male");
  assert.equal(asked.format, "pcm");
  assert.equal(asked.stream, true);
  assert.equal(requests[0].headers.authorization, "Bearer spark-token");
  releaseSecond();
  const chunks = [first.value];
  for (;;) {
    const next = await stream.next();
    if (next.done) break;
    chunks.push(next.value);
  }
  const all = Buffer.concat(chunks);
  // Every sample, in order, reached the encoder: 1152 to a frame.
  assert.equal(all.length, 2 * 2306);
  assert.equal(all.readUInt16BE(0) & 0xffe0, 0xffe0);
  assert.deepEqual(audioOf(all.subarray(0, 2306)), pcmTwoFrames.subarray(0, 2304));
  assert.deepEqual(audioOf(all.subarray(2306)), pcmTwoFrames.subarray(2304));
});

test("the buffered door collects the same clip whole", async () => {
  reply = (body, req, res) => {
    res.writeHead(200, { "Content-Type": "audio/pcm" });
    res.end(pcmTwoFrames);
  };
  const audio = await synthesizeSpeech("The door creaks open.", "deeper-male", 1, backendFor("b"));
  assert.equal(audio.length, 2 * 2306);
  assert.deepEqual(audioOf(audio.subarray(0, 2306)), pcmTwoFrames.subarray(0, 2304));
  assert.deepEqual(audioOf(audio.subarray(2306)), pcmTwoFrames.subarray(2304));
});

test("delivery tags ride only for a server that acts on them", async () => {
  const seen = [];
  reply = (body, req, res) => {
    seen.push(body.text);
    res.writeHead(200, { "Content-Type": "audio/pcm" });
    res.end(pcmOneFrame);
  };
  const text = "He said [whisper] \"come closer\".";
  await synthesizeSpeech(text, "deeper-male", 1, backendFor("c"));
  assert.match(seen.at(-1), /\[whisper\]/);
  await synthesizeSpeech(text, "deeper-male", 1, backendFor("d", { voiceTags: false }));
  assert.doesNotMatch(seen.at(-1), /whisper/);
  assert.match(seen.at(-1), /He said\s+"come closer"\./);
});

test("the voice the registry does not know never reaches the server", async () => {
  const seen = [];
  reply = (body, req, res) => {
    seen.push(body);
    res.writeHead(200, { "Content-Type": "audio/pcm" });
    res.end(pcmOneFrame);
  };
  registry = [{ name: "deeper-male" }, { name: "bright-female" }];
  // A voice the registry lists rides as written.
  await synthesizeSpeech("One.", "bright-female", 1, backendFor("e"));
  assert.equal(seen.at(-1).voice, "bright-female");
  // A voice it does not know becomes the server's default when the default
  // is listed, and the first listed voice when it is not.
  await synthesizeSpeech("Two.", "ghost-voice", 1, backendFor("f"));
  assert.equal(seen.at(-1).voice, "deeper-male");
  await synthesizeSpeech("Three.", "ghost-voice", 1, backendFor("g", { defaultVoice: "nobody" }));
  assert.equal(seen.at(-1).voice, "deeper-male");
  // An empty registry asks nothing of the listing: the pick goes as written.
  registry = [];
  await synthesizeSpeech("Four.", "ghost-voice", 1, backendFor("h"));
  assert.equal(seen.at(-1).voice, "ghost-voice");
  // No voice at all is the server's zero-shot generation: no voice field.
  await synthesizeSpeech("Five.", "", 1, backendFor("i", { defaultVoice: "" }));
  assert.equal(seen.at(-1).voice, undefined);
});

test("a passage the server refuses is asked once more in plain characters, and a second refusal is final", async () => {
  const seen = [];
  reply = (body, req, res) => {
    seen.push(body.text);
    if (body.text.includes("[")) {
      res.writeHead(422, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "unsupported bracket" } }));
      return;
    }
    res.writeHead(200, { "Content-Type": "audio/pcm" });
    res.end(pcmOneFrame);
  };
  const audio = await synthesizeSpeech("He [whisper] said nothing.", "deeper-male", 1, backendFor("j"));
  assert.equal(seen.length, 2);
  assert.doesNotMatch(seen[1], /\[/);
  assert.match(seen[1], /said nothing/);
  assert.ok(audio.length > 0);
  // Always refused: the second answer is the one the table is told.
  reply = (body, req, res) => {
    seen.push(body.text);
    res.writeHead(422, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: { message: "still unsupported" } }));
  };
  const backend = backendFor("k");
  await assert.rejects(synthesizeSpeech("He [whisper] said nothing.", "deeper-male", 1, backend), (error) => {
    const reason = describeSpeechFailure(error, backend);
    assert.match(reason, /S2-Pro speech server answered HTTP 422/);
    assert.match(reason, /still unsupported/);
    return true;
  });
  assert.equal(seen.length, 4);
});

test("a stall before the first byte is asked once more; one mid-stream is not", async () => {
  const seen = [];
  reply = (body, req, res) => {
    seen.push(body.text);
    if (seen.length === 1) {
      return; // the first request hangs and never answers
    }
    res.writeHead(200, { "Content-Type": "audio/pcm" });
    res.end(pcmOneFrame);
  };
  const audio = await synthesizeSpeech("Hello.", "deeper-male", 1, backendFor("l"), { timeoutMs: 200 });
  assert.equal(seen.length, 2);
  assert.ok(audio.length > 0);
  // Half a clip, then a stall: audio already heard is never read a second time.
  const midStream = [];
  reply = (body, req, res) => {
    midStream.push(body.text);
    res.writeHead(200, { "Content-Type": "audio/pcm" });
    res.write(pcmOneFrame);
  };
  const backend = backendFor("m");
  await assert.rejects(synthesizeSpeech("Hello.", "deeper-male", 1, backend, { timeoutMs: 200 }), (error) => {
    assert.match(describeSpeechFailure(error, backend), /took too long/);
    return true;
  });
  assert.equal(midStream.length, 1);
});

test("a server that answers without any audio says so", async () => {
  reply = (body, req, res) => {
    res.writeHead(200, { "Content-Type": "audio/pcm" });
    res.end();
  };
  const backend = backendFor("n");
  await assert.rejects(synthesizeSpeech("Hello.", "deeper-male", 1, backend), (error) => {
    assert.match(describeSpeechFailure(error, backend), /answered without any audio/);
    return true;
  });
});

test("pieces reach the table in the order the requests are heard", async () => {
  reply = (body, req, res) => {
    if (body.text.includes("slow")) {
      setTimeout(() => {
        res.writeHead(200, { "Content-Type": "audio/pcm" });
        res.write(pcmTwoFrames.subarray(0, 2304));
        res.write(pcmTwoFrames.subarray(2304));
        res.end();
      }, 60);
      return;
    }
    res.writeHead(200, { "Content-Type": "audio/pcm" });
    res.end(pcmOneFrame);
  };
  const heard = [];
  let onClipCalls = 0;
  const clips = await renderSpeech(
    [
      { text: "slow one", voice: "deeper-male", speed: 1 },
      { text: "quick one", voice: "deeper-male", speed: 1 },
    ],
    backendFor("o"),
    () => {
      onClipCalls += 1;
    },
    streamOpts((chunk) => heard.push(chunk)),
  );
  // The quick request came back first; the table still hears the slow one
  // first, and the whole-clip channel stays quiet on a streaming passage.
  assert.equal(onClipCalls, 0);
  const all = Buffer.concat(heard);
  assert.equal(all.length, 2 * 2306 + 2306);
  assert.deepEqual(audioOf(all.subarray(0, 2306)), pcmTwoFrames.subarray(0, 2304));
  assert.deepEqual(audioOf(all.subarray(2306, 4612)), pcmTwoFrames.subarray(2304));
  assert.deepEqual(audioOf(all.subarray(4612)), pcmOneFrame);
  // The clips are the whole of each request, in order, for the file.
  assert.equal(clips.length, 2);
  assert.equal(clips[0].length, 2 * 2306);
  assert.equal(clips[1].length, 2306);
});

test("a clip already rendered is handed over whole, and the server is asked once", async () => {
  const seen = [];
  reply = (body, req, res) => {
    seen.push(body.text);
    res.writeHead(200, { "Content-Type": "audio/pcm" });
    res.end(pcmOneFrame);
  };
  const backend = backendFor("p");
  const line = { text: "cached line", voice: "deeper-male", speed: 1 };
  const first = await renderSpeech([line], backend, undefined, streamOpts(() => undefined));
  assert.equal(seen.length, 1);
  const secondHeard = [];
  const second = await renderSpeech([{ ...line }], backend, undefined, streamOpts((chunk) => secondHeard.push(chunk)));
  assert.equal(seen.length, 1);
  assert.equal(secondHeard.length, 1);
  assert.deepEqual(secondHeard[0], first[0]);
  assert.deepEqual(second[0], first[0]);
  // The same words at two seats of one passage: one request, both heard.
  const dedup = [];
  reply = (body, req, res) => {
    dedup.push(body.text);
    res.writeHead(200, { "Content-Type": "audio/pcm" });
    res.write(pcmOneFrame);
    setTimeout(() => res.end(), 40);
  };
  const seats = [];
  const both = await renderSpeech([{ text: "one ask", voice: "deeper-male", speed: 1 }, { text: "one ask", voice: "deeper-male", speed: 1 }], backendFor("q"), undefined, streamOpts((chunk) => seats.push(chunk)));
  assert.equal(dedup.length, 1);
  assert.equal(both.length, 2);
  assert.deepEqual(both[0], both[1]);
  assert.equal(seats.length, 2);
  assert.deepEqual(seats[0], seats[1]);
});

test("a server that answers ill is named in words for the table", async () => {
  reply = (body, req, res) => {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: { message: "engine on fire" } }));
  };
  const backend = backendFor("r");
  await assert.rejects(synthesizeSpeech("Hello.", "deeper-male", 1, backend), (error) => {
    const reason = describeSpeechFailure(error, backend);
    assert.match(reason, /S2-Pro speech server answered HTTP 500: engine on fire\./);
    return true;
  });
  assert.equal(requests.length > 0, true);
  await assert.rejects(synthesizeSpeech("Hello.", "deeper-male", 1, { ...backendFor("s"), v1: "http://127.0.0.1:1/v1" }), (error) => {
    assert.match(describeSpeechFailure(error, { ...backendFor("s"), v1: "http://127.0.0.1:1/v1" }), /could not be reached at 127\.0\.0\.1:1/);
    return true;
  });
});
