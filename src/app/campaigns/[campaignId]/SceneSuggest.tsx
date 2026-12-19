"use client";

import { Lightbulb, Loader2, X } from "lucide-react";
import type { CSSProperties } from "react";
import { Tooltip } from "@/components/ui/Tooltip";
import { useT } from "@/lib/locale";

// Suggest out of a fight (issue 1410): a button beside the composer's kinds
// and the drafts it brings. A draft is something the character could try,
// written from the chronicle the whole table reads and the character's own
// sheet (src/lib/dm/suggest.ts), so it knows nothing the player does not.
// Pressing one puts its words in the message box and sends nothing: the
// player edits them, sends them as their own, and the GM rules on them as
// on anything typed.

export type SceneIdea = { label: string; text: string };

// The drafts out of the route's answer, or null for anything else.
export function readSceneIdeas(data: unknown): SceneIdea[] | null {
  const ideas = (data as { ideas?: unknown } | null)?.ideas;
  if (!Array.isArray(ideas)) return null;
  const read = ideas.flatMap((idea): SceneIdea[] => {
    const entry = idea as { label?: unknown; text?: unknown } | null;
    return entry && typeof entry.text === "string" && entry.text.trim()
      ? [{ label: typeof entry.label === "string" && entry.label.trim() ? entry.label : entry.text, text: entry.text }]
      : [];
  });
  return read.length ? read : null;
}

export function SceneSuggestButton({ asking, onAsk }: { asking: boolean; onAsk: () => void }) {
  const t = useT();
  return (
    <Tooltip content={t("Not sure what to do? See three things your character could try. They are drafts: nothing is sent until you send it.")}>
      <button
        type="button"
        onClick={onAsk}
        disabled={asking}
        aria-busy={asking || undefined}
        data-suggest-ask=""
        className="session-mode session-suggest ml-auto disabled:opacity-70"
      >
        <span className="flex size-6 items-center justify-center" aria-hidden="true">
          {asking ? <Loader2 className="size-4 animate-spin" /> : <Lightbulb className="size-4" />}
        </span>
        {asking ? t("Thinking…") : t("Suggest")}
      </button>
    </Tooltip>
  );
}

export function SceneIdeas({ ideas, onUse, onDismiss }: { ideas: SceneIdea[]; onUse: (idea: SceneIdea) => void; onDismiss: () => void }) {
  const t = useT();
  return (
    <div className="session-ideas mb-2 rounded-xl border border-amber-500/30 bg-stone-950/80 p-2 shadow-elev-1" role="group" aria-label={t("Ideas for your character")}>
      <div className="flex items-center gap-2">
        <Lightbulb className="size-3.5 shrink-0 text-amber-300" aria-hidden="true" />
        <span className="session-ideas-title min-w-0 font-display text-[11px] uppercase tracking-[0.14em] text-amber-200/90">{t("Things you could try")}</span>
        <span className="session-ideas-hint hidden min-w-0 truncate text-[11px] text-stone-400 sm:inline">{t("Press one to put it in the box. Change it as you like.")}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("Hide the ideas")}
          className="tap-reach ml-auto flex size-9 shrink-0 items-center justify-center rounded-lg text-stone-500 hover:text-amber-200 sm:size-7"
        >
          <X className="size-4" />
        </button>
      </div>
      <ul className="mt-1 flex flex-col gap-1">
        {ideas.map((idea, index) => (
          <li key={idea.text} className="session-idea-row" style={{ "--i": index } as CSSProperties}>
            <button
              type="button"
              onClick={() => onUse(idea)}
              data-suggest-idea=""
              className="session-idea flex min-h-10 w-full flex-col items-start rounded-lg border border-stone-700/60 bg-stone-900/60 px-2.5 py-1.5 text-left"
            >
              <span className="session-idea-label font-display text-sm font-semibold text-amber-100">{idea.label}</span>
              {idea.label !== idea.text ? <span className="session-idea-text font-serif text-[13px] leading-snug text-stone-300">{idea.text}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
