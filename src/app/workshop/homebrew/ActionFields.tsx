"use client";

import { Plus, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { addChip } from "@/app/workshop/kit";
import { NumberField, SelectField } from "@/app/workshop/homebrew/fields";
import { ActionStepFields, freshStep, stepTitle } from "@/app/workshop/homebrew/ActionStepFields";
import { useT } from "@/lib/locale";
import { useState } from "react";
import { ACTION_SHAPES, ACTION_TRIGGER_IDS, ACTION_TRIGGER_WHAT, type ActionStepKind } from "@/lib/srd/feature-actions";
import { checkFeatureAction } from "@/lib/srd/feature-actions-check";
import { describeAction } from "@/lib/srd/feature-action-words";
import { ACTION_PRESETS, ACTION_PRESET_IDS, presetAction, type ActionPresetId } from "@/lib/srd/feature-action-presets";

// One action of a workshop feature (src/lib/srd/feature-actions.ts): how it
// is used, what it costs, what it reaches, and what it does in order, then
// "What the table resolves", read from the block the engine plays. An action
// just added starts from a ready-made shape the author picks.

type Raw = Record<string, unknown>;
export type CostPick = { id: string; label: string };
export type ActionContext = {
  // The feature (or item) has uses (charges) an action may spend.
  canSpendUses: boolean;
  item: boolean;
  // The counters an action may spend points of.
  counters: CostPick[];
};

const STEP_KINDS: ActionStepKind[] = ["attack", "save", "damage", "condition", "move", "heal", "temp_hp", "end_condition", "summon"];
const ROLLS: ReadonlySet<string> = new Set(["attack", "save"]);

// Steps kept in the order the table resolves them: the roll first.
function ordered(steps: Raw[]): Raw[] {
  return [...steps].sort((a, b) => Number(ROLLS.has(String(b.kind))) - Number(ROLLS.has(String(a.kind))));
}

export function ActionFields({ action, put, context }: { action: Raw; put: (next: Raw) => void; context: ActionContext }) {
  const t = useT();
  const [adding, setAdding] = useState<ActionStepKind | "">("");
  const steps = Array.isArray(action.steps) ? (action.steps as Raw[]) : [];
  const set = (patch: Raw) => put({ ...action, ...patch });
  const activation = String(action.activation ?? "action");
  const cost = (action.cost ?? { kind: "none" }) as Raw;
  const range = (action.range ?? { kind: "feet", feet: 30 }) as Raw;
  const target = (action.target ?? { kind: "creature", count: 1 }) as Raw;
  const checked = checkFeatureAction({ ...action, name: String(action.name ?? "").trim() || "This action" });
  const lines = "ok" in checked ? describeAction(checked.ok, { t }) : [];
  const has = (kind: string) => steps.some((step) => step.kind === kind);
  const addable = STEP_KINDS.filter((kind) => !has(kind));
  const costOptions = [
    { value: "none", label: t("Nothing: at will") },
    ...(context.canSpendUses ? [{ value: "use", label: context.item ? t("A charge of the item") : t("One of the feature's uses") }] : []),
    ...(context.counters.length ? [{ value: "points", label: t("Points from a counter") }] : []),
    { value: "slot", label: t("A spell slot") },
  ];
  return (
    <div className="@container col-span-full space-y-2" data-action-fields>
      {!steps.length ? (
        <div className="live-in space-y-1.5" data-action-presets>
          <span className="flex items-center gap-1.5 text-[11px] text-stone-300">
            <Sparkles className="size-3.5 text-amber-300" aria-hidden /> {t("Start from a shape; every field stays yours to change.")}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {ACTION_PRESET_IDS.map((id: ActionPresetId) => (
              <button key={id} type="button" onClick={() => put({ ...presetAction(id, String(action.name ?? ""), context.canSpendUses), ...(action.id ? { id: action.id } : {}) })} className={cn(ui.btnSmall, addChip)}>
                {t(ACTION_PRESETS[id].label)}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-2 @xs:grid-cols-2 @xl:grid-cols-4">
        <SelectField
          label={t("How it is used")}
          value={activation as "action"}
          options={[
            { value: "action", label: t("An action") },
            { value: "bonus", label: t("A bonus action") },
            { value: "reaction", label: t("A reaction") },
            { value: "minute", label: t("A minute") },
            { value: "hour", label: t("An hour") },
            { value: "special", label: t("No part of the turn") },
          ]}
          onChange={(next) => set({ activation: next, ...(next === "reaction" ? { trigger: action.trigger ?? "damaged" } : { trigger: undefined }) })}
        />
        {activation === "reaction" ? (
          <SelectField
            label={t("It answers")}
            value={String(action.trigger ?? "damaged") as (typeof ACTION_TRIGGER_IDS)[number]}
            options={ACTION_TRIGGER_IDS.map((id) => ({ value: id, label: t(ACTION_TRIGGER_WHAT[id]) }))}
            onChange={(trigger) => set({ trigger })}
            hint={t("Its card comes up when this happens in a fight, as a published reaction's does.")}
          />
        ) : null}
        <SelectField
          label={t("What it costs")}
          value={String(cost.kind ?? "none") as "none"}
          options={costOptions}
          onChange={(kind) => set({ cost: kind === "points" ? { kind, resource: context.counters[0]?.id ?? "", amount: 1 } : kind === "slot" ? { kind, level: 1 } : { kind } })}
        />
        {cost.kind === "points" ? (
          <>
            <SelectField label={t("From")} value={String(cost.resource ?? "")} options={context.counters.map((pick) => ({ value: pick.id, label: pick.label }))} onChange={(resource) => set({ cost: { ...cost, resource } })} />
            <NumberField label={t("Points")} value={Number(cost.amount ?? 1)} min={1} max={20} onChange={(amount) => set({ cost: { ...cost, amount: amount === "" ? 1 : amount } })} />
          </>
        ) : null}
        {cost.kind === "slot" ? <NumberField label={t("Slot level, or higher")} value={Number(cost.level ?? 1)} min={1} max={9} onChange={(level) => set({ cost: { kind: "slot", level: level === "" ? 1 : level } })} /> : null}
        <SelectField
          label={t("Range")}
          value={String(range.kind ?? "feet") as "feet"}
          options={[
            { value: "self", label: t("Self") },
            { value: "touch", label: t("Touch") },
            { value: "feet", label: t("A distance") },
          ]}
          onChange={(kind) => set({ range: kind === "feet" ? { kind, feet: 30 } : { kind } })}
        />
        {range.kind === "feet" ? <NumberField distance label={t("Range (ft)")} value={Number(range.feet ?? 30)} min={5} max={600} step={5} onChange={(feet) => set({ range: { kind: "feet", feet: feet === "" ? 30 : feet } })} /> : null}
        <SelectField
          label={t("Target")}
          value={String(target.kind ?? "creature") as "creature"}
          options={[
            { value: "creature", label: t("Creatures it picks") },
            { value: "area", label: t("Everyone in an area") },
            { value: "self", label: t("Its user") },
            { value: "point", label: t("A point (to summon at)") },
          ]}
          onChange={(kind) => set({ target: kind === "creature" ? { kind, count: 1 } : kind === "area" ? { kind, shape: "sphere", feet: 15 } : { kind } })}
        />
        {target.kind === "creature" ? <NumberField label={t("Creatures")} value={Number(target.count ?? 1)} min={1} max={10} onChange={(count) => set({ target: { kind: "creature", count: count === "" ? 1 : count } })} /> : null}
        {target.kind === "area" ? (
          <>
            <SelectField label={t("Shape")} value={String(target.shape ?? "sphere") as (typeof ACTION_SHAPES)[number]} options={ACTION_SHAPES.map((shape) => ({ value: shape, label: t(shape) }))} onChange={(shape) => set({ target: { ...target, shape } })} />
            <NumberField distance label={t("Size in feet")} value={Number(target.feet ?? 15)} min={5} max={120} step={5} onChange={(feet) => set({ target: { ...target, feet: feet === "" ? 15 : feet } })} />
          </>
        ) : null}
      </div>
      <div className="space-y-1.5" data-action-steps>
        <span className="text-[11px] text-stone-400">{t("What it does, in the order the table resolves it")}</span>
        {steps.map((step, index) => (
          <ActionStepFields
            key={String(step.kind)}
            step={step}
            slotCost={cost.kind === "slot"}
            hasSave={has("save")}
            wielded={steps.some((entry) => entry.kind === "attack" && entry.wielded === true)}
            put={(next) => set({ steps: ordered(steps.map((entry, at) => (at === index ? next : entry))) })}
            remove={() => set({ steps: steps.filter((_, at) => at !== index) })}
          />
        ))}
        {addable.length ? (
          <div className="flex flex-wrap items-end gap-2">
            <SelectField<ActionStepKind | "">
              label={t("Add a step")}
              value={adding}
              options={[{ value: "", label: t("Choose what else it does") }, ...addable.map((kind) => ({ value: kind, label: stepTitle(kind, t) }))]}
              onChange={setAdding}
            />
            <button
              type="button"
              disabled={!adding}
              onClick={() => {
                if (!adding) return;
                set({ steps: ordered([...steps, freshStep(adding) as unknown as Raw]) });
                setAdding("");
              }}
              className={cn(ui.btnSmall, addChip)}
            >
              <Plus className="size-3" /> {t("Add the step")}
            </button>
          </div>
        ) : null}
      </div>
      <div className="rounded-lg border border-stone-800 bg-stone-950/60 p-2" data-action-preview aria-live="polite">
        <span className="font-display text-[11px] tracking-[0.1em] text-amber-300/85">{t("What the table resolves")}</span>
        {"ok" in checked ? (
          <ul className="mt-1 space-y-0.5 text-xs text-stone-200">
            {lines.map((line) => (
              <li key={line} className="live-in">
                {line}
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="live-in mt-1 text-xs text-amber-300">
            {checked.error}
          </p>
        )}
      </div>
    </div>
  );
}
