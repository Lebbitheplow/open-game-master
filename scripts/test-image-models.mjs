// The ComfyUI image model catalog (src/lib/image-models): every entry is
// complete and builds a graph ComfyUI 0.39.2 accepts (a pop scare's turn
// too, the same on every model), files are found under
// whatever names and folders a ComfyUI lists without one model claiming
// another's weights, the hardware a ComfyUI runs on is recognised, and the
// verified.json rows (one per model and hardware) are well formed.
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";

const { ANY_CHECKPOINT, COMFY_MODELS, comfyModel, isComfyPreset } = await import("../src/lib/image-models/catalog.ts");
const curate = await import("../src/lib/image-models/curate.ts");
const { buildModelWorkflow, honoursNegative, modelDimensions } = await import("../src/lib/image-models/workflow.ts");
const { FOLDER_LOADER } = await import("../src/lib/image-models/types.ts");
const { TURN_REGION, turnMaskPng } = await import("../src/lib/image-models/turn-mask.ts");
const { listWords, measuredLine, seconds } = await import("../src/lib/image-models/describe.ts");
const { translate } = await import("../src/lib/messages-logic.ts");
// The wording is the dictionary's; the tests read it in English, the source.
const t = (key, vars) => translate("en", key, vars);
const rows = JSON.parse(fs.readFileSync(new URL("../src/lib/image-models/verified.json", import.meta.url), "utf8"));
const { nodes: NODE_INPUTS } = JSON.parse(fs.readFileSync(new URL("./fixtures/comfy-node-inputs.json", import.meta.url), "utf8"));

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const dummyFiles = (model) => Object.fromEntries(Object.keys(model.files).map((slot) => [slot, `${slot}-file.safetensors`]));

await test("every catalog entry is complete, with one id each", () => {
  const ids = COMFY_MODELS.map((model) => model.id);
  assert.deepEqual(ids.filter((id, index) => ids.indexOf(id) !== index), []);
  assert.ok(!ids.includes("checkpoint"), "checkpoint is the generic preset, not a model");
  for (const model of COMFY_MODELS) {
    for (const key of ["label", "family", "maker", "license", "blurb"]) assert.ok(model[key], `${model.id} has no ${key}`);
    assert.match(model.released, /^\d{4}-\d{2}$/, `${model.id} released`);
    for (const [slot, file] of Object.entries(model.files)) {
      assert.ok(FOLDER_LOADER[file.folder], `${model.id}.${slot} folder`);
      assert.ok(file.names.length > 0 && file.names.every((name) => /\.(safetensors|sft)$/.test(name)), `${model.id}.${slot} names`);
      assert.match(file.url, /^https:\/\//, `${model.id}.${slot} url`);
      assert.ok(file.sizeGb > 0, `${model.id}.${slot} size`);
      assert.match(file.what, /\(models\/[a-z_]+\)$/, `${model.id}.${slot} says where it goes`);
    }
    assert.ok(isComfyPreset(model.id));
  }
  assert.ok(isComfyPreset("checkpoint"));
  assert.ok(!isComfyPreset("z-turbo"));
  assert.equal(comfyModel("qwen_image_21")?.label, "Qwen Image 2.1");
});

// The nodes a graph uses exist in ComfyUI with the inputs given, every link
// points at a node, every file slot the entry lists feeds it, and it saves
// one picture of the prompt.
function assertWellFormed(model, graph, files) {
  const nodes = Object.entries(graph);
  assert.equal(nodes.filter(([, node]) => node.class_type === "SaveImage").length, 1, `${model.id} saves one picture`);
  const used = new Set();
  for (const [id, node] of nodes) {
    const declared = NODE_INPUTS[node.class_type];
    assert.ok(declared, `${model.id} #${id}: ComfyUI has no ${node.class_type}`);
    for (const input of declared.required) assert.ok(input in node.inputs, `${model.id} ${node.class_type} lacks ${input}`);
    for (const [input, value] of Object.entries(node.inputs)) {
      assert.ok(declared.required.includes(input) || declared.optional.includes(input), `${model.id} ${node.class_type}.${input} is not an input`);
      if (Array.isArray(value)) assert.ok(graph[value[0]], `${model.id} ${node.class_type}.${input} points at nothing`);
      if (typeof value === "string" && value.endsWith("-file.safetensors")) used.add(value);
      assert.ok(value !== undefined && value !== "" || input === "negative_prompt", `${model.id} ${node.class_type}.${input} is empty`);
    }
  }
  // Every file slot the entry lists feeds the graph.
  assert.deepEqual([...used].sort(), Object.values(files).sort(), `${model.id} uses every file it lists`);
  assert.ok(JSON.stringify(graph).includes("a tavern"), `${model.id} paints the prompt`);
}

await test("every graph wires its own slots and only inputs ComfyUI 0.39.2 declares", () => {
  for (const model of [...COMFY_MODELS, ANY_CHECKPOINT]) {
    const files = dummyFiles(model);
    const graph = buildModelWorkflow(model, { prompt: "a tavern", negative: "no swords", width: 1024, height: 768, seed: 7, files });
    assertWellFormed(model, graph, files);
    assert.equal(JSON.stringify(graph).includes("no swords"), honoursNegative(model) || model.graph.negative === "text", `${model.id} negative`);
  }
});

// Issue 1343: the same turn on every model, with nothing to set per model.
await test("a pop scare's turn repaints one region of the scene's picture on every model and keeps the rest", () => {
  const turn = { image: "scene.png", mask: "region.png" };
  for (const model of [...COMFY_MODELS, ANY_CHECKPOINT]) {
    const files = dummyFiles(model);
    const graph = buildModelWorkflow(model, { prompt: "a tavern", width: 1024, height: 768, seed: 7, files, turn });
    assertWellFormed(model, graph, files);
    const at = (ref) => graph[ref[0]];
    const sampler = Object.values(graph).find((node) => ["KSampler", "SamplerCustomAdvanced", "SamplerCustom"].includes(node.class_type));
    // It starts from the picture, with noise only under the mask.
    const start = at(sampler.inputs.latent_image);
    assert.equal(start.class_type, "SetLatentNoiseMask", `${model.id} starts from the masked picture`);
    assert.deepEqual(at(at(start.inputs.samples).inputs.pixels).inputs, { image: "scene.png" }, `${model.id} encodes the scene's picture`);
    assert.deepEqual(at(start.inputs.mask).inputs, { image: "region.png", channel: "red" });
    assert.ok(!Object.values(graph).some((node) => node.class_type.startsWith("Empty")), `${model.id} paints no new picture`);
    if (sampler.class_type === "KSampler") assert.equal(sampler.inputs.denoise, 1, `${model.id} at full strength, the same for every model`);
    // The soft edge decides how much each pixel may change.
    const modelInput = sampler.inputs.model ?? at(sampler.inputs.guider).inputs.model;
    assert.equal(at(modelInput).class_type, "DifferentialDiffusion", `${model.id} blends the edge`);
    // What is saved is the repaint pasted back through the mask.
    const saved = at(Object.values(graph).find((node) => node.class_type === "SaveImage").inputs.images);
    assert.equal(saved.class_type, "ImageCompositeMasked", `${model.id} keeps the rest exactly`);
    assert.deepEqual(saved.inputs.destination, at(start.inputs.samples).inputs.pixels);
    assert.deepEqual(saved.inputs.mask, start.inputs.mask);
    assert.equal(at(saved.inputs.source).class_type, "VAEDecode");
  }
});

await test("the region a turn repaints is a soft ellipse in the lower middle", () => {
  const png = turnMaskPng(64, 48);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.readUInt32BE(16), 64);
  assert.equal(png.readUInt32BE(20), 48);
  assert.equal(png[25], 0, "greyscale, as LoadImageMask reads its red channel");
  // The image data: one filter byte, then a byte a pixel, row by row.
  const start = png.indexOf("IDAT") + 4;
  const rows = zlib.inflateSync(png.subarray(start, start + png.readUInt32BE(start - 8)));
  const pixel = (x, y) => rows[y * 65 + 1 + x];
  const middle = { x: Math.floor(64 * TURN_REGION.centerX), y: Math.floor(48 * TURN_REGION.centerY) };
  assert.equal(pixel(middle.x, middle.y), 255, "the middle is repainted");
  for (const [x, y] of [[0, 0], [63, 0], [0, 47], [63, 47]]) assert.equal(pixel(x, y), 0, "the corners are kept");
  const across = Array.from({ length: 64 }, (_, x) => pixel(x, middle.y));
  assert.ok(across.some((value) => value > 0 && value < 255), "the edge is soft");
});

await test("each model's own downloads are found, and no model claims another's weights", () => {
  for (const model of COMFY_MODELS) {
    for (const [slot, file] of Object.entries(model.files)) {
      for (const name of file.names) assert.equal(curate.pickFile(file, ["other.safetensors", `sub/${name}`]), `sub/${name}`, `${model.id}.${slot} ${name}`);
    }
  }
  const mainSlot = (model) => ("checkpoint" in model.graph.load ? model.graph.load.checkpoint : model.graph.load.unet);
  for (const a of COMFY_MODELS) {
    const mine = a.files[mainSlot(a)];
    for (const b of COMFY_MODELS) {
      const theirs = b.files[mainSlot(b)];
      if (a === b || theirs.folder !== mine.folder) continue;
      for (const name of theirs.names) {
        if (mine.names.includes(name)) continue;
        assert.equal(curate.pickFile(mine, [name]), "", `${a.id} would paint with ${b.id}'s ${name}`);
      }
    }
  }
  // Official names in catalog order win over other precisions; then the
  // family, first in ComfyUI's list, subfolders and Windows separators too.
  const z = comfyModel("z_turbo");
  assert.deepEqual(
    curate.pickModelFiles(z, {
      diffusion_models: ["flux1-schnell.safetensors", "z_image_turbo_nvfp4.safetensors", "z_image_turbo_bf16.safetensors"],
      text_encoders: ["clip_l.safetensors", "qwen_3_4b_fp8_mixed.safetensors", "qwen_3_4b.safetensors"],
      vae: ["qwen_image_vae.safetensors", "ae.safetensors"],
    }),
    { unet: "z_image_turbo_bf16.safetensors", clip: "qwen_3_4b.safetensors", vae: "ae.safetensors" },
  );
  assert.deepEqual(
    curate.pickModelFiles(z, {
      diffusion_models: ["qwen_image_2.1_int8_convrot.safetensors", "zimage\\z_image_turbo_nvfp4.safetensors"],
      text_encoders: ["text/Qwen3-4B-fp8.safetensors"],
      vae: ["Wan2_1_VAE_bf16.safetensors", "flux/ae.safetensors"],
    }),
    { unet: "zimage\\z_image_turbo_nvfp4.safetensors", clip: "text/Qwen3-4B-fp8.safetensors", vae: "flux/ae.safetensors" },
  );
  const partial = curate.pickModelFiles(z, { diffusion_models: ["zImageTurbo_v10.safetensors"], text_encoders: ["qwen3vl_8b_int8_convrot.safetensors"] });
  assert.deepEqual(partial, { unet: "zImageTurbo_v10.safetensors", clip: "", vae: "" });
  assert.deepEqual(curate.modelMissing(z, partial), [
    "the Qwen 3 4B text encoder (models/text_encoders)",
    "the FLUX VAE, ae.safetensors (models/vae)",
  ]);
});

await test("checkpoints are recognised for their settings, and video models are not offered as pictures", () => {
  assert.equal(curate.checkpointModel("CyberRealisticXLPlay_V6.0.safetensors")?.id, "sdxl");
  assert.equal(curate.checkpointModel("juggernautXL_v9.safetensors")?.id, "sdxl");
  assert.equal(curate.checkpointModel("ponyDiffusionV6XL_v6StartWithThisOne.safetensors")?.id, "pony_xl");
  assert.equal(curate.checkpointModel("sd3.5_large_fp8_scaled.safetensors")?.id, "sd35_large");
  assert.equal(curate.checkpointModel("sd_xl_refiner_1.0.safetensors"), null);
  // Issue 1411: SDXL distilled to a few steps is not run at full SDXL's
  // settings, which overcook it at twice the time.
  for (const name of [
    "DreamShaperXL_Lightning.safetensors",
    "juggernautXL_v9Rdphoto2Lightning.safetensors",
    "RealVisXL_V5.0_Lightning_fp16.safetensors",
    "sdxl_lightning_4step.safetensors",
    "dreamshaperXL_v21TurboDPMSDE.safetensors",
    "sd_xl_turbo_1.0_fp16.safetensors",
    "Hyper-SDXL-1step-Unet-Comfyui.fp16.safetensors",
    "TurboVisionXL_v431.safetensors",
  ]) {
    assert.equal(curate.checkpointModel(name)?.id, "sdxl_lightning", name);
  }
  assert.equal(curate.checkpointModel("hyperRealismXL_v10.safetensors")?.id, "sdxl", "hyper-realism is no Hyper-SD");
  assert.deepEqual(comfyModel("sdxl_lightning").graph.sampler, { kind: "ksampler", steps: 5, cfg: 2, sampler: "dpmpp_sde", scheduler: "karras" });
  assert.equal(honoursNegative(comfyModel("sdxl_lightning")), true, "CFG 2 still weighs a table's negatives");
  // FLUX.1 in one file paints as FLUX.1; the bare model linked into
  // models/checkpoints stays unknown, so it is still left out.
  assert.equal(curate.checkpointModel("flux1-schnell-fp8.safetensors")?.id, "flux1_schnell_checkpoint");
  assert.equal(curate.checkpointModel("sub/flux1-dev-fp8.safetensors")?.id, "flux1_dev_checkpoint");
  assert.equal(curate.checkpointModel("flux1-schnell.safetensors"), null);
  assert.equal(curate.checkpointModel("flux1-schnell-fp8-e4m3fn.safetensors"), null);
  assert.equal(honoursNegative(comfyModel("flux1_schnell_checkpoint")), false);
  assert.equal(comfyModel("flux1_dev_checkpoint").graph.guidance, 3.5);
  // Stability's own SD 3.5 files have no text encoder: not the catalog's
  // one-file checkpoints, and not offered, as CheckpointLoaderSimple cannot
  // paint with them.
  for (const bare of ["sd3.5_large.safetensors", "sd3.5_large_turbo.safetensors", "sd3.5_medium.safetensors"]) {
    assert.equal(curate.checkpointModel(bare), null, bare);
    assert.equal(curate.isPictureCheckpoint(bare), false, bare);
  }
  assert.equal(curate.checkpointModel("sd3.5_medium_incl_clips_t5xxlfp8scaled.safetensors")?.id, "sd35_medium");
  assert.equal(curate.checkpointModel("Hassanblend-v4.safetensors"), null);
  assert.equal(curate.checkpointModel(""), null);
  for (const video of ["ltx-video-2b-v0.9.safetensors", "ltxv-13b-0.9.8-distilled-fp8.safetensors", "ltxv-spatial-upscaler-0.9.8.safetensors", "svd_xt.safetensors"]) {
    assert.equal(curate.isPictureCheckpoint(video), false, video);
  }
  for (const picture of ["CyberRealisticXLPlay_V6.0.safetensors", "sd3.5_large_fp8_scaled.safetensors", "Hassanblend-v4.safetensors"]) {
    assert.equal(curate.isPictureCheckpoint(picture), true, picture);
  }
});

// Issue 1411: a checkpoint the catalog does not know paints with the few
// steps its name says it was distilled to, an LCM one with the LCM sampler.
await test("an unknown checkpoint distilled to a few steps paints with the settings its name asks for", () => {
  const sampler = (name) => curate.checkpointSettings(name).graph.sampler;
  assert.equal(curate.checkpointSettings("CyberRealisticXLPlay_V6.0.safetensors").id, "sdxl");
  assert.equal(curate.checkpointSettings("Hassanblend-v4.safetensors"), ANY_CHECKPOINT);
  assert.equal(curate.checkpointSettings(""), ANY_CHECKPOINT);
  assert.deepEqual(sampler("DreamShaper8_LCM.safetensors"), { kind: "ksampler", steps: 6, cfg: 1.5, sampler: "lcm", scheduler: "sgm_uniform" });
  assert.equal(sampler("dreamshaperXL_lcm.safetensors").sampler, "lcm", "SDXL's LCM takes the LCM sampler too, not Lightning's");
  assert.deepEqual(sampler("realisticVisionV60B1_v51HyperVAE.safetensors"), comfyModel("sdxl_lightning").graph.sampler);
  assert.deepEqual(sampler("photon_lightning_v1.safetensors"), comfyModel("sdxl_lightning").graph.sampler);
  assert.equal(curate.checkpointSettings("hyperRealism_30.safetensors"), ANY_CHECKPOINT);
  for (const name of ["DreamShaper8_LCM.safetensors", "realisticVisionV60B1_v51HyperVAE.safetensors"]) {
    const model = curate.checkpointSettings(name);
    assert.equal(model.id, "checkpoint", "the generic checkpoint, not a catalog model");
    assert.equal(honoursNegative(model), true, name);
    assertWellFormed(model, buildModelWorkflow(model, { prompt: "a tavern", width: 1024, height: 768, seed: 7, files: dummyFiles(model) }), dummyFiles(model));
  }
});

await test("a checkpoint is left out as a bare model by the overlap, unless the two folders are one", () => {
  // A bare model linked into models/checkpoints: left out.
  assert.deepEqual(
    curate.pictureCheckpoints({ checkpoints: ["flux1-schnell.safetensors", "model.safetensors"], diffusion_models: ["flux1-schnell.safetensors", "z_image_turbo_bf16.safetensors"] }),
    ["model.safetensors"],
  );
  // diffusion_models reads models/checkpoints too: every checkpoint is in
  // both lists, and only what the catalog knows as a bare model is left out.
  const shared = [
    "Anima-2.9B-preview-v1.safetensors",
    "Anima-2.9B-v1.1-Qwen06B-stripped.safetensors",
    "illumiyumeXL_v32VPred.safetensors",
    "ltx-video-2b-v0.9.safetensors",
    "sub\\waiIllustriousSDXL_v160.safetensors",
  ];
  assert.deepEqual(curate.pictureCheckpoints({ checkpoints: shared, diffusion_models: [...shared, "z_image_turbo_bf16.safetensors"] }), [
    "illumiyumeXL_v32VPred.safetensors",
    "sub\\waiIllustriousSDXL_v160.safetensors",
  ]);
  assert.deepEqual(curate.pictureCheckpoints({ checkpoints: ["model.safetensors"] }), ["model.safetensors"]);
  // A ComfyUI that reads one more checkpoints folder than diffusion_models
  // (an A1111 path in extra_model_paths.yaml) keeps the shared ones too.
  assert.deepEqual(
    curate.pictureCheckpoints({
      checkpoints: ["juggernautXL.safetensors", "ponyV6.safetensors", "a1111/dreamshaperXL.safetensors"],
      diffusion_models: ["juggernautXL.safetensors", "ponyV6.safetensors", "Anima-2.9B-v1.1.safetensors"],
    }),
    ["juggernautXL.safetensors", "ponyV6.safetensors", "a1111/dreamshaperXL.safetensors"],
  );
  // One bare model the catalog does not know, linked into models/checkpoints
  // alone, is not offered (CheckpointLoaderSimple cannot load it)...
  assert.deepEqual(curate.pictureCheckpoints({ checkpoints: ["chroma-unlocked-v50.safetensors"], diffusion_models: ["chroma-unlocked-v50.safetensors"] }), []);
  // ...while a checkpoint the catalog knows stays, in both lists or not.
  assert.deepEqual(curate.pictureCheckpoints({ checkpoints: ["sd_xl_base_1.0.safetensors"], diffusion_models: ["sd_xl_base_1.0.safetensors"] }), ["sd_xl_base_1.0.safetensors"]);
  // FLUX.1 in one file is a checkpoint; its bare model beside it is not.
  assert.deepEqual(
    curate.pictureCheckpoints({ checkpoints: ["flux1-schnell-fp8.safetensors", "flux1-schnell.safetensors"], diffusion_models: ["flux1-schnell-fp8.safetensors", "flux1-schnell.safetensors"] }),
    ["flux1-schnell-fp8.safetensors"],
  );
  assert.deepEqual(curate.pictureCheckpoints({ checkpoints: ["sd3.5_large.safetensors", "sd3.5_large_fp8_scaled.safetensors"] }), ["sd3.5_large_fp8_scaled.safetensors"]);
  assert.deepEqual(curate.pictureCheckpoints({}), []);
});

await test("Anima is found under the names its releases carry, a release before a preview", () => {
  const anima = comfyModel("anima");
  for (const name of ["anima-base-v1.0.safetensors", "anima-preview.safetensors", "Anima-2.9B-preview-v1.safetensors", "Anima-2.9B-v1.1-Qwen06B-stripped.safetensors", "anima_v2.safetensors"]) {
    assert.equal(curate.pickFile(anima.files.unet, [name]), name, name);
  }
  for (const other of ["animagineXL40_v4Opt.safetensors", "Turbo-ANIMA-v4-29b.safetensors", "animatediff_v3.safetensors"]) {
    assert.equal(curate.pickFile(anima.files.unet, [other]), "", other);
  }
  assert.equal(
    curate.pickFile(anima.files.unet, ["Anima-2.9B-preview-v1.safetensors", "Anima-2.9B-v1.1-Qwen06B-stripped.safetensors"]),
    "Anima-2.9B-v1.1-Qwen06B-stripped.safetensors",
  );
  // A numbered preview is a preview too.
  assert.equal(
    curate.pickFile(anima.files.unet, ["Anima-2.9B-preview2.safetensors", "Anima-2.9B-v1.1.safetensors"]),
    "Anima-2.9B-v1.1.safetensors",
  );
  // A preview alone is still found.
  assert.equal(curate.pickFile(anima.files.unet, ["Anima-2.9B-preview-v1.safetensors"]), "Anima-2.9B-preview-v1.safetensors");
});

await test("MOSS-Image is found by its full models, not by a distillation or an adapter kept beside them", () => {
  const { unet, clip, vae } = comfyModel("moss_image").files;
  for (const name of ["moss_image_sft_int8_convrot.safetensors", "moss_image_base_bf16.safetensors", "MOSS-Image-SFT-FP8.safetensors"]) {
    assert.equal(curate.pickFile(unet, [name]), name, name);
  }
  // Four and eight step distillations would burn at its 25 steps.
  for (const other of ["MOSS-Image-SFT-8-steps-dmd.safetensors", "MOSS-Image-SFT-4-steps.safetensors", "MOSS-Image-Turbo.safetensors", "moss_image_edit_lora_rank_64_bf16.safetensors", "moss_image_color_depth_control.safetensors"]) {
    assert.equal(curate.pickFile(unet, [other]), "", other);
  }
  // The FLUX.2 VAE another model already brought serves it, as does the small
  // one its own repository carries.
  for (const name of ["flux2-vae.safetensors", "flux2-vae_small.safetensors"]) assert.equal(curate.pickFile(vae, [name]), name);
  assert.equal(curate.pickFile(clip, ["qwen_3_8b.safetensors", "qwen3.5_9b_bf16.safetensors"]), "qwen3.5_9b_bf16.safetensors");
  assert.deepEqual(modelDimensions(comfyModel("moss_image"), "slow", "landscape"), { width: 1344, height: 1008 });
});

await test("sizes follow ODM's modes and each model's own long side and multiple", () => {
  assert.deepEqual(modelDimensions(null, "fast", "square"), { width: 1024, height: 1024 });
  assert.deepEqual(modelDimensions(null, "fast", "landscape"), { width: 1024, height: 768 });
  assert.deepEqual(modelDimensions(null, "slow", "portrait"), { width: 1008, height: 1344 });
  const sixteen = { graph: { multiple: 16 } };
  assert.deepEqual(modelDimensions(sixteen, "slow", "landscape"), { width: 1344, height: 1008 });
  const big = { graph: { longSide: { fast: 2048, slow: 2048 }, multiple: 32 } };
  assert.deepEqual(modelDimensions(big, "fast", "landscape"), { width: 2048, height: 1536 });
});

await test("a model honours a table's negatives only through a weighed negative prompt", () => {
  assert.equal(honoursNegative(comfyModel("z_turbo")), false);
  assert.equal(honoursNegative(comfyModel("z_image")), true);
  assert.equal(honoursNegative(comfyModel("chroma1_hd")), true);
  assert.equal(honoursNegative(comfyModel("hidream_i1_fast")), false, "cfg 1 ignores the negative it encodes");
  assert.equal(honoursNegative(comfyModel("omnigen2")), true);
  assert.equal(honoursNegative(ANY_CHECKPOINT), true);
});

const STRIX_STATS = {
  system: { comfyui_version: "0.39.2", pytorch_version: "2.14.0+rocm7.2", ram_total: 134296588288 },
  devices: [{ name: "cuda:0 AMD Radeon 8060S Graphics : native", type: "cuda", vram_total: 128849018880 }],
};

await test("the machine a ComfyUI runs on is read from /system_stats", () => {
  const device = curate.readComfyDevice(STRIX_STATS);
  assert.deepEqual(device, { name: "AMD Radeon 8060S Graphics", memoryGb: 120, ramGb: 125.1, torch: "2.14.0+rocm7.2", comfyui: "0.39.2" });
  assert.equal(curate.hardwareProfile(device)?.id, "strix-halo");
  assert.equal(curate.hardwareProfile({ name: "AMD Radeon(TM) 8050S" })?.id, "strix-halo");
  assert.equal(curate.hardwareProfile({ name: "NVIDIA GeForce RTX 4090" }), null);
  assert.equal(curate.readComfyDevice({ system: {} }), null);
  assert.equal(curate.readComfyDevice(null), null);
});

await test("curation puts installed models first, then what this hardware recommended, then speed", () => {
  const row = (model, verdict, square, peakGb = 20, hardware = "strix-halo") => ({
    model, hardware, device: "AMD Radeon 8060S Graphics", memoryGb: 120, comfyui: "0.39.2", torch: "", date: "2026-10-12",
    files: {}, steps: 8, seconds: { square, landscape: square }, coldSeconds: square, peakGb, verdict,
  });
  const fixture = [row("z_turbo", "works", 19), row("flux2_klein_4b", "recommended", 9), row("flux2_dev", "fails", 0), row("krea2_turbo", "recommended", 30, 90), row("omnigen2", "poor", 200)];
  const lists = { diffusion_models: ["z_image_turbo_bf16.safetensors"], text_encoders: ["qwen_3_4b.safetensors"], vae: ["ae.safetensors"] };
  const strix = curate.curateModels({ lists, device: curate.readComfyDevice(STRIX_STATS), rows: fixture });
  assert.equal(strix[0].model.id, "z_turbo");
  assert.deepEqual(strix[0].missing, []);
  assert.deepEqual(strix.slice(1, 3).map((entry) => entry.model.id), ["flux2_klein_4b", "krea2_turbo"]);
  assert.equal(strix.at(-1).model.id, "flux2_dev", "what failed here goes last");
  assert.equal(strix.at(-2).model.id, "omnigen2", "then what ran poorly");
  // flux2_klein_4b needs its model and VAE, not the encoder Z-Image shares.
  assert.equal(strix[1].downloadGb, 8.1);
  // Elsewhere: no rows of its own, so measured peaks only warn.
  const card = curate.curateModels({ lists: {}, device: { name: "NVIDIA GeForce RTX 4060", memoryGb: 8, ramGb: 32, torch: "", comfyui: "" }, rows: fixture });
  assert.equal(card.find((entry) => entry.model.id === "krea2_turbo").fits, false);
  assert.equal(card.find((entry) => entry.model.id === "krea2_turbo").verified, null);
  // A peak past the card but within system memory paints, offloaded: an
  // 8 GB card was told SDXL and Anima could not paint there.
  const zOnCard = card.find((entry) => entry.model.id === "z_turbo");
  assert.equal(zOnCard.fits, false);
  assert.equal(zOnCard.holds, true);
  assert.equal(curate.paintsHere(zOnCard), true);
  const kreaOnCard = card.find((entry) => entry.model.id === "krea2_turbo");
  assert.equal(kreaOnCard.holds, false, "90 GB is more than the card and the system memory together hold");
  assert.equal(curate.paintsHere(kreaOnCard), false);
  // A unified-memory machine reports its memory twice; it is not summed.
  const unified = curate.curateModels({ lists: {}, device: { name: "Apple M3", memoryGb: 64, ramGb: 64, torch: "", comfyui: "" }, rows: fixture });
  assert.equal(unified.find((entry) => entry.model.id === "krea2_turbo").holds, false);
  assert.equal(unified.find((entry) => entry.model.id === "z_turbo").holds, true);
  assert.deepEqual(curate.supportedHardware("z_turbo", fixture), ["strix-halo"]);
  assert.deepEqual(curate.supportedHardware("flux2_dev", fixture), []);
});

await test("measurements are put into words", () => {
  assert.equal(seconds(18.6), "19 s");
  assert.equal(seconds(125), "2 min 5 s");
  assert.equal(seconds(120), "2 min");
  assert.equal(listWords(t, ["a", "b", "c"]), "a, b and c");
  assert.equal(listWords(t, ["a"]), "a");
  const verified = { verdict: "recommended", seconds: { square: 19, landscape: 15 }, peakGb: 23.6, device: "AMD Radeon 8060S Graphics" };
  assert.equal(measuredLine(t, { verified, needGb: 23.6, fits: true }, "AMD Strix Halo"), "Recommended. 19 s a picture, peaks 23.6 GB on AMD Strix Halo.");
  assert.equal(measuredLine(t, { verified: { ...verified, verdict: "fails" }, needGb: null, fits: null }, "AMD Strix Halo"), "Did not run on AMD Strix Halo.");
  assert.equal(measuredLine(t, { verified: { ...verified, verdict: "poor" }, needGb: 20, fits: true }, "AMD Strix Halo"), "Runs on AMD Strix Halo, but its pictures were poor there.");
  assert.equal(measuredLine(t, { verified: null, needGb: 40, fits: false }, null), "Peaked at 40 GB elsewhere, more than this GPU has.");
  assert.equal(measuredLine(t, { verified: null, needGb: null, fits: null }, "AMD Strix Halo"), "Not measured on AMD Strix Halo yet.");
});

await test("verified.json rows name a catalog model and a known hardware profile, once each", () => {
  const hardware = new Set(curate.HARDWARE_PROFILES.map((profile) => profile.id));
  const keys = new Set();
  for (const row of rows) {
    const model = comfyModel(row.model);
    assert.ok(model, `verified.json names unknown model ${row.model}`);
    assert.ok(hardware.has(row.hardware), `${row.model}: unknown hardware ${row.hardware}`);
    const key = `${row.model}/${row.hardware}`;
    assert.ok(!keys.has(key), `${key} twice`);
    keys.add(key);
    assert.ok(["recommended", "works", "poor", "fails"].includes(row.verdict), `${key} verdict`);
    assert.deepEqual(Object.keys(row.files).sort(), Object.keys(model.files).sort(), `${key} files`);
    assert.match(row.date, /^\d{4}-\d{2}-\d{2}$/);
    if (row.verdict !== "fails") {
      assert.ok(row.seconds.square > 0 && row.seconds.landscape > 0 && row.peakGb > 0, `${key} has its measurements`);
    } else {
      assert.ok(row.notes, `${key} says why it failed`);
    }
  }
});

console.log(`test-image-models: ${passed} passed`);
