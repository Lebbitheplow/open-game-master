"use client";

import { Puzzle, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { T } from "@/components/T";
import { AddonByline } from "@/components/addons/AddonByline";
import { AddonFields, type FieldValues } from "@/components/addons/AddonFields";
import { Dialog } from "@/components/ui/Dialog";
import type { OfferedBoardView } from "@/lib/addons/offered";
import { ADDONS_TAB_HREF } from "@/lib/addons/discovery-logic";
import { useAddons } from "@/lib/addons/use-addons";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";

// Which way this device draws the board: the built-in grid, or a board view
// an addon offers (a 3D table, an isometric one). Remembered per device, like
// the theme; a view that is no longer offered falls back to the grid. A view
// with options of its own (a pixel scale, a quality tier for a slower
// computer) gets a button beside it; what this device chose is kept here too
// and handed to the view in its snapshot, since the view's sandboxed frame
// cannot keep anything itself.

const KEY = "odm.boardView";
const OPTIONS_KEY = "odm.boardViewOptions";
const CHOICE_EVENT = "odm:board-view";
let choiceInMemory: string | null = null;

// Where a view comes from, for a tooltip: "Tabletop, from Isometric Tabletop
// by Laurent Sparks". One whole line per shape, since the order of the names
// is the language's.
function viewCredit(t: ReturnType<typeof useT>, view: string, owner: Pick<OfferedBoardView, "addonName" | "addonAuthor">): string {
  return owner.addonAuthor
    ? t("{view}, from {addon} by {author}", { view, addon: owner.addonName, author: owner.addonAuthor })
    : t("{view}, from {addon}", { view, addon: owner.addonName });
}

export function boardViewKey(view: Pick<OfferedBoardView, "addonId" | "id">): string {
  return `${view.addonId}:${view.id}`;
}

function readChoice(): string {
  if (typeof window === "undefined") return "";
  if (choiceInMemory !== null) return choiceInMemory;
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

function subscribeChoice(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== KEY) return;
    choiceInMemory = null;
    listener();
  };
  window.addEventListener(CHOICE_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHOICE_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

function chooseView(next: string): void {
  choiceInMemory = next;
  try {
    if (next) window.localStorage.setItem(KEY, next);
    else window.localStorage.removeItem(KEY);
  } catch {
    // A private window keeps the choice for this page only.
  }
  window.dispatchEvent(new Event(CHOICE_EVENT));
}

export function useBoardViewChoice(): [string, (next: string) => void] {
  return [useSyncExternalStore(subscribeChoice, readChoice, () => ""), chooseView];
}

// The session and the board resolve the same live, compatible selection.
export function useBoardView(mapAddonId?: string, inCombat = false) {
  const { boardViews } = useAddons();
  const [choice, choose] = useBoardViewChoice();
  // Suspend the view without erasing this device's choice for the next fight.
  const views = boardViews.filter((view) => (!view.combatOnly || inCombat) && (!view.needsViewData || view.addonId === mapAddonId));
  return { views, choose, active: views.find((view) => boardViewKey(view) === choice) ?? null };
}

type StoredOptions = Record<string, FieldValues>;
const OPTIONS_EVENT = "odm:board-view-options";
let optionsInMemory: StoredOptions | null = null;

function readStoredOptions(): StoredOptions {
  if (typeof window === "undefined") return {};
  if (optionsInMemory !== null) return optionsInMemory;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(OPTIONS_KEY) ?? "{}") as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as StoredOptions) : {};
  } catch {
    return {};
  }
}

// What this device chose for each view's options, by view key. The values
// are checked against the view's fields where they are used (board-bridge.ts).
export function useBoardViewOptions(): [StoredOptions, (viewKey: string, key: string, value: string | number | boolean) => void] {
  const [stored, setStored] = useState<StoredOptions>(readStoredOptions);
  useEffect(() => {
    const update = () => setStored(readStoredOptions());
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== OPTIONS_KEY) return;
      optionsInMemory = null;
      update();
    };
    window.addEventListener(OPTIONS_EVENT, update);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(OPTIONS_EVENT, update);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  const change = useCallback((viewKey: string, key: string, value: string | number | boolean) => {
    const current = readStoredOptions();
    const next = { ...current, [viewKey]: { ...current[viewKey], [key]: value } };
    optionsInMemory = next;
    try {
      window.localStorage.setItem(OPTIONS_KEY, JSON.stringify(next));
    } catch {
      // A private window keeps the choice for this page only.
    }
    window.dispatchEvent(new Event(OPTIONS_EVENT));
  }, []);
  return [stored, change];
}

export function AddonViewSwitch({
  views,
  value,
  onChange,
  stored = {},
  onOption,
  pointer = false,
}: {
  views: OfferedBoardView[];
  value: string;
  onChange: (next: string) => void;
  // What this device chose for each view's options (useBoardViewOptions).
  stored?: StoredOptions;
  onOption?: (viewKey: string, key: string, value: string | number | boolean) => void;
  // Point an admin at Admin > Addons, where other views come from. Only the
  // board under the map asks for it, so one table shows it once.
  pointer?: boolean;
}) {
  const t = useT();
  const [optionsOpen, setOptionsOpen] = useState(false);
  const { canInstall } = useAddons();
  // Nobody else can install one, so only an admin is told views exist; for
  // them the row shows even before any view is installed.
  const more = pointer && canInstall === true;
  if (!views.length && !more) return null;
  const active = views.find((view) => boardViewKey(view) === value) ?? null;
  const options = [{ key: "", label: t("Board"), hint: t("The built-in board") }, ...views.map((view) => ({ key: boardViewKey(view), label: view.title, hint: viewCredit(t, view.description || view.title, view) }))];
  // Shaped like the Move pills beside it (BoardMoveModes.tsx), in the board
  // chrome's fixed colours: the board stays dark in the day theme, where the
  // amber scale turns dark brown and would vanish here.
  // The link is no radio, so it sits beside the group, never inside it; and
  // before any view is installed there is nothing to pick, so an admin gets
  // the link alone.
  const moreLink = more ? (
    <Link
      href={ADDONS_TAB_HREF}
      title={t("Other ways to draw the board come from addons. Opens Admin > Addons.")}
      data-addons-pointer=""
      className="motion-press inline-flex min-h-8 items-center gap-1 rounded-full border border-dashed border-[rgba(107,99,148,0.5)] px-2.5 text-[11px] text-[#8a86a6] hover:border-[rgba(212,171,58,0.6)] hover:text-[#e9e6f4] focus-visible:outline-2 focus-visible:outline-[rgba(212,171,58,0.8)]"
    >
      <Puzzle className="size-3.5" aria-hidden="true" />
      {t("More views", { context: "board.view.more" })}
    </Link>
  ) : null;
  if (!views.length) return <div className="flex flex-wrap items-center gap-1.5">{moreLink}</div>;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={t("How the board is drawn")} data-pill-group="">
        <span className="text-[10px] uppercase tracking-[0.14em] text-[#8a86a6]">{t("View")}</span>
      {options.map((option, index) => {
        const on = value === option.key;
        return (
          <button
            key={option.key || "grid"}
            type="button"
            role="radio"
            aria-checked={on}
            data-on={on ? "" : undefined}
            title={option.hint}
            style={{ "--i": index } as CSSProperties}
            onClick={() => onChange(option.key)}
            className={cn(
              "hand-option motion-press motion-pop inline-flex min-h-8 items-center rounded-full border px-2.5 text-[11px]",
              on
                ? "border-[rgba(212,171,58,0.7)] bg-[rgba(212,171,58,0.2)] text-[#f9ecc8]"
                : "border-[rgba(107,99,148,0.5)] text-[#aeaac6] hover:border-[rgba(212,171,58,0.6)] hover:text-[#e9e6f4]",
            )}
          >
            {option.label}
          </button>
        );
      })}
      {active?.options.length && onOption ? (
        <>
          <button
            type="button"
            onClick={() => setOptionsOpen(true)}
            aria-label={t("{view} options", { view: active.title })}
            title={t("{view} options", { view: active.title })}
            className="motion-press inline-flex min-h-8 items-center gap-1 rounded-full border border-[rgba(107,99,148,0.5)] px-2.5 text-[11px] text-[#aeaac6] hover:border-[rgba(212,171,58,0.6)] hover:text-[#e9e6f4]"
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            {t("Options")}
          </button>
          <Dialog open={optionsOpen} onOpenChange={setOptionsOpen} title={t("{view} options", { view: active.title })}>
            <p className="mb-3 text-xs leading-5 text-stone-400">
              <T
                k="For this device only, from {addon}. They change how the board is drawn here, nothing else."
                slots={{ addon: <AddonByline owner={active} prefix="" className="text-xs text-stone-400" /> }}
              />
            </p>
            <AddonFields
              idPrefix={`view-${active.addonId}-${active.id}`}
              fields={active.options}
              values={{ ...Object.fromEntries(active.options.map((field) => [field.key, field.default])), ...stored[boardViewKey(active)] }}
              onChange={(key, next) => onOption(boardViewKey(active), key, next)}
            />
          </Dialog>
        </>
      ) : null}
      {/* The view's creator, credited beside it while it draws the board. */}
      {active?.addonAuthor ? (
        active.addonUrl ? (
          <a
            href={active.addonUrl}
            target="_blank"
            rel="noreferrer"
            title={viewCredit(t, active.title, active)}
            className="motion-press inline-flex min-h-8 items-center rounded-full px-1.5 text-[10px] text-[#8a86a6] underline-offset-2 hover:text-[#e9e6f4] hover:underline focus-visible:outline-2 focus-visible:outline-[rgba(212,171,58,0.8)]"
          >
            {t("by {author}", { author: active.addonAuthor })}
          </a>
        ) : (
          <span className="inline-flex min-h-8 items-center px-1.5 text-[10px] text-[#8a86a6]">{t("by {author}", { author: active.addonAuthor })}</span>
        )
      ) : null}
      </div>
      {moreLink}
    </div>
  );
}
