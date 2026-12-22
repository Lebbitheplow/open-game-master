"use client";

import { Check, Sun } from "lucide-react";
import { useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import { readWrite } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { PLACE_STATES, PLACE_WHY_MAX, type PlaceStateKind } from "@/lib/world/place-state-logic";
import { KitButton, PanelError, panelField } from "./PanelKit";
import { PLACE_STATE_ICONS, PlaceHistory, PlaceStateChip, placeStateLabel } from "./PlaceStateChip";
import type { SeatCharacter, SeatFaction, SeatPlace } from "./usePlaceStates";

// The GM says what has happened to a place (src/lib/world/place-changes.ts):
// one of six states or at peace, the faction behind it picked from the
// campaign's own, and why in a line. Opened from the place's menu in the Map
// tab. The same path an arc's rung and a filled clock take, so the history,
// the news and the region map follow. Whether the party knows is not asked:
// it knows when it stands there, and otherwise when word reaches it or the
// GM lets it hear from the News.
//
// Who did it is asked, with the world as the answer already picked: when the
// GM picks the party (or one character of it), the party's standing moves by
// itself with the factions that had a stake in the place
// (src/lib/world/place-credit-logic.ts), and the party knows of the change at
// once, since it was their doing. A pick, never a text box: the party and its
// characters are the table's own.

// The pick's values: the world (or the faction named above), the whole
// party, or one character by id.
const BY_WORLD = "world";
const BY_PARTY = "party";
const byCharacter = (id: string) => `character:${id}`;

export function PlaceStateDialog({
  campaignId,
  place,
  record,
  factions,
  characters,
  open,
  onOpenChange,
}: {
  campaignId: string;
  place: { id: string; name: string };
  record: SeatPlace | null;
  factions: SeatFaction[];
  characters: SeatCharacter[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const current = record?.state ?? null;
  const [kind, setKind] = useState<PlaceStateKind | null>(current?.kind ?? null);
  const [factionId, setFactionId] = useState(current?.factionId ?? factions[0]?.id ?? "");
  const [why, setWhy] = useState("");
  const [who, setWho] = useState(BY_WORLD);
  // An older host keeps no cause: the pick is not shown there.
  const creditOffered = hostOffers(useCapabilities(), "placeCredit");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // A faction can stand behind a hold, a siege or a razing; a ruin, a plague
  // and an empty village need nobody named.
  const wantsFaction = kind === "held" || kind === "besieged" || kind === "razed";
  const needsFaction = kind === "held";

  async function save() {
    setBusy(true);
    setError("");
    try {
      const sent = await readWrite(
        t,
        fetch(`/api/campaigns/${campaignId}/places/${place.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind,
            factionId: wantsFaction ? factionId : "",
            why,
            ...(creditOffered
              ? { cause: who === BY_PARTY ? { kind: "party" } : who === BY_WORLD ? { kind: "world" } : { kind: "characters", ids: [who.slice("character:".length)] } }
              : {}),
          }),
        }),
        t("That change could not be saved."),
      );
      if (sent.error !== null) {
        setError(sent.error);
        return;
      }
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  }

  // Without the party, it was the faction named above when there is one.
  const behind = wantsFaction ? factions.find((faction) => faction.id === factionId)?.name ?? "" : "";
  const whoOptions = [
    { value: BY_WORLD, label: behind ? t("{faction}, without the party", { faction: behind }) : t("The world on its own") },
    { value: BY_PARTY, label: t("The party") },
    // One hero is the party: naming them alone says nothing more.
    ...(characters.length > 1 ? characters.map((character) => ({ value: byCharacter(character.id), label: t("{name} alone", { name: character.name }) })) : []),
  ];

  const options: Array<{ value: PlaceStateKind | null; label: string }> = [
    { value: null, label: t("At peace") },
    ...PLACE_STATES.map((value) => ({ value, label: placeStateLabel(t, { kind: value, factionName: "" }) })),
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("What has happened to {name}?", { name: place.name })}>
      <div className="space-y-2.5" data-testid="place-state-dialog">
        {current ? <PlaceStateChip state={current} /> : null}
        <div role="radiogroup" aria-label={t("What {name} is now", { name: place.name })} className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {options.map((option) => {
            const Icon = option.value ? PLACE_STATE_ICONS[option.value] : Sun;
            const chosen = kind === option.value;
            return (
              <button
                key={option.value ?? "peace"}
                type="button"
                role="radio"
                aria-checked={chosen}
                onClick={() => setKind(option.value)}
                className={cn(
                  "pk-tap flex min-h-10 items-center gap-2 rounded-md border px-2 py-1.5 text-left text-sm motion-press focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400",
                  chosen ? "border-amber-500/50 bg-amber-400/10 text-amber-100" : "border-stone-700/60 text-stone-300 hover:bg-stone-900/70",
                )}
              >
                <Icon className={cn("size-4 shrink-0", chosen ? "text-amber-300" : "text-stone-500")} aria-hidden="true" />
                {option.label}
              </button>
            );
          })}
        </div>
        {wantsFaction ? (
          factions.length ? (
            <label className="reveal flex flex-col gap-0.5 text-[11px] text-stone-400">
              {needsFaction ? t("Held by") : t("By whom (if anyone)")}
              <Select
                value={factionId}
                label={needsFaction ? t("Held by") : t("By whom (if anyone)")}
                onChange={setFactionId}
                options={[
                  ...(needsFaction ? [] : [{ value: "", label: t("Nobody named") }]),
                  ...factions.map((faction) => ({ value: faction.id, label: faction.name })),
                ]}
              />
            </label>
          ) : needsFaction ? (
            <p className="reveal text-xs text-stone-400">{t("Add a faction in Party, Factions first: a place is held by someone.")}</p>
          ) : null
        ) : null}
        <label className="flex flex-col gap-0.5 text-[11px] text-stone-400">
          {t("Why, in a line (the party reads it when they hear)")}
          <input
            value={why}
            onChange={(event) => setWhy(event.target.value.slice(0, PLACE_WHY_MAX))}
            placeholder={t("The garrison opened the gates at night.")}
            className={panelField}
          />
        </label>
        {creditOffered ? (
          <div className="flex flex-col gap-0.5 text-[11px] text-stone-400" data-testid="place-cause">
            <label className="flex flex-col gap-0.5">
              {t("Who did it")}
              <Select value={who} label={t("Who did it")} onChange={setWho} options={whoOptions} />
            </label>
            <p key={who === BY_WORLD ? "world" : "party"} className="reveal text-stone-500">
              {who === BY_WORLD
                ? t("Pick the party when it was their doing: their standing with the factions involved then moves by itself.")
                : t("The party knows of it at once, and its standing moves with the factions that had a stake in {name}.", { name: place.name })}
            </p>
          </div>
        ) : null}
        {error ? <PanelError className="reveal text-[11px]">{error}</PanelError> : null}
        <KitButton
          tone="primary"
          disabled={busy || (needsFaction && !factionId) || (kind === (current?.kind ?? null) && (!wantsFaction || factionId === (current?.factionId ?? "")))}
          busy={busy}
          onClick={() => void save()}
          className="min-h-10"
        >
          {busy ? null : <Check className="size-3.5" />} {t("Save what happened")}
        </KitButton>
        {record?.history.length ? <PlaceHistory history={record.history} /> : null}
      </div>
    </Dialog>
  );
}
