import { comfyModelPicked } from "@/lib/comfyui";
import { openAiImagesConfigured, openAiImagesNeedModel } from "@/lib/openai-images";
import { configuredDefaultStorySettings } from "@/lib/runtime-defaults";
import { isDeviceWorld } from "@/lib/server-env";
import { isLocalTextModelId, isTextProvider } from "@/lib/text-models";
import { ART_STYLE_TEXT_MAX, isArtStyle, isImageBackend, isProseSize } from "@/lib/types";
import type { AspectPreset, ImageMode, StorySettings } from "@/lib/types";

// Merge stored campaign StorySettings over the env-configured defaults and
// coerce every field back into a valid value. Lived in the retired solo
// module (lib/db.ts) before campaigns took it over.
// `ownerIsAdmin: false` marks a campaign a player owns, whose backend
// addresses follow the server's (serverBackend below). Left out, nothing is
// overlaid: the server's own defaults and the admin's campaigns.
// `forStorage: true` keeps a blank address or checkpoint blank. Blank means
// "the server's, whatever it is when read", so what is saved to the row must
// not carry the value it reads as today: the next save of any other setting
// would pin the campaign to it.
export function normalizeSettings(
  settings?: Partial<StorySettings>,
  options: { ownerIsAdmin?: boolean; forStorage?: boolean } = {},
): StorySettings {
  const server = configuredDefaultStorySettings();
  const orServers = (own: string, servers: string) => own || (options.forStorage ? "" : servers);
  const stored = (settings ?? {}) as Record<string, unknown>;
  // Each field as stored, else the server's.
  const kept = { ...server, ...stored } as Record<string, unknown>;

  // A campaign saved when OpenRouter was a provider of its own is on the
  // "custom" provider now, at OpenRouter's address with the model and key it
  // had. Read before anything is checked: "openrouter" is no provider today.
  if (stored.textProvider === "openrouter") {
    kept.textProvider = "custom";
    kept.customBaseUrl ||= "https://openrouter.ai/api/v1";
    if (typeof stored.openrouterModel === "string") {
      kept.customModel ||= stored.openrouterModel;
    }
    if (typeof stored.openrouterApiKey === "string") {
      kept.customApiKey ||= stored.openrouterApiKey;
    }
  }

  // A field's value when the field can hold it, else the server's: text is
  // trimmed and cut to the field's length, and anything that is not text
  // reads as blank.
  const text = (field: keyof StorySettings, most: number) => {
    const value = kept[field];
    return typeof value === "string" ? value.trim().slice(0, most) : "";
  };
  const choice = <T,>(field: keyof StorySettings, isOne: (value: unknown) => value is T): T =>
    isOne(kept[field]) ? (kept[field] as T) : (server[field] as T);
  const isSwitch = (value: unknown): value is boolean => typeof value === "boolean";
  const isAspect = (value: unknown): value is AspectPreset => value === "square" || value === "portrait" || value === "landscape";
  const isImageMode = (value: unknown): value is ImageMode => value === "fast" || value === "slow";

  // Any Ollama tag stands, trimmed to what the field holds: a campaign's
  // chosen model is never swapped for the default because the list of
  // documented builds changed (the registry flags one Ollama no longer has).
  const localTextModel = text("localTextModel", 200);

  const merged = {
    ...(kept as unknown as StorySettings),
    aspect: choice("aspect", isAspect),
    imageBackend: choice("imageBackend", isImageBackend),
    comfyUrl: text("comfyUrl", 500),
    // A campaign made before the admin picked a checkpoint froze a blank one,
    // and nothing in the campaign can pick one. It paints with the server's
    // pick, read now, so the admin's choice in Admin > Images reaches it.
    comfyCheckpoint: orServers(text("comfyCheckpoint", 300), server.comfyCheckpoint),
    imageMode: choice("imageMode", isImageMode),
    imageGenerationEnabled: choice("imageGenerationEnabled", isSwitch),
    autoImages: choice("autoImages", isSwitch),
    popScares: choice("popScares", isSwitch),
    artStyle: choice("artStyle", isArtStyle),
    artStyleMap: text("artStyleMap", ART_STYLE_TEXT_MAX),
    artStyleScene: text("artStyleScene", ART_STYLE_TEXT_MAX),
    proseSize: choice("proseSize", isProseSize),
    textProvider: choice("textProvider", isTextProvider),
    localTextModel: isLocalTextModelId(localTextModel) ? localTextModel : server.localTextModel,
    // A blank address is the server's, as the panel says and as a blank
    // model already is at request time (model-client namedCustomModel).
    // Kept blank, a campaign cleared to follow the admin's new provider sent
    // every turn, Ask and Suggest to no address at all.
    customBaseUrl: orServers(text("customBaseUrl", 500), server.customBaseUrl),
    customModel: text("customModel", 200),
    customApiKey: text("customApiKey", 400),
    // The optional utility model. An empty utilityModel means "off"; since the
    // shipped default is empty, campaigns saved before this field existed keep
    // running everything on the story model.
    utilityProvider: choice("utilityProvider", isTextProvider),
    utilityModel: text("utilityModel", 200),
    utilityBaseUrl: text("utilityBaseUrl", 500),
    utilityApiKey: text("utilityApiKey", 400),
  };

  if (isDeviceWorld()) {
    return { ...merged, ...deviceBackend(server) };
  }
  return options.ownerIsAdmin === false ? { ...merged, ...serverBackend(server) } : merged;
}

// Only an admin points the server at an address. A campaign a player owns
// runs on the backends the admin configured: its own base URLs, ComfyUI URL
// and keys are never used, whoever saved them and whenever. Applied where
// settings are read, like deviceBackend, so an address saved before this
// rule existed stops counting and the next change in the admin panel
// reaches every player's campaign. The keys go with the addresses:
// model-client attaches the admin's own at request time. Which model and
// which of the server's providers stay the campaign's to choose.
function serverBackend(server: StorySettings): Partial<StorySettings> {
  return {
    customBaseUrl: server.customBaseUrl,
    customApiKey: "",
    utilityBaseUrl: server.utilityBaseUrl,
    utilityApiKey: "",
    comfyUrl: server.comfyUrl,
  };
}

// The fields only an admin may write; the story-settings route drops them
// from anyone else's PATCH rather than refusing it, so an app built before
// this rule still saves everything else.
export const ADMIN_ONLY_BACKEND_FIELDS = [
  "customBaseUrl",
  "customApiKey",
  "utilityBaseUrl",
  "utilityApiKey",
  "comfyUrl",
] as const satisfies ReadonlyArray<keyof StorySettings>;

export function withoutAdminOnlyFields<T extends Partial<StorySettings>>(patch: T): T {
  const kept = { ...patch };
  for (const field of ADMIN_ONLY_BACKEND_FIELDS) {
    delete kept[field];
  }
  return kept;
}

// On a world an app hosts, who narrates and who paints is chosen once for the
// device (the app's Story AI screen writes it to the admin config), and every
// campaign follows it. A campaign freezes its settings when it is created, so
// without this a key added later would reach new campaigns only, and the
// player would be pasting it into each older one by hand. Applied where
// settings are read rather than copied into each row, so the next change on
// the device reaches every campaign too. The keys stay blank: model-client
// and openai-images attach the device's own at request time.
function deviceBackend(device: StorySettings): Partial<StorySettings> {
  return {
    textProvider: device.textProvider,
    localTextModel: device.localTextModel,
    customBaseUrl: device.customBaseUrl,
    customModel: device.customModel,
    customApiKey: "",
    utilityProvider: device.utilityProvider,
    utilityModel: device.utilityModel,
    utilityBaseUrl: device.utilityBaseUrl,
    utilityApiKey: "",
    imageBackend: device.imageBackend,
    comfyUrl: device.comfyUrl,
    comfyCheckpoint: device.comfyCheckpoint,
  };
}

// The campaign snapshot and the SSE stream deliver StorySettings to every
// member, but the two backend keys were entered by the story authority alone
// and belong to nobody else. Blanked at this boundary rather than in the UI,
// so no future payload can carry them by forgetting to.
export function scrubStorySettings(settings: StorySettings): StorySettings {
  return { ...settings, customApiKey: "", utilityApiKey: "" };
}

export type MaskedStorySettings = Omit<StorySettings, "customApiKey" | "utilityApiKey"> & {
  hasCustomApiKey: boolean;
  hasUtilityApiKey: boolean;
  // Whether THIS campaign's image backend can render, which /api/capabilities
  // cannot answer: that snapshot describes the server's own default backend,
  // and a table on its own OpenAI key is exactly the case the two disagree
  // about. Only meaningful for key-gated backends; a self-hosted one is
  // reported ready and its liveness still comes from the capability probe.
  imagesReady: boolean;
  // THIS campaign's picture backend has nothing to paint with until an admin
  // picks a model: OpenAI with a key and no model, or ComfyUI in checkpoint
  // mode with no checkpoint, the campaign's or the server's.
  imagesNeedModel: boolean;
  // True on a world an app hosts, where the backend fields follow the device
  // and the panel shows them instead of editing them.
  deviceManaged: boolean;
  // True when the viewer may not set backend addresses or keys (anyone but
  // an admin), so the panel leaves those fields out.
  serverManaged: boolean;
};

// What the story authority's settings panel receives: every editable field,
// with the keys reduced to "is one set" booleans. Same contract as the admin
// route's maskedConfig, so a key can be kept or cleared but never re-read.
export function maskStorySettings(
  settings: StorySettings,
  viewer: { isAdmin: boolean } = { isAdmin: true },
): MaskedStorySettings {
  const { customApiKey, utilityApiKey, ...rest } = settings;
  return {
    ...rest,
    hasCustomApiKey: customApiKey !== "",
    hasUtilityApiKey: utilityApiKey !== "",
    imagesReady: settings.imageBackend === "openai" ? openAiImagesConfigured(settings) : true,
    imagesNeedModel:
      settings.imageBackend === "openai"
        ? openAiImagesNeedModel(settings)
        : settings.imageBackend === "comfyui" && !comfyModelPicked(settings.comfyCheckpoint),
    deviceManaged: isDeviceWorld(),
    serverManaged: !isDeviceWorld() && !viewer.isAdmin,
  };
}
