"use client";

import { useState, type ReactNode } from "react";
import { Select } from "@/components/ui/Select";
import { ChevronDown, ChevronRight } from "lucide-react";
import { GameIcon } from "@/components/ui/GameIcon";
import { cn } from "@/lib/cn";
import { readWrite } from "@/lib/load-state";
import { ui } from "@/lib/ui";
import { PanelError } from "@/app/campaigns/[campaignId]/PanelKit";
import { StoryCluesPanel } from "@/app/campaigns/[campaignId]/StoryCluesPanel";
import { StoryClocksPanel } from "@/app/campaigns/[campaignId]/StoryClocksPanel";
import { AlertTriangle } from "lucide-react";
import { beatLabel, type BeatKind, type Suggestion } from "@/lib/workshop/board";
import type { CompileSummary } from "@/lib/workshop/board-compile";
import { useT, useTp } from "@/lib/locale";

// What sits beside the workshop board: what the board is missing and what
// it becomes. Both are collapsible cards so a phone can fold them away under
// the cards, and both say exactly what the DM console's list says, because
// the suggestions are the same arithmetic and the compile the same summary.
//
// Neither of these is AI, so neither is ever hidden. The suggestions are
// counted over the board (lib/workshop/board.ts) and the compile is what an
// import would create; both stay in a workshop with no model at all.

function AsideCard({
  title,
  icon,
  children,
  tour,
}: {
  title: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  // The guided tour's name for this card.
  tour?: string;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className={cn(ui.card, "p-3")} data-tour={tour}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex min-h-10 w-full items-center gap-2 text-left font-display text-sm tracking-wide text-amber-100"
      >
        {icon}
        {title}
        {open ? (
          <ChevronDown className="ml-auto size-4 text-stone-500" />
        ) : (
          <ChevronRight className="ml-auto size-4 text-stone-500" />
        )}
      </button>
      {open ? <div className="reveal mt-2 flex flex-col gap-1.5">{children}</div> : null}
    </section>
  );
}

export function SuggestionsCard({
  suggestions,
  busy,
  onAdd,
}: {
  suggestions: Suggestion[];
  busy: boolean;
  onAdd: (kind: BeatKind, title: string) => void;
}) {
  const t = useT();
  if (!suggestions.length) {
    return null;
  }
  return (
    <AsideCard title={t("What this board is missing", { context: "workshop.boardAsides.missingTitle" })} icon={<GameIcon icon={{ kind: "glyph", key: "rest-inspiration" }} size="size-7" />} tour="storyboard-missing">
      <p className="text-[11px] text-stone-500">
        {t("Counted, not guessed. Nothing here asked a model what your story needs.")}
      </p>
      {suggestions.map((suggestion) => (
        <div key={suggestion.id} className="flex flex-wrap items-center gap-2 text-xs">
          <span className="flex-1 text-xs text-stone-400">{suggestion.reason}</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => onAdd(suggestion.kind, suggestion.title)}
            className={cn(ui.btnSmall, "px-2 py-1.5")}
          >
            + {beatLabel(suggestion.kind, t)}
          </button>
        </div>
      ))}
    </AsideCard>
  );
}

// The shared workshop a chapter draws on (#159). Picking one puts its cast,
// places, maps and fights in every picker on this board, live; a workshop
// other chapters already draw on says so instead, because it cannot draw on
// another itself.
export function SharedWorkshopCard({
  workshopId,
  shared,
  onChanged,
}: {
  workshopId: string;
  shared: {
    common: { id: string; title: string } | null;
    choices: Array<{ id: string; title: string }>;
    chapters: Array<{ id: string; title: string }>;
  };
  onChanged: () => void;
}) {
  const t = useT();
  const tp = useTp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // A choice that dies on the connection is said (WA-05); with no answer it
  // may have landed, so the board is read again and the picker shows which.
  async function choose(commonWorkshopId: string) {
    setBusy(true);
    setError("");
    try {
      const sent = await readWrite(t,
        fetch(`/api/workshops/${workshopId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ commonWorkshopId }),
        }),
        t("That could not be changed."),
      );
      if (sent.error !== null) {
        setError(sent.error);
        if (sent.unanswered) onChanged();
        return;
      }
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <AsideCard
      title={t("Shared workshop")}
      icon={<GameIcon icon={{ kind: "glyph", key: "system-cast" }} size="size-7" />}
      tour="storyboard-shared"
    >
      {shared.chapters.length ? (
        <p className="text-xs text-stone-400">
          {tp("One chapter draws on this workshop: {list}. Its cast, places, maps and fights show in their pickers.", "{count} chapters draw on this workshop: {list}. Its cast, places, maps and fights show in their pickers.", { count: shared.chapters.length, list: shared.chapters.map((chapter) => chapter.title).join(", ") })}
        </p>
      ) : (
        <>
          <p className="text-xs text-stone-400">
            {t("Write the recurring cast, places, maps and fights once in one workshop, and let each chapter's cards pick from it. Picks follow the shared rows as they change. A campaign that imports this chapter brings what its cards pick, once, and later chapters reuse it.")}
          </p>
          <Select
            label={t("Draws on")}
            value={shared.common?.id ?? ""}
            disabled={busy}
            onChange={(id) => void choose(id)}
            options={[
              { value: "", label: t("Nothing shared") },
              ...shared.choices.map((choice) => ({
                value: choice.id,
                label: choice.title,
                icon: { kind: "glyph" as const, key: "system-storyboard" },
              })),
            ]}
          />
        </>
      )}
      {error ? <PanelError className="text-[11px]">{error}</PanelError> : null}
    </AsideCard>
  );
}

export function CompileCard({ summary }: { summary: CompileSummary }) {
  const t = useT();
  return (
    <AsideCard title={t("What this becomes")} icon={<GameIcon icon={{ kind: "glyph", key: "tab-campaigns" }} size="size-7" />} tour="storyboard-compile">
      <p className="text-xs text-stone-400">
        {summary.lines.length
          ? t("Imported into a campaign, this board becomes {list}.", { list: summary.lines.join(", ") })
          : t("Nothing yet. Cards become lore, quests, prepared fights, GM notes and the story arc.", { context: "workshop.boardAsides.becomesNone" })}
      </p>
      {summary.arcRefusal ? (
        <p className="reveal text-[11px] text-amber-300/70">{summary.arcRefusal}</p>
      ) : null}
      <CompileWarnings warnings={summary.warnings} />
    </AsideCard>
  );
}

// What the clue checks found (src/lib/story/clues-logic.ts), said before the
// board is brought into a campaign: a secret the story waits on with fewer
// than three clues, a clue that reveals nothing.
export function CompileWarnings({ warnings }: { warnings: string[] }) {
  const t = useT();
  if (!warnings?.length) return null;
  return (
    // A live region around the list, not on it: role="status" on the <ul>
    // takes away its list role and orphans its items.
    <div role="status">
      <ul className="stagger mt-1 space-y-1" aria-label={t("Before you play this")} data-compile-warnings="">
        {warnings.map((warning) => (
          <li key={warning} className="flex items-start gap-1.5 text-[11px] leading-snug text-amber-300/90">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>{warning}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// The board's secrets and clues, and the workshop's clocks, folded beside it
// like the rest. `refreshKey` moves with the board, so a hidden card added
// above shows up here as a secret to give clues to.
export function SecretsCard({ workshopId, refreshKey, onChanged }: { workshopId: string; refreshKey: number; onChanged: () => void }) {
  const t = useT();
  return (
    <AsideCard title={t("Secrets and clues")} icon={<GameIcon icon={{ kind: "glyph", key: "quest-hidden" }} size="size-7" />} tour="storyboard-secrets">
      <StoryCluesPanel campaignId={workshopId} refreshKey={refreshKey} workshop compact onChanged={onChanged} />
    </AsideCard>
  );
}

export function ClocksCard({ workshopId, refreshKey }: { workshopId: string; refreshKey: number }) {
  const t = useT();
  return (
    <AsideCard title={t("Clocks")} icon={<GameIcon icon={{ kind: "glyph", key: "tab-timeline" }} size="size-7" />} tour="storyboard-clocks">
      <p className="text-[11px] leading-snug text-stone-500">
        {t("A clock fills as a faction, a quest or a threat moves on, and what you wrote happens when it is full. Clocks come into a campaign with the board and the factions.")}
      </p>
      <StoryClocksPanel campaignId={workshopId} refreshKey={refreshKey} workshop compact />
    </AsideCard>
  );
}
