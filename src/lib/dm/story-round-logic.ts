// The one correction round a turn's story gets. Pure.
//
// Each thing a telling could get wrong used to have a shot of its own: a deed
// with no check, an arrival with no move, hours with no clock, a post passed
// over, a spell nobody cast, a thing that changed hands. A reply with three
// faults went back three times, and the third time there was no call left to
// tell it with: a turn has four (turn.ts MAX_MODEL_CALLS), each 20 to 60
// seconds on a local model. Now all of them are gathered from the one reading
// and go back in one message (epic run 2027-01-01).
//
// A fight the prose starts, ends or fights with no call keeps a shot of its
// own, before this one and after it: until it is made there is no fight for
// anything to be true of.

// Why a draft is taken back (draft-keep-logic.ts SetAsideDraft): the guard's
// quotes, whether what follows a quote rests on it, whom the dice or the
// correction decide for, and the tools that make the quotes true. `premised`:
// all of it rests on a result nobody had (a night's rest, a journey), so
// none of it is kept.
// `beside`: it stood beside dice or a call the engine turned down. `deed`:
// one hero's deed told with nothing behind it, so only what plainly belongs
// to another hero is kept. `from`: where the turn's conversation stood when it
// was sent back, for a telling that stood while its calls were made.
export type Aside = { quotes?: readonly string[]; rests?: boolean; ruledFor?: readonly string[]; mends?: readonly string[]; premised?: boolean; beside?: boolean; deed?: boolean; from?: number };

// One fault of a telling: what goes back for it and how its draft is kept.
// `standing`: what goes back instead when the telling is true but for a call
// that writes it down and has no other fault, so it stays on the table.
export type StoryFault = { prompt: string; standing?: string; aside: Aside };

const union = (lists: ReadonlyArray<readonly string[] | undefined>) => [...new Set(lists.flatMap((list) => list ?? []))];

// A draft taken back for several things at once is kept as the strictest of
// them keeps it, and is true after all only when every one of them is a thing
// a tool can make true.
export function mergedAside(faults: readonly StoryFault[]): Aside {
  const asides = faults.map((fault) => fault.aside);
  if (asides.length === 1) {
    return asides[0];
  }
  return {
    quotes: union(asides.map((aside) => aside.quotes)),
    ruledFor: union(asides.map((aside) => aside.ruledFor)),
    rests: asides.some((aside) => aside.rests),
    deed: asides.some((aside) => aside.deed),
  };
}

// One fault is told in its own words, as it was before there were several.
export function oneCorrection(prompts: readonly string[]): string {
  if (prompts.length <= 1) {
    return prompts[0] ?? "";
  }
  const each = prompts.map((prompt, at) => `${at + 1}. ${prompt.replace(/^\[System\]\s*/, "")}`);
  return `[System] ${prompts.length} things in your narration cannot stand as told. Put all of them right in one go: make the calls they need first, then tell the moment again once, whole, with everything else as it was.\n${each.join("\n")}`;
}
