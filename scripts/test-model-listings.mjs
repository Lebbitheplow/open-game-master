// What Admin's model pickers are offered (issue 1766). OpenRouter's /models
// names only models that write text, so its picture, speech and transcription
// models come from the lists it keeps for them; Together AI answers a bare
// array; DeepInfra and Google serve the OpenAI protocol under /openai. Each
// answer below is cut down from the real one, read 2026-12-30 (Together AI's
// from its own Python client). Node 22.18+, no network.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-model-listings-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
for (const name of ["OPENAI_API_KEY", "OPENAI_IMAGE_API_KEY", "OPENAI_IMAGE_BASE_URL", "OPENAI_IMAGE_MODEL", "TTS_BASE_URL", "TTS_MODEL", "TTS_API_KEY", "TTS_VOICE", "TTS_PROVIDER"]) {
  delete process.env[name];
}
register("./lib/register-alias.mjs", import.meta.url);

const { hasApiVersion, versionedRoot } = await import("../src/lib/api-root-logic.ts");
const { entrySays, listedEntries } = await import("../src/lib/model-registry/listed-kinds-logic.ts");
const { pictureFields, readPictureOffers, readSpeechOffers } = await import("../src/lib/openrouter-media-logic.ts");
const { forgetOpenRouterMediaForTests } = await import("../src/lib/openrouter-media.ts");
const { modelsUrl, normalizeBaseUrl, readModelList } = await import("../src/lib/setup/discovery-logic.ts");
const { customChatEndpoint, customResponsesEndpoint } = await import("../src/lib/openai-responses.ts");
const { modelChoices } = await import("../src/lib/model-registry/registry.ts");
const { resolveTtsBackend, serverVoices, synthesizeSpeech } = await import("../src/lib/tts-backend.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
}
const t = (key) => key;
const values = (...list) => ({ type: "enum", values: list });
const SHAPES = values("1:1", "2:3", "3:2", "16:9");

const PICTURES = {
  data: [
    {
      id: "meta/muse-image-2",
      architecture: { input_modalities: ["text", "image"], output_modalities: ["image"] },
      supported_parameters: { aspect_ratio: SHAPES, resolution: values("512", "1K", "2K"), output_format: values("png", "jpeg", "webp"), input_references: { type: "range", min: 0, max: 10 }, size: { type: "boolean" } },
    },
    { id: "sourceful/riverflow-v2.5-fast", architecture: { input_modalities: ["text", "image"], output_modalities: ["image"] }, supported_parameters: { aspect_ratio: SHAPES, output_format: values("jpeg") } },
    { id: "openai/gpt-image-2", architecture: { input_modalities: ["text", "image"], output_modalities: ["image"] }, supported_parameters: { aspect_ratio: SHAPES, quality: values("auto", "low", "medium", "high"), output_format: values("png", "jpeg", "webp"), output_compression: { type: "range", min: 0, max: 100 }, input_references: { type: "range", min: 0, max: 16 } } },
    { id: "x-ai/grok-imagine-image-2.0", architecture: { input_modalities: ["text", "image"], output_modalities: ["image"] }, supported_parameters: { aspect_ratio: SHAPES, quality: values("low", "medium", "auto"), resolution: values("1K", "2K") } },
    // Not for a table: works on a picture only, needs one to start from, draws SVG.
    { id: "recraft/remove-background", architecture: { input_modalities: ["image"], output_modalities: ["image"] }, supported_parameters: { input_references: { type: "range", min: 1, max: 1 } } },
    { id: "krea/k3-edit", architecture: { input_modalities: ["text", "image"], output_modalities: ["image"] }, supported_parameters: { aspect_ratio: SHAPES, input_references: { type: "range", min: 1, max: 8 } } },
    { id: "recraft/recraft-v4-vector", architecture: { input_modalities: ["text", "image"], output_modalities: ["image"] }, supported_parameters: { aspect_ratio: SHAPES, output_format: values("svg") } },
  ],
};
const speaks = (id, formats, voices) => ({ id, output_modalities: [{ type: "speech", supported_parameters: { response_format: values(...formats), ...(voices ? { voice: values(...voices) } : {}) } }] });
const SPEECH = {
  data: [
    speaks("resembleai/chatterbox-turbo", ["mp3", "pcm"], ["default"]),
    speaks("elevenlabs/eleven-v4", ["mp3", "pcm"], ["Rachel", "Adam"]),
    speaks("fish-audio/s1", ["mp3", "pcm"]),
    speaks("google/gemini-2.5-pro-tts", ["pcm"], ["Kore"]),
  ],
};
const LISTENS = { data: [{ id: "openai/whisper-1" }, { id: "elevenlabs/scribe-v3" }] };
const WRITES = { data: [{ id: "openai/gpt-5", architecture: { output_modalities: ["text"] } }, { id: "google/gemini-3-pro-image", architecture: { output_modalities: ["image", "text"] } }] };

const asked = [];
const realFetch = globalThis.fetch;
const answers = {
  "https://openrouter.ai/api/v1/images/models": PICTURES,
  "https://openrouter.ai/api/v1/audio/speech/models": SPEECH,
  "https://openrouter.ai/api/v1/audio/transcriptions/models": LISTENS,
  "https://openrouter.ai/api/v1/models": WRITES,
};
globalThis.fetch = async (url, init) => {
  // The catalog refreshes itself in the background; that is not under test.
  if (String(url).startsWith("https://models.dev/")) return new Response("no", { status: 503 });
  asked.push({ url: String(url), auth: init?.headers?.Authorization ?? null, body: init?.body ? JSON.parse(init.body) : null });
  if (String(url).endsWith("/audio/speech")) return new Response(Buffer.from("ID3 clip"));
  const answer = answers[String(url)];
  return answer ? Response.json(answer) : new Response("no", { status: 404 });
};
const choices = (role, provider, baseUrl, selected = "") => modelChoices(t, { role, provider, baseUrl, apiKey: "sk-or-test", selected });
const ids = (listing) => listing.models.map((model) => model.id);

await test("an address that names its version is kept, /openai under it included; any other gains /v1", () => {
  for (const base of ["https://openrouter.ai/api/v1", "https://api.deepinfra.com/v1/openai", "https://generativelanguage.googleapis.com/v1beta/openai", "https://api.groq.com/openai/v1", "https://gateway.ai.cloudflare.com/v1/account/table/openai", "https://aiplatform.googleapis.com/v1/projects/p/locations/global/endpoints/openapi"]) {
    assert.equal(hasApiVersion(base), true, base);
    assert.equal(versionedRoot(`${base}/`), base);
    assert.equal(normalizeBaseUrl(base), base);
    assert.equal(modelsUrl(base), `${base}/models`);
    assert.equal(customChatEndpoint(base), `${base}/chat/completions`, "what is listed is what is played");
    assert.equal(customResponsesEndpoint(`${base}/chat/completions`), `${base}/responses`);
  }
  assert.equal(versionedRoot("https://openrouter.ai/api"), "https://openrouter.ai/api/v1");
  assert.equal(versionedRoot("http://box:1234"), "http://box:1234/v1");
  assert.equal(versionedRoot("https://proxy.example/openai"), "https://proxy.example/openai/v1", "no version named");
  assert.equal(versionedRoot("  "), "");
});

await test("Together AI's bare array is a list, and its own word on a model beats the name", () => {
  const together = [
    { id: "zai-org/GLM-5.3", object: "model", type: "chat", context_length: 1048575 },
    { id: "black-forest-labs/FLUX.2-pro", object: "model", type: "image" },
    { id: "some/plain-embedder", object: "model", type: "embedding" },
    { id: "some/unsaid", object: "model" },
    { id: "cartesia/sonic-3", object: "model", type: "audio" },
  ];
  assert.deepEqual(readModelList(together).map((model) => model.id), ["zai-org/GLM-5.3", "some/unsaid"]);
  assert.equal(entrySays(together[1], "image"), true);
  assert.deepEqual([entrySays(together[4], "speech"), entrySays(together[4], "transcription")], [true, false], "its word for what reads aloud");
  assert.equal(entrySays(together[3], "image"), null, "silence is not a no");
  assert.deepEqual(listedEntries("nonsense"), []);
  // Mistral's type "base" and OpenAI's bare rows say nothing.
  assert.deepEqual(readModelList({ data: [{ id: "mistral-large", type: "base" }, { id: "gpt-5" }] }).map((model) => model.id), ["mistral-large", "gpt-5"]);
});

await test("DeepInfra's tags sort its one list by what each model does", () => {
  const deepinfra = { data: [
    { id: "Qwen/Qwen3.6-27B", metadata: { tags: ["chat", "reasoning"] } },
    { id: "Bria/fibo", metadata: { tags: ["image-gen"] } },
    { id: "hexgrad/Kokoro-82M", metadata: { tags: ["tts"] } },
    { id: "Wan/wan-video", metadata: { tags: ["video-gen"] } },
  ] };
  assert.deepEqual(readModelList(deepinfra).map((model) => model.id), ["Qwen/Qwen3.6-27B"]);
  assert.deepEqual(listedEntries(deepinfra).filter((entry) => entrySays(entry, "image")).map((entry) => entry.id), ["Bria/fibo"]);
});

await test("the picture picker lists every OpenRouter model a table can use, without a doubt about any", async () => {
  asked.length = 0;
  const listing = await choices("image", "images", "https://openrouter.ai/api/v1");
  assert.deepEqual(asked.map((entry) => [entry.url, entry.auth]), [["https://openrouter.ai/api/v1/images/models", null]], "a public list is asked for without the key");
  assert.equal(listing.reachable, true);
  assert.deepEqual(ids(listing), ["meta/muse-image-2", "sourceful/riverflow-v2.5-fast", "openai/gpt-image-2", "x-ai/grok-imagine-image-2.0"]);
  for (const model of listing.models) {
    assert.ok(["ok", "unknown"].includes(model.verdict.fit), `${model.id}: ${model.verdict.warnings.join(" ")}`);
  }
  assert.ok(ids(listing).includes(listing.recommended));
  // The address without its version lists the same.
  assert.deepEqual(ids(await choices("image", "images", "https://openrouter.ai/api")), ids(listing));
});

await test("another server's list still goes by the catalog and the name, with the doubt said", async () => {
  answers["https://proxy.example/v1/models"] = { data: [{ id: "gpt-image-2" }, { id: "gpt-5" }, { id: "odd-brush", type: "image" }] };
  const listing = await choices("image", "images", "https://proxy.example/v1", "my-own-brush");
  assert.deepEqual(ids(listing), ["my-own-brush", "gpt-image-2", "odd-brush"]);
  assert.equal(listing.models[0].verdict.warnings.length, 2, "not listed, and nothing says it paints");
  assert.deepEqual(listing.models[2].verdict.warnings, [], "the server said it paints");
});

await test("the speech pickers list what reads and what listens, with nothing to narrow by name", async () => {
  const reads = await choices("narration", "speech", "https://openrouter.ai/api/v1");
  assert.deepEqual(ids(reads), ["resembleai/chatterbox-turbo", "elevenlabs/eleven-v4", "fish-audio/s1"], "a model without MP3 cannot be played here");
  assert.equal(reads.ofKind, true);
  const listens = await choices("dictation", "speech", "https://openrouter.ai/api/v1");
  assert.deepEqual(ids(listens), ["openai/whisper-1", "elevenlabs/scribe-v3"]);
  assert.equal(listens.ofKind, true);
  answers["http://speech.example/v1/models"] = { data: [{ id: "tts-1" }, { id: "gpt-5" }] };
  const mixed = await choices("narration", "speech", "http://speech.example/v1");
  assert.deepEqual([ids(mixed), mixed.ofKind], [["tts-1", "gpt-5"], false]);
});

await test("the storyteller's list is still /models", async () => {
  asked.length = 0;
  await choices("story", "custom", "https://openrouter.ai/api/v1");
  assert.equal(asked[0].url, "https://openrouter.ai/api/v1/models");
});

await test("OpenRouter's voices are the picked model's, and a Kokoro voice falls back to its first", async () => {
  forgetOpenRouterMediaForTests();
  const backend = (model) => resolveTtsBackend({ provider: "openai", kokoroUrl: "", openaiUrl: "https://openrouter.ai/api/v1", model, apiKey: "sk-or-test", voice: "", sharedOpenAiKey: "" });
  assert.deepEqual(await serverVoices(backend("elevenlabs/eleven-v4")), { ids: ["Rachel", "Adam"], listed: true });
  assert.deepEqual(await serverVoices(backend("resembleai/chatterbox-turbo")), { ids: ["default"], listed: true }, "each model its own");
  assert.deepEqual(await serverVoices(backend("fish-audio/s1")), { ids: [], listed: false });
  asked.length = 0;
  await synthesizeSpeech("The gate opens.", "af_heart", 1, backend("elevenlabs/eleven-v4"));
  assert.equal(asked.at(-1).url, "https://openrouter.ai/api/v1/audio/speech");
  assert.equal(asked.at(-1).body.voice, "Rachel");
});

await test("a picture is asked for in the fields its model lists, and no others", () => {
  const offers = Object.fromEntries(readPictureOffers(PICTURES).map((offer) => [offer.id, offer]));
  assert.deepEqual(pictureFields(offers["meta/muse-image-2"], "portrait", false), { aspect_ratio: "2:3", resolution: "1K", output_format: "webp" });
  assert.deepEqual(pictureFields(offers["openai/gpt-image-2"], "landscape", true), { aspect_ratio: "3:2", quality: "high", output_format: "webp", output_compression: 85 });
  assert.deepEqual(pictureFields(offers["sourceful/riverflow-v2.5-fast"], "square", false), { aspect_ratio: "1:1", output_format: "jpeg" });
  assert.deepEqual(pictureFields(offers["x-ai/grok-imagine-image-2.0"], "square", true), { aspect_ratio: "1:1", resolution: "1K" }, "no high tier: its own default");
  assert.deepEqual(pictureFields(null, "portrait", true), { aspect_ratio: "2:3" }, "a model nobody lists is asked for its shape alone");
  const odd = { ...offers["meta/muse-image-2"], aspects: ["1:1", "9:16", "3:4", "16:9"] };
  assert.equal(pictureFields(odd, "portrait", false).aspect_ratio, "3:4", "the nearest of the same orientation");
  assert.equal(pictureFields({ ...odd, aspects: ["1:1", "16:9", "auto"] }, "portrait", false).aspect_ratio, "1:1");
  assert.equal("aspect_ratio" in pictureFields({ ...odd, aspects: [] }, "portrait", false), false);
  assert.deepEqual(readSpeechOffers(SPEECH).map((offer) => offer.voices.length), [1, 2, 0]);
});

globalThis.fetch = realFetch;
removeTempDir(dir);
console.log(`test-model-listings: ${passed} passed`);
