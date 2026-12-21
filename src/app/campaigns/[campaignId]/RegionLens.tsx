"use client";

import { Eye, EyeOff } from "lucide-react";
import { Switch } from "@/components/ui/Switch";
import { InfoButton } from "@/components/ui/InfoDialog";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";

// The Region map's two player-facing controls for the story's seat
// (src/lib/overworld/place-visibility.ts): the switch that keeps a place off
// the players' map until the party gets there, and the toggle that shows the
// map as a player receives it.

export function PlaceHiddenSwitch({
  name,
  hidden,
  reached,
  onChange,
}: {
  name: string;
  hidden: boolean;
  // The party has stood there: the players see it whatever the mark says.
  reached: boolean;
  onChange: (hidden: boolean) => void;
}) {
  const t = useT();
  return (
    <span className="flex min-h-10 items-center gap-1.5" data-testid="place-hidden">
      <Switch on={hidden} onChange={onChange} label={t("Keep {name} from the players until the party gets there", { name })} />
      <span className="text-stone-300">{t("Hidden until the party gets there")}</span>
      <InfoButton
        label={t("Hidden until the party gets there")}
        text={t(
          "A hidden place is left off the players' Region map, with its routes and its name on their Atlas, until the party stands in it. The storyteller still knows it is there and treats it as a place the party has not found. Turn the switch off to show it to the players now.",
        )}
      />
      {hidden && reached ? <span className="text-[11px] text-stone-500">{t("The party has been there, so the players see it.")}</span> : null}
    </span>
  );
}

export function RegionLensToggle({ on, onChange, note }: { on: boolean; onChange: (on: boolean) => void; note?: string }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="region-lens">
      <button
        type="button"
        aria-pressed={on}
        onClick={() => onChange(!on)}
        className={cn(ui.btnSmall, "min-h-10", on && "border-sky-600 bg-sky-950/50 text-sky-100")}
      >
        {on ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
        {on ? t("Back to the GM's view") : t("View as a player")}
      </button>
      {on ? <span className="reveal text-[11px] text-sky-200">{note ?? t("The map as a player sees it: hidden places and pins are left out.")}</span> : null}
    </div>
  );
}
