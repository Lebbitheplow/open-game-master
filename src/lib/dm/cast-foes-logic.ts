// The person the party is fighting, and the fight that does not have them in
// it (issue 1567). A boss the storyteller had registered with set_npc has no
// stat block, so start_encounter knew no monster by their name and refused
// the roster; sent again without them it ran, the servants died, the fight
// was won, and the next blow at the boss brought the same servants back.
// Pure, database-free; cast-foes.ts reads the rows and calls these.

import { CR_XP, encounterCeiling, evaluateEncounter, thresholdsForParty } from "../srd/encounter-math.ts";
import type { CampaignDifficulty } from "../campaign-types.ts";
import { containsPhrase, textKey } from "../language/text-logic.ts";

// How long after a fight its fallen are the ones just beaten here, in minutes
// of world time: a scene, not a day.
export const SAME_SCENE_MINUTES = 60;

// How a person's challenge may pass the strongest character's level. The
// budget alone let a party of four at tenth level meet one creature whose
// single round downs any of them.
const ABOVE_THE_PARTY = 1;

// The challenge a person with no stat block fights at: the highest that
// keeps the whole fight under deadly for this party, and within what the
// table's difficulty allows. With so many beside them that they would come
// out weaker than their own servants, they are rated as if alone: the roster
// is then refused as too deadly, and the refusal says to leave out servants.
export function standInCr(levels: readonly number[], beside: readonly number[], led: readonly number[], count: number, difficulty: CampaignDifficulty): number {
  const party = [...levels];
  const { deadly } = thresholdsForParty(party);
  const ceiling = encounterCeiling(difficulty, deadly);
  const highest = Math.max(1, ...party) + ABOVE_THE_PARTY;
  const ratings = [...CR_XP.keys()].filter((cr) => cr <= highest);
  const fits = (cr: number, others: readonly number[], mounts: readonly number[]) => {
    const { adjustedXp } = evaluateEncounter(party, [...others, ...new Array<number>(Math.max(1, count)).fill(cr)], [...mounts]);
    return adjustedXp < deadly && adjustedXp <= ceiling;
  };
  const least = Math.max(0, ...beside);
  const together = ratings.filter((cr) => cr >= least && fits(cr, beside, led));
  return Math.max(0, ...(together.length ? together : ratings.filter((cr) => fits(cr, [], []))));
}

// Whether the record puts a person where the party is. Their own place
// decides when it is known; `told` is what the fight was said to be about,
// for one registered with no place, or with a place inside this one.
export function personIsHere(person: { names: readonly string[]; location: string }, place: string, told: string): boolean {
  const theirs = textKey(person.location);
  const here = textKey(place);
  if (theirs && here && theirs === here) {
    return true;
  }
  if (theirs && here && !containsPhrase(person.location, place) && !containsPhrase(place, person.location)) {
    return false;
  }
  return Boolean(told) && person.names.some((name) => Boolean(textKey(name)) && containsPhrase(told, name));
}

// Whether a roster is the wave that just fell, come again: every creature
// asked for is of a kind among the fallen, and none is somebody the record
// knows. How many does not matter: three rats where two fell are the same
// servants.
export function repeatsTheFallen(asked: readonly { kind: string; known: boolean }[], fallen: readonly string[]): boolean {
  const kinds = new Set(fallen);
  return asked.length > 0 && asked.every((entry) => !entry.known && kinds.has(entry.kind));
}

// How a fight the party came out of on top may have ended: its foes fell, or
// what was left of them ran. A side whose nerve broke (morale.ts) ends most
// fights the second way, and the boss who was never in it stands there all
// the same.
export function partyPrevailed(outcome: string): boolean {
  return outcome === "victory" || outcome === "enemies_fled";
}

// The foes of the fight just over: who fell in it, and who ran from it.
export type Beaten = { fallen: readonly string[]; fled: readonly string[] };

const listed = (names: readonly string[]) => names.join(" and ");

export function beatenLine({ fallen, fled }: Beaten): string {
  return [...(fallen.length ? [`${listed(fallen)} fell to the party`] : []), ...(fled.length ? [`${listed(fled)} ran from it`] : [])].join(" and ");
}

// One who ran may turn back, as itself and not as a fresh creature: the row
// it left with is asked for by its id (GAME STATE lists them, foe-return.ts).
const mayReturn = ({ fled }: Beaten) => (fled.length ? ` One who ran comes back only with returning=<enemyId>.` : "");
const entries = (names: readonly string[]) => names.map((name) => JSON.stringify({ monster: name })).join(",");

// GAME STATE's and a result's line on who is hostile, here and out of the
// fight, for the GM alone.
export function notInFightLine(names: readonly string[]): string {
  if (!names.length) {
    return "";
  }
  return `Hostile and at this place, but NOT in this fight (GM only): ${names.join(", ")}. They cannot strike or be struck until add_enemies brings them in: {"enemies":[${entries(names)}]}. Call it as soon as they take a hand in the fight or anyone attacks them.`;
}

export function neverFoughtLine(names: readonly string[]): string {
  if (!names.length) {
    return "";
  }
  return `Still standing (GM only): ${listed(names)}, hostile and at this place, never in the fight just won. If the party and ${listed(names)} fight, call start_encounter with {"enemies":[${entries(names)}]}; those who fell stay down.`;
}

export function repeatedWaveRefusal(beaten: Beaten, names: readonly string[]): string {
  return `Moments ago ${beatenLine(beaten)}, and ${listed(names)}, hostile and at this place, was never in that fight. Start this one with ${listed(names)} in it: {"enemies":[${entries(names)}]}, and others beside them only if new ones truly arrive. If ${listed(names)} left, send set_npc with the location they are at, then this again.${mayReturn(beaten)} No fight was started.`;
}

export function repeatedWaveNote(beaten: Beaten): string {
  return `In the fight just over ${beatenLine(beaten)}: these are others, so tell where they came from.${mayReturn(beaten)} If the party is really fighting someone the story shows who is not listed here, bring them in now with add_enemies (monster: the nearest creature, name: theirs).`;
}
