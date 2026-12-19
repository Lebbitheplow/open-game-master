import { getCampaignById } from "@/lib/db/campaigns";
import { toEnglishForImage } from "@/lib/image-english";
import { generateStoryImage } from "@/lib/image-generate";
import { enqueueMediaJob } from "@/lib/media-queue";
import { recordMediaFile } from "@/lib/media-access";
import { configuredDefaultStorySettings } from "@/lib/runtime-defaults";
import { copyIntoUploads, whenImagesAvailable } from "@/lib/portrait";
import { setResidentCare } from "@/lib/db/sanctuary-read";
import { creaturePortraitPrompt, type Family } from "@/lib/sanctuary/sanctuary-logic";

// "Paint a portrait" for a sanctuary resident: one square render on the
// serial media queue (one GPU, shared with the story model), copied into
// uploads and hung in the owner's sanctuary. Which residents are being
// painted lives in memory only, as a character portrait's does: a restart
// mid-job drops the entry and the page shows the plate again.

declare global {
  var __odmSanctuaryPainting: Set<string> | undefined;
}

function painting(): Set<string> {
  globalThis.__odmSanctuaryPainting ??= new Set();
  return globalThis.__odmSanctuaryPainting;
}

export function isPainting(residentId: string): boolean {
  return painting().has(residentId);
}

export function queueCreaturePortrait(resident: { id: string; ownerId: string; campaignId: string | null; form: string; name: string; family: Family; creatureType: string | null }): void {
  const set = painting();
  if (set.has(resident.id)) {
    return;
  }
  set.add(resident.id);
  let queued = false;
  void whenImagesAvailable(() => {
    queued = true;
    return enqueueMediaJob(`sanctuary portrait ${resident.id}`, async () => {
      try {
        // A story pet's form is the GM's word for it, in the table's
        // language; it reaches the painter in English, as every table's
        // story text does (src/lib/image-english.ts). A resident whose
        // campaign is gone keeps its words as they were.
        const table = resident.campaignId ? getCampaignById(resident.campaignId) : null;
        const said = resident.form || resident.name;
        const { form } = table ? await toEnglishForImage(table, { form: said }) : { form: said };
        const prompt = creaturePortraitPrompt({ form, family: resident.family, creatureType: resident.creatureType });
        const image = await generateStoryImage(configuredDefaultStorySettings(), { prompt, mode: "fast", aspect: "square" });
        const copied = copyIntoUploads(image.url);
        // The job runs outside the request: the file is its owner's.
        recordMediaFile(copied.url, { userId: resident.ownerId });
        setResidentCare(resident.id, resident.ownerId, { portraitUrl: copied.url });
      } catch (error) {
        console.error(`[sanctuary] portrait failed for ${resident.id}:`, error);
      } finally {
        set.delete(resident.id);
      }
    });
  }).finally(() => {
    // No image model after all: nothing was queued, so nothing is painting.
    if (!queued) set.delete(resident.id);
  });
}
