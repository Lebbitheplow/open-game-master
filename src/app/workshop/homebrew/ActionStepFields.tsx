"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { rowIcon } from "@/app/workshop/kit";
import { CheckField, NumberField, SelectField, TextField, ToggleChips } from "@/app/workshop/homebrew/fields";
import { useLocale, useT } from "@/lib/locale";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { contentName } from "@/lib/content/names";
import { SUMMONABLE } from "@/lib/homebrew/feature-action-data";
import { ACTION_ABILITIES, ACTION_ALLY_CONDITIONS, ACTION_DAMAGE_TYPES, ACTION_ENDS, ACTION_FOE_CONDITIONS, ACTION_LIMITS, MINUTE_ROUNDS, type ActionStep, type ActionStepKind } from "@/lib/srd/feature-actions";
import { actionDiceProblem } from "@/lib/srd/feature-actions-check";

// One resolution of a workshop feature's action (src/lib/srd/
// feature-actions.ts ActionStep): every field a pick among what the engine
// runs, and the dice a pick of count, die and bonus that writes an
// expression the author may still edit by hand. The step's kind is fixed;
// changing what an action does is removing a step and adding another.

type Step = Record<string, unknown>;
type T = ReturnType<typeof useT>;

export function abilityOptions(t: T, withSpell: boolean) {
  const words = { str: t("Strength"), dex: t("Dexterity"), con: t("Constitution"), int: t("Intelligence"), wis: t("Wisdom"), cha: t("Charisma") };
  return [...ACTION_ABILITIES.map((value) => ({ value, label: words[value] })), ...(withSpell ? [{ value: "spell" as const, label: t("Spellcasting (the holder's own)") }] : [])];
}

export function stepTitle(kind: ActionStepKind, t: T): string {
  switch (kind) {
    case "attack":
      return t("An attack roll");
    case "save":
      return t("A saving throw");
    case "damage":
      return t("Damage");
    case "heal":
      return t("Healing");
    case "temp_hp":
      return t("Temporary hit points");
    case "condition":
      return t("A condition laid");
    case "end_condition":
      return t("Conditions ended");
    case "move":
      return t("A push or a pull");
    case "summon":
      return t("A creature summoned");
  }
}

const DIE_SIZES = ["4", "6", "8", "10", "12"] as const;

// A damage type's word starts its pick's label, as the other picks' do.
const upperFirst = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

// "2d6+1" as its parts, for the pickers; an expression they cannot show
// (two kinds of dice) leaves them on the first die.
function diceParts(dice: string): { count: number; die: string; plus: number } {
  const found = /^(\d+)d(\d+)(?:([+-])(\d+))?$/.exec(dice.replace(/\s+/g, ""));
  return found ? { count: Number(found[1]), die: found[2], plus: (found[3] === "-" ? -1 : 1) * Number(found[4] ?? 0) } : { count: 1, die: "6", plus: 0 };
}
const diceOf = (parts: { count: number; die: string; plus: number }) => `${parts.count}d${parts.die}${parts.plus > 0 ? `+${parts.plus}` : parts.plus < 0 ? parts.plus : ""}`;

// The dice: three pickers and the expression they write, which stays an
// ordinary field the author may type in ("2d6+1d4" is theirs to write). A
// roll the dice engine cannot make is named under it, as the save refuses it.
export function DiceField({ label, value, onChange, hint }: { label: string; value: string; onChange: (dice: string) => void; hint?: string }) {
  const t = useT();
  const parts = diceParts(value);
  const problem = value.trim() ? actionDiceProblem(value) : t("Pick the dice.");
  const set = (patch: Partial<typeof parts>) => onChange(diceOf({ ...parts, ...patch }));
  return (
    <div className="col-span-full grid grid-cols-1 gap-2 @xs:grid-cols-2 @xl:grid-cols-4" data-action-dice>
      <NumberField label={t("Dice")} value={parts.count} min={1} max={40} onChange={(count) => set({ count: count === "" ? 1 : count })} />
      <SelectField label={t("Die")} value={parts.die as (typeof DIE_SIZES)[number]} options={DIE_SIZES.map((die) => ({ value: die, label: `d${die}` }))} onChange={(die) => set({ die })} />
      <NumberField label={t("Plus")} value={parts.plus} min={-10} max={30} onChange={(plus) => set({ plus: plus === "" ? 0 : plus })} />
      <TextField label={label} value={value} onChange={(dice) => onChange(dice.replace(/\s+/g, "").toLowerCase())} maxLength={40} hint={hint} />
      {problem ? (
        <p role="status" className="live-in col-span-full text-[11px] text-amber-300">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

// The author's own workshop Bestiary, by name, for a summoning: fetched once
// a page, as the save route reads the same shelf (feature-action-data.ts
// summonsNamed). An older host or a failed fetch leaves the SRD list alone.
let ownCreatures: Promise<string[]> | null = null;
function useOwnCreatureNames(wanted: boolean): string[] {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    if (!wanted) return;
    ownCreatures ??= fetch("/api/homebrew?kind=monster")
      .then((response) => (response.ok ? response.json() : { entries: [] }))
      .then((body: { entries?: Array<{ name?: unknown }> }) => (body.entries ?? []).map((entry) => String(entry.name ?? "")).filter(Boolean))
      .catch(() => []);
    let live = true;
    void ownCreatures.then((list) => live && setNames(list));
    return () => {
      live = false;
    };
  }, [wanted]);
  return names;
}

// `wielded`: the action strikes with the weapon in hand, whose own modifier
// its damage already carries and whose dice do not grow with a slot.
type StepProps = { step: Step; put: (next: Step) => void; remove: () => void; slotCost: boolean; hasSave: boolean; wielded?: boolean };

export function ActionStepFields({ step, put, remove, slotCost, hasSave, wielded = false }: StepProps) {
  const t = useT();
  const locale = useLocale();
  const kind = String(step.kind) as ActionStepKind;
  const field = (key: string, value: unknown) => put(value === undefined || value === "" ? Object.fromEntries(Object.entries(step).filter(([name]) => name !== key)) : { ...step, [key]: value });
  const abilities = abilityOptions(t, true);
  const plainAbilities = abilityOptions(t, false);
  const addAbilityOptions = [{ value: "", label: t("Nothing") }, ...abilities];
  const perSlot = slotCost && (kind === "heal" || (kind === "damage" && !wielded));
  const conditions = kind === "condition" ? [...ACTION_FOE_CONDITIONS, ...ACTION_ALLY_CONDITIONS] : [];
  const ownCreatureNames = useOwnCreatureNames(kind === "summon");
  return (
    <div className="live-in col-span-full rounded-lg border border-stone-800/80 bg-stone-950/40 p-2" data-action-step={kind}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="font-display text-[11px] tracking-[0.08em] text-amber-200/80">{stepTitle(kind, t)}</span>
        <button type="button" aria-label={t("Remove {step}", { step: stepTitle(kind, t) })} onClick={remove} className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}>
          <X className="size-3.5" />
        </button>
      </div>
      <div className="grid grid-cols-1 gap-2 @xs:grid-cols-2 @xl:grid-cols-4">
        {kind === "attack" ? (
          <>
            <SelectField label={t("Reach")} value={step.reach === "ranged" ? "ranged" : "melee"} options={[{ value: "melee", label: t("Melee") }, { value: "ranged", label: t("Ranged") }]} onChange={(reach) => field("reach", reach)} />
            <SelectField
              label={t("Kind of attack")}
              value={step.style === "spell" ? "spell" : step.wielded === true ? "wielded" : "weapon"}
              options={[
                { value: "wielded", label: t("With the weapon in hand") },
                { value: "weapon", label: t("A weapon attack of its own (a claw, a bite)") },
                { value: "spell", label: t("A spell attack") },
              ]}
              onChange={(style) => {
                const { wielded: _wielded, ...rest } = step;
                void _wielded;
                put(style === "wielded" ? { ...rest, style: "weapon", wielded: true } : { ...rest, style });
              }}
              hint={
                step.wielded === true
                  ? t("Rolls the weapon's own attack and damage. Sneak Attack (a finesse or ranged weapon) and Divine Smite (a melee hit) ride it.")
                  : step.style === "spell"
                    ? t("A spell attack is no weapon attack: Sneak Attack and Divine Smite never ride it.")
                    : t("Rolls with the numbers below. Divine Smite rides a melee one; Sneak Attack wants a real finesse or ranged weapon.")
              }
            />
            {step.wielded !== true ? <SelectField label={t("Rolls with")} value={String(step.ability ?? "str") as (typeof abilities)[number]["value"]} options={abilities} onChange={(ability) => field("ability", ability)} /> : null}
            {step.wielded !== true && step.ability !== "spell" ? <CheckField label={t("Adds proficiency")} checked={step.proficient !== false} onChange={(on) => field("proficient", on)} /> : null}
          </>
        ) : null}
        {kind === "save" ? (
          <>
            <SelectField label={t("The target saves with")} value={String(step.ability ?? "dex") as (typeof plainAbilities)[number]["value"]} options={plainAbilities} onChange={(ability) => field("ability", ability)} />
            <SelectField
              label={t("Its DC")}
              value={step.dc && typeof step.dc === "object" && "fixed" in (step.dc as object) ? "fixed" : String((step.dc as { from?: string } | undefined)?.from ?? "con")}
              options={[...abilities.map((option) => ({ ...option, label: t("8 + proficiency + {ability}", { ability: option.label }) })), { value: "fixed", label: t("A number I pick") }]}
              onChange={(from) => field("dc", from === "fixed" ? { fixed: 13 } : { from })}
            />
            {step.dc && typeof step.dc === "object" && "fixed" in (step.dc as object) ? (
              <NumberField label={t("DC")} value={Number((step.dc as { fixed: number }).fixed)} min={1} max={ACTION_LIMITS.dcMax} onChange={(fixed) => field("dc", { fixed: fixed === "" ? 13 : fixed })} />
            ) : null}
            <SelectField label={t("On a success")} value={step.onSuccess === "none" ? "none" : "half"} options={[{ value: "half", label: t("Half the damage") }, { value: "none", label: t("Nothing happens") }]} onChange={(onSuccess) => field("onSuccess", onSuccess)} />
          </>
        ) : null}
        {kind === "damage" || kind === "heal" || kind === "temp_hp" ? (
          <DiceField label={kind === "damage" ? t("Damage dice") : kind === "heal" ? t("Healing dice") : t("Temporary hit point dice")} value={String(step.dice ?? "")} onChange={(dice) => field("dice", dice)} />
        ) : null}
        {kind === "damage" ? (
          <SelectField
            label={t("Damage type")}
            value={String(step.type ?? "fire") as (typeof ACTION_DAMAGE_TYPES)[number]}
            options={ACTION_DAMAGE_TYPES.map((type) => ({ value: type, label: upperFirst(damageTypeWord(type, locale)) }))}
            onChange={(type) => field("type", type)}
          />
        ) : null}
        {kind === "heal" || (kind === "damage" && !wielded) ? (
          <SelectField label={t("Adds the modifier of")} value={String(step.addAbility ?? "") as (typeof addAbilityOptions)[number]["value"]} options={addAbilityOptions} onChange={(ability) => field("addAbility", ability || undefined)} />
        ) : null}
        {perSlot ? <TextField label={t("More per slot level above")} value={String(step.perSlot ?? "")} onChange={(dice) => field("perSlot", dice.replace(/\s+/g, "").toLowerCase() || undefined)} placeholder="1d6" maxLength={20} hint={t("Leave empty for none.")} /> : null}
        {kind === "condition" ? (
          <>
            <SelectField
              label={t("Condition")}
              value={String(step.condition ?? conditions[0]) as (typeof conditions)[number]}
              options={conditions.map((condition) => ({ value: condition, label: (ACTION_ALLY_CONDITIONS as readonly string[]).includes(condition) ? t("{condition} (on its user or an ally)", { condition: contentName("conditions", condition, locale) }) : contentName("conditions", condition, locale) }))}
              onChange={(condition) => field("condition", condition)}
            />
            <SelectField
              label={t("For")}
              value={String(step.rounds ?? MINUTE_ROUNDS)}
              options={[
                { value: "1", label: t("A round") },
                { value: "10", label: t("A minute") },
                { value: "100", label: t("10 minutes") },
                { value: "600", label: t("An hour") },
              ]}
              onChange={(rounds) => field("rounds", Number(rounds))}
            />
            {hasSave ? <CheckField label={t("A save at the end of each of its turns ends it")} checked={step.saveEnds === true} onChange={(on) => field("saveEnds", on || undefined)} /> : null}
          </>
        ) : null}
        {kind === "end_condition" ? (
          <div className="col-span-full">
            <span className="mb-1 block text-[11px] text-stone-400">{t("It ends")}</span>
            <ToggleChips options={ACTION_ENDS} selected={Array.isArray(step.conditions) ? (step.conditions as string[]) : []} onChange={(conditions) => field("conditions", conditions)} labels={Object.fromEntries(ACTION_ENDS.map((condition) => [condition, contentName("conditions", condition, locale)]))} />
          </div>
        ) : null}
        {kind === "move" ? (
          <>
            <SelectField label={t("Moves the target")} value={step.direction === "pull" ? "pull" : "push"} options={[{ value: "push", label: t("Away from its user (a push)") }, { value: "pull", label: t("Toward its user (a pull)") }]} onChange={(direction) => field("direction", direction)} />
            <NumberField distance label={t("{name} in feet", { name: t("Distance") })} value={Number(step.feet ?? 10)} min={5} max={ACTION_LIMITS.moveFeet} step={5} onChange={(feet) => field("feet", feet === "" ? 10 : feet)} />
          </>
        ) : null}
        {kind === "summon" ? (
          <>
            <TextField label={t("Creature")} value={String(step.creature ?? "")} onChange={(creature) => field("creature", creature)} suggestions={[...ownCreatureNames, ...SUMMONABLE]} maxLength={80} hint={t("An SRD creature, or one of your own from the workshop's Bestiary. A table finds yours on its GMs' shelves.")} />
            <NumberField label={t("How many")} value={Number(step.count ?? 1)} min={1} max={ACTION_LIMITS.summonCount} onChange={(count) => field("count", count === "" ? 1 : count)} />
            <SelectField
              label={t("For")}
              value={String(step.rounds ?? 600)}
              options={[
                { value: "10", label: t("A minute") },
                { value: "100", label: t("10 minutes") },
                { value: "600", label: t("An hour") },
                { value: "14400", label: t("A day") },
              ]}
              onChange={(rounds) => field("rounds", Number(rounds))}
            />
          </>
        ) : null}
      </div>
    </div>
  );
}

// A new step of a kind, filled with what the engine runs as it stands.
export function freshStep(kind: ActionStepKind): ActionStep {
  switch (kind) {
    case "attack":
      return { kind, reach: "melee", style: "weapon", ability: "str", proficient: true };
    case "save":
      return { kind, ability: "dex", dc: { from: "con" }, onSuccess: "half" };
    case "damage":
      return { kind, dice: "1d8", type: "fire" };
    case "heal":
      return { kind, dice: "1d8" };
    case "temp_hp":
      return { kind, dice: "1d8" };
    case "condition":
      return { kind, condition: "prone", rounds: 1 };
    case "end_condition":
      return { kind, conditions: ["poisoned"] };
    case "move":
      return { kind, direction: "push", feet: 10 };
    case "summon":
      return { kind, creature: "Wolf", count: 1, rounds: 600 };
  }
}
