// No network or installed model is needed. The installer must fail closed
// on damaged downloads without losing a previously checked file.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";
import { VOICES, ASSETS, TOTAL_BYTES } from "../src/lib/kokoro-assets.ts";
import { kokoroParts, builtinVoice } from "../src/lib/kokoro-logic.ts";
import { downloadKokoroAsset, installKokoro, kokoroInstalled, kokoroStatus } from "../src/lib/kokoro-install.ts";

register("./lib/register-alias.mjs", import.meta.url);
const { resolveTtsBackend, serverVoices, synthesizeSpeech, describeSpeechFailure } = await import("../src/lib/tts-backend.ts");
const { speechProbeUrl } = await import("../src/lib/capabilities.ts");
const { globalConfigSchema } = await import("../src/lib/schemas/global-config.ts");

assert.equal(globalConfigSchema.parse({ speech: { ttsProvider: "builtin" } }).speech.ttsProvider, "builtin");
assert.equal(new Set(VOICES).size, 28);
assert.equal(ASSETS.length, 30);
assert.equal(TOTAL_BYTES, 106987333);
for (const asset of ASSETS) {
  assert.match(asset.file, /^(?:onnx\/model_quantized\.onnx|tokenizer\.json|voices\/[ab][fm]_[a-z]+\.bin)$/);
  assert.match(asset.sha256, /^[a-f0-9]{64}$/);
}
for (const id of VOICES) assert.deepEqual(kokoroParts(id), [{ id, weight: 1 }]);
assert.deepEqual(kokoroParts("af_nicole(60)+am_onyx(40)"), [{ id: "af_nicole", weight: 0.6 }, { id: "am_onyx", weight: 0.4 }]);
assert.deepEqual(kokoroParts("bf_emma+bm_fable"), [{ id: "bf_emma", weight: 0.5 }, { id: "bm_fable", weight: 0.5 }]);
for (const bad of ["", "alloy", "im_nicola", "../af_heart", "am_onyx(0)", "am_onyx(-2)", "af_heart+bad"]) {
  assert.equal(kokoroParts(bad), null);
  assert.equal(builtinVoice(bad, "am_onyx"), "am_onyx");
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-kokoro-"));
const cwd = process.cwd();
const original = globalThis.fetch;
try {
  process.chdir(dir);
  globalThis.fetch = () => { throw new Error("Unexpected network call"); };
  // The same server payload runs on desktop and Android. The host running
  // it decides whether the native worker can be installed.
  const platform = os.platform;
  try {
    os.platform = () => "android";
    assert.equal(kokoroStatus().supported, false);
    assert.equal(installKokoro().installing, false);
    os.platform = () => "win32";
    assert.equal(kokoroStatus().supported, true);
  } finally {
    os.platform = platform;
  }
  const backend = resolveTtsBackend({ provider: "builtin", apiKey: "unused", model: "ignored", voice: "alloy" });
  assert.equal(backend.defaultVoice, "af_heart");
  assert.equal(backend.apiKey, "");
  assert.equal(backend.v1, "");
  assert.equal(speechProbeUrl(backend), "");
  assert.equal(backend.provider, "kokoro");
  assert.deepEqual(await serverVoices(backend), { ids: VOICES, listed: true });
  assert.equal(kokoroInstalled(), false);
  await assert.rejects(synthesizeSpeech("A test.", "af_heart", 1, backend), /Download built-in Kokoro/);
  assert.match(describeSpeechFailure(new Error(), backend), /Admin > Speech/);
  assert.deepEqual(fs.readdirSync(dir), []);

  const asset = { file: "voices/test.bin", bytes: 4, sha256: createHash("sha256").update("okay").digest("hex") };
  const file = path.join(dir, asset.file);
  const get = () => downloadKokoroAsset(dir, asset, () => {});
  for (const bad of ["no", "nope", "too many"]) {
    globalThis.fetch = async () => new Response(bad);
    await assert.rejects(get());
    assert.deepEqual(fs.readdirSync(path.dirname(file)), []);
  }
  globalThis.fetch = async () => new Response("okay");
  await get();
  globalThis.fetch = async () => { throw new Error("Unexpected repeat download"); };
  await get();
  fs.writeFileSync(file, "oops");
  await assert.rejects(get(), /Unexpected repeat download/);
  assert.equal(fs.readFileSync(file, "utf8"), "oops");
} finally {
  globalThis.fetch = original;
  process.chdir(cwd);
  removeTempDir(dir);
}
console.log("Built-in Kokoro provider, weighted voices and verified downloads passed.");
