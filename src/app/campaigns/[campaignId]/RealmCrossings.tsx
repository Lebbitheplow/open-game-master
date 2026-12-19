"use client";

import { hasPlural } from "@/lib/i18n/translate";
import { pluralOf } from "@/lib/messages-logic";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { compareNames } from "@/lib/language/text-logic";
import { useT } from "@/lib/locale";
import { GameIcon } from "@/components/ui/GameIcon";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { Select } from "@/components/ui/Select";
import { crossingFloorMiles, crossingRefusal, type CrossingKind } from "@/lib/realms/realm-logic";
import { crossingHasMiles, realmTree, type RealmEntry } from "@/lib/realms/realm-screen-logic";
import { KitButton, PanelError, SettingToggle, panelField } from "./PanelKit";
import { crossingGlyph, crossingKindOptions, exitLabel, realmLabel } from "@/app/campaigns/[campaignId]/realmWords";
import { realmRequest, type CrossingEntry } from "@/app/campaigns/[campaignId]/useRealms";

// The ways between the realm on screen and the others (issue 1352), for
// whoever steers the story: a sea route, an overland pass, a portal or a
// teleportation circle, each with a place at either end. The SRD decides
// which kinds may join which lands (no ship sails to another plane), so a
// kind that cannot is offered greyed with the reason; a voyage or a pass is
// never shorter than its floor, which the server holds too.

type Draft = {
  kind: CrossingKind;
  toRealm: string;
  here: string;
  there: string;
  miles: number;
  requirement: string;
  known: boolean;
};

export function RealmCrossings({
  campaignId,
  realmId,
  realms,
  crossings,
  placeNames,
  onChanged,
}: {
  campaignId: string;
  realmId: string;
  realms: RealmEntry[];
  crossings: CrossingEntry[];
  placeNames: string[];
  onChanged: () => void;
}) {
  const t = useT();
  // "new" for the add form, a crossing's id while it is edited.
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const mine = crossings.filter((crossing) => crossing.fromRealm === realmId || crossing.toRealm === realmId);
  const others = realmTree(realms).filter(({ realm }) => realm.id !== realmId);

  async function remove(id: string) {
    setError("");
    const removed = await realmRequest(`/api/campaigns/${campaignId}/realms/crossings/${encodeURIComponent(id)}`, "DELETE");
    if ("error" in removed) {
      setError(removed.error);
      return;
    }
    onChanged();
  }

  return (
    <div className="space-y-1.5" data-testid="realm-crossings">
      <span className="text-[11px] uppercase tracking-wide text-stone-500">{t("Ways to other realms")}</span>
      {mine.length ? (
        <ul className="space-y-1">
          {mine.map((crossing) => {
            const outbound = crossing.fromRealm === realmId;
            const other = outbound ? crossing.toRealm : crossing.fromRealm;
            const here = outbound ? crossing.fromPlace : crossing.toPlace;
            const there = outbound ? crossing.toPlace : crossing.fromPlace;
            const otherName = realms.find((realm) => realm.id === other)?.name ?? "";
            return (
              <li key={crossing.id} className="live-in space-y-1 rounded-md border border-stone-800 px-2 py-1.5 text-xs text-stone-300">
                <div className="flex flex-wrap items-center gap-1.5">
                  <GameIcon icon={{ kind: "glyph", key: crossingGlyph(crossing.kind) }} size="size-4" className="shrink-0" />
                  <span className="font-semibold text-stone-200">{exitLabel(t, { kind: crossing.kind, toRealm: other, toRealmName: otherName })}</span>
                  <span className="text-stone-500">
                    {[here || t("no place here yet"), there || t("no place there yet"), crossingHasMiles(crossing.kind) ? (hasPlural(t.locale, "{miles} mile", "{miles} miles") ? pluralOf(t)("{miles} mile", "{miles} miles", { count: crossing.miles, miles: crossing.miles }) : t("{miles} miles", { miles: crossing.miles })) : "", crossing.known ? t("known to the party") : ""]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span className="ml-auto flex items-center gap-1">
                    <KitButton onClick={() => setEditing(editing === crossing.id ? null : crossing.id)} aria-expanded={editing === crossing.id}>
                      {t("Edit")}
                    </KitButton>
                    <KitButton tone="danger" onClick={() => void remove(crossing.id)}>
                      {t("Remove")}
                    </KitButton>
                  </span>
                </div>
                {editing === crossing.id ? (
                  <CrossingForm
                    campaignId={campaignId}
                    realmId={realmId}
                    realms={realms}
                    placeNames={placeNames}
                    existing={{ crossing, draft: { kind: crossing.kind, toRealm: other, here, there, miles: crossing.miles, requirement: crossing.requirement ?? "", known: crossing.known } }}
                    onDone={() => {
                      setEditing(null);
                      onChanged();
                    }}
                    onCancel={() => setEditing(null)}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-[11px] text-stone-500">{t("No way leads from here to another realm yet.")}</p>
      )}
      {editing === "new" ? (
        <CrossingForm
          campaignId={campaignId}
          realmId={realmId}
          realms={realms}
          placeNames={placeNames}
          existing={null}
          firstOther={others[0]?.realm.id ?? ""}
          onDone={() => {
            setEditing(null);
            onChanged();
          }}
          onCancel={() => setEditing(null)}
        />
      ) : others.length ? (
        <KitButton onClick={() => setEditing("new")} data-testid="crossing-add">
          {t("Add a way to another realm")}
        </KitButton>
      ) : null}
      {error ? <PanelError className="reveal">{error}</PanelError> : null}
    </div>
  );
}

function CrossingForm({
  campaignId,
  realmId,
  realms,
  placeNames,
  existing,
  firstOther = "",
  onDone,
  onCancel,
}: {
  campaignId: string;
  realmId: string;
  realms: RealmEntry[];
  placeNames: string[];
  existing: { crossing: CrossingEntry; draft: Draft } | null;
  firstOther?: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState<Draft>(
    () => existing?.draft ?? { kind: "sea", toRealm: firstOther, here: "", there: "", miles: 0, requirement: "", known: false },
  );
  const [therePlaces, setTherePlaces] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const to = realms.find((realm) => realm.id === draft.toRealm) ?? null;
  const floor = crossingFloorMiles(draft.kind, to?.kind ?? "realm");
  const miles = Math.max(floor, draft.miles);

  // The places on the other realm's map, read from its own view of the map.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/overworld?realm=${encodeURIComponent(draft.toRealm)}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { locations?: Array<{ name: string }> } | null) => {
        if (!cancelled) setTherePlaces((payload?.locations ?? []).map((location) => location.name));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [campaignId, draft.toRealm]);

  const kinds = useMemo(
    () =>
      crossingKindOptions(t).map((option) => {
        const refusal = crossingRefusal(realms, option.value, realmId, draft.toRealm);
        return refusal ? { ...option, disabled: true, hint: refusal } : option;
      }),
    [draft.toRealm, realmId, realms, t],
  );
  const placeOptions = (names: string[]) => [
    { value: "", label: t("No place named yet") },
    ...[...new Set(names)].sort(compareNames).map((name) => ({ value: name, label: name })),
  ];

  async function save() {
    setBusy(true);
    setError("");
    const ends = existing && existing.crossing.fromRealm !== realmId
      ? { fromPlace: draft.there, toPlace: draft.here }
      : { fromPlace: draft.here, toPlace: draft.there };
    const body = {
      ...ends,
      ...(crossingHasMiles(draft.kind) ? { miles } : {}),
      requirement: crossingHasMiles(draft.kind) ? "" : draft.requirement.trim(),
      known: draft.known,
    };
    const saved = existing
      ? await realmRequest(`/api/campaigns/${campaignId}/realms/crossings/${encodeURIComponent(existing.crossing.id)}`, "PATCH", body)
      : await realmRequest(`/api/campaigns/${campaignId}/realms/crossings`, "POST", { ...body, kind: draft.kind, fromRealm: realmId, toRealm: draft.toRealm });
    setBusy(false);
    if ("error" in saved) {
      setError(saved.error);
      return;
    }
    onDone();
  }

  const field = "block space-y-0.5";
  const caption = "text-[11px] text-stone-400";
  const refused = crossingRefusal(realms, draft.kind, realmId, draft.toRealm);
  return (
    <div className="reveal space-y-2 rounded-md border border-stone-800 p-2" data-testid="crossing-form">
      {existing ? null : (
        <>
          <div className={field}>
            <span className={caption}>{t("Leads to")}</span>
            <Select
              value={draft.toRealm}
              label={t("Leads to")}
              size="sm"
              className="w-full"
              options={realmTree(realms)
                .filter(({ realm }) => realm.id !== realmId)
                .map(({ realm, depth }) => ({ value: realm.id, label: `${" ".repeat(depth)}${realmLabel(t, realm)}` }))}
              onChange={(toRealm) => setDraft({ ...draft, toRealm, there: "" })}
            />
          </div>
          <div className={field}>
            <span className={caption}>{t("Kind of way")}</span>
            <Select value={draft.kind} options={kinds} label={t("Kind of way")} size="sm" className="w-full" onChange={(kind) => setDraft({ ...draft, kind })} />
          </div>
        </>
      )}
      <div className={field}>
        <span className={caption}>{t("The place it leaves from here")}</span>
        <Select value={draft.here} options={placeOptions(placeNames)} label={t("The place it leaves from here")} size="sm" className="w-full" onChange={(here) => setDraft({ ...draft, here })} />
      </div>
      <div className={field}>
        <span className={caption}>{t("The place it arrives at there")}</span>
        <Select value={draft.there} options={placeOptions(therePlaces)} label={t("The place it arrives at there")} size="sm" className="w-full" onChange={(there) => setDraft({ ...draft, there })} />
      </div>
      {crossingHasMiles(draft.kind) ? (
        <div className={field}>
          <span className={caption}>{t("Miles")}</span>
          <NumberStepper value={miles} min={floor} max={100_000} step={10} size="sm" label={t("Miles")} onChange={(next) => setDraft({ ...draft, miles: next })} />
          <span className="block text-[10px] leading-4 text-stone-500">{t("At least {miles} miles for this kind of way. Every voyage on it takes these miles.", { miles: floor })}</span>
        </div>
      ) : (
        <label className={field}>
          <span className={caption}>{t("What it asks of travellers (optional)")}</span>
          <input value={draft.requirement} maxLength={200} onChange={(event) => setDraft({ ...draft, requirement: event.target.value })} className={cn(panelField, "w-full")} />
        </label>
      )}
      <SettingToggle on={draft.known} onToggle={() => setDraft({ ...draft, known: !draft.known })}>
        {t("The party knows this way")}
      </SettingToggle>
      <div className="flex flex-wrap items-center gap-1.5">
        <KitButton disabled={busy || (!existing && Boolean(refused))} busy={busy} onClick={() => void save()}>
          {existing ? t("Save") : t("Add the way")}
        </KitButton>
        <KitButton tone="link" onClick={onCancel}>
          {t("Cancel")}
        </KitButton>
      </div>
      {!existing && refused ? <p className="text-[11px] text-amber-300/80">{refused}</p> : null}
      {error ? <PanelError className="reveal">{error}</PanelError> : null}
    </div>
  );
}
