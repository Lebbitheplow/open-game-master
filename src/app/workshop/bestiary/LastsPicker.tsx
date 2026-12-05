"use client";

import { Select } from "@/components/ui/Select";
import { useT } from "@/lib/locale";
import { lastsChoice, lastsPatch, type LastsChoice, type Lasting } from "@/lib/bestiary/lasts-logic";
import { Field, OptionalStepper } from "@/app/workshop/kit";

// How long a condition lasts, one picker for the three ways the engine ends
// one (src/lib/bestiary/lasts-logic.ts), with the rounds asked only when it
// is a number of rounds. Shared by an ability's condition and an attack's.
export function LastsPicker({ value, onChange, roundsLabel }: { value: Lasting; onChange: (patch: Lasting) => void; roundsLabel: string }) {
  const t = useT();
  const choice = lastsChoice(value);
  const options: Array<{ value: LastsChoice; label: string }> = [
    { value: "rounds", label: t("A number of rounds") },
    { value: "start:source", label: t("Until the start of its next turn") },
    { value: "end:source", label: t("Until the end of its next turn") },
    { value: "start:target", label: t("Until the start of the target's next turn") },
    { value: "end:target", label: t("Until the end of the target's next turn") },
    { value: "longRest", label: t("Until the target finishes a long rest") },
  ];
  return (
    <>
      <Field label={t("Lasts")}>
        <span className="block w-60">
          <Select label={t("How long the condition lasts")} size="sm" value={choice} onChange={(next) => onChange(lastsPatch(next as LastsChoice, value))} options={options} />
        </span>
      </Field>
      {choice === "rounds" ? (
        <Field label={t("Rounds")}>
          <OptionalStepper label={roundsLabel} min={1} max={100} fallback={10} value={value.rounds} onChange={(rounds) => onChange({ rounds: rounds === "" ? undefined : rounds })} />
        </Field>
      ) : null}
    </>
  );
}
