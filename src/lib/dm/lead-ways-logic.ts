// How a side is led, in its author's words (issue 1500, step 4: "the leader
// and nerve facts feed the engine-run morale planned on #1501. The model
// never sees them"). Three short answers, each left unsaid by default, which
// reads "as usual for its kind":
//
//   shows:  whether the leader is plain to see, or one the party has to find
//           (leader-logic.ts leaderShows is the usual answer);
//   stands: whether it leads from the front or from behind as a fight opens
//           (leader-stand-logic.ts leaderStands);
//   falls:  what the rest do when it falls: they break (the harder save,
//           morale-logic.ts), the next one takes over (no save, and a new
//           leader), or they fight on (no save, and no leader).
//
// An author says them in two places: on a creature made in the Workshop
// (statblock.ts EnemyStats.leadWays), read when that creature is the one
// that leads, and on a prepared fight (encounter-template-logic.ts
// TemplateExtras.leadWays), copied to the fight's row when it is deployed.
// The nearest one that says a thing wins, answer by answer: the fight over
// the creature. A faction or a culture says them on its own page
// (src/lib/worldforge/company.ts companyLeadWaysSlot), as its people's
// default: a fight that names it reads those after the two above
// (lead-ways.ts sideLeadWays).
//
// Only the engine reads these. Nothing here is sent to the storyteller.
//
// Pure: no database. scripts/test-lead-ways-logic.mjs drives it directly.

export const LEAD_SHOWS = ["plain", "found"] as const;
export const LEAD_STANDS = ["front", "behind"] as const;
export const LEAD_FALLS = ["break", "next", "hold"] as const;

export type LeadShows = (typeof LEAD_SHOWS)[number];
export type LeadStands = (typeof LEAD_STANDS)[number];
export type LeadFalls = (typeof LEAD_FALLS)[number];

// An answer left out is "as usual for its kind".
export type LeadWays = { shows?: LeadShows; stands?: LeadStands; falls?: LeadFalls };

const one = <T extends string>(allowed: readonly T[], value: unknown): T | undefined => allowed.find((entry) => entry === value);

// The answers as they are stored: only the ones this list knows, so a word
// from a file written by hand or by a later version is "as usual" here.
export function leadWays(raw: unknown): LeadWays {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const shows = one(LEAD_SHOWS, source.shows);
  const stands = one(LEAD_STANDS, source.stands);
  const falls = one(LEAD_FALLS, source.falls);
  return { ...(shows ? { shows } : {}), ...(stands ? { stands } : {}), ...(falls ? { falls } : {}) };
}

// Whether any of the three is said: a block or a fight that says none
// stores nothing.
export function saysLeadWays(ways: LeadWays | null | undefined): boolean {
  return Boolean(ways && (ways.shows || ways.stands || ways.falls));
}

// One set of answers from several, nearest first: each answer is the first
// source's that says it, so a fight that only says where its leader stands
// leaves the creature's own word on the rest.
export function nearestLeadWays(sources: ReadonlyArray<LeadWays | null | undefined>): LeadWays {
  const said = <K extends keyof LeadWays>(key: K): LeadWays[K] => sources.find((source) => source?.[key])?.[key];
  return leadWays({ shows: said("shows"), stands: said("stands"), falls: said("falls") });
}
