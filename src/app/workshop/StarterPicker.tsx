"use client";

import { ChevronDown, Loader2, Undo2 } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "@/lib/cn";
import { useLocale, useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { loadStarters, type StarterKind, type Starters } from "@/lib/workshop/starters";

// "Start from a ready-made one", at the top of a NEW fight, person, shop or
// roll table: the copy-one-that-exists way in for the things no rulebook
// holds. One folded line until it is opened; a pick fills the form below,
// saves nothing, and can be undone, so trying three of them costs nothing.

export function StarterPicker<K extends StarterKind, Draft>({
  kind,
  hint,
  draft,
  describe,
  fill,
  onChange,
}: {
  kind: K;
  // What the pick leaves for the author, in one line.
  hint: string;
  draft: Draft;
  describe: (starter: Starters[K][number]) => { name: string; line: string };
  fill: (starter: Starters[K][number]) => Draft;
  onChange: (next: Draft) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [rows, setRows] = useState<Starters[K] | null>(null);
  // The form as it was before the first pick, which Undo puts back.
  const [picked, setPicked] = useState<{ name: string; before: Draft } | null>(null);

  async function toggle() {
    if (open || rows) {
      setOpen(!open);
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      const all = await loadStarters(locale);
      setRows(all[kind]);
      setOpen(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1.5" data-testid="starters">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" aria-expanded={open} aria-controls={listId} aria-busy={busy} disabled={busy} onClick={() => void toggle()} className={cn(ui.btnSmall, "min-h-10 gap-1.5 px-3 text-xs")}>
          {t("Start from a ready-made one")}
          {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden="true" />}
        </button>
        {picked ? (
          <span role="status" key={picked.name} className="live-in flex items-center gap-1.5 text-xs text-stone-400">
            {t("Filled in from {name}.", { name: picked.name })}
            <button
              type="button"
              onClick={() => {
                onChange(picked.before);
                setPicked(null);
              }}
              className={cn(ui.btnSmall, "min-h-10 gap-1 px-2 text-xs")}
            >
              <Undo2 className="size-3.5" aria-hidden="true" /> {t("Undo")}
            </button>
          </span>
        ) : null}
      </div>
      {failed ? <p role="alert" className="motion-shake text-xs text-red-400">{t("The ready-made ones could not be opened. Try again.")}</p> : null}
      <div id={listId} hidden={!open}>
        {open && rows ? (
          <div className="reveal space-y-1.5">
            <p className="text-[11px] text-stone-500">{hint}</p>
            <ul className="stagger grid max-h-72 gap-1 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-2">
              {rows.map((starter) => {
                const { name, line } = describe(starter);
                return (
                  <li key={starter.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setPicked({ name, before: picked ? picked.before : draft });
                        onChange(fill(starter));
                        setOpen(false);
                      }}
                      className="motion-press flex h-full min-h-11 w-full flex-col rounded-md border border-stone-800 bg-stone-900/50 px-2.5 py-2 text-left transition-colors hover:border-amber-500/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                    >
                      <span className="text-sm text-stone-100">{name}</span>
                      <span className="line-clamp-2 text-[11px] leading-snug text-stone-400">{line}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
