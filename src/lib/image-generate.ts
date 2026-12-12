import { getGlobalConfig } from "@/lib/app-config";
import { comfyModelPicked, generateComfyImage } from "@/lib/comfyui";
import { comfyModel } from "@/lib/image-models/catalog";
import { readFileSync } from "node:fs";
import path from "node:path";
import { editOpenAiImage, generateOpenAiImage, openAiEditsReady, openAiImagesConfigured, openAiImagesPaid } from "@/lib/openai-images";
import { isGeneratedImagePath } from "@/lib/uploads";
import { generateHarnessImage, harnessEditsReady, harnessImagesReady } from "@/lib/harness/images";
import { PaidAiRefusedError, paidAiAllowedNow } from "@/lib/shared-host";
import { recordUsage } from "@/lib/usage/ledger";
import type { AspectPreset, GeneratedImage, ImageMode, StorySettings } from "@/lib/types";

// The one producer-side door for story images, so every enqueue site
// (narration images, location maps, portraits) honors the campaign's backend
// the same way instead of each hardcoding ComfyUI.
//
// Only ComfyUI and OpenAI have a producer here. The FLUX backends (mflux-hs,
// sdnq-hs) are driven by their own worker process; for them a request is
// recorded and the placeholder tells the table a picture is coming, exactly
// as before.
//
// Takes the campaign's settings rather than the backend alone, because the
// OpenAI backend can run on the key the table already gave its OpenAI text
// model (src/lib/openai-images.ts), and ComfyUI paints with the campaign's
// checkpoint. Either one with no model picked has nothing to paint with.
export function imageProducerReady(
  settings: Pick<StorySettings, "imageBackend" | "customBaseUrl" | "customApiKey" | "comfyCheckpoint">,
): boolean {
  if (settings.imageBackend === "comfyui") {
    return comfyModelPicked(settings.comfyCheckpoint);
  }
  if (settings.imageBackend === "openai") {
    return openAiImagesConfigured(settings);
  }
  if (settings.imageBackend === "harness") {
    return harnessImagesReady();
  }
  return false;
}

export async function generateStoryImage(
  settings: StorySettings,
  options: {
    prompt: string;
    mode: ImageMode;
    aspect: AspectPreset;
    seed?: number;
    hasReferences?: boolean;
    // What the picture must leave out, from the table's boundary.
    negative?: string;
    // The admin's test picture (src/lib/harness/picture-test.ts): the agent
    // may paint before its pictures are switched on for the tables.
    verifying?: boolean;
  },
): Promise<GeneratedImage> {
  const { verifying, ...request } = options;
  // OpenAI pictures run on the host's key and the agent program on the
  // admin's plan: the shared-host policy answers for both before anything
  // is painted (src/lib/shared-host.ts). ComfyUI is the host's own GPU.
  const paid =
    settings.imageBackend === "harness" || (settings.imageBackend === "openai" && openAiImagesPaid(settings));
  if (paid && !paidAiAllowedNow()) {
    throw new PaidAiRefusedError("images");
  }
  const started = Date.now();
  const image = await (settings.imageBackend === "openai"
    ? generateOpenAiImage(request, settings)
    : settings.imageBackend === "harness"
      ? generateHarnessImage({ ...request, force: Boolean(verifying) })
      : // Everything else lands on ComfyUI, which was the previous behavior
        // for every producer-side call regardless of the selected backend.
        generateComfyImage({
          url: settings.comfyUrl || undefined,
          checkpoint: settings.comfyCheckpoint || undefined,
          ...request,
        }));
  recordUsage({
    kind: "image",
    role: request.mode,
    backend: settings.imageBackend === "openai" || settings.imageBackend === "harness" ? settings.imageBackend : "comfyui",
    // A catalog model chosen in Admin > Images paints every ComfyUI picture
    // (src/lib/comfyui.ts), whatever checkpoint the campaign kept.
    model:
      settings.imageBackend !== "comfyui"
        ? ""
        : (comfyModel(getGlobalConfig().images.comfyWorkflowPreset)?.label ?? settings.comfyCheckpoint),
    paid,
    units: 1,
    durationMs: Date.now() - started,
  });
  return image;
}

// Whether this campaign's backend can make one picture out of another, the
// same view with something changed: the OpenAI images API's edit endpoint,
// an agent program whose image tool edits (Grok's), or ComfyUI with any
// model, which repaints one region of the picture (issue 1343). The pop
// scare's two stills need it (src/lib/dm/images.ts); a table without it gets
// the one.
export function imageEditsReady(
  settings: Pick<StorySettings, "imageBackend" | "customBaseUrl" | "customApiKey" | "comfyCheckpoint">,
): boolean {
  if (settings.imageBackend === "comfyui") {
    return comfyModelPicked(settings.comfyCheckpoint);
  }
  return settings.imageBackend === "openai" ? openAiEditsReady(settings) : settings.imageBackend === "harness" && harnessEditsReady();
}

// A picture this server painted, changed as the prompt says. Asks the same
// leave of the shared-host policy as a new picture and is counted the same.
export async function editStoryImage(
  settings: StorySettings,
  options: { source: Pick<GeneratedImage, "url">; prompt: string; mode: ImageMode; aspect: AspectPreset; negative?: string },
): Promise<GeneratedImage> {
  if (!imageEditsReady(settings)) {
    throw new Error("This campaign's picture backend cannot change a picture.");
  }
  // Only a picture of our own making is ever sent anywhere.
  if (!isGeneratedImagePath(options.source.url)) {
    throw new Error("Only a picture this server painted can be changed.");
  }
  const backend = settings.imageBackend === "harness" ? "harness" : settings.imageBackend === "comfyui" ? "comfyui" : "openai";
  // ComfyUI is the host's own GPU, as for a new picture.
  const paid = backend === "harness" || (backend === "openai" && openAiImagesPaid(settings));
  if (paid && !paidAiAllowedNow()) {
    throw new PaidAiRefusedError("images");
  }
  const started = Date.now();
  const source = readFileSync(path.join(/*turbopackIgnore: true*/ process.cwd(), "public", options.source.url));
  const request = { prompt: options.prompt, mode: options.mode, aspect: options.aspect, source };
  const image = await (backend === "harness"
    ? generateHarnessImage({ ...request, negative: options.negative })
    : backend === "comfyui"
      ? generateComfyImage({
          url: settings.comfyUrl || undefined,
          checkpoint: settings.comfyCheckpoint || undefined,
          ...request,
          negative: options.negative,
        })
      : editOpenAiImage(request, settings));
  recordUsage({
    kind: "image",
    role: options.mode,
    backend,
    model: backend === "comfyui" ? (comfyModel(getGlobalConfig().images.comfyWorkflowPreset)?.label ?? settings.comfyCheckpoint) : "",
    paid,
    units: 1,
    durationMs: Date.now() - started,
  });
  return image;
}
