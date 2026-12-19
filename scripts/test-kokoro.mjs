// No network or installed model is needed. The installer must fail closed
// on damaged downloads without losing a previously checked file.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";
import { VOICES, ASSETS, TOTAL_BYTES, kokoroAssetUrl } from "../src/lib/kokoro-assets.ts";
import { kokoroParts, builtinVoice } from "../src/lib/kokoro-logic.ts";
import { downloadKokoroAsset, kokoroInstalled } from "../src/lib/kokoro-install.ts";

register("./lib/register-alias.mjs", import.meta.url);
const { resolveTtsBackend, serverVoices, synthesizeSpeech, describeSpeechFailure } = await import("../src/lib/tts-backend.ts");
const { speechProbeUrl, SERVER_FEATURES } = await import("../src/lib/capabilities.ts");
const { globalConfigSchema } = await import("../src/lib/schemas/global-config.ts");

assert.equal(globalConfigSchema.parse({ speech: { ttsProvider: "builtin" } }).speech.ttsProvider, "builtin");
assert.equal(new Set(VOICES).size, 28);
assert.equal(TOTAL_BYTES, 108569221);
for (const asset of ASSETS) {
  assert.match(asset.sha256, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(asset.file, /\.\./);
  // Every source is pinned: a model revision, or a package's exact version.
  assert.match(kokoroAssetUrl(asset), /^https:\/\/(huggingface\.co\/onnx-community\/Kokoro-82M-v1\.0-ONNX\/resolve\/[0-9a-f]{40}\/|cdn\.jsdelivr\.net\/npm\/(@[a-z]+\/)?[a-z]+@\d+\.\d+\.\d+\/)/);
}
// The copyleft engine parts come with the download: as dependencies they
// would ship eSpeak NG (GPL) and LAME (LGPL) inside every image and app.
const manifest = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
for (const name of ["phonemizer", "@breezystack/lamejs"]) {
  assert.equal(manifest.dependencies[name] ?? manifest.devDependencies[name], undefined, name + " is downloaded with the model, never installed");
  assert.ok(ASSETS.some((asset) => asset.url?.includes("/npm/" + name + "@")), name + " is part of the download");
}
// The apps compile the admin screen: against an older host, which refuses
// the provider, the choice waits for the flag.
assert.equal(SERVER_FEATURES.builtinKokoro, true);
assert.match(fs.readFileSync(new URL("../src/app/admin/AdminSpeechSection.tsx", import.meta.url), "utf8"), /hostOffers\(useCapabilities\(\), "builtinKokoro"\)/);
// The desktop app's payload keeps no source files, so the worker cannot be one.
assert.doesNotMatch(fs.readFileSync(new URL("../src/lib/kokoro.ts", import.meta.url), "utf8"), /kokoro-worker|"src", "lib"/);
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
  // A partial file left by a host stopped mid-download goes with the next try.
  fs.writeFileSync(file + ".0f2c-stale.part", "ok");
  globalThis.fetch = async () => new Response("okay");
  await get();
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["test.bin"]);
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
