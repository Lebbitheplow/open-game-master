"use client";

import { Download, Info, Loader2, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { UnofficialPackNotice } from "@/components/UnofficialPackNotice";
import { genreName } from "@/lib/worlds/plugin-filter";
import type { RegistryBundle, RegistryEntry, WorldPackSummary } from "@/lib/worlds/types";
import { PluginFacts, PluginTags } from "./PluginDetailSheet";
import { PluginThumb } from "./PluginThumb";
import { useT } from "@/lib/locale";

// The plugin browser's two kinds of entry: a pack the registry offers, as a
// card with its picture on top, and a pack already on this server, as a row
// with its picture beside it so a long shelf stays scannable.

function Byline({ version, author, extra }: { version: string; author: string; extra?: string }) {
  return (
    <span className="text-[11px] text-stone-500">
      v{version}
      {author ? ` · ${author}` : ""}
      {extra ? ` · ${extra}` : ""}
    </span>
  );
}

function GenreLine({ genre, edition }: { genre: string; edition?: string }) {
  return (
    <p className="text-[10px] uppercase tracking-[0.12em] text-stone-500">
      {genreName(genre)}
      {edition ? ` · ${edition}` : ""}
    </p>
  );
}

// The Details button every registry card carries: the whole entry in a
// sheet, read before installing (PluginDetailSheet.tsx).
function DetailsButton({ name, onDetails }: { name: string; onDetails: () => void }) {
  const t = useT();
  return (
    <button type="button" onClick={onDetails} aria-label={t("Details of {name}", { name })} className={cn(ui.btnSmall, "min-h-10 text-xs")} data-testid="plugin-details">
      <Info className="size-3.5" aria-hidden="true" />
      {t("Details")}
    </button>
  );
}

export function AvailablePluginCard({
  entry,
  busy,
  onInstall,
  onDetails,
}: {
  entry: RegistryEntry;
  busy: boolean;
  onInstall: () => void;
  onDetails?: () => void;
}) {
  const t = useT();
  return (
    <li className="plate-row" data-layout="stack">
      <PluginThumb src={entry.thumbnail} genre={entry.baseGenre} seed={entry.id} className="w-full" />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="min-w-0 font-display text-amber-100">{entry.name}</span>
        <Byline version={entry.version} author={entry.author} />
      </div>
      <GenreLine genre={entry.baseGenre} edition={entry.edition} />
      <p className="text-xs text-stone-400">{entry.blurb}</p>
      {onDetails ? <PluginFacts entry={entry} /> : null}
      {onDetails ? <PluginTags tags={entry.tags} /> : null}
      <UnofficialPackNotice rightsHolder={entry.rightsHolder} inspiredBy={entry.inspiredBy} variant="inline" />
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        <button type="button" onClick={onInstall} disabled={busy} className={cn(ui.btnSmall, "min-h-10 text-xs")}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
          {t("Install")}
        </button>
        {onDetails ? <DetailsButton name={entry.name} onDetails={onDetails} /> : null}
      </div>
    </li>
  );
}

// A prepared world the registry offers: a whole workshop to run.
export function AvailableBundleCard({
  bundle,
  busy,
  onInstall,
  onDetails,
}: {
  bundle: RegistryBundle;
  busy: boolean;
  onInstall: () => void;
  onDetails?: () => void;
}) {
  const t = useT();
  return (
    <li className="plate-row" data-layout="stack">
      <PluginThumb src={bundle.thumbnail} seed={bundle.id} className="w-full" />
      <p className="font-display text-sm text-amber-100">{bundle.name}</p>
      <p className="text-[11px] leading-4 text-stone-400">{bundle.blurb}</p>
      <p className="text-[10px] text-stone-500">
        {bundle.author ? t("by {name}", { name: bundle.author, context: "admin.worlds.by" }) : t("community work")}
        {bundle.version ? `, v${bundle.version}` : ""}
      </p>
      {onDetails ? <PluginFacts entry={bundle} /> : null}
      {onDetails ? <PluginTags tags={bundle.tags} /> : null}
      {bundle.inspiredBy ? <UnofficialPackNotice inspiredBy={bundle.inspiredBy} rightsHolder={bundle.rightsHolder} /> : null}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        <button type="button" disabled={busy} onClick={onInstall} className={cn(ui.btnSmall, "min-h-10 text-xs")}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
          {t("Install as a workshop")}
        </button>
        {onDetails ? <DetailsButton name={bundle.name} onDetails={onDetails} /> : null}
      </div>
    </li>
  );
}

export function InstalledPluginRow({
  pack,
  update,
  busy,
  onUpdate,
  onRemove,
}: {
  pack: WorldPackSummary;
  // The registry's listing of this pack, for an Update and, when the pack
  // carries no cover of its own, its thumbnail.
  update?: RegistryEntry;
  busy: boolean;
  onUpdate: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const outdated = Boolean(update && update.version !== pack.version);
  return (
    <li className="plate-row flex-nowrap items-start">
      <PluginThumb
        src={pack.cover || update?.thumbnail}
        genre={pack.baseGenre}
        seed={pack.id}
        className="w-24 sm:w-36"
      />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="min-w-0 font-display text-amber-100">{pack.name}</span>
          <Byline version={pack.version} author={pack.author} extra={pack.source === "bundled" ? "bundled" : ""} />
        </div>
        <GenreLine genre={pack.baseGenre} edition={pack.edition} />
        <p className="text-xs text-stone-400">{pack.blurb}</p>
        <UnofficialPackNotice rightsHolder={pack.rightsHolder} inspiredBy={pack.inspiredBy} variant="inline" />
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {outdated ? (
            <button type="button" onClick={onUpdate} disabled={busy} className={cn(ui.btnSmall, "text-xs")}>
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
              {t("Update to v{version}", { version: update?.version ?? "" })}
            </button>
          ) : null}
          {pack.source === "installed" ? (
            <button
              type="button"
              onClick={onRemove}
              disabled={busy}
              className={cn(ui.btnSmall, "text-xs hover:border-red-500/50 hover:text-red-400")}
            >
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
              {t("Remove", { context: "action.remove" })}
            </button>
          ) : outdated ? null : (
            <p className="text-[11px] text-stone-500">{t("Ships with the app and cannot be removed.")}</p>
          )}
        </div>
      </div>
    </li>
  );
}
