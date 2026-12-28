"use client";

import { Eye, EyeOff, Loader2, ScanEye } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { Sheet } from "@/components/ui/Sheet";
import { SectionHead } from "@/components/ui/SectionHead";
import { LoreBody } from "@/app/workshop/lore/LoreFields";
import { StorytellerSees } from "@/app/workshop/lore/StorytellerSees";
import { CATEGORY_LABELS, type LoreEntryView } from "@/app/workshop/lore/types";
import type { LoreLinkTarget } from "@/lib/dm/world-lore-logic";
import { SayLine } from "@/components/SayLine";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// Two ways for the story's seat to check the lore from the other side: "What
// the storyteller sees" (StorytellerSees.tsx) and "View as a player", which
// swaps the panel's list for the lore exactly as a player receives it
// (the lore route's ?as=player, src/lib/worldforge/player-view-logic.ts).
// Wraps the panel's own list, so the panel keeps its layout either way.
export function LoreLenses({
  campaignId,
  steersStory,
  targets,
  refreshKey,
  children,
}: {
  campaignId: string;
  steersStory: boolean;
  targets: LoreLinkTarget[];
  refreshKey: number | string;
  children: ReactNode;
}) {
  const t = useT();
  const capabilities = useCapabilities();
  const [asPlayer, setAsPlayer] = useState(false);
  const [sees, setSees] = useState(false);
  const keys = hostOffers(capabilities, "loreKeys");
  const view = hostOffers(capabilities, "playerView");
  if (!steersStory || (!keys && !view)) return <>{children}</>;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5" data-testid="lore-lenses">
        {keys ? (
          <button type="button" onClick={() => setSees(true)} className={cn(ui.btnSmall, "min-h-10")}>
            <ScanEye className="size-4" aria-hidden="true" /> {t("What the storyteller sees")}
          </button>
        ) : null}
        {view ? (
          <button
            type="button"
            aria-pressed={asPlayer}
            onClick={() => setAsPlayer((current) => !current)}
            className={cn(ui.btnSmall, "min-h-10", asPlayer && "border-sky-600 bg-sky-950/50 text-sky-100")}
          >
            {asPlayer ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
            {asPlayer ? t("Back to the GM's view") : t("View as a player")}
          </button>
        ) : null}
      </div>
      {asPlayer ? <PlayerLore campaignId={campaignId} targets={targets} refreshKey={refreshKey} /> : children}
      <Sheet open={sees} onOpenChange={setSees} title={t("What the storyteller sees")} className="lg:w-[min(92vw,40rem)]">
        {sees ? <StorytellerSees campaignId={campaignId} /> : null}
      </Sheet>
    </div>
  );
}

type PlayerAnswer = { entries: LoreEntryView[]; forSome: number; heldBack: number };

function PlayerLore({ campaignId, targets, refreshKey }: { campaignId: string; targets: LoreLinkTarget[]; refreshKey: number | string }) {
  const t = useT();
  const [answer, setAnswer] = useState<PlayerAnswer | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let stopped = false;
    fetch(`/api/campaigns/${campaignId}/lore?as=player`)
      .then(async (response) => {
        const payload = (await response.json().catch(() => ({}))) as Partial<PlayerAnswer> & { error?: string };
        if (stopped) return;
        if (!response.ok || !Array.isArray(payload.entries)) {
          setError(payload.error ?? t("The players' view could not be read."));
          return;
        }
        setError("");
        setAnswer({ entries: payload.entries, forSome: payload.forSome ?? 0, heldBack: payload.heldBack ?? 0 });
      })
      .catch(() => !stopped && setError(t("Could not reach the server. Try again.")));
    return () => {
      stopped = true;
    };
  }, [campaignId, refreshKey, t]);

  if (error) return <p role="alert" className="text-xs text-red-400">{error}</p>;
  if (!answer) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-stone-500">
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {t("Reading the lore as a player...")}
      </p>
    );
  }
  return (
    <section aria-label={t("The lore as a player sees it")} className="reveal space-y-2 rounded-lg border border-sky-800/50 bg-sky-950/10 p-2.5" data-testid="player-lore">
      <p className="text-xs text-sky-200">
        {t("This is the lore a player reads: secret passages are gone, and entries only you read are left out.")}
        {answer.heldBack ? ` ${t("{count} entries are yours alone.", { count: answer.heldBack })}` : ""}
        {answer.forSome ? ` ${t("{count} entries are written for named players and show only to them.", { count: answer.forSome })}` : ""}
      </p>
      {answer.entries.length ? (
        <ul className="stagger space-y-1">
          {answer.entries.map((entry) => (
            <li key={entry.id} className="panel rounded-lg">
              <button
                type="button"
                aria-expanded={open === entry.id}
                onClick={() => setOpen((current) => (current === entry.id ? null : entry.id))}
                className="flex min-h-10 w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                <span className="flex-1 text-stone-100">{entry.title}</span>
                <span className="text-[11px] text-stone-500">{t(CATEGORY_LABELS[entry.category])}</span>
              </button>
              {open === entry.id ? (
                <div className="reveal space-y-1 border-t border-stone-800 px-2.5 py-2">
                  <SayLine say={entry.say} />
                  <LoreBody entry={entry} targets={targets} />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <div className="space-y-1">
          <SectionHead title={t("Nothing yet")} glyph="system-lore" level="h4" className="mb-0" />
          <p className="text-xs text-stone-500">{t("The players have no lore to read yet.")}</p>
        </div>
      )}
    </section>
  );
}
