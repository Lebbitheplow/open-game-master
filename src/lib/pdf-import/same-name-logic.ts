import { isProperName } from "./people-logic.ts";
import { areaOf } from "./tables-logic.ts";
import { fold } from "./title-words-logic.ts";

// One person or place under two names. A book introduces "Captain Sheila
// Coppertree" and a model reading it writes "Sheila Coppertree"; the book
// keys a room "8. The Crew" and the model says "Area 8: The Crew". Taken as
// written, the GM has each of them twice. Pure.

const RANK = /^(?:captain|sergeant|mayor|sir|lady|lord|dame|king|queen|prince|princess|duke|baron(?:ess)?|count(?:ess)?|father|mother|brother|sister|elder|old|doctor|dr|professor|chief|commander)$/;
const PARTICLE = /^(?:of|the|de|del|la|von|van|der|du|le)$/;
const nameWords = (name: string) => fold(name.replace(/\s*\([^)]*\)$/, "")).split(" ").filter((word) => word && !RANK.test(word) && !PARTICLE.test(word));

// Whether every word of the shorter name is one of the longer's: "Wen" and
// "Wen Reedbank", "Captain Voss" and "Captain Mara Voss".
function shares(a: string, b: string): boolean {
  if (!isProperName(a.replace(/\s*\([^)]*\)$/, "")) || !isProperName(b.replace(/\s*\([^)]*\)$/, ""))) return false;
  const [short, long] = [nameWords(a), nameWords(b)].sort((x, y) => x.length - y.length);
  return short.length > 0 && short.every((word) => long.includes(word));
}

// The one of `people` a name means. Two of a family share its name, so a
// name that fits more than one is nobody's.
export function samePerson<T extends { name: string }>(name: string, people: T[]): T | null {
  const fit = people.filter((person) => shares(name, person.name));
  return fit.length === 1 ? fit[0] : null;
}

// The fuller of two names for one person.
export const fullerName = (a: string, b: string): string => (nameWords(b).length > nameWords(a).length ? b : a);

export type NamedPlace = { name: string; data: Record<string, unknown> };
// A place is the same with its article or without, in the languages books
// come in ("La Halte", "Halte").
const placeKey = (name: string) => fold((areaOf(name)?.name ?? name).replace(/^l['\u2019]\s*/i, "")).replace(/^(?:the|les?|la|el|los|las|il|lo|gli|der|die|das) (?=\S)/, "");

// The one of `places` some words mean: its name, its name with more about
// it ("The Dock (Caves)", "Old Lighthouse, upstairs"), or its key
// ("Area 4").
export function samePlace<T extends NamedPlace>(words: string, places: T[]): T | null {
  const only = (fit: T[]) => (fit.length === 1 ? fit[0] : null);
  const named = (name: string) => (name.trim() ? only(places.filter((place) => placeKey(place.name) === placeKey(name.trim()))) : null);
  const direct = named(words) ?? named(words.replace(/\s*\([^)]*\)\s*$/, ""));
  if (direct) return direct;
  const key = /^(?:areas?|rooms?|locations?)\s+([A-Z]{0,2}\d{1,3}[a-z]?)(?![\p{L}\d]|\s*[\u2013-]\s*\d)/iu.exec(words)?.[1].toUpperCase();
  const keyed = key ? only(places.filter((place) => String(place.data.areaKey ?? "").toUpperCase() === key)) : null;
  return keyed ?? named(words.split(/,\s/)[0]);
}
