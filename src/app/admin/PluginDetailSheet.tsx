"use client";

import { Download, ExternalLink, Loader2 } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { UnofficialPackNotice } from "@/components/UnofficialPackNotice";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { genreName, isFanWork, licenceLabel, sizeLabel } from "@/lib/worlds/plugin-filter";
import type { RegistryBundle, RegistryEntry } from "@/lib/worlds/types";
import { PluginThumb } from "./PluginThumb";

// What a registry entry says about itself, read before anything is
// installed: the whole description, whether it is an original world or a
// fan work and under what licence it is shared, its size, version and tags,
// and where its author keeps it. Install stays the admin's own press, here
// as on the card.

export type PluginDetail = { kind: "pack"; entry: RegistryEntry } | { kind: "world"; entry: RegistryBundle };

// The facts a card shows under its blurb: original or fan work, licence,
// size. Shared with the cards so both say them the same way.
export function PluginFacts({ entry }: { entry: RegistryEntry | RegistryBundle }) {
  const t = useT();
  const licence = licenceLabel(entry.licence);
  const size = sizeLabel(entry.size);
  return (
    <p className="flex flex-wrap items-center gap-1 text-[10px] text-stone-400">
      <span className={cn("rounded-sm border px-1.5 py-0.5 font-display tracking-wider", isFanWork(entry) ? "border-violet-500/40 bg-violet-500/10 text-violet-200" : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200")}>
        {isFanWork(entry) ? t("Fan-made") : t("Original")}
      </span>
      {licence ? <span className="rounded-sm border border-stone-700 px-1.5 py-0.5">{t("Licence: {licence}", { licence })}</span> : null}
      {size ? <span className="rounded-sm border border-stone-700 px-1.5 py-0.5">{size}</span> : null}
    </p>
  );
}

export function PluginTags({ tags }: { tags: string[] }) {
  return tags.length ? (
    <p className="flex flex-wrap gap-1">
      {tags.map((tag) => (
        <span key={tag} className="rounded-full border border-stone-700 bg-stone-900/40 px-2 py-0.5 text-[10px] text-stone-400">
          {tag}
        </span>
      ))}
    </p>
  ) : null;
}

export function PluginDetailSheet({
  detail,
  busy,
  onInstall,
  onClose,
}: {
  detail: PluginDetail | null;
  busy: boolean;
  onInstall: (detail: PluginDetail) => void;
  onClose: () => void;
}) {
  const t = useT();
  const entry = detail?.entry;
  const pack = detail?.kind === "pack" ? detail.entry : null;
  return (
    <Sheet open={Boolean(detail)} onOpenChange={(open) => (open ? undefined : onClose())} title={entry?.name ?? ""} className="lg:w-[min(92vw,36rem)]">
      {detail && entry ? (
        <div className="space-y-3 text-sm" data-testid="plugin-detail">
          <PluginThumb src={entry.thumbnail} genre={pack?.baseGenre} seed={entry.id} className="w-full" />
          <p className="text-[11px] uppercase tracking-[0.12em] text-stone-500">
            {detail.kind === "pack" ? t("World pack") : t("Prepared world")}
            {pack ? ` · ${genreName(pack.baseGenre)}` : ""}
            {pack?.edition ? ` · ${pack.edition}` : ""}
          </p>
          <PluginFacts entry={entry} />
          <PluginTags tags={entry.tags} />
          <p className="whitespace-pre-line text-xs leading-5 text-stone-300">{entry.description || entry.blurb}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
            <dt className="text-stone-500">{t("Version")}</dt>
            <dd className="text-stone-200">{entry.version}</dd>
            {entry.author ? (
              <>
                <dt className="text-stone-500">{t("Made by")}</dt>
                <dd className="text-stone-200">{entry.author}</dd>
              </>
            ) : null}
            {entry.updated ? (
              <>
                <dt className="text-stone-500">{t("Last changed")}</dt>
                <dd className="text-stone-200">{entry.updated}</dd>
              </>
            ) : null}
            <dt className="text-stone-500">{t("Licence")}</dt>
            <dd className="text-stone-200">{licenceLabel(entry.licence) || t("Not given. Ask its author before you share it.")}</dd>
            {sizeLabel(entry.size) ? (
              <>
                <dt className="text-stone-500">{t("Download")}</dt>
                <dd className="text-stone-200">{sizeLabel(entry.size)}</dd>
              </>
            ) : null}
          </dl>
          {pack?.homepage ? (
            <a href={pack.homepage} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 text-xs text-amber-200 underline decoration-amber-500/40 underline-offset-2 hover:text-amber-100">
              <ExternalLink className="size-3.5" aria-hidden="true" />
              {t("Its author's page")}
            </a>
          ) : null}
          {entry.inspiredBy || entry.rightsHolder ? <UnofficialPackNotice rightsHolder={entry.rightsHolder} inspiredBy={entry.inspiredBy} /> : null}
          <button type="button" onClick={() => onInstall(detail)} disabled={busy} aria-busy={busy} className={cn(ui.btnPrimary, "min-h-10 text-xs")} data-testid="plugin-detail-install">
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Download className="size-3.5" aria-hidden="true" />}
            {detail.kind === "pack" ? t("Install") : t("Install as a workshop")}
          </button>
        </div>
      ) : null}
    </Sheet>
  );
}
