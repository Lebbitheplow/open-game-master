"use client";

import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";

// Several chips, each a creature: pressed ones are in. Out of
// DmActionFields.tsx so the Map tab's place correction can ask who is there
// the way the console asks who goes. `note` is a quiet word after the name,
// as where somebody is on record.
export function ChipPicks({
  label,
  picked,
  choices,
  onChange,
  empty = "",
}: {
  label: string;
  picked: string[];
  choices: ReadonlyArray<{ id: string; name: string; note?: string }>;
  onChange: (value: string[]) => void;
  empty?: string;
}) {
  return (
    <div className="stagger-pop flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {choices.map((choice) => {
        const on = picked.includes(choice.id);
        return (
          <button
            key={choice.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? picked.filter((id) => id !== choice.id) : [...picked, choice.id])}
            className={cn(
              ui.btnSmall,
              "min-h-10 px-2.5 py-1 text-xs sm:min-h-9",
              on && "border-amber-500/70 bg-amber-400/10 text-amber-100 shadow-glow-gold",
            )}
          >
            {choice.name}
            {choice.note ? <span className="ml-1 opacity-80">{choice.note}</span> : null}
          </button>
        );
      })}
      {choices.length === 0 && empty ? <span className="text-xs text-stone-500">{empty}</span> : null}
    </div>
  );
}
