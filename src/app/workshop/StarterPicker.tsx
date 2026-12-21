"use client";

import { ChevronDown, Loader2, Undo2 } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "@/lib/cn";
import { useLocale, useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { loadStarters, type StarterKind, type Starters } from "@/lib/workshop/starters";
import { asReadyMade, type SavedStarter } from "@/lib/workshop/starters/saved-logic";
import { SaveAsStarter, YoursRow } from "@/app/workshop/StarterYours";

// "Start from a ready-made one", at the top of a NEW fight, person, shop,
// roll table or place: the copy-one-that-exists way in for the things no
// rulebook holds. One folded line until it is opened; a pick fills the form
// below, saves nothing, and can be undone, so trying three of them costs
// nothing. Beside it, "Save as a starter" keeps what the GM made as one of
// their own, listed first under "Yours" (src/lib/workshop/starters/saved-logic.ts).

export function StarterPicker<K extends StarterKind, Draft>({
  kind,
  hint,
  draft,
  describe,
  fill,
  onChange,
  save,
  pickable = true,
}: {
  kind: K;
  // What the pick leaves for the author, in one line.
  hint: string;
  draft: Draft;
  describe: (starter: Starters[K][number]) => { name: string; line: string };
  fill: (starter: Starters[K][number]) => Draft;
  onChange: (next: Draft) => void;
  // What Save as a starter keeps: the name it offers, and the kind's own
  // fields built from the form (null while there is nothing to keep).
  save?: { name: string; build: () => Record<string, unknown> | null };
  // False where the form edits something already made: there is nothing to
  // start from, only something to save.
  pickable?: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const listId = useId();
  const ownOffered = hostOffers(useCapabilities(), "savedStarters");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [rows, setRows] = useState<Starters[K] | null>(null);
  const [yours, setYours] = useState<SavedStarter[]>([]);
  // The form as it was before the first pick, which Undo puts back.
  const [picked, setPicked] = useState<{ name: string; before: Draft } | null>(null);

  async function loadYours(): Promise<void> {
    if (!ownOffered) return;
    const response = await fetch(`/api/starters?kind=${kind}`);
    if (!response.ok) throw new Error("starters");
    const data = (await response.json()) as { starters?: SavedStarter[] };
    setYours(data.starters ?? []);
  }

  async function toggle() {
    if (open || rows) {
      setOpen(!open);
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      const [all] = await Promise.all([loadStarters(locale), loadYours()]);
      setRows(all[kind]);
      setOpen(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function pick(starter: Starters[K][number]) {
    const { name } = describe(starter);
    setPicked({ name, before: picked ? picked.before : draft });
    onChange(fill(starter));
    setOpen(false);
  }

  const ownRows = yours.map((saved) => ({ saved, starter: asReadyMade(saved) as Starters[K][number] }));

  return (
    <div className="space-y-1.5" data-testid="starters">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {pickable ? (
          <button type="button" aria-expanded={open} aria-controls={listId} aria-busy={busy} disabled={busy} onClick={() => void toggle()} className={cn(ui.btnSmall, "min-h-10 gap-1.5 px-3 text-xs")}>
            {t("Start from a ready-made one")}
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden="true" />}
          </button>
        ) : null}
        {save && ownOffered ? (
          <SaveAsStarter
            kind={kind}
            name={save.name}
            build={save.build}
            onSaved={() => {
              // The list picks up the new one the next time it opens.
              if (rows) void loadYours().catch(() => undefined);
            }}
          />
        ) : null}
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
            {ownRows.length ? (
              <section aria-label={t("Your own starters")} className="space-y-1" data-testid="starters-yours">
                <p className="font-display text-[11px] uppercase tracking-wider text-amber-300/80">{t("Yours")}</p>
                <ul className="stagger grid gap-1 sm:grid-cols-2">
                  {ownRows.map(({ saved, starter }) => (
                    <YoursRow
                      key={saved.id}
                      saved={saved}
                      line={describe(starter).line}
                      onPick={() => pick(starter)}
                      onChanged={(next) => setYours((current) => (next ? current.map((row) => (row.id === next.id ? next : row)) : current.filter((row) => row.id !== saved.id)))}
                    />
                  ))}
                </ul>
                <p className="pt-1 font-display text-[11px] uppercase tracking-wider text-stone-500">{t("Ready-made")}</p>
              </section>
            ) : null}
            <ul className="stagger grid max-h-72 gap-1 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-2">
              {rows.map((starter) => {
                const { name, line } = describe(starter);
                return (
                  <li key={starter.id}>
                    <button
                      type="button"
                      onClick={() => pick(starter)}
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
