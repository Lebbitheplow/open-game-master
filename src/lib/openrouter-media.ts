// Asking OpenRouter what its picture and speech models take
// (openrouter-media-logic.ts), remembered for an hour so a picture or a
// passage costs no extra round trip. The lists are public, so no key is sent.

import { versionedRoot } from "@/lib/api-root-logic";
import { endpointKind } from "@/lib/dm/sampling-logic";
import { OPENROUTER_LISTS, readPictureOffers, readSpeechOffers, type OpenRouterMedia, type PictureOffer, type SpeechOffer } from "@/lib/openrouter-media-logic";
import { replyTimeout } from "@/lib/reply-timeout";

const KEEP_MS = 60 * 60_000;
const ASK_TIMEOUT_MS = 6_000;

export function isOpenRouter(baseUrl: string): boolean {
  return endpointKind(baseUrl) === "openrouter";
}

export function openRouterListUrl(baseUrl: string, media: OpenRouterMedia): string {
  return `${versionedRoot(baseUrl)}${OPENROUTER_LISTS[media]}`;
}

const kept = new Map<string, { at: number; offers: unknown[] }>();

// Null when the list could not be read, which is not remembered.
async function offersAt<T>(url: string, read: (json: unknown) => T[]): Promise<T[] | null> {
  const known = kept.get(url);
  if (known && Date.now() - known.at < KEEP_MS) return known.offers as T[];
  try {
    const response = await fetch(url, { cache: "no-store", signal: replyTimeout(ASK_TIMEOUT_MS) });
    const offers = response.ok ? read(await response.json().catch(() => null)) : [];
    if (!offers.length) return null;
    kept.set(url, { at: Date.now(), offers });
    return offers;
  } catch {
    return null;
  }
}

export async function pictureOffer(baseUrl: string, model: string): Promise<PictureOffer | null> {
  const offers = await offersAt(openRouterListUrl(baseUrl, "image"), readPictureOffers);
  return offers?.find((offer) => offer.id === model) ?? null;
}

export async function speechOffer(baseUrl: string, model: string): Promise<SpeechOffer | null> {
  const offers = await offersAt(openRouterListUrl(baseUrl, "speech"), readSpeechOffers);
  return offers?.find((offer) => offer.id === model) ?? null;
}

export function forgetOpenRouterMediaForTests() {
  kept.clear();
}
