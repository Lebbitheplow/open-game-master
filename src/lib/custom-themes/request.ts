import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { customThemeDefinitionSchema, customThemeNameSchema, customThemePictures, type CustomThemeDefinition } from "@/lib/custom-themes/definition";
import { customThemeLook } from "@/lib/custom-themes/look";
import { getCustomTheme, type CustomTheme } from "@/lib/db/custom-themes";
import { getWorkshopForEditor } from "@/lib/db/workshops";
import { mayReadMedia } from "@/lib/media-access";

// What the theme routes share: whose workshop it is, what may be written and
// what the editor is sent back.

export const themeWriteSchema = z.object({ name: customThemeNameSchema, definition: customThemeDefinitionSchema });

export async function ownWorkshop(workshopId: string) {
  const user = await currentUser();
  if (!user) return { response: unauthorized() } as const;
  const workshop = getWorkshopForEditor(workshopId, user.id);
  if (!workshop) return { response: Response.json({ error: "Workshop not found." }, { status: 404 }) } as const;
  return { user, workshop } as const;
}

export async function ownWorkshopTheme(workshopId: string, themeId: string) {
  const own = await ownWorkshop(workshopId);
  if ("response" in own) return { response: own.response } as const;
  const theme = getCustomTheme(themeId);
  if (!theme || theme.campaignId !== own.workshop.id) return { response: Response.json({ error: "Theme not found." }, { status: 404 }) } as const;
  return { ...own, theme } as const;
}

// Only a picture this account may open: a path typed in could otherwise lend
// a theme another table's art, and through it open that art to this one's
// players. A picture the theme already names passed this when it was added.
export function unreadablePicture(user: Parameters<typeof mayReadMedia>[0], definition: CustomThemeDefinition, before?: CustomThemeDefinition): boolean {
  const known = new Set(before ? customThemePictures(before) : []);
  return customThemePictures(definition).some((path) => !known.has(path) && !mayReadMedia(user, path));
}

export const themeForEditor = (theme: CustomTheme) => ({
  id: theme.id,
  name: theme.name,
  definition: theme.definition,
  updatedAt: theme.updatedAt,
  look: customThemeLook(theme),
});
export type EditorTheme = ReturnType<typeof themeForEditor>;
