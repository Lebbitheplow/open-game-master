"use client";

import { useState } from "react";
import { Crown, EyeOff, Flag, Package, Plus, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { SectionHead } from "@/components/ui/SectionHead";
import { Field, OptionalStepper, addChip, chip, chipOn, rowIcon } from "@/app/workshop/kit";
import {
  EXTRAS_LIMITS,
  expandRoster,
  parseRoster,
  type TemplateExtras,
} from "@/lib/dm/encounter-template-logic";
import { TerrainCanvas } from "@/app/campaigns/[campaignId]/TerrainCanvas";
import type { MapOption } from "@/app/workshop/encounters/types";
import { RefPicker } from "@/app/workshop/tables/RefPicker";
import { DictateField } from "@/components/DictateField";
import { appendDictation } from "@/lib/dictation";
import { useT } from "@/lib/locale";
import { EncounterEvents } from "@/app/workshop/encounters/EncounterEvents";
import { groundMapOf } from "@/app/workshop/encounters/EncounterGround";
import { LeadWaysFields } from "@/app/workshop/LeadWaysFields";
import { saysLeadWays } from "@/lib/dm/lead-ways-logic";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { CarriedItems } from "@/app/workshop/encounters/CarriedItems";
import type { PlacedItem } from "@/lib/dm/placed-items-logic";

// The rest of a prepared fight (docs/workshop-parity-audit.md phase 13):
// where each enemy starts on the linked map, where the party comes in, who
// is hidden when it opens, which goblin is called Snik with three hit
// points, what the fight is worth, and what happens when. Everything here
// is indexed by slot into the expanded roster, so retyping the roster in
// the same order keeps the plan.

const field = ui.input;

export function EncounterExtras({
  campaignId,
  roster,
  map,
  value,
  onChange,
}: {
  campaignId: string;
  // The roster as typed; expanded here so the slots follow the text.
  roster: string;
  map: MapOption | null;
  value: TemplateExtras;
  onChange: (next: TemplateExtras) => void;
}) {
  const slots = expandRoster(parseRoster(roster));
  const t = useT();
  // Which slot the next tap on the map places; -1 is the party's entry.
  const [placing, setPlacing] = useState<number | null>(null);
  const set = (patch: Partial<TemplateExtras>) => onChange({ ...value, ...patch });
  const canPlace = Boolean(map?.terrain && map.width && map.height);
  // An older host drops the answers unread, so the pickers wait for one
  // that keeps them.
  const offersLeadWays = hostOffers(useCapabilities(), "leadWays");
  // What a creature carries (issue 1500, magic items on enemies): the same
  // wait, and the one creature whose picker is open.
  const offersItems = hostOffers(useCapabilities(), "enemyItems");
  const [carrying, setCarrying] = useState<number | null>(null);

  const overrideFor = (slot: number) => value.overrides.find((entry) => entry.slot === slot);
  const setOverride = (slot: number, patch: { name?: string; hp?: number; items?: PlacedItem[] }) => {
    const rest = value.overrides.filter((entry) => entry.slot !== slot);
    const merged = { ...(overrideFor(slot) ?? { slot }), ...patch };
    if (!merged.items?.length) {
      delete merged.items;
    }
    const keep = (merged.name && merged.name.trim()) || (merged.hp && merged.hp > 0) || merged.items;
    set({ overrides: keep ? [...rest, merged] : rest });
  };

  function place(x: number, y: number) {
    if (placing === null) {
      return;
    }
    if (placing === -1) {
      set({ entry: value.entry && value.entry.x === x && value.entry.y === y ? null : { x, y } });
      return;
    }
    const rest = value.placements.filter((entry) => entry.slot !== placing);
    const existing = value.placements.find((entry) => entry.slot === placing);
    set({
      placements:
        existing && existing.x === x && existing.y === y ? rest : [...rest, { slot: placing, x, y }],
    });
  }

  // The plan drawn on the map as labels, and the entry as a prop, so no
  // new drawing code is needed to see it.
  const labels = value.placements
    .map((placement) => {
      const slot = slots.find((entry) => entry.slot === placement.slot);
      return slot
        ? { x: placement.x, y: placement.y, text: slot.label, dmOnly: value.hidden.includes(slot.slot) }
        : null;
    })
    .filter((label): label is NonNullable<typeof label> => label !== null);
  const props = value.entry ? [{ x: value.entry.x, y: value.entry.y, name: t("Party enters"), kind: "npc" as const }] : [];

  return (
    <div className="panel space-y-3 rounded-xl p-3">
      <SectionHead title={t("The plan")} glyph="tab-battle" className="mb-0" />

      {slots.length ? (
        <ul className="stagger space-y-1">
          {slots.map((slot) => {
            const override = overrideFor(slot.slot);
            const placed = value.placements.find((entry) => entry.slot === slot.slot);
            const hidden = value.hidden.includes(slot.slot);
            const leads = value.leader?.slot === slot.slot;
            return (
              <li key={slot.slot} className="flex flex-wrap items-center gap-1.5 text-xs">
                <button
                  type="button"
                  disabled={!canPlace}
                  aria-pressed={placing === slot.slot}
                  title={canPlace ? t("Then tap the map where it starts") : t("Link a prepared map to place it")}
                  onClick={() => setPlacing(placing === slot.slot ? null : slot.slot)}
                  className={cn(ui.btnSmall, chip, "min-w-28 text-left", placing === slot.slot && chipOn)}
                >
                  {slot.label}
                  {placed ? <span className="ml-1 text-stone-500">({placed.x},{placed.y})</span> : null}
                </button>
                <input
                  value={override?.name ?? ""}
                  placeholder={t("name")}
                  maxLength={EXTRAS_LIMITS.name}
                  aria-label={t("{label} name", { label: slot.label })}
                  onChange={(event) => setOverride(slot.slot, { name: event.target.value })}
                  className={cn(field, "w-32 py-1.5")}
                />
                <OptionalStepper
                  value={override?.hp}
                  fallback={1}
                  min={1}
                  max={EXTRAS_LIMITS.hp}
                  suffix={t("hp")}
                  label={t("{label} hit points", { label: slot.label })}
                  onChange={(next) => setOverride(slot.slot, { hp: next === "" ? undefined : next })}
                />
                <button
                  type="button"
                  aria-pressed={hidden}
                  title={t("Hidden when the fight opens")}
                  onClick={() =>
                    set({ hidden: hidden ? value.hidden.filter((entry) => entry !== slot.slot) : [...value.hidden, slot.slot] })
                  }
                  className={cn(ui.btnSmall, addChip, hidden && "border-violet-700 bg-violet-950/40 text-violet-200")}
                >
                  <EyeOff className="size-3" /> {hidden ? t("Hidden", { context: "workshop.encounters.hidden" }) : t("Seen")}
                </button>
                {/* Who leads the side (issue 1501): one creature, or nobody
                    picked, and then the strongest leads as in any fight.
                    One creature alone leads nobody, so it has no button. */}
                {slots.length > 1 ? (
                  <button
                    type="button"
                    aria-pressed={leads}
                    data-leader-slot={slot.slot}
                    title={t("The others look to it: they may break when it falls, and it can rally them. With none picked, the strongest leads.")}
                    onClick={() => set({ leader: leads ? null : { slot: slot.slot } })}
                    className={cn(ui.btnSmall, addChip, leads && "border-amber-600 bg-amber-950/40 text-amber-200")}
                  >
                    <Crown className="size-3" /> {t("Leader")}
                  </button>
                ) : null}
                {/* What it carries (issue 1500): the button opens the
                    catalog for this one creature; what was picked stays on
                    show under its line. */}
                {offersItems ? (
                  <button
                    type="button"
                    aria-expanded={carrying === slot.slot}
                    data-carries-slot={slot.slot}
                    title={t("Place a magic item on it: a weapon, a healing potion, or something the party finds when it falls")}
                    onClick={() => setCarrying(carrying === slot.slot ? null : slot.slot)}
                    className={cn(ui.btnSmall, addChip, override?.items?.length && "border-amber-600 bg-amber-950/40 text-amber-200")}
                  >
                    <Package className="size-3" /> {t("Carries", { context: "workshop.encounters.carries" })}
                  </button>
                ) : null}
                {offersItems ? (
                  <CarriedItems
                    campaignId={campaignId}
                    label={override?.name || slot.label}
                    items={override?.items ?? []}
                    picking={carrying === slot.slot}
                    onChange={(items) => setOverride(slot.slot, { items })}
                  />
                ) : null}
              </li>
            );
          })}
          <li className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              disabled={!canPlace}
              aria-pressed={placing === -1}
              onClick={() => setPlacing(placing === -1 ? null : -1)}
              className={cn(ui.btnSmall, addChip, placing === -1 && chipOn)}
            >
              <Flag className="size-3" /> {t("Where the party comes in")}
              {value.entry ? <span className="text-stone-500">({value.entry.x},{value.entry.y})</span> : null}
            </button>
          </li>
        </ul>
      ) : (
        <p className="text-[11px] text-stone-500">{t("Write the roster above and each creature gets a line here.")}</p>
      )}

      {canPlace && map?.terrain && map.width && map.height ? (
        <>
          <TerrainCanvas
            terrain={map.terrain}
            width={map.width}
            height={map.height}
            labels={labels}
            props={props}
            tool={placing === null ? null : { kind: "label" }}
            zoomable
            onLabel={place}
          />
          <p className="text-[11px] text-stone-500">
            {placing === null
              ? t("Pick a creature above, then tap where it starts. The party goes where the flag says.")
              : t("Tap the tile. Tap the same tile again to clear it.")}
          </p>
        </>
      ) : (
        <p className="text-[11px] text-stone-500">
          {t("Link a prepared map above to place each creature on it. Without one the generator seats them.")}
        </p>
      )}

      {/* How the side is led (issue 1500): one creature alone leads nobody,
          so a roster of one has nothing to say. */}
      {offersLeadWays && slots.length > 1 ? (
        <LeadWaysFields
          of="fight"
          value={value.leadWays}
          onChange={(next) => onChange({ ...value, leadWays: saysLeadWays(next) ? next : undefined })}
        />
      ) : null}

      <SectionHead title={t("What the fight is worth")} glyph="coin-purse" className="mb-0" />
      <Field as="label" label={t("Rewards")}>
        <DictateField label={t("Rewards")} onTranscript={(text) => set({ rewards: appendDictation(value.rewards, text, EXTRAS_LIMITS.rewards) })}>
          <textarea
            value={value.rewards}
            maxLength={EXTRAS_LIMITS.rewards}
            rows={2}
            placeholder={t("120 gp in a locked chest, the captain's signet ring, roll once on Marsh treasure.")}
            onChange={(event) => set({ rewards: event.target.value })}
            className={field}
          />
        </DictateField>
      </Field>
      {/* Pick the loot rather than spell it: a roll on one of this world's
          tables or an item from the catalogue lands as a line the deploy
          step resolves, the same @table: and @item: rows the tables use. */}
      <RefPicker
        campaignId={campaignId}
        editingId=""
        onInsert={(line) =>
          set({
            rewards: value.rewards.trim() ? `${value.rewards.replace(/\s+$/, "")}\n${line}` : line,
          })
        }
      />

      <div className="space-y-1.5 text-sm">
        <SectionHead title={t("What happens when")} glyph="tab-timeline" className="mb-1" />
        {value.phases.map((phase, index) => (
          <div key={index} className="flex items-center gap-1.5">
            <input
              value={phase}
              maxLength={EXTRAS_LIMITS.phaseText}
              placeholder={t("When the shaman drops, the wolves flee.")}
              aria-label={t("Phase {index}", { index: index + 1 })}
              onChange={(event) =>
                set({ phases: value.phases.map((line, at) => (at === index ? event.target.value : line)) })
              }
              className={cn(field, "flex-1")}
            />
            <button
              type="button"
              aria-label={t("Remove phase")}
              onClick={() => set({ phases: value.phases.filter((_, at) => at !== index) })}
              className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        {value.phases.length < EXTRAS_LIMITS.phases ? (
          <button
            type="button"
            onClick={() => set({ phases: [...value.phases, ""] })}
            className={cn(ui.btnSmall, addChip)}
          >
            <Plus className="size-3" /> {t("Add a phase")}
          </button>
        ) : null}
        <p className="text-[11px] text-stone-500">
          {t("Rewards and phases land as a note only you can read when the fight is deployed.")}
        </p>
      </div>

      <EncounterEvents
        campaignId={campaignId}
        slots={slots}
        hasEntry={Boolean(value.entry)}
        map={groundMapOf(map)}
        value={value.events ?? []}
        onChange={(events) => set({ events })}
      />
    </div>
  );
}
