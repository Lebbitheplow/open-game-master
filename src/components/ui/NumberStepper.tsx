"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { feetFromMetres, metresFromFeet, readsMetres } from "@/lib/i18n/distance";
import { useLocale, useT } from "@/lib/locale";
import { replayAnimation } from "@/lib/motion/replay";

// The kit's number field (docs/visual-overhaul-plan.md 8c.4): a real number
// input, so it can still be typed into, between a minus and a plus that step
// it. Holding a button repeats, faster the longer it is held; the figure pops
// each time it changes; a value at its limit greys the button that would pass
// it. Replaces the browser's spinner arrows.
//
// Typing is held as a draft until it makes a figure inside the limits: with a
// floor of 3, the "1" on the way to "15" is not a value yet, and clamping it
// to 3 would turn the 15 into 35. A figure inside the limits goes out at once;
// one outside them is brought to the nearest limit when the field is left (or
// on Enter), so the owner never hears a number it did not allow.
//
// `distance`: the value is a distance in feet. A reader whose rulebook
// counts in metres (src/lib/i18n/distance.ts) sees, steps and types it in
// metres, a 5 ft step as 1.5 m, and the owner still hears feet: a typed
// figure lands on the nearest square, as the rules keep the grid (issue 1493).
export function NumberStepper(props: Parameters<typeof Stepper>[0] & { distance?: boolean }) {
  const locale = useLocale();
  const { distance, value, onChange, min, max, step, ...rest } = props;
  if (!distance || !readsMetres(locale)) {
    return <Stepper value={value} onChange={onChange} min={min} max={max} step={step} {...rest} />;
  }
  const feetStep = step ?? 1;
  const shown = (feet: number | undefined) => (feet === undefined || !Number.isFinite(feet) ? feet : metresFromFeet(feet));
  return (
    <Stepper
      {...rest}
      decimal
      value={shown(value) ?? Number.NaN}
      onChange={(metres) => onChange(Number.isFinite(metres) ? feetFromMetres(metres, feetStep) : metres)}
      min={shown(min)}
      max={shown(max)}
      step={metresFromFeet(feetStep)}
    />
  );
}

function Stepper({
  value,
  onChange,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
  step = 1,
  label,
  disabled = false,
  size = "md",
  suffix,
  className,
  decimal = false,
}: {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  disabled?: boolean;
  size?: "sm" | "md";
  // A unit shown after the figure ("ft", "gp").
  suffix?: string;
  className?: string;
  // Steps that are not whole numbers (1.5 m): the figures are rounded to
  // the tenth, so adding 1.5 three times is 4.5 and not 4.499999.
  decimal?: boolean;
}) {
  const t = useT();
  const figure = useRef<HTMLInputElement | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const held = useRef<number | null>(null);
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  useEffect(
    () => () => {
      if (held.current) window.clearTimeout(held.current);
    },
    [],
  );

  const clamp = (next: number) => Math.min(max, Math.max(min, decimal ? Math.round(next * 10) / 10 : next));
  const bump = (direction: 1 | -1) => {
    // An unset field (NaN) has nothing to add to: the first press lands on the
    // floor when there is one, else on zero, and steps from there.
    const from = Number.isFinite(latest.current) ? latest.current : Number.isFinite(min) ? min - direction * step : -direction * step;
    const next = clamp(from + direction * step);
    setDraft(null);
    if (next === latest.current) return false;
    latest.current = next;
    onChange(next);
    if (figure.current) replayAnimation(figure.current, "count-pop 240ms var(--ease-spring)");
    return true;
  };
  const hold = (direction: 1 | -1) => {
    if (!bump(direction)) return;
    let wait = 360;
    const again = () => {
      if (!bump(direction)) return;
      wait = Math.max(45, wait * 0.78);
      held.current = window.setTimeout(again, wait);
    };
    held.current = window.setTimeout(again, wait);
  };
  const settle = () => {
    if (draft === null) return;
    const typed = Number(draft);
    setDraft(null);
    if (draft.trim() === "" || !Number.isFinite(typed)) return;
    const next = clamp(typed);
    if (next !== latest.current) {
      latest.current = next;
      onChange(next);
    }
  };
  const release = () => {
    if (held.current) window.clearTimeout(held.current);
    held.current = null;
  };

  return (
    <span className={cn("kit-stepper", size === "sm" && "kit-stepper-sm", className)} data-disabled={disabled ? "" : undefined}>
      <button
        type="button"
        aria-label={t("Lower {label}", { label })}
        disabled={disabled || (Number.isFinite(value) && value <= min)}
        onPointerDown={() => hold(-1)}
        onPointerUp={release}
        onPointerLeave={release}
        onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && bump(-1)}
        className="kit-stepper-btn"
      >
        <Minus className="size-3.5" aria-hidden="true" />
      </button>
      <input
        ref={figure}
        type="number"
        inputMode={decimal ? "decimal" : "numeric"}
        aria-label={label}
        value={draft ?? (Number.isFinite(value) ? value : "")}
        min={Number.isFinite(min) ? min : undefined}
        max={Number.isFinite(max) ? max : undefined}
        step={step}
        disabled={disabled}
        onChange={(event) => {
          const text = event.target.value;
          setDraft(text);
          const next = Number(text);
          if (text !== "" && Number.isFinite(next) && next >= min && next <= max && next !== latest.current) {
            latest.current = next;
            onChange(next);
          }
        }}
        onBlur={settle}
        onKeyDown={(event) => event.key === "Enter" && settle()}
        className="kit-stepper-figure"
      />
      {suffix ? <span className="kit-stepper-suffix">{suffix}</span> : null}
      <button
        type="button"
        aria-label={t("Raise {label}", { label })}
        disabled={disabled || (Number.isFinite(value) && value >= max)}
        onPointerDown={() => hold(1)}
        onPointerUp={release}
        onPointerLeave={release}
        onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && bump(1)}
        className="kit-stepper-btn"
      >
        <Plus className="size-3.5" aria-hidden="true" />
      </button>
    </span>
  );
}
