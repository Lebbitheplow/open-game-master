"use client";

import { SelectField } from "@/app/workshop/homebrew/fields";
import { readSpeciesSpeeds, SPEED_FEET, SPEED_MODES, type SpeciesSpeeds, type SpeedMode } from "@/lib/homebrew/species-speeds";
import { useT } from "@/lib/locale";

// A species' (or an option of its player's choice) flying, swimming and
// climbing speeds, each picked as none, its walking speed, or feet in 5-foot
// steps (src/lib/homebrew/species-speeds.ts). The table reads them as a
// magic item's speeds; a trait's words are no longer needed for it.

const FEET = Array.from({ length: (SPEED_FEET.max - SPEED_FEET.min) / SPEED_FEET.step + 1 }, (_, index) => SPEED_FEET.min + index * SPEED_FEET.step);

export function SpeedFields({
  value,
  onChange,
  walk,
  className,
}: {
  // The stored block: { walk, fly, swim, climb } or an option's { fly, ... }.
  value: unknown;
  onChange: (speeds: SpeciesSpeeds) => void;
  // The walking speed, to say what "its walking speed" comes to.
  walk?: number;
  className?: string;
}) {
  const t = useT();
  const speeds = readSpeciesSpeeds(value);
  const labels: Record<SpeedMode, string> = { fly: t("Flying speed"), swim: t("Swimming speed"), climb: t("Climbing speed") };
  const put = (mode: SpeedMode, picked: string) => {
    const next: SpeciesSpeeds = { ...speeds };
    if (!picked) delete next[mode];
    else next[mode] = picked === "walk" ? "walk" : Number(picked);
    onChange(next);
  };
  return (
    <div className={className ?? "grid grid-cols-1 gap-2 sm:grid-cols-3"} data-species-speeds>
      {SPEED_MODES.map((mode) => (
        <SelectField<string>
          key={mode}
          label={labels[mode]}
          value={speeds[mode] === undefined ? "" : String(speeds[mode])}
          options={[
            { value: "", label: t("None") },
            { value: "walk", label: walk ? t("Its walking speed ({feet} ft.)", { feet: walk }) : t("Its walking speed") },
            ...FEET.map((feet) => ({ value: String(feet), label: t("{feet} ft.", { feet }) })),
          ]}
          onChange={(picked) => put(mode, picked)}
        />
      ))}
    </div>
  );
}
