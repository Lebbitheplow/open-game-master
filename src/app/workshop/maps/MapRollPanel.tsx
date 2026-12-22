"use client";

import { useState, type CSSProperties } from "react";
import { Dices } from "lucide-react";
import { cn } from "@/lib/cn";
import { MAP_THEMES, type GeneratedMap, type MapTheme } from "@/lib/battlemap/generate";
import { Chip, FinePrint } from "@/app/campaigns/[campaignId]/mapUi";
import { Select } from "@/components/ui/Select";
import { sceneOptions } from "@/lib/ambience/catalog";
import { dieSpins, forgeGenerate, freshSeed } from "@/app/workshop/maps/forge";
import { THEME_LABELS } from "@/app/workshop/maps/types";
import { useT } from "@/lib/locale";

// The Roll tool's options (N on the rail): the forge's kind of place and
// theme, cut down to the column, rolling the whole field of the map that is
// open. The size stays the map's own. The new ground goes to the server as
// "return to this terrain", the same request undo sends, so it is checked
// like any other paint and it lands in the history: undo puts the old field
// back.

export function MapRollPanel({
  width,
  height,
  busy,
  onRoll,
}: {
  width: number;
  height: number;
  busy?: boolean;
  onRoll: (generated: GeneratedMap, seed: number) => Promise<unknown> | void;
}) {
  const [scene, setScene] = useState("");
  const [theme, setTheme] = useState<MapTheme | "">("");
  const [rolling, setRolling] = useState(false);
  // Counts rolls so the die starts each one from upright.
  const [rolls, setRolls] = useState(0);
  const [lastSeed, setLastSeed] = useState<number | null>(null);
  const t = useT();

  async function roll() {
    const seed = freshSeed();
    setRolling(true);
    setRolls((count) => count + 1);
    try {
      await onRoll(forgeGenerate({ seed, width, height, scene, theme, ambient: "" }), seed);
      setLastSeed(seed);
    } finally {
      setRolling(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="block space-y-1">
        <span className="font-display text-(length:--text-caps) uppercase tracking-[0.14em] text-stone-500">{t("Kind of place")}</span>
        <Select<string>
          size="sm"
          value={scene}
          onChange={setScene}
          label={t("Kind of place")}
          className="w-full"
          options={[{ value: "", label: t("Not set: open ground") }, ...sceneOptions()]}
        />
      </div>
      <div className="space-y-1">
        <span className="font-display text-(length:--text-caps) uppercase tracking-[0.14em] text-stone-500">{t("Or say outright")}</span>
        <div className="grid grid-cols-2 gap-1">
          {MAP_THEMES.map((option) => (
            <Chip key={option} active={theme === option} onClick={() => setTheme(theme === option ? "" : option)}>
              {THEME_LABELS[option]}
            </Chip>
          ))}
        </div>
      </div>
      <button
        type="button"
        disabled={busy || rolling}
        onClick={() => void roll()}
        className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-b from-amber-100 via-amber-200 to-amber-400 text-amber-950 disabled:opacity-50 motion-magnet"
      >
        <Dices
          key={rolls}
          className={cn("size-4", rolling ? "map-die-spin" : rolls > 0 && "map-die-roll")}
          style={{ "--map-spins": dieSpins(width, height) } as CSSProperties}
        />
        <span className="font-display text-[12px] font-semibold uppercase tracking-[0.14em]">{rolling ? t("Rolling", { context: "workshop.maps.rolling" }) : t("Roll the field")}</span>
      </button>
      <FinePrint>
        {lastSeed !== null ? `${t("Seed {seed}.", { seed: lastSeed })} ` : ""}
        {t("The whole field, {width} by {height}, from one seed. Everything placed on ground that turns to rock is dropped, and undo puts the old field back.", { width, height })}
      </FinePrint>
    </div>
  );
}
