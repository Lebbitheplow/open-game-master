import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { isAppearanceTheme } from "@/lib/appearance-themes";
import { CUSTOM_THEME_SLOTS, customThemeDefinitionSchema, NO_PICTURE, type CustomThemeSlot } from "@/lib/custom-themes/definition";
import { compareNames, textKey } from "@/lib/language/text-logic";
import { decodeBundleImage, type BundleImage, type WorkshopBundle } from "@/lib/workshop/bundle";
import { dedupeName } from "@/lib/workshop/import";

// Both halves of carrying a workshop's visual themes in a bundle
// (docs/custom-themes.md), split from workshop-bundle.ts and its export to
// keep those under the project's 500-line cap. A slot's picture travels as a
// data URL like every other; one that could not be read is left out, and the
// theme shows the built-in theme's picture there.

type BundleTheme = WorkshopBundle["themes"][number];
type SlotPictures = Partial<Record<CustomThemeSlot, string>>;

export function themesForBundle(workshopId: string, loadImage: (path: string) => string): BundleTheme[] {
  const rows = getDatabase().prepare(`SELECT name, definition_json FROM campaign_themes WHERE campaign_id = ?`).all(workshopId) as Array<{ name: string; definition_json: string }>;
  const pictures = (slots: SlotPictures) =>
    Object.fromEntries(
      Object.entries(slots).flatMap(([slot, path]) => {
        const picture = path === NO_PICTURE ? NO_PICTURE : loadImage(path);
        return picture ? [[slot, picture]] : [];
      }),
    );
  return rows
    .sort((a, b) => compareNames(a.name, b.name))
    .flatMap((row) => {
      const parsed = customThemeDefinitionSchema.safeParse(parseJson<unknown>(row.definition_json, {}));
      if (!parsed.success) return [];
      const { base, colors, frameSlice, art, artDay } = parsed.data;
      return [{ name: row.name, base, colors, frameSlice: frameSlice ?? null, art: pictures(art), artDay: pictures(artDay) }];
    });
}

export type DecodedThemes = Array<{ art: Partial<Record<CustomThemeSlot, BundleImage>>; artDay: Partial<Record<CustomThemeSlot, BundleImage>> }>;

export function decodeBundleThemes(themes: BundleTheme[]): DecodedThemes {
  const decode = (slots: SlotPictures) =>
    Object.fromEntries(
      CUSTOM_THEME_SLOTS.flatMap((slot) => {
        const picture = slots[slot] && slots[slot] !== NO_PICTURE ? decodeBundleImage(slots[slot]) : null;
        return picture ? [[slot, picture]] : [];
      }),
    );
  return themes.map((theme) => ({ art: decode(theme.art), artDay: decode(theme.artDay) }));
}

export const decodedThemeImages = (themes: DecodedThemes): BundleImage[] => themes.flatMap((theme) => [...Object.values(theme.art), ...Object.values(theme.artDay)]);

// Each theme's pictures as the paths they were written under.
export type ThemePaths = Array<{ art: SlotPictures; artDay: SlotPictures }>;
export function saveThemePictures(themes: DecodedThemes, save: (image: BundleImage | null) => string): ThemePaths {
  const paths = (slots: Partial<Record<CustomThemeSlot, BundleImage>>) =>
    Object.fromEntries(Object.entries(slots).map(([slot, image]) => [slot, save(image)]).filter(([, path]) => path)) as SlotPictures;
  return themes.map((theme) => ({ art: paths(theme.art), artDay: paths(theme.artDay) }));
}

export function writeBundleThemes(workshopId: string, themes: BundleTheme[], saved: ThemePaths): number {
  const insert = getDatabase().prepare(`INSERT INTO campaign_themes (id, campaign_id, name, definition_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`);
  const now = nowIso();
  const taken = new Set<string>();
  const none = (slots: SlotPictures) => Object.fromEntries(Object.entries(slots).filter(([, picture]) => picture === NO_PICTURE));
  themes.forEach((theme, index) => {
    const definition = customThemeDefinitionSchema.safeParse({
      // A theme this server does not have yet (a bundle from a newer one)
      // still arrives with its colours and its own pictures.
      base: isAppearanceTheme(theme.base) ? theme.base : "arcane",
      colors: theme.colors,
      frameSlice: theme.frameSlice ?? undefined,
      art: { ...none(theme.art), ...saved[index]?.art },
      artDay: { ...none(theme.artDay), ...saved[index]?.artDay },
    });
    if (!definition.success) return;
    const name = dedupeName(theme.name, taken);
    taken.add(textKey(name));
    insert.run(crypto.randomUUID(), workshopId, name, JSON.stringify(definition.data), now, now);
  });
  return themes.length;
}
