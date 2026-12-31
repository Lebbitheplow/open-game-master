"use client";

import { Check, ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { GameIcon } from "@/components/ui/GameIcon";
import { FRONT_PREMISE, PICK_KINDS, pickKey, type BookItem, type PickKind } from "@/lib/book/book-pick-logic";
import { useT } from "@/lib/locale";

// What the workshop holds, by kind, to tick into a PDF book: a kind's own
// box takes or leaves all of it, and it opens to its rows.

const KINDS: Record<PickKind, { label: string; glyph: string }> = {
  front: { label: "Premise and house rules", glyph: "system-rules" },
  card: { label: "Story cards", glyph: "system-storyboard" },
  place: { label: "Places", glyph: "system-region" },
  npc: { label: "People", glyph: "system-cast" },
  faction: { label: "Factions", glyph: "system-factions" },
  encounter: { label: "Prepared fights", glyph: "system-encounters" },
  map: { label: "Maps", glyph: "system-maps" },
  region: { label: "Region maps", glyph: "system-world" },
  lore: { label: "Lore", glyph: "system-lore" },
  secret: { label: "Secrets", glyph: "system-lore" },
  table: { label: "Roll tables", glyph: "system-tables" },
  shop: { label: "Shops", glyph: "tab-loot" },
  clock: { label: "Clocks", glyph: "system-storyboard" },
  pregen: { label: "Pregenerated characters", glyph: "system-party" },
};

const ROWS = 60;

const BOX = "grid size-6 shrink-0 place-items-center rounded border border-stone-600 pointer-coarse:size-10";

type Named = Pick<BookItem, "kind" | "id" | "name">;

// The premise, the house rules and an unnamed region map are things without
// a name of their own.
export function itemName(t: ReturnType<typeof useT>, item: Named): string {
  if (item.name.trim()) return item.name;
  if (item.kind === "front") return item.id === FRONT_PREMISE ? t("Premise") : t("House rules");
  return item.kind === "region" ? t("Region map") : t("Untitled");
}

export function BookContents({ items, ticked, onTick }: { items: BookItem[]; ticked: ReadonlySet<string>; onTick: (keys: string[], on: boolean) => void }) {
  const t = useT();
  const [open, setOpen] = useState<PickKind | null>(null);
  const groups = useMemo(() => PICK_KINDS.map((kind) => ({ kind, rows: items.filter((item) => item.kind === kind) })).filter((group) => group.rows.length), [items]);
  return (
    <ul className="stagger space-y-1.5" aria-label={t("What goes in")}>
      {groups.map(({ kind, rows }) => {
        const keys = rows.map((item) => pickKey(item.kind, item.id));
        const on = keys.filter((key) => ticked.has(key)).length;
        const label = t(KINDS[kind].label);
        return (
          <li key={kind} className="rounded-lg border border-stone-700/50" data-testid={`book-group-${kind}`}>
            <div className="flex items-center gap-2 px-2 py-1">
              <button
                type="button"
                role="checkbox"
                aria-checked={on === rows.length ? true : on === 0 ? false : "mixed"}
                aria-label={t("Take or leave every one of these: {label}", { label })}
                onClick={() => onTick(keys, on !== rows.length)}
                className={cn(BOX, "motion-press")}
              >
                {on === 0 || on === rows.length ? (
                  <Check className={cn("size-3.5 transition-opacity", on ? "text-amber-300" : "opacity-0")} aria-hidden="true" />
                ) : (
                  <span className="h-0.5 w-2.5 rounded bg-amber-300" aria-hidden="true" />
                )}
              </button>
              <button type="button" aria-expanded={open === kind} onClick={() => setOpen(open === kind ? null : kind)} className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left text-sm text-stone-200 hover:text-amber-100">
                <GameIcon icon={{ kind: "glyph", key: KINDS[kind].glyph }} size="size-6" />
                <span className="min-w-0 flex-1 truncate">{label}</span>
                <span className="text-xs text-stone-400" data-testid="book-group-count">
                  {on === rows.length ? rows.length : t("{on} of {total}", { on, total: rows.length })}
                </span>
                <ChevronDown className={cn("size-4 shrink-0 text-stone-400 transition-transform", open === kind ? "rotate-0" : "-rotate-90")} aria-hidden="true" />
              </button>
            </div>
            {open === kind ? <Rows key={kind} rows={rows} ticked={ticked} onTick={onTick} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

function Rows({ rows, ticked, onTick }: { rows: BookItem[]; ticked: ReadonlySet<string>; onTick: (keys: string[], on: boolean) => void }) {
  const t = useT();
  const [shown, setShown] = useState(ROWS);
  return (
    <ul className="reveal space-y-0.5 px-2 pb-2">
      {rows.slice(0, shown).map((item) => {
        const key = pickKey(item.kind, item.id);
        const on = ticked.has(key);
        return (
          <li key={key}>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-1 text-sm hover:bg-stone-800/60 sm:min-h-8">
              <input type="checkbox" checked={on} onChange={() => onTick([key], !on)} className="size-4 shrink-0 accent-amber-400" data-testid="book-item" />
              <span className={cn("min-w-0 flex-1 truncate transition-colors", on ? "text-stone-100" : "text-stone-400")}>{itemName(t, item)}</span>
              {item.detail ? <span className="max-w-[45%] truncate text-xs text-stone-400">{item.kind === "card" ? t(item.detail) : item.detail}</span> : null}
            </label>
          </li>
        );
      })}
      {rows.length > shown ? (
        <li>
          <button type="button" onClick={() => setShown(shown + ROWS * 2)} className={cn(ui.btnSmall, "motion-press mt-1 min-h-10 sm:min-h-0")}>
            {t("Show {count} more of {total}", { count: Math.min(ROWS * 2, rows.length - shown), total: rows.length - shown })}
          </button>
        </li>
      ) : null}
    </ul>
  );
}
