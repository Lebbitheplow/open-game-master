"use client";

import { realmErrorDisplay } from "@/lib/i18n/realm-display-logic";

import { useState } from "react";
import { Settings2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { GameIcon } from "@/components/ui/GameIcon";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";
import { DictateField } from "@/components/DictateField";
import { appendDictation } from "@/lib/dictation";
import type { RealmKind } from "@/lib/realms/realm-logic";
import { DANGER_PRESETS, dangerPresetOf, partOfChoices, type DangerPreset } from "@/lib/realms/realm-screen-logic";
import { KitButton, PanelError, SettingToggle, panelField } from "./PanelKit";
import { climateOptions, realmKindOptions, realmLabel } from "@/app/campaigns/[campaignId]/realmWords";
import { RealmCrossings } from "@/app/campaigns/[campaignId]/RealmCrossings";
import { realmPath, realmRequest, useRealms } from "@/app/campaigns/[campaignId]/useRealms";

// Whoever steers the story sets up the realms on the region map (issue 1352):
// a new realm from the map's authoring tools, and, once a table spans more
// than one, the settings of the realm on screen and the ways between it and
// the others. Nothing here reaches the campaign creator: realms appear when
// the story needs them.

// "New realm": a name and a kind of land, and the map turns to it.
export function NewRealm({ campaignId, onMade }: { campaignId: string; onMade: (realmId: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<RealmKind>("continent");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function make() {
    setBusy(true);
    setError("");
    const made = await realmRequest(`/api/campaigns/${campaignId}/realms`, "POST", { name: name.trim(), kind });
    setBusy(false);
    if ("error" in made) {
      setError(made.error);
      return;
    }
    const realm = made.data.realm as { id?: string } | undefined;
    setOpen(false);
    setName("");
    if (typeof realm?.id === "string") {
      onMade(realm.id);
    }
  }

  if (!open) {
    return (
      <KitButton onClick={() => setOpen(true)} className="inline-flex items-center gap-1" data-testid="new-realm">
        <GameIcon icon={{ kind: "glyph", key: "system-world" }} size="size-4" />
        {t("New realm")}
      </KitButton>
    );
  }
  return (
    <div className="reveal space-y-1.5 rounded-md border border-stone-800 p-2" data-testid="new-realm-form">
      <span className="text-[11px] uppercase tracking-wide text-stone-500">{t("New realm")}</span>
      <p className="text-[11px] leading-4 text-stone-500">
        {t("Another land with a map of its own: a continent over the sea, an island, a plane. The players learn of it when the party gets there, or when you mark it known.")}
      </p>
      <label className="block space-y-0.5">
        <span className="text-[11px] text-stone-400">{t("Name")}</span>
        <input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} className={cn(panelField, "w-full")} />
      </label>
      <div className="space-y-0.5">
        <span className="text-[11px] text-stone-400">{t("What kind of land")}</span>
        <Select value={kind} options={realmKindOptions(t)} label={t("What kind of land")} size="sm" onChange={setKind} className="w-full" />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <KitButton disabled={busy || !name.trim()} busy={busy} onClick={() => void make()}>
          {t("Make the realm")}
        </KitButton>
        <KitButton tone="link" onClick={() => setOpen(false)}>
          {t("Cancel")}
        </KitButton>
      </div>
      {error ? <PanelError className="reveal">{realmErrorDisplay(error, t.locale)}</PanelError> : null}
    </div>
  );
}

// The realm on screen: its name, kind, where it sits, its sky, its danger,
// what it feels like, whether the players know of it, and its ways out.
export function RealmSettings({
  campaignId,
  realmId,
  realmsKey,
  placeNames,
}: {
  campaignId: string;
  realmId: string;
  realmsKey: number;
  // Every place on this realm's map, for the ways out to start from.
  placeNames: string[];
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // A save reads the realms again at once, ahead of the realms_updated ping.
  const [reread, setReread] = useState(0);
  const view = useRealms(campaignId, realmsKey + reread);
  const [draft, setDraft] = useState<{ name?: string; flavor?: string }>({});
  const [custom, setCustom] = useState(false);
  const [error, setError] = useState("");
  // Removing a realm asks once more before it goes: its ways out go with it.
  const [removing, setRemoving] = useState(false);
  const realm = view?.realms.find((entry) => entry.id === realmId) ?? null;
  if (!view || !realm) {
    return null;
  }

  async function save(patch: Record<string, unknown>) {
    setError("");
    const saved = await realmRequest(realmPath(campaignId, realmId), "PATCH", patch);
    if ("error" in saved) {
      setError(saved.error);
      return false;
    }
    setReread((count) => count + 1);
    return true;
  }

  // The server refuses while a place still lies in the realm or another
  // realm is part of it, and says which; the map then falls back to the
  // party's realm on the realms_updated ping.
  async function remove() {
    setError("");
    const removed = await realmRequest(realmPath(campaignId, realmId), "DELETE");
    setRemoving(false);
    if ("error" in removed) {
      setError(removed.error);
      return;
    }
    setReread((count) => count + 1);
  }

  const danger = realm.danger ?? 100;
  const preset: DangerPreset = custom ? "custom" : dangerPresetOf(danger);
  const presetLabel: Record<DangerPreset, string> = {
    calm: t("Calm", { context: "realm.danger" }),
    usual: t("Usual", { context: "realm.danger" }),
    perilous: t("Perilous", { context: "realm.danger" }),
    deadly: t("Deadly", { context: "realm.danger" }),
    custom: t("Custom"),
  };
  const parents = partOfChoices(view.realms, realmId);
  const field = "block space-y-0.5";
  const caption = "text-[11px] text-stone-400";

  return (
    <section className="rounded-lg border border-stone-800 bg-stone-950/40 px-2.5 py-2" data-testid="realm-settings">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="pk-tap flex w-full items-center gap-1.5 text-left text-xs font-medium uppercase tracking-wide text-stone-500 hover:text-stone-300"
      >
        <Settings2 className="size-3.5" aria-hidden="true" />
        {t("Settings of {realm}", { realm: realmLabel(t, realm) })}
      </button>
      {open ? (
        <div className="reveal mt-2 space-y-2.5">
          <label className={field}>
            <span className={caption}>{t("Name")}</span>
            <input
              value={draft.name ?? realm.name}
              maxLength={80}
              placeholder={realm.id === "" ? t("Home", { context: "realm.home" }) : undefined}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              onBlur={() => {
                if (draft.name !== undefined && draft.name.trim() !== realm.name) {
                  void save({ name: draft.name.trim() }).then((ok) => ok && setDraft((current) => ({ ...current, name: undefined })));
                }
              }}
              className={cn(panelField, "w-full")}
            />
          </label>
          <div className={field}>
            <span className={caption}>{t("What kind of land")}</span>
            <Select value={realm.kind} options={realmKindOptions(t)} label={t("What kind of land")} size="sm" className="w-full" onChange={(kind) => void save({ kind })} />
          </div>
          {realm.id !== "" ? (
            <div className={field}>
              <span className={caption}>{t("Part of")}</span>
              <Select
                value={realm.parentId}
                label={t("Part of")}
                size="sm"
                className="w-full"
                options={[{ value: "", label: t("Stands on its own") }, ...parents.map((entry) => ({ value: entry.id, label: realmLabel(t, entry) }))]}
                onChange={(parentId) => void save({ parentId })}
              />
            </div>
          ) : null}
          <div className={field}>
            <span className={caption}>{t("Weather")}</span>
            <Select value={realm.climate ?? ""} options={climateOptions(t)} label={t("Weather")} size="sm" className="w-full" onChange={(climate) => void save({ climate })} />
          </div>
          <div className={field}>
            <span className={caption}>{t("Danger on the road")}</span>
            <SegmentedControl
              size="sm"
              label={t("Danger on the road")}
              // Five words do not fit the side panel's width on one line in
              // the control's capitals: they wrap rather than hide two
              // choices behind a scroll.
              className="w-full flex-wrap"
              optionClassName="pk-tap flex-none min-w-max"
              value={preset}
              options={([...DANGER_PRESETS.map((entry) => entry.id), "custom"] as DangerPreset[]).map((id) => ({ value: id, label: presetLabel[id] }))}
              onChange={(id) => {
                setCustom(id === "custom");
                const value = DANGER_PRESETS.find((entry) => entry.id === id)?.value;
                if (value !== undefined && value !== danger) {
                  void save({ danger: value });
                }
              }}
            />
            {preset === "custom" ? (
              <NumberStepper value={danger} min={0} max={400} step={10} size="sm" suffix="%" label={t("Danger, against the campaign's usual")} onChange={(value) => void save({ danger: value })} className="reveal mt-1" />
            ) : null}
            <span className="block text-[10px] leading-4 text-stone-500">{t("How often trouble finds the party on the road here, against the campaign's usual.")}</span>
          </div>
          <div className={field}>
            <label htmlFor={`realm-flavor-${realm.id || "home"}`} className={caption}>{t("What this land looks and feels like")}</label>
            <DictateField
              label={t("What this land looks and feels like")}
              onTranscript={(text) => {
                const next = appendDictation(draft.flavor ?? realm.flavor ?? "", text, 600);
                setDraft({ ...draft, flavor: next });
                void save({ flavor: next });
              }}
            >
              <textarea
                id={`realm-flavor-${realm.id || "home"}`}
                value={draft.flavor ?? realm.flavor ?? ""}
                maxLength={600}
                rows={2}
                onChange={(event) => setDraft({ ...draft, flavor: event.target.value })}
                onBlur={() => {
                  if (draft.flavor !== undefined && draft.flavor !== (realm.flavor ?? "")) {
                    void save({ flavor: draft.flavor }).then((ok) => ok && setDraft((current) => ({ ...current, flavor: undefined })));
                  }
                }}
                className={cn(panelField, "w-full")}
              />
            </DictateField>
            <span className="block text-[10px] leading-4 text-stone-500">{t("The GM and the pictures read this while the party is here.")}</span>
          </div>
          {realm.id !== "" ? (
            <SettingToggle on={Boolean(realm.discovered)} onToggle={() => void save({ discovered: !realm.discovered })}>
              {t("Known to the players")}
            </SettingToggle>
          ) : null}
          <RealmCrossings
            campaignId={campaignId}
            realmId={realmId}
            realms={view.realms}
            crossings={view.crossings}
            placeNames={placeNames}
            onChanged={() => setReread((count) => count + 1)}
          />
          {realm.id !== "" ? (
            removing ? (
              <div className="reveal flex flex-wrap items-center gap-1.5 text-xs text-stone-300" role="group" aria-label={t("Remove {realm}?", { realm: realmLabel(t, realm) })}>
                <span>{t("Remove {realm}? Its ways out go with it. A realm with places in it stays until they are moved.", { realm: realmLabel(t, realm) })}</span>
                <KitButton tone="danger" onClick={() => void remove()}>
                  {t("Remove")}
                </KitButton>
                <KitButton onClick={() => setRemoving(false)}>{t("Keep it")}</KitButton>
              </div>
            ) : (
              <KitButton tone="danger" onClick={() => setRemoving(true)}>
                {t("Remove this realm")}
              </KitButton>
            )
          ) : null}
          {error ? <PanelError className="reveal">{realmErrorDisplay(error, t.locale)}</PanelError> : null}
        </div>
      ) : null}
    </section>
  );
}
