import type { Genre, TableLanguage } from "./schemas/game-settings-options.ts";
import type { VoiceList } from "./tts-voice-list.ts";
import { kokoroLanguage } from "./tts-voices.ts";

export type VoiceMix = { first: string; second: string; percent: number };
export type FavouriteMix = { name: string; voice: string };

// Auditioned in English. Some hosts publish only the short fallback list,
// so keep an alternative for each voice outside that list.
type Pairing = [female: string, male: string, mix: [string, string, number]];
const pairings: Record<Genre, Pairing> = {
  horror: ["af_nicole", "am_onyx", ["af_nicole", "am_onyx", 60]],
  cyberpunk: ["af_aoede", "am_puck", ["af_river", "am_puck", 51]],
  high_fantasy: ["bf_emma", "bm_fable", ["bf_emma", "bm_fable", 51]],
  dark_fantasy: ["bf_emma", "bm_george", ["bf_lily", "bm_george", 52]],
  mystery: ["af_aoede", "am_michael", ["bf_emma", "bm_george", 51]],
  steampunk: ["bf_emma", "bm_fable", ["bf_alice", "bm_fable", 49]],
  post_apocalyptic: ["af_heart", "am_michael", ["af_heart", "am_michael", 48]],
  custom: ["af_heart", "am_michael", ["af_aoede", "am_puck", 48]],
};

export function mixId({ first, second, percent }: VoiceMix): string {
  return first + "(" + percent + ")+" + second + "(" + (100 - percent) + ")";
}

// Only take over a formula the mixer can reproduce exactly. Hand-typed
// ratios, aliases, and three-way blends keep the free text editor.
export function readMix(value: string): VoiceMix | null {
  const match = /^([a-z][fm]_[a-z0-9]+)\(([1-9]\d?)\)\+([a-z][fm]_[a-z0-9]+)\(([1-9]\d?)\)$/.exec(value);
  if (!match || value.length > 120) return null;
  const [, first, a, second, b] = match;
  if (first === second || Number(a) + Number(b) !== 100 || !kokoroLanguage(first) || kokoroLanguage(first) !== kokoroLanguage(second)) return null;
  return { first, second, percent: Number(a) };
}

export function voiceName(id: string): string {
  return id.replace(/^[a-z][fm]_/, "").replace(/^./, (letter) => letter.toUpperCase());
}

export function mixLabel(mix: VoiceMix): string {
  return [voiceName(mix.first), mix.percent + "%", "·", voiceName(mix.second), (100 - mix.percent) + "%"].join(" ");
}

export function mixerChoices(list: VoiceList, language?: TableLanguage) {
  if (list.provider !== "kokoro") return [];
  // Two IDs and "(99)+(99)" have to fit the 120-character voice field.
  // Offer a first voice only if it has a partner in the same language.
  const counts = new Map<TableLanguage, number>();
  const seen = new Set<string>();
  const pool = list.voices.filter(({ id }) => {
    const lang = kokoroLanguage(id);
    if (!lang || (language && lang !== language) || id.length > 55 || seen.has(id)) return false;
    seen.add(id);
    counts.set(lang, (counts.get(lang) ?? 0) + 1);
    return true;
  });
  return pool.filter(({ id }) => counts.get(kokoroLanguage(id)!)! > 1);
}

export function recommendations(list: VoiceList, genre?: Genre, language?: TableLanguage) {
  if (list.provider !== "kokoro" || !genre || language !== "english" || !Object.hasOwn(pairings, genre)) return null;
  const [female, male, [left, right, percent]] = pairings[genre];
  const ids = new Set(list.voices.map((v) => v.id));
  const man = ids.has(male) ? male : genre === "horror" && ids.has("bm_george") ? "bm_george" : "";
  const first = ids.has(left) ? left : female;
  const second = ids.has(right) ? right : man;
  return {
    female: ids.has(female) ? female : "",
    male: man,
    mix: ids.has(first) && ids.has(second) ? { first, second, percent } : null,
  };
}

export function initialMix(choices: VoiceList["voices"], value: string, suggested?: VoiceMix | null): VoiceMix | null {
  if (!choices.length) return null;
  const current = readMix(value);
  const has = (id: string) => choices.some((v) => v.id === id);
  if (current && has(current.first) && has(current.second)) return current;
  if (suggested && has(suggested.first) && has(suggested.second)) return suggested;
  const first = has(value) ? value : choices[0].id;
  const second = choices.find((v) => v.id !== first && kokoroLanguage(v.id) === kokoroLanguage(first))?.id;
  return second ? { first, second, percent: 50 } : null;
}

export function readFavourites(raw: string | null): FavouriteMix[] {
  if (!raw) return [];
  try {
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows)) return [];
    return rows.filter((v) => typeof v?.name === "string" && v.name.trim() && v.name.length <= 40 && typeof v.voice === "string" && readMix(v.voice));
  } catch {
    return [];
  }
}
