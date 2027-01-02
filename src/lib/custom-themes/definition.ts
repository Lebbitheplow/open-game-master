import { z } from "zod";
import { APPEARANCE_THEME_IDS } from "@/lib/appearance-themes";
import { isUploadedImagePath } from "@/lib/uploads";
import { isThemeColor } from "@/lib/custom-themes/palette";

// What a player's own theme is made of (docs/custom-themes.md). A theme is a
// copy of a built-in one that says only what it changed: no colours means the
// original's, and a slot left out means the original's picture. Only two
// colours and files this server stored are ever accepted, never styling code.

export const CUSTOM_THEME_SLOTS = ["texture", "frame", "backdrop", "corner", "cornerLower"] as const;
export type CustomThemeSlot = (typeof CUSTOM_THEME_SLOTS)[number];
export const NO_PICTURE = "none";
export const MAX_THEMES_PER_WORKSHOP = 40;

const color = z.string().trim().toLowerCase().refine(isThemeColor);
const picture = z.union([z.literal(NO_PICTURE), z.string().refine(isUploadedImagePath)]);
const pictures = z.object({ texture: picture, frame: picture, backdrop: picture, corner: picture, cornerLower: picture }).partial();

export const customThemeDefinitionSchema = z.object({
  base: z.enum(APPEARANCE_THEME_IDS),
  colors: z.object({ surface: color, accent: color }).nullable().default(null),
  art: pictures.default({}),
  // Shown in the light theme instead of the same slot above.
  artDay: pictures.default({}),
  // How far in from each edge the frame's cut falls, as a percent of the
  // picture. Measured by the editor when a frame is uploaded.
  frameSlice: z.number().min(5).max(35).optional(),
});
export type CustomThemeDefinition = z.infer<typeof customThemeDefinitionSchema>;

export const customThemeNameSchema = z.string().trim().min(1).max(60);

// The pictures a definition names, for the ownership check and the bundle.
export function customThemePictures(definition: Pick<CustomThemeDefinition, "art" | "artDay">): string[] {
  const named = [...Object.values(definition.art), ...Object.values(definition.artDay)];
  return [...new Set(named.filter((path): path is string => Boolean(path) && path !== NO_PICTURE))];
}