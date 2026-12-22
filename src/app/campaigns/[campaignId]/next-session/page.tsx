"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { ArrowLeft, Printer, RefreshCw } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { PageSkeleton } from "@/components/PageSkeleton";
import { cn } from "@/lib/cn";
import { readLoad, useLoadStatus } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import type { Line, NextSession, Source } from "@/lib/story/next-session-logic";
import { LoadFailed } from "@/app/campaigns/[campaignId]/PanelKit";

// The Next session page: one sheet a GM reads before the table sits down
// (src/lib/story/next-session-logic.ts chooses every line, by rules, from
// the prep and the play). Each line links to the panel that holds it.
// Printable: the browser's print gives the sheet alone, set in the book's
// type, black on white; on a phone it is one readable column.

type Payload = { title: string; sheet: NextSession };

// Where each kind of line is kept at the table, as a link the table opens on
// (SessionTabs.tsx and SidePanelRouter.tsx read ?panel and ?section).
function hrefFor(campaignId: string, source: Source): string {
  const at = (panel: string, section?: string) => `/campaigns/${campaignId}?panel=${panel}${section ? `&section=${section}` : ""}`;
  switch (source.kind) {
    case "clock":
      return at("story", "clocks");
    case "secret":
    case "item":
      return at("story", "secrets");
    case "quest":
      return at("story", "quests");
    case "npc":
    case "encounter":
      return at("dm");
    default:
      return at("story", "story");
  }
}

const PRINT_CSS = `
@media print {
  body * { visibility: hidden !important; }
  [data-next-session], [data-next-session] * { visibility: visible !important; }
  [data-next-session] { position: absolute; inset: 0; padding: 0 !important; color: #111 !important; background: #fff !important; }
  [data-next-session] a { color: #111 !important; text-decoration: none !important; }
  [data-next-session] section { break-inside: avoid; border-color: #bbb !important; background: #fff !important; box-shadow: none !important; }
  [data-next-session] [data-print-hide] { display: none !important; }
}`;

export default function NextSessionPage({ params }: { params: Promise<{ campaignId: string }> }) {
  const t = useT();
  const { campaignId } = use(params);
  const offered = hostOffers(useCapabilities(), "storyPrep");
  const [data, setData] = useState<Payload | null>(null);
  const { loadError, settle } = useLoadStatus();
  const [reload, setReload] = useState(0);
  const again = useCallback(() => setReload((current) => current + 1), []);

  useEffect(() => {
    if (!offered) return;
    let cancelled = false;
    void readLoad<Payload>(t, fetch(`/api/campaigns/${campaignId}/dm/next-session`), t("The next session")).then((outcome) => {
      if (cancelled) return;
      settle(outcome);
      if (outcome.payload) setData(outcome.payload);
    });
    return () => {
      cancelled = true;
    };
  }, [campaignId, offered, reload, settle, t]);

  const back = (
    <Link href={`/campaigns/${campaignId}`} className={cn(ui.btnSecondary, "min-h-10")} data-print-hide="">
      <ArrowLeft className="size-4" /> {t("Back to the table")}
    </Link>
  );

  if (!offered) {
    return (
      <main className="mx-auto flex min-h-screen max-w-2xl flex-col items-center justify-center gap-3 p-4">
        <EmptyState art="scrolls" title={t("This server does not prepare a next session yet.")} />
        {back}
      </main>
    );
  }
  if (!data) {
    return loadError ? (
      <main className="mx-auto max-w-2xl space-y-3 p-4">
        <LoadFailed error={loadError} onRetry={again} />
        {back}
      </main>
    ) : (
      <PageSkeleton kind="table" />
    );
  }
  const { sheet } = data;
  const line = (entry: Line) => (
    <li key={entry.id}>
      <Link href={hrefFor(campaignId, entry.source)} className="group block min-h-10 rounded-md px-2 py-1.5 hover:bg-amber-400/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400" data-next-line={entry.id}>
        <span className="block text-sm leading-5 text-stone-100 group-hover:text-amber-100">{entry.text}</span>
        {entry.detail ? <span className="block text-xs leading-snug text-stone-400">{entry.detail}</span> : null}
      </Link>
    </li>
  );
  const section = (title: string, empty: string, body: React.ReactNode, has: boolean, tag: string) => (
    <section className={cn(ui.card, "reveal space-y-1.5 p-3 sm:p-4")} data-next-section={tag}>
      <h2 className="font-display text-base tracking-wide text-amber-100">{title}</h2>
      {has ? body : <p className="text-xs text-stone-500">{empty}</p>}
    </section>
  );

  return (
    <main className="mx-auto max-w-3xl space-y-3 p-3 pb-16 sm:p-6" data-next-session="">
      <style>{PRINT_CSS}</style>
      <header className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] uppercase tracking-[0.2em] text-stone-500">{data.title}</p>
          <h1 className="font-display text-2xl text-amber-100">{t("Next session")}</h1>
          <p className="text-xs text-stone-400" data-print-hide="">
            {t("Gathered from your prep and the table's play, by rules you can read: nothing here asked a model.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2" data-print-hide="">
          {back}
          <button type="button" onClick={again} className={cn(ui.btnSecondary, "min-h-10")}>
            <RefreshCw className="size-4" /> {t("Gather again")}
          </button>
          <button type="button" onClick={() => window.print()} className={cn(ui.btnPrimary, "min-h-10")}>
            <Printer className="size-4" /> {t("Print")}
          </button>
        </div>
      </header>

      <div className="stagger-up space-y-3">
        {section(
          t("A strong start"),
          t("Nothing is waiting on the arc yet. Open on something already happening."),
          sheet.strongStart ? <ul>{line(sheet.strongStart)}</ul> : null,
          Boolean(sheet.strongStart),
          "start",
        )}
        {section(
          t("Secrets still to reveal"),
          t("No secret is waiting. Add a \"Something hidden\" card to a Storyboard and give it clues."),
          <ul className="space-y-2">
            {sheet.secrets.map((secret) => (
              <li key={secret.id} data-next-secret={secret.id}>
                <Link href={hrefFor(campaignId, { kind: "secret", id: secret.id })} className="block min-h-10 rounded-md px-2 py-1 text-sm font-medium text-stone-100 hover:text-amber-100">
                  {secret.title}
                </Link>
                {secret.clues.length ? (
                  <ul className="ml-3 border-l border-amber-500/20 pl-1">{secret.clues.map(line)}</ul>
                ) : (
                  <p className="ml-5 text-xs text-amber-300/90">{t("No clue left to give: write another, or let them learn it some other way.")}</p>
                )}
              </li>
            ))}
          </ul>,
          sheet.secrets.length > 0,
          "secrets",
        )}
        {section(t("Who may turn up"), t("Nobody the story ahead names or the last scenes saw."), <ul>{sheet.npcs.map(line)}</ul>, sheet.npcs.length > 0, "npcs")}
        {section(t("Fights ready to run"), t("No fight is prepared."), <ul>{sheet.encounters.map(line)}</ul>, sheet.encounters.length > 0, "encounters")}
        {section(t("Treasure not yet found"), t("No treasure the prep names is still out there."), <ul>{sheet.treasure.map(line)}</ul>, sheet.treasure.length > 0, "treasure")}
        {section(t("Loose threads"), t("No open quest, clock or moment is waiting."), <ul>{sheet.threads.map(line)}</ul>, sheet.threads.length > 0, "threads")}
      </div>
    </main>
  );
}
