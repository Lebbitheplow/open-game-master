// Recordings picked, dropped or shared to the app, read before a byte is
// sent: what is wrong with the pick, if anything, and the day it was most
// likely played. Pure, so the dialog and the tests read the same rules.
import { looksLikeAudioName } from "./audio-format-logic.ts";

export type PickedFile = { name: string; size: number; lastModified: number };

export type PickProblem =
  | { kind: "notAudio"; name: string }
  | { kind: "empty"; name: string }
  | { kind: "zipWithOthers" }
  | { kind: "tooMany"; count: number; max: number }
  | { kind: "tooBig"; bytes: number; max: number };

const isZip = (name: string) => /\.zip$/i.test(name);

// Several recordings go as one zip of tracks (zip-pack-logic.ts), so they
// share the one upload's limit, and a zip must come on its own.
export function pickProblem(files: PickedFile[], maxBytes: number, maxTracks: number): PickProblem | null {
  for (const file of files) {
    if (!looksLikeAudioName(file.name) && !isZip(file.name)) return { kind: "notAudio", name: file.name };
    if (file.size <= 0) return { kind: "empty", name: file.name };
  }
  if (files.length > 1 && files.some((file) => isZip(file.name))) return { kind: "zipWithOthers" };
  if (files.length > maxTracks) return { kind: "tooMany", count: files.length, max: maxTracks };
  const bytes = files.reduce((sum, file) => sum + file.size, 0);
  if (bytes > maxBytes) return { kind: "tooBig", bytes, max: maxBytes };
  return null;
}

function dayOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// A phone saves a recording when it stops, so a file shared days later
// still says the day it was played. Today when the files say nothing
// believable (no time, a time ahead, or one over a year old).
export function playedDayFor(files: Array<{ lastModified: number }>, now: Date): string {
  const newest = Math.max(0, ...files.map((file) => (Number.isFinite(file.lastModified) ? file.lastModified : 0)));
  const yearAgo = now.getTime() - 366 * 24 * 60 * 60 * 1000;
  if (!newest || newest > now.getTime() + 60_000 || newest < yearAgo) return dayOf(now);
  return dayOf(new Date(newest));
}
