import type { ArtStyle, StorySettings } from "@/lib/types";

// How a campaign's generated maps and scene pictures look (issue 377).
//
// By default the setting decides: the genre's or world pack's mapStyle and
// sceneStyle (src/lib/genres.ts, src/lib/worlds/preset.ts). A campaign can
// pick one of a few presets instead, each a matched pair for maps and
// scenes, or write its own. Faces and covers follow the pick too
// (portraitDirection below); battle maps keep their own look.

// The picker's words are the dictionaries' (art.style.*, art.styleNote.*);
// the surface that shows them passes its translator. The presets stay as
// they are: they are the prompt's own words, which an image model reads in
// English.
export const ART_STYLE_LABEL_KEYS: Record<ArtStyle, string> = {
  setting: "From the setting",
  painted: "Painted",
  ink: "Ink and parchment",
  realistic: "Realistic",
  comic: "Comic book",
  custom: "Custom",
};

export const ART_STYLE_NOTE_KEYS: Record<ArtStyle, string> = {
  setting: "The look the campaign's setting or world pack gives its maps and scenes.",
  painted: "Painted maps in rich color; scenes as painterly illustrations.",
  ink: "Ink and watercolor on aged parchment, for maps and scenes alike.",
  realistic: "Realistic terrain maps with no parchment; scenes as photographic stills.",
  comic: "Bold ink lines and flat color, for maps and scenes alike.",
  custom: "Your own words for each. A blank one keeps the setting's look.",
};

// The shape of a translator, as the pure sentence builders take it.
type T = (key: string, vars?: Record<string, string | number>) => string;

export function artStyleLabel(t: T, style: ArtStyle): string {
  return t(ART_STYLE_LABEL_KEYS[style] ?? "From the setting");
}

export function artStyleNote(t: T, style: ArtStyle): string {
  return t(ART_STYLE_NOTE_KEYS[style] ?? "The look the campaign's setting or world pack gives its maps and scenes.");
}

type PresetStyle = Exclude<ArtStyle, "setting" | "custom">;

export const ART_STYLE_PRESETS: Record<PresetStyle, { map: string; scene: string }> = {
  painted: {
    map: "hand-painted map, rich gouache color, soft brush texture",
    scene: "painterly digital illustration, visible brushwork, rich color, dramatic light",
  },
  ink: {
    map: "hand-drawn ink cartography on aged parchment, watercolor washes",
    scene: "pen and ink illustration with watercolor washes on aged paper",
  },
  realistic: {
    map: "realistic terrain seen from directly above, natural colors and textures, no parchment",
    scene: "photorealistic cinematic still, natural light, shallow depth of field",
  },
  comic: {
    map: "bold inked comic-book map, flat colors, thick outlines",
    scene: "comic book illustration, bold ink lines, flat cel shading",
  },
};

export type ArtSettings = Pick<StorySettings, "artStyle" | "artStyleMap" | "artStyleScene">;
export type SettingLook = { mapStyle: string; sceneStyle: string };

// The words each kind of picture is drawn in, for this campaign now.
export function artDirection(settings: ArtSettings, look: SettingLook): { map: string; scene: string } {
  if (settings.artStyle === "custom") {
    return {
      map: settings.artStyleMap.trim() || look.mapStyle,
      scene: settings.artStyleScene.trim() || look.sceneStyle,
    };
  }
  if (settings.artStyle === "setting") {
    return { map: look.mapStyle, scene: look.sceneStyle };
  }
  return ART_STYLE_PRESETS[settings.artStyle] ?? { map: look.mapStyle, scene: look.sceneStyle };
}

// The words a face is painted in, for this campaign now (issue 1237).
// Portraits read only the setting's portraitStyle while scenes and maps took
// the table's pick, so a Custom table with a grimdark sci-fi scene style got
// plate armour and wizard robes. A look the table picked, preset or typed,
// now leads its faces too. The setting's portrait words follow it, as they
// carry the world (chrome augments, worn armor) a preset's medium does not.
// A Custom setting has no portrait words, so its campaign's theme, the one
// line that says what its world is, stands in for them. `picked` says the
// look is the table's, so the prompt drops its own "digital painting" finish
// rather than argue with ink or a photograph. `typed` says the words hold
// the table's own (its typed style or its theme), which a table that plays
// in another language needs rewritten in English with the rest of the job's
// text; the presets and the settings' words are English already.
export type PortraitDirection = { style: string; picked: boolean; typed: boolean };

export function portraitDirection(
  settings: ArtSettings,
  look: { portraitStyle: string },
  theme = "",
): PortraitDirection {
  const chosen =
    settings.artStyle === "custom"
      ? settings.artStyleScene.trim()
      : settings.artStyle === "setting"
        ? ""
        : (ART_STYLE_PRESETS[settings.artStyle]?.scene ?? "");
  const typed = settings.artStyle === "custom" && Boolean(chosen);
  const setting = look.portraitStyle.trim();
  const themed = setting ? "" : theme.trim().slice(0, 160);
  return {
    style: [chosen, setting || themed].filter(Boolean).join(", "),
    picked: Boolean(chosen),
    typed: typed || Boolean(themed),
  };
}

// Words the person typed, which a table that plays in another language
// needs rewritten in English before an image model reads them. The presets
// and the settings' own styles are English already.
export function typedStyle(settings: ArtSettings, kind: "map" | "scene"): string {
  if (settings.artStyle !== "custom") {
    return "";
  }
  return (kind === "map" ? settings.artStyleMap : settings.artStyleScene).trim();
}

// Image models paint lettering badly, and the prompt never said what the
// labels should read, so a map came back with invented or garbled names.
// The map panel shows the place's name as text already, so the picture
// carries none. This asks, it cannot guarantee: a model may still letter.
// A map is a plan seen from straight above (issue 1219): "top-down game map"
// alone gave way to a layout that told of height ("a stair drops", "a
// lantern hangs above", "a view of three sluice gates"), and the picture came
// back as a three-quarter or front view, gates standing against a back wall
// instead of across the channel. The prompt leads with the camera, in plain
// words rather than negated ones (a negated noun in the positive prompt is
// one an SDXL model paints), and the views to leave out go in the negative,
// which ComfyUI's models read and the agent program is told as "Leave out".
export const MAP_NEGATIVE =
  "letters, words, labels, captions, legend, numbers, isometric view, perspective, three-quarter view, side view, front view, horizon, sky";

export const MAP_VIEW = "top-down battle map seen from directly above, flat 2D floor plan, orthographic overhead view";

export function locationMapPrompt(style: string, place: { name: string; layout: string }): string {
  return [MAP_VIEW, style, "clear pathways", "no text or lettering", place.name, place.layout]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
}

// The campaign's style leads: models weigh the first words most, and a CLIP
// encoder cuts a long prompt off at the end, never at the start. The DM
// writes the subject and is told to leave the style out (src/lib/image-tool.ts).
export function scenePrompt(style: string, prompt: string): string {
  const look = style.trim();
  return look ? `${look}. ${prompt.trim()}` : prompt.trim();
}
