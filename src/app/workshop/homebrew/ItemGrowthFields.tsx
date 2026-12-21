"use client";

import { Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useT, useTp } from "@/lib/locale";
import { RARITIES } from "@/lib/homebrew/gear";
import { CREATURE_SIZES, CREATURE_TYPES, GROWTH_EVENTS, GROWTH_LIMITS, type GrowthEvent } from "@/lib/homebrew/item-growth";
import { CRAFT_LIMITS } from "@/lib/homebrew/craft-cost";
import { ENHANCE_LIMITS } from "@/lib/homebrew/enhancement-data";
import { KNOWN_TOOLS } from "@/lib/srd/tool-choices";
import { MAGIC_LOOKS } from "@/lib/inventory-art-logic";
import type { MagicItemEffect } from "@/lib/srd/magic-items";
import { NumberField, SelectField, TextArea, TextField } from "@/app/workshop/homebrew/fields";
import { MechGroup, clean, num, sub, type Mech } from "@/app/workshop/homebrew/MechGroup";
import { ItemEffectsBlock } from "@/app/workshop/homebrew/EffectListFields";
import { WeaponRidersBlock } from "@/app/workshop/homebrew/ItemMagicFields";
import { FeatureActionsFields } from "@/app/workshop/homebrew/FeatureActionsFields";
import type { Data } from "@/app/workshop/homebrew/draft";

// A workshop magic item that grows (src/lib/homebrew/item-growth.ts): what
// its counter is called, what feeds it, and the stages it reaches, each
// built from the blocks the item itself is (effects, weapon magic, charges,
// actions) with the new form it may take. And what making it by downtime
// asks (its recipe), and how many enhancements it holds. Every pick lands in
// the entry's ordinary fields.

const optional = (value: number | "") => (value === "" || value === 0 ? undefined : value);

const COUNTER_WORDS = ["souls", "essence", "victories", "blood", "memories", "embers"];

function feedLabel(t: ReturnType<typeof useT>, on: GrowthEvent): string {
  return ({ slay: t("A creature its wielder slays"), charge: t("Each charge spent"), rest: t("A long rest while attuned"), level: t("Each level its holder gains") } as Record<GrowthEvent, string>)[on];
}

function FeedRows({ feeds, onChange }: { feeds: Mech[]; onChange: (next: Mech[]) => void }) {
  const t = useT();
  const put = (index: number, patch: Mech) => onChange(feeds.map((feed, at) => (at === index ? { ...feed, ...patch } : feed)));
  const free = GROWTH_EVENTS.filter((on) => on === "slay" || !feeds.some((feed) => feed.on === on));
  return (
    <div className="col-span-2 space-y-2 sm:col-span-4">
      <p className="text-[11px] text-stone-500">{t("What adds to it. The GM can always add more by hand from the character's sheet.")}</p>
      <ul className="stagger-up space-y-2">
        {feeds.map((feed, index) => (
          <li key={index} className="reveal grid grid-cols-2 items-end gap-2 rounded-md border border-stone-800 p-2 sm:grid-cols-4">
            <SelectField
              label={t("It grows from")}
              value={String(feed.on ?? "slay") as GrowthEvent}
              options={GROWTH_EVENTS.map((on) => ({ value: on, label: feedLabel(t, on) }))}
              onChange={(on) => put(index, { on, creatureType: undefined, minSize: undefined })}
              className="col-span-2"
            />
            <NumberField label={t("Adds")} value={num(feed.amount, 1)} min={1} max={GROWTH_LIMITS.amountMax} onChange={(amount) => put(index, { amount: amount === "" ? 1 : amount })} />
            <button type="button" onClick={() => onChange(feeds.filter((_, at) => at !== index))} className={cn(ui.btnSmall, "justify-self-start pointer-coarse:min-h-10")} aria-label={t("Remove this way it grows")}>
              <Trash2 className="size-3.5" aria-hidden="true" />
            </button>
            {feed.on === "slay" ? (
              <>
                <SelectField
                  label={t("Only creatures of type")}
                  value={String(feed.creatureType ?? "")}
                  options={[{ value: "", label: t("any type") }, ...CREATURE_TYPES.map((value) => ({ value, label: value }))]}
                  onChange={(creatureType) => put(index, { creatureType: creatureType || undefined })}
                  className="col-span-2"
                />
                <SelectField
                  label={t("Of this size or larger")}
                  value={String(feed.minSize ?? "")}
                  options={[{ value: "", label: t("any size") }, ...CREATURE_SIZES.map((value) => ({ value, label: value }))]}
                  onChange={(minSize) => put(index, { minSize: minSize || undefined })}
                  className="col-span-2"
                />
              </>
            ) : null}
          </li>
        ))}
      </ul>
      {feeds.length < GROWTH_LIMITS.feedsMax && free.length ? (
        <button type="button" onClick={() => onChange([...feeds, { on: free[0], amount: 1 }])} className={cn(ui.btnSmall, "pointer-coarse:min-h-10")}>
          <Plus className="size-3.5" aria-hidden="true" /> {t("Add a way it grows")}
        </button>
      ) : null}
    </div>
  );
}

function StageCard({ stage, index, weapon, onChange, onRemove }: { stage: Mech; index: number; weapon: boolean; onChange: (patch: Mech) => void; onRemove: () => void }) {
  const t = useT();
  const effects = Array.isArray(stage.effects) ? (stage.effects as MagicItemEffect[]) : [];
  return (
    <li className="reveal space-y-2 rounded-lg border border-amber-900/40 bg-stone-950/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-display text-[11px] tracking-[0.1em] text-amber-300/85">{t("Stage {n}", { n: index + 1 })}</p>
        <button type="button" onClick={onRemove} className={cn(ui.btnSmall, "pointer-coarse:min-h-10")} aria-label={t("Remove stage {n}", { n: index + 1 })}>
          <Trash2 className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <NumberField label={t("Reached at")} value={num(stage.at, 1)} min={1} max={GROWTH_LIMITS.atMax} onChange={(at) => onChange({ at: at === "" ? 1 : at })} hint={t("The count that wakes it.")} />
        <TextField label={t("Its new name")} value={String(stage.name ?? "")} onChange={(name) => onChange({ name: name || undefined })} maxLength={80} placeholder={t("Keeps its name")} className="col-span-1 sm:col-span-2" />
        <SelectField label={t("Its rarity")} value={String(stage.rarity ?? "")} options={[{ value: "", label: t("unchanged") }, ...RARITIES.map((value) => ({ value, label: value }))]} onChange={(rarity) => onChange({ rarity: rarity || undefined })} />
        <SelectField
          label={t("It looks like")}
          value={String(stage.looks ?? "")}
          options={[{ value: "", label: t("unchanged") }, ...MAGIC_LOOKS.map((value) => ({ value, label: value.replace(/^magic-/, "") }))]}
          onChange={(looks) => onChange({ looks: looks || undefined })}
          hint={t("The picture on the sheet and in the Hand.")}
        />
        <NumberField label={t("Charges it holds")} value={num(stage.charges)} min={0} max={GROWTH_LIMITS.chargesMax} onChange={(charges) => onChange({ charges: optional(charges) })} hint={t("Empty: as before.")} />
        <div className="col-span-2 sm:col-span-4">
          <TextArea label={t("What changes, in words")} value={String(stage.desc ?? "")} onChange={(desc) => onChange({ desc: desc || undefined })} rows={2} maxLength={GROWTH_LIMITS.descMax} hint={t("Its first sentence is the line the table sees when it grows.")} />
        </div>
      </div>
      <ItemEffectsBlock effects={effects} onChange={(next) => onChange({ effects: next.length ? next : undefined })} />
      {weapon ? <WeaponRidersBlock data={stage as Data} set={(patch) => onChange(patch)} /> : null}
      <FeatureActionsFields value={stage.actions} item canSpendUses={num(stage.charges) > 0} onChange={(actions) => onChange({ actions })} />
    </li>
  );
}

export function GrowthBlock({ data, set }: { data: Data; set: (patch: Data) => void }) {
  const t = useT();
  const tp = useTp();
  const growth = sub(data.growth);
  const stages = Array.isArray(growth.stages) ? (growth.stages as Mech[]) : [];
  const feeds = Array.isArray(growth.feeds) ? (growth.feeds as Mech[]) : [];
  const put = (patch: Mech) => set({ growth: clean({ ...growth, ...patch }) });
  const putStage = (index: number, patch: Mech) => put({ stages: stages.map((stage, at) => (at === index ? clean({ ...stage, ...patch }) ?? { at: 1 } : stage)) });
  const summary = stages.length
    ? tp("{counter}: {count} stage", "{counter}: {count} stages", { counter: String(growth.counter || t("a counter")), count: stages.length })
    : t("it does not grow");
  return (
    <MechGroup title={t("It grows")} summary={summary} open={stages.length > 0}>
      <TextField
        label={t("What it counts")}
        value={String(growth.counter ?? "")}
        onChange={(counter) => put({ counter: counter || undefined })}
        maxLength={GROWTH_LIMITS.counterMax}
        placeholder="souls"
        suggestions={COUNTER_WORDS}
        hint={t("Your word for it: souls, essence, victories.")}
        className="col-span-2"
      />
      <FeedRows feeds={feeds} onChange={(next) => put({ feeds: next.length ? next : undefined })} />
      <ol className="stagger-up col-span-2 space-y-2 sm:col-span-4">
        {stages.map((stage, index) => (
          <StageCard
            key={index}
            stage={stage}
            index={index}
            weapon={Boolean(data.weapon)}
            onChange={(patch) => putStage(index, patch)}
            onRemove={() => put({ stages: stages.filter((_, at) => at !== index) })}
          />
        ))}
      </ol>
      {stages.length < GROWTH_LIMITS.stagesMax ? (
        <button
          type="button"
          onClick={() => put({ counter: growth.counter || "souls", feeds: feeds.length ? feeds : [{ on: "slay", amount: 1 }], stages: [...stages, { at: Math.max(1, ...stages.map((stage) => num(stage.at) * 2), 5) }] })}
          className={cn(ui.btnSmall, "col-span-2 justify-self-start pointer-coarse:min-h-10")}
        >
          <Plus className="size-3.5" aria-hidden="true" /> {stages.length ? t("Add a stage") : t("Make it grow")}
        </button>
      ) : null}
    </MechGroup>
  );
}

// What making something by downtime asks: a recipe on an item, an
// enhancement's cost. One shape, read by src/lib/dm/recipe-craft.ts.
export function CraftCostFields({ value, onChange, title, empty }: { value: unknown; onChange: (next: Mech | undefined) => void; title: string; empty: string }) {
  const t = useT();
  const cost = sub(value);
  const put = (patch: Mech) => onChange(clean({ ...cost, ...patch }));
  const summary = [num(cost.gp) ? `${num(cost.gp)} gp` : "", num(cost.days) ? t("{n} days", { n: num(cost.days) }) : "", String(cost.tool ?? "")].filter(Boolean).join(", ");
  return (
    <MechGroup title={title} summary={summary || empty} open={Object.keys(cost).length > 0}>
      <NumberField label={t("Coin (gp)")} value={num(cost.gp)} min={0} max={CRAFT_LIMITS.gpMax} onChange={(gp) => put({ gp: optional(gp) })} hint={t("Paid when the work starts.")} />
      <NumberField label={t("Days of work")} value={num(cost.days)} min={0} max={CRAFT_LIMITS.daysMax} onChange={(days) => put({ days: optional(days) })} hint={t("Each helper adds a day a day.")} />
      <SelectField
        label={t("Made with")}
        value={String(cost.tool ?? "")}
        options={[{ value: "", label: t("no tools needed") }, ...KNOWN_TOOLS.map((value) => ({ value, label: value }))]}
        onChange={(tool) => put({ tool: tool || undefined })}
        hint={t("Every crafter must be proficient with them.")}
      />
      <NumberField label={t("From level")} value={num(cost.minLevel)} min={0} max={20} onChange={(minLevel) => put({ minLevel: optional(minLevel) })} />
      <TextField label={t("Materials")} value={String(cost.materials ?? "")} onChange={(materials) => put({ materials: materials || undefined })} maxLength={CRAFT_LIMITS.materialsMax} placeholder={t("a drake's heartstone")} className="col-span-2 sm:col-span-4" />
    </MechGroup>
  );
}

export function EnhanceSlotsField({ data, set }: { data: Data; set: (patch: Data) => void }) {
  const t = useT();
  return (
    <div className="max-w-xs">
      <NumberField
        label={t("Enhancements it holds")}
        value={typeof data.enhanceSlots === "number" ? data.enhanceSlots : ENHANCE_LIMITS.slotsDefault}
        min={0}
        max={ENHANCE_LIMITS.slotsMax}
        onChange={(slots) => set({ enhanceSlots: slots === "" || slots === ENHANCE_LIMITS.slotsDefault ? undefined : slots })}
        hint={t("Runes, enchantments and the like laid on it later. Every item holds one.")}
      />
    </div>
  );
}
