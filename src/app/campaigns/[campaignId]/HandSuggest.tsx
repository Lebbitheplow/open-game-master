"use client";

import { Lightbulb, Loader2, Play } from "lucide-react";
import { Tooltip } from "@/components/ui/Tooltip";
import type { HandAim } from "@/lib/battlemap/hand-play";
import { cardDisplayName } from "@/lib/battlemap/hand-display";
import { END_TURN_ID } from "@/lib/battlemap/hand-layout";
import type { SuggestedCard, SuggestPick } from "@/lib/battlemap/hand-suggest";
import { useLocale, useT } from "@/lib/locale";

// Suggest in the Hand (issue 1410): one button beside the hand's own words,
// on the player's own turn. Pressing it marks up to three cards in the hand
// (HandSuggestMarks.tsx): a marked card pressed is raised already aimed at
// the creature it was picked for, with the reason in its aim bar. Once the
// marks are up the same button plays the first pick ("Do it for me"), so the
// whole of it costs the screen one button and no rows. The marks stay for
// the turn, so after one pick is played the button offers the next. When the
// first pick is End turn the button shows it and plays nothing: the player
// reads why, moves if they mean to, and ends the turn themselves.

// The picks out of the route's answer, or null for anything else.
export function readFightPicks(data: unknown): SuggestPick[] | null {
  const picks = (data as { picks?: unknown } | null)?.picks;
  if (!Array.isArray(picks)) return null;
  const read = picks.flatMap((pick): SuggestPick[] => {
    const entry = pick as { cardId?: unknown; targetId?: unknown; why?: unknown } | null;
    return entry && typeof entry.cardId === "string"
      ? [{ cardId: entry.cardId, targetId: typeof entry.targetId === "string" ? entry.targetId : null, why: typeof entry.why === "string" ? entry.why : "" }]
      : [];
  });
  return read.length ? read : null;
}

const BUTTON =
  "hand-suggest-ask tap-reach ml-auto inline-flex h-9 items-center gap-1 rounded-lg border border-amber-500/35 px-2 font-display text-[11px] uppercase tracking-[0.1em] text-amber-200 hover:border-amber-400/70 hover:text-amber-100 disabled:opacity-70 sm:ml-0 sm:h-7";

export function HandSuggestButton<T extends HandAim>({
  asking,
  first,
  blocked,
  sending,
  onAsk,
  onFirst,
}: {
  asking: boolean;
  // The first pick, once the marks are up; null before.
  first: SuggestedCard<T> | null;
  // Why nothing can be sent right now (the floor is held), or null.
  blocked: string | null;
  sending: boolean;
  onAsk: () => void;
  // Plays the first pick, or raises it when it needs something from the
  // player first (a square for its area, a sentence of their own).
  onFirst: (pick: SuggestedCard<T>, play: boolean) => void;
}) {
  const t = useT();
  const locale = useLocale();
  if (first) {
    const name = cardDisplayName(first.card, locale);
    const move = first.target && first.target.kind !== "self" ? t("{card} on {target}", { card: name, target: first.target.name }) : name;
    const plays = first.ready && blocked === null;
    const shows = first.card.id === END_TURN_ID ? t("Nothing more is suggested for this turn. Shows you End turn, and why.") : t("Raises the first suggestion for you to finish: {move}.", { move });
    return (
      <Tooltip content={blocked ?? (first.ready ? t("Plays the first suggestion now: {move}.", { move }) : shows)}>
        <button type="button" onClick={() => onFirst(first, plays)} disabled={sending} data-suggest-first="" data-lit="" className={BUTTON}>
          {first.ready ? <Play className="size-3.5" aria-hidden="true" /> : <Lightbulb className="size-3.5" aria-hidden="true" />}
          {first.ready ? t("Do it for me") : t("Show me")}
        </button>
      </Tooltip>
    );
  }
  return (
    <Tooltip content={t("Not sure what to play? Marks up to three good cards in your hand for this turn.")}>
      <button type="button" onClick={onAsk} disabled={asking} aria-busy={asking || undefined} data-suggest-ask="" className={BUTTON}>
        {asking ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Lightbulb className="size-3.5" aria-hidden="true" />}
        {asking ? t("Thinking…") : t("Suggest")}
      </button>
    </Tooltip>
  );
}
