import { NO_PICTURE, type CustomThemeDefinition, type CustomThemeSlot } from "@/lib/custom-themes/definition";

// One picture put into a theme, taken out of it (NO_PICTURE) or given back to
// the original (null). Applied to the definition as it is when the upload
// ends, never as it was when the file was chosen: colours picked and other
// pictures uploaded meanwhile stay.
export type PictureChange = { url: string; frameSlice?: number } | typeof NO_PICTURE | null;

export function withPicture(now: CustomThemeDefinition, set: "art" | "artDay", slot: CustomThemeSlot, picture: PictureChange, originalHasCorners: boolean): { definition: CustomThemeDefinition; cornersOff: boolean } {
  const next: CustomThemeDefinition = { ...now, [set]: { ...now[set] } };
  const kept = picture && picture !== NO_PICTURE ? picture : null;
  if (picture === null) delete next[set][slot];
  else next[set][slot] = kept ? kept.url : NO_PICTURE;
  let cornersOff = false;
  if (set === "art" && slot === "frame") {
    next.frameSlice = kept?.frameSlice;
    // The original's corner pieces were painted for the frame that just went,
    // and come back with it.
    if (kept && originalHasCorners && !next.art.corner) {
      next.art.corner = NO_PICTURE;
      cornersOff = true;
    } else if (picture === null && next.art.corner === NO_PICTURE) {
      delete next.art.corner;
    }
  }
  return { definition: next, cornersOff };
}
