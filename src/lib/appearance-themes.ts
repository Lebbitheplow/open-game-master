// Visual identity is independent of brightness and the campaign's story theme.
// This catalog is safe to import in both client components and server schemas.
import type { CustomThemeChoice } from "@/lib/custom-themes/client";
import type { Genre } from "@/lib/schemas/game-settings-options";

export const APPEARANCE_ICONS = ["sparkles", "leaf", "church", "flame", "shield", "waves", "anvil", "eye", "snowflake", "chain", "flower", "cog", "circuit", "wrench", "lamp", "zap", "blinds", "ghost", "bone", "bot", "radiation"] as const;
export type AppearanceIcon = (typeof APPEARANCE_ICONS)[number];
export const THEME_ART_SLOTS = {
  texture: "--theme-art-texture",
  frame: "--theme-art-frame",
  corner: "--theme-art-corner",
  // Optional: the bottom-left corner as painted, for a piece with an up in
  // it. Without it the lower corners are `corner` flipped top to bottom.
  cornerLower: "--theme-art-corner-lower",
  // Optional: another lower piece for the lobby, where the page leaves room
  // outside the frame. The theme's stylesheet says when it is shown.
  cornerLowerLobby: "--theme-art-corner-lower-lobby",
  backdrop: "--theme-art-backdrop",
} as const;
export type ThemeArt = Partial<Record<keyof typeof THEME_ART_SLOTS, string>>;
export interface AppearanceDefinition {
  id: string;
  name: string;
  description: string;
  icon: AppearanceIcon;
  genres?: readonly Genre[];
  // Genres the look fits without being their default. A theme may suit several.
  suits?: readonly Genre[];
  // Plain surfaces replace the app's original celestial furniture.
  baseStyle?: "celestial" | "plain";
  // A scaled corner reads the top-left 1/scale portion along each image axis.
  cornerScale?: number;
  frameSlice?: number;
  art?: ThemeArt;
  // Day artwork: a slot given here replaces the same slot of `art` while the
  // brightness is light. The corner crop and frame slice serve both sets.
  artDay?: ThemeArt;
}
export type ThemeBrightness = "dark" | "light";

// Add a theme here once. Schema IDs, both pickers and validation use this list.
// See docs/appearance-themes.md for palette, artwork and preview requirements.
export const APPEARANCE_THEMES = [
  {
    id: "arcane", name: "Arcane", description: "Observatory stone, celestial brass, and amethyst fittings.", icon: "sparkles", suits: ["high_fantasy", "dark_fantasy"],
    baseStyle: "celestial",
    art: {
      texture: "/assets/themes/arcane/indigo-stone-v1.webp",
      frame: "/assets/themes/arcane/celestial-brass-frame-v2.webp",
      corner: "/assets/themes/arcane/astral-brass-clasp-v1.webp",
      backdrop: "/assets/themes/arcane/astral-observatory-v1.webp",
    },
    artDay: {
      texture: "/assets/themes/arcane/lavender-marble-v1.webp",
      frame: "/assets/themes/arcane/sunlit-brass-frame-v2.webp",
      corner: "/assets/themes/arcane/sunlit-brass-clasp-v1.webp",
      backdrop: "/assets/themes/arcane/morning-observatory-v1.webp",
    },
    frameSlice: 12.77,
  },
  {
    id: "woodland", name: "Ancient Woodland", description: "Carved oak, living ivy, and moonflowers among autumn leaves.", icon: "leaf", suits: ["high_fantasy"],
    // The slice is the rail's own painted width, so the oak fills its strip.
    frameSlice: 11.22,
    art: {
      texture: "/assets/themes/woodland/oak-grain-v1.webp",
      frame: "/assets/themes/woodland/ivy-oak-frame-v2.webp",
      corner: "/assets/themes/woodland/autumn-moonflower-corner-v2.webp",
      backdrop: "/assets/themes/woodland/elderwood-canopy-v1.webp",
    },
  },
  {
    id: "gothic", name: "Gothic", description: "Cathedral stone, silver tracery, and garnet glass.", icon: "church", suits: ["dark_fantasy"],
    genres: ["dark_fantasy"],
    art: {
      texture: "/assets/themes/gothic/cathedral-slate-v1.webp",
      frame: "/assets/themes/gothic/cathedral-iron-frame-v1.webp",
      corner: "/assets/themes/gothic/rose-window-briar-v1.webp",
      backdrop: "/assets/themes/gothic/moonlit-cloister-v1.webp",
    },
  },
  {
    id: "hearth", name: "Hearth & Haven", description: "Warm parchment, crafted oak, and welcoming amber lamplight.", icon: "flame", suits: ["high_fantasy"],
    art: {
      texture: "/assets/themes/hearth/honey-oak-v1.webp",
      frame: "/assets/themes/hearth/carved-oak-frame-v1.webp",
      corner: "/assets/themes/hearth/oak-brass-strap-hinge-v1.webp",
      backdrop: "/assets/themes/hearth/fireside-haven-v1.webp",
    },
  },
  {
    id: "kingdoms", name: "High Kingdoms", description: "Ivory vellum and gilt heraldry by day; royal blue damask by candlelight at night.", icon: "shield", suits: ["high_fantasy"],
    art: {
      texture: "/assets/themes/kingdoms/royal-blue-damask-v1.webp",
      frame: "/assets/themes/kingdoms/illuminated-heraldry-frame-v1.webp",
      corner: "/assets/themes/kingdoms/wheat-rosette-gilt-scroll-v1.webp",
      backdrop: "/assets/themes/kingdoms/candlelit-council-hall-v2.webp",
    },
    artDay: {
      texture: "/assets/themes/kingdoms/ivory-vellum-v1.webp",
      backdrop: "/assets/themes/kingdoms/royal-council-hall-v1.webp",
    },
  },
  {
    id: "tide", name: "Sunken Tide", description: "Sea-glass teal and pale driftwood by day; soaked timber and a moonlit shrine at night.", icon: "waves", suits: ["high_fantasy"],
    art: {
      texture: "/assets/themes/tide/soaked-driftwood-v1.webp",
      frame: "/assets/themes/tide/kelp-soaked-timber-frame-v1.webp",
      corner: "/assets/themes/tide/shell-moonlit-clasp-v1.webp",
      backdrop: "/assets/themes/tide/moonlit-shrine-v1.webp",
    },
    artDay: {
      texture: "/assets/themes/tide/driftwood-v1.webp",
      frame: "/assets/themes/tide/kelp-driftwood-frame-v1.webp",
      corner: "/assets/themes/tide/shell-bronze-clasp-v1.webp",
      backdrop: "/assets/themes/tide/tide-shrine-v1.webp",
    },
  },
  {
    id: "forge", name: "Deep Forge", description: "Dark basalt, hammered bronze, and ember light.", icon: "anvil", suits: ["high_fantasy", "dark_fantasy"],
    art: {
      texture: "/assets/themes/forge/basalt-v1.webp",
      frame: "/assets/themes/forge/bronze-band-frame-v1.webp",
      corner: "/assets/themes/forge/ember-plate-corner-v1.webp",
      backdrop: "/assets/themes/forge/forge-hall-v1.webp",
    },
  },
  {
    id: "depths", name: "Unquiet Depths", description: "A case file gone wrong by day; what it found, coiled in drowned stone, by night.", icon: "eye", suits: ["horror", "mystery"],
    // Each rail is one long painted strip, so its corners are a small share
    // of the image and the stretched middle repeats only every 8 rail widths.
    frameSlice: 10,
    art: {
      texture: "/assets/themes/depths/wet-stone-v1.webp",
      frame: "/assets/themes/depths/cracked-stone-frame-v4.webp",
      corner: "/assets/themes/depths/slit-eye-coil-v3.webp",
      backdrop: "/assets/themes/depths/drowned-abyss-v2.webp",
    },
    artDay: {
      texture: "/assets/themes/depths/manila-card-v1.webp",
      frame: "/assets/themes/depths/case-file-frame-v2.webp",
      corner: "/assets/themes/depths/ring-slit-seal-v2.webp",
      backdrop: "/assets/themes/depths/case-gone-wrong-v2.webp",
    },
  },
  {
    id: "frost", name: "Frostbound", description: "Blue-white ice, pale steel, and aurora light.", icon: "snowflake", suits: ["high_fantasy"],
    art: {
      texture: "/assets/themes/frost/rimed-steel-v1.webp",
      frame: "/assets/themes/frost/rimed-steel-frame-v1.webp",
      corner: "/assets/themes/frost/frost-crystal-boss-v1.webp",
      backdrop: "/assets/themes/frost/aurora-pass-v1.webp",
    },
  },
  {
    id: "inferno", name: "Inferno", description: "Obsidian, black iron chain, and a crimson glow at night; an ash-white waste under a red sun by day.", icon: "chain", suits: ["high_fantasy", "dark_fantasy"],
    art: {
      texture: "/assets/themes/inferno/obsidian-v1.webp",
      frame: "/assets/themes/inferno/iron-chain-frame-v1.webp",
      corner: "/assets/themes/inferno/gem-ring-corner-v1.webp",
      backdrop: "/assets/themes/inferno/brimstone-cavern-v1.webp",
    },
    // The same ground the morning after: white ash over the black glass, a
    // dull red sun, and crimson left only in the cracks. The iron holds.
    artDay: {
      texture: "/assets/themes/inferno/cracked-ash-v2.webp",
      backdrop: "/assets/themes/inferno/ash-waste-v2.webp",
    },
    // The frame's rail with its spikes is 13% of its side and the corner gems
    // reach 16%: at the default 22% the rail showed at a third of its band.
    frameSlice: 16,
  },
  {
    id: "fey", name: "Twilight Court", description: "Dusk rose, gossamer thread, and pearl silverwork.", icon: "flower", suits: ["high_fantasy"],
    // A plain rail of pearl silver round a channel of wine enamel; the moth
    // and blossom sit only at the corners. The slice is the rail's own width,
    // so no strip of bare texture is left between the rail and the panel.
    frameSlice: 14.45,
    art: {
      texture: "/assets/themes/fey/gossamer-silk-v1.webp",
      frame: "/assets/themes/fey/pearl-enamel-frame-v2.webp",
      corner: "/assets/themes/fey/luna-moth-corner-v2.webp",
      backdrop: "/assets/themes/fey/dusk-glade-v1.webp",
    },
  },
  {
    id: "brassworks", name: "Brassworks", description: "Brass pipework and meshed gears, oxblood leather, and green gauge glass.", icon: "cog", suits: ["steampunk"],
    // The brass pipework is the same by day; the page under it changes from
    // the engine hall's leather to the drawing office's linen.
    art: {
      texture: "/assets/themes/brassworks/oxblood-leather-v1.webp",
      frame: "/assets/themes/brassworks/brass-pipe-frame-v1.webp",
      corner: "/assets/themes/brassworks/porthole-gears-corner-v3.webp",
      backdrop: "/assets/themes/brassworks/engine-hall-gears-v2.webp",
    },
    artDay: {
      texture: "/assets/themes/brassworks/drawing-linen-v1.webp",
      backdrop: "/assets/themes/brassworks/drawing-office-gears-v2.webp",
    },
  },
  {
    id: "neon", name: "Neon District", description: "Black glass, magenta and cyan tube signs, and brushed steel.", icon: "circuit", suits: ["cyberpunk"],
    art: {
      texture: "/assets/themes/neon/black-glass-v1.webp",
      frame: "/assets/themes/neon/tube-channel-frame-v1.svg",
      corner: "/assets/themes/neon/junction-box-corner-v1.webp",
      backdrop: "/assets/themes/neon/rain-street-v1.webp",
    },
    artDay: {
      frame: "/assets/themes/neon/tube-channel-frame-day-v1.svg",
      corner: "/assets/themes/neon/junction-box-corner-day-v1.webp",
      backdrop: "/assets/themes/neon/overcast-street-v1.webp",
    },
  },
  {
    id: "wasteland", name: "Wasteland", description: "Roll-cage tube, tyre tread and chain: the desert road by day, the convoy's fires by night.", icon: "wrench", suits: ["post_apocalyptic"],
    // The machine-built frame and corner serve both modes: the same rig at
    // noon and by firelight. The ground under the panels and the view change:
    // canvas and the storm road by day, steel and the convoy camp by night.
    // The slice is cut at the tube's elbow, so the tube fills the rail. The
    // corner piece covers the elbow everywhere but the picker.
    frameSlice: 13,
    art: {
      texture: "/assets/themes/wasteland/cooled-steel-v1.webp",
      frame: "/assets/themes/wasteland/roll-cage-frame-v2.webp",
      corner: "/assets/themes/wasteland/salvage-wheel-corner-v1.webp",
      backdrop: "/assets/themes/wasteland/convoy-fires-v1.webp",
    },
    artDay: {
      texture: "/assets/themes/wasteland/bleached-canvas-v1.webp",
      backdrop: "/assets/themes/wasteland/dust-storm-road-v1.webp",
    },
  },
  {
    id: "gaslight", name: "Gaslight", description: "Black iron railings, wet slate, and gas lamps burning gold in the fog.", icon: "lamp", suits: ["mystery"],
    // The rail is a moulded bar of black cast iron with a gilt line, filling the
    // outer 5% of the frame edge to edge: a margin beside the iron shows as a
    // grey strip. Each side holds one riveted collar and repeats along the page.
    // A longer side with more collars repeats too few times to fit, and the
    // browser stretches its rivets to ovals; closer collars would show from
    // behind the lanterns' brackets.
    frameSlice: 5,
    // Night is the street itself: wet slate for the page and the lamps burning
    // in the fog. A street lantern has an up, so the theme paints two corner
    // pieces: one hanging from the top rail, one standing on the bottom rail.
    art: {
      texture: "/assets/themes/gaslight/wet-slate-v1.webp",
      frame: "/assets/themes/gaslight/iron-rail-frame-v2.webp",
      corner: "/assets/themes/gaslight/street-lantern-lit-v4.webp",
      cornerLower: "/assets/themes/gaslight/standing-lantern-lit-v2.webp",
      backdrop: "/assets/themes/gaslight/lamplit-street-v1.webp",
    },
    // The same street on a grey morning with the gas turned off: pale stone
    // for the page, the lanterns unlit, the terraces fading into white fog.
    artDay: {
      texture: "/assets/themes/gaslight/fog-stone-v1.webp",
      corner: "/assets/themes/gaslight/street-lantern-unlit-v5.webp",
      cornerLower: "/assets/themes/gaslight/standing-lantern-unlit-v3.webp",
      backdrop: "/assets/themes/gaslight/fog-morning-street-v1.webp",
    },
  },
  {
    id: "galvanic", name: "Galvanic", description: "Lightning bottled in glass, between coils of copper wire.", icon: "zap", suits: ["steampunk"],
    // Each rail is a glass tube of lightning about 5% of the frame wide and
    // the coil at each corner fills 9% of the side, so a tiled rail repeats
    // only every nine rail widths. The frame has no separate corner piece
    // and serves both modes.
    frameSlice: 9,
    // Night is the workshop at work: bakelite under the panels, lightning
    // jumping between the coils.
    art: {
      texture: "/assets/themes/galvanic/dark-bakelite-v1.webp",
      frame: "/assets/themes/galvanic/lightning-tube-frame-v1.webp",
      backdrop: "/assets/themes/galvanic/storm-workshop-night-v1.webp",
    },
    // Day is the same room with the coils quiet: pale beech under the
    // panels, the lightning still in its tubes.
    artDay: {
      texture: "/assets/themes/galvanic/pale-beech-v1.webp",
      backdrop: "/assets/themes/galvanic/storm-workshop-morning-v1.webp",
    },
  },
  {
    id: "noir", name: "Noir", description: "Black lacquer and nickel, light through the blinds, and one red rose.", icon: "blinds", suits: ["mystery", "cyberpunk"],
    // The rail is a black lacquer band between two nickel beads in the outer
    // 10% of the frame; its mitre ends at 10%, so the slice sits just past it.
    frameSlice: 11,
    // The lacquer rail serves both modes and meets in a plain mitre: the
    // theme has no corner piece. Night is the
    // office by streetlight through the blinds, on black blotter.
    art: {
      texture: "/assets/themes/noir/black-blotter-v1.webp",
      frame: "/assets/themes/noir/ebony-nickel-frame-v1.webp",
      backdrop: "/assets/themes/noir/office-by-streetlamp-v1.webp",
    },
    // Day is the same office on an overcast morning: white bond paper and
    // the blinds' shadows in grey.
    artDay: {
      texture: "/assets/themes/noir/white-bond-v1.webp",
      backdrop: "/assets/themes/noir/office-by-morning-v1.webp",
    },
  },
  {
    id: "manor", name: "Haunted Manor", description: "Dark house timber crowded with bloodshot eyes, faces screaming through nailed black cloth, and faded rose wallpaper.", icon: "ghost", suits: ["horror"],
    genres: ["horror"],
    // The rail is house timber with eyes opening in it, each rail stitched
    // from two painted lengths so no eye comes round again for about twelve
    // rail widths. Each corner is a block of nailed black cloth with a face
    // screaming through it, as painted, so all four stay the right way up:
    // the theme has no corner piece. The corner of each block that reaches into
    // the page is cut away in a curve, flush with the rails. The block ends at
    // 9.53% of the side.
    frameSlice: 9.53,
    art: {
      texture: "/assets/themes/manor/night-wallpaper-v1.webp",
      frame: "/assets/themes/manor/watching-timber-frame-v1.webp",
      backdrop: "/assets/themes/manor/moonlit-hall-v1.webp",
    },
    // The same hall on a grey morning: the wallpaper's own faded cream and
    // rose, the candle out. The timber and the eyes do not change.
    artDay: {
      texture: "/assets/themes/manor/faded-rose-wallpaper-v1.webp",
      backdrop: "/assets/themes/manor/grey-morning-hall-v1.webp",
    },
  },
  {
    id: "ossuary", name: "Ossuary", description: "Black cloth, tallow candles, and a rope of dead arms clutching screaming skulls with sickly green fire in their eyes.", icon: "bone", suits: ["horror"],
    // The rail is a rope twisted from torn-off arms, one length of two arms
    // turned into all four sides, and each corner is a screaming skull held
    // by the rope's last hand, as painted, so all four stay the right way
    // up. The corner block ends at 20.9% of the side, where the rope repeats.
    frameSlice: 20.9,
    // The rope serves both modes; the skulls are the frame's own corners, so
    // the theme has no corner piece. Night is
    // the crypt by tallow candles, on a black pall.
    art: {
      texture: "/assets/themes/ossuary/black-pall-v1.webp",
      frame: "/assets/themes/ossuary/skull-and-arm-rope-frame-v1.webp",
      backdrop: "/assets/themes/ossuary/candlelit-ossuary-v1.webp",
    },
    // Day is the same crypt by grey daylight: undyed linen, the candles out.
    artDay: {
      texture: "/assets/themes/ossuary/undyed-linen-v1.webp",
      backdrop: "/assets/themes/ossuary/ossuary-by-daylight-v1.webp",
    },
  },
  {
    id: "mecha", name: "Mecha", description: "Gunmetal pistons with chrome rods, a line of orange light along each, and a visor burning at every corner.", icon: "bot", suits: ["cyberpunk"],
    // Each rail is one hydraulic piston: a gunmetal cylinder with a channel of
    // orange light along it and a chrome rod out of each end. Each corner is
    // an armor block with a lit visor slit, painted in the frame, so the
    // theme has no corner piece. The rail is as thick as the block, which
    // ends at 11.03% of the side: the build repeats one length of each
    // cylinder three times over, so a rail shows a few long pistons.
    frameSlice: 11.03,
    art: {
      texture: "/assets/themes/mecha/deck-plate-v1.webp",
      frame: "/assets/themes/mecha/piston-rail-frame-v1.webp",
      backdrop: "/assets/themes/mecha/night-hangar-v1.webp",
    },
    // The same hangar with the bay doors open: pale ceramic plate and flat
    // daylight. The suit's frame does not change.
    artDay: {
      texture: "/assets/themes/mecha/ceramic-plate-v1.webp",
      backdrop: "/assets/themes/mecha/open-bay-v1.webp",
    },
  },
  {
    id: "meltdown", name: "Meltdown", description: "Shelter pipes splitting under peeling paint, with the reactor's green glow in every crack.", icon: "radiation", suits: ["post_apocalyptic"],
    // Each rail is one round shelter pipe in worn hazard stripes, which repeat
    // by nature. It runs into the flange of a corner piece: a joint burst open
    // on the reactor's green above, a downspout pouring it out below.
    // Those pieces carry the corners, so the frame's own are empty.
    frameSlice: 8.15,
    art: {
      texture: "/assets/themes/meltdown/dark-concrete-v1.webp",
      frame: "/assets/themes/meltdown/hazard-pipe-frame-v2.webp",
      corner: "/assets/themes/meltdown/burst-joint-corner-v1.webp",
      cornerLower: "/assets/themes/meltdown/downspout-corner-v1.webp",
      cornerLowerLobby: "/assets/themes/meltdown/downspout-outfall-v1.webp",
      backdrop: "/assets/themes/meltdown/reactor-corridor-dark-v1.webp",
    },
    // The same corridor with the strip lights on: pale enamel walls, and the
    // leak faint in the white light. The pipe does not change.
    artDay: {
      texture: "/assets/themes/meltdown/shelter-enamel-v1.webp",
      backdrop: "/assets/themes/meltdown/reactor-corridor-lit-v1.webp",
    },
  },
] as const satisfies readonly AppearanceDefinition[];
export type AppearanceTheme = (typeof APPEARANCE_THEMES)[number]["id"];

// A theme's own files sit at paths named by its id. Only the checks and the
// validation scripts read them, so they stay out of the catalog every page
// ships (the campaign page's script budget had no room for fourteen paths).
export const themeStylesheet = (id: string) => `src/app/styles/themes/${id}.css`;
export const themeProvenance = (id: string) => `public/assets/themes/${id}/art-provenance.json`;
export type AppearanceChoice = "campaign" | AppearanceTheme | CustomThemeChoice;
export type CampaignAppearance = "genre" | AppearanceTheme | CustomThemeChoice;
export const APPEARANCE_THEME_IDS = APPEARANCE_THEMES.map((theme) => theme.id);

export function appearanceDefinition(id: AppearanceTheme): AppearanceDefinition {
  return APPEARANCE_THEMES.find((theme) => theme.id === id)!;
}

// The artwork a theme shows at one brightness. Every slot is written on each
// change of theme or brightness, so neither set outlives its mode.
export function themeArt(id: AppearanceTheme, mode: ThemeBrightness = "dark"): ThemeArt | undefined {
  return modeArt(appearanceDefinition(id), mode);
}
export function modeArt({ art, artDay }: Pick<AppearanceDefinition, "art" | "artDay">, mode: ThemeBrightness): ThemeArt | undefined {
  return mode === "light" && artDay ? { ...art, ...artDay } : art;
}

// Explicit none values prevent artwork leaking when switching themes or when
// a picker thumbnail is nested inside a different theme. Safe during SSR too.
export function themeArtStyle(id: AppearanceTheme, mode: ThemeBrightness = "dark"): Record<`--theme-${string}`, string> {
  return definitionArtStyle(appearanceDefinition(id), themeArt(id, mode));
}
// The same for a theme that is not in the catalog (src/lib/custom-themes).
export function definitionArtStyle(definition: Pick<AppearanceDefinition, "cornerScale" | "frameSlice">, art?: ThemeArt): Record<`--theme-${string}`, string> {
  return {
    ...artSlotStyle(art),
    "--theme-frame-slice": `${definition.frameSlice ?? 22}%`,
    "--theme-corner-background-size": definition.cornerScale ? `${definition.cornerScale * 100}%` : "contain",
    ...cornerStyle(definition),
    ...lowerCornerStyle(definition, art),
  };
}

// The two lower corners. A theme with a lower piece shows it the right way
// up, mirrored only left to right; any other theme shows its corner there,
// a separate piece flipped top to bottom and a crop as painted. Both values
// are written in full on every change, so a picker preview never takes the
// page's lower piece.
function lowerCornerStyle(definition: Pick<AppearanceDefinition, "cornerScale">, art?: ThemeArt): Record<`--theme-${string}`, string> {
  const slots = artSlotStyle(art);
  return {
    "--theme-corner-lower-image": slots[art?.cornerLower ? THEME_ART_SLOTS.cornerLower : THEME_ART_SLOTS.corner],
    "--theme-corner-lower-flip": art?.cornerLower || definition.cornerScale ? "1" : "-1",
  };
}

// A corner cropped from the frame (cornerScale) shows the frame's own corner
// at each of the four, upright as painted: rotating the top-left crop turned
// High Kingdoms' shields on their sides and upside down. It is sized from
// the rail so the crop meets the border at the border's own scale. A
// separate corner piece is one painting mirrored into each corner.
function cornerStyle(definition: Pick<AppearanceDefinition, "cornerScale" | "frameSlice">): Record<`--theme-${string}`, string> {
  if (!definition.cornerScale) {
    return {
      "--theme-corner-flip": "-1",
      "--theme-corner-crop": "0",
      "--theme-corner-background-position": "center",
      "--theme-corner-2-position": "center",
      "--theme-corner-3-position": "center",
      "--theme-corner-4-position": "center",
      // Empty clears a cropped theme's sizes left on <html> by the last pick;
      // the piece's own stylesheet (or the shared default) sizes it.
      "--theme-table-corner-size": "",
      "--theme-table-corner-size-small": "",
      "--theme-lobby-corner-size": "",
      "--theme-lobby-corner-size-small": "",
    };
  }
  const ratio = (1 / definition.cornerScale / ((definition.frameSlice ?? 22) / 100)).toFixed(4);
  return {
    "--theme-corner-flip": "1",
    "--theme-corner-crop": "1",
    "--theme-corner-background-position": "top left",
    "--theme-corner-2-position": "top right",
    "--theme-corner-3-position": "bottom right",
    "--theme-corner-4-position": "bottom left",
    "--theme-table-corner-size": `calc(var(--theme-table-frame-width, 24px) * ${ratio})`,
    "--theme-table-corner-size-small": `calc(var(--theme-table-frame-width-small, 12px) * ${ratio})`,
    "--theme-lobby-corner-size": `calc(var(--theme-lobby-frame-width, 26px) * ${ratio})`,
    "--theme-lobby-corner-size-small": `calc(var(--theme-lobby-frame-width-small, 12px) * ${ratio})`,
  };
}

export function artSlotStyle(art?: ThemeArt): Record<`--theme-art-${string}`, string> {
  return Object.fromEntries(Object.entries(THEME_ART_SLOTS).map(([slot, property]) => {
    const asset = art?.[slot as keyof ThemeArt];
    return [property, asset ? `url(${JSON.stringify(asset)})` : "none"];
  }));
}

export function isAppearanceTheme(value: unknown): value is AppearanceTheme {
  return APPEARANCE_THEME_IDS.some((id) => id === value);
}

export function campaignAppearance(settings?: { appearanceTheme?: string; genre?: string } | null): AppearanceTheme {
  if (isAppearanceTheme(settings?.appearanceTheme)) return settings.appearanceTheme;
  return genreAppearance(settings?.genre, APPEARANCE_THEMES, "arcane");
}

export function genreAppearance<T extends { id: string; genres?: readonly string[] }>(genre: string | undefined, catalog: readonly T[], fallback: T["id"]): T["id"] {
  return catalog.find(entry => entry.genres?.includes(genre ?? ""))?.id ?? fallback;
}

export function resolveAppearance(choice: AppearanceChoice, campaignTheme: AppearanceTheme): AppearanceTheme {
  return isAppearanceTheme(choice) ? choice : campaignTheme;
}

// The themes a picker offers first at a table of this genre: those that suit
// it or are its default, plus any the caller keeps in view (the one in use).
// Null means the whole catalog: no genre to go by, too few suited to be a
// choice, or so few left out that hiding them would only add a step.
export function genreShortlist<T extends { id: string; genres?: readonly string[]; suits?: readonly string[] }>(genre: string | undefined, catalog: readonly T[], keep: readonly string[] = []): T["id"][] | null {
  if (!genre) return null;
  const suited = catalog.filter((entry) => entry.suits?.includes(genre) || entry.genres?.includes(genre));
  if (suited.length < 2) return null;
  const shown = catalog.filter((entry) => suited.includes(entry) || keep.includes(entry.id));
  return catalog.length - shown.length < 3 ? null : shown.map((entry) => entry.id);
}

// A theme's name and look in the reader's language. The name takes a context
// of its own: "Arcane" alone is the Arcana skill's word in French.
type ThemeT = (key: string, vars?: { context?: string }) => string;
export function themeName(t: ThemeT, entry: Pick<AppearanceDefinition, "id" | "name">): string {
  return t(entry.name, { context: `appearance.theme.${entry.id}` });
}
export function themeDescription(t: ThemeT, entry: Pick<AppearanceDefinition, "description">): string {
  return t(entry.description);
}
