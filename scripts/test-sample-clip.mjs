// The speech tests' clip (issue 1194): Admin > Speech and the guided setup
// play the line /api/admin/tts-test sends back as a data: URL. The desktop
// app's page policy refuses data: audio, so the clip was blocked there while
// the test said it had been spoken. The clip is now played from an object
// URL built from the data URL's bytes, and a refusal is shown, not dropped.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { dataUrlParts, sampleFailure } = await import("../src/lib/sample-clip-logic.ts");

// The route's own shape: base64 MP3.
const mp3 = Buffer.from([0x49, 0x44, 0x33, 0x04, 0x00, 0xff, 0xf3]);
const parts = dataUrlParts(`data:audio/mpeg;base64,${mp3.toString("base64")}`);
assert.ok(parts, "a base64 clip is read");
assert.equal(parts.type, "audio/mpeg");
assert.deepEqual(Buffer.from(parts.bytes), mp3, "the bytes come back exactly as the server sent them");

// Parameters before base64, and a server that names another type.
const wav = dataUrlParts(`data:audio/wav;codecs=1;base64,${Buffer.from("RIFF").toString("base64")}`);
assert.equal(wav?.type, "audio/wav");
assert.equal(Buffer.from(wav.bytes).toString(), "RIFF");

// No type falls back to the route's MP3; a percent-encoded body is read too.
const plain = dataUrlParts("data:,ab%20c");
assert.equal(plain?.type, "audio/mpeg");
assert.equal(Buffer.from(plain.bytes).toString(), "ab c");

// Nothing playable: no data URL, an empty clip, broken base64.
assert.equal(dataUrlParts(""), null);
assert.equal(dataUrlParts("/generated-audio/x.mp3"), null);
assert.equal(dataUrlParts("data:audio/mpeg;base64,"), null);
assert.equal(dataUrlParts("data:audio/mpeg;base64,***"), null);

// What play() refusing means for the person testing.
assert.equal(sampleFailure(new DOMException("blocked", "NotAllowedError")), "blocked");
assert.equal(sampleFailure(new DOMException("Media load rejected by URL safety check", "NotSupportedError")), "unplayable");
assert.equal(sampleFailure(new Error("anything else")), "unplayable");
assert.equal(sampleFailure(undefined), "unplayable");
// A second test stopping the first clip is not a failure to report.
assert.equal(sampleFailure(new DOMException("interrupted", "AbortError")), null);

// Both speech tests play through the helper: neither hands the server's
// data: URL to an audio element, nor drops play()'s refusal.
for (const file of ["src/app/admin/AdminSpeechSection.tsx", "src/app/setup/MediaSteps.tsx"]) {
  const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  assert.match(source, /playSampleClip\(data\.audio\)/, `${file} plays the clip through playSampleClip`);
  assert.doesNotMatch(source, /new Audio\(/, `${file} builds no audio element of its own`);
  assert.doesNotMatch(source, /\.play\(\)\.catch\(\(\) => \{\}\)/, `${file} drops no playback refusal`);
  assert.match(source, /sampleFailureText\(t, playback\)/, `${file} shows why the line was not heard`);
}

console.log("sample clip: ok");
