// Finding a reader's place again in a passage that was drawn anew: the same
// words, laid out another way (a line now a speaker's card, dice cards above
// it) or put another way (a sentence cut, a translation come in). Pure, so it is
// tested without a browser (scripts/test-reading-place.mjs).

// How many letters name a place: the longer stretch first, since it is surer,
// then a shorter one for a passage cut or reworded close by.
const SPANS = [24, 12];

// Only what is read counts: quotation marks, spaces and emphasis come and go
// between one drawing of a passage and the next.
export function isLetter(character: string): boolean {
  return /[\p{L}\p{N}]/u.test(character);
}

// Where the letter at `at` of `before` stands in `after`, by the letters from
// it on. Of several such places the one nearest where it was; null when the
// passage no longer says it.
export function samePlace(before: string, at: number, after: string): number | null {
  for (const span of SPANS) {
    const said = before.slice(at, at + span);
    if (said.length < SPANS[SPANS.length - 1]) {
      return null;
    }
    let best: number | null = null;
    for (let found = after.indexOf(said); found !== -1; found = after.indexOf(said, found + 1)) {
      if (best === null || Math.abs(found - at) < Math.abs(best - at)) {
        best = found;
      }
    }
    if (best !== null) {
      return best;
    }
  }
  return null;
}
