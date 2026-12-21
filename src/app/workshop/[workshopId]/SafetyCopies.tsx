"use client";

import { History, Loader2, RotateCcw } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { headIcon } from "@/app/workshop/kit";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { Sheet } from "@/components/ui/Sheet";
import { useLocale, useT } from "@/lib/locale";
import { localeTag } from "@/lib/messages-logic";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// The workshop's safety copies (src/lib/db/workshop-snapshots.ts): the
// server takes one by itself before a step that changes much of the
// workshop at once, and keeps the last few. Nothing here takes one: the
// author never has to remember to. Restore puts the whole workshop back,
// after taking a copy of it as it is now, so a restore can be gone back on.

type Snapshot = { id: string; reason: string; label: string; counts: Record<string, number>; createdAt: string };

const REASONS: Record<string, string> = {
  "bring-in": "Before prep was brought in",
  "world-file": "Before a WorldForge file was read in",
  "pdf-merge": "Before an adventure PDF was merged in",
  "document-merge": "Before a document was merged in",
  "region-import": "Before a Region map was read in",
  "region-reroll": "Before the Region map was rolled again",
  "map-delete": "Before an Atlas map was deleted",
  restore: "Before a safety copy was restored",
};

// What a copy holds, in a few words, from the tables it counted.
const COUNTED: Array<[table: string, one: string, many: string]> = [
  ["lore_entries", "{n} lore entry", "{n} lore entries"],
  ["locations", "{n} place", "{n} places"],
  ["npcs", "{n} person", "{n} people"],
  ["encounter_templates", "{n} fight", "{n} fights"],
  ["workshop_beats", "{n} card", "{n} cards"],
  ["prepared_maps", "{n} battle map", "{n} battle maps"],
  ["story_clues", "{n} clue", "{n} clues"],
  ["story_clocks", "{n} clock", "{n} clocks"],
];

export function SafetyCopies({ workshopId, onRestored }: { workshopId: string; onRestored?: () => void }) {
  const t = useT();
  const locale = useLocale();
  const offered = hostOffers(useCapabilities(), "recordVersions");
  const [open, setOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<Snapshot[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  if (!offered) return null;

  async function load() {
    setError("");
    setSnapshots(null);
    try {
      const response = await fetch(`/api/workshops/${workshopId}/snapshots`);
      const payload = (await response.json().catch(() => ({}))) as { snapshots?: Snapshot[]; error?: string };
      if (!response.ok || !payload.snapshots) {
        setError(payload.error ?? t("The safety copies could not be read."));
        setSnapshots([]);
        return;
      }
      setSnapshots(payload.snapshots);
    } catch {
      setError(t("Could not reach the server. Try again."));
      setSnapshots([]);
    }
  }

  const when = new Intl.DateTimeFormat(localeTag(locale), { dateStyle: "medium", timeStyle: "short" });

  async function restore(snapshot: Snapshot) {
    const ok = await appConfirm(
      t("Put the whole workshop back as it was on {date}? Everything changed since then is replaced. A safety copy of the workshop as it is now is taken first, so you can come back to it.", { date: when.format(new Date(snapshot.createdAt)) }),
      { title: t("Restore this safety copy?"), actionLabel: t("Put it back") },
    );
    if (!ok) return;
    setBusy(snapshot.id);
    setError("");
    try {
      const response = await fetch(`/api/workshops/${workshopId}/snapshots/${snapshot.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore" }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? t("That safety copy could not be restored."));
        return;
      }
      // Every tool of the workshop mounts again and reads what it holds.
      setOpen(false);
      onRestored?.();
    } catch {
      setError(t("Could not reach the server. It is not known yet whether the workshop was put back; look at it before trying again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          void load();
        }}
        aria-label={t("Safety copies of this workshop")}
        title={t("Safety copies of this workshop")}
        data-testid="safety-copies"
        className={cn(ui.iconAction, headIcon)}
      >
        <History className="size-4" />
      </button>
      <Sheet open={open} onOpenChange={setOpen} title={t("Safety copies")} className="lg:w-[min(92vw,36rem)]">
        <div className="space-y-3 text-sm" data-testid="safety-copies-list">
          <p className="text-xs text-stone-400">
            {t("Before an import, a merge, a new Region map or deleting an Atlas map, the workshop keeps a copy of itself. The last {count} are kept here.", { count: 6 })}
          </p>
          {error ? <p role="alert" className="motion-shake text-xs text-red-400">{error}</p> : null}
          {snapshots === null ? (
            <p className="flex items-center gap-1.5 text-xs text-stone-500">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {t("Reading the safety copies...")}
            </p>
          ) : snapshots.length ? (
            <ul className="stagger space-y-1.5">
              {snapshots.map((snapshot) => {
                const held = COUNTED.filter(([table]) => snapshot.counts[table]).map(([table, one, many]) =>
                  t(snapshot.counts[table] === 1 ? one : many, { n: snapshot.counts[table] }),
                );
                return (
                  <li key={snapshot.id} className="panel flex flex-wrap items-center gap-2 rounded-lg px-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-stone-100">{t(REASONS[snapshot.reason] ?? "A safety copy")}</span>
                      <span className="block text-xs text-stone-400">
                        {when.format(new Date(snapshot.createdAt))}
                        {held.length ? ` · ${held.join(", ")}` : ` · ${t("an empty workshop")}`}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void restore(snapshot)}
                      aria-label={t("Restore the workshop as it was on {date}", { date: when.format(new Date(snapshot.createdAt)) })}
                      className={cn(ui.btnSmall, "min-h-10 shrink-0")}
                    >
                      {busy === snapshot.id ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <RotateCcw className="size-3.5" aria-hidden="true" />} {t("Restore")}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-xs italic text-stone-500">{t("None yet. One is taken by itself the next time an import or a merge changes the workshop.")}</p>
          )}
        </div>
      </Sheet>
    </>
  );
}
