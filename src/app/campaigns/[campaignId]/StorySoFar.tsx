"use client";

import { useEffect, useMemo, useState } from "react";
import { SectionHead } from "@/components/ui/SectionHead";
import type { Chapter } from "@/lib/db/chapters";
import { romanNumeral, type PublicAct } from "@/lib/dm/arc-logic";
import { useT, useTp } from "@/lib/locale";
import { storySoFar } from "@/lib/story-so-far-logic";

// The story so far, above the ways to a hero, for a player who joins a table
// already in play: they had the whole transcript to read and nothing shorter
// (src/lib/story-so-far-logic.ts). It reads what the Story tab reads, the
// chapters every member is sent and the acts' recaps, so it draws nothing at
// a table whose first chapter is still open: that table's story is the
// transcript above the gate, one chapter long at most.
export function StorySoFar({ campaignId }: { campaignId: string }) {
  const t = useT();
  const tp = useTp();
  // The whole list and the acts, as the Story tab asks for them (the table's
  // own snapshot leaves the older summaries and every act out).
  const [read, setRead] = useState<{ chapters: Chapter[]; acts: PublicAct[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/chapters`)
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .then((data: { chapters?: unknown; acts?: unknown } | null) => {
        // A read that failed draws nothing: the catch-up is an extra, and
        // the Story tab is where a failed read is reported and retried.
        if (!cancelled && data) {
          setRead({
            chapters: Array.isArray(data.chapters) ? (data.chapters as Chapter[]) : [],
            acts: Array.isArray(data.acts) ? (data.acts as PublicAct[]) : [],
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId]);

  const story = useMemo(() => (read ? storySoFar(read) : null), [read]);
  if (!story?.passages.length) {
    return null;
  }
  const title = t("The story so far");
  return (
    <section className="w-full text-left" data-story-so-far="">
      <SectionHead title={title} glyph="tab-story" level="h3" className="mb-1" />
      {/* Its own scroll: the gate sits where the composer does, under the
          transcript, and must leave the ways to a hero on screen. Focusable,
          so the keyboard scrolls it too. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling region has to take focus for the arrow keys to scroll it */}
      <div role="group" aria-label={title} tabIndex={0} className="story-so-far-scroll space-y-3 overflow-y-auto pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40">
        {story.passages.map((passage) => (
          <div key={passage.key} data-story-passage={passage.kind}>
            <h4 className="font-display text-sm tracking-wide text-amber-100">
              {passage.kind === "act" ? t("Act {act}", { act: romanNumeral(passage.act) }) : t("Chapter {n}", { n: passage.index })}
              {passage.title ? <span className="text-stone-300">{`: ${passage.title}`}</span> : null}
            </h4>
            {passage.paragraphs.map((paragraph, index) => (
              <p key={index} className={passage.kind === "chapter" && !passage.whole ? "mt-0.5 text-sm leading-relaxed text-stone-400" : "session-recap-text mt-1"}>
                {paragraph}
              </p>
            ))}
          </div>
        ))}
        <p className="text-xs leading-relaxed text-stone-400">
          {story.openChapter !== null ? `${t("Chapter {n} is being played now.", { n: story.openChapter })} ` : ""}
          {story.earlier > 0
            ? tp(
                "{count} earlier chapter is left out here. Every chapter stays in the Story tab.",
                "{count} earlier chapters are left out here. Every chapter stays in the Story tab.",
                { count: story.earlier },
              )
            : t("Every chapter stays in the Story tab.")}
        </p>
      </div>
    </section>
  );
}
