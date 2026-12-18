import { onOneMachine, storytellerBeside, waitForStorytellerQuiet, whilePainting } from "@/lib/gpu-share";
import { MAX_YIELDS, cardSharing, type CardSharing } from "@/lib/gpu-share-logic";
import type { ComfyDevice } from "@/lib/image-models/curate";
import { mediaQueueStats } from "@/lib/media-queue";
import { unifiedMemory } from "@/lib/model-registry/hardware";

// A ComfyUI picture painted beside a storyteller on the same machine (issue
// 1403; src/lib/gpu-share-logic.ts says why). The picture waits for the
// storyteller to fall quiet before it starts. On a dedicated card, too small
// for both, a turn that starts while it paints stops it, it is painted again
// once the turn is done, and ComfyUI is asked to move its models out of the
// card when the pictures are done. A turn never waits on any of this.
//
// The requests themselves are src/lib/comfyui.ts's, which hands them in: this
// file decides when, and sends nothing of its own.

export type ComfyDoor<Picture> = {
  // Queues the workflow; the id ComfyUI gave the job.
  queue: () => Promise<string>;
  // The job's picture once it is painted, or null when `givesWay` said to
  // stop waiting on it.
  finished: (jobId: string, givesWay?: () => Promise<boolean>) => Promise<Picture | null>;
  // The job's picture if it is painted already; throws for a failed job.
  done: (jobId: string) => Promise<Picture | undefined>;
  // The ids of the jobs being painted now.
  running: () => Promise<string[]>;
  // A request whose answer nothing depends on.
  tell: (pathname: string, body: unknown) => Promise<void>;
  // The machine ComfyUI runs on, or null when it does not say.
  device: () => Promise<ComfyDevice | null>;
};

function sharingOf(device: ComfyDevice | null, beside: boolean): CardSharing {
  return cardSharing({
    beside,
    card: device && { memoryGb: device.memoryGb, unified: unifiedMemory({ name: device.name, vramGb: device.memoryGb }, device.ramGb) },
  });
}

// How a storyteller at `storyteller` (a host, "" for none of the server's
// own) stands to the ComfyUI at `url`, for Admin > Images and the setup
// wizard, which say so where one card holds both.
export function comfySharing(url: string, device: ComfyDevice | null, storyteller: string): CardSharing {
  return sharingOf(device, onOneMachine(storyteller, url));
}

// Paints one workflow and returns its picture, with when the painting that
// produced it began.
export async function paintBesideStoryteller<Picture>(
  url: string,
  door: ComfyDoor<Picture>,
  // How long the storyteller must be quiet and how long a picture waits for
  // it; the defaults are src/lib/gpu-share-logic.ts's.
  limits: { quietMs?: number; maxWaitMs?: number; pollMs?: number } = {},
): Promise<{ picture: Picture; began: number }> {
  // Whether the storyteller called on this ComfyUI's machine shares one
  // dedicated card with it. The card is only asked for once a storyteller
  // has been seen there, so a server whose storyteller is elsewhere sends
  // ComfyUI nothing new.
  const oneCardForBoth = async () => storytellerBeside(url).known && sharingOf(await door.device(), true) === "card";
  // ComfyUI keeps the models of its last picture in the card's memory. On a
  // card too small for them and the storyteller, that memory is what the
  // storyteller's next call needs back, so ComfyUI is asked to move them out
  // (they stay in system memory, and the next picture moves them in again).
  const unloadModels = () => door.tell("/free", { unload_models: true });

  for (let stopped = 0; ; stopped += 1) {
    await waitForStorytellerQuiet(url, limits);
    const began = Date.now();
    const jobId = await door.queue();
    // A picture stopped twice is painted through: a table that acts faster
    // than its card paints still gets its pictures.
    const givesWay = stopped < MAX_YIELDS ? async () => storytellerBeside(url).turn && (await oneCardForBoth()) : undefined;
    const picture = await whilePainting(url, () => door.finished(jobId, givesWay));
    if (picture) {
      // Not between two pictures: the next one would only load them again.
      if (!mediaQueueStats().gpu?.waiting && (await oneCardForBoth())) {
        await unloadModels();
      }
      return { picture, began };
    }

    // Stopped when it is the job being painted, else taken out of the queue
    // it still waits in. ComfyUI is asked which first, because an older one
    // stops whatever is running when told to interrupt, whoever queued it,
    // and only a job of ours may be stopped.
    const ours = (await door.running()).includes(jobId);
    await door.tell(ours ? "/interrupt" : "/queue", ours ? { prompt_id: jobId } : { delete: [jobId] });
    // Painted all the same, between the last look and the stop: taken as it
    // is. A stopped job reads as a failed one, which is what was asked of it.
    try {
      const done = await door.done(jobId);
      if (done) {
        return { picture: done, began };
      }
    } catch {
      // Stopped.
    }
    await unloadModels();
  }
}
