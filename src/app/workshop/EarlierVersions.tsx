"use client";

import { History, Loader2 } from "lucide-react";
import { useState } from "react";
import { addChip } from "@/app/workshop/kit";
import type { AdjustRecipe } from "@/lib/bestiary/adjust-logic";
import type { MonsterDraft } from "@/lib/bestiary/monster-draft";
import type { MonsterOrigin } from "@/lib/bestiary/origin-logic";
import { cn } from "@/lib/cn";
import { useLocale, useT } from "@/lib/locale";
import { localeTag } from "@/lib/messages-logic";
import { ui } from "@/lib/ui";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// What an entry was before each of its saves (src/lib/db/homebrew-versions.ts,
// and src/lib/db/record-versions.ts for a campaign's own records),
// behind one quiet button in its editor. Opening one puts it in the form and
// saves nothing: the author looks, and presses Save to go back to it, which
// keeps what it replaced as a version in turn.

export type EntryVersion = {
  id: number;
  name: string;
  savedAt: string;
  summary: string;
  // Who made it, in a shared workshop; absent for one older than co-authors.
  savedBy?: { userId: string; username: string } | null;
  data?: Record<string, unknown>;
  monster?: { draft: MonsterDraft; desc: string; origin?: MonsterOrigin; adjust?: AdjustRecipe };
};

// `record` names a campaign's own record (src/lib/db/record-versions.ts): a
// lore entry, a WorldForge entry, a prepared fight, a Storyboard card, a clue
// or a progress clock.
// Without it, `entryId` is a homebrew entry, as it always was.
export type VersionedRecord = { campaignId: string; kind: "lore" | "world" | "encounter" | "card" | "clue" | "clock"; id: string };

export function EarlierVersions({
  entryId,
  savedAt,
  onOpen,
  record,
  workshopId,
}: {
  entryId?: string;
  savedAt?: string;
  onOpen: (version: EntryVersion) => void;
  record?: VersionedRecord;
  // From inside a shared workshop: its owner's shelf (share-context.tsx).
  workshopId?: string;
}) {
  const t = useT();
  const locale = useLocale();
  const capabilities = useCapabilities();
  const offered = hostOffers(capabilities, record ? "recordVersions" : "homebrewVersions");
  const source = record
    ? `/api/campaigns/${record.campaignId}/versions?kind=${record.kind}&id=${encodeURIComponent(record.id)}`
    : `/api/homebrew/${entryId}/versions${workshopId ? `?workshop=${encodeURIComponent(workshopId)}` : ""}`;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [versions, setVersions] = useState<EntryVersion[]>([]);
  // The save this list was read after: a later save has a version more.
  const [readAt, setReadAt] = useState<string | null>(null);
  if (!offered) return null;

  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    // A campaign's record is read again each time the list opens: its
    // editors save without handing back a time to compare.
    if (!record && readAt !== null && readAt === (savedAt ?? "")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(source);
      const payload = (await response.json().catch(() => ({}))) as { versions?: EntryVersion[]; error?: string };
      if (!response.ok || !payload.versions) {
        setError(payload.error ?? t("The earlier versions could not be read."));
        return;
      }
      setVersions(payload.versions);
      setReadAt(savedAt ?? "");
    } catch {
      setError(t("Could not reach the server. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const when = new Intl.DateTimeFormat(localeTag(locale), { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="flex min-w-0 basis-full flex-col gap-2" data-testid="earlier-versions">
      <button type="button" aria-expanded={open} onClick={() => void toggle()} className={cn(ui.btnSmall, addChip, "w-fit gap-1")}>
        {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <History className="size-3.5" aria-hidden="true" />} {t("Earlier versions")}
      </button>
      {open && !busy ? (
        <section aria-label={t("Earlier versions")} className="reveal panel rounded-lg px-3 py-2 text-xs">
          {error ? (
            <p role="alert" className="text-red-400">{error}</p>
          ) : versions.length ? (
            <>
              <p className="text-stone-500">{t("Opening one fills in the form. Nothing is saved until you save.")}</p>
              <ul className="stagger mt-1 divide-y divide-stone-800/70">
                {versions.map((version) => (
                  <li key={version.id} className="flex items-center gap-2 py-1.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-stone-200">{version.name}</span>
                      <span className="block truncate text-stone-500">
                        {when.format(new Date(version.savedAt))}
                        {version.savedBy ? ` · ${t("by {name}", { name: version.savedBy.username })}` : ""} · {version.summary}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onOpen(version);
                        setOpen(false);
                      }}
                      aria-label={t("Open {name} as it was on {date}", { name: version.name, date: when.format(new Date(version.savedAt)) })}
                      className={cn(ui.btnSmall, addChip, "shrink-0")}
                    >
                      {t("Open", { context: "action.open" })}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-stone-500">{t("None yet. Each save from now on keeps what it replaced.")}</p>
          )}
        </section>
      ) : null}
    </div>
  );
}
