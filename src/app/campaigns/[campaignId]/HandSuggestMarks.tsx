"use client";

import { createContext, useContext } from "react";
import type { SuggestionMark } from "@/lib/battlemap/hand-suggest";

// Suggest's picks, as marks on the cards themselves (issue 1410). A pick is
// a card already in the hand, so it is shown where the card is: a gold rim
// and the pick's place (1, 2, 3) on the card's corner, in the fan, inside a
// group and behind "more" alike. Nothing is added to the screen beside the
// cards, which a fight has little room for. The Hand puts the marks in this
// context, and each card face reads its own.
type Marks = ReadonlyMap<string, SuggestionMark>;

const NO_MARKS: Marks = new Map();

export const HandSuggestContext = createContext<Marks>(NO_MARKS);

// The mark on one card, or null. A card that cannot be played wears none.
export function useSuggestionMark(cardId: string | null): SuggestionMark | null {
  const marks = useContext(HandSuggestContext);
  return (cardId ? marks.get(cardId) : null) ?? null;
}

// The best place among the cards a stack holds (1 is first), or 0 for none.
export function useSuggestionRank(cards: ReadonlyArray<{ id: string; disabled: string | null }>): number {
  const marks = useContext(HandSuggestContext);
  let best = 0;
  for (const card of cards) {
    const rank = card.disabled ? 0 : (marks.get(card.id)?.rank ?? 0);
    if (rank && (!best || rank < best)) best = rank;
  }
  return best;
}

// The pick's place, on the card's corner. Read aloud by the card's own
// description, so the digit itself is hidden from a screen reader.
export function HandSuggestBadge({ rank }: { rank: number }) {
  return (
    <span className="hand-suggest-badge" data-rank={rank} aria-hidden="true">
      {rank}
    </span>
  );
}
