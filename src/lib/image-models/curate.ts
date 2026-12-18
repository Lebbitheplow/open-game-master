import { ANY_CHECKPOINT, COMFY_MODELS } from "./catalog.ts";
import type { ComfyFile, ComfyFolder, ComfyModel, ModelFiles } from "./types.ts";

// Which catalog models a ComfyUI can run, which ones its hardware was seen
// running (verified.json), and in what order to offer them. Pure, so the
// tests drive it without a ComfyUI.

// Each loader's file list, as ComfyUI declares it (readComfyFiles).
export type ComfyLists = Partial<Record<ComfyFolder, readonly string[]>>;

const fileName = (name: string) => name.split(/[\\/]/).pop() ?? name;

// The file a ComfyUI has for one catalog slot: an official name first, in
// the catalog's order of preference, then any other precision or rename of
// the same weights, first in ComfyUI's list, a release before a preview:
// ComfyUI lists names alphabetically, so "Anima-2.9B-preview-v1" comes
// before the "Anima-2.9B-v1.1" that replaced it.
export function pickFile(file: ComfyFile, names: readonly string[]): string {
  for (const wanted of file.names) {
    const hit = names.find((name) => fileName(name).toLowerCase() === wanted.toLowerCase());
    if (hit) return hit;
  }
  const family = file.family ? names.filter((name) => file.family!.test(fileName(name))) : [];
  return family.find((name) => !PREVIEW.test(fileName(name))) ?? family[0] ?? "";
}

const PREVIEW = /(^|[-_ .])(preview|beta|alpha)\d*([-_ .]|$)/i;

export function pickModelFiles(model: ComfyModel, lists: ComfyLists): ModelFiles {
  return Object.fromEntries(
    Object.entries(model.files).map(([slot, file]) => [slot, pickFile(file, lists[file.folder] ?? [])]),
  );
}

export function missingFiles(model: ComfyModel, files: ModelFiles): ComfyFile[] {
  return Object.entries(model.files)
    .filter(([slot]) => !files[slot])
    .map(([, file]) => file);
}

// What a ComfyUI still needs before it can paint with a model, worded for
// the admin; empty once every file is there.
export function modelMissing(model: ComfyModel, files: ModelFiles): string[] {
  return missingFiles(model, files).map((file) => file.what);
}

// Checkpoints that are not picture models: video and audio models,
// upscalers and refiners all sit in models/checkpoints too, and a picture
// asked of one fails in ComfyUI.
const NOT_A_PICTURE =
  /(ltx|ltxv|upscaler|refiner|svd|stable[-_ ]?video|hunyuan[-_ ]?video|wan[-_ ]?2|mochi|cosmos.*(video|2b|14b)|stable[-_ ]?audio|ace[-_ ]?step|vace)/i;

// Stability's own SD 3.5 files hold the diffusion model alone: Comfy-Org's
// workflow for them loads the three text encoders beside it, and
// CheckpointLoaderSimple paints nothing with one ("clip input is invalid:
// None"). The one-file versions the catalog lists carry their encoders.
const NO_TEXT_ENCODER = /^sd[-_ ]?3\.?5[-_ ]?(large([-_ ]?turbo)?|medium)\.(safetensors|sft)$/i;

export function isPictureCheckpoint(name: string): boolean {
  const file = fileName(name);
  return !NOT_A_PICTURE.test(file) && !NO_TEXT_ENCODER.test(file);
}

// Whether the catalog knows a file as a bare diffusion model: weights with
// no text encoder or VAE, which CheckpointLoaderSimple cannot load.
function isCatalogDiffusionModel(name: string): boolean {
  return COMFY_MODELS.some((model) => Object.values(model.files).some((file) => file.folder === "diffusion_models" && pickFile(file, [name])));
}

// The checkpoints a ComfyUI can paint a picture with, in its own order. One
// also listed as a diffusion model is a bare model linked into
// models/checkpoints and is left out, unless the catalog knows it as a
// checkpoint. When more than one checkpoint is listed there too, ComfyUI's
// diffusion_models folder also reads models/checkpoints (extra_model_paths.yaml,
// or one shared model folder), and leaving them out emptied the picker on a
// ComfyUI with ten SDXL checkpoints; there only the files the catalog knows
// as bare models are left out. One file in both lists is still the linked
// bare model it always was: offered as a checkpoint, CheckpointLoaderSimple
// fails on it for want of a text encoder and VAE.
export function pictureCheckpoints(lists: ComfyLists): string[] {
  const checkpoints = (lists.checkpoints ?? []).filter(isPictureCheckpoint);
  const bare = new Set((lists.diffusion_models ?? []).map(fileName));
  const shared = checkpoints.filter((name) => bare.has(fileName(name))).length > 1;
  return checkpoints.filter(
    (name) => !bare.has(fileName(name)) || checkpointModel(name) !== null || (shared && !isCatalogDiffusionModel(name)),
  );
}

// The catalog model a checkpoint file is, for its settings: SD 3.5 wants
// other steps and sampler than SDXL. Null = an unknown checkpoint.
export function checkpointModel(checkpoint: string): ComfyModel | null {
  if (!checkpoint) return null;
  for (const model of COMFY_MODELS) {
    if ("checkpoint" in model.graph.load && pickFile(model.files[model.graph.load.checkpoint], [checkpoint])) {
      return model;
    }
  }
  return null;
}

// A checkpoint distilled to a few steps that the catalog does not know (an
// SD 1.5 Lightning or Hyper, any LCM, SDXL's included) says so in its name.
// At the generic 25 steps and CFG 6 it burns, at several times the time
// (issue 1411). An LCM one wants the LCM sampler, which on one measured
// cleaner than the Lightning settings; the rest take SDXL Lightning's.
const LCM = /lcm/i;
const FEW_STEPS = /lightning|hyper(?![-_ ]?real)|turbo/i;

const genericCheckpoint = (label: string, sampler: ComfyModel["graph"]["sampler"]): ComfyModel => ({
  ...ANY_CHECKPOINT,
  label,
  blurb: `Any ${label}.`,
  graph: { ...ANY_CHECKPOINT.graph, sampler },
});

const ANY_LCM_CHECKPOINT = genericCheckpoint("LCM checkpoint", { kind: "ksampler", steps: 6, cfg: 1.5, sampler: "lcm", scheduler: "sgm_uniform" });
const ANY_FEW_STEP_CHECKPOINT = genericCheckpoint(
  "Lightning, Hyper or Turbo checkpoint",
  COMFY_MODELS.find((model) => model.id === "sdxl_lightning")!.graph.sampler,
);

// What a checkpoint paints with: the catalog's settings for it, else the
// few-step ones its name asks for, else the generic ones.
export function checkpointSettings(checkpoint: string): ComfyModel {
  const known = checkpointModel(checkpoint);
  if (known) return known;
  const name = fileName(checkpoint);
  if (LCM.test(name)) return ANY_LCM_CHECKPOINT;
  if (FEW_STEPS.test(name)) return ANY_FEW_STEP_CHECKPOINT;
  return ANY_CHECKPOINT;
}

// Hardware a measurement was taken on. A row in verified.json names one of
// these; the picker shows a model's row for the hardware it is talking to.
export type HardwareProfile = { id: string; label: string; match: RegExp };

export const HARDWARE_PROFILES: readonly HardwareProfile[] = [
  {
    id: "strix-halo",
    label: "AMD Strix Halo",
    match: /Radeon(\s*\(TM\))?\s*80[4-6]0S|gfx1151|Ryzen\s*AI\s*Max/i,
  },
];

// What ComfyUI's GET /system_stats says about the machine it runs on.
export type ComfyDevice = {
  name: string;
  // Memory the GPU can use: its VRAM, or on a unified-memory machine the
  // share of system memory the driver lets it map.
  memoryGb: number;
  ramGb: number;
  torch: string;
  comfyui: string;
};

const gb = (bytes: unknown) => (typeof bytes === "number" && bytes > 0 ? Math.round((bytes / 1024 ** 3) * 10) / 10 : 0);

export function readComfyDevice(json: unknown): ComfyDevice | null {
  const stats = json as {
    system?: { ram_total?: unknown; pytorch_version?: unknown; comfyui_version?: unknown };
    devices?: Array<{ name?: unknown; vram_total?: unknown }>;
  } | null;
  const device = stats?.devices?.[0];
  if (!device || typeof device.name !== "string") return null;
  return {
    // "cuda:0 AMD Radeon 8060S Graphics : native"
    name: device.name.replace(/^\w+:\d+\s+/, "").replace(/\s*:\s*\w+$/, "").trim(),
    memoryGb: gb(device.vram_total),
    ramGb: gb(stats?.system?.ram_total),
    torch: typeof stats?.system?.pytorch_version === "string" ? stats.system.pytorch_version : "",
    comfyui: typeof stats?.system?.comfyui_version === "string" ? stats.system.comfyui_version : "",
  };
}

export function hardwareProfile(device: Pick<ComfyDevice, "name"> | null): HardwareProfile | null {
  return (device && HARDWARE_PROFILES.find((profile) => profile.match.test(device.name))) || null;
}

// One measurement: a catalog model on one kind of hardware
// (scripts/bench-image-models.mjs --write).
export type VerifiedRow = {
  model: string;
  hardware: string;
  device: string;
  memoryGb: number;
  comfyui: string;
  torch: string;
  date: string;
  files: Record<string, string>;
  steps: number;
  // Seconds per picture once the model is loaded, at ODM's fast sizes.
  seconds: { square: number; landscape: number };
  // The first picture, loading the files from disk.
  coldSeconds: number;
  // Peak GPU memory while painting, in GB.
  peakGb: number;
  // "recommended": fit for a table's portraits and scenes. "works": runs,
  // with a weakness the note names. "poor": runs, but its pictures are not
  // fit for a table. "fails": does not run on this hardware.
  verdict: "recommended" | "works" | "poor" | "fails";
  notes?: string;
};

export type CuratedModel = {
  model: ComfyModel;
  files: ModelFiles;
  missing: ComfyFile[];
  // GB still to download, each shared file counted once.
  downloadGb: number;
  // This hardware's measurement, when it has one.
  verified: VerifiedRow | null;
  // The least GPU memory any hardware peaked at with it (a unified-memory
  // machine keeps every file resident, so this is an upper bound for a card
  // ComfyUI can offload to), and whether this GPU has that much. Null when
  // nothing has measured it.
  needGb: number | null;
  fits: boolean | null;
  // Whether the machine can hold that peak at all. A card with less memory
  // than the peak still paints: ComfyUI keeps what does not fit in system
  // memory, more slowly. Every measurement so far is a unified-memory
  // machine's, so an 8 GB card was told SDXL and Anima, which paint on it,
  // could not paint there. Null when nothing has measured it.
  holds: boolean | null;
};

const VERDICT_RANK: Record<VerifiedRow["verdict"] | "unverified", number> = { recommended: 0, works: 1, unverified: 2, poor: 3, fails: 4 };

// The hardware profiles a model ran on: the catalog's "supported hardware".
export function supportedHardware(modelId: string, rows: readonly VerifiedRow[]): string[] {
  return rows.filter((row) => row.model === modelId && row.verdict !== "fails").map((row) => row.hardware);
}

// Every catalog model for one ComfyUI: installed ones first, then by what
// its hardware made of each, then by speed.
export function curateModels(input: {
  lists: ComfyLists;
  device: ComfyDevice | null;
  rows: readonly VerifiedRow[];
  models?: readonly ComfyModel[];
}): CuratedModel[] {
  const hardware = hardwareProfile(input.device);
  const curated = (input.models ?? COMFY_MODELS).map((model): CuratedModel => {
    const files = pickModelFiles(model, input.lists);
    const missing = missingFiles(model, files);
    const urls = new Set<string>();
    const downloadGb = missing.reduce((sum, file) => (urls.has(file.url) ? sum : (urls.add(file.url), sum + file.sizeGb)), 0);
    const verified = (hardware && input.rows.find((row) => row.model === model.id && row.hardware === hardware.id)) || null;
    const peaks = input.rows.filter((row) => row.model === model.id && row.verdict !== "fails" && row.peakGb > 0).map((row) => row.peakGb);
    const needGb = peaks.length ? Math.min(...peaks) : null;
    // A unified-memory machine reports the same memory twice, so the larger
    // of the two is what it can hold, not their sum.
    const machineGb = Math.max(input.device?.memoryGb ?? 0, input.device?.ramGb ?? 0);
    return {
      model,
      files,
      missing,
      downloadGb: Math.round(downloadGb * 10) / 10,
      verified,
      needGb,
      fits: needGb === null || !input.device?.memoryGb ? null : needGb <= input.device.memoryGb,
      holds: needGb === null || !machineGb ? null : needGb <= machineGb,
    };
  });
  const rank = (entry: CuratedModel) => VERDICT_RANK[entry.verified?.verdict ?? "unverified"];
  const seconds = (entry: CuratedModel) => entry.verified?.seconds.square || Number.MAX_SAFE_INTEGER;
  return curated.sort(
    (a, b) =>
      Number(a.missing.length > 0) - Number(b.missing.length > 0) ||
      rank(a) - rank(b) ||
      Number(a.fits === false) - Number(b.fits === false) ||
      seconds(a) - seconds(b),
  );
}

// What a ComfyUI's status check reports of each catalog model, as far as
// choosing among them needs.
type ModelReport = { id: string; missing: readonly unknown[]; verified: { verdict: string } | null; holds: boolean | null };

// Whether a catalog model can paint on the machine this ComfyUI runs on:
// not one its hardware failed to run, and not one that peaked past what
// the machine holds. One bigger than the GPU paints, more slowly, and says
// so. Unmeasured models pass: unknown is not unfit.
export function paintsHere(report: Pick<ModelReport, "verified" | "holds">): boolean {
  return report.verified?.verdict !== "fails" && report.holds !== false;
}

// What a blank ComfyUI choice is filled with when the choice is obvious:
// the catalog model measured as recommended on this hardware, or the one
// model or checkpoint this ComfyUI can paint with. null when the admin has
// to choose; nothing is ever taken because it is first in a list.
export function obviousComfyChoice(found: { checkpoints: readonly string[]; models: readonly ModelReport[] }): { checkpoint: string; preset: string } | null {
  // A catalog model loaded from a checkpoint is offered as that checkpoint.
  const installed = found.models.filter((report) => {
    const model = COMFY_MODELS.find((entry) => entry.id === report.id);
    return !report.missing.length && !(model && "checkpoint" in model.graph.load) && paintsHere(report);
  });
  const recommended = installed.find((report) => report.verified?.verdict === "recommended");
  if (recommended) return { checkpoint: "", preset: recommended.id };
  if (installed.length + found.checkpoints.length !== 1) return null;
  return installed.length ? { checkpoint: "", preset: installed[0].id } : { checkpoint: found.checkpoints[0], preset: "checkpoint" };
}
