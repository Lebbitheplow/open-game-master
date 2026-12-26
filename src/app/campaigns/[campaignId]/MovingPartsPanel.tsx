"use client";

import { useState, type ReactNode } from "react";
import { ArrowLeft, ChevronRight, Trash2 } from "lucide-react";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import type { ObjectEntry } from "@/lib/battlemap/render/painted";
import { PART_LIMITS, type MovingPart } from "@/lib/battlemap/moving-parts";
import { canGoOff } from "@/lib/battlemap/part-state";
import { PRESET_HINTS, PRESET_LABELS, padsNeeded, type PartPreset } from "@/lib/battlemap/moving-parts-presets";
import { MovingPartEssentials, MovingPartFields } from "@/app/campaigns/[campaignId]/MovingPartFields";
import { FinePrint, mapButton, mapDanger, mapInput } from "@/app/campaigns/[campaignId]/mapUi";
import type { PartDeed, PartPicking } from "@/app/campaigns/[campaignId]/useMovingParts";
import { useT } from "@/lib/locale";

// The moving-part tool's column (useMovingParts.tsx): the kinds to pick from,
// each with the sentence that says what happens at the table, the parts the
// map already has, and the one in hand with the two or three choices it needs.
// Everything else a part can be told sits folded under "Change how it works",
// open from the start for a Custom one.

export type PartsPanelLists = {
  // The other maps a way can lead to.
  maps: ReadonlyArray<{ id: string; name: string }>;
  objects?: readonly ObjectEntry[];
  ownSets: readonly string[];
};

const GROUPS: ReadonlyArray<{ title: string; presets: readonly PartPreset[] }> = [
  { title: "Floors that give way", presets: ["trapdoor", "flipping", "crumbling", "ice", "illusionFloor"] },
  { title: "Levers and machines", presets: ["lever", "plates", "platform", "turning"] },
  { title: "Closing in", presets: ["water", "walls"] },
  { title: "Not what it seems", presets: ["illusionWall", "mimic", "statue", "trap", "way"] },
  { title: "Your own", presets: ["custom"] },
];

const card = "flex w-full items-start gap-2 rounded-lg border px-2 py-1.5 text-left motion-press pointer-coarse:min-h-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/50";
const quiet = "border-stone-800 bg-stone-950/40 hover:border-stone-600";
const lit = "border-amber-500/60 bg-amber-400/10";

function Step({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="reveal rounded-lg border border-amber-500/40 bg-amber-400/10 px-2 py-1.5 text-[12px] leading-snug text-amber-100">
      {children}
    </p>
  );
}

const Head = ({ children }: { children: ReactNode }) => <h4 className="font-display text-[9px] uppercase tracking-[0.14em] text-stone-500">{children}</h4>;

export function MovingPartsPanel({
  parts,
  held,
  preset,
  picking,
  mapId,
  lists,
  onMap,
  onPreset,
  onHold,
  onPicking,
  onEdit,
  onRemove,
  onDeed,
}: {
  parts: readonly MovingPart[];
  held: MovingPart | null;
  preset: PartPreset | null;
  picking: PartPicking;
  mapId: string;
  lists: PartsPanelLists;
  onMap: (id: string) => void;
  onPreset: (preset: PartPreset | null) => void;
  onHold: (id: string | null) => void;
  onPicking: (picking: PartPicking) => void;
  onEdit: (id: string, patch: Partial<MovingPart>) => void;
  onRemove: (id: string) => void;
  onDeed?: (partId: string, deed: PartDeed) => void;
}) {
  const t = useT();
  if (held) {
    return <Held key={held.id} part={held} picking={picking} lists={lists} onBack={() => onHold(null)} onPicking={onPicking} onEdit={(patch) => onEdit(held.id, patch)} onRemove={() => onRemove(held.id)} onDeed={onDeed ? (deed) => onDeed(held.id, deed) : undefined} />;
  }
  return (
    <div className="space-y-3">
      {preset ? (
        <Step>
          {preset === "way" && !mapId ? t("Choose the map it leads to, then drag over its squares.") : t("{name}: drag over the squares it covers.", { name: t(PRESET_LABELS[preset]) })}
        </Step>
      ) : null}
      {parts.length ? (
        <section className="space-y-1">
          <Head>{t("On this map")}</Head>
          <ul className="space-y-1">
            {parts.map((part) => (
              <li key={part.id}>
                <button type="button" onClick={() => onHold(part.id)} className={cn(card, quiet, "items-center")}>
                  <span className="min-w-0 flex-1 truncate text-[12px] text-stone-200">{part.name}</span>
                  <span className="shrink-0 text-[10px] text-stone-500">{part.shown ? t("Players see it") : t("Hidden")}</span>
                  <ChevronRight className="size-3 shrink-0 text-stone-500" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {GROUPS.map((group) => (
        <section key={group.title} className="space-y-1">
          <Head>{t(group.title)}</Head>
          <ul data-pill-group="" className="space-y-1">
            {group.presets.map((option) => {
              // A way needs somewhere to lead.
              const nowhere = option === "way" && !lists.maps.length;
              const active = preset === option;
              return (
                <li key={option}>
                  <button type="button" data-part-preset={option} aria-pressed={active} data-on={active ? "" : undefined} disabled={nowhere} onClick={() => onPreset(active ? null : option)} className={cn(card, active ? lit : quiet, "disabled:opacity-50")}>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-[12px]", active ? "text-amber-100" : "text-stone-200")}>{t(PRESET_LABELS[option])}</span>
                      <span className="block text-[10px] leading-snug text-stone-400">{nowhere ? t("Make a second map first, for it to lead to.") : t(PRESET_HINTS[option])}</span>
                    </span>
                  </button>
                  {active && option === "way" ? (
                    <Select<string> value={mapId} onChange={onMap} label={t("It leads to")} placeholder={t("Choose a map")} size="sm" className="mt-1 w-full" options={lists.maps.map((map) => ({ value: map.id, label: map.name }))} />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <FinePrint>{t("In a fight the waits count rounds; while exploring, every walk counts as one. A token you place by hand springs nothing, except by covering a plate.")}</FinePrint>
    </div>
  );
}

function Held({
  part,
  picking,
  lists,
  onBack,
  onPicking,
  onEdit,
  onRemove,
  onDeed,
}: {
  part: MovingPart;
  picking: PartPicking;
  lists: PartsPanelLists;
  onBack: () => void;
  onPicking: (picking: PartPicking) => void;
  onEdit: (patch: Partial<MovingPart>) => void;
  onRemove: () => void;
  onDeed?: (deed: PartDeed) => void;
}) {
  const t = useT();
  const [name, setName] = useState(part.name);
  // Custom starts as "only when I say so"; so does nothing else worth folding.
  const [open, setOpen] = useState(part.on.kind === "hand" && part.does.kind === "ground");
  const needs = padsNeeded(part.on);
  const rename = () => {
    if (name.trim() && name.trim() !== part.name) {
      onEdit({ name: name.trim() });
    } else {
      setName(part.name);
    }
  };
  return (
    <div className="map-panel-in space-y-2.5">
      <button type="button" onClick={onBack} className={cn(mapButton, "pointer-coarse:min-h-10")}>
        <ArrowLeft className="size-3" aria-hidden="true" /> {t("All moving parts")}
      </button>
      <label className="block space-y-1">
        <span className="text-[11px] text-stone-400">{t("Name")}</span>
        <input
          value={name}
          maxLength={PART_LIMITS.name}
          onChange={(event) => setName(event.target.value)}
          onBlur={rename}
          onKeyDown={(event) => (event.key === "Enter" ? event.currentTarget.blur() : undefined)}
          className={cn(mapInput, "pointer-coarse:min-h-10")}
        />
      </label>
      {part.shown ? <FinePrint>{t("Players read this name on the board.")}</FinePrint> : null}

      {picking ? (
        <Step>
          {picking === "tiles"
            ? t("Drag over squares to add them. Drag over picked ones to take them away.")
            : needs === "handle"
              ? t("Tap the square with the lever. Anyone beside it can use it.")
              : t("Tap each square that sets it off.")}
        </Step>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={picking === "tiles"} onClick={() => onPicking(picking === "tiles" ? null : "tiles")} className={cn(mapButton, "pointer-coarse:min-h-10", picking === "tiles" && lit)}>
          {picking === "tiles" ? t("Done", { context: "map.parts.picking" }) : t("Change its squares ({count})", { count: part.tiles.length })}
        </button>
        {needs !== "none" ? (
          <button type="button" aria-pressed={picking === "pads"} onClick={() => onPicking(picking === "pads" ? null : "pads")} className={cn(mapButton, "pointer-coarse:min-h-10", picking === "pads" && lit)}>
            {picking === "pads" ? t("Done", { context: "map.parts.picking" }) : needs === "handle" ? t("Place the lever ({count})", { count: part.pads.length }) : t("Place plates ({count})", { count: part.pads.length })}
          </button>
        ) : null}
      </div>

      <MovingPartEssentials part={part} lists={lists} onEdit={onEdit} />

      {onDeed ? (
        <div role="group" aria-label={t("On the table now")} className="space-y-1 rounded-lg border border-violet-500/30 bg-violet-950/20 p-2">
          <Head>{t("On the table now")}</Head>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" disabled={!canGoOff(part)} onClick={() => onDeed("go")} className={cn(mapButton, "pointer-coarse:min-h-10")}>
              {t("Do it now")}
            </button>
            {part.state.on ? (
              <button type="button" onClick={() => onDeed("back")} className={cn(mapButton, "pointer-coarse:min-h-10")}>
                {t("Put it back")}
              </button>
            ) : null}
            <button type="button" onClick={() => onDeed(part.state.off ? "on" : "off")} className={cn(mapButton, "pointer-coarse:min-h-10")}>
              {part.state.off ? t("Turn it on") : t("Turn it off")}
            </button>
          </div>
        </div>
      ) : null}

      <div>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-8 w-full items-center gap-1 text-left text-stone-300 hover:text-amber-100 pointer-coarse:min-h-10">
          <ChevronRight className={cn("chevron-turn size-3.5", open && "rotate-90")} aria-hidden="true" />
          <span className="text-[12px]">{t("Change how it works")}</span>
        </button>
        {open ? <MovingPartFields part={part} lists={lists} onEdit={onEdit} /> : null}
      </div>

      <button type="button" onClick={onRemove} className={cn(mapDanger, "pointer-coarse:min-h-10")}>
        <Trash2 className="size-3" aria-hidden="true" /> {t("Take this part away")}
      </button>
    </div>
  );
}
