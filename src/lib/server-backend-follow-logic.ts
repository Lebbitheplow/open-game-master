import type { TextProvider } from "@/lib/text-models";
import type { StorySettings } from "@/lib/types";

// What a campaign copies from the server when it is made, and what the admin
// may change afterwards.
export type ServerBackend = Pick<
  StorySettings,
  | "textProvider"
  | "localTextModel"
  | "customBaseUrl"
  | "customModel"
  | "utilityProvider"
  | "utilityModel"
  | "utilityBaseUrl"
  | "comfyUrl"
  | "comfyCheckpoint"
>;

export const SERVER_BACKEND_FIELDS = [
  "textProvider",
  "localTextModel",
  "customBaseUrl",
  "customModel",
  "utilityProvider",
  "utilityModel",
  "utilityBaseUrl",
  "comfyUrl",
  "comfyCheckpoint",
] as const satisfies ReadonlyArray<keyof ServerBackend>;

const sameAddress = (a: string, b: string) => a.trim().replace(/\/+$/, "") === b.trim().replace(/\/+$/, "");

// The two providers that are a text server the admin points at. The agent
// program has its own switch ("Narrate new campaigns with it") and its own
// list of who may use it, and "none" is an answer, so a campaign is never
// moved onto or off either.
const isTextServer = (provider: TextProvider) => provider === "local" || provider === "custom";

// What to change in a campaign's saved settings (`row`, blanks kept) now that
// the server's own went from `was` to `now`. A field that still holds the
// value the server had was copied, not chosen, and takes the new value; a
// field that holds anything else is the campaign's choice and stays, with one
// exception: a model picked from a server the campaign no longer reaches
// names nothing on the new one, so it goes too, and so does a key.
// `now.customBaseUrl` is blank when the server names no address of its own;
// the campaigns on the old one then stay where they are.
export function followServerBackend(
  row: StorySettings,
  ownerIsAdmin: boolean,
  was: ServerBackend,
  now: ServerBackend,
): Partial<StorySettings> {
  const next: Partial<StorySettings> = {};

  if (row.textProvider === was.textProvider && isTextServer(was.textProvider) && isTextServer(now.textProvider)) {
    next.textProvider = now.textProvider;
  }
  if (row.localTextModel === was.localTextModel) {
    next.localTextModel = now.localTextModel;
  }

  // A player's campaign is always on the server's address (settings.ts
  // serverBackend), and the one in its row is the server's as of its last
  // save: the address its model was picked for, even where nobody recorded
  // the change. An admin's is on it when blank or still the copy.
  let moved = false;
  if (now.customBaseUrl) {
    const onServer = !ownerIsAdmin || !row.customBaseUrl || sameAddress(row.customBaseUrl, was.customBaseUrl);
    const reached = !ownerIsAdmin && row.customBaseUrl ? row.customBaseUrl : was.customBaseUrl;
    moved = onServer && !sameAddress(reached, now.customBaseUrl);
    if (moved) {
      next.customApiKey = "";
      if (row.customBaseUrl) {
        next.customBaseUrl = now.customBaseUrl;
      }
    }
    // A blank model is the server's already, at request time.
    if (row.customModel && (moved || (onServer && row.customModel === was.customModel))) {
      next.customModel = now.customModel;
    }
  }

  // The helper. A blank model is "off, everything on the storyteller", as its
  // field says, so a campaign without one is never given one.
  if (row.utilityModel && was.utilityProvider !== "harness" && now.utilityProvider !== "harness") {
    const copied =
      row.utilityModel === was.utilityModel &&
      row.utilityProvider === was.utilityProvider &&
      (!ownerIsAdmin || sameAddress(row.utilityBaseUrl, was.utilityBaseUrl));
    const address = ownerIsAdmin ? row.utilityBaseUrl : now.utilityBaseUrl;
    const stranded =
      row.utilityProvider === "custom" &&
      (address ? !ownerIsAdmin && !sameAddress(row.utilityBaseUrl, address) : moved);
    if (copied || stranded) {
      next.utilityProvider = now.utilityProvider;
      next.utilityModel = now.utilityModel;
      next.utilityBaseUrl = now.utilityBaseUrl;
      if (!sameAddress(row.utilityBaseUrl, now.utilityBaseUrl)) {
        next.utilityApiKey = "";
      }
    }
  }

  if (row.comfyUrl && sameAddress(row.comfyUrl, was.comfyUrl)) {
    next.comfyUrl = now.comfyUrl;
  }
  if (row.comfyCheckpoint && row.comfyCheckpoint === was.comfyCheckpoint) {
    next.comfyCheckpoint = now.comfyCheckpoint;
  }

  return Object.fromEntries(
    Object.entries(next).filter(([field, value]) => row[field as keyof StorySettings] !== value),
  ) as Partial<StorySettings>;
}
