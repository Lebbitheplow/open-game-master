// OpenRouter's picture and speech models. Its /models lists only what writes
// text (output_modalities defaults to "text"), so the models that only paint,
// speak or listen are on lists of their own, each saying which request fields
// a model takes (https://openrouter.ai/docs, read 2026-12-30). Those lists are
// what Admin offers, and what a request is made from: a field a model does
// not list may be ignored or refused, depending on who runs it. Pure; the
// fetching is in openrouter-media.ts.

import { FIRST_SIZES, type ImageShape } from "./openai-image-size-logic.ts";
import { listedEntries, type ListedEntry } from "./model-registry/listed-kinds-logic.ts";

export type OpenRouterMedia = "image" | "speech" | "transcription";

// Under the API root. All three answer without a key.
export const OPENROUTER_LISTS: Record<OpenRouterMedia, string> = {
  image: "/images/models",
  speech: "/audio/speech/models",
  transcription: "/audio/transcriptions/models",
};

export type PictureOffer = {
  id: string;
  aspects: string[];
  resolutions: string[];
  qualities: string[];
  formats: string[];
  compression: boolean;
  // Takes a picture to work from, which is how one is changed here.
  references: boolean;
};

const isRecord = (value: unknown): value is ListedEntry => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []);
const choices = (field: unknown): string[] => (isRecord(field) ? strings(field.values) : []);

function idOf(entry: ListedEntry): string {
  const id = typeof entry.id === "string" ? entry.id.trim() : "";
  return id.length <= 200 ? id : "";
}

// The formats a table's picture can be saved in (sniffImage), smallest first.
const FORMATS = ["webp", "jpeg", "png"];

// The models that paint from words alone. Left out: a tool that only works on
// a picture it is handed (background removal, an editor), and one that only
// draws vectors, whose SVG a table cannot show.
export function readPictureOffers(json: unknown): PictureOffer[] {
  const offers: PictureOffer[] = [];
  for (const entry of listedEntries(json)) {
    const id = idOf(entry);
    if (!id || offers.some((offer) => offer.id === id)) continue;
    const takes = isRecord(entry.supported_parameters) ? entry.supported_parameters : {};
    const reads = isRecord(entry.architecture) ? strings(entry.architecture.input_modalities) : [];
    const references = isRecord(takes.input_references) ? takes.input_references : null;
    const formats = choices(takes.output_format);
    if (reads.length && !reads.includes("text")) continue;
    if (Number(references?.min ?? 0) > 0) continue;
    if (formats.length && !formats.some((format) => FORMATS.includes(format))) continue;
    offers.push({
      id,
      aspects: choices(takes.aspect_ratio),
      resolutions: choices(takes.resolution),
      qualities: choices(takes.quality),
      formats,
      compression: "output_compression" in takes,
      references: references !== null,
    });
  }
  return offers;
}

const ASPECTS: Record<ImageShape, string> = { square: "1:1", portrait: "2:3", landscape: "3:2" };

// The listed aspect ratio nearest to the one a shape wants, of the same
// orientation, else a square; "" when the model lists none.
function aspectFor(shape: ImageShape, listed: readonly string[]): string {
  if (listed.includes(ASPECTS[shape])) return ASPECTS[shape];
  const wanted = FIRST_SIZES[shape].width / FIRST_SIZES[shape].height;
  const near = listed
    .map((aspect) => ({ aspect, ratio: Number(aspect.split(":")[0]) / Number(aspect.split(":")[1]) }))
    .filter(({ ratio }) => ratio > 0 && Math.sign(Math.log(ratio)) === Math.sign(Math.log(wanted)))
    .sort((a, b) => Math.abs(Math.log(a.ratio / wanted)) - Math.abs(Math.log(b.ratio / wanted)));
  return near[0]?.aspect ?? (listed.includes(ASPECTS.square) ? ASPECTS.square : "");
}

// The fields that shape a picture, for the model's own offer. The shape is
// always asked for as an aspect ratio: every model here takes one, while
// pixels are refused by many. One nobody has listed is asked for its shape
// and nothing else.
export function pictureFields(offer: PictureOffer | null, shape: ImageShape, slow: boolean): Record<string, string | number> {
  if (!offer) return { aspect_ratio: ASPECTS[shape] };
  const aspect = aspectFor(shape, offer.aspects);
  const quality = slow ? "high" : "medium";
  const format = FORMATS.find((name) => offer.formats.includes(name));
  return {
    ...(aspect ? { aspect_ratio: aspect } : {}),
    // The size every other server is asked for, and the one to pay for: some
    // models paint at 2K or 4K when nothing is said.
    ...(offer.resolutions.includes("1K") ? { resolution: "1K" } : {}),
    ...(offer.qualities.includes(quality) ? { quality } : {}),
    ...(format ? { output_format: format } : {}),
    ...(format && format !== "png" && offer.compression ? { output_compression: 85 } : {}),
  };
}

export type SpeechOffer = { id: string; voices: string[] };

// The models that read aloud. Every clip here is an MP3, so one that only
// sends raw samples is left out.
export function readSpeechOffers(json: unknown): SpeechOffer[] {
  const offers: SpeechOffer[] = [];
  for (const entry of listedEntries(json)) {
    const id = idOf(entry);
    if (!id || offers.some((offer) => offer.id === id)) continue;
    const makes = Array.isArray(entry.output_modalities) ? entry.output_modalities.filter(isRecord) : [];
    const speech = makes.find((made) => made.type === "speech");
    const takes = isRecord(speech?.supported_parameters) ? speech.supported_parameters : {};
    const formats = choices(takes.response_format);
    if (formats.length && !formats.includes("mp3")) continue;
    offers.push({ id, voices: choices(takes.voice) });
  }
  return offers;
}
