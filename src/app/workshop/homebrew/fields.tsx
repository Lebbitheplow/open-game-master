"use client";

import { hasContext } from "@/lib/i18n/translate";
import { isWorkshopClassId } from "@/lib/homebrew/class-data";
import { useContext, useId, useState, type ComponentProps, type FocusEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useT } from "@/lib/locale";
import { PublishedReading } from "@/components/usePublishedReading";
import { readingField } from "@/lib/content/published-reading-logic";
import { workshopOptionLabel } from "@/lib/workshop/option-labels";
import { skillLabel, SRD_SKILLS } from "@/lib/srd/skill-labels";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { FieldLabel, OptionalStepper, chip, chipOn, chipRow } from "@/app/workshop/kit";
import { AddFromList, Suggestions, type AddOption } from "@/components/ui/AddFromList";
import { OptionGlossary } from "@/components/ui/OptionGlossary";
import type { GlossaryEntry } from "@/lib/help/terms";

// The three inputs every homebrew form is made of, labelled the same way
// the monster editor labels its own, so the two read as one workshop.

// What the options of a pick list mean, one sentence each, shown as a ⓘ
// beside the caption.
export type FieldGlossary = { title: string; entries: readonly GlossaryEntry[] };

// An unchanged source field shows its translation at rest, and exposes
// its canonical parser input on focus. Merely focusing never calls onChange.
type ReadingPath = string | string[];
function useFieldReading(value: string, path?: ReadingPath) {
  const reading = useContext(PublishedReading);
  const [focused, setFocused] = useState(false);
  const shown = !focused && path ? readingField(reading, path, value) : value;
  // Commit the canonical edit value before the browser selects/pastes text.
  // Otherwise the selection can refer to the shorter translated read value.
  const onFocus = (event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const node = event.currentTarget;
    const selectedAll = node.selectionStart === 0 && node.selectionEnd === node.value.length;
    const changedReading = node.value !== value;
    flushSync(() => setFocused(true));
    if (selectedAll) node.setSelectionRange(0, node.value.length);
    if (changedReading) queueMicrotask(() => {
      // Native select/focus can finish after the React focus handler. Select
      // the canonical text after that, unless an edit has already arrived.
      if (node.isConnected && node.matches(":focus") && node.value === value) node.select();
    });
  };
  return { shown, focused, onFocus, onBlur: () => setFocused(false) };
}

export function PublishedInput({ value, readingPath, ...props }: ComponentProps<"input"> & { readingPath?: ReadingPath }) {
  const { shown, onFocus, onBlur } = useFieldReading(String(value ?? ""), readingPath);
  return <input {...props} value={shown} onFocus={onFocus} onBlur={onBlur} />;
}
export function PublishedTextArea({ value, readingPath, ...props }: ComponentProps<"textarea"> & { readingPath?: ReadingPath }) {
  const { shown, onFocus, onBlur } = useFieldReading(String(value ?? ""), readingPath);
  return <textarea {...props} value={shown} onFocus={onFocus} onBlur={onBlur} />;
}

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
  readingPath,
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
  readingPath?: ReadingPath;
}) {
  const listId = useId();
  const t = useT();
  const { shown, focused, onFocus, onBlur } = useFieldReading(value, readingPath);
  const options = suggestions?.map(option => { const row = typeof option === "string" ? { value: option, label: option } : option; return { ...row, label: workshopOptionLabel(row.label ?? row.value, t.locale) }; });
  const resting = !focused && hasContext(t.locale, "workshop.option") ? options?.find(option => option.value === value)?.label ?? shown : shown;
  return (
    <Field label={label} hint={hint} className={className} glossary={glossary}>
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          value={resting}
          onFocus={onFocus}
          onBlur={onBlur}
          maxLength={maxLength}
          // A caller translates its own hint: many are sample values the
          // engine reads in English ("good" for an item's alignment rule,
          // "1d8", "Darkvision 60 ft"), and translated here they invited an
          // author to type words the rules then refuse.
          placeholder={placeholder}
          list={suggestions ? listId : undefined}
          onChange={(event) => onChange(event.target.value)}
          className={cn(ui.input, "min-w-32 flex-1")}
        />
        {options ? <AddFromList prompt={t("Pick")} options={options} onPick={onChange} /> : null}
      </div>
      {options ? <Suggestions id={listId} options={options} /> : null}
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
  distance,
}: {
  label: string;
  value: number | "";
  onChange: (value: number | "") => void;
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  className?: string;
  // A distance in feet, shown in the reader's unit (NumberStepper).
  distance?: boolean;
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
        distance={distance}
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
      <Select<T> label={label} value={value} onChange={onChange} options={options.map((option) => ({ ...option, label: hasContext(t.locale, "workshop.option") && !String(option.value).startsWith("homebrew:") && !isWorkshopClassId(String(option.value)) ? workshopOptionLabel(option.label, t.locale) : option.label }))} />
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
  readingPath,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  hint?: string;
  maxLength?: number;
  readingPath?: ReadingPath;
}) {
  const { shown, onFocus, onBlur } = useFieldReading(value, readingPath);
  return (
    <Field label={label} hint={hint}>
      <textarea
        value={shown}
        onFocus={onFocus}
        onBlur={onBlur}
        rows={rows}
        maxLength={maxLength}
        // Untranslated for the same reason as TextField's hint.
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
            {hasContext(t.locale, "workshop.option") && SRD_SKILLS.some(skill => skill.id === option) ? skillLabel(option, t.locale) : labels?.[option] ?? (workshopOptionLabel(option, t.locale))}
          </button>
        );
      })}
      {full ? (
        <p role="status" className="live-in basis-full text-[11px] text-stone-400">
          {t("{count} of {max} picked, the most it keeps. Untick one to pick another.", { count: selected.length, max: max! })}
        </p>
      ) : null}
    </div>
  );
}
