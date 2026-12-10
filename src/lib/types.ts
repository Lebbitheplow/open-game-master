import type { LocalTextModelId, TextProvider } from "@/lib/text-models";

// A picture's shape, and how long the model may spend on it.
export type AspectPreset = "square" | "portrait" | "landscape";
export type ImageMode = "fast" | "slow";

// What paints a campaign's pictures. "harness" paints with the server's
// agent program's own image tool (Codex, Grok Build), once the admin has seen
// it make a test picture (src/lib/harness/images.ts).
export const IMAGE_BACKENDS = ["mflux-hs", "sdnq-hs", "comfyui", "openai", "harness"] as const;
export type ImageBackend = (typeof IMAGE_BACKENDS)[number];

// Whether a value is one of a fixed list's own, the question every guard
// below asks of what a database row or a request body holds.
const listed = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (list as readonly string[]).includes(value);

export function isImageBackend(value: unknown): value is ImageBackend {
  return listed(IMAGE_BACKENDS, value);
}

// The sizes the story's text can be read at, smallest first.
export const PROSE_SIZE_VALUES = ["tiny", "xsmall", "small", "medium", "large", "xlarge", "xxlarge", "huge", "giant"] as const;
export type ProseSize = (typeof PROSE_SIZE_VALUES)[number];

export function isProseSize(value: unknown): value is ProseSize {
  return listed(PROSE_SIZE_VALUES, value);
}

// The look of a campaign's generated maps and scene pictures
// (src/lib/art-direction.ts). "setting" follows the genre or world pack.
export const ART_STYLES = ["setting", "painted", "ink", "realistic", "comic", "custom"] as const;

export type ArtStyle = (typeof ART_STYLES)[number];

export function isArtStyle(value: unknown): value is ArtStyle {
  return listed(ART_STYLES, value);
}

// A custom style's words go first in every prompt, and the CLIP encoders
// most local models use read only about 77 tokens, so a long style would
// push the place or the scene out of what the model sees.
export const ART_STYLE_TEXT_MAX = 200;

// A picture the story asked for, kept with the message it belongs to until
// it is painted.
export type ImageRequest = {
  needed: boolean;
  prompt?: string;
  reason?: string;
  characterIds?: string[];
  mode?: ImageMode;
  backend?: ImageBackend;
  aspect?: AspectPreset;
  // Why the picture could not be made, once it could not (needed is then
  // false). The failure itself is only an ephemeral media_status, so this is
  // what a reload or a late joiner reads instead of a placeholder that spins.
  failed?: string;
  // A pop scare (src/lib/dm/scare-logic.ts): painted like any picture, but
  // no placeholder gives it away, and it lands on every screen at once with
  // this sound, if the table plays sounds.
  scare?: { sting?: string; calm?: string };
};

// A picture once painted: where it is served from and what made it.
export type GeneratedImage = {
  id: string;
  url: string;
  prompt: string;
  mode: ImageMode;
  backend?: ImageBackend;
  aspect: AspectPreset;
  width: number;
  height: number;
  elapsedSeconds?: number;
  seed?: number;
  warnings?: string[];
};

// Who writes a campaign's story, and where that model is reached.
type StorytellerSettings = {
  textProvider: TextProvider;
  localTextModel: LocalTextModelId;
  // The "custom" provider's server: any that speaks the OpenAI protocol
  // (llama.cpp, LM Studio, vLLM, OpenRouter, a remote Ollama). The key is
  // optional, since most local servers ask for none, and a blank one falls
  // back to the server's own.
  customBaseUrl: string;
  customModel: string;
  customApiKey: string;
  // OPTIONAL second model for mechanical work: history compaction, chapter
  // summaries and fact extraction, world-arc ticks, lore checks, and Ask
  // answers. None of it is narration, so a small fast model does it well
  // while the story model keeps its weights and prompt cache resident.
  //
  // Leave utilityModel empty to disable. Every one of those calls then falls
  // back to the story model and the app behaves exactly as it did before, so
  // a machine that can only hold one model loses nothing.
  utilityProvider: TextProvider;
  utilityModel: string;
  utilityBaseUrl: string;
  utilityApiKey: string;
};

// What paints a campaign's pictures, and how they look.
type PictureSettings = {
  imageMode: ImageMode;
  imageBackend: ImageBackend;
  // The ComfyUI backend's server and checkpoint file. A blank address is the
  // server's (COMFYUI_URL, else http://127.0.0.1:8188) and a blank checkpoint
  // is the one the admin picked in Admin > Images; none is guessed.
  comfyUrl: string;
  comfyCheckpoint: string;
  aspect: AspectPreset;
  imageGenerationEnabled: boolean;
  autoImages: boolean;
  // Pop scares: the Game Master may land a frightening picture on every
  // screen at once. Off unless the table asks for it.
  popScares: boolean;
  // How the maps and scene pictures look. "custom" reads the two texts; an
  // empty one keeps the setting's style for that kind of picture.
  artStyle: ArtStyle;
  artStyleMap: string;
  artStyleScene: string;
};

// A campaign's story settings, stored whole with the campaign.
export type StorySettings = { world: string; style: string } & StorytellerSettings & PictureSettings & { proseSize: ProseSize };
