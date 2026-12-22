"use client";

import { useId, useState } from "react";
import { ChevronDown, Lock, Sparkles, Stamp } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { Select } from "@/components/ui/Select";
import { Field } from "@/app/workshop/kit";
import { useT } from "@/lib/locale";
import {
  LICENCES,
  LICENCE_LABELS,
  PRIVATE_LINE,
  PROVENANCE_LIMITS,
  madeHere,
  provenanceParts,
  readProvenance,
  type Licence,
  type Provenance,
} from "@/lib/provenance/provenance-logic";

// Where an entry came from, in one quiet line under its name: made here,
// copied from SRD 5.1, imported from pasted text, drafted by a model; its
// credit and licence; that a model wrote part of it. Recorded by the code
// that made the entry (src/lib/provenance/provenance-logic.ts), so the
// author fills nothing in. "Credit and licence" opens the optional fields:
// who wrote it, its source, address, version and licence, for whoever the
// entry is shared with. An entry brought in with no known licence says, in
// one line, why it stays its owner's.

type T = (key: string, vars?: Record<string, string | number>) => string;

export function licenceLabel(t: T, licence: Licence): string {
  return licence === "own" ? t("The author's own work") : licence === "unknown" ? t("Unknown") : LICENCE_LABELS[licence];
}

// The line's words, through the translator: the origin's sentence is one
// of a few fixed ones.
export function provenanceWords(t: T, provenance: Provenance): string {
  const parts = provenanceParts(provenance);
  const origin = (() => {
    const vars = parts.origin.vars;
    switch (parts.origin.key) {
      case "Made here":
        return t("Made here");
      case "Copied from {from}":
        return t("Copied from {from}", vars);
      case "Imported from {file} ({format})":
        return t("Imported from {file} ({format})", vars);
      case "Imported from {format}":
        return t("Imported from {format}", vars);
      case "Converted from {format}, {file}":
        return t("Converted from {format}, {file}", vars);
      case "Converted from {format}":
        return t("Converted from {format}", vars);
      default:
        return t("Drafted by a model");
    }
  })();
  return [
    origin,
    parts.credit ?? "",
    provenance.licence ? t("licence: {licence}", { licence: licenceLabel(t, provenance.licence) }) : "",
    parts.ai ? t("a model wrote part of it") : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function ProvenanceLine({
  provenance,
  onChange,
  className,
}: {
  // Null for an entry saved before provenance was kept: only the credit
  // can be added to it.
  provenance: Provenance | null;
  // Absent: the line only, nothing to change.
  onChange?: (next: Provenance) => void;
  className?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const id = useId();
  // The fields hold what is typed (an address half written); the line
  // shows what a save keeps of it.
  const shown = readProvenance(provenance) ?? provenance;
  const parts = shown ? provenanceParts(shown) : null;
  const Icon = parts?.isPrivate ? Lock : shown?.ai ? Sparkles : Stamp;
  const edit = (patch: Partial<Provenance>) => onChange?.({ ...(provenance ?? madeHere()), ...patch });
  const clear = (key: keyof Provenance, value: string) => {
    const next = { ...(provenance ?? madeHere()) } as Record<string, unknown>;
    if (value) next[key] = value;
    else delete next[key];
    onChange?.(next as Provenance);
  };

  return (
    <div className={cn("space-y-1.5", className)} data-testid="provenance">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {shown ? (
          <p key={provenanceWords(t, shown)} className="live-in flex min-w-0 items-start gap-1.5 text-[11px] text-stone-400" data-testid="provenance-line">
            <Icon className={cn("mt-px size-3.5 shrink-0", parts?.isPrivate ? "text-amber-300/80" : shown.ai ? "text-sky-300/80" : "text-stone-500")} aria-hidden="true" />
            <span className="min-w-0">{provenanceWords(t, shown)}</span>
          </p>
        ) : null}
        {onChange ? (
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls={id}
            className={cn(ui.btnSmall, "motion-press min-h-10 gap-1 border-transparent bg-transparent px-1.5 text-[11px] text-stone-400 shadow-none sm:min-h-8")}
            data-testid="provenance-open"
          >
            {t("Credit and licence")}
            <ChevronDown className={cn("size-3.5 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {parts?.isPrivate ? (
        <p className="live-in text-[11px] text-amber-200/80" data-testid="provenance-private">
          {t(PRIVATE_LINE)}
        </p>
      ) : null}
      {open && onChange ? (
        <div id={id} className="reveal panel grid gap-2 rounded-lg p-3 sm:grid-cols-2" data-testid="provenance-fields">
          <p className="text-[11px] text-stone-500 sm:col-span-2">
            {t("Who made it and under what licence, for anyone you share it with. All of it is optional; where it came from is kept for you.")}
          </p>
          <Field as="label" label={t("Author or authors")} hint={t("Separate names with commas.")}>
            <input
              className={ui.input}
              value={(provenance?.authors ?? []).join(", ")}
              maxLength={PROVENANCE_LIMITS.author * 3}
              onChange={(event) => {
                const authors = event.target.value.split(",").map((name) => name.trimStart()).slice(0, PROVENANCE_LIMITS.authors);
                edit({ authors: authors.some((name) => name.trim()) ? authors : undefined });
              }}
              placeholder={t("Who wrote it")}
            />
          </Field>
          <Field as="label" label={t("Source")}>
            <input className={ui.input} value={provenance?.source ?? ""} maxLength={PROVENANCE_LIMITS.source} onChange={(event) => clear("source", event.target.value)} placeholder={t("The book, site or post it comes from")} />
          </Field>
          <Field as="label" label={t("Address")}>
            <input className={ui.input} type="url" inputMode="url" value={provenance?.url ?? ""} maxLength={PROVENANCE_LIMITS.url} onChange={(event) => clear("url", event.target.value)} placeholder="https://" />
          </Field>
          <Field as="label" label={t("Version")}>
            <input className={ui.input} value={provenance?.version ?? ""} maxLength={PROVENANCE_LIMITS.version} onChange={(event) => clear("version", event.target.value)} placeholder="1.0" />
          </Field>
          <Field label={t("Licence")} hint={t("What others may do with it. Something brought in with an unknown licence stays yours.")} className="sm:col-span-2">
            <Select
              label={t("Licence")}
              value={provenance?.licence ?? ""}
              onChange={(licence) => edit({ licence: licence as Licence })}
              placeholder={t("Not said")}
              options={LICENCES.map((licence) => ({ value: licence, label: licenceLabel(t, licence) }))}
            />
          </Field>
        </div>
      ) : null}
    </div>
  );
}
