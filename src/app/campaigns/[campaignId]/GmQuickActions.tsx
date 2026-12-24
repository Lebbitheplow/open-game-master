"use client";

import { useId, useState } from "react";
import { Eye, EyeOff, Hand, Heart, Plus, Sword, UserMinus, Zap } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { Select } from "@/components/ui/Select";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { ADJUDICATIONS } from "@/lib/dm/invoke-catalog";
import { findAdjudication } from "@/lib/dm/catalog-types";
import { conditionOptions, DAMAGE_TYPE_OPTIONS } from "@/lib/dm/catalog-vocab";
import { describeAdjudicationResult, type ResultLine } from "@/lib/dm/catalog-result";
import { conditionCall, damageCall, healCall, readyForm, releaseForm, type ConsoleCall, type TrackerRow } from "@/lib/dm/gm-tracker-logic";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { DmActionForm } from "@/app/campaigns/[campaignId]/DmActionForm";
import type { TakeOut } from "@/app/campaigns/[campaignId]/TakeOutOfFight";

// The quick buttons under a row of the GM's fight tracker. Each sends one of
// the console's adjudications with its arguments filled in (gm-tracker-
// logic.ts), so the engine answers it as it answers the console: damage
// through temporary hit points, resistance and concentration, a condition
// the creature is immune to refused. Ready and its release open the
// console's own form here, filled in, because they need a choice only the
// GM can make (what is readied, at whom it is released).

const PILL =
  "inline-flex min-h-10 items-center gap-1.5 rounded-md border px-3 text-xs disabled:opacity-40 motion-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60";

export function GmQuickActions({
  campaignId,
  row,
  current,
  encounter,
  sheets,
  variantRules,
  onBoard,
  takeOut,
}: {
  campaignId: string;
  row: TrackerRow;
  // Whose turn it is: Ready is offered then, as the rules have it.
  current: boolean;
  encounter: PublicEncounter;
  sheets: CharacterSheet[];
  variantRules: { supplies?: boolean; popScares?: boolean; levelUp?: boolean };
  onBoard: boolean;
  // The tracker's own (TakeOutOfFight.tsx): this row goes with the creature,
  // and what follows (the offer to call the fight off) must outlive it.
  takeOut: TakeOut;
}) {
  const t = useT();
  const [amount, setAmount] = useState("");
  const [damageType, setDamageType] = useState("");
  const [condition, setCondition] = useState("");
  const [rounds, setRounds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState<ResultLine[]>([]);
  const [form, setForm] = useState<ConsoleCall | null>(null);
  // The tracker can be on screen twice (the side panel and the order
  // dialog): each field's label must name its own input.
  const amountId = useId();

  const value = Number.parseInt(amount, 10);
  const valid = Number.isInteger(value) && value > 0;
  const acts = Boolean(row.characterId || row.enemyId);

  async function post(path: string, body: unknown): Promise<unknown> {
    setBusy(true);
    setError("");
    setOutcome([]);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/dm/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; result?: unknown };
      if (!response.ok) {
        setError(data.error ?? t("The engine refused that."));
        return null;
      }
      return data;
    } catch {
      setError(t("Could not reach the table."));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function run(call: ConsoleCall | null) {
    if (!call) return;
    const data = (await post("invoke", call)) as { result?: unknown } | null;
    if (data) {
      setOutcome(describeAdjudicationResult(data.result, t));
      setAmount("");
    }
  }

  async function heal(temp: boolean) {
    const plan = healCall(row, value, temp);
    if (!plan) return;
    if ("call" in plan) {
      await run(plan.call);
      return;
    }
    const data = await post("enemy-hp", plan.fix);
    if (data) {
      setOutcome([{ text: t("{name} is at {hp} hit points.", { name: row.entry.name, hp: plan.fix.currentHp }), tone: "good" }]);
      setAmount("");
    }
  }

  async function addCondition() {
    await run(conditionCall(row, condition, true, rounds || undefined));
    setCondition("");
    setRounds(0);
  }

  const release = releaseForm(row);
  const ready = current && !row.readied ? readyForm(row) : null;
  const formEntry = form ? findAdjudication(ADJUDICATIONS, form.name) : null;

  return (
    <div className="reveal basis-full space-y-2 rounded-md border border-stone-800 bg-stone-950/70 p-2" role="group" aria-label={t("Quick actions for {name}", { name: row.entry.name })}>
      {acts ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="sr-only" htmlFor={amountId}>
            {t("Hit points for {name}", { name: row.entry.name })}
          </label>
          <input
            id={amountId}
            inputMode="numeric"
            pattern="[0-9]*"
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
            onKeyDown={(event) => {
              if (event.key === "Enter" && valid && !busy) {
                event.preventDefault();
                void run(damageCall(row, value, damageType || undefined));
              }
            }}
            placeholder={t("HP")}
            className="min-h-10 w-16 rounded-md border border-stone-700 bg-stone-950 px-2 text-center font-mono text-sm text-stone-100 placeholder:text-stone-600 motion-input"
          />
          <button type="button" disabled={busy || !valid} onClick={() => void run(damageCall(row, value, damageType || undefined))} className={cn(PILL, "border-red-800 bg-red-950/50 text-red-100")}>
            <Sword className="size-3.5" />
            {t("Damage")}
          </button>
          <button
            type="button"
            disabled={busy || !valid || (!row.characterId && !row.hp)}
            onClick={() => void heal(false)}
            className={cn(PILL, "border-emerald-800 bg-emerald-950/40 text-emerald-100")}
          >
            <Heart className="size-3.5" />
            {t("Heal")}
          </button>
          {row.characterId ? (
            <button type="button" disabled={busy || !valid} onClick={() => void heal(true)} className={cn(PILL, "border-sky-800 bg-sky-950/40 text-sky-100")} title={t("Temporary hit points: they do not stack, the larger stays")}>
              <Zap className="size-3.5" />
              {t("Temp HP")}
            </button>
          ) : null}
          <Select
            size="sm"
            className="w-auto min-w-[8rem] flex-1"
            label={t("Damage type")}
            placeholder={t("Any type")}
            value={damageType}
            onChange={setDamageType}
            options={[{ value: "", label: t("Any type") }, ...DAMAGE_TYPE_OPTIONS.map((option) => ({ value: option.value, label: t(option.label) }))]}
          />
        </div>
      ) : (
        <p className="text-[11px] text-stone-500">{t("A slot of your own has no stat block: run it from the console's forms, or narrate it.")}</p>
      )}
      {acts ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <Select
            size="sm"
            className="w-auto min-w-[9rem] flex-1"
            label={t("Condition to add")}
            placeholder={t("Add a condition")}
            value={condition}
            onChange={setCondition}
            options={conditionOptions(variantRules.levelUp).map((option) => ({ value: option.value, label: t(option.label) }))}
          />
          {condition ? (
            <NumberStepper value={rounds} min={0} max={100} onChange={setRounds} label={t("Rounds (0 until cleared)")} size="sm" suffix={t("rd")} />
          ) : null}
          <button type="button" disabled={busy || !condition} onClick={() => void addCondition()} className={cn(PILL, "border-amber-800 bg-amber-950/40 text-amber-100")}>
            <Plus className="size-3.5" />
            {t("Add")}
          </button>
        </div>
      ) : null}
      {ready || release || (onBoard && row.entry.kind !== "pc") || (row.enemyId && takeOut.offered) ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {ready ? (
            <button type="button" aria-expanded={form?.name === ready.name} onClick={() => setForm((open) => (open ? null : ready))} className={cn(PILL, "border-sky-800 bg-sky-950/40 text-sky-100")}>
              <Hand className="size-3.5" />
              {t("Ready an action")}
            </button>
          ) : null}
          {release && "board" in release ? (
            <p className="text-[11px] text-sky-200/80">{t("Their readied move: walk their figure on the board when the trigger comes. It takes their reaction.")}</p>
          ) : release ? (
            <button type="button" aria-expanded={form?.name === release.name} onClick={() => setForm((open) => (open ? null : release))} className={cn(PILL, "border-sky-700 bg-sky-900/50 text-sky-50")}>
              <Hand className="size-3.5" />
              {t("Trigger: release it")}
            </button>
          ) : null}
          {onBoard && row.entry.kind !== "pc" ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void post("board", { do: "visibility", refId: row.entry.id, hidden: !row.entry.hidden }).then((data) => data && setOutcome([{ text: row.entry.hidden ? t("{name} is revealed to the table.", { name: row.entry.name }) : t("{name} is hidden from the table.", { name: row.entry.name }), tone: "info" }]))}
              className={cn(PILL, row.entry.hidden ? "border-amber-700 bg-amber-950/40 text-amber-100" : "border-stone-700 text-stone-300 hover:text-stone-100")}
            >
              {row.entry.hidden ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
              {row.entry.hidden ? t("Reveal to the table") : t("Hide from the table")}
            </button>
          ) : null}
          {row.enemyId && takeOut.offered ? (
            <button
              type="button"
              data-take-out={row.enemyId}
              disabled={busy || takeOut.busy}
              onClick={() => void takeOut.takeOut({ id: row.enemyId!, name: row.entry.name })}
              title={t("For a creature that should not be in this fight: off the board and out of the order, with no XP and no mark on its record")}
              className={cn(PILL, "border-stone-700 text-stone-300 hover:border-ember-500/60 hover:text-stone-100")}
            >
              <UserMinus className="size-3.5" />
              {t("Take out of the fight")}
            </button>
          ) : null}
        </div>
      ) : null}
      {form && formEntry ? (
        <div className="reveal">
          <DmActionForm
            key={`${form.name}-${row.key}`}
            campaignId={campaignId}
            entry={formEntry}
            sheets={sheets}
            encounter={encounter}
            initialArgs={form.args}
            variantRules={variantRules}
          />
        </div>
      ) : null}
      {outcome.length ? (
        <ul className="reveal stagger space-y-0.5 text-xs" aria-live="polite">
          {outcome.map((line, index) => (
            <li key={`${index}-${line.text}`} className={line.tone === "bad" ? "text-ember-300" : line.tone === "good" ? "text-emerald-300" : "text-stone-200"}>
              {line.text}
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p role="alert" className="motion-shake text-[11px] text-red-400">{error}</p> : null}
    </div>
  );
}
