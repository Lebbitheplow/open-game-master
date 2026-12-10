import { cueById } from "@/lib/ambience/catalog";
import type { Campaign } from "@/lib/db/campaigns";
import { publishEphemeral } from "@/lib/events";
import { imageEditsReady } from "@/lib/image-generate";
import { scareReady, scaresOn } from "@/lib/dm/scare-logic";
import type { GeneratedImage, ImageRequest } from "@/lib/types";

// When each table last had a scare, for the spacing scare-logic.ts asks
// for. Kept in memory: a restart forgetting it costs one early scare.
const lastScareAt = new Map<string, number>();

// What a picture asked for as a scare becomes on its request: the flag, and
// its sound when the table plays sounds and has that one, and the calm view
// it changes from when the backend can change a picture. Undefined when
// this table plays no scares, or had one too recently, and the picture is
// then an ordinary one. `spaced: false` is a person at the console, who
// decides the pacing themself.
export function scareForRequest(
  campaign: Campaign,
  asked: { scare?: boolean; sting?: string; calm?: string },
  options: { spaced: boolean } = { spaced: true },
): ImageRequest["scare"] | undefined {
  if (!asked.scare || !scaresOn(campaign.settings, campaign.gameSettings.safety?.boundaries)) {
    return undefined;
  }
  const now = Date.now();
  if (options.spaced && !scareReady(lastScareAt.get(campaign.id), now)) {
    return undefined;
  }
  lastScareAt.set(campaign.id, now);
  const cue = campaign.gameSettings.ambienceEnabled && asked.sting ? cueById(asked.sting) : null;
  const calm = asked.calm?.trim();
  return {
    ...(cue?.layer === "sting" ? { sting: cue.id } : {}),
    ...(calm && imageEditsReady(campaign.settings) ? { calm } : {}),
  };
}

// The scare itself: told once to whoever is at the table now and never
// replayed, like a sting (ambience-tools.ts). A seat that reconnects a
// minute later finds the picture under its passage and nothing jumps.
//
// `from` is the calm picture a changing scare starts on: the screen cuts to
// it, holds a beat, and it turns into this one.
export function publishScare(
  campaignId: string,
  messageId: string,
  image: GeneratedImage,
  scare: NonNullable<ImageRequest["scare"]>,
  from?: GeneratedImage,
) {
  publishEphemeral(campaignId, "scare", {
    id: image.id,
    messageId,
    url: image.url,
    ...(from ? { from: from.url } : {}),
    ...(scare.sting ? { sting: scare.sting } : {}),
    at: Date.now(),
  });
}
