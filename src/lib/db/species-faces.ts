import { getHomebrewById } from "@/lib/db/homebrew";
import { variantUrl, type VariantWidth } from "@/lib/image-variant-url";
import { readSpeciesPictures, speciesPictureFor } from "@/lib/homebrew/species-pictures-logic";
import { sharesPlaceWith } from "@/lib/media-access";
import { characterPlaceholder, type CharacterLook } from "@/lib/placeholders";
import { getDatabase } from "@/lib/db/core";

// The face a hero of a workshop species wears when they have no portrait of
// their own (issue 1375): the species' picture for their look, or the plate
// they would have drawn without one, read as the species' published parent
// when it was copied from one ("hill-dwarf" draws the hill dwarf).
//
// `viewer` says who is looking: an account (the face route) sees a species'
// pictures only when it shares a table with the species' author, as the
// file route lets it (src/lib/media-access.ts); a campaign (the home tiles,
// drawn for its members) sees them when the author belongs to it.
type FaceViewer = { userId: string } | { campaignId: string };

function belongsTo(userId: string, campaignId: string): boolean {
  return Boolean(
    getDatabase()
      .prepare(
        `SELECT 1 FROM campaigns WHERE id = ? AND (owner_user_id = ? OR id IN (SELECT campaign_id FROM campaign_members WHERE user_id = ?))`,
      )
      .get(campaignId, userId, userId),
  );
}

export function speciesFace(viewer: FaceViewer, homebrewId: string, look: CharacterLook, width: VariantWidth = 256): string {
  const entry = getHomebrewById(homebrewId);
  const species = entry?.kind === "race" ? entry : null;
  const parentRace = typeof species?.data.parentRace === "string" ? species.data.parentRace : "";
  const fallback = characterPlaceholder({ ...look, race: parentRace });
  if (!species) {
    return fallback;
  }
  const sees = "userId" in viewer ? sharesPlaceWith(viewer.userId, species.userId) : belongsTo(species.userId, viewer.campaignId);
  if (!sees) {
    return fallback;
  }
  const picture = speciesPictureFor(readSpeciesPictures(species.data.pictures), look.gender);
  return picture ? variantUrl(picture, width) : fallback;
}
