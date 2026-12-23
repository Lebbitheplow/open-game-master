"use client";

import { StarterPicker } from "@/app/workshop/StarterPicker";
import { useState } from "react";
import { Loader2, Sparkles, Wand2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT, useTp } from "@/lib/locale";
import { Select } from "@/components/ui/Select";
import { Slider } from "@/components/ui/Slider";
import {
  DEFAULT_OVERWORLD_PARAMS,
  OVERWORLD_PARAM_LABELS,
  type OverworldParams,
} from "@/lib/overworld/logic";
import { OVERWORLD_SIZES, sizeLabel, sizeName, type OverworldSize } from "@/lib/overworld/features";
import type { OverworldData } from "@/app/campaigns/[campaignId]/overworldDraw";
import { hostOffers, offersStoryModel, useCapabilities } from "@/lib/use-capabilities";
import { NewRealm } from "@/app/campaigns/[campaignId]/RealmSettings";
import { DictateField } from "@/components/DictateField";
import { appendDictation } from "@/lib/dictation";
import { textKey } from "@/lib/language/text-logic";
import { placeRows } from "@/lib/overworld/places";
import type { SharedRecord } from "@/app/workshop/coauthors/SharedRecord";

// Authoring the region: describe it, roll seeds against it, name what you
// see, and write down what only you know.
//
// The order matters and is deliberate. Terrain is seeded value noise, so a
// description cannot become tiles; it becomes the five dials below, and then
// the DM rerolls seeds until the coastline falls somewhere they like. That
// is why "Roll another" sits next to the description rather than under it.
//
// The description box is the one step that needs a text model. Without one
// the dials, the reroll, the places and the notes all remain; only the
// reading of prose into dials is gone.

type Plan = {
  params: OverworldParams;
  places: Array<{ name: string; blurb: string }>;
  note: string;
};

export function OverworldAuthoring({
  campaignId,
  data,
  onData,
  realmId,
  onRealmMade,
  turn,
  onReread,
}: {
  campaignId: string;
  data: OverworldData;
  onData: (next: OverworldData) => void;
  // In a shared workshop: the turn on this map (SharedRecord.tsx), whose save
  // this sends, and the way to read the map again after a refused one.
  turn?: SharedRecord;
  onReread?: () => void;
  // The realm whose map this shapes (issue 1352); undefined on a host from
  // before realms, which takes the change as the party's.
  realmId?: string;
  // A realm was made here: the map turns to it.
  onRealmMade?: (realmId: string) => void;
}) {
  const t = useT();
  const tp = useTp();
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [params, setParams] = useState<OverworldParams>(
    (data.map.params as OverworldParams) ?? DEFAULT_OVERWORLD_PARAMS,
  );
  const [notes, setNotes] = useState(data.map.notes ?? "");
  // The size the next roll is made at. Resizing IS a reroll: the noise
  // field has no edges to extend, so the ground is rolled again and the
  // places keep their spots where the new ground allows.
  const [size, setSize] = useState<OverworldSize>({ width: data.map.width, height: data.map.height });
  const sizeId =
    OVERWORLD_SIZES.find((entry) => entry.width === size.width && entry.height === size.height)?.id ??
    "custom";
  const [placeName, setPlaceName] = useState("");
  const [placeBlurb, setPlaceBlurb] = useState("");
  // The bigger place a new one goes inside ("own" for a place of its own):
  // a vault's entrance added straight under the vault, and the one way to
  // file a place by keyboard where the region has no area list (a workshop).
  const [placeInside, setPlaceInside] = useState("own");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const capabilities = useCapabilities();
  const canDescribe = offersStoryModel(capabilities);
  const offersRealms = hostOffers(capabilities, "realms");

  // Returns the map the change made, or null when it did not land, so the
  // add-a-place form below can clear itself only on success and find the
  // place it made. Existing callers ignore the result.
  async function patch(body: Record<string, unknown>): Promise<OverworldData | null> {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/overworld`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(realmId === undefined ? body : { realmId, ...body }), ...(turn?.baseFields() ?? {}) }),
      });
      if (turn && (await turn.clashed(response, true))) {
        onReread?.();
        return null;
      }
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError((payload as { error?: string }).error ?? t("That did not work."));
        return null;
      }
      onData(payload as OverworldData);
      return payload as OverworldData;
    } finally {
      setBusy(false);
    }
  }

  // Manual place creation. The server has taken patch.places since the AI
  // describe flow shipped; only the UI never offered it outside that flow,
  // which left a DM unable to name a place without asking the model. A place
  // added here lands as a ghost marker and is anchored like any other.
  async function addPlace() {
    const name = placeName.trim();
    if (!name) {
      return;
    }
    const added = await patch({ places: [{ name, blurb: placeBlurb.trim() }] });
    if (!added) {
      return;
    }
    // Filed in a second step: a place is made by name, and filed by the id
    // the first answer gave it.
    const inside = placeInside === "own" ? "" : placeInside;
    const made = inside ? added.locations.find((location) => textKey(location.name) === textKey(name)) : null;
    if (made && !(await patch({ parent: { locationId: made.id, parentName: inside } }))) {
      return;
    }
    setPlaceName("");
    setPlaceBlurb("");
  }

  async function describe() {
    setBusy(true);
    setError("");
    setPlan(null);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/overworld/describe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError((payload as { error?: string }).error ?? t("The model had nothing for that."));
        return;
      }
      const described = (payload as { plan: Plan }).plan;
      setPlan(described);
      setParams(described.params);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="rounded-lg border border-stone-800 bg-stone-950/40 px-2.5 py-2"
      data-tour="region-shape"
    >
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center gap-1.5 text-left text-xs font-medium uppercase tracking-wide text-stone-500 hover:text-stone-300"
      >
        <Wand2 className="size-3.5" />
        {t("Shape the region")}
      </button>

      {open ? (
        <div className="reveal mt-2 space-y-2">
          {canDescribe ? (
            <>
              <textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={2}
                placeholder={t("A chain of islands off a storm coast, pine forest inland.")}
                className="w-full rounded-md border border-stone-700 bg-stone-950 px-2 py-1 text-sm text-stone-200"
              />
              <button
                type="button"
                disabled={busy || description.trim().length < 3}
                onClick={() => void describe()}
                className="flex items-center gap-1 rounded-md border border-stone-700 px-2 py-1 text-xs text-stone-300 hover:bg-stone-900 disabled:opacity-40"
              >
                {busy ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
                {t("Read it into the dials")}
              </button>
              {plan ? (
                <p className="reveal text-[11px] text-stone-500">
                  {plan.note || t("Dials set.")} {t("Reroll below until the coastline falls where you want it.")}
                </p>
              ) : null}
            </>
          ) : null}

          {(Object.keys(OVERWORLD_PARAM_LABELS) as Array<keyof OverworldParams>).map((key) => (
            <label key={key} className="flex items-center gap-2 text-[11px] text-stone-500">
              <span className="w-20 shrink-0">{t(OVERWORLD_PARAM_LABELS[key])}</span>
              <Slider
                min={0}
                max={100}
                value={Math.round(params[key] * 100)}
                onChange={(next) => setParams({ ...params, [key]: next / 100 })}
                label={t(OVERWORLD_PARAM_LABELS[key])}
                bubble={(percent) => `${percent}%`}
                className="min-w-0 flex-1"
              />
            </label>
          ))}

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busy} aria-busy={busy}
              onClick={() => void patch({ regenerate: true, params, ...size })}
              title={t("Reroll the terrain under these dials, at this size. Places, pins, lines and notes stay.")}
              className="rounded-md border border-amber-700 bg-amber-950/50 px-2 py-1 text-xs text-amber-100 disabled:opacity-40"
            >
              {t("Roll a world")}
            </button>
            <Select
              value={sizeId as string}
              label={t("Size of the next roll")}
              size="sm"
              onChange={(next) => {
                const preset = OVERWORLD_SIZES.find((entry) => entry.id === next);
                if (preset) {
                  setSize({ width: preset.width, height: preset.height });
                }
              }}
              options={[
                ...(sizeId === "custom" ? [{ value: "custom", label: sizeLabel(t, size) }] : []),
                ...OVERWORLD_SIZES.map((entry) => ({
                  value: entry.id as string,
                  label: t("{label} ({width} by {height})", { label: sizeName(t, entry.id), width: entry.width, height: entry.height }),
                })),
              ]}
            />
            {plan?.places.length ? (
              <button
                type="button"
                disabled={busy} aria-busy={busy}
                onClick={() => void patch({ places: plan.places })}
                className={cn(
                  "rounded-md border border-stone-700 px-2 py-1 text-xs text-stone-300",
                  "hover:bg-stone-900 disabled:opacity-40",
                )}
              >
                {tp("Add {count} place", "Add {count} places", { count: plan.places.length })}
              </button>
            ) : null}
          </div>
          {plan?.places.length ? (
            <ul className="reveal space-y-0.5 text-[11px] text-stone-500">
              {plan.places.map((place) => (
                <li key={place.name}>
                  <span className="text-stone-300">{place.name}</span>
                  {place.blurb ? ` ${place.blurb}` : ""}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="space-y-1">
            <span className="text-[11px] uppercase tracking-wide text-stone-500">{t("Add a place")}</span>
            <StarterPicker
              key={data.locations.length}
              kind="place"
              hint={t("A name and what a traveller would say. Put it where it belongs on the map after.")}
              draft={{ name: placeName, blurb: placeBlurb }}
              onChange={(next) => {
                setPlaceName(next.name);
                setPlaceBlurb(next.blurb);
              }}
              describe={(starter) => ({ name: starter.name, line: starter.blurb })}
              fill={(starter) => ({ name: starter.name.slice(0, 80), blurb: starter.blurb.slice(0, 300) })}
              save={{ name: placeName, build: () => (placeName.trim() ? { blurb: placeBlurb.trim() } : null) }}
            />
            <input
              value={placeName}
              maxLength={80}
              onChange={(event) => setPlaceName(event.target.value)}
              placeholder={t("The Salt Wharf")}
              className="w-full rounded-md border border-stone-700 bg-stone-950 px-2 py-1 text-sm text-stone-200"
            />
            <DictateField single label={t("What a traveller would say")} onTranscript={(text) => setPlaceBlurb((current) => appendDictation(current, text, 300))}>
              <input
                value={placeBlurb}
                maxLength={300}
                onChange={(event) => setPlaceBlurb(event.target.value)}
                placeholder={t("What a traveller would say about it (optional)")}
                className="w-full rounded-md border border-stone-700 bg-stone-950 px-2 py-1 text-sm text-stone-200"
              />
            </DictateField>
            {data.locations.length ? (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500">
                <span>{t("Part of")}</span>
                <Select
                  value={placeInside}
                  label={t("The bigger place it is part of")}
                  size="sm"
                  onChange={setPlaceInside}
                  options={[
                    { value: "own", label: t("Nothing: its own place on the map") },
                    ...placeRows(data.locations).map(({ location }) => ({ value: location.name, label: location.name })),
                  ]}
                />
              </div>
            ) : null}
            <button
              type="button"
              disabled={busy || !placeName.trim()}
              onClick={() => void addPlace()}
              className="rounded-md border border-stone-700 px-2 py-1 text-xs text-stone-300 hover:bg-stone-900 disabled:opacity-40"
            >
              {t("Put it on the map")}
            </button>
          </div>

          <div>
            <label htmlFor="region-notes" className="text-[11px] uppercase tracking-wide text-stone-500">
              {t("Notes on the region")}
            </label>
            {/* Typed notes save when the field lets go of focus; spoken ones
                save as they land, since no blur follows them. */}
            <DictateField
              label={t("Notes on the region")}
              className="mt-0.5"
              onTranscript={(text) => {
                const next = appendDictation(notes, text);
                setNotes(next);
                void patch({ notes: next });
              }}
            >
              <textarea
                id="region-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                onBlur={() => {
                  if (notes !== (data.map.notes ?? "")) {
                    void patch({ notes });
                  }
                }}
                rows={2}
                placeholder={t("What lies past the edge. Which roads are watched.")}
                className="w-full rounded-md border border-stone-700 bg-stone-950 px-2 py-1 text-sm text-stone-200"
              />
            </DictateField>
            <span className="text-[10px] text-stone-600">{t("Yours alone; players never see this.")}</span>
          </div>

          {offersRealms && onRealmMade ? <NewRealm campaignId={campaignId} onMade={onRealmMade} /> : null}

          {error ? <p className="motion-shake text-[11px] text-red-400">{error}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
