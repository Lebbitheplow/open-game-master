"use client";

import { EyeOff, Megaphone } from "lucide-react";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { GameIcon } from "@/components/ui/GameIcon";
import { SectionHead } from "@/components/ui/SectionHead";
import { factWords } from "@/lib/i18n/line-readers";
import { readWrite } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { lately as latelyOf, type NewsItem, type NewsKind } from "@/lib/world/news-logic";
import { KitButton, PanelError } from "./PanelKit";

// Word around town (src/lib/world/news-logic.ts): what the party has heard of
// the world moving, newest first. A player reads only what the party heard;
// whoever runs the story reads the untold news too, marked, and can let the
// party hear a piece before an arrival would. Read again on news_updated,
// places_updated and facts_updated.

export type WorldNews = { items: NewsItem[]; canShare: boolean };

export function useWorldNews(campaignId: string, refreshKey: number): WorldNews | null {
  const offered = hostOffers(useCapabilities(), "livingWorld");
  const [news, setNews] = useState<WorldNews | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!offered) return;
    let cancelled = false;
    void fetch(`/api/campaigns/${campaignId}/news`)
      .then((response) => (response.ok ? (response.json() as Promise<WorldNews>) : null))
      .then((payload) => {
        if (cancelled) return;
        if (payload && Array.isArray(payload.items)) {
          setNews(payload);
          setFailed(false);
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId, refreshKey, offered]);
  return offered && !failed ? news : null;
}

const KIND_GLYPHS: Record<NewsKind, string> = {
  place: "tab-map",
  people: "system-cast",
  faction: "system-factions",
  world: "system-region",
};

export function WorldNewsPanel({ campaignId, refreshKey }: { campaignId: string; refreshKey: number }) {
  const t = useT();
  const [sent, setSent] = useState(0);
  const news = useWorldNews(campaignId, refreshKey + sent);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function share(item: NewsItem) {
    setBusyId(item.id);
    setError("");
    try {
      const outcome = await readWrite(t, fetch(`/api/campaigns/${campaignId}/news/${item.id}`, { method: "POST" }), t("The party could not be told."));
      if (outcome.error !== null) {
        setError(outcome.error);
        return;
      }
      setSent((count) => count + 1);
    } finally {
      setBusyId(null);
    }
  }

  const kindWords: Record<NewsKind, string> = {
    place: t("A place"),
    people: t("Someone you know of"),
    faction: t("A faction"),
    world: t("The wider world"),
  };

  return (
    <div className="space-y-2" data-testid="world-news">
      <SectionHead title={t("Word around town")} glyph="cue-town" level="h4" aside={news?.items.length || undefined} />
      <p className="text-xs leading-5 text-stone-400">
        {news?.canShare
          ? t("What the world did off screen. The party hears a piece when they arrive where people live, or when you let them hear it.")
          : t("What you have heard of the world moving on. More reaches you when you arrive somewhere people live.")}
      </p>
      {error ? <PanelError className="reveal">{error}</PanelError> : null}
      {!news ? null : news.items.length ? (
        <ul className="space-y-1.5">
          {news.items.map((item) => (
            <li
              key={`${item.id}:${item.heard ? "heard" : "untold"}`}
              className="live-in flex items-start gap-2 rounded-lg border border-stone-700/60 bg-stone-950/40 px-2 py-1.5 text-xs"
              data-news-item={item.heard ? "heard" : "untold"}
            >
              <GameIcon icon={{ kind: "glyph", key: KIND_GLYPHS[item.kind] }} size="size-5" className="mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] text-stone-500">
                  {kindWords[item.kind]}
                  {item.subject ? <span className="ml-1 font-semibold text-stone-300">{item.subject}</span> : null}
                </p>
                <p className="leading-5 text-stone-200">{factWords(t, item.text)}</p>
                {!item.heard ? (
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-1 text-[11px] text-violet-300">
                      <EyeOff className="size-3" aria-hidden="true" /> {t("The party has not heard this.")}
                    </span>
                    <KitButton onClick={() => void share(item)} disabled={busyId !== null} busy={busyId === item.id} className="min-h-10" aria-label={t("Let the party hear: {text}", { text: factWords(t, item.text) })}>
                      {busyId === item.id ? null : <Megaphone className="size-3.5" aria-hidden="true" />} {t("Let the party hear it")}
                    </KitButton>
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          size="sm"
          art="board"
          title={news.canShare ? t("The world has done nothing off screen yet. News comes as world arcs, clocks, factions and people move.") : t("No news has reached the party yet. Word travels: it reaches you when you arrive somewhere people live.")}
        />
      )}
    </div>
  );
}

// An NPC card's "Lately": the latest news about them, by any of their names,
// that this seat may read. Nothing at all when there is none.
export function NpcLately({ items, names }: { items: NewsItem[] | null | undefined; names: string[] }) {
  const t = useT();
  const lately = latelyOf(items ?? [], names);
  if (!lately.length) return null;
  return (
    <div className="reveal mt-1.5 text-xs" data-npc-lately="">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">{t("Lately")}</p>
      <ul className="mt-0.5 space-y-0.5">
        {lately.map((item) => (
          <li key={item.id} className="live-in leading-5 text-stone-300">
            {factWords(t, item.text)}
            {!item.heard ? <span className="ml-1 text-[11px] text-violet-300">{t("(only you know)")}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
