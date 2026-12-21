"use client";

import { GitCompare } from "lucide-react";
import { useEffect, useRef } from "react";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { useLocale, useT } from "@/lib/locale";
import { localeTag } from "@/lib/messages-logic";
import { differingFields, shortValue } from "@/lib/workshop/save-conflict-logic";

// A save refused because another author saved the entry after this one was
// opened (src/lib/workshop/save-conflict-logic.ts): both versions side by
// side, field by field, and the two ways out. "Keep theirs" puts their
// version in the form, so nothing of theirs is lost; "Keep mine" saves this
// form over it, knowing what it replaces (where the record keeps Earlier
// versions, theirs stays there either way; `versioned`).
export function SaveConflict({
  savedBy,
  savedAt,
  theirs,
  mine,
  busy,
  versioned = true,
  onKeepTheirs,
  onKeepMine,
}: {
  savedBy: string;
  savedAt: string;
  theirs: { name: string; data: Record<string, unknown> };
  mine: { name: string; data: Record<string, unknown> };
  busy?: boolean;
  // The record keeps Earlier versions (Homebrew, Bestiary), so theirs is not lost.
  versioned?: boolean;
  onKeepTheirs: () => void;
  onKeepMine: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    ref.current?.focus({ preventScroll: true });
  }, []);
  const rows = differingFields(theirs, mine);
  const when = savedAt ? new Intl.DateTimeFormat(localeTag(locale), { timeStyle: "short" }).format(new Date(savedAt)) : "";
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      data-testid="save-conflict"
      className="reveal flex flex-col gap-2 rounded-lg border border-amber-700/50 bg-amber-950/30 p-3 text-sm text-amber-100 outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60"
    >
      <p className="flex items-start gap-2">
        <GitCompare className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{t("{name} saved this entry at {time}, after you opened it. Nothing of yours was saved yet. Here is where the two differ:", { name: savedBy, time: when })}</span>
      </p>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[18rem] text-left text-xs">
            <thead>
              <tr className="text-amber-200/80">
                <th scope="col" className="py-1 pr-2 font-medium">{t("Field")}</th>
                <th scope="col" className="py-1 pr-2 font-medium">{t("{name}'s", { name: savedBy })}</th>
                <th scope="col" className="py-1 font-medium">{t("Yours")}</th>
              </tr>
            </thead>
            <tbody className="stagger">
              {rows.map((row) => (
                <tr key={row.key} className="border-t border-amber-800/40 align-top">
                  <th scope="row" className="py-1 pr-2 font-medium">{row.label}</th>
                  <td className="py-1 pr-2 break-words">{shortValue(row.theirs)}</td>
                  <td className="py-1 break-words">{shortValue(row.mine)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-xs">{t("Their save and your form say the same thing.")}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <KitButton tone="secondary" onClick={onKeepTheirs} disabled={busy} className="min-h-10" data-testid="keep-theirs">
          {t("Keep theirs")}
        </KitButton>
        <KitButton tone="primary" onClick={onKeepMine} disabled={busy} busy={busy} className="min-h-10" data-testid="keep-mine">
          {t("Keep mine")}
        </KitButton>
      </div>
      <p className="text-xs text-amber-200/80">
        {versioned
          ? t("Keep theirs puts their version in the form. Keep mine saves yours over theirs; theirs stays in Earlier versions.")
          : t("Keep theirs puts their version in the form. Keep mine saves yours over theirs, and their version is gone.")}
      </p>
    </div>
  );
}
