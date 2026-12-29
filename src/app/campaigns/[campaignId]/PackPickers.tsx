"use client";

import { GameIcon } from "@/components/ui/GameIcon";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { cn } from "@/lib/cn";
import { carriedItemLabel } from "@/lib/content/item-labels";
import { inventoryItemIcon } from "@/lib/inventory-art-logic";
import { useLocale, useT } from "@/lib/locale";
import type { EquipmentItem } from "@/lib/schemas/sheet";
import { coinLabel, DENOMINATION_COPPER, formatPrice } from "@/lib/srd/currency";

// Picking things and coins out of a pack, for the windows that move them: a
// trade with another player (TradeDialog) and the party stash (PartyStash).

export type PackItem = Pick<EquipmentItem, "name" | "qty" | "slug" | "srdName" | "tags" | "identified">;

// How many of each line are picked. Two lines can share a name (a plain
// longsword beside an infused one), so the second is its name and its count.
export type Picked = Record<string, number>;

function keyed<Item extends PackItem>(items: readonly Item[]): Array<{ item: Item; key: string; row: number }> {
  const seen = new Map<string, number>();
  return items.map((item, row) => {
    const count = (seen.get(item.name) ?? 0) + 1;
    seen.set(item.name, count);
    return { item, key: count > 1 ? `${item.name}\u0000${count}` : item.name, row };
  });
}

// What is picked, read against the pack as it stands: a pack changes under
// an open window, so a pick is never more than what is there now.
export function pickedLines(items: readonly PackItem[], picked: Picked): Array<{ name: string; qty: number; row: number }> {
  return keyed(items).flatMap(({ item, key, row }) => {
    const qty = Math.min(item.qty, picked[key] ?? 0);
    return qty > 0 ? [{ name: item.name, qty, row }] : [];
  });
}

export function ItemPicker({
  items,
  picked,
  onChange,
  title,
  empty,
  disabled = false,
}: {
  items: readonly PackItem[];
  picked: Picked;
  onChange: (next: Picked) => void;
  title: string;
  empty: string;
  // Shown and not to be picked from.
  disabled?: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  return (
    <div className="space-y-1">
      <p className="eyebrow text-(length:--text-caps) text-stone-400">{title}</p>
      {items.length ? (
        <ul aria-label={title} className="max-h-60 space-y-1 overflow-y-auto pr-1">
          {keyed(items).map(({ item, key }) => {
            const qty = Math.min(item.qty, picked[key] ?? 0);
            const name = carriedItemLabel(item, locale);
            const line = (
              <>
                <GameIcon icon={inventoryItemIcon(item)} size="size-6" />
                <span className="min-w-0 flex-1 break-words">{name}</span>
                {item.qty > 1 ? <span className="shrink-0 font-mono text-xs text-stone-400">x{item.qty}</span> : null}
              </>
            );
            const face = "flex min-h-10 w-full min-w-0 items-center gap-2 rounded-lg border px-2 py-1 text-left text-sm transition-colors duration-200";
            return (
              <li key={key} className="reveal flex flex-wrap items-center gap-1.5" data-pack-item={item.name}>
                {disabled ? (
                  <span className={cn(face, "border-stone-800 text-stone-300")}>{line}</span>
                ) : (
                  <button
                    type="button"
                    aria-pressed={qty > 0}
                    onClick={() => onChange({ ...picked, [key]: qty > 0 ? 0 : 1 })}
                    className={cn(
                      face,
                      "motion-press flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60",
                      qty > 0 ? "border-amber-600 bg-amber-950/40 text-amber-100" : "border-stone-700/60 text-stone-300 hover:border-stone-500 hover:text-stone-100",
                    )}
                  >
                    {line}
                  </button>
                )}
                {!disabled && qty > 0 && item.qty > 1 ? (
                  <NumberStepper
                    min={1}
                    max={item.qty}
                    value={qty}
                    onChange={(next) => onChange({ ...picked, [key]: Math.max(1, Math.min(item.qty, next || 1)) })}
                    label={t("How many {name}", { name, context: "table.trade.howMany" })}
                    className="reveal"
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-xs italic text-stone-400">{empty}</p>
      )}
    </div>
  );
}

// The coin one side hands over, in gold, silver and copper: the move is in
// copper, and a field of whole gold left 7 sp with nothing to offer and no
// way to ask for less than a gold piece. Each stepper stops at what the purse
// holds of it; the sum is checked by the window.
const COINS = [
  ["gp", DENOMINATION_COPPER.gp],
  ["sp", DENOMINATION_COPPER.sp],
  ["cp", DENOMINATION_COPPER.cp],
] as const;
export type Coins = Record<(typeof COINS)[number][0], number>;
export const NO_COINS: Coins = { gp: 0, sp: 0, cp: 0 };
export const coinsCopper = (coins: Coins) => COINS.reduce((sum, [code, each]) => sum + coins[code] * each, 0);

export function CoinField({
  who,
  purse,
  value,
  onChange,
  title,
}: {
  who: string;
  purse: number;
  value: Coins;
  onChange: (coins: Coins) => void;
  // The heading, where the coins are not simply this side's own.
  title?: string;
}) {
  const t = useT();
  const locale = useLocale();
  const held = formatPrice(purse, " ", locale);
  const over = coinsCopper(value) > purse;
  return (
    <div className="space-y-1 text-xs text-stone-400">
      <p className="eyebrow text-(length:--text-caps) text-stone-400">{title ?? t("Coin, of {purse}", { purse: held })}</p>
      {purse > 0 ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {COINS.map(([code, each]) => (
            <NumberStepper
              key={code}
              min={0}
              max={Math.floor(purse / each)}
              value={value[code]}
              onChange={(next) => onChange({ ...value, [code]: Math.max(0, Math.min(Math.floor(purse / each), next || 0)) })}
              label={{ gp: t("Gold {who} gives", { who }), sp: t("Silver {who} gives", { who }), cp: t("Copper {who} gives", { who }) }[code]}
              suffix={coinLabel(code, locale)}
              size="sm"
            />
          ))}
        </div>
      ) : null}
      {over ? <p className="reveal text-amber-300">{t("{who} has only {purse}.", { who, purse: held })}</p> : null}
    </div>
  );
}
