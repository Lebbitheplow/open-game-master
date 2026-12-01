import { getGlobalConfig } from "@/lib/db/app-settings";
import { DEFAULT_STORY_SETTINGS as SHIPPED } from "@/lib/defaults";
import { endpointKind } from "@/lib/dm/sampling-logic";
import { serverEnv } from "@/lib/server-env";
import { isLocalTextModelId, isTextProvider } from "@/lib/text-models";
import { isImageBackend, type StorySettings } from "@/lib/types";

// A server variable with the space around it gone.
const variable = (name: string) => serverEnv(name).trim();

// The value when it is one of the kind asked for, else the other.
function valid<T>(isOne: (value: unknown) => value is T, value: unknown, otherwise: T): T {
  return isOne(value) ? value : otherwise;
}

// The story settings a new campaign starts from. Each field is the admin
// panel's (app_settings) where it is set, else the server variable's, else
// what ships (DEFAULT_STORY_SETTINGS).
export function configuredDefaultStorySettings(): StorySettings {
  const { text, images } = getGlobalConfig();

  const customBaseUrl = text.customBaseUrl || variable("OPENAI_COMPAT_BASE_URL");
  // OPENROUTER_MODEL is honoured for the servers that set it; nothing is
  // named in code, so a retired model is never chosen by default.
  const openRouterModel = endpointKind(customBaseUrl) === "openrouter" ? variable("OPENROUTER_MODEL") : "";
  const customModel = text.customModel || variable("OPENAI_COMPAT_MODEL") || openRouterModel;
  // A server given an address and no provider is on that address.
  const textProvider = valid(isTextProvider, text.provider || variable("DEFAULT_TEXT_PROVIDER"), customBaseUrl ? "custom" : SHIPPED.textProvider);
  // Any Ollama tag the admin named; blank until one is picked.
  const localTextModel = valid(isLocalTextModelId, (text.localTextModel || serverEnv("LOCAL_TEXT_MODEL")).trim(), SHIPPED.localTextModel);

  // Optional utility model: admin panel > env > off. An unset provider is
  // the storyteller's own server: Ollama beside an Ollama storyteller,
  // otherwise an OpenAI-compatible server, the storyteller's when no address
  // is set (utilityEndpoint in src/lib/model-client.ts).
  const utilityProvider = valid(
    isTextProvider,
    text.utilityProvider || variable("UTILITY_TEXT_PROVIDER"),
    textProvider === "local" ? "local" : SHIPPED.utilityProvider,
  );

  return {
    ...SHIPPED,
    textProvider,
    localTextModel,
    // Image backend for new campaigns: admin panel > env > ComfyUI.
    imageBackend: valid(isImageBackend, images.defaultBackend || variable("DEFAULT_IMAGE_BACKEND"), SHIPPED.imageBackend),
    utilityProvider,
    utilityModel: text.utilityModel || variable("UTILITY_TEXT_MODEL"),
    utilityBaseUrl: text.utilityBaseUrl || variable("UTILITY_TEXT_BASE_URL"),
    // Like customApiKey, the global utility key is applied at request time in
    // model-client and never copied into per-campaign settings.
    utilityApiKey: "",
    // Under "none" the built-in llama-server preset must NOT reappear as a
    // fallback: it would make "no AI" look exactly like a configured backend
    // that happens to be down, which is the ambiguity "none" exists to end.
    customBaseUrl: textProvider === "none" ? "" : customBaseUrl || SHIPPED.customBaseUrl,
    customModel: textProvider === "none" ? "" : customModel || SHIPPED.customModel,
    // The global API key never lands in per-campaign settings; it is applied
    // at request time in model-client so it can't leak to campaign members.
    customApiKey: "",
    comfyUrl: images.comfyUrl || SHIPPED.comfyUrl,
    comfyCheckpoint: images.comfyCheckpoint || SHIPPED.comfyCheckpoint,
  };
}
