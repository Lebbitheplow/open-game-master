import {
  appearanceDefinition,
  definitionArtStyle,
  modeArt,
  type AppearanceDefinition,
  type AppearanceTheme,
  type ThemeArt,
  type ThemeBrightness,
} from "@/lib/appearance-themes";
import { CUSTOM_THEME_SLOTS, NO_PICTURE, type CustomThemeDefinition } from "@/lib/custom-themes/definition";
import { themeMaterials, themePalette } from "@/lib/custom-themes/palette";

// A custom theme worked out in full: the variables a page lays on <html> for
// each brightness. The server works it out, so the page every player loads
// carries no colour code, and the workshop's editor uses the same function
// for its sample.
export type CustomThemeLook = {
  id: string;
  name: string;
  // The built-in theme it was copied from. Its shapes and sizes stay, so the
  // page keeps wearing that theme's name underneath.
  base: AppearanceTheme;
  // True once the colours are the player's own: the original's tuned lights
  // and fills are then put aside (styles/custom-themes.css).
  recolored: boolean;
  // The pieces of the border that are the player's own, as "frame corner":
  // the original's sizes were fitted to its own art and no longer apply.
  own: string;
  // Moves with every change, so a page knows a refreshed copy from the one
  // it is already wearing.
  version: string;
  dark: Record<string, string>;
  light: Record<string, string>;
  // The server it was made on (its instance id), set by /api/themes. The apps
  // keep one storage for every server they enter, and a look worn on one is
  // not worn on another: its id and its pictures are that server's.
  server?: string;
};

// The picture each slot ends up with. The player's own picture also takes the
// place of the original's daytime one, which was painted to match what it
// replaced; and the original's separate lower corners go with its corner.
export function customThemeArt(definition: CustomThemeDefinition): Pick<AppearanceDefinition, "art" | "artDay" | "cornerScale" | "frameSlice"> {
  const original: AppearanceDefinition = appearanceDefinition(definition.base);
  const art: ThemeArt = { ...original.art };
  const artDay: ThemeArt = { ...original.artDay };
  const put = (into: ThemeArt, slot: keyof ThemeArt, path: string) => {
    into[slot] = path === NO_PICTURE ? undefined : path;
  };
  const ownCorner = Boolean(definition.art.corner || definition.artDay.corner);
  if (ownCorner) {
    for (const set of [art, artDay]) {
      delete set.cornerLower;
      delete set.cornerLowerLobby;
    }
  }
  for (const slot of CUSTOM_THEME_SLOTS) {
    const night = definition.art[slot];
    if (night) {
      put(art, slot, night);
      delete artDay[slot];
    }
    const day = definition.artDay[slot];
    if (day) put(artDay, slot, day);
  }
  return {
    art,
    artDay,
    // A cropped corner is a piece of the original's frame.
    cornerScale: ownCorner ? undefined : original.cornerScale,
    frameSlice: definition.art.frame || definition.artDay.frame ? (definition.frameSlice ?? 22) : original.frameSlice,
  };
}

const FRAME_SIZES = [
  "--theme-table-frame-width", "--theme-table-frame-width-small", "--theme-lobby-frame-width", "--theme-lobby-frame-width-small",
  "--theme-lobby-ornament-inset", "--theme-lobby-ornament-inset-small",
] as const;
const ownPieces = ({ art, artDay }: CustomThemeDefinition) => (["frame", "corner"] as const).filter((slot) => art[slot] || artDay[slot]);

export function customThemeStyle(definition: CustomThemeDefinition, mode: ThemeBrightness): Record<string, string> {
  const pieces = customThemeArt(definition);
  const style: Record<string, string> = { ...definitionArtStyle(pieces, modeArt(pieces, mode)) };
  // When only the bottom changes, keep the original upper fittings and sizes.
  // A wide Meltdown lobby otherwise paints its downspout over the new piece.
  if (pieces.art?.cornerLowerLobby && (definition.art.cornerLower || (mode === "light" && definition.artDay.cornerLower))) {
    style["--theme-art-corner-lower-lobby"] = style["--theme-corner-lower-image"];
  }
  // "initial" hands a size back to the shared stylesheet's own default.
  if (ownPieces(definition).includes("frame")) {
    for (const size of FRAME_SIZES) style[size] = "initial";
  }
  if (!definition.colors) return style;
  // What a painting carries stays night in the day theme too.
  const night = themePalette(definition.colors, "dark");
  for (const [name, value] of Object.entries(night)) style[name.replace(/^--(color-)?/, "--theme-night-")] = value;
  return { ...style, ...(mode === "dark" ? night : themePalette(definition.colors, mode)), ...themeMaterials(definition.colors) };
}

export function customThemeLook(theme: { id: string; name: string; definition: CustomThemeDefinition; updatedAt: string }): CustomThemeLook {
  const { definition } = theme;
  return {
    id: theme.id,
    name: theme.name,
    base: definition.base,
    recolored: Boolean(definition.colors),
    own: ownPieces(definition).join(" "),
    version: theme.updatedAt,
    dark: customThemeStyle(definition, "dark"),
    light: customThemeStyle(definition, "light"),
  };
}