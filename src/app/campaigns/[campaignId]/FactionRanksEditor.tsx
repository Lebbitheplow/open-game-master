"use client";

import { Plus, Trash2, X } from "lucide-react";
import { ContentPick } from "@/components/ui/ContentPick";
import { InfoButton } from "@/components/ui/InfoDialog";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import { DEED_KINDS, type DeedKind } from "@/lib/dm/companion-values-logic";
import {
  DEED_WORDS,
  DISCOUNT_PICKS,
  MAX_RANK_STOCK,
  MAX_RANKS,
  RANK_HOOK_MAX,
  SURCHARGE_PICKS,
  type FactionRank,
  type FactionValues,
  type RankItem,
} from "@/lib/dm/faction-ranks-logic";
import { costToCopper } from "@/lib/dm/shop-logic";
import { formatPrice } from "@/lib/srd/currency";
import { useT } from "@/lib/locale";
import { FactionRankEffect } from "./FactionRankEffect";
import { KitButton, panelField } from "./PanelKit";

// The ranks a faction's standing earns, and the deeds it judges (src/lib/dm/
// faction-ranks-logic.ts), as the Factions panel edits them in a campaign
// and in a workshop. Every reward is a pick: a step on the ladder, a price
// from a short list, goods and a gift from the catalog (the table's homebrew
// with it), a blessing or curse from what the effect engine reads. Only the
// rank's name, title and hook are the author's own words.

const STEPS = [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5];
const signed = (step: number) => `${step > 0 ? "+" : ""}${step}`;

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : `r${Date.now().toString(36)}`);

export function blankRank(at: number): FactionRank {
  return { id: newId(), at, name: "", title: "", priceShift: 0, stock: [], gift: null, hook: "", blessing: null };
}

function itemOf(entry: { name: string; srdName?: string; price?: { copper: number | null }; cost?: string }): RankItem {
  return {
    name: entry.name.slice(0, 80),
    ...(entry.srdName ? { srdName: entry.srdName } : {}),
    priceCp: entry.price?.copper ?? costToCopper(entry.cost ?? "") ?? 100,
  };
}

export function FactionRanksEditor({
  campaignId,
  ranks,
  deity,
  onChange,
}: {
  campaignId: string;
  ranks: FactionRank[];
  // A god's ranks are reached by each worshipper's favour.
  deity: boolean;
  onChange: (next: FactionRank[]) => void;
}) {
  const t = useT();
  const used = new Set(ranks.map((rank) => rank.at));
  const free = STEPS.filter((step) => !used.has(step));
  const setRank = (id: string, patch: Partial<FactionRank>) => onChange(ranks.map((rank) => (rank.id === id ? { ...rank, ...patch } : rank)));
  const ordered = [...ranks].sort((a, b) => b.at - a.at);
  return (
    <fieldset className="space-y-1.5" data-tour="faction-ranks">
      <legend className="flex items-center gap-1 text-xs font-medium text-stone-300">
        {deity ? t("Ranks of favour") : t("Ranks")}
        <InfoButton
          label={deity ? t("Ranks of favour") : t("Ranks")}
          text={
            deity
              ? t("Each worshipper's favour with this god runs from -5 to +5. A rank is reached at its step and kept above it (below it, for a step under zero). The server gives what the rank brings the moment a worshipper reaches it, and takes it back if they fall below. A gift stays given.")
              : t("The party's standing with this faction runs from -5 to +5. A rank is reached at its step and kept above it (below it, for a step under zero). The server gives what the rank brings the moment the party reaches it, and takes it back if they fall below. A gift stays given.")
          }
        />
      </legend>
      {!ranks.length ? (
        <p className="text-[11px] text-stone-500">
          {deity ? t("No ranks yet: favour moves, but earns nothing.") : t("No ranks yet: standing moves, but earns nothing beyond kinder or harder talks with members.")}
        </p>
      ) : null}
      <ul className="stagger space-y-1.5">
        {ordered.map((rank) => (
          <li key={rank.id} data-rank-row={rank.id} className={cn("reveal space-y-1.5 rounded-md border p-2", rank.at > 0 ? "border-amber-600/40" : "border-red-700/40")}>
            <div className="flex flex-wrap items-center gap-1.5">
              <Select
                size="sm"
                label={deity ? t("Reached at favour") : t("Reached at standing")}
                value={String(rank.at)}
                options={[rank.at, ...free].sort((a, b) => b - a).map((step) => ({ value: String(step), label: signed(step) }))}
                onChange={(value) => {
                  const at = Number(value);
                  // A price change keeps its sense when the rank crosses zero.
                  setRank(rank.id, { at, priceShift: Math.sign(at) === Math.sign(rank.at) ? rank.priceShift : 0 });
                }}
              />
              <input
                value={rank.name}
                onChange={(event) => setRank(rank.id, { name: event.target.value })}
                maxLength={40}
                placeholder={rank.at > 0 ? t("Sworn Blade") : t("Wanted")}
                aria-label={t("Rank name")}
                className={cn(panelField, "min-w-0 flex-1")}
              />
              <KitButton tone="iconDanger" always aria-label={t("Take out the rank {name}", { name: rank.name || signed(rank.at) })} onClick={() => onChange(ranks.filter((entry) => entry.id !== rank.id))}>
                <Trash2 className="size-3.5" />
              </KitButton>
            </div>
            {!rank.name.trim() ? <p className="live-in text-[11px] text-amber-300/90">{t("Name the rank, or it is not kept.")}</p> : null}
            <input
              value={rank.title}
              onChange={(event) => setRank(rank.id, { title: event.target.value })}
              maxLength={40}
              placeholder={t("A title they may use (optional)")}
              aria-label={t("Title")}
              className={panelField}
            />
            <div className="space-y-1">
              <p className="text-[11px] text-stone-400">{rank.at > 0 ? t("At shops kept by its members") : t("Its members charge them")}</p>
              <div data-pill-group="" role="group" aria-label={rank.at > 0 ? t("Discount at members' shops") : t("Surcharge at members' shops")} className="flex flex-wrap gap-1">
                {(rank.at > 0 ? DISCOUNT_PICKS : SURCHARGE_PICKS).map((shift) => (
                  <button
                    key={shift}
                    type="button"
                    data-on={rank.priceShift === shift ? "" : undefined}
                    aria-pressed={rank.priceShift === shift}
                    onClick={() => setRank(rank.id, { priceShift: shift })}
                    className="pk-pill pk-tap motion-press"
                  >
                    {shift === 0 ? t("Usual prices") : shift < 0 ? t("{n}% off", { n: -shift }) : shift === 100 ? t("Double") : t("{n}% more", { n: shift })}
                  </button>
                ))}
              </div>
            </div>
            {rank.at > 0 ? (
              <ItemList
                campaignId={campaignId}
                label={t("Sold only to holders of this rank")}
                items={rank.stock}
                max={MAX_RANK_STOCK}
                onChange={(stock) => setRank(rank.id, { stock })}
              />
            ) : null}
            {rank.at > 0 ? (
              <div className="space-y-1">
                <p className="text-[11px] text-stone-400">{deity ? t("A gift to the worshipper, once") : t("A gift to each character, once")}</p>
                {rank.gift ? (
                  <ItemChip item={rank.gift} onRemove={() => setRank(rank.id, { gift: null })} />
                ) : (
                  <ContentPick
                    kind="items"
                    label={t("Pick the gift from the catalog")}
                    placeholder={t("Pick a gift: a signet, a potion...")}
                    extraParams={{ campaign: campaignId }}
                    onPick={(entry) => setRank(rank.id, { gift: itemOf(entry) })}
                  />
                )}
              </div>
            ) : null}
            <textarea
              value={rank.hook}
              onChange={(event) => setRank(rank.id, { hook: event.target.value })}
              rows={2}
              maxLength={RANK_HOOK_MAX}
              placeholder={rank.at > 0 ? t("What it opens: a job, a door, a request (only you read this)") : t("What it brings down on them (only you read this)")}
              aria-label={t("What the rank opens, for the storyteller")}
              className={cn(panelField, "border-violet-900/60 focus:border-violet-500/70")}
            />
            <FactionRankEffect blessing={rank.blessing} curse={rank.at < 0} onChange={(blessing) => setRank(rank.id, { blessing })} />
          </li>
        ))}
      </ul>
      {ranks.length < MAX_RANKS && free.length ? (
        <div className="flex flex-wrap gap-1.5">
          {free.some((step) => step > 0) ? (
            <KitButton onClick={() => onChange([...ranks, blankRank(free.find((step) => step > 0)!)])}>
              <Plus className="size-3.5" /> {t("Add a rank of regard")}
            </KitButton>
          ) : null}
          {free.some((step) => step < 0) ? (
            <KitButton onClick={() => onChange([...ranks, blankRank([...free].reverse().find((step) => step < 0)!)])}>
              <Plus className="size-3.5" /> {t("Add a rank of grievance")}
            </KitButton>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
}

function ItemChip({ item, onRemove }: { item: RankItem; onRemove: () => void }) {
  const t = useT();
  return (
    <span className="reveal inline-flex items-center gap-1 rounded-full border border-stone-700 bg-stone-900/70 py-0.5 pl-2 pr-0.5 text-xs text-stone-200">
      {item.name}
      <span className="text-[10px] text-stone-500">{formatPrice(item.priceCp)}</span>
      <KitButton tone="icon" always aria-label={t("Take out {name}", { name: item.name })} onClick={onRemove}>
        <X className="size-3" />
      </KitButton>
    </span>
  );
}

function ItemList({ campaignId, label, items, max, onChange }: { campaignId: string; label: string; items: RankItem[]; max: number; onChange: (next: RankItem[]) => void }) {
  const t = useT();
  return (
    <div className="space-y-1">
      <p className="text-[11px] text-stone-400">{label}</p>
      {items.length ? (
        <div className="flex flex-wrap gap-1">
          {items.map((item) => (
            <ItemChip key={item.name} item={item} onRemove={() => onChange(items.filter((entry) => entry !== item))} />
          ))}
        </div>
      ) : null}
      {items.length < max ? (
        <ContentPick
          kind="items"
          label={t("Add goods from the catalog")}
          placeholder={t("Add from the catalog: a blade, a cloak...")}
          extraParams={{ campaign: campaignId }}
          onPick={(entry) => (items.some((item) => item.name === entry.name) ? undefined : onChange([...items, itemOf(entry)]))}
        />
      ) : null}
    </div>
  );
}

// What a faction or a god holds dear and abhors, as deeds the server already
// records: a deed of one of these kinds moves standing when the faction's
// people see it, or, for a god, when one of its worshippers does it.
export function FactionValuesField({ values, deity, onChange }: { values: FactionValues; deity: boolean; onChange: (next: FactionValues) => void }) {
  const t = useT();
  const toggle = (list: "honours" | "abhors", deed: DeedKind) => {
    const other = list === "honours" ? "abhors" : "honours";
    const has = values[list].includes(deed);
    onChange({
      ...values,
      [list]: has ? values[list].filter((entry) => entry !== deed) : [...values[list], deed],
      [other]: values[other].filter((entry) => entry !== deed),
    } as FactionValues);
  };
  return (
    <fieldset className="space-y-1.5">
      <legend className="flex items-center gap-1 text-xs font-medium text-stone-300">
        {t("What moves them")}
        <InfoButton
          label={t("What moves them")}
          text={
            deity
              ? t("A deed of a kind this god holds dear raises a worshipper's favour when that worshipper does it; one it abhors lowers it. Two steps for an atrocity. Deeds are what the storyteller records with relationship_beat.")
              : t("A deed done to or for its people always moves standing. A deed of a kind it holds dear raises standing when one of its members sees it; one it abhors lowers it. Two steps for an atrocity.")
          }
        />
      </legend>
      {(["honours", "abhors"] as const).map((list) => (
        <div key={list} className="space-y-1">
          <p className="text-[11px] text-stone-400">{list === "honours" ? t("Holds dear") : t("Abhors")}</p>
          <div role="group" aria-label={list === "honours" ? t("Deeds it holds dear") : t("Deeds it abhors")} className="flex flex-wrap gap-1">
            {DEED_KINDS.map((deed) => (
              <button
                key={deed}
                type="button"
                aria-pressed={values[list].includes(deed)}
                onClick={() => toggle(list, deed)}
                className={cn(
                  "pk-pill pk-tap motion-press transition-colors",
                  values[list].includes(deed) && (list === "honours" ? "border-amber-500/70 bg-amber-500/15 text-amber-100" : "border-red-500/70 bg-red-500/15 text-red-100"),
                )}
              >
                {t(DEED_WORDS[deed])}
              </button>
            ))}
          </div>
        </div>
      ))}
    </fieldset>
  );
}
