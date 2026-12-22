"use client";

import { Check, Loader2, Pin, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { SectionHead } from "@/components/ui/SectionHead";
import type { LorePickTrace } from "@/lib/dm/world-lore-logic";
import { useT } from "@/lib/locale";

// "What the storyteller sees" (src/app/api/campaigns/[campaignId]/lore/preview/route.ts):
// the GM picks one of the table's recent turns, or writes a line the players
// might say, and sees which lore entries that turn would hand the
// storyteller, why each came in (pinned, named, linked, a close match), and
// which were left out for room. It is the turn's own choice, run on demand.

type Turn = { id: string; text: string; at: string };
type Answer = { picks: LorePickTrace[]; chars: number; budgetChars: number; retrievalOff?: boolean };

export function StorytellerSees({ campaignId }: { campaignId: string }) {
  const t = useT();
  const [turns, setTurns] = useState<Turn[] | null>(null);
  const [line, setLine] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    let stopped = false;
    fetch(`/api/campaigns/${campaignId}/lore/preview`)
      .then((response) => (response.ok ? response.json() : { turns: [] }))
      .then((payload: { turns?: Turn[] }) => {
        if (!stopped) setTurns(Array.isArray(payload.turns) ? payload.turns : []);
      })
      .catch(() => !stopped && setTurns([]));
    return () => {
      stopped = true;
    };
  }, [campaignId]);

  async function ask(body: { messageId: string } | { line: string }) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/lore/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => ({}))) as Answer & { error?: string };
      if (!response.ok) {
        setError(payload.error ?? t("The preview could not be made."));
        return;
      }
      setAnswer(payload);
    } catch {
      setError(t("Could not reach the server. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const included = answer?.picks.filter((pick) => pick.included) ?? [];
  const forRoom = answer?.picks.filter((pick) => !pick.included && pick.overBudget) ?? [];
  const capped = answer?.picks.filter((pick) => !pick.included && !pick.overBudget && !pick.weak) ?? [];
  const near = answer?.picks.filter((pick) => !pick.included && pick.weak) ?? [];

  return (
    <div className="space-y-3 text-sm" data-testid="storyteller-sees">
      <p className="text-xs text-stone-400">
        {t("Pick a recent turn or write a line the players might say. You see the lore the storyteller would be handed for it, and why.")}
      </p>
      {turns === null ? (
        <p className="flex items-center gap-1.5 text-xs text-stone-500">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {t("Reading the recent turns...")}
        </p>
      ) : turns.length ? (
        <section aria-label={t("Recent turns")} className="space-y-1">
          <SectionHead title={t("A recent turn")} glyph="tab-log" level="h4" className="mb-0" />
          <ul className="stagger space-y-1">
            {turns.map((turn) => (
              <li key={turn.id}>
                <button
                  type="button"
                  aria-pressed={picked === turn.id}
                  onClick={() => {
                    setPicked(turn.id);
                    void ask({ messageId: turn.id });
                  }}
                  className={cn(ui.btnSmall, "min-h-10 w-full justify-start text-left text-xs", picked === turn.id && "border-amber-600 bg-amber-950/40 text-amber-100")}
                >
                  <span className="line-clamp-2">{turn.text}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <form
        className="space-y-1"
        onSubmit={(event) => {
          event.preventDefault();
          if (!line.trim()) return;
          setPicked(null);
          void ask({ line: line.trim() });
        }}
      >
        <label htmlFor="storyteller-sees-line" className="block text-xs text-stone-300">
          {turns?.length ? t("Or write a line") : t("Write a line the players might say")}
        </label>
        <div className="flex flex-wrap gap-1.5">
          <input
            id="storyteller-sees-line"
            value={line}
            maxLength={1_200}
            onChange={(event) => setLine(event.target.value)}
            placeholder={t("We ask the fence what the Masks want with the ledger.")}
            className={cn(ui.input, "min-w-48 flex-1")}
          />
          <button type="submit" disabled={busy || !line.trim()} className={cn(ui.btnSecondary, "min-h-10")}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Search className="size-4" aria-hidden="true" />} {t("Show the lore")}
          </button>
        </div>
      </form>
      <div aria-live="polite">
        {error ? (
          <p role="alert" className="motion-shake text-xs text-red-400">
            {error}
          </p>
        ) : null}
        {answer && !busy ? (
          <div className="reveal space-y-3" data-testid="storyteller-sees-answer">
            {answer.retrievalOff ? (
              <p className="rounded-lg border border-amber-700/50 bg-amber-950/30 p-2 text-xs text-amber-200">
                {t("This table has lore search switched off in its storyteller settings, so its turns carry the pinned entries only.")}
              </p>
            ) : null}
            <BudgetLine chars={answer.chars} budget={answer.budgetChars} />
            <PickGroup title={t("Handed to the storyteller")} picks={included} tone="in" empty={t("No lore for this turn. Pin an entry, or give it a name the players use.")} />
            {forRoom.length ? <PickGroup title={t("Left out for room")} picks={forRoom} tone="out" hint={t("Named in one line at the end, so the storyteller can look them up. Mark the ones that matter Keep it in.")} /> : null}
            {capped.length ? <PickGroup title={t("Matched, past the most a turn takes")} picks={capped} tone="out" /> : null}
            {near.length ? (
              <details className="text-xs">
                <summary className="min-h-10 cursor-pointer py-2 text-stone-400">{t("Near matches that were not close enough ({count})", { count: near.length })}</summary>
                <PickGroup title="" picks={near} tone="near" />
              </details>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function BudgetLine({ chars, budget }: { chars: number; budget: number }) {
  const t = useT();
  const share = budget > 0 ? Math.min(1, chars / budget) : 0;
  return (
    <div className="space-y-1">
      <p className="text-xs text-stone-400">
        {t("Lore room used: {used} of {budget} characters", { used: chars.toLocaleString(), budget: budget.toLocaleString() })}
      </p>
      <div className="h-1.5 overflow-hidden rounded-full bg-stone-800" role="progressbar" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={chars} aria-label={t("Lore room used")}>
        <div className="h-full origin-left rounded-full bg-amber-400/80 transition-[width] duration-500 ease-out" style={{ width: `${Math.round(share * 100)}%` }} />
      </div>
    </div>
  );
}

// What made an entry come in, in a few plain words; the server's reason
// stays below it in full.
function reasonChip(t: ReturnType<typeof useT>, pick: LorePickTrace): string {
  if (pick.pinned) return t("Pinned");
  if (/named: /.test(pick.reason)) return t("Named");
  if (/linked from /.test(pick.reason)) return t("Linked");
  return t("Close match");
}

function PickGroup({ title, picks, tone, empty, hint }: { title: string; picks: LorePickTrace[]; tone: "in" | "out" | "near"; empty?: string; hint?: string }) {
  const t = useT();
  return (
    <section aria-label={title || undefined} className="space-y-1">
      {title ? <SectionHead title={title} glyph={tone === "in" ? "system-lore" : "tab-notes"} level="h4" aside={picks.length} className="mb-0" /> : null}
      {hint ? <p className="text-[11px] text-stone-500">{hint}</p> : null}
      {picks.length ? (
        <ul className="stagger space-y-1">
          {picks.map((pick) => (
            <li key={pick.id} className={cn("panel rounded-lg px-2.5 py-1.5", tone !== "in" && "opacity-80")}>
              <div className="flex flex-wrap items-center gap-1.5">
                {tone === "in" ? <Check className="size-3.5 text-emerald-400" aria-hidden="true" /> : <X className="size-3.5 text-stone-500" aria-hidden="true" />}
                <span className="font-medium text-stone-100">{pick.title}</span>
                <span className="rounded-full border border-stone-700 px-1.5 text-[10px] uppercase tracking-wide text-stone-400">
                  {pick.pinned ? <Pin className="mr-0.5 inline size-2.5" aria-hidden="true" /> : null}
                  {reasonChip(t, pick)}
                </span>
                {pick.secret ? <span className="rounded-full border border-violet-700/60 px-1.5 text-[10px] uppercase tracking-wide text-violet-300">{t("GM only")}</span> : null}
                {pick.priority === "keep" ? <span className="text-[10px] text-amber-300">{t("Keep it in")}</span> : pick.priority === "spare" ? <span className="text-[10px] text-stone-500">{t("Leave it out first")}</span> : null}
              </div>
              <p className="mt-0.5 text-[11px] text-stone-400">{pick.reason}</p>
            </li>
          ))}
        </ul>
      ) : empty ? (
        <p className="text-xs italic text-stone-500">{empty}</p>
      ) : null}
    </section>
  );
}
