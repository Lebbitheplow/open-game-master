"use client";

import { Plus, RotateCw, X } from "lucide-react";
import { useState } from "react";
import { ContentPick } from "@/components/ui/ContentPick";
import { GameIcon } from "@/components/ui/GameIcon";
import { stockItemIcon } from "@/lib/inventory-art-logic";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import { readWrite } from "@/lib/load-state";
import { MARKUP_STEPS, costToCopper, type StockLine } from "@/lib/dm/shop-logic";
import { formatPrice, parseCoins, unreadCoins } from "@/lib/srd/currency";
import { withoutBonus } from "@/lib/srd/item-row";
import { KitButton, panelField, SettingToggle } from "./PanelKit";
import { KIND_KEYS, SIZE_KEYS } from "./MarketPanel";
import { textKey } from "@/lib/language/text-logic";
import { useT, useTp } from "@/lib/locale";
import { SharedRecordNotices, useSharedRecord } from "@/app/workshop/coauthors/SharedRecord";
import { StarterPicker } from "@/app/workshop/StarterPicker";
import { shopStarterOf } from "@/lib/workshop/starters/saved-logic";

// The translator's shape, for the label helper below: `t` comes in first
// (src/lib/story-window.ts).
type T = (key: string, vars?: Record<string, string | number>) => string;

// The Market's shop editor (#171), for whoever holds the prep: the DM seat,
// the lead of an AI-narrated table, the workshop's author. Every field is
// one a person can type or pick: the place and keeper from the campaign's
// own lists, a shelf line from the content pack's catalog at the catalog's
// price or written by hand at any price, a markup from the haggle ladder.
// What it saves is the shelf now and the shelf a restock refills to. A line
// picked from the catalog keeps the row it is (srdName) when it is renamed
// into the table's language, so what is bought is still that row.

export type EditableShop = {
  id: string;
  name: string;
  kind: string;
  size: string;
  locationId: string;
  keeperNpcId: string;
  buys: boolean;
  restockDays: number;
  markup: number;
  stock: StockLine[];
  preparedStock: StockLine[] | null;
};

export type Named = { id: string; name: string };

const KINDS = ["general", "smith", "apothecary", "outfitter", "curiosities"] as const;
const SIZES = ["hamlet", "village", "town", "city"] as const;
const MAX_LINES = 60;

// The haggle ladder in words, so a markup is picked rather than typed.
function markupLabel(t: T, step: number): string {
  return step === 1
    ? t("List price")
    : step < 1
      ? t("{pct}% off", { pct: Math.round((1 - step) * 100) })
      : step === 2
        ? t("Double", { context: "market.editor.double" })
        : t("+{pct}%", { pct: Math.round((step - 1) * 100) });
}

// A price typed the way the table says it ("15 gp", "2 sp 5 cp", a bare
// number is gold), shown back in coin. A slip that is not a price keeps the
// last good one and says so.
function CoinField({ value, onChange, label }: { value: number; onChange: (cp: number) => void; label: string }) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) {
      return;
    }
    const parsed = parseCoins(draft);
    if (parsed && parsed > 0) {
      onChange(parsed);
      setBad(null);
    } else {
      setBad(parsed === null ? unreadCoins(t, draft) : t("Write a price like 15 gp, 2 sp or 5 cp."));
    }
    setDraft(null);
  };
  return (
    <input
      value={draft ?? formatPrice(value)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          commit();
        }
      }}
      aria-label={label}
      aria-invalid={bad !== null || undefined}
      title={bad ?? undefined}
      className={cn(panelField, "w-[7.5rem] tabular-nums", bad && "motion-shake border-red-500/60")}
    />
  );
}

// A shop as the editor's fields, and its shelf as the editor's lines.
function draftOfShop(shop: EditableShop) {
  return {
    name: shop.name,
    kind: shop.kind,
    size: shop.size,
    locationId: shop.locationId,
    keeperNpcId: shop.keeperNpcId,
    buys: shop.buys,
    restockDays: shop.restockDays,
    markup: String(MARKUP_STEPS.reduce((best, step) => (Math.abs(step - shop.markup) < Math.abs(best - shop.markup) ? step : best), 1)),
  };
}

function linesOfShop(shop: EditableShop): StockLine[] {
  return shop.stock.map(({ itemName, qty, priceCp, note, srdName }) => ({ itemName, qty, priceCp, note, ...(srdName ? { srdName } : {}) }));
}

export function MarketShopEditor({
  campaignId,
  shop,
  places,
  keepers,
  onSaved,
  onCancel,
}: {
  campaignId: string;
  shop: EditableShop;
  places: Named[];
  keepers: Named[];
  onSaved: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const tp = useTp();
  const [draft, setDraft] = useState(() => draftOfShop(shop));
  const [lines, setLines] = useState<StockLine[]>(() => linesOfShop(shop));
  // In a shared workshop: a turn on the shop open, and a save over another
  // author's newer one refused to compare (SharedRecord.tsx). Nothing at a
  // play table.
  const shared = useSharedRecord("shop", shop.id, true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const unnamed = lines.some((line) => !line.itemName.trim());
  const setLine = (index: number, patch: Partial<StockLine>) =>
    setLines((current) => current.map((line, at) => (at === index ? { ...line, ...patch } : line)));
  const addLine = (line: StockLine) =>
    setLines((current) => {
      const same = current.findIndex((entry) => textKey(entry.itemName) === textKey(line.itemName) && line.itemName);
      if (same >= 0) {
        return current.map((entry, at) => (at === same ? { ...entry, qty: Math.min(999, entry.qty + line.qty) } : entry));
      }
      return current.length >= MAX_LINES ? current : [...current, line];
    });

  async function send(body: Record<string, unknown>, what: string, over?: string) {
    if (shared.locked) return false;
    setBusy(what);
    setError("");
    try {
      // A PATCH sent twice lands the same, so a lost answer is only said,
      // and the shelf stays as typed to send again (audit WA-05).
      const request = fetch(`/api/campaigns/${campaignId}/shops/${shop.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, ...shared.baseFields(over) }),
      });
      if (await shared.clashed(await request.catch(() => null))) return false;
      const sent = await readWrite(t, request, t("The shop could not be saved."));
      if (sent.error !== null) {
        setError(sent.unanswered ? `${sent.error} ${t("The shelf is kept here; save again.")}` : sent.error);
        return false;
      }
      onSaved();
      return true;
    } finally {
      setBusy("");
    }
  }

  // `over`: the other author's save that "Keep mine" knowingly replaces.
  const save = (over?: string) =>
    send(
      {
        name: draft.name.trim() || shop.name,
        kind: draft.kind,
        size: draft.size,
        locationId: draft.locationId,
        keeperNpcId: draft.keeperNpcId,
        buys: draft.buys,
        restockDays: draft.restockDays,
        markup: Number(draft.markup),
        // Lines with none left are dropped by the shelf itself.
        stock: lines.map((line) => ({ ...line, itemName: line.itemName.trim() })),
      },
      "save",
      over,
    );

  return (
    <div className="panel reveal space-y-2.5 rounded-lg p-2.5" role="group" aria-label={t("Edit {name}", { name: shop.name })}>
      <StarterPicker
        kind="shop"
        pickable={false}
        hint=""
        draft={draft}
        onChange={() => undefined}
        describe={(starter) => ({ name: starter.name, line: starter.about })}
        fill={() => draft}
        save={{ name: draft.name, build: () => shopStarterOf(draft, lines) }}
      />
      <SharedRecordNotices
        shared={shared}
        mine={{ ...draft, stock: lines }}
        project={(theirs) => ({ ...draftOfShop(theirs as EditableShop), stock: linesOfShop(theirs as EditableShop) })}
        busy={busy === "save"}
        onKeepTheirs={(theirs) => {
          setDraft(draftOfShop(theirs as EditableShop));
          setLines(linesOfShop(theirs as EditableShop));
        }}
        onKeepMine={(base) => void save(base)}
      />
      <fieldset disabled={shared.locked} className="contents">
      <div className="flex flex-wrap items-center gap-1.5">
        <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} maxLength={80} aria-label={t("Shop name")} className={cn(panelField, "min-w-[9rem] flex-1")} />
        <Select size="sm" label={t("Kind of shop")} value={draft.kind} options={KINDS.map((kind) => ({ value: kind as string, label: t(KIND_KEYS[kind]) }))} onChange={(kind) => setDraft({ ...draft, kind })} className="pk-w-28" />
        <Select size="sm" label={t("Size of the place")} value={draft.size} options={SIZES.map((size) => ({ value: size as string, label: t(SIZE_KEYS[size]) }))} onChange={(size) => setDraft({ ...draft, size })} className="pk-w-24" />
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <Select
          size="sm"
          label={t("Where it stands")}
          value={draft.locationId}
          options={[{ value: "", label: t("No place yet") }, ...places.map((place) => ({ value: place.id, label: place.name, icon: { kind: "glyph" as const, key: "tab-map" } }))]}
          onChange={(locationId) => setDraft({ ...draft, locationId })}
        />
        <Select
          size="sm"
          label={t("Who keeps it")}
          value={draft.keeperNpcId}
          options={[{ value: "", label: t("Nobody named") }, ...keepers.map((npc) => ({ value: npc.id, label: npc.name, icon: { kind: "glyph" as const, key: "system-cast" } }))]}
          onChange={(keeperNpcId) => setDraft({ ...draft, keeperNpcId })}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <SettingToggle on={draft.buys} onToggle={() => setDraft({ ...draft, buys: !draft.buys })}>
          {t("Buys from the party")}
        </SettingToggle>
        <Select size="sm" label={t("Prices")} value={draft.markup} options={MARKUP_STEPS.map((step) => ({ value: String(step), label: markupLabel(t, step) }))} onChange={(markup) => setDraft({ ...draft, markup })} className="pk-w-28" />
        <span className="flex items-center gap-1.5 text-xs text-stone-400">
          {t("Restocks every")}
          <NumberStepper size="sm" label={t("Days between restocks")} value={draft.restockDays} min={0} max={365} onChange={(restockDays) => setDraft({ ...draft, restockDays })} suffix={t("days")} />
        </span>
      </div>
      <p className="text-[11px] text-stone-500">
        {draft.restockDays === 0
          ? t("It never restocks: what is sold stays sold.")
          : shop.preparedStock
            ? tp("A restock refills this shelf every {count} day; what the party sold the keeper stays.", "A restock refills this shelf every {count} days; what the party sold the keeper stays.", { count: draft.restockDays })
            : tp("It restocks from the content pack every {count} day until you save a shelf here.", "It restocks from the content pack every {count} days until you save a shelf here.", { count: draft.restockDays })}
      </p>

      <ul className="stagger space-y-1" aria-label={t("The shelf")}>
        {lines.map((line, index) => (
          <li key={index} className="flex flex-wrap items-center gap-1 rounded-md border border-stone-800/80 bg-stone-950/40 p-1.5">
            <GameIcon icon={stockItemIcon(line)} size="size-8" />
            <input
              value={line.itemName}
              onChange={(event) => setLine(index, { itemName: event.target.value })}
              maxLength={80}
              placeholder={t("Item name")}
              aria-label={t("Line {n} item", { n: index + 1 })}
              className={cn(panelField, "min-w-[7rem] flex-1", !line.itemName.trim() && "border-amber-500/50")}
            />
            <NumberStepper size="sm" label={t("Line {n} count", { n: index + 1 })} value={line.qty} min={0} max={999} onChange={(qty) => setLine(index, { qty })} />
            <CoinField label={t("Line {n} price", { n: index + 1 })} value={line.priceCp} onChange={(priceCp) => setLine(index, { priceCp })} />
            <KitButton tone="iconDanger" always aria-label={line.itemName ? t("Take {name} off the shelf", { name: line.itemName }) : t("Take this line off the shelf")} onClick={() => setLines((current) => current.filter((_, at) => at !== index))}>
              <X className="size-3.5" />
            </KitButton>
            {line.srdName && textKey(line.srdName) !== textKey(withoutBonus(line.itemName)) ? (
              <span className="flex basis-full items-center gap-1 text-[11px] text-stone-400">
                <span className="rounded border border-stone-700/80 px-1.5 py-0.5">{t("Listed as {name}", { name: line.srdName })}</span>
                <KitButton
                  tone="iconDanger"
                  always
                  aria-label={line.itemName ? t("Sell {name} as no listed item", { name: line.itemName }) : t("Sell this line as no listed item")}
                  title={t("Sell it as no listed item: nothing the catalog says about it applies")}
                  onClick={() => setLine(index, { srdName: undefined })}
                >
                  <X className="size-3.5" />
                </KitButton>
              </span>
            ) : null}
            <input
              value={line.note}
              onChange={(event) => setLine(index, { note: event.target.value })}
              maxLength={120}
              placeholder={t("A note for the storyteller (optional)")}
              aria-label={t("Line {n} note", { n: index + 1 })}
              className={cn(panelField, "basis-full")}
            />
          </li>
        ))}
        {!lines.length ? <li className="text-xs italic text-stone-500">{t("Bare shelves. Add what this shop sells.")}</li> : null}
      </ul>

      {lines.length < MAX_LINES ? (
        <div className="space-y-1.5">
          <ContentPick
            kind="items"
            label={t("Add an item from the catalog")}
            placeholder={t("Add from the catalog: lantern, rope, potion...")}
            onPick={(entry) =>
              addLine({
                itemName: entry.name.slice(0, 80),
                qty: 1,
                priceCp: entry.price?.copper ?? costToCopper(entry.cost ?? "") ?? 100,
                note: "",
                ...(entry.srdName ? { srdName: entry.srdName } : {}),
              })
            }
          />
          <KitButton tone="link" onClick={() => addLine({ itemName: "", qty: 1, priceCp: 100, note: "" })}>
            <Plus className="size-3.5" /> {t("Write a line by hand")}
          </KitButton>
        </div>
      ) : (
        <p className="text-[11px] text-stone-500">{t("A shelf holds {n} lines.", { n: MAX_LINES })}</p>
      )}

      </fieldset>
      {error ? <p role="alert" className="live-in motion-shake text-xs text-red-300">{error}</p> : null}
      {unnamed ? <p className="live-in text-[11px] text-amber-300/90">{t("Name every line, or take it off the shelf.")}</p> : null}
      <div className="flex flex-wrap items-center gap-1.5">
        <KitButton tone="primary" disabled={Boolean(busy) || unnamed || shared.locked} busy={busy === "save"} onClick={() => void save()}>
          {t("Save the shop")}
        </KitButton>
        <KitButton onClick={onCancel}>{t("Cancel")}</KitButton>
        <span className="flex-1" />
        {shop.preparedStock ? (
          <KitButton tone="link" disabled={Boolean(busy) || shared.locked} onClick={() => void send({ stockFromPack: true }, "pack")}>
            {t("Let the pack restock it")}
          </KitButton>
        ) : null}
        <KitButton disabled={Boolean(busy) || shared.locked} busy={busy === "restock"} onClick={() => void send({ restock: true }, "restock")} title={t("Refill the shelf now, as a restock day would")}>
          <RotateCw className="size-3.5" /> {t("Restock now")}
        </KitButton>
      </div>
    </div>
  );
}
