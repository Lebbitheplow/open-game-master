"use client";

import { Download, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { Markdown } from "@/components/ui/Markdown";
import { Scroll } from "@/components/ui/Scroll";
import type { HandoutShown } from "@/lib/scene/state";
import type { LoreEntryView } from "@/app/workshop/lore/types";

// The handout on the table (docs/vtt-parity-implementation-plan.md 5.2):
// what the DM put in front of everyone, over a scrim, as parchment, a
// notice or a bare picture. Every allowed seat opens it; the DM takes it
// down for everyone, a player can fold their own copy away. A late joiner
// finds it still up because the event persisted.

export function HandoutStage({
  campaignId,
  handout,
  userId,
  steersStory,
  canTakeDown,
  reading,
  onDismiss,
}: {
  campaignId: string;
  handout: HandoutShown | null;
  userId: string;
  // Story authority sees every handout, whoever it was shown to.
  steersStory: boolean;
  // Holds the DM seat. The take-down runs through the DM's engine route,
  // so an AI campaign's lead sees the handout but cannot take it down.
  canTakeDown: boolean;
  // What this seat's heroes read (readingKey): a page written in a language
  // is asked for again when a spell opens it to them, and when it ends.
  reading: string;
  // The DM's take-down; players fold locally.
  onDismiss: (id: string) => Promise<void>;
}) {
  const t = useT();
  const [folded, setFolded] = useState<string | null>(null);
  const [entry, setEntry] = useState<LoreEntryView | null>(null);
  // The binder entry this stage last finished asking for, found or not: the
  // scroll waits for its words so it unrolls once, at its full length.
  const [askedFor, setAskedFor] = useState("");
  const allowed =
    handout !== null &&
    !handout.dismissed &&
    (steersStory || handout.audience === null || handout.audience.includes(userId));
  const loreId = allowed && handout ? handout.loreId ?? "" : "";

  // The body comes from the binder, filtered for this seat by the server.
  useEffect(() => {
    if (!loreId) {
      return;
    }
    let cancelled = false;
    // The table's shared screen may be signed in as the GM: it asks for what
    // the players read, and for a player's own seat this changes nothing.
    fetch(`/api/campaigns/${campaignId}/lore${steersStory ? "" : "?as=player"}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { entries?: LoreEntryView[] } | null) => {
        if (!cancelled) {
          setEntry(data?.entries?.find((candidate) => candidate.id === loreId) ?? null);
          setAskedFor(loreId);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAskedFor(loreId);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId, loreId, reading, steersStory]);

  useEffect(() => {
    if (!handout) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      // One a dialog over the page closed on (the dictionary) is not the page's.
      if (event.key === "Escape" && !event.defaultPrevented) {
        setFolded(handout.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handout]);

  if (!allowed || !handout || folded === handout.id || (loreId && askedFor !== loreId)) {
    return null;
  }
  const style = handout.style;
  // One kept to some readers travels without its title (publishHandout).
  const title = (handout.audience && entry?.title) || handout.title;
  const image = handout.imagePath ?? entry?.imagePath ?? "";
  const body = [handout.body, loreId ? (entry?.writtenBody ?? entry?.body) : ""].filter(Boolean).join("\n\n");
  const roll = async (expression: string) => {
    const response = await fetch(`/api/campaigns/${campaignId}/rolls`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expression }),
    });
    const data = (await response.json().catch(() => ({}))) as { roll?: { total?: number } };
    return typeof data.roll?.total === "number" ? data.roll.total : null;
  };

  const paper = (
    <>
      {style === "parchment" ? <span className="found-stamp">{t("Found")}</span> : null}
      <h2 className={cn("font-display", style === "notice" ? "text-center text-2xl uppercase tracking-[0.14em]" : "text-xl")}>
        {title}
      </h2>
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" className="my-3 max-h-72 w-full rounded object-contain" />
      ) : null}
      {body ? <Markdown source={body} style={style === "notice" ? "notice" : "parchment"} onRoll={roll} className="mt-2" /> : null}
      {handout.caption ? (
        <p className={cn("mt-4 text-[11px] italic opacity-80", style === "notice" ? "text-center" : "")}>{handout.caption}</p>
      ) : null}
      <div className="mt-4 flex items-center justify-between">
        <span className="wax-seal">{t("From the GM")}</span>
        {entry?.attachmentPath ? (
          <a href={entry.attachmentPath} target="_blank" rel="noreferrer" className="text-[11px] underline">
            {t("Open the pages")}
          </a>
        ) : null}
      </div>
    </>
  );

  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center p-4 sm:p-8" role="dialog" aria-label={title}>
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- a click on the backdrop folds the handout away; Escape does the same from the keyboard (the keydown listener above) */}
      <div className="handout-scrim-in absolute inset-0 bg-stone-950/80" onClick={() => setFolded(handout.id)} />
      <div className={cn("handout-in relative max-h-[90vh] w-full overflow-y-auto", style === "image" ? "max-w-4xl" : "max-w-2xl")}>
        {style === "image" ? (
          image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image} alt={title} className="mx-auto max-h-[80vh] rounded-lg object-contain shadow-elev-1" />
          ) : null
        ) : style === "parchment" ? (
          // The rollers overhang the paper, so the scroll keeps a gutter.
          <div className="px-5 sm:px-6">
            <Scroll>{paper}</Scroll>
          </div>
        ) : (
          <div className="notice">{paper}</div>
        )}
        {handout.caption && style === "image" ? (
          <p className="mt-2 text-center text-sm text-stone-300">{handout.caption}</p>
        ) : null}
      </div>
      <div className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] flex items-center gap-2 sm:right-6 sm:top-6">
        {image ? (
          <a
            href={image}
            download
            aria-label={t("Download")}
            className="rounded-md border border-stone-700 bg-stone-950/80 p-2 text-stone-400 hover:text-stone-100"
          >
            <Download className="size-4" />
          </a>
        ) : null}
        {canTakeDown ? (
          <button
            type="button"
            onClick={() => void onDismiss(handout.id)}
            className="rounded-md border border-amber-700 bg-amber-950/60 px-2 py-1.5 text-xs text-amber-100"
          >
            {t("Take it down")}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setFolded(handout.id)}
          aria-label={t("Fold away")}
          className="rounded-md border border-stone-700 bg-stone-950/80 p-2 text-stone-400 hover:text-stone-100"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}
