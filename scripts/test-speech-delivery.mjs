// How a line is said (src/lib/dm/delivery-logic.ts): found in the line's own
// tag at any table's language, planned as a clip of its own, and asked of each
// kind of speech server in the way that server has: words for one that takes
// directions, and the voice itself shaped here for Kokoro, which takes none.
// Runs against a stand-in speech server on a loopback port, a stand-in MP3
// encoder that hands the samples back, and no installed voice.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-speech-delivery-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
const previousCwd = process.cwd();
process.chdir(dir);

register("./lib/register-alias.mjs", import.meta.url);

const { deliveryInTag } = await import("../src/lib/dm/delivery-logic.ts");
const { planSpeech, speechRequests } = await import("../src/lib/tts-segments.ts");
const { encodeSpeech, shapedPace } = await import("../src/lib/speech-shape.ts");
const { resolveTtsBackend, synthesizeSpeech } = await import("../src/lib/tts-backend.ts");
const { hushedVoice } = await import("../src/lib/kokoro-logic.ts");
const { kokoroDirectory } = await import("../src/lib/kokoro-install.ts");
const { TABLE_LANGUAGES } = await import("../src/lib/schemas/game-settings-options.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

// The delivery of a passage's one quoted line.
function tagged(text, language = "english") {
  const [quote] = text.matchAll(/["«„”][^"«»„“”]+["»“”]/g);
  return deliveryInTag(text, quote.index, quote.index + quote[0].length, language);
}

await test("a tag that whispers or shouts says so in every table language", () => {
  const lines = {
    english: ['"Behind you," she whispers.', '"Run!" Marla yells.'],
    danish: ['"Bag dig," hvisker hun.', '"Løb!" råber Marla.'],
    dutch: ['"Achter je," fluistert ze.', '"Rennen!" schreeuwt Marla.'],
    finnish: ['"Takanasi", hän kuiskaa.', '"Juokse!" Marla huutaa.'],
    french: ["« Derrière toi », chuchote-t-elle.", "« Fuyez ! » crie Marla."],
    german: ["„Hinter dir“, flüstert sie.", "„Lauf!“ schreit Marla."],
    hungarian: ["„Mögötted” – suttogja.", "„Fuss!” – kiáltja Marla."],
    indonesian: ['"Di belakangmu," bisiknya.', '"Lari!" teriak Marla.'],
    irish: ['"Taobh thiar díot," a chogair sí.', '"Rith!" a scread Marla.'],
    italian: ["«Dietro di te», sussurra.", "«Scappa!» grida Marla."],
    norwegian: ['"Bak deg," hvisker hun.', '"Løp!" roper Marla.'],
    portuguese: ['"Atrás de ti", sussurra ela.', '"Corre!" grita Marla.'],
    russian: ["«Сзади», шепчет она.", "«Беги!» кричит Марла."],
    spanish: ["«Detrás de ti», susurra.", "«¡Corre!» grita Marla."],
    swedish: ['"Bakom dig," viskar hon.', '"Spring!" ropar Marla.'],
    turkish: ['"Arkanda," diye fısıldadı.', '"Kaç!" diye bağırdı Marla.'],
  };
  assert.deepEqual(Object.keys(lines).sort(), [...TABLE_LANGUAGES].sort(), "no table language is left out");
  for (const [language, [whispered, shouted]] of Object.entries(lines)) {
    assert.equal(tagged(whispered, language), "whisper", `${language}: ${whispered}`);
    assert.equal(tagged(shouted, language), "shout", `${language}: ${shouted}`);
  }
});

await test("the tag may come before its line, and may name nobody the table knows", () => {
  assert.equal(tagged('A hooded figure whispers: "Leave."'), "whisper");
  assert.equal(tagged('Marla shouts over her shoulder, "Leave!"'), "shout");
  assert.equal(tagged('"Leave," a tall hooded figure whispers.'), "whisper");
});

await test("a whisper or a shout that is not the line's own is not read into it", () => {
  for (const text of [
    '"Go on," she says over the shouting crowd.',
    '"Go on." Marla hears a scream.',
    '"Go on," Marla says. A voice whispers in the dark.',
    'The crowd is shouting. "Go on."',
    'The wind whispers in the reeds. "Go on," says Marla.',
    'He roars with laughter and sits. "Go on."',
    '"Go on," she says. "Now!" he yells.',
    '"They whisper about you," says Marla.',
  ]) {
    assert.equal(tagged(text), undefined, text);
  }
  assert.equal(tagged('"Go on," she whispers.', "german"), undefined, "a table's own language is the one read");
  assert.equal(tagged('"Go on," she whispers.', null), undefined, "a caller that names no language reads no tag");
});

const cast = [{ name: "Marla", voiceId: "bf_emma", speed: 1.1 }, { name: "Pike", voiceId: "", speed: 1 }];
const says = (name, line, how) => ({ line, speaker: { kind: "npc", id: "", name }, ...(how ? { how } : {}) });
const planned = (text, lines, language = "english") =>
  planSpeech(text, { narratorVoice: "af_heart", cast, lines, language }).map((part) => [part.voice, part.text, part.how]);

await test("a line said in its own way is a clip of its own, in whichever voice reads it", () => {
  assert.deepEqual(planned('She leans in. "Behind you," she whispers. Then she laughs.', [says("Marla", "Behind you,")]), [
    ["af_heart", "She leans in.", undefined],
    ["bf_emma", "Behind you,", "whisper"],
    ["af_heart", "she whispers. Then she laughs.", undefined],
  ]);
  // Nobody the table knows, and somebody with no voice of their own: the
  // narrator does the whispering.
  for (const lines of [[], [says("Pike", "Leave.")]]) {
    assert.deepEqual(planned('A hooded figure whispers: "Leave." The door shuts.', lines), [
      ["af_heart", "A hooded figure whispers:", undefined],
      ["af_heart", "Leave.", "whisper"],
      ["af_heart", "The door shuts.", undefined],
    ]);
  }
  assert.deepEqual(planned('A guard nods. "Pass." He yawns.', []), [["af_heart", 'A guard nods. "Pass." He yawns.', undefined]], "an ordinary line of the narrator's costs no cut");
});

await test("what the reader heard reaches the request, and a tag that says it outright is surer", () => {
  const text = '"You left him there," Marla says.';
  const plan = planSpeech(text, { narratorVoice: "af_heart", cast, lines: [says("Marla", "You left him there,", "cry")], language: "english" });
  assert.deepEqual(speechRequests(plan), [
    { text: "You left him there,", voice: "bf_emma", speed: 1.1, how: "cry" },
    { text: "Marla says.", voice: "af_heart", speed: 1 },
  ]);
  assert.equal(planned('"Go!" Marla yells.', [says("Marla", "Go!", "laugh")])[0][2], "shout");
});

// ---- the shaping ----

const RATE = 24_000;
const encoder = path.join(dir, "stand-in.mjs");
fs.writeFileSync(
  encoder,
  `export class Mp3Encoder {
  encodeBuffer(samples) { return new Uint8Array(samples.buffer.slice(samples.byteOffset, samples.byteOffset + samples.byteLength)); }
  flush() { return new Uint8Array(0); }
}`,
);

// A vowel as a voice makes it: a pulse 120 times a second through one mouth.
function vowel(seconds = 1) {
  const pcm = Buffer.alloc(RATE * seconds * 2);
  const period = RATE / 120;
  const ring = [[700, 0.985], [1220, 0.98], [2600, 0.97]].map(([hz, keep]) => ({ a: 2 * keep * Math.cos((2 * Math.PI * hz) / RATE), b: -keep * keep, y1: 0, y2: 0 }));
  for (let i = 0; i < pcm.length / 2; i += 1) {
    let v = i % period === 0 ? 2_000 : 0;
    for (const r of ring) {
      const y = v + r.a * r.y1 + r.b * r.y2;
      r.y2 = r.y1;
      r.y1 = y;
      v = y * 0.35;
    }
    pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v))), i * 2);
  }
  return pcm;
}
const samples = (buffer) => Float64Array.from({ length: buffer.length >> 1 }, (_, i) => buffer.readInt16LE(i * 2) / 32768);
const loudness = (x) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
// How much of the sound repeats at the voice's pitch: 1 a held note, 0 breath.
function voicing(x) {
  const lag = RATE / 120;
  let same = 0;
  let all = 0;
  for (let i = lag; i < x.length; i += 1) {
    same += x[i] * x[i - lag];
    all += x[i] * x[i];
  }
  return same / all;
}

// The pitch the sound repeats at, in Hz.
function pitch(x) {
  let best = [0, 0];
  for (let lag = Math.floor(RATE / 400); lag <= RATE / 70; lag += 1) {
    let same = 0;
    for (let i = lag; i < x.length; i += 1) same += x[i] * x[i - lag];
    if (same > best[0]) best = [same, lag];
  }
  return RATE / best[1];
}
// Hiss, as an "s" makes it.
function hiss(seconds) {
  const pcm = Buffer.alloc(RATE * seconds * 2);
  for (let i = 0, seed = 7; i < pcm.length / 2; i += 1) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    pcm.writeInt16LE(Math.round((seed / 2 ** 31 - 1) * 1_500), i * 2);
  }
  return pcm;
}

await test("a whisper has the words' length and no voice in it, and keeps the consonants as they were spoken", async () => {
  const s = hiss(1);
  const pcm = Buffer.concat([vowel(), s]);
  const plain = samples(await encodeSpeech(encoder, pcm, RATE));
  assert.deepEqual(plain, samples(pcm), "with no delivery the samples are only encoded");
  const whisper = samples(await encodeSpeech(encoder, pcm, RATE, "whisper"));
  assert.equal(whisper.length, plain.length);
  const vowels = whisper.subarray(2_400, RATE - 2_400);
  assert.ok(voicing(plain.subarray(2_400, RATE - 2_400)) > 0.9);
  assert.ok(Math.abs(voicing(vowels)) < 0.2, `no voice is left in the vowel (${voicing(vowels)})`);
  const before = samples(s).subarray(2_400, RATE - 2_400);
  const after = whisper.subarray(RATE + 2_400, 2 * RATE - 2_400);
  const dot = before.reduce((sum, v, i) => sum + v * after[i], 0);
  assert.ok(dot / (loudness(before) * loudness(after) * before.length) > 0.8, "the hiss is the one that was spoken, not new noise");
  assert.ok(loudness(whisper) > loudness(plain) * 0.4, "and the whole can still be heard");
});

await test("a shout is the voice raised in pitch, not only in loudness", async () => {
  const plain = samples(vowel());
  const shout = samples(await encodeSpeech(encoder, vowel(), RATE, "shout"));
  assert.ok(Math.abs(pitch(plain) - 120) < 3);
  assert.ok(pitch(shout) > 120 * 1.3 && pitch(shout) < 120 * 1.8, `it climbs by a third or more (${pitch(shout)} Hz)`);
  assert.ok(loudness(shout) > loudness(plain) * 1.3);
  assert.ok(Math.max(...shout) < 1, "and is not cut off square");
});

await test("a clip with silence, or nothing voiced in it, is shaped without harm, the same way twice", async () => {
  for (const pcm of [Buffer.concat([Buffer.alloc(RATE), vowel(), Buffer.alloc(RATE)]), hiss(1), Buffer.alloc(RATE), Buffer.alloc(20)]) {
    for (const how of ["whisper", "shout"]) {
      const [one, two] = await Promise.all([encodeSpeech(encoder, pcm, RATE, how), encodeSpeech(encoder, pcm, RATE, how)]);
      assert.equal(one.length, pcm.length, how);
      assert.ok(one.equals(two), `${how} is the same take every time`);
      assert.ok(loudness(samples(one)) >= loudness(samples(pcm)) * 0.3);
    }
  }
  await assert.rejects(encodeSpeech(path.join(dir, "missing.mjs"), vowel(), RATE, "whisper"));
});

await test("a whisper starts from the speaker's own voice under its breath", () => {
  assert.equal(hushedVoice("af_heart"), "af_heart(50)+af_nicole(50)");
  assert.equal(hushedVoice("am_onyx"), "am_onyx(60)+af_nicole(40)");
  assert.equal(hushedVoice("bf_emma(30)+bm_fable(70)"), "bf_emma(15)+bm_fable(35)+af_nicole(50)");
  for (const left of ["af_nicole", "af_nicole(60)+am_onyx(40)", "ff_siwis", "some voice", ""]) {
    assert.equal(hushedVoice(left), left);
  }
});

// ---- what each kind of server is asked ----

const asked = [];
let answer;
let listed = ["af_heart", "af_nicole", "narrator"];
const server = http.createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    if (request.url === "/v1/audio/voices") {
      response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ voices: listed }));
      return;
    }
    if (request.url !== "/v1/audio/speech") {
      response.writeHead(404).end();
      return;
    }
    const wanted = JSON.parse(body);
    asked.push(wanted);
    answer(wanted, response);
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const blank = { provider: "", kokoroUrl: base, openaiUrl: base, model: "", apiKey: "", voice: "", sharedOpenAiKey: "" };
const kokoro = resolveTtsBackend(blank);
const compatible = resolveTtsBackend({ ...blank, provider: "openai", model: "some-voice-model", voice: "narrator" });
const refuse = (response, status = 400) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "no" }));
const speak = (wanted, response) => response.writeHead(200).end(wanted.response_format === "pcm" ? vowel() : Buffer.from("mp3"));
// Where src/lib/kokoro-install.ts keeps the encoder it has verified.
const encoderKey = path.join(kokoroDirectory(), "runtime/lamejs.mjs");
const haveEncoder = (file) => (globalThis.__odmKokoroRuntime = new Map([[encoderKey, file]]));

await test("Kokoro, which takes no direction, is asked for the samples and shaped here", async () => {
  haveEncoder(Promise.resolve(encoder));
  answer = speak;
  for (const backend of [kokoro, { ...compatible, model: "kokoro" }]) {
    asked.length = 0;
    const audio = await synthesizeSpeech("Behind you.", "af_heart", 1, backend, { how: "whisper", onAudio: () => assert.fail("raw samples are never handed to a listener") });
    assert.equal(asked.length, 1);
    assert.equal(asked[0].input, "Behind you.");
    assert.equal(asked[0].response_format, "pcm");
    assert.equal(asked[0].voice, "af_heart(50)+af_nicole(50)");
    assert.equal(shapedPace("whisper"), 1);
    assert.equal(asked[0].instructions, undefined);
    assert.ok(Math.abs(voicing(samples(audio))) < 0.2);
  }
});

await test("a delivery Kokoro cannot act is read in its ordinary voice, as early as any line", async () => {
  answer = speak;
  for (const how of ["soft", "laugh", "cry", "angry", "afraid"]) {
    asked.length = 0;
    const heard = [];
    await synthesizeSpeech("Behind you.", "af_heart", 1.2, kokoro, { how, onAudio: (part) => heard.push(part.toString()) });
    assert.deepEqual(asked, [{ model: "kokoro", voice: "af_heart", input: "Behind you.", response_format: "mp3", speed: 1.2 }]);
    assert.deepEqual(heard, ["mp3"]);
  }
  asked.length = 0;
  await synthesizeSpeech("Behind you.", "af_heart", 1, kokoro, { how: "shout" });
  assert.deepEqual([asked[0].voice, asked[0].speed], ["af_heart", shapedPace("shout")], "a shout is the speaker's own voice");
});

await test("a server without the hushed voice whispers with the speaker's own", async () => {
  listed = ["af_heart"];
  globalThis.__odmTtsVoices = undefined;
  asked.length = 0;
  await synthesizeSpeech("Behind you.", "af_heart", 1, kokoro, { how: "whisper" });
  assert.equal(asked[0].voice, "af_heart");
});

await test("a line that cannot be shaped is still read", async () => {
  const heard = [];
  const options = { how: "whisper", onAudio: (part) => heard.push(part.toString()) };
  haveEncoder(Promise.reject(new Error("offline")));
  answer = speak;
  asked.length = 0;
  assert.equal((await synthesizeSpeech("Behind you.", "af_heart", 1, kokoro, options)).toString(), "mp3");
  assert.deepEqual(asked.map((wanted) => wanted.response_format), ["mp3"], "no encoder, no raw samples asked for");

  // A connection that hangs holds no table up.
  haveEncoder(new Promise(() => undefined));
  const began = Date.now();
  assert.equal((await synthesizeSpeech("Behind you.", "af_heart", 1, kokoro, options)).toString(), "mp3");
  assert.ok(Date.now() - began < 10_000);

  haveEncoder(Promise.resolve(encoder));
  answer = (wanted, response) => (wanted.response_format === "pcm" ? refuse(response) : speak(wanted, response));
  assert.equal((await synthesizeSpeech("Behind you.", "af_heart", 1, kokoro, options)).toString(), "mp3");
  assert.deepEqual(heard, ["mp3", "mp3", "mp3"]);
});

await test("another speech server is told in words, and asked plainly when it refuses them", async () => {
  answer = speak;
  asked.length = 0;
  await synthesizeSpeech("Behind you.", "narrator", 1, compatible, { how: "whisper" });
  assert.match(asked[0].instructions, /in a whisper/);
  assert.equal(asked[0].input, "Behind you.", "the words are the line's own");
  await synthesizeSpeech("Behind you.", "narrator", 1, compatible);
  assert.ok(!("instructions" in asked[1]), "an ordinary line is asked for as it always was");

  answer = (wanted, response) => (wanted.instructions ? refuse(response, 422) : speak(wanted, response));
  asked.length = 0;
  assert.equal((await synthesizeSpeech("Behind you.", "narrator", 1, compatible, { how: "shout" })).toString(), "mp3");
  assert.deepEqual(asked.map((wanted) => Boolean(wanted.instructions)), [true, false]);
});

// ---- early audio ----

await test("a clip is handed over as the server sends it, and is still answered whole", async () => {
  let finish;
  answer = (wanted, response) => {
    response.writeHead(200);
    response.write("one ");
    finish = () => response.end("two");
  };
  const heard = [];
  let first;
  const started = new Promise((resolve) => (first = resolve));
  const clip = synthesizeSpeech("Two sentences. Of speech.", "af_heart", 1, kokoro, { onAudio: (part) => { heard.push(part.toString()); first(); } });
  await started;
  assert.deepEqual(heard, ["one "], "heard while the server is still speaking");
  finish();
  assert.equal((await clip).toString(), "one two");
  assert.equal(heard.join(""), "one two");
});

await test("a clip that stalls halfway carries on from where the table heard it stop", async () => {
  const stalled = [];
  answer = (wanted, response) => {
    response.writeHead(200);
    if (stalled.length) {
      response.write("one t");
      response.end("wo three");
      return;
    }
    stalled.push(response);
    response.write("one two");
  };
  const heard = [];
  const clip = await synthesizeSpeech("A long line.", "af_heart", 1, kokoro, { timeoutMs: 300, onAudio: (part) => heard.push(part.toString()) });
  assert.equal(clip.toString(), "one two three");
  assert.equal(heard.join(""), "one two three", "nothing twice, nothing missing");
  stalled[0].destroy();
});

server.closeAllConnections?.();
await new Promise((resolve) => server.close(resolve));
process.chdir(previousCwd);
removeTempDir(dir);
console.log(`\ntest-speech-delivery: ${passed} passed`);
