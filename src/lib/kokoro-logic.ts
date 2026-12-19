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
