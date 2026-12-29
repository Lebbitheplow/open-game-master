"use client";

import { hasContext, translateContext } from "@/lib/i18n/translate";
import { Coins, Dices, Loader2 } from "lucide-react";
import { useLocale, useT, useTp } from "@/lib/locale";
import { damageWords } from "@/lib/dm/damage-logic";
import type { ReactNode } from "react";
import { InfoButton } from "@/components/ui/InfoDialog";
import { cn } from "@/lib/cn";
import { contentSlug } from "@/lib/help";
import { gearFromHomebrewData, type HomebrewGear } from "@/lib/homebrew/gear";
import { formatPrice, packCostCopper, priceText, purseCopper } from "@/lib/srd/currency";
import { packRowPrice } from "@/lib/srd/starting-wealth";
import CatalogBrowser, { type CatalogSection } from "./CatalogBrowser";
import ContentPicker, { type PickerEntry } from "./ContentPicker";
import GearReceipt, { type ReceiptView } from "./GearReceipt";
import { Chip } from "./steps/shared";
import { textKey } from "@/lib/language/text-logic";

// What a catalog row brings into the pack beside its name: a homebrew row
// its mechanics (so the live AC and attack lines read it before it is
// saved), a pack row its listed price, so the purse can charge for gear the
// bundled table never priced. An arrow, a sled or a smith's tools picked
// here used to be refused as "no listed price" while the server, pricing
// from the same pack, would have sold it (issue #136). A magic row carries
// no price: those are found in play.
function pickedGear(entry: PickerEntry) {
  if (entry.source === "homebrew") {
    return { name: entry.name, slug: entry.slug, gear: gearFromHomebrewData(entry.name, entry.data) ?? undefined };
  }
  // The server's own answer rides with the row (the items API); the row's
  // kind and cost stand in for a client built before it did.
  const price = entry.price ?? packRowPrice({ kind: entry.kind ?? "gear", cost: entry.cost ?? "" });
  return {
    name: entry.name,
    slug: entry.slug,
    ...(price.copper !== null ? { priceCp: price.copper } : {}),
    ...(price.magic ? { magic: true } : {}),
  };
}

const STARTER_PACK: Array<{ name: string; qty: number }> = [
  { name: "Backpack", qty: 1 },
  { name: "Bedroll", qty: 1 },
  { name: "Rations (1 day)", qty: 5 },
  { name: "Rope, Hempen (50 feet)", qty: 1 },
  { name: "Torch", qty: 5 },
  { name: "Waterskin", qty: 1 },
];

// Magic items stay off the starting-gear shelf and out of its search: the
// purse refuses every one (src/lib/srd/starting-wealth.ts), and no table
// rule lets a DM allow one at creation yet. They come back, with their
// rarity shelf, when a table rule can allow them.
export function isMagicRow(entry: PickerEntry) {
  return entry.kind === "magic_item" || Boolean(entry.price?.magic);
}

// The search leaves the magic rows out after the server has cut its answer
// to the picker's twelve, so a search for "shield" was the Shield and eleven
// magic shields, and the Kite Shield never showed. Thirty rows, as a browse
// asks for, leave room for the ones this picker does show.
const GEAR_SEARCH = { limit: "30" };

export const GEAR_SHELF: CatalogSection[] = [
  { key: "items:weapon", label: "Weapons", params: { kind: "weapon" } },
  { key: "items:armor", label: "Armor and shields", params: { kind: "armor" } },
  { key: "items:gear", label: "Adventuring gear", params: { kind: "gear" } },
];

// The coin the character starts with, as the server will work it out: never
// typed. Where it comes from is one line under the figure.
export type PurseView = {
  gold: number;
  copper: number;
  source: string;
  // Everything the purse cannot pay for, in the rules' words; empty when
  // the pack is fine.
  problems: string[];
  // The pack line by line, with its quantity setter (receiptMath.ts). The
  // builder always sends one; without it the pack shows as chips.
  receipt?: ReceiptView;
  // A table that rolls starting wealth: the server's roll, or the button
  // that asks for it.
  wealth: {
    dice: string;
    rolled: { faces: number[]; gold: number } | null;
    busy: boolean;
    error: string;
    onRoll: () => void;
  } | null;
};

// Equipment block of the character builder: the class's starting equipment
// arrives pre-added (removable), its either-or choices picked in `kit`,
// proficient gear is a one-click suggestion, the whole catalog is browsable
// by category, and every row and chip carries the ⓘ that says what the
// thing actually does.
export default function EquipmentSection({
  equipment,
  suggestions,
  onAdd,
  onAddMany,
  onRemove,
  purse,
  kit,
  itemLabel = (name: string) => name,
}: {
  // The world pack's name for a piece of gear (GearReceipt.tsx); the list
  // and the sheet keep the canonical one.
  itemLabel?: (name: string) => string;
  // The class kit's choices (KitChoicesSection), for a new character.
  kit?: ReactNode;
  equipment: Array<{ name: string; qty: number; slug?: string }>;
  // Name plus a one-word stat to show beside it ("1d8 slashing", "AC 14").
  suggestions: Array<{ name: string; note: string }>;
  onAdd: (entry: { name: string; qty?: number; slug?: string; gear?: HomebrewGear }) => void;
  onAddMany: (entries: Array<{ name: string; qty: number }>) => void;
  onRemove: (name: string) => void;
  purse: PurseView;
  inputClass: string;
}) {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  const have = new Set(equipment.map((item) => textKey(item.name)));
  // The browse sections' headings read in the reader's language (GEAR_SHELF
  // stays the data the other shelves build from).
  const shelfSections = GEAR_SHELF.map((section) => ({
    ...section,
    label: t(
      ({
        "Armor and shields": "Armor and shields",
        "Adventuring gear": "Adventuring gear",
        Weapons: "Weapons",
      } as Record<string, string>)[section.label] ?? section.label,
    ),
  }));
  const suggestionNote = (note: string) => damageWords(note, locale).replace(/\bAC\b/g, t("AC"));
  const openSuggestions = suggestions.filter((entry) => !have.has(textKey(entry.name)));
  // Only what the kit does not already carry: most class kits come with a
  // pack, and a second backpack on top was what blocked the step (issue #111).
  const starterMissing = STARTER_PACK.filter((entry) => !have.has(textKey(entry.name)));

  return (
    <section className="panel rounded-xl p-4">
      <h2 className="eyebrow mb-1 text-xs text-amber-200/90">{t("Equipment")}</h2>
      {kit}
      {openSuggestions.length ? (
        <div className="mb-2">
          <p className="mb-1.5 text-xs text-stone-500">{t("Suggested for your class:")}</p>
          <div className="flex flex-wrap gap-1.5">
            {openSuggestions.map((entry) => (
              <span
                key={entry.name}
                className="flex items-center gap-1 rounded-full border border-amber-900/70 bg-amber-950/30 pl-2.5 pr-2 text-xs text-amber-200"
              >
                <button
                  type="button"
                  onClick={() => onAdd({ name: entry.name })}
                  // A finger's size on a phone, as the builder's pills are.
                  className="py-1 hover:text-amber-100 pointer-coarse:min-h-10"
                >
                  + {itemLabel(entry.name)}
                  <span className="ml-1 text-stone-400">
                    {entry.note ? suggestionNote(entry.note) : ""}
                  </span>
                </button>
                <InfoButton
                  label={itemLabel(entry.name)}
                  reference={{ kind: "items", slug: contentSlug(entry.name), name: entry.name }}
                />
              </span>
            ))}
          </div>
        </div>
      ) : null}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onAddMany(starterMissing)}
          disabled={!starterMissing.length}
          title={
            starterMissing.length
              ? t("Adds {list}.", {
                  list: starterMissing.map((entry) => (entry.qty > 1 ? `${itemLabel(entry.name)} x${entry.qty}` : itemLabel(entry.name))).join(", "),
                })
              : t("Your kit already carries the basics: a backpack, bedroll, rations, rope, torches and a waterskin.")
          }
          className="rounded-md border border-stone-700 px-2.5 py-1 text-xs text-stone-300 hover:bg-stone-900 disabled:cursor-not-allowed disabled:opacity-50 motion-press"
        >
          {starterMissing.length
            ? tp("Add adventurer's starter pack ({count} item the kit lacks)", "Add adventurer's starter pack ({count} items the kit lacks)", { count: starterMissing.length })
            : t("Starter pack already in the kit")}
        </button>
        <span className="text-xs text-stone-500">{t("plus search armor, weapons, and gear:")}</span>
      </div>
      {/* What stops Continue, where the items are added: the purse's line
          sat under the whole inventory and out of view (issue #111). */}
      {purse.problems.length ? (
        <ul role="alert" className="reveal mb-2 space-y-1 rounded-lg border border-amber-500/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
          {purse.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
      <ContentPicker
        kind="items"
        extraParams={GEAR_SEARCH}
        placeholder={t("Search items (e.g. longsword, chain mail, rope)")}
        onPick={(entry) => onAdd(pickedGear(entry))}
        renderMeta={(entry) => entry.rarity || entry.kind || ""}
        hide={isMagicRow}
      />
      {/* Searching only finds what you can already name. The catalog itself
          is here, by category, with what this class is proficient with on
          top and a ⓘ on every row. */}
      <CatalogBrowser
        kind="items"
        buttonLabel={t("Browse every weapon, armor and item")}
        selectedNames={equipment.map((item) => item.name)}
        onPick={(entry) => onAdd(pickedGear(entry))}
        onUnpick={onRemove}
        recommended={
          suggestions.length
            ? {
                label: t("Suggested for your class"),
                note: t("What this class is proficient with, plus the kit everyone carries."),
                entries: [
                  ...suggestions.map((entry) => ({ name: entry.name, note: suggestionNote(entry.note) })),
                  ...STARTER_PACK.map((entry) => ({ name: entry.name, note: t("kit", { context: "builder.equipment" }) })),
                ],
              }
            : undefined
        }
        sections={shelfSections}
        // The pack's price in the receipt's own notation ("0.05 gp" is "5 cp").
        metaOf={(entry) => {
          if (entry.rarity) return translateContext(locale, entry.rarity, "item.rarity");
          const cost = entry.cost ?? "";
          const copper = hasContext(locale, "currency.code") ? packCostCopper(cost) : null;
          return copper === null ? priceText(cost) : formatPrice(copper, " ", locale);
        }}
      />
      {purse.receipt ? (
        <GearReceipt receipt={purse.receipt} itemLabel={itemLabel} />
      ) : (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {equipment.map((item) => (
            <Chip
              key={item.name}
              label={item.qty > 1 ? `${itemLabel(item.name)} x${item.qty}` : itemLabel(item.name)}
              homebrew={item.slug?.startsWith("homebrew:") ?? false}
              info={
                item.slug?.startsWith("homebrew:")
                  ? undefined
                  : {
                      reference: {
                        kind: "items",
                        slug: item.slug ?? contentSlug(item.name),
                        name: item.name,
                      },
                    }
              }
              onRemove={() => onRemove(item.name)}
            />
          ))}
        </div>
      )}
      <div className="mt-3 space-y-1.5">
        {purse.wealth && !purse.wealth.rolled ? (
          <button
            type="button"
            onClick={purse.wealth.onRoll}
            disabled={purse.wealth.busy}
            aria-busy={purse.wealth.busy}
            className="flex items-center gap-2 rounded-md border border-amber-800/70 bg-amber-950/30 px-3 py-1.5 text-xs text-amber-100 hover:bg-amber-950/60 disabled:opacity-60 motion-press"
          >
            {purse.wealth.busy ? <Loader2 className="size-3.5 animate-spin" /> : <Dices className="size-3.5" />}
            {t("Roll starting wealth ({dice})", { dice: purse.wealth.dice })}
          </button>
        ) : null}
        {/* The receipt's foot carries the coin left when there is one. */}
        {purse.receipt ? null : (
          <div className="flex items-baseline gap-2">
            <Coins className="size-3.5 self-center text-amber-300/80" />
            <span className="text-xs text-stone-400">{t("Coin left after the gear")}</span>
            <span key={`${purse.gold}-${purse.copper}`} className="reveal font-mono text-sm text-amber-200">
              {formatPrice(purseCopper(purse), " ", t.locale)}
            </span>
          </div>
        )}
        <p className="text-sm text-stone-500">
          {purse.wealth?.rolled
            ? t("The server rolled {faces} on {dice}: {gold} gp. ", {
                faces: purse.wealth.rolled.faces.join(", "),
                dice: purse.wealth.dice,
                gold: purse.wealth.rolled.gold,
              })
            : ""}
          {purse.source}
        </p>
        {purse.wealth?.error ? (
          <p role="alert" className="reveal motion-shake text-sm text-red-400">
            {purse.wealth.error}
          </p>
        ) : null}
        {purse.problems.length ? (
          <p className={cn("reveal text-sm text-amber-300")}>
            {tp("One item above cannot be paid for; the Continue button waits on that.", "{count} items above cannot be paid for; the Continue button waits on that.", { count: purse.problems.length })}
          </p>
        ) : null}
      </div>
    </section>
  );
}
