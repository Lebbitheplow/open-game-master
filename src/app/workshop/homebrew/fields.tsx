"use client";

import { useId, useState, type ReactNode, type ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { FieldLabel, OptionalStepper, chip, chipOn, chipRow } from "@/app/workshop/kit";
import { AddFromList, Suggestions, type AddOption } from "@/components/ui/AddFromList";
import { OptionGlossary } from "@/components/ui/OptionGlossary";
import type { GlossaryEntry } from "@/lib/help/terms";
import { LocalizedText } from "@/components/ui/LocalizedText";
import { useT } from "@/lib/locale";
import { displayText } from "@/lib/i18n/display";
import { workshopOptionLabel } from "@/lib/i18n/workshop-display-logic";
import { ChipList } from "@/app/workshop/plugin/fields";

// This wrapper is for closed system lists. Plugin/user options continue to
// use ChipList directly and keep their authored labels.
export function SystemChipList({ options, labelFor, ...props }: Omit<ComponentProps<typeof ChipList>, "options"> & { options: readonly string[] }) {
  const t = useT();
  const labels = new Map(options.map(value => [value, t.locale === "ru" ? workshopOptionLabel(value, t.locale) : value]));
  return <ChipList {...props} options={options.map(value => ({ value, label: labels.get(value)! }))} labelFor={labelFor ?? (value => labels.get(value) ?? value)} />;
}

// Translated rule fields are projections, never edits. On focus show the
// original syntax the parser reads; only an actual keystroke changes data.
export function CanonicalInput({ displayValue, ...props }: ComponentProps<"input"> & { displayValue?: string }) {
  const [editing, setEditing] = useState(false);
  return <input {...props} value={!editing && displayValue !== undefined ? displayValue : props.value}
    onFocus={event => { setEditing(true); props.onFocus?.(event); }}
    onBlur={event => { setEditing(false); props.onBlur?.(event); }} />;
}

export function CanonicalTextArea({ displayValue, ...props }: ComponentProps<"textarea"> & { displayValue?: string }) {
  const [editing, setEditing] = useState(false);
  return <textarea {...props} value={!editing && displayValue !== undefined ? displayValue : props.value}
    onFocus={event => { setEditing(true); props.onFocus?.(event); }}
    onBlur={event => { setEditing(false); props.onBlur?.(event); }} />;
}

// The three inputs every homebrew form is made of, labelled the same way
// the monster editor labels its own, so the two read as one workshop.

// What the options of a pick list mean, one sentence each, shown as a ⓘ
// beside the caption.
export type FieldGlossary = { title: string; entries: readonly GlossaryEntry[] };

export function Field({
  label,
  hint,
  children,
  className,
  glossary,
  plain = false,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
  glossary?: FieldGlossary;
  // A kit control (a select, a stepper) holds several buttons and names
  // itself, so it sits in a div; see below.
  plain?: boolean;
}) {
  // A div rather than a <label> when a glossary button sits in the caption or
  // a kit control is inside: a label forwards clicks on its text to the first
  // control inside, which would open the dialog from the caption and the list
  // from the ⓘ, or step a number down from its caption.
  const Wrap = glossary || plain ? "div" : "label";
  return (
    <Wrap className={cn("flex min-w-0 flex-col gap-1", className)}>
      {/* With an info button the caption is a finger's height on a phone,
          so the button's 40 px reach stays off the field below. */}
      <span className={cn("flex items-center gap-1", glossary && "pointer-coarse:min-h-10")}>
        <FieldLabel>{label}</FieldLabel>
        {glossary ? <OptionGlossary title={glossary.title} entries={glossary.entries} /> : null}
      </span>
      {children}
      {hint ? <span className="text-[11px] leading-snug text-stone-500">{hint}</span> : null}
    </Wrap>
  );
}

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  maxLength = 200,
  className,
  suggestions,
  glossary,
  displayValue,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  maxLength?: number;
  className?: string;
  // The values the field usually takes, offered as a pick list beside the
  // field (a real select, so it lists without typing in every browser; the
  // datalist only helps Chromium) while anything else can still be typed.
  suggestions?: readonly AddOption[];
  glossary?: FieldGlossary;
  displayValue?: string;
}) {
  const listId = useId();
  const t = useT();
  const choices = suggestions?.map(option => {
    const value = typeof option === "string" ? option : option.value;
    return { value, label: workshopOptionLabel(typeof option === "string" ? option : option.label, t.locale) };
  });
  return (
    <Field label={label} hint={hint} className={className} glossary={glossary}>
      <div className="flex flex-wrap items-center gap-1.5">
        <CanonicalInput
          value={value}
          aria-label={label}
          displayValue={displayValue}
          maxLength={maxLength}
          placeholder={placeholder}
          list={suggestions ? listId : undefined}
          onChange={(event) => onChange(event.target.value)}
          className={cn(ui.input, "min-w-32 flex-1")}
        />
        {choices ? <AddFromList prompt={t.locale === "ru" ? displayText(t.locale, "Pick") : "Pick"} options={choices} onPick={onChange} /> : null}
      </div>
      {choices ? <Suggestions id={listId} options={choices} /> : null}
    </Field>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  hint,
  className,
}: {
  label: string;
  value: number | "";
  onChange: (value: number | "") => void;
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  className?: string;
}) {
  return (
    <Field label={label} hint={hint} className={className} plain>
      <OptionalStepper
        label={label}
        value={value === "" ? undefined : value}
        fallback={min ?? 0}
        min={min}
        max={max}
        step={step}
        size="md"
        onChange={onChange}
      />
    </Field>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
  className,
  glossary,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  hint?: string;
  className?: string;
  glossary?: FieldGlossary;
}) {
  const t = useT();
  return (
    <Field label={label} hint={hint} className={className} glossary={glossary} plain>
      <Select<T> label={label} value={value} onChange={onChange} options={options.map((option) => ({ ...option, label: workshopOptionLabel(option.label, t.locale) }))} />
    </Field>
  );
}

export function CheckField({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
}) {
  // A label, so its words take the tap as the switch does: the switch alone
  // is 24 px tall, the row 40 (audit WA-08).
  return (
    <label className="flex min-h-10 flex-wrap items-center gap-2 text-sm text-stone-300">
      <Switch on={checked} onChange={onChange} label={label} />
      {label}
      {hint ? <span className="text-[11px] text-stone-500">{hint}</span> : null}
    </label>
  );
}

export function TextArea({
  label,
  value,
  onChange,
  placeholder,
  rows = 4,
  hint,
  maxLength = 8000,
  displayValue,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  hint?: string;
  maxLength?: number;
  displayValue?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <CanonicalTextArea
        value={value}
        aria-label={label}
        displayValue={displayValue}
        rows={rows}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className={ui.input}
      />
    </Field>
  );
}

// A word chip that toggles: weapon properties, spell classes. With `max`,
// the chips not picked rest once that many are, and a line says so; the
// entry keeps no more (src/lib/homebrew/limits.ts).
export function ToggleChips<T extends string>({
  options,
  selected,
  onChange,
  labels,
  max,
}: {
  options: ReadonlyArray<T>;
  selected: ReadonlyArray<string>;
  onChange: (next: T[]) => void;
  labels?: Partial<Record<T, string>>;
  max?: number;
}) {
  const t = useT();
  const full = max !== undefined && selected.length >= max;
  return (
    <div className={cn("stagger-pop", chipRow)}>
      {options.map((option) => {
        const on = selected.includes(option);
        return (
          <button
            key={option}
            type="button"
            aria-pressed={on}
            disabled={full && !on}
            onClick={() =>
              onChange(
                on
                  ? (selected.filter((entry) => entry !== option) as T[])
                  : ([...selected, option] as T[]),
              )
            }
            className={cn(ui.btnSmall, chip, "normal-case", on && chipOn)}
          >
            {workshopOptionLabel(labels?.[option] ?? option, t.locale)}
          </button>
        );
      })}
      {full ? (
        <p role="status" className="live-in basis-full text-[11px] text-stone-400">
          {selected.length}<LocalizedText> of </LocalizedText>{max}<LocalizedText>{" picked, the most it keeps. Untick one to pick another."}</LocalizedText></p>
      ) : null}
    </div>
  );
}
