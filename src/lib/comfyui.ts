import fs from "node:fs";
import path from "node:path";
import { configValue, getGlobalConfig } from "@/lib/app-config";
import { imageSize, pixelBudget, sniffImage } from "@/lib/image-format";
import { turnMaskPng } from "@/lib/image-models/turn-mask";
import { scheduleImageVariants } from "@/lib/image-variants";
import { ANY_CHECKPOINT, CHECKPOINT_PRESET, comfyModel } from "@/lib/image-models/catalog";
import {
  checkpointModel,
  curateModels,
  hardwareProfile,
  isPictureCheckpoint,
  readComfyDevice,
  type ComfyDevice,
  type ComfyLists,
  type VerifiedRow,
} from "@/lib/image-models/curate";
import { FOLDER_LOADER, type ComfyFolder, type ComfyModel, type ModelFiles } from "@/lib/image-models/types";
import { VERIFIED_ROWS } from "@/lib/image-models/verified";
import { buildModelWorkflow, modelDimensions } from "@/lib/image-models/workflow";
import { readComfyFiles } from "@/lib/setup/discovery-logic";
import type { AspectPreset, GeneratedImage, ImageMode } from "@/lib/types";
import { recordMediaFile } from "@/lib/media-access";
import { asciiSlugOf } from "@/lib/language/text-logic";

// First-party ComfyUI backend: the app submits a text-to-image workflow over
// ComfyUI's HTTP API and saves the result exactly like the FLUX worker does.
// Any running ComfyUI instance works: the admin picks a checkpoint, or one of
// the catalog's models (src/lib/image-models), whose files are found in that
// ComfyUI's own lists and whose graph and settings come from the catalog.

// Where ComfyUI listens when nothing says otherwise.
const DEFAULT_COMFY_URL = "http://127.0.0.1:8188";
// How long one question to ComfyUI may take: a status or a history read is
// given this, queueing a workflow twice it, and the finished picture four
// times it. A picture as a whole has ten minutes, since ComfyUI paints one
// job at a time and this one may wait behind others.
const ANSWER_MS = 4_000;
const PICTURE_MS = 10 * 60 * 1000;
const BETWEEN_POLLS_MS = 750;
// Ceilings on what the server reads back. A 1344px PNG is a few MB; the
// JSON answers (status, checkpoint list, history) are kilobytes.
export const MAX_COMFY_IMAGE_BYTES = 32 * 1024 * 1024;
export const MAX_COMFY_JSON_BYTES = 4 * 1024 * 1024;

const withoutTrailingSlashes = (url: string) => url.replace(/\/+$/, "");

// The ComfyUI address to use: the one given, else the server's setting, the
// COMFYUI_URL variable, or the default.
export function resolveComfyUrl(raw: string | undefined): string {
  const given = withoutTrailingSlashes((raw || "").trim());
  return given || withoutTrailingSlashes(configValue(getGlobalConfig().images.comfyUrl, "COMFYUI_URL", DEFAULT_COMFY_URL));
}

// One exchange with ComfyUI under a time limit: `ask` is handed the signal
// its requests carry, and the timer is cleared however the exchange ends.
async function within<T>(ms: number, ask: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await ask(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// SECURITY: the ComfyUI URL can be a campaign's own setting, so whatever
// answers there is not trusted. Its answers are never followed elsewhere,
// never read past a ceiling, and never published unless they are a picture:
// otherwise a server that speaks just enough of the protocol could redirect
// the final download to an internal address and have the response saved
// under /generated for anyone to read.
class ComfyRefusal extends Error {}

// ComfyUI's API never redirects, so a redirect means whatever is at this
// URL is steering the server's request somewhere else; it is refused rather
// than followed.
async function comfyFetch(url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, { ...init, redirect: "manual" });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => {});
    throw new ComfyRefusal("ComfyUI answered with a redirect, which ComfyUI never sends. Check the URL.");
  }
  return response;
}

// The body, refused once it passes `max` bytes, whether declared up front
// or discovered while streaming.
async function readCapped(response: Response, max: number): Promise<Buffer> {
  const tooLarge = () => new ComfyRefusal(`ComfyUI sent more than ${Math.round(max / 1024 / 1024)}MB, which is not a ComfyUI answer.`);
  if (Number(response.headers.get("content-length")) > max) {
    await response.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  if (!response.body) {
    return Buffer.alloc(0);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function readJson<T>(response: Response): Promise<T> {
  return JSON.parse((await readCapped(response, MAX_COMFY_JSON_BYTES)).toString("utf8")) as T;
}

// A catalog model as one ComfyUI sees it, in the curated order: the files it
// has, what it still lacks and where those download from, and what this
// hardware made of the model when it was measured.
export type ComfyModelReport = {
  id: string;
  files: ModelFiles;
  missing: Array<{ what: string; name: string; folder: ComfyFolder; url: string; sizeGb: number }>;
  downloadGb: number;
  verified: VerifiedRow | null;
  needGb: number | null;
  fits: boolean | null;
};

export type ComfyStatus = {
  ok: boolean;
  error?: string;
  // The picture checkpoints; video models and upscalers are left out.
  checkpoints: string[];
  models: ComfyModelReport[];
  device: ComfyDevice | null;
  hardware: { id: string; label: string } | null;
};

const unreachableAt = (url: string) => `Could not reach ComfyUI at ${url}. Start ComfyUI and check the URL.`;
const unreachable = (error: string): ComfyStatus => ({ ok: false, error, checkpoints: [], models: [], device: null, hardware: null });

// A loader's file list, or none when ComfyUI does not know the node or its
// answer is not JSON. A redirect or a flood still refuses the whole check.
async function readFileList(response: Response, node: string, input: string): Promise<string[]> {
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return [];
  }
  try {
    return readComfyFiles(await readJson<unknown>(response), node, input);
  } catch (error) {
    if (error instanceof ComfyRefusal) {
      throw error;
    }
    return [];
  }
}

const FOLDERS = Object.keys(FOLDER_LOADER) as ComfyFolder[];
const fileName = (name: string) => name.split(/[\\/]/).pop() ?? name;

// One call powers the Images panel and the setup wizard: reachability, the
// machine ComfyUI runs on, every loader's file list, and from those the
// catalog curated for this ComfyUI and its hardware.
export async function comfyStatus(rawUrl: string | undefined): Promise<ComfyStatus> {
  const url = resolveComfyUrl(rawUrl);
  try {
    return await within(ANSWER_MS, (signal) => readStatus(url, signal));
  } catch (error) {
    return unreachable(error instanceof ComfyRefusal ? error.message : unreachableAt(url));
  }
}

async function readStatus(url: string, signal: AbortSignal): Promise<ComfyStatus> {
  const [stats, ...loaders] = await Promise.all([
    comfyFetch(`${url}/system_stats`, { cache: "no-store", signal }),
    ...FOLDERS.map((folder) =>
      comfyFetch(`${url}/object_info/${FOLDER_LOADER[folder].node}`, { cache: "no-store", signal }),
    ),
  ]);

  if (!stats.ok) {
    await Promise.all(loaders.map((response) => response.body?.cancel().catch(() => {})));
    return unreachable(`ComfyUI answered ${stats.status}.`);
  }

  const [device, ...found] = await Promise.all([
    readJson<unknown>(stats).then(readComfyDevice).catch((error) => {
      if (error instanceof ComfyRefusal) throw error;
      return null;
    }),
    ...FOLDERS.map((folder, index) => readFileList(loaders[index], FOLDER_LOADER[folder].node, FOLDER_LOADER[folder].input)),
  ]);
  const lists: ComfyLists = Object.fromEntries(FOLDERS.map((folder, index) => [folder, found[index]]));
  const hardware = hardwareProfile(device);
  const models = curateModels({ lists, device, rows: VERIFIED_ROWS }).map(
    (entry): ComfyModelReport => ({
      id: entry.model.id,
      files: entry.files,
      missing: entry.missing.map((file) => ({ what: file.what, name: file.names[0], folder: file.folder, url: file.url, sizeGb: file.sizeGb })),
      downloadGb: entry.downloadGb,
      verified: entry.verified,
      needGb: entry.needGb,
      fits: entry.fits,
    }),
  );

  // A "checkpoint" also listed as a diffusion model is a bare model linked
  // into models/checkpoints: it has no text encoder or VAE to load.
  const bare = new Set((lists.diffusion_models ?? []).map(fileName));
  return {
    ok: true,
    checkpoints: (lists.checkpoints ?? []).filter((name) => isPictureCheckpoint(name) && !bare.has(fileName(name))),
    models,
    device,
    hardware: hardware && { id: hardware.id, label: hardware.label },
  };
}

// The loader inputs that name a model file, and the folder ComfyUI reads it
// from, for a rejection a player can act on.
const MODEL_INPUTS: Record<string, { what: string; folder: string }> = {
  ckpt_name: { what: "checkpoint", folder: "models/checkpoints" },
  unet_name: { what: "diffusion model", folder: "models/diffusion_models" },
  clip_name: { what: "text encoder", folder: "models/text_encoders" },
  clip_name1: { what: "text encoder", folder: "models/text_encoders" },
  clip_name2: { what: "text encoder", folder: "models/text_encoders" },
  vae_name: { what: "VAE", folder: "models/vae" },
  lora_name: { what: "LoRA", folder: "models/loras" },
};

// ComfyUI's answer when a workflow names a model file it does not have is
// "ckpt_name: 'x' not in []", which tells a player nothing (#929's report:
// the app's own ComfyUI had no checkpoint at all, and every map failed with
// that line). Null when the rejection is about something else.
export function comfyMissingModelMessage(body: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  const nodes = (parsed as { node_errors?: unknown })?.node_errors;
  if (!nodes || typeof nodes !== "object") return null;
  for (const node of Object.values(nodes as Record<string, unknown>)) {
    const errors = (node as { errors?: unknown })?.errors;
    if (!Array.isArray(errors)) continue;
    for (const error of errors) {
      const { type, extra_info: info } = (error ?? {}) as { type?: unknown; extra_info?: Record<string, unknown> };
      const input = typeof info?.input_name === "string" ? MODEL_INPUTS[info.input_name] : undefined;
      if (type !== "value_not_in_list" || !input) continue;
      const name = typeof info?.received_value === "string" ? info.received_value : "";
      const config = Array.isArray(info?.input_config) ? info.input_config[0] : undefined;
      const others = Array.isArray(config) ? config.length : 0;
      const has = others ? `it has ${others} other${others === 1 ? "" : "s"}` : `its ${input.folder} folder is empty`;
      return (
        `ComfyUI has no ${input.what} named "${name}" (${has}). ` +
        `Put the file in ComfyUI's ${input.folder} folder, or pick another model in Admin > Images.`
      );
    }
  }
  return null;
}

// The checkpoints ComfyUI lists, as it names them, or null when it did not
// say: unreachable, or an answer not shaped as its list. Only a list it gave
// refuses a picture; a ComfyUI that did not answer is left to the submission
// to report.
async function listedCheckpoints(url: string): Promise<string[] | null> {
  const { node, input } = FOLDER_LOADER.checkpoints;
  try {
    return await within(ANSWER_MS, async (signal) => {
      const response = await comfyFetch(`${url}/object_info/${node}`, { cache: "no-store", signal });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        return null;
      }
      const json = await readJson<unknown>(response);
      return json && typeof json === "object" && node in json ? readComfyFiles(json, node, input) : null;
    });
  } catch (error) {
    if (error instanceof ComfyRefusal) {
      throw error;
    }
    return null;
  }
}

// One picture a finished job lists, and the job's entry in ComfyUI's history.
type ListedPicture = { filename?: string; subfolder?: string; type?: string };
type HistoryEntry = {
  status?: { completed?: boolean; status_str?: string; messages?: unknown[] };
  outputs?: Record<string, { images?: ListedPicture[] }>;
};

// The catalog model chosen in Admin > Images, which paints every campaign's
// pictures; undefined in checkpoint mode, where each campaign's checkpoint
// does.
function chosenComfyModel(): ComfyModel | undefined {
  const preset = getGlobalConfig().images.comfyWorkflowPreset;
  return preset === CHECKPOINT_PRESET ? undefined : comfyModel(preset);
}

// Whether ComfyUI has something to paint with: a catalog model, or (in
// checkpoint mode) the campaign's checkpoint. No file is named in code and
// none is taken from ComfyUI's list, so with neither generateComfyImage
// refuses; the readiness checks (src/lib/image-generate.ts,
// src/lib/capabilities.ts, the stranded-campaign rescue) ask this first, so
// a table is not promised pictures that all fail.
export function comfyModelPicked(checkpoint: string | undefined): boolean {
  return Boolean(chosenComfyModel()) || Boolean((checkpoint ?? "").trim());
}

const NO_PICTURE = "ComfyUI finished without producing an image.";

// The model a picture is painted with and the files this ComfyUI has for it.
// A catalog model paints every campaign's pictures; otherwise each campaign's
// checkpoint does, with the catalog's settings for it when the catalog knows
// that checkpoint.
async function modelToPaintWith(url: string, givenCheckpoint: string | undefined): Promise<{ model: ComfyModel; files: ModelFiles }> {
  const catalogModel = chosenComfyModel();
  const checkpoint = (givenCheckpoint || "").trim();
  if (!comfyModelPicked(checkpoint)) {
    throw new Error("No ComfyUI checkpoint is picked. Choose one, or a model from the catalog, in Admin > Image generation.");
  }
  if (catalogModel) {
    const status = await comfyStatus(url);
    if (!status.ok) {
      throw new Error(status.error || `Could not reach ComfyUI at ${url}.`);
    }
    // The files this ComfyUI has, whatever precision it downloaded; a
    // missing one is named here rather than in ComfyUI's validation error.
    const report = status.models.find((entry) => entry.id === catalogModel.id);
    if (!report || report.missing.length) {
      const missing = report?.missing.map((file) => file.what) ?? [];
      throw new Error(`ComfyUI is missing ${missing.join(", ")} for ${catalogModel.label}. Add it, or pick another model in Admin > Images.`);
    }
    return { model: catalogModel, files: report.files };
  }
  // As for a catalog model, a checkpoint this ComfyUI does not have is
  // named here: it went as sent and came back as ComfyUI's 400 ("ckpt_name:
  // 'sd_xl_base_1.0.safetensors' not in []", issue 943's report), shown raw
  // on every map and scene picture of the campaign.
  const listed = await listedCheckpoints(url);
  if (listed && !listed.includes(checkpoint)) {
    throw new Error(`ComfyUI has no checkpoint named ${checkpoint}. Add it to ComfyUI's models/checkpoints folder, or pick another model in Admin > Images.`);
  }
  const model = checkpointModel(checkpoint) ?? ANY_CHECKPOINT;
  return { model, files: { [(model.graph.load as { checkpoint: string }).checkpoint]: checkpoint } };
}

// Hands ComfyUI a workflow and returns the id it queued the job under.
// ComfyUI's own refusals are worded "ComfyUI ..." and go to the table as they
// are; any other failure here is the request not getting through.
async function queueWorkflow(url: string, workflow: unknown): Promise<string> {
  let jobId: string;
  try {
    jobId = await within(ANSWER_MS * 2, async (signal) => {
      const answer = await comfyFetch(`${url}/prompt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: workflow, client_id: crypto.randomUUID() }),
        signal,
      });
      if (answer.ok) {
        return (await readJson<{ prompt_id?: string }>(answer)).prompt_id || "";
      }
      const refusal = (await readCapped(answer, MAX_COMFY_JSON_BYTES)).toString("utf8");
      throw new Error(comfyMissingModelMessage(refusal) ?? `ComfyUI rejected the workflow (${answer.status}): ${refusal.slice(0, 500)}`);
    });
  } catch (error) {
    throw error instanceof Error && !error.message.startsWith("ComfyUI") ? new Error(unreachableAt(url)) : error;
  }
  if (!jobId) {
    throw new Error("ComfyUI did not return a prompt id.");
  }
  return jobId;
}

// Puts a picture in ComfyUI's input folder for a LoadImage node to read, and
// returns the name ComfyUI filed it under. Overwrites a file of the same name,
// so the mask for one size is one file however many scares use it.
async function uploadToComfy(url: string, bytes: Buffer, name: string, mime: string): Promise<string> {
  try {
    return await within(ANSWER_MS * 4, async (signal) => {
      const form = new FormData();
      form.append("image", new Blob([new Uint8Array(bytes)], { type: mime }), name);
      form.append("overwrite", "true");
      const answer = await comfyFetch(`${url}/upload/image`, { method: "POST", body: form, signal });
      if (!answer.ok) {
        const refusal = (await readCapped(answer, MAX_COMFY_JSON_BYTES)).toString("utf8");
        throw new Error(`ComfyUI refused the picture to change (${answer.status}): ${refusal.slice(0, 300)}`);
      }
      const filed = await readJson<{ name?: unknown; subfolder?: unknown }>(answer);
      if (typeof filed?.name !== "string" || !filed.name) {
        throw new Error("ComfyUI did not say where it put the picture to change.");
      }
      return typeof filed.subfolder === "string" && filed.subfolder ? `${filed.subfolder}/${filed.name}` : filed.name;
    });
  } catch (error) {
    throw error instanceof Error && !error.message.startsWith("ComfyUI") ? new Error(unreachableAt(url)) : error;
  }
}

// The job's entry in ComfyUI's history, or undefined while there is none to
// read. A slow or briefly unreachable ComfyUI is asked again by the caller;
// one that redirects or floods is not going to start behaving, so that
// refusal is thrown.
async function historyEntry(url: string, jobId: string): Promise<HistoryEntry | undefined> {
  try {
    return await within(ANSWER_MS, async (signal) => {
      const history = await comfyFetch(`${url}/history/${jobId}`, { cache: "no-store", signal });
      if (!history.ok) {
        await history.body?.cancel().catch(() => {});
        return undefined;
      }
      return (await readJson<Record<string, HistoryEntry>>(history))[jobId];
    });
  } catch (error) {
    if (error instanceof ComfyRefusal) {
      throw error;
    }
    return undefined;
  }
}

// Asks the history until the job has a picture to fetch, has failed, or has
// run out of time.
async function finishedPicture(url: string, jobId: string, deadline: number): Promise<ListedPicture> {
  for (;;) {
    if (Date.now() > deadline) {
      throw new Error("ComfyUI generation timed out. Check the ComfyUI queue and try again.");
    }
    await sleep(BETWEEN_POLLS_MS);
    const entry = await historyEntry(url, jobId);
    if (!entry) {
      continue;
    }
    if (entry.status?.status_str === "error") {
      throw new Error("ComfyUI failed to run the workflow. Check the ComfyUI console: it is usually a missing model file or out-of-memory.");
    }
    let pictures: ListedPicture[] = [];
    for (const output of Object.values(entry.outputs || {})) {
      pictures = pictures.concat(output.images || []);
    }
    if (pictures.length) {
      const named = pictures.find((picture) => picture.filename);
      if (!named?.filename) {
        throw new Error(NO_PICTURE);
      }
      return named;
    }
    if (entry.status?.completed) {
      throw new Error(NO_PICTURE);
    }
  }
}

// The finished picture's bytes, read no further than a picture's ceiling.
async function downloadPicture(url: string, picture: ListedPicture): Promise<Buffer> {
  const query = [
    ["filename", picture.filename],
    ["subfolder", picture.subfolder || ""],
    ["type", picture.type || "output"],
  ].map(([key, value]) => `${key}=${encodeURIComponent(value as string)}`);
  return within(ANSWER_MS * 4, async (signal) => {
    const view = await comfyFetch(`${url}/view?${query.join("&")}`, { cache: "no-store", signal });
    if (!view.ok) {
      await view.body?.cancel().catch(() => {});
      throw new Error(`ComfyUI would not return the finished image (${view.status}).`);
    }
    return readCapped(view, MAX_COMFY_IMAGE_BYTES);
  });
}

export async function generateComfyImage(options: {
  url?: string;
  checkpoint?: string;
  prompt: string;
  mode: ImageMode;
  aspect: AspectPreset;
  seed?: number;
  hasReferences?: boolean;
  negative?: string;
  // A pop scare that changes (issue 1343): the scene's picture, which the
  // model repaints in one region (src/lib/image-models/turn-mask.ts) and
  // otherwise keeps. The prompt is the picture's own description, not an
  // instruction: a repaint reads no instructions.
  source?: Buffer;
}): Promise<GeneratedImage> {
  const url = resolveComfyUrl(options.url);
  const startedAt = Date.now();
  const { model, files } = await modelToPaintWith(url, options.checkpoint);

  const seed = options.seed ?? Math.floor(Math.random() * 2_147_483_647);
  let { width, height } = modelDimensions(model, options.mode, options.aspect);
  let turn: { image: string; mask: string } | undefined;
  if (options.source) {
    const kind = sniffImage(options.source);
    if (!kind || pixelBudget(options.source) !== "ok") {
      throw new Error("The picture to change is not one ComfyUI can read.");
    }
    // The turn keeps the scene's picture as it is, at its own size, whatever
    // size this model would paint a new one.
    ({ width, height } = imageSize(options.source));
    turn = {
      image: await uploadToComfy(url, options.source, `ogm-turn-${crypto.randomUUID()}.${kind.ext}`, kind.mime),
      mask: await uploadToComfy(url, turnMaskPng(width, height), `ogm-turn-mask-${width}x${height}.png`, "image/png"),
    };
  }
  // A model that runs without a negative prompt has nowhere to put a table
  // boundary's picture negatives, and they are not folded into the prompt:
  // "Leave out: blood, wounds" in a positive prompt paints blood and wounds.
  const workflow = buildModelWorkflow(model, { prompt: options.prompt, negative: options.negative, width, height, seed, files, turn });

  const jobId = await queueWorkflow(url, workflow);
  const bytes = await downloadPicture(url, await finishedPicture(url, jobId, startedAt + PICTURE_MS));
  // Only a picture is published, and under the name of what it really is.
  const kind = sniffImage(bytes);
  if (!kind) {
    throw new Error("ComfyUI returned something that is not a PNG, JPEG or WebP image.");
  }

  const generatedDir = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "generated");
  fs.mkdirSync(generatedDir, { recursive: true });
  const filename = `${[Date.now(), seed, "comfyui", asciiSlugOf(options.prompt).slice(0, 50)].filter((part) => part !== "").join("-")}.${kind.ext}`;
  const saved = path.join(/*turbopackIgnore: true*/ generatedDir, filename);
  fs.writeFileSync(saved, bytes);
  // The smaller WebP copies the table draws, written after the fact; the
  // original is what the campaign stores and what a client without them gets.
  scheduleImageVariants(saved);
  recordMediaFile(`/generated/${filename}`);

  const picture: GeneratedImage = {
    id: crypto.randomUUID(),
    url: `/generated/${filename}`,
    prompt: options.prompt,
    mode: options.mode,
    backend: "comfyui",
    aspect: options.aspect,
    width,
    height,
    elapsedSeconds: Math.round((Date.now() - startedAt) / 100) / 10,
    seed,
    warnings: undefined,
  };
  if (options.hasReferences) {
    picture.warnings = ["Character reference images are not used by the ComfyUI backend."];
  }
  return picture;
}
