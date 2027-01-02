import { cueById } from "@/lib/ambience/catalog";
import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getCurrentLocation } from "@/lib/db/locations";
import { getCampaignMessage, listMessagesBefore, setMessageImageRequest } from "@/lib/db/messages";
import { playSound } from "@/lib/dm/table-sounds";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { calmPicture, scareReady, scaresOn } from "@/lib/dm/scare-logic";
import type { GeneratedImage, ImageRequest } from "@/lib/types";

// When each table last had a scare, for the spacing scare-logic.ts asks
// for. Kept in memory: a restart forgetting it costs one early scare.
const lastScareAt = new Map<string, number>();

// What a picture asked for as a scare becomes on its request: the flag, and
// its sound when the table plays sounds and has that one. Undefined when
// this table plays no scares, or had one too recently, and the picture is
// then an ordinary one. `spaced: false` is a person at the console, who
// decides the pacing themself.
export function scareForRequest(
  campaign: Campaign,
  asked: { scare?: boolean; sting?: string },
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
  const named = campaign.gameSettings.ambienceEnabled && asked.sting ? cueById(asked.sting) : null;
  return named?.layer === "sting" ? { sting: named.id } : {};
}

// Whether a scare asked for now would land: the table plays them and has not
// just had one. Asked before anything is spent on deciding one
// (scare-judge.ts).
export function scareCouldLand(campaign: Campaign): boolean {
  return scaresOn(campaign.settings, campaign.gameSettings.safety?.boundaries) && scareReady(lastScareAt.get(campaign.id), Date.now());
}

// Whether a sting makes a picture played with it a scare: the catalog's
// own mark on it (catalog.ts AmbienceCue.startle). Here, not in the pure
// scare-logic.ts, which the client imports without the catalog.
export function isStartleSting(cueId: string): boolean {
  const cue = cueById(cueId);
  return cue?.layer === "sting" && cue.startle === true;
}

// The pictures a connected agent program asked for, by table, until its
// turn ends: its generate_image and play_sting arrive as separate calls
// (src/lib/dm/invoke.ts), so the sting finds the picture here.
const agentPictures = new Map<string, { turnId: string; messageId: string }>();

export function noteAgentPicture(campaignId: string, turnId: string, messageId: string) {
  agentPictures.set(campaignId, { turnId, messageId });
}

// A Game Master model's startling sting with a picture in the same turn is
// the scare (isStartleSting above): the picture lands on every
// screen, and the sting lands with it instead of now. True when the sting
// was taken so; play_sting then plays nothing itself.
//
// The model's own loop holds its picture on the turn until the turn ends
// (turn.imageArgs), and a sting sent with it or after it is read here. A
// connected agent program's picture is already on its passage, waiting on
// the queue, and turns into a scare there. A sting before the picture has
// played by the time the picture is asked for, and the picture stays an
// ordinary one.
export function takeStartleSting(campaign: Campaign, turn: DmTurn | undefined, cueId: string): boolean {
  if (!turn || turn.actor !== "ai" || !isStartleSting(cueId) || !campaign.gameSettings.ambienceEnabled) {
    return false;
  }
  if (!scaresOn(campaign.settings, campaign.gameSettings.safety?.boundaries) || !scareReady(lastScareAt.get(campaign.id), Date.now())) {
    return false;
  }
  if (turn.imageArgs?.prompt) {
    // The turn's picture is only painted with Auto scenes on (turn.ts
    // finalize); without them there is no picture for the sting to land with.
    if (turn.imageArgs.sting || !campaign.settings.autoImages) {
      return false;
    }
    turn.imageArgs = { ...turn.imageArgs, scare: true, sting: cueId };
    return true;
  }
  const asked = agentPictures.get(campaign.id);
  if (asked?.turnId !== turn.id) {
    return false;
  }
  const message = getCampaignMessage(asked.messageId);
  const request = message?.imageRequest;
  if (!message || !request?.needed || message.generatedImage) {
    return false;
  }
  // Asked for as a scare already: this sting is its sound.
  const scare = request.scare ? { sting: cueId } : scareForRequest(campaign, { scare: true, sting: cueId });
  if (!scare || !setMessageImageRequest(asked.messageId, { ...request, scare })) {
    return false;
  }
  agentPictures.delete(campaign.id);
  const updated = getCampaignMessage(asked.messageId);
  if (updated) {
    publishPersisted(campaign.id, "message_updated", { message: updated });
  }
  return true;
}

// Whether the table still plays scares when the picture is ready. A paint
// takes a minute; a table that switched them off, or became a family table,
// in that minute has said it wants none, and the picture lands quietly.
export function scaresStillOn(campaignId: string): boolean {
  const campaign = getCampaignById(campaignId);
  return Boolean(campaign && scaresOn(campaign.settings, campaign.gameSettings.safety?.boundaries));
}

// The scene's last picture, for a scare that changes it (scare-logic.ts
// calmPicture). Read when the scare starts painting.
export function calmPictureFor(campaignId: string, messageId: string): GeneratedImage | null {
  const message = getCampaignMessage(messageId);
  if (!message) {
    return null;
  }
  const { messages } = listMessagesBefore(campaignId, message.seq, 40);
  const earlier = messages.filter((line) => line.authorType === "dm").reverse();
  return calmPicture(earlier, getCurrentLocation(campaignId)?.updatedAt ?? null) ?? null;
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

// A sting a scare took and then could not use (the spacing ran out between
// the call and the turn's end): it plays now, as play_sting would have.
export function playHeldSting(campaignId: string, cueId: string) {
  playSound(campaignId, cueId, "gm");
}
