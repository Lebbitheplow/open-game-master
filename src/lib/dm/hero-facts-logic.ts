// A hero's backstory as a few fixed facts (arc run 2027-01-01).
//
// A page of backstory is read anew by every planner and told a little
// differently each time. So a long one is written out once, when the story is
// planned, as what happened, to whom, by whom and when, and the planners read
// that in its place, always in the same words. The GM still reads every word
// the player wrote (issue 429: cut at 400 characters, the rival in its last
// lines was never met), and the facts where the prompt has no room for them
// all. A short one is its own facts. Kept on the arc, under the text they were
// made of: an edited backstory is made into facts again, and is read whole
// until then. Pure, and light enough for the browser, which loads the arc's
// own module.

// No facts: the storyteller could not shorten it, and it is read whole.
export type HeroFacts = { of: string; facts: string[] };

// Longer than this, a backstory is made into facts.
const SHORT = 400;
const MAX_FACTS = 10;
const FACT_CHARS = 220;
const MAX_HEROES = 12;

export const needsFacts = (backstory: string) => backstory.trim().length > SHORT;

// What text a list of facts was made of.
export function factsKey(backstory: string): string {
  const text = backstory.replace(/\s+/g, " ").trim();
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0;
  }
  return `${text.length}-${hash.toString(36)}`;
}

export function normalizeHeroFacts(raw: unknown): HeroFacts[] {
  return (Array.isArray(raw) ? raw : [])
    .map((entry) => entry as Record<string, unknown> | null)
    .map((entry) => ({
      of: typeof entry?.of === "string" ? entry.of.slice(0, 40) : "",
      facts: (Array.isArray(entry?.facts) ? entry.facts : []).filter((fact): fact is string => typeof fact === "string" && Boolean(fact.trim())).map((fact) => fact.trim().slice(0, FACT_CHARS)).slice(0, MAX_FACTS),
    }))
    .filter((entry) => entry.of)
    .slice(0, MAX_HEROES);
}

// The backstory as it is told to whoever plans the story.
export function heroTold(backstory: string, known: readonly HeroFacts[] | undefined): string {
  const facts = backstory && needsFacts(backstory) ? known?.find((entry) => entry.of === factsKey(backstory))?.facts : undefined;
  return facts?.length ? facts.join(" ") : backstory;
}
