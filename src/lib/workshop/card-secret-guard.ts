import { findCardSecret } from "@/lib/db/card-secrets";
import type { Campaign } from "@/lib/db/campaigns";
import { roleInWorkshop } from "@/lib/db/workshop-coauthors";
import type { Beat } from "@/lib/workshop/board";
import { recordsChanged } from "@/lib/workshop/record-events";

// The storyboard routes' side of a card that uses a WorldForge secret
// (src/lib/db/card-secrets.ts): saving the card writes the secret.

// A chapter's card can use a secret of the shared workshop. Its words are
// that workshop's, so a chapter's co-author who has no part in it may move
// the card, draw its arrows and unlink it, but not rewrite the secret.
export function sharedSecretRefusal(campaign: Pick<Campaign, "id">, userId: string, beat: Omit<Beat, "id">): Response | null {
  const found = beat.kind === "secret" && beat.links.secretId ? findCardSecret(campaign.id, beat.links.secretId) : null;
  if (!found || found.holderId === campaign.id || roleInWorkshop(found.holderId, userId)) return null;
  if (found.secret.title === beat.title && found.secret.notes === beat.body) return null;
  return Response.json(
    { error: "This card's words are a secret of the shared workshop, which you cannot edit. Clear the secret on the card to write your own." },
    { status: 403 },
  );
}

// WorldForge open in another tab reads the secret again.
export function worldSecretSaved(campaignId: string, secretId: string): void {
  recordsChanged(findCardSecret(campaignId, secretId)?.holderId ?? campaignId, "world");
}
