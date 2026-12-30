"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { SectionHead } from "@/components/ui/SectionHead";
import { Select } from "@/components/ui/Select";
import { Slider } from "@/components/ui/Slider";
import { KitButton, kitButtonClass } from "./PanelKit";
import { MAX_BRUSH_RADIUS } from "@/lib/overworld/paint";
import { KINGDOM_LIMITS, NO_KINGDOM, type Kingdom, type OverworldKingdoms } from "@/lib/overworld/kingdoms";

// Kingdoms on the region map (issue 1590): the toolbar that names them and
// paints the land they hold, and the key every seat reads under the map.
// Stateless like the other strips (OverworldTools.tsx); OverworldPanel holds
// the state.

const chip = kitButtonClass("small");
const active = "border-amber-500/60 bg-amber-400/10 text-amber-100";

function Swatch({ color }: { color: string }) {
  return <span aria-hidden="true" className="size-3 shrink-0 rounded-sm border border-black/40" style={{ backgroundColor: color }} />;
}

export function KingdomTools({
  kingdoms,
  chosen,
  onChoose,
  onNew,
  onRename,
  onDrop,
  rulers,
  onRuler,
  radius,
  onRadius,
  overPicture,
  undo,
}: {
  kingdoms: OverworldKingdoms;
  // The kingdom the brush paints, NO_KINGDOM for "Unclaimed land".
  chosen: string;
  onChoose: (id: string) => void;
  onNew: () => void;
  onRename: (kingdom: Kingdom) => void;
  onDrop: (kingdom: Kingdom) => void;
  // The factions that may rule a kingdom, and the setter ("" for nobody
  // said). Absent where the host does not keep a ruler.
  rulers?: Array<{ id: string; name: string }>;
  onRuler?: (kingdom: Kingdom, ruler: string) => void;
  radius: number;
  onRadius: (radius: number) => void;
  // A picture hides the tiles, so the brush keeps to no coast.
  overPicture: boolean;
  undo: { canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void };
}) {
  const t = useT();
  const held = kingdoms.list.find((kingdom) => kingdom.id === chosen) ?? null;
  const full = kingdoms.list.length >= KINGDOM_LIMITS.count;
  return (
    <div className="panel reveal space-y-2 rounded-lg p-2.5" data-testid="kingdom-tools">
      <SectionHead title={t("Kingdoms")} glyph="system-factions" level="h4" />
      <div data-pill-group="" role="group" aria-label={t("Whose land to paint")} className="flex flex-wrap items-center gap-1">
        {kingdoms.list.map((kingdom) => (
          <button
            key={kingdom.id}
            type="button"
            data-on={chosen === kingdom.id ? "" : undefined}
            aria-pressed={chosen === kingdom.id}
            onClick={() => onChoose(kingdom.id)}
            className={cn(chip, chosen === kingdom.id && active)}
          >
            <Swatch color={kingdom.color} /> {kingdom.name}
          </button>
        ))}
        {kingdoms.list.length ? (
          <button
            type="button"
            data-on={chosen === NO_KINGDOM ? "" : undefined}
            aria-pressed={chosen === NO_KINGDOM}
            onClick={() => onChoose(NO_KINGDOM)}
            className={cn(chip, chosen === NO_KINGDOM && active)}
          >
            {t("Unclaimed land")}
          </button>
        ) : null}
        {!full ? (
          <button type="button" onClick={onNew} className={chip} data-testid="kingdom-new">
            <Plus className="size-3.5" /> {t("New kingdom")}
          </button>
        ) : null}
      </div>
      {kingdoms.list.length ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-stone-400">
            {t("Brush size")}
            <Slider min={0} max={MAX_BRUSH_RADIUS} value={radius} onChange={onRadius} label={t("Brush size")} className="pk-w-28" />
            <span className="text-stone-500">{radius === 0 ? t("one tile") : t("{across} across", { across: radius * 2 + 1 })}</span>
            <span className="ml-auto flex items-center gap-1">
              <button type="button" onClick={undo.onUndo} disabled={!undo.canUndo} title={t("Undo (Ctrl+Z)")} className={cn(chip, "disabled:opacity-40")}>
                {t("Undo")}
              </button>
              <button type="button" onClick={undo.onRedo} disabled={!undo.canRedo} title={t("Redo (Ctrl+Shift+Z)")} className={cn(chip, "disabled:opacity-40")}>
                {t("Redo")}
              </button>
            </span>
          </div>
          <p className="text-xs text-stone-500">
            {chosen === NO_KINGDOM
              ? t("Press and drag over land no kingdom holds.")
              : overPicture
                ? t("Press and drag over the land it holds; it is claimed when you let go.")
                : t("Press and drag over the land it holds; it is claimed when you let go. The sea is left out unless you start on it.")}
          </p>
        </>
      ) : (
        <p className="text-xs text-stone-500">{t("Name a kingdom, a duchy or any other land with a border, then paint what it holds. Everyone sees it, and the GM is told whose land the party is on.")}</p>
      )}
      {held && rulers && onRuler && (rulers.length || held.ruler) ? (
        <div key={`${held.id}-ruler`} className="reveal space-y-1" data-testid="kingdom-ruler">
          <label className="flex flex-wrap items-center gap-2 text-xs text-stone-400">
            {t("Ruled by")}
            <Select
              size="sm"
              value={held.ruler ?? ""}
              label={t("Who rules {name}", { name: held.name })}
              onChange={(ruler) => onRuler(held, ruler)}
              options={[{ value: "", label: t("Nobody named") }, ...rulers.map((faction) => ({ value: faction.id, label: faction.name }))]}
            />
          </label>
          <p className="text-xs text-stone-500">{t("The law in this land, unless a place inside names its own ruler with a \"ruled by\" link.")}</p>
        </div>
      ) : null}
      {held ? (
        <div key={held.id} className="reveal flex flex-wrap items-center gap-1.5">
          <KitButton onClick={() => onRename(held)} aria-label={t("Rename {name}", { name: held.name })}>
            <Pencil className="size-3.5" /> {t("Rename")}
          </KitButton>
          <KitButton onClick={() => onDrop(held)} aria-label={t("Take {name} off the map", { name: held.name })}>
            <Trash2 className="size-3.5" /> {t("Take it off the map")}
          </KitButton>
        </div>
      ) : null}
    </div>
  );
}

// The kingdoms in words, for a screen reader and for a name too small to
// read on a phone, with the one the party is in said first.
export function KingdomKey({ kingdoms, partyIn }: { kingdoms: OverworldKingdoms; partyIn: string | null }) {
  const t = useT();
  const holding = kingdoms.list.filter((kingdom) => kingdoms.grid.includes(kingdom.id));
  if (!holding.length) {
    return null;
  }
  const ordered = [...holding].sort((a, b) => Number(b.id === partyIn) - Number(a.id === partyIn));
  return (
    <section className="reveal space-y-1" aria-label={t("Kingdoms")} data-testid="region-kingdoms">
      <h4 className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">{t("Kingdoms")}</h4>
      <ul className="flex flex-wrap gap-x-3 gap-y-1">
        {ordered.map((kingdom) => (
          <li key={kingdom.id} className="flex flex-wrap items-center gap-x-1.5 text-xs text-stone-300">
            <Swatch color={kingdom.color} />
            {kingdom.name}
            {kingdom.rulerName ? <span className="text-stone-500">{t("ruled by {name}", { name: kingdom.rulerName })}</span> : null}
            {kingdom.id === partyIn ? <span className="text-amber-300">{t("the party is here")}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
