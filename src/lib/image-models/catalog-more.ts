import type { ComfyFile, ComfyModel } from "./types.ts";
import {
  AE,
  BYT5_GLYPH,
  CLIP_L,
  FLUX2_VAE,
  MINISTRAL_3B,
  QWEN25_VL_7B,
  QWEN35_9B,
  QWEN3VL_4B,
  QWEN3VL_8B,
  QWEN_IMAGE_VAE,
  checkpointFile,
  diffusionFile,
} from "./files.ts";

// The rest of the catalog (catalog.ts): checkpoints, the 2026 newcomers, and
// the anime specialists.

const HF = "https://huggingface.co";

const textEncoder = (names: string[], family: RegExp, url: string, sizeGb: number, what: string): ComfyFile => ({
  folder: "text_encoders",
  names,
  family,
  url,
  sizeGb,
  what: `${what} (models/text_encoders)`,
});

const vaeFile = (names: string[], family: RegExp, url: string, sizeGb: number, what: string): ComfyFile => ({
  folder: "vae",
  names,
  family,
  url,
  sizeGb,
  what: `${what} (models/vae)`,
});

function ernie(turbo: boolean): ComfyModel {
  const file = turbo ? "ernie-image-turbo" : "ernie-image";
  return {
    id: turbo ? "ernie_image_turbo" : "ernie_image",
    label: turbo ? "ERNIE-Image Turbo" : "ERNIE-Image",
    family: "ERNIE-Image",
    maker: "Baidu",
    license: "Apache-2.0",
    released: "2026-04",
    blurb: turbo ? "Baidu's 8B distilled to 8 steps on a Ministral 3B encoder." : "Baidu's 8B base: 20 steps with a real negative prompt.",
    files: {
      unet: diffusionFile(
        [`${file}.safetensors`],
        turbo ? /ernie[-_ ]?image[-_ ]?turbo/i : /ernie[-_ ]?image(?![-_ ]?(turbo|prompt))/i,
        `${HF}/Comfy-Org/ERNIE-Image/resolve/main/diffusion_models/${file}.safetensors`,
        16.07,
        `the ${turbo ? "ERNIE-Image Turbo" : "ERNIE-Image"} model`,
      ),
      clip: MINISTRAL_3B,
      vae: FLUX2_VAE,
    },
    graph: {
      load: { unet: "unet", clip: { node: "CLIPLoader", type: "flux2", slots: ["clip"] }, vae: "vae" },
      negative: turbo ? "zero" : "text",
      latent: "EmptyFlux2LatentImage",
      sampler: turbo
        ? { kind: "ksampler", steps: 8, cfg: 1, sampler: "euler", scheduler: "simple" }
        : { kind: "ksampler", steps: 20, cfg: 4, sampler: "euler", scheduler: "simple" },
    },
  };
}

function lens(turbo: boolean): ComfyModel {
  const file = turbo ? "lens_turbo" : "lens";
  return {
    id: turbo ? "lens_turbo" : "lens",
    label: turbo ? "Lens Turbo" : "Lens",
    family: "Lens",
    maker: "Microsoft",
    license: "MIT",
    released: "2026-05",
    blurb: turbo ? "Microsoft's model at 4 steps, on a GPT-OSS 20B encoder." : "Microsoft's model at 20 steps with a real negative prompt.",
    files: {
      unet: diffusionFile(
        [`${file}_bf16.safetensors`, `${file}_mxfp8.safetensors`],
        turbo ? /^lens[-_ ]?turbo/i : /^lens(?![-_ ]?turbo)[-_]/i,
        `${HF}/Comfy-Org/Lens/resolve/main/diffusion_models/${file}_bf16.safetensors`,
        8.21,
        `the ${turbo ? "Lens Turbo" : "Lens"} model`,
      ),
      clip: textEncoder(
        ["gpt_oss_20b_nvfp4.safetensors"],
        /gpt[-_ ]?oss[-_ ]?20b/i,
        `${HF}/Comfy-Org/Lens/resolve/main/text_encoders/gpt_oss_20b_nvfp4.safetensors`,
        13.24,
        "the GPT-OSS 20B text encoder",
      ),
      vae: FLUX2_VAE,
    },
    graph: {
      load: { unet: "unet", clip: { node: "CLIPLoader", type: "lens", slots: ["clip"] }, vae: "vae" },
      modelPatches: [
        { node: "ModelSamplingFlux", inputs: { max_shift: 1.15, base_shift: 0.5, width: "$width", height: "$height" } },
        { node: "CFGNorm", inputs: { strength: 1 } },
      ],
      negative: turbo ? "zero" : "text",
      latent: "EmptyLatentImage",
      sampler: { kind: "custom", cfg: turbo ? 1 : 5, sampler: "euler", sigmas: { node: "BasicScheduler", scheduler: "simple", steps: turbo ? 4 : 20 } },
    },
  };
}

function mageFlow(turbo: boolean): ComfyModel {
  const file = turbo ? "mage_flow_turbo" : "mage_flow";
  return {
    id: turbo ? "mage_flow_turbo" : "mage_flow",
    label: turbo ? "Mage-Flow Turbo" : "Mage-Flow",
    family: "Mage-Flow",
    maker: "Microsoft",
    license: "MIT",
    released: "2026-07",
    blurb: turbo ? "A small int8 model at 4 steps on a Qwen 3 VL 4B encoder." : "Mage-Flow at 30 steps with a real negative prompt.",
    files: {
      unet: diffusionFile(
        [`${file}_int8_convrot.safetensors`, `${file}_bf16.safetensors`],
        turbo ? /^mage[-_ ]?flow[-_ ]?turbo/i : /^mage[-_ ]?flow[-_ ]?(int8|bf16)/i,
        `${HF}/Comfy-Org/Mage-Flow/resolve/main/diffusion_models/${file}_int8_convrot.safetensors`,
        4.16,
        `the ${turbo ? "Mage-Flow Turbo" : "Mage-Flow"} model`,
      ),
      clip: { ...QWEN3VL_4B, names: ["qwen3vl_4b_bf16.safetensors", "qwen3vl_4b_fp8_scaled.safetensors"], url: `${HF}/Comfy-Org/Mage-Flow/resolve/main/text_encoders/qwen3vl_4b_bf16.safetensors`, sizeGb: 8.88 },
      vae: vaeFile(
        ["mage_flow_vae_bf16.safetensors"],
        /mage[-_ ]?flow.*vae/i,
        `${HF}/Comfy-Org/Mage-Flow/resolve/main/vae/mage_flow_vae_bf16.safetensors`,
        0.35,
        "the Mage-Flow VAE",
      ),
    },
    graph: {
      load: { unet: "unet", clip: { node: "CLIPLoader", type: "mage", slots: ["clip"] }, vae: "vae" },
      encode: "mage-flow",
      negative: turbo ? "zero" : "text",
      latent: "EmptyLatentImage",
      sampler: turbo
        ? { kind: "ksampler", steps: 4, cfg: 1, sampler: "euler", scheduler: "simple" }
        : { kind: "ksampler", steps: 30, cfg: 5, sampler: "euler", scheduler: "simple" },
      multiple: 16,
    },
  };
}

// FLUX.1 as one checkpoint with its two text encoders and VAE (Comfy-Org's
// fp8 files, the one-file setup ComfyUI's own examples start from). Not
// known as a checkpoint, one painted at the generic 25 steps and CFG 6 with a
// negative prompt, which a guidance-distilled model burns under at twice the
// time. Exact names only: the bare flux1-schnell.safetensors linked into
// models/checkpoints has no encoders and must stay unknown here, so
// pictureCheckpoints keeps leaving it out.
function fluxCheckpoint(dev: boolean): ComfyModel {
  const variant = dev ? "dev" : "schnell";
  const file = `flux1-${variant}-fp8.safetensors`;
  return {
    id: `flux1_${variant}_checkpoint`,
    label: `FLUX.1 ${variant}, one file`,
    family: "FLUX.1",
    maker: "Black Forest Labs",
    license: dev ? "FLUX.1 [dev] Non-Commercial License" : "Apache-2.0",
    released: "2024-08",
    blurb: dev
      ? "FLUX.1 dev with its encoders and VAE in one 17 GB checkpoint, 20 steps; non-commercial weights."
      : "FLUX.1 schnell with its encoders and VAE in one 17 GB checkpoint, 4 steps.",
    files: {
      ckpt: checkpointFile(
        [file],
        new RegExp(`^flux1-${variant}-fp8\\.safetensors$`, "i"),
        `${HF}/Comfy-Org/flux1-${variant}/resolve/main/${file}`,
        dev ? 17.25 : 17.24,
        `the FLUX.1 ${variant} one-file checkpoint`,
      ),
    },
    graph: {
      load: { checkpoint: "ckpt" },
      negative: "zero",
      ...(dev ? { guidance: 3.5 } : {}),
      latent: "EmptySD3LatentImage",
      sampler: { kind: "ksampler", steps: dev ? 20 : 4, cfg: 1, sampler: "euler", scheduler: "simple" },
    },
  };
}

const LUMINA_PREFIX = "You are an assistant designed to generate high quality anime images based on textual prompts. <Prompt Start> ";

export const MORE_MODELS: readonly ComfyModel[] = [
  {
    id: "sd35_large",
    label: "Stable Diffusion 3.5 Large",
    family: "Stable Diffusion",
    maker: "Stability AI",
    license: "Stability AI Community License",
    released: "2024-10",
    blurb: "8B in one checkpoint with its three encoders, 20 steps with a real negative.",
    files: {
      // Stability's own sd3.5_large.safetensors is the diffusion model
      // alone (Comfy-Org's workflow for it loads the three text encoders
      // beside it), which CheckpointLoaderSimple cannot paint with, so it is
      // not this file; curate.ts leaves it off the checkpoints.
      ckpt: checkpointFile(
        ["sd3.5_large_fp8_scaled.safetensors"],
        /sd[-_ ]?3\.?5[-_ ]?large(?![-_ ]?turbo|\.(safetensors|sft)$)/i,
        `${HF}/Comfy-Org/stable-diffusion-3.5-fp8/resolve/main/sd3.5_large_fp8_scaled.safetensors`,
        14.93,
        "the SD 3.5 Large checkpoint",
      ),
    },
    graph: {
      load: { checkpoint: "ckpt" },
      negative: "text",
      latent: "EmptySD3LatentImage",
      sampler: { kind: "ksampler", steps: 20, cfg: 4, sampler: "euler", scheduler: "sgm_uniform" },
    },
  },
  {
    id: "sd35_medium",
    label: "Stable Diffusion 3.5 Medium",
    family: "Stable Diffusion",
    maker: "Stability AI",
    license: "Stability AI Community License",
    released: "2024-10",
    blurb: "2.5B in one checkpoint: small enough for an 8 GB card.",
    files: {
      ckpt: checkpointFile(
        ["sd3.5_medium_incl_clips_t5xxlfp8scaled.safetensors"],
        /sd[-_ ]?3\.?5[-_ ]?medium(?!\.(safetensors|sft)$)/i,
        `${HF}/Comfy-Org/stable-diffusion-3.5-fp8/resolve/main/sd3.5_medium_incl_clips_t5xxlfp8scaled.safetensors`,
        11.64,
        "the SD 3.5 Medium checkpoint",
      ),
    },
    graph: {
      load: { checkpoint: "ckpt" },
      negative: "text",
      latent: "EmptySD3LatentImage",
      sampler: { kind: "ksampler", steps: 28, cfg: 4.5, sampler: "euler", scheduler: "sgm_uniform" },
    },
  },
  {
    // Pony fine-tunes want clip skip 2 and the score tags first. Listed ahead
    // of SDXL, whose name rule would also take them.
    id: "pony_xl",
    label: "Pony Diffusion XL",
    family: "Stable Diffusion XL",
    maker: "PurpleSmartAI",
    license: "Fair AI Public License 1.0-SD",
    released: "2024-01",
    blurb: "The SDXL fine-tune for stylised characters; Open Game Master adds its score tags.",
    files: {
      ckpt: checkpointFile(
        ["ponyDiffusionV6XL_v6StartWithThisOne.safetensors"],
        /pony/i,
        "https://civitai.com/models/257749",
        6.94,
        "a Pony Diffusion XL checkpoint",
      ),
    },
    graph: {
      load: { checkpoint: "ckpt" },
      clipPatches: [{ node: "CLIPSetLastLayer", inputs: { stop_at_clip_layer: -2 } }],
      prefix: "score_9, score_8_up, score_7_up, ",
      negative: "text",
      latent: "EmptyLatentImage",
      sampler: { kind: "ksampler", steps: 25, cfg: 7, sampler: "euler_ancestral", scheduler: "normal" },
    },
  },
  {
    // SDXL distilled to a few steps (Lightning, Hyper, Turbo). At full SDXL's
    // 25 steps and CFG 6 one comes out overcooked, burnt contrast and crunchy
    // detail, in twice the time (issue 1411); these are the settings its
    // fine-tunes ask for, and CFG 2 still weighs a table's negatives. An LCM
    // one wants its own sampler (curate.ts, checkpointSettings).
    id: "sdxl_lightning",
    label: "SDXL Lightning",
    family: "Stable Diffusion XL",
    maker: "ByteDance, Lykon and fine-tuners",
    license: "CreativeML Open RAIL++-M",
    released: "2024-02",
    blurb: "Any SDXL checkpoint distilled to a few steps (Lightning, Hyper, Turbo), DreamShaper XL Lightning included. 5 steps.",
    files: {
      ckpt: checkpointFile(
        ["DreamShaperXL_Lightning.safetensors"],
        /^(?!.*(refiner|sd[-_ ]?3|pony|lcm))(?=.*(?<!x)xl)(?=.*(lightning|hyper(?![-_ ]?real)|turbo))/i,
        `${HF}/Lykon/dreamshaper-xl-lightning/resolve/main/DreamShaperXL_Lightning.safetensors`,
        6.94,
        "an SDXL Lightning, Hyper or Turbo checkpoint",
      ),
    },
    graph: {
      load: { checkpoint: "ckpt" },
      negative: "text",
      latent: "EmptyLatentImage",
      sampler: { kind: "ksampler", steps: 5, cfg: 2, sampler: "dpmpp_sde", scheduler: "karras" },
    },
  },
  {
    // Any other checkpoint named like an SDXL model (sd_xl, SDXL, ...XL...)
    // runs with SDXL's settings, CyberRealistic XL among them.
    id: "sdxl",
    label: "Stable Diffusion XL",
    family: "Stable Diffusion XL",
    maker: "Stability AI and fine-tuners",
    license: "CreativeML Open RAIL++-M",
    released: "2023-07",
    blurb: "Any SDXL checkpoint, CyberRealistic XL included. 7 GB, 25 steps.",
    files: {
      ckpt: checkpointFile(
        ["CyberRealisticXLPlay_V6.0.safetensors", "sd_xl_base_1.0.safetensors"],
        /^(?!.*(refiner|sd[-_ ]?3|pony|lightning|hyper(?![-_ ]?real)|turbo|lcm)).*(?<!x)xl/i,
        `${HF}/stabilityai/stable-diffusion-xl-base-1.0/resolve/main/sd_xl_base_1.0.safetensors`,
        6.94,
        "an SDXL checkpoint",
      ),
    },
    graph: {
      load: { checkpoint: "ckpt" },
      negative: "text",
      latent: "EmptyLatentImage",
      sampler: { kind: "ksampler", steps: 25, cfg: 6, sampler: "dpmpp_2m", scheduler: "karras" },
    },
  },
  fluxCheckpoint(false),
  fluxCheckpoint(true),
  {
    id: "hunyuan_image_21",
    label: "HunyuanImage 2.1 Distilled",
    family: "HunyuanImage",
    maker: "Tencent",
    license: "Tencent Hunyuan Community License",
    released: "2025-09",
    blurb: "17B made for 2K pictures, distilled to 8 steps.",
    files: {
      unet: diffusionFile(
        ["hunyuanimage2.1_distilled_fp8_e4m3fn.safetensors", "hunyuanimage2.1_distilled_bf16.safetensors"],
        /hunyuan[-_ ]?image[-_ ]?2\.1[-_ ]?distilled/i,
        `${HF}/Comfy-Org/HunyuanImage_2.1_ComfyUI/resolve/main/split_files/diffusion_models/hunyuanimage2.1_distilled_fp8_e4m3fn.safetensors`,
        17.45,
        "the HunyuanImage 2.1 distilled model",
      ),
      clip: QWEN25_VL_7B,
      byt5: BYT5_GLYPH,
      vae: vaeFile(
        ["hunyuan_image_2.1_vae_fp16.safetensors"],
        /hunyuan[-_ ]?image[-_ ]?2\.1[-_ ]?vae/i,
        `${HF}/Comfy-Org/HunyuanImage_2.1_ComfyUI/resolve/main/split_files/vae/hunyuan_image_2.1_vae_fp16.safetensors`,
        0.81,
        "the HunyuanImage 2.1 VAE",
      ),
    },
    graph: {
      load: { unet: "unet", clip: { node: "DualCLIPLoader", type: "hunyuan_image", slots: ["clip", "byt5"] }, vae: "vae" },
      modelPatches: [{ node: "ModelSamplingSD3", inputs: { shift: 4 } }],
      negative: "zero",
      latent: "EmptyHunyuanImageLatent",
      sampler: { kind: "ksampler", steps: 8, cfg: 1, sampler: "euler", scheduler: "simple" },
      multiple: 32,
    },
  },
  ernie(true),
  ernie(false),
  {
    id: "longcat_image",
    label: "LongCat-Image",
    family: "LongCat",
    maker: "Meituan",
    license: "Apache-2.0",
    released: "2025-12",
    blurb: "6B on a Qwen 2.5 VL encoder, 20 steps with a real negative.",
    files: {
      unet: diffusionFile(
        ["longcat_image_bf16.safetensors"],
        /longcat[-_ ]?image(?!.*edit)/i,
        `${HF}/Comfy-Org/LongCat-Image/resolve/main/split_files/diffusion_models/longcat_image_bf16.safetensors`,
        12.54,
        "the LongCat-Image model",
      ),
      clip: QWEN25_VL_7B,
      vae: AE,
    },
    graph: {
      load: { unet: "unet", clip: { node: "CLIPLoader", type: "longcat_image", slots: ["clip"] }, vae: "vae" },
      modelPatches: [{ node: "CFGNorm", inputs: { strength: 1 } }],
      negative: "text",
      guidance: 4,
      guidanceOnNegative: true,
      latent: "EmptySD3LatentImage",
      sampler: { kind: "ksampler", steps: 20, cfg: 4, sampler: "euler", scheduler: "simple" },
    },
  },
  {
    id: "ovis_image",
    label: "Ovis-Image",
    family: "Ovis",
    maker: "Alibaba AIDC",
    license: "Apache-2.0",
    released: "2025-12",
    blurb: "7B tuned for text in pictures, 20 steps with a real negative.",
    files: {
      unet: diffusionFile(
        ["ovis_image_bf16.safetensors"],
        /ovis[-_ ]?image/i,
        `${HF}/Comfy-Org/Ovis-Image/resolve/main/split_files/diffusion_models/ovis_image_bf16.safetensors`,
        14.74,
        "the Ovis-Image model",
      ),
      clip: textEncoder(
        ["ovis_2.5.safetensors"],
        /ovis[-_ ]?2\.5/i,
        `${HF}/Comfy-Org/Ovis-Image/resolve/main/split_files/text_encoders/ovis_2.5.safetensors`,
        5.14,
        "the Ovis 2.5 text encoder",
      ),
      vae: AE,
    },
    graph: {
      load: { unet: "unet", clip: { node: "CLIPLoader", type: "ovis", slots: ["clip"] }, vae: "vae" },
      modelPatches: [{ node: "ModelSamplingAuraFlow", inputs: { shift: 3 } }],
      negative: "text",
      latent: "EmptySD3LatentImage",
      sampler: { kind: "ksampler", steps: 20, cfg: 5, sampler: "euler", scheduler: "simple" },
    },
  },
  lens(true),
  lens(false),
  {
    id: "boogu_turbo",
    label: "Boogu Image Turbo",
    family: "Boogu",
    maker: "Boogu",
    license: "Apache-2.0",
    released: "2026-06",
    blurb: "4 steps on a Qwen 3 VL 8B encoder.",
    files: {
      unet: diffusionFile(
        ["boogu_image_turbo_fp8_scaled.safetensors"],
        /boogu.*turbo/i,
        `${HF}/Comfy-Org/Boogu-Image/resolve/main/diffusion_models/boogu_image_turbo_fp8_scaled.safetensors`,
        10.31,
        "the Boogu Image Turbo model",
      ),
      clip: QWEN3VL_8B,
      vae: AE,
    },
    graph: {
      load: { unet: "unet", clip: { node: "CLIPLoader", type: "boogu", slots: ["clip"] }, vae: "vae" },
      negative: "zero",
      latent: "EmptyLatentImage",
      sampler: { kind: "ksampler", steps: 4, cfg: 1, sampler: "lcm", scheduler: "sgm_uniform" },
    },
  },
  mageFlow(true),
  mageFlow(false),
  {
    id: "capybara",
    label: "Capybara",
    family: "HunyuanVideo",
    maker: "Tencent Hunyuan community",
    license: "Tencent Hunyuan Community License",
    released: "2026-02",
    blurb: "A picture model built on HunyuanVideo 1.5, 20 steps with a real negative.",
    files: {
      unet: diffusionFile(
        ["capybara_v0.1.safetensors"],
        /capybara/i,
        `${HF}/Comfy-Org/HunyuanVideo_1.5_repackaged/resolve/main/split_files/diffusion_models/capybara_v0.1.safetensors`,
        16.65,
        "the Capybara model",
      ),
      clip: QWEN25_VL_7B,
      byt5: BYT5_GLYPH,
      vae: vaeFile(
        ["hunyuanvideo15_vae_fp16.safetensors"],
        /hunyuan[-_ ]?video[-_ ]?1\.?5.*vae/i,
        `${HF}/Comfy-Org/HunyuanVideo_1.5_repackaged/resolve/main/split_files/vae/hunyuanvideo15_vae_fp16.safetensors`,
        2.52,
        "the HunyuanVideo 1.5 VAE",
      ),
    },
    graph: {
      load: { unet: "unet", clip: { node: "DualCLIPLoader", type: "hunyuan_video_15", slots: ["clip", "byt5"] }, vae: "vae" },
      modelPatches: [{ node: "ModelSamplingSD3", inputs: { shift: 7 } }],
      negative: "text",
      latent: "EmptyHunyuanVideo15Latent",
      sampler: { kind: "advanced", guider: { node: "CFGGuider", cfg: 6 }, sampler: "euler", sigmas: { node: "BasicScheduler", scheduler: "simple", steps: 20 } },
    },
  },
  {
    id: "ideogram4",
    label: "Ideogram 4",
    family: "Ideogram",
    maker: "Ideogram",
    license: "Ideogram Non-Commercial Model Agreement",
    released: "2026-06",
    blurb: "Ideogram's open weights: two models, design and typography first, 20 steps.",
    files: {
      unet: diffusionFile(
        ["ideogram4_int8_convrot.safetensors", "ideogram4_fp8_scaled.safetensors"],
        /^ideogram[-_ ]?4(?!.*uncond)/i,
        `${HF}/Comfy-Org/Ideogram-4/resolve/main/diffusion_models/ideogram4_int8_convrot.safetensors`,
        9.58,
        "the Ideogram 4 model",
      ),
      uncond: diffusionFile(
        ["ideogram4_unconditional_int8_convrot.safetensors", "ideogram4_unconditional_fp8_scaled.safetensors"],
        /ideogram[-_ ]?4.*uncond/i,
        `${HF}/Comfy-Org/Ideogram-4/resolve/main/diffusion_models/ideogram4_unconditional_int8_convrot.safetensors`,
        9.58,
        "the Ideogram 4 unconditional model",
      ),
      clip: QWEN3VL_8B,
      vae: FLUX2_VAE,
    },
    graph: {
      load: { unet: "unet", clip: { node: "CLIPLoader", type: "ideogram4", slots: ["clip"] }, vae: "vae" },
      modelPatches: [{ node: "CFGOverride", inputs: { cfg: 3, start_percent: 0.7, end_percent: 1 } }],
      promptFormat: "ideogram4-json",
      negative: "zero",
      latent: "EmptyFlux2LatentImage",
      sampler: {
        kind: "advanced",
        guider: { node: "DualModelGuider", cfg: 7, negativeUnet: "uncond" },
        sampler: "euler",
        sigmas: { node: "Ideogram4Scheduler", steps: 20, mu: 0, std: 1.75 },
      },
      multiple: 16,
    },
  },
  {
    id: "ming_image",
    label: "Ming-Image 0.1 Design",
    family: "Ming",
    maker: "Ant Group inclusionAI",
    license: "MIT",
    released: "2026-09",
    blurb: "A layout and graphic-design model on a Ling mini encoder, 12 steps.",
    files: {
      unet: diffusionFile(
        ["ming_image_0.1_design_int8_convrot.safetensors"],
        /ming[-_ ]?image(?!.*vae)/i,
        `${HF}/Comfy-Org/Ming-Image/resolve/main/diffusion_models/ming_image_0.1_design_int8_convrot.safetensors`,
        6.18,
        "the Ming-Image model",
      ),
      clip: textEncoder(
        ["ming_image_0.1_ling_mini_2.0_int8_convrot.safetensors"],
        /ling[-_ ]?mini/i,
        `${HF}/Comfy-Org/Ming-Image/resolve/main/text_encoders/ming_image_0.1_ling_mini_2.0_int8_convrot.safetensors`,
        19.51,
        "the Ling mini 2.0 text encoder",
      ),
      vae: vaeFile(
        ["ming_image_vae_bf16.safetensors"],
        /ming[-_ ]?image.*vae/i,
        `${HF}/Comfy-Org/Ming-Image/resolve/main/vae/ming_image_vae_bf16.safetensors`,
        0.25,
        "the Ming-Image VAE",
      ),
    },
    graph: {
      load: { unet: "unet", clip: { node: "CLIPLoader", type: "qwen_image", slots: ["clip"] }, vae: "vae" },
      modelPatches: [{ node: "ModelSamplingFlux", inputs: { max_shift: 1.15, base_shift: 0.5, width: "$width", height: "$height" } }],
      negative: "zero",
      latent: "EmptyLatentImage",
      sampler: { kind: "advanced", guider: { node: "BasicGuider" }, sampler: "euler", sigmas: { node: "BasicScheduler", scheduler: "simple", steps: 12 } },
    },
  },
  {
    // ComfyUI samples it at its official shift of 5 by itself, so the graph
    // sets none. The template's prompt enhancer is left out like the rest of
    // the catalog's: the storyteller already writes the prompt.
    id: "moss_image",
    label: "MOSS-Image",
    family: "MOSS-Image",
    maker: "OpenMOSS",
    license: "Apache-2.0",
    released: "2026-10",
    blurb: "A light 5B model that follows long prompts, 25 steps with a real negative. Needs ComfyUI 0.42 or newer.",
    files: {
      unet: diffusionFile(
        ["moss_image_sft_int8_convrot.safetensors", "moss_image_sft_bf16.safetensors", "moss_image_base_int8_convrot.safetensors", "moss_image_base_bf16.safetensors"],
        // Not the few-step distillations, which these 25 steps would burn,
        // nor the LoRAs and adapters some keep beside the model.
        /moss[-_ ]?image(?!.*(lora|edit|control|dmd|turbo|lightning|step))/i,
        `${HF}/Comfy-Org/MOSS-Image/resolve/main/diffusion_models/moss_image_sft_int8_convrot.safetensors`,
        5.41,
        "the MOSS-Image model",
      ),
      clip: QWEN35_9B,
      vae: FLUX2_VAE,
    },
    graph: {
      load: { unet: "unet", clip: { node: "CLIPLoader", type: "moss_image", slots: ["clip"] }, vae: "vae" },
      negative: "text",
      latent: "EmptyFlux2LatentImage",
      sampler: { kind: "ksampler", steps: 25, cfg: 2.5, sampler: "er_sde", scheduler: "simple" },
      multiple: 16,
    },
  },
  {
    id: "kandinsky5_lite",
    label: "Kandinsky 5.0 Image Lite",
    family: "Kandinsky",
    maker: "Kandinsky Lab (Sber AI)",
    license: "MIT",
    released: "2025-11",
    blurb: "6B on Qwen 2.5 VL plus CLIP-L, 50 steps with a real negative.",
    files: {
      unet: diffusionFile(
        ["kandinsky5lite_t2i.safetensors"],
        /kandinsky[-_ ]?5.*t2i/i,
        "https://huggingface.co/kandinskylab/Kandinsky-5.0-T2I-Lite/resolve/main/model/kandinsky5lite_t2i.safetensors",
        12.04,
        "the Kandinsky 5.0 Image Lite model",
      ),
      clip: QWEN25_VL_7B,
      clip_l: CLIP_L,
      vae: AE,
    },
    graph: {
      load: { unet: "unet", clip: { node: "DualCLIPLoader", type: "kandinsky5_image", slots: ["clip", "clip_l"] }, vae: "vae" },
      modelPatches: [{ node: "ModelSamplingSD3", inputs: { shift: 3 } }],
      negative: "text",
      latent: "EmptyLatentImage",
      sampler: { kind: "ksampler", steps: 50, cfg: 3.5, sampler: "euler", scheduler: "simple" },
    },
  },
  {
    id: "omnigen2",
    label: "OmniGen2",
    family: "OmniGen",
    maker: "VectorSpaceLab (BAAI)",
    license: "Apache-2.0",
    released: "2025-06",
    blurb: "A 4B generalist on a Qwen 2.5 VL 3B encoder, 20 steps with a real negative.",
    files: {
      unet: diffusionFile(
        ["omnigen2_fp16.safetensors"],
        /omnigen[-_ ]?2/i,
        `${HF}/Comfy-Org/Omnigen2_ComfyUI_repackaged/resolve/main/split_files/diffusion_models/omnigen2_fp16.safetensors`,
        7.93,
        "the OmniGen2 model",
      ),
      clip: textEncoder(
        ["qwen_2.5_vl_fp16.safetensors"],
        /qwen[-_ ]?2\.5[-_ ]?vl[-_ ]?(3b|fp16)/i,
        `${HF}/Comfy-Org/Omnigen2_ComfyUI_repackaged/resolve/main/split_files/text_encoders/qwen_2.5_vl_fp16.safetensors`,
        7.51,
        "the Qwen 2.5 VL 3B text encoder",
      ),
      vae: AE,
    },
    graph: {
      load: { unet: "unet", clip: { node: "CLIPLoader", type: "omnigen2", slots: ["clip"] }, vae: "vae" },
      negative: "text",
      latent: "EmptySD3LatentImage",
      sampler: {
        kind: "advanced",
        guider: { node: "DualCFGGuider", cfgConds: 5, cfgCond2Negative: 2 },
        sampler: "euler",
        sigmas: { node: "BasicScheduler", scheduler: "simple", steps: 20 },
      },
    },
  },
  {
    id: "pixeldit",
    label: "PixelDiT 1.3B",
    family: "PixelDiT",
    maker: "NVIDIA",
    license: "NVIDIA Source Code License (non-commercial)",
    released: "2026-04",
    blurb: "A small pixel-space model with no VAE, 30 steps with a real negative.",
    files: {
      unet: diffusionFile(
        ["pixeldit_1300m_1024px_bf16.safetensors"],
        /pixeldit/i,
        `${HF}/Comfy-Org/PixelDiT/resolve/main/diffusion_models/pixeldit_1300m_1024px_bf16.safetensors`,
        2.6,
        "the PixelDiT model",
      ),
      clip: textEncoder(
        ["gemma_2_2b_it_elm_bf16.safetensors"],
        /gemma[-_ ]?2[-_ ]?2b/i,
        `${HF}/Comfy-Org/PixelDiT/resolve/main/text_encoders/gemma_2_2b_it_elm_bf16.safetensors`,
        5.23,
        "the Gemma 2 2B text encoder",
      ),
    },
    graph: {
      load: { unet: "unet", clip: { node: "CLIPLoader", type: "pixeldit", slots: ["clip"] }, vae: "pixel_space" },
      negative: "text",
      latent: "EmptyChromaRadianceLatentImage",
      sampler: { kind: "ksampler", steps: 30, cfg: 4, sampler: "er_sde", scheduler: "simple" },
    },
  },
  {
    id: "hidream_o1_dev",
    label: "HiDream-O1 Dev",
    family: "HiDream",
    maker: "HiDream.ai",
    license: "MIT",
    released: "2026-05",
    blurb: "HiDream's 2026 pixel model in one checkpoint, 28 steps, made for 2K.",
    files: {
      ckpt: checkpointFile(
        ["hidream_o1_image_dev_fp8_scaled.safetensors"],
        /hidream[-_ ]?o1.*dev/i,
        `${HF}/Comfy-Org/HiDream-O1-Image/resolve/main/checkpoints/hidream_o1_image_dev_fp8_scaled.safetensors`,
        8.07,
        "the HiDream-O1 Dev checkpoint",
      ),
    },
    graph: {
      load: { checkpoint: "ckpt" },
      modelPatches: [{ node: "ModelNoiseScale", inputs: { noise_scale: 7.6 } }],
      negative: "text",
      latent: "EmptyHiDreamO1LatentImage",
      sampler: {
        kind: "custom",
        cfg: 1,
        sampler: { node: "SamplerLCM", inputs: { s_noise: 1, s_noise_end: 1, noise_clip_std: 2.5 } },
        sigmas: { node: "BasicScheduler", scheduler: "normal", steps: 28 },
      },
      multiple: 32,
    },
  },
  {
    id: "netayume_lumina",
    label: "NetaYume Lumina",
    family: "Lumina",
    maker: "duongve, Neta.art",
    license: "Apache-2.0",
    released: "2025-08",
    blurb: "Anime on Lumina Image 2.0, one checkpoint, 30 steps.",
    style: "anime",
    files: {
      ckpt: checkpointFile(
        ["NetaYumev35_pretrained_all_in_one.safetensors"],
        /neta[-_ ]?yume|neta[-_ ]?lumina/i,
        `${HF}/duongve/NetaYume-Lumina-Image-2.0/resolve/main/NetaYumev35_pretrained_all_in_one.safetensors`,
        10.62,
        "the NetaYume Lumina checkpoint",
      ),
    },
    graph: {
      load: { checkpoint: "ckpt" },
      modelPatches: [{ node: "ModelSamplingAuraFlow", inputs: { shift: 4 } }],
      prefix: LUMINA_PREFIX,
      negative: "text",
      latent: "EmptySD3LatentImage",
      sampler: { kind: "ksampler", steps: 30, cfg: 4, sampler: "res_multistep", scheduler: "simple" },
    },
  },
  {
    id: "anima",
    label: "Anima",
    family: "Anima",
    maker: "circlestone labs",
    license: "circlestone-labs Non-Commercial License",
    released: "2026-05",
    blurb: "A 2B anime model on Cosmos Predict2, 30 steps with a real negative.",
    style: "anime",
    files: {
      unet: diffusionFile(
        ["anima-base-v1.0.safetensors"],
        /^anima(?:[-_ ]?\d+(?:\.\d+)?b)?[-_ ]?(?:base|preview|v\d)/i,
        `${HF}/circlestone-labs/Anima/resolve/main/split_files/diffusion_models/anima-base-v1.0.safetensors`,
        4.18,
        "the Anima model",
      ),
      clip: textEncoder(
        ["qwen_3_06b_base.safetensors"],
        /qwen[-_ ]?3[-_ ]?0\.?6b/i,
        `${HF}/circlestone-labs/Anima/resolve/main/split_files/text_encoders/qwen_3_06b_base.safetensors`,
        1.19,
        "the Qwen 3 0.6B text encoder",
      ),
      vae: QWEN_IMAGE_VAE,
    },
    graph: {
      load: { unet: "unet", clip: { node: "CLIPLoader", type: "stable_diffusion", slots: ["clip"] }, vae: "vae" },
      negative: "text",
      latent: "EmptyLatentImage",
      sampler: { kind: "ksampler", steps: 30, cfg: 4, sampler: "euler", scheduler: "simple" },
    },
  },
  {
    id: "newbie",
    label: "NewBie Image Exp0.1",
    family: "NewBie",
    maker: "NewBie-AI",
    license: "NewBie Non-Commercial License",
    released: "2025-12",
    blurb: "A 3.5B anime model on Gemma 3 4B and Jina CLIP, 20 steps.",
    style: "anime",
    files: {
      unet: diffusionFile(
        ["NewBie-Image-Exp0.1-bf16.safetensors"],
        /newbie[-_ ]?image/i,
        `${HF}/Comfy-Org/NewBie-image-Exp0.1_repackaged/resolve/main/split_files/diffusion_models/NewBie-Image-Exp0.1-bf16.safetensors`,
        6.97,
        "the NewBie Image model",
      ),
      gemma: textEncoder(
        ["gemma_3_4b_it_bf16.safetensors"],
        /gemma[-_ ]?3[-_ ]?4b/i,
        `${HF}/Comfy-Org/NewBie-image-Exp0.1_repackaged/resolve/main/split_files/text_encoders/gemma_3_4b_it_bf16.safetensors`,
        7.77,
        "the Gemma 3 4B text encoder",
      ),
      jina: textEncoder(
        ["jina_clip_v2_bf16.safetensors"],
        /jina[-_ ]?clip/i,
        `${HF}/Comfy-Org/NewBie-image-Exp0.1_repackaged/resolve/main/split_files/text_encoders/jina_clip_v2_bf16.safetensors`,
        1.12,
        "the Jina CLIP v2 text encoder",
      ),
      vae: AE,
    },
    graph: {
      load: { unet: "unet", clip: { node: "DualCLIPLoader", type: "newbie", slots: ["gemma", "jina"] }, vae: "vae" },
      modelPatches: [{ node: "ModelSamplingAuraFlow", inputs: { shift: 6 } }],
      negative: "text",
      latent: "EmptySD3LatentImage",
      sampler: { kind: "ksampler", steps: 20, cfg: 5.5, sampler: "res_multistep", scheduler: "simple" },
    },
  },
];
