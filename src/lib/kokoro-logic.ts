import { VOICES } from "./kokoro-assets.ts";

export type VoicePart = { id: string; weight: number };

// The server's voice field can also contain an ID from a different engine.
// Never let an unrecognised name become a file path.
export function kokoroParts(value: string): VoicePart[] | null {
  if (!value || value.length > 120) return null;
  const parts: VoicePart[] = [];
  for (const part of value.split("+")) {
    const match = /^([ab][fm]_[a-z]+)(?:\((\d+(?:\.\d+)?)\))?$/.exec(part.trim());
    if (!match || !VOICES.includes(match[1])) return null;
    const weight = Number(match[2] ?? 1);
    if (!Number.isFinite(weight) || weight <= 0) return null;
    parts.push({ id: match[1], weight });
  }
  const total = parts.reduce((sum, part) => sum + part.weight, 0);
  return parts.map(({ id, weight }) => ({ id, weight: weight / total }));
}

export function builtinVoice(value: string, fallback = "af_heart"): string {
  return kokoroParts(value) ? value : kokoroParts(fallback) ? fallback : "af_heart";
}

// The voice a whisper starts from (src/lib/speech-shape.ts). One of Kokoro's
// English voices speaks under its breath, slowly and close to the ear, and a
// voice mixed with it takes that manner on and stays the speaker's. Less of
// it in a man's, which it would otherwise lift out of his range. A voice that
// is no Kokoro formula, or another language's, is left as it is.
export const HUSHED_VOICE = "af_nicole";

export function hushedVoice(value: string): string {
  const parts = kokoroParts(value);
  if (!parts || parts.some(({ id }) => id === HUSHED_VOICE)) return value;
  const share = parts[0].id[1] === "m" ? 40 : 50;
  const own = parts.map(({ id, weight }) => `${id}(${Math.max(1, Math.round(weight * (100 - share)))})`);
  const mixed = [...own, `${HUSHED_VOICE}(${share})`].join("+");
  return kokoroParts(mixed) ? mixed : value;
}
