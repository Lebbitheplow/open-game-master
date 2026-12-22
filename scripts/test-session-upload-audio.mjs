// Reading a session's recording (src/lib/session-upload): which decoder a
// file's bytes call for, WAV headers, the MP4 sample tables and ADTS frames
// the AAC decoder is fed, the resampler to 16 kHz, where speech is found
// and cut, the lengths read from headers, and a one-second tone in every
// format the upload accepts decoded end to end through the WebAssembly
// decoders the desktop apps ship (scripts/fixtures/audio).
import assert from "node:assert/strict";
import { register } from "node:module";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

register("./lib/register-alias.mjs", import.meta.url);
const { fileURLToPath } = await import("node:url");
// The decoders a host fetches on first use, from the copies the dev
// dependencies keep, so the suite runs offline.
const devModules = new URL("../node_modules/", import.meta.url);
process.env.SESSION_AUDIO_DECODERS = fileURLToPath(devModules);

const { sniffAudioFormat, looksLikeAudioName } = await import("../src/lib/session-upload/audio-format-logic.ts");
const { readWavLayout, wavFramesToFloat, pcm16ToFloat } = await import("../src/lib/session-upload/wav-logic.ts");
const { adtsHeader, splitAdtsFrames, parseAudioSpecificConfig, readAacTrack } = await import("../src/lib/session-upload/mp4-logic.ts");
const { MonoResampler, mixDown, TARGET_RATE } = await import("../src/lib/session-upload/resample-logic.ts");
const { SpeechSegmenter } = await import("../src/lib/session-upload/speech-segments-logic.ts");
const { flacSeconds, oggSeconds, extrapolatedSeconds } = await import("../src/lib/session-upload/stream-info-logic.ts");
const { probeRecording, decodeRecording } = await import("../src/lib/session-upload/decode.ts");
const { encodeWav } = await import("../src/lib/speech-wav.ts");
const { DECODER_PACKS } = await import("../src/lib/session-upload/decoder-assets.ts");
const { createHash } = await import("node:crypto");

const fixtures = new URL("./fixtures/audio/", import.meta.url);
const fixture = (name) => new Uint8Array(readFileSync(new URL(name, fixtures)));
const fixturePath = (name) => path.join(fileURLToPath(fixtures), name);

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
  } catch (error) {
    console.error(`FAILED: ${name}`);
    throw error;
  }
  passed += 1;
}

function tone(seconds, rate, frequency, amplitude = 0.5) {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let index = 0; index < out.length; index += 1) out[index] = amplitude * Math.sin((2 * Math.PI * frequency * index) / rate);
  return out;
}

function rms(samples, from = 0, to = samples.length) {
  let sum = 0;
  for (let index = from; index < to; index += 1) sum += samples[index] * samples[index];
  return Math.sqrt(sum / Math.max(1, to - from));
}

// The tone's frequency from its zero crossings.
function frequencyOf(samples, rate) {
  let crossings = 0;
  for (let index = 1; index < samples.length; index += 1) {
    if (samples[index - 1] < 0 && samples[index] >= 0) crossings += 1;
  }
  return (crossings * rate) / samples.length;
}

await test("the bytes say the format, whatever the name", () => {
  assert.equal(sniffAudioFormat(fixture("tone.mp3")), "mp3");
  assert.equal(sniffAudioFormat(fixture("tone.m4a")), "mp4");
  assert.equal(sniffAudioFormat(fixture("tone.aac")), "adts");
  assert.equal(sniffAudioFormat(fixture("tone.flac")), "flac");
  assert.equal(sniffAudioFormat(fixture("tone.ogg")), "ogg-vorbis");
  assert.equal(sniffAudioFormat(fixture("tone.opus")), "ogg-opus");
  assert.equal(sniffAudioFormat(fixture("tone.webm")), "webm");
  assert.equal(sniffAudioFormat(encodeWav(new Float32Array(100))), "wav");
  // A text file or a picture is refused at its first piece.
  assert.equal(sniffAudioFormat(new TextEncoder().encode("GM: You enter the tavern. Everyone rolls.")), null);
  assert.equal(sniffAudioFormat(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])), null);
  assert.ok(looksLikeAudioName("3-Mara_1234.flac"));
  assert.ok(looksLikeAudioName("Session 12.M4A"));
  assert.ok(!looksLikeAudioName("info.txt"));
});

await test("a WAV's header gives its layout, and any slice of samples reads as floats", () => {
  const wav = encodeWav(Float32Array.from([0, 0.5, -0.5, 1]), 16000);
  const layout = readWavLayout(wav);
  assert.deepEqual({ ...layout }, { format: "pcm16", channels: 1, sampleRate: 16000, dataOffset: 44, dataBytes: 8, bytesPerFrame: 2 });
  const [channel] = wavFramesToFloat(wav.subarray(44), layout);
  assert.deepEqual([...channel].map((value) => Math.round(value * 100) / 100), [0, 0.5, -0.5, 1]);
  // A recorder that never finished writing leaves the size at 0: read to the end.
  const unfinished = wav.slice();
  new DataView(unfinished.buffer).setUint32(40, 0, true);
  assert.equal(readWavLayout(unfinished).dataBytes, null);
  assert.deepEqual([...pcm16ToFloat(Uint8Array.from([0x00, 0x40, 0x00, 0xc0]))], [0.5, -0.5]);
});

await test("ADTS frames split from a .aac file, and a header made for an MP4 frame reads back", () => {
  const { frames, rest } = splitAdtsFrames(fixture("tone.aac"));
  assert.ok(frames.length > 40, `${frames.length} frames`);
  assert.equal(rest, 0);
  const config = parseAudioSpecificConfig(Uint8Array.from([0x12, 0x10]));
  assert.deepEqual(config, { objectType: 2, frequencyIndex: 4, sampleRate: 44100, channelConfig: 2 });
  const header = adtsHeader(config, 200);
  const framed = new Uint8Array(207);
  framed.set(header);
  const split = splitAdtsFrames(framed);
  assert.equal(split.frames.length, 1);
  assert.equal(split.frames[0].length, 207);
});

await test("an M4A's sample tables find every AAC frame and the length", async () => {
  const bytes = fixture("tone.m4a");
  const track = await readAacTrack(async (offset, length) => bytes.subarray(offset, offset + length), bytes.length);
  assert.equal(track.sampleRate, 44100);
  assert.ok(Math.abs(track.durationSeconds - 1.5) < 0.1, `${track.durationSeconds}`);
  assert.ok(track.sizes.length > 60);
  // Each frame lies inside the file, back to back.
  for (let index = 1; index < track.sizes.length; index += 1) {
    assert.ok(track.offsets[index] >= track.offsets[index - 1] + track.sizes[index - 1]);
  }
  assert.ok(track.offsets.at(-1) + track.sizes.at(-1) <= bytes.length);
});

await test("the resampler keeps a voice's pitch and loudness, and drops what 16 kHz cannot carry", () => {
  for (const rate of [48000, 44100, 22050, 8000]) {
    const resampler = new MonoResampler(rate);
    const input = tone(2, rate, 440);
    const parts = [resampler.push([input.subarray(0, 12345)]), resampler.push([input.subarray(12345)]), resampler.flush()];
    const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    assert.ok(Math.abs(out.length - 2 * TARGET_RATE) <= 2, `${rate}: ${out.length} samples`);
    assert.ok(Math.abs(frequencyOf(out.subarray(1600, 30000), TARGET_RATE) - 440) < 5, `${rate}: pitch`);
    assert.ok(Math.abs(rms(out, 1600, 30000) - 0.5 / Math.SQRT2) < 0.02, `${rate}: loudness`);
  }
  // A 10 kHz whistle is above what 16 kHz holds: it must not fold back in.
  const high = new MonoResampler(48000);
  const folded = high.push([tone(1, 48000, 10000)]);
  assert.ok(rms(folded, 800) < 0.02, `aliasing ${rms(folded, 800)}`);
  // Two channels are averaged.
  assert.deepEqual([...mixDown([Float32Array.from([1, 0]), Float32Array.from([0, 1])])], [0.5, 0.5]);
});

// Speech rises and falls four times a second, syllable by syllable; a
// steady tone would read as a machine's hum, which is background.
function syllables(seconds) {
  const out = tone(seconds, TARGET_RATE, 220, 0.3);
  for (let index = 0; index < out.length; index += 1) out[index] *= 0.55 + 0.45 * Math.sin((2 * Math.PI * 4 * index) / TARGET_RATE);
  return out;
}

function speechAndSilence(pattern) {
  // pattern: [[seconds, speaking], ...]
  const parts = pattern.map(([seconds, speaking]) => (speaking ? syllables(seconds) : new Float32Array(Math.round(seconds * TARGET_RATE))));
  const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function segmentAll(samples, options, block = 4000) {
  const segmenter = new SpeechSegmenter(options);
  const out = [];
  for (let at = 0; at < samples.length; at += block) out.push(...segmenter.push(samples.subarray(at, at + block)));
  out.push(...segmenter.flush());
  return out;
}

await test("speech is found between pauses, with its start time, and silence is left out", () => {
  const audio = speechAndSilence([[2, false], [3, true], [4, false], [1.5, true], [0.3, false], [1, true], [5, false]]);
  const segments = segmentAll(audio);
  // The 0.3 s breath does not split a remark; the 4 s pause does.
  assert.equal(segments.length, 2);
  assert.ok(Math.abs(segments[0].start / TARGET_RATE - 2) < 0.3, `first at ${segments[0].start / TARGET_RATE}`);
  assert.ok(Math.abs(segments[0].samples.length / TARGET_RATE - 3) < 0.6);
  assert.ok(Math.abs(segments[1].start / TARGET_RATE - 9) < 0.3, `second at ${segments[1].start / TARGET_RATE}`);
  assert.ok(Math.abs(segments[1].samples.length / TARGET_RATE - 2.8) < 0.6);
  // Each stretch's samples are the recording's own at that time.
  const at = segments[1].start;
  assert.equal(segments[1].samples[100], audio[at + 100]);
});

await test("a silent track (one person who never spoke) gives nothing, and a cough is dropped", () => {
  assert.equal(segmentAll(new Float32Array(TARGET_RATE * 30)).length, 0);
  assert.equal(segmentAll(speechAndSilence([[3, false], [0.15, true], [3, false]])).length, 0);
});

await test("talk that never pauses is cut before Whisper's 30 seconds, and nothing is lost", () => {
  const audio = speechAndSilence([[95, true]]);
  const segments = segmentAll(audio);
  assert.ok(segments.length >= 4, `${segments.length} segments`);
  let covered = 0;
  for (const segment of segments) {
    assert.ok(segment.samples.length <= 28 * TARGET_RATE + 1, `${segment.samples.length / TARGET_RATE} s`);
    covered += segment.samples.length;
  }
  assert.ok(Math.abs(covered / TARGET_RATE - 95) < 1, `covered ${covered / TARGET_RATE}`);
  // Back to back: each starts where the last ended.
  for (let index = 1; index < segments.length; index += 1) {
    assert.equal(segments[index].start, segments[index - 1].start + segments[index - 1].samples.length);
  }
});

await test("lengths come from the files' own headers where they say", () => {
  assert.ok(Math.abs(flacSeconds(fixture("tone.flac")) - 1.5) < 0.01);
  const opus = fixture("tone.opus");
  assert.ok(Math.abs(oggSeconds(opus, opus, "opus") - 1.5) < 0.05, `${oggSeconds(opus, opus, "opus")}`);
  const vorbis = fixture("tone.ogg");
  assert.ok(Math.abs(oggSeconds(vorbis, vorbis, "vorbis") - 1.5) < 0.05);
  assert.equal(extrapolatedSeconds(1000, 250, 30), 120);
  assert.equal(extrapolatedSeconds(1000, 0, 0), null);
});

await test("every accepted format decodes end to end to a 16 kHz voice at the right pitch", async () => {
  const scratch = mkdtempSync(path.join(tmpdir(), "odm-audio-"));
  const wavPath = path.join(scratch, "tone.wav");
  writeFileSync(wavPath, encodeWav(tone(1.5, 22050, 440), 22050));
  const pcmPath = path.join(scratch, "take.pcm");
  const pcm = new Int16Array(tone(1.5, TARGET_RATE, 440).map((value) => Math.round(value * 0x7fff)));
  writeFileSync(pcmPath, new Uint8Array(pcm.buffer));
  const cases = [
    [wavPath, undefined],
    [pcmPath, "pcm16k"],
    ...["tone.mp3", "tone.m4a", "tone.aac", "tone.flac", "tone.ogg", "tone.opus", "tone.webm"].map((name) => [fixturePath(name), undefined]),
  ];
  for (const [file, known] of cases) {
    const info = await probeRecording(file, known);
    assert.ok(info, `${file} probed`);
    const blocks = [];
    for await (const block of decodeRecording(file, info)) blocks.push(block);
    const samples = new Float32Array(blocks.reduce((sum, block) => sum + block.length, 0));
    let at = 0;
    for (const block of blocks) {
      samples.set(block, at);
      at += block.length;
    }
    const seconds = samples.length / TARGET_RATE;
    assert.ok(Math.abs(seconds - 1.5) < 0.15, `${path.basename(file)}: ${seconds} s`);
    const middle = samples.subarray(4000, 20000);
    assert.ok(Math.abs(frequencyOf(middle, TARGET_RATE) - 440) < 8, `${path.basename(file)}: ${frequencyOf(middle, TARGET_RATE)} Hz`);
    // The fixtures are a quiet tone (amplitude 1/16, so about 0.044 RMS).
    assert.ok(rms(middle) > (known || file === wavPath ? 0.15 : 0.025), `${path.basename(file)}: loudness ${rms(middle)}`);
  }
});

await test("the decoders a host fetches are the ones pinned, file for file, and none ships", () => {
  // A dev dependency bumped without the pins (or the pins without it) would
  // test one build and fetch another.
  const folders = { libav: "@moq/libav", mp3: "mpg123-decoder", flac: "@wasm-audio-decoders/flac", vorbis: "@wasm-audio-decoders/ogg-vorbis" };
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  for (const [pack, { files }] of Object.entries(DECODER_PACKS)) {
    for (const asset of files) {
      const bytes = readFileSync(new URL(`${folders[pack]}/${asset.file}`, devModules));
      assert.equal(bytes.length, asset.bytes, asset.file);
      assert.equal(createHash("sha256").update(bytes).digest("hex"), asset.sha256, asset.file);
      const version = manifest.devDependencies[folders[pack]];
      assert.ok(version && asset.url === `https://cdn.jsdelivr.net/npm/${folders[pack]}@${version}/${asset.file}`, asset.url);
    }
    // Copyleft decoders are fetched by the host, never a dependency that
    // ships in the image and the apps (docs/LICENSES.md).
    assert.ok(!manifest.dependencies[folders[pack]], `${folders[pack]} is a runtime dependency`);
  }
});

await test("a file that is not a recording is refused before decoding", async () => {
  const scratch = mkdtempSync(path.join(tmpdir(), "odm-audio-"));
  const textPath = path.join(scratch, "notes.mp3");
  writeFileSync(textPath, "GM: The bridge collapses behind you. Mara: I grab the rope!");
  const info = await probeRecording(textPath);
  // With ffmpeg on the host it is handed on (and fails there with words);
  // without, refused at once.
  assert.ok(info === null || info.format === "ffmpeg");
});

console.log(`test-session-upload-audio: ${passed} passed`);
