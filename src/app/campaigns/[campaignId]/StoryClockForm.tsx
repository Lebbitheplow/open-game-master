"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import { readWrite } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import type { ClockAttachOptions } from "@/lib/db/story-views";
import {
  CLOCK_FILLS_MAX,
  CLOCK_MAX_SEGMENTS,
  CLOCK_MIN_SEGMENTS,
  CLOCK_NAME_MAX,
  CLOCK_PRESETS,
  DEFAULT_CLOCK_PACE,
  type ClockAttachKind,
  type ClockPace,
  type StoryClock,
} from "@/lib/story/clocks-logic";
import { chip, chipOn, chipRow } from "@/app/workshop/kit";
import { ClockFace } from "./ClockFace";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { PLACE_STATES, type PlaceStateKind } from "@/lib/world/place-state-logic";
import { placeStateLabel } from "./PlaceStateChip";
import { KitButton, PanelError, panelField } from "./PanelKit";
import { EarlierVersions } from "@/app/workshop/EarlierVersions";

// Making or changing a clock. Everything that can be picked is picked: its
// size from the usual four, six and eight (or another number), what it
// belongs to from the factions and quests this campaign or workshop holds,
// and what moves it from three plain choices. Only its name and what happens
// when it fills are written, because nothing could list those.

export type ClockAttachFilter = { kind: Exclude<ClockAttachKind, "threat">; id: string };

export function ClockForm({
  campaignId,
  attach,
  filter,
  workshop,
  clock,
  onDone,
}: {
  campaignId: string;
  attach: ClockAttachOptions;
  filter?: ClockAttachFilter;
  workshop: boolean;
  // The clock being changed; none makes a new one.
  clock?: StoryClock;
  onDone: (saved: boolean) => void;
}) {
  const t = useT();
  const [name, setName] = useState(clock?.name ?? "");
  const [segments, setSegments] = useState(clock?.segments ?? 6);
  const [attachKind, setAttachKind] = useState<ClockAttachKind>(clock?.attachKind ?? filter?.kind ?? "threat");
  const [attachId, setAttachId] = useState(clock?.attachId ?? filter?.id ?? "");
  const [fills, setFills] = useState(clock?.fills ?? "");
  const [pace, setPace] = useState<ClockPace>(clock?.pace ?? DEFAULT_CLOCK_PACE);
  // What the clock does to a place when it fills (the living world): none by
  // default; a place picked from the campaign's own, what it becomes, and who
  // is behind it. Offered only where there are places and the host keeps it.
  const [placeName, setPlaceName] = useState(clock?.placeEffect?.place ?? "");
  const [placeState, setPlaceState] = useState<PlaceStateKind>(clock?.placeEffect?.state ?? "held");
  const [placeFaction, setPlaceFaction] = useState(clock?.placeEffect?.faction ?? "");
  const places = attach.place ?? [];
  const offersPlaces = hostOffers(useCapabilities(), "livingWorld") && places.length > 0;
  const placeWantsFaction = placeState === "held" || placeState === "besieged" || placeState === "razed";
  // A held place is held by someone: the clock's own faction when it has
  // one, else one picked here.
  const placeNeedsFaction = placeState === "held" && attachKind !== "faction";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const custom = !(CLOCK_PRESETS as readonly number[]).includes(segments);

  const paceOptions: Array<{ value: ClockPace; label: string; hint: string }> = [
    { value: "day", label: t("One segment each new day"), hint: t("Rests, travel and downtime move it, so the world goes on while the party is busy.") },
    { value: "week", label: t("One segment each week"), hint: t("For a slow plan that takes a season to ripen.") },
    { value: "manual", label: t("Only when someone moves it"), hint: t("You or the storyteller move it when something in the story pushes it.") },
  ];
  const kindOptions: Array<{ value: ClockAttachKind; label: string; disabled?: boolean }> = [
    { value: "faction", label: t("A faction"), disabled: !attach.faction.length },
    { value: "quest", label: workshop ? t("A quest (a \"reason to go\" card)") : t("A quest"), disabled: !attach.quest.length },
    { value: "threat", label: t("A threat of its own") },
  ];
  const targets = attachKind === "threat" ? [] : attach[attachKind];

  async function save() {
    setBusy(true);
    setError("");
    try {
      const sent = await readWrite(t,
        fetch(clock ? `/api/campaigns/${campaignId}/dm/clocks/${clock.id}` : `/api/campaigns/${campaignId}/dm/clocks`, {
          method: clock ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            segments,
            attachKind,
            attachId: attachKind === "threat" ? "" : attachId,
            fills,
            pace,
            ...(offersPlaces || clock?.placeEffect
              ? { placeEffect: placeName ? { place: placeName, state: placeState, faction: placeWantsFaction ? placeFaction : "" } : null }
              : {}),
          }),
        }),
        t("That clock could not be saved."),
      );
      if (sent.error !== null) {
        setError(sent.unanswered ? `${sent.error} ${t("Your changes are kept here.", { context: "sb.keptHere" })}` : sent.error);
        return;
      }
      onDone(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel reveal space-y-2 rounded-lg p-2.5" data-clock-form="">
      <div className="flex items-center gap-2.5">
        <ClockFace segments={segments} filled={Math.min(segments, clock?.filled ?? 0)} size={40} label={t("A clock of {segments} segments", { segments })} />
        <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-[11px] text-stone-400">
          {t("Name")}
          <input
            value={name}
            onChange={(event) => setName(event.target.value.slice(0, CLOCK_NAME_MAX))}
            placeholder={t("The cult finishes the ritual")}
            className={panelField}
          />
        </label>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-[11px] text-stone-400">{t("Segments")}</legend>
        <div className={chipRow} data-pill-group="">
          {CLOCK_PRESETS.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={segments === size}
              data-on={segments === size ? "" : undefined}
              onClick={() => setSegments(size)}
              className={cn(chip, "min-h-10 min-w-10 rounded-md border border-stone-700", segments === size && chipOn)}
            >
              {size}
            </button>
          ))}
          <label className={cn(chip, "flex min-h-10 items-center gap-1.5 rounded-md border border-stone-700", custom && chipOn)}>
            {t("Other")}
            <input
              type="number"
              min={CLOCK_MIN_SEGMENTS}
              max={CLOCK_MAX_SEGMENTS}
              value={segments}
              onChange={(event) => setSegments(Math.min(CLOCK_MAX_SEGMENTS, Math.max(CLOCK_MIN_SEGMENTS, Math.round(Number(event.target.value)) || CLOCK_MIN_SEGMENTS)))}
              aria-label={t("Segments, from {min} to {max}", { min: CLOCK_MIN_SEGMENTS, max: CLOCK_MAX_SEGMENTS })}
              className="w-12 bg-transparent text-center tabular-nums outline-none"
            />
          </label>
        </div>
      </fieldset>
      {filter ? null : (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-0.5 text-[11px] text-stone-400">
            {t("Belongs to")}
            <Select<ClockAttachKind>
              value={attachKind}
              label={t("Belongs to")}
              onChange={(kind) => {
                setAttachKind(kind);
                setAttachId(kind === "threat" ? "" : attach[kind][0]?.id ?? "");
              }}
              options={kindOptions}
            />
          </label>
          {attachKind !== "threat" ? (
            <label className="reveal flex flex-col gap-0.5 text-[11px] text-stone-400">
              {attachKind === "faction" ? t("Which faction") : t("Which quest")}
              <Select
                value={attachId}
                label={attachKind === "faction" ? t("Which faction") : t("Which quest")}
                onChange={setAttachId}
                options={targets.map((entry) => ({ value: entry.id, label: entry.name }))}
              />
            </label>
          ) : null}
        </div>
      )}
      <label className="flex flex-col gap-0.5 text-[11px] text-stone-400">
        {t("When it fills")}
        <textarea
          value={fills}
          onChange={(event) => setFills(event.target.value.slice(0, CLOCK_FILLS_MAX))}
          rows={2}
          placeholder={t("The dead rise in Millbrook's churchyard.")}
          className={cn(panelField, "leading-5")}
        />
      </label>
      <label className="flex flex-col gap-0.5 text-[11px] text-stone-400">
        {t("What moves it")}
        <Select<ClockPace> value={pace} label={t("What moves it")} onChange={setPace} options={paceOptions} />
      </label>
      {offersPlaces ? (
        <fieldset className="space-y-1.5" data-clock-place="">
          <legend className="text-[11px] text-stone-400">{t("Then a place changes (optional)")}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-0.5 text-[11px] text-stone-400">
              {t("Which place")}
              <Select
                value={placeName}
                label={t("Which place")}
                onChange={setPlaceName}
                options={[{ value: "", label: t("No place changes") }, ...places.map((place) => ({ value: place.name, label: place.name }))]}
              />
            </label>
            {placeName ? (
              <label className="reveal flex flex-col gap-0.5 text-[11px] text-stone-400">
                {t("It becomes")}
                <Select<PlaceStateKind>
                  value={placeState}
                  label={t("It becomes")}
                  onChange={setPlaceState}
                  options={PLACE_STATES.map((value) => ({ value, label: placeStateLabel(t, { kind: value, factionName: "" }) }))}
                />
              </label>
            ) : null}
            {placeName && placeWantsFaction ? (
              <label className="reveal flex flex-col gap-0.5 text-[11px] text-stone-400">
                {t("By whom")}
                <Select
                  value={placeFaction}
                  label={t("By whom")}
                  onChange={setPlaceFaction}
                  options={[
                    ...(placeNeedsFaction ? [] : [{ value: "", label: attachKind === "faction" ? t("The clock's own faction") : t("Nobody named") }]),
                    ...attach.faction.map((faction) => ({ value: faction.name, label: faction.name })),
                  ]}
                />
              </label>
            ) : null}
          </div>
          <p className="text-[11px] leading-4 text-stone-500">{t("When the clock fills, the place changes on the map and in the news by itself.")}</p>
        </fieldset>
      ) : null}
      {/* The clock's own fields before each save, and who wrote them
          (src/lib/db/record-versions.ts): opening one fills the form. */}
      {clock ? (
        <EarlierVersions
          record={{ campaignId, kind: "clock", id: clock.id }}
          onOpen={(version) => {
            const data = version.data ?? {};
            if (typeof data.name === "string") setName(data.name);
            if (typeof data.segments === "number") setSegments(data.segments);
            if (data.attachKind === "faction" || data.attachKind === "quest" || data.attachKind === "threat") setAttachKind(data.attachKind);
            if (typeof data.attachId === "string") setAttachId(data.attachId);
            if (typeof data.fills === "string") setFills(data.fills);
            if (data.pace === "day" || data.pace === "week" || data.pace === "manual") setPace(data.pace);
            // The place it changed then, or that it changed none: a version
            // kept before versions held it leaves the form's as it is.
            if ("placeEffect" in data) {
              const effect = (data.placeEffect ?? null) as { place?: unknown; state?: unknown; faction?: unknown } | null;
              setPlaceName(typeof effect?.place === "string" ? effect.place : "");
              setPlaceState((PLACE_STATES as readonly string[]).includes(String(effect?.state)) ? (effect?.state as PlaceStateKind) : "held");
              setPlaceFaction(typeof effect?.faction === "string" ? effect.faction : "");
            }
          }}
        />
      ) : null}
      {error ? <PanelError className="text-[11px]">{error}</PanelError> : null}
      <div className="flex gap-1.5">
        <KitButton tone="primary" disabled={busy || !name.trim() || !fills.trim() || (attachKind !== "threat" && !attachId) || (offersPlaces && Boolean(placeName) && placeNeedsFaction && !placeFaction)} busy={busy} onClick={() => void save()} className="min-h-10">
          {busy ? null : <Check className="size-3.5" />} {clock ? t("Save the clock") : t("Make the clock")}
        </KitButton>
        <KitButton onClick={() => onDone(false)} className="min-h-10">
          <X className="size-3.5" /> {t("Cancel")}
        </KitButton>
      </div>
    </div>
  );
}
