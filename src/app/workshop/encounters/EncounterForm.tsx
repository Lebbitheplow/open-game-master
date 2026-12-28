"use client";

import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { SectionHead } from "@/components/ui/SectionHead";
import { Select } from "@/components/ui/Select";
import { Field } from "@/app/workshop/kit";
import { sceneOptions } from "@/lib/ambience/catalog";
import { formatRoster, rosterSummary, TEMPLATE_HINT_MAX, TEMPLATE_NAME_MAX, TEMPLATE_NOTES_MAX } from "@/lib/dm/encounter-template-logic";
import { MonsterRosterPicker } from "@/app/campaigns/[campaignId]/MonsterRosterPicker";
import { EncounterExtras } from "@/app/workshop/encounters/EncounterExtras";
import { FillFromFaction } from "@/app/workshop/encounters/FillFromFaction";
import type { EncounterDraft, MapOption } from "@/app/workshop/encounters/types";
import { DictateField } from "@/components/DictateField";
import { appendDictation } from "@/lib/dictation";
import { useT } from "@/lib/locale";
import { StarterPicker } from "@/app/workshop/StarterPicker";
import { EarlierVersions } from "@/app/workshop/EarlierVersions";
import { normalizeTemplateExtras, parseRoster } from "@/lib/dm/encounter-template-logic";
import { fightStarterOf } from "@/lib/workshop/starters/saved-logic";

// The prepared-encounter form: a name, the roster (picked or typed), where it
// happens, which map, and the notes. Split out of DmEncounterPrepPanel so
// the workshop can show the same fields in a sheet over a row; the "card"
// variant is byte-for-byte what the DM console has always shown under its
// list, and the "sheet" variant is the same fields without the frame,
// because the sheet is the frame.

const field = ui.input;

export function EncounterForm({
  campaignId,
  value,
  onChange,
  maps,
  busy,
  submitLabel,
  onSubmit,
  variant = "card",
  fresh = false,
  recordId,
}: {
  campaignId: string;
  value: EncounterDraft;
  onChange: (next: EncounterDraft) => void;
  maps: MapOption[];
  busy: boolean;
  submitLabel: string;
  onSubmit: () => void;
  variant?: "card" | "sheet";
  // A fight not prepared yet, which can start from a ready-made one.
  fresh?: boolean;
  // A saved fight: its earlier versions open into the form
  // (src/lib/db/record-versions.ts).
  recordId?: string;
}) {
  const t = useT();
  const set = (patch: Partial<EncounterDraft>) => onChange({ ...value, ...patch });
  return (
    <section
      className={cn(
        variant === "card"
          ? "panel space-y-2 rounded-xl p-3"
          : "space-y-2",
      )}
    >
      <SectionHead title={t("The fight")} glyph="system-encounters" className="mb-1" />
      {(
        <StarterPicker
          kind="fight"
          pickable={fresh}
          save={{ name: value.name, build: () => fightStarterOf(value) }}
          hint={t("Each is a fair fight for four heroes of the level it names. Change anything before you prepare it.")}
          draft={value}
          onChange={onChange}
          // A fight of your own names no level: it was fair for the party you
          // made it for, which the line cannot know.
          describe={(starter) => ({ name: starter.name, line: starter.id.startsWith("yours:") ? rosterSummary(starter.enemies) : t("Level {level}: {who}", { level: starter.level, who: rosterSummary(starter.enemies) }) })}
          fill={(starter) => ({ ...value, name: starter.name, enemies: formatRoster(starter.enemies), battlefield: starter.battlefield, scene: starter.scene, notes: starter.notes })}
        />
      )}
      <input
        value={value.name}
        maxLength={TEMPLATE_NAME_MAX}
        onChange={(event) => set({ name: event.target.value })}
        placeholder={t("Ambush at the ford")}
        aria-label={t("Encounter name")}
        className={field}
      />
      <SectionHead title={t("Who is in it")} glyph="system-bestiary" className="mb-1 pt-1" />
      <div data-tour="encounters-picker">
        <MonsterRosterPicker
          campaignId={campaignId}
          roster={value.enemies}
          onChange={(enemies) => set({ enemies })}
        />
      </div>
      <FillFromFaction campaignId={campaignId} value={value} onChange={onChange} />
      <textarea
        value={value.enemies}
        onChange={(event) => set({ enemies: event.target.value })}
        rows={3}
        placeholder={t("goblin x4\nhobgoblin")}
        aria-label={t("Roster", { context: "workshop.encounters.rosterAria" })}
        className={field}
      />
      <p className="text-[11px] text-stone-500">
        {t("One per line, name or slug, optional xN. The same shorthand Start a fight takes, so picking above and typing here are the same thing.")}
      </p>
      <SectionHead title={t("Where it happens")} glyph="system-maps" className="mb-1 pt-1" />
      <input
        value={value.battlefield}
        maxLength={TEMPLATE_HINT_MAX}
        onChange={(event) => set({ battlefield: event.target.value })}
        placeholder={t("a rope bridge over a gorge")}
        aria-label={t("Battlefield")}
        className={field}
      />
      {/* The box stops taking letters at the cap; say so, or it reads as a
          stuck keyboard. */}
      {value.battlefield.length >= TEMPLATE_HINT_MAX ? <p role="status" className="text-[11px] text-amber-400">{t("Up to {max} characters.", { max: TEMPLATE_HINT_MAX })}</p> : null}
      <Field label={t("Kind of ground")}>
        <Select
          label={t("Kind of ground")}
          value={value.scene}
          onChange={(scene) => set({ scene })}
          options={[{ value: "", label: t("Where the party is") }, ...sceneOptions()]}
        />
      </Field>
      <div data-tour="encounters-map">
        <Field label={t("On which map")}>
          <Select
            label={t("On which map")}
            value={value.mapId}
            onChange={(mapId) => set({ mapId })}
            options={[
              { value: "", label: t("Generator's choice"), icon: { kind: "glyph", key: "die-d20" } },
              ...maps.map((map) => ({ value: map.id, label: map.name, icon: { kind: "glyph" as const, key: "system-maps" } })),
            ]}
          />
        </Field>
      </div>
      <EncounterExtras
        campaignId={campaignId}
        roster={value.enemies}
        map={maps.find((map) => map.id === value.mapId) ?? null}
        value={value.extras}
        onChange={(extras) => set({ extras })}
      />
      <SectionHead title={t("Notes")} glyph="tab-notes" className="mb-1 pt-1" />
      {/* Held to what the save takes (the route's schema): past it, the save
          was refused as "needs a name and a roster", which named neither. */}
      <DictateField label={t("Encounter notes")} onTranscript={(text) => set({ notes: appendDictation(value.notes, text).slice(0, TEMPLATE_NOTES_MAX) })}>
        <textarea
          value={value.notes}
          maxLength={TEMPLATE_NOTES_MAX}
          onChange={(event) => set({ notes: event.target.value })}
          rows={2}
          placeholder={t("Tactics, what they want, when they run.")}
          aria-label={t("Notes")}
          className={field}
        />
      </DictateField>
      {value.notes.length >= TEMPLATE_NOTES_MAX ? <p role="status" className="text-[11px] text-amber-400">{t("Up to {max} characters.", { max: TEMPLATE_NOTES_MAX })}</p> : null}
      {recordId ? (
        <EarlierVersions record={{ campaignId, kind: "encounter", id: recordId }} onOpen={(version) => version.data && onChange(draftFromVersion(version.data, value))} />
      ) : null}
      <button
        type="button"
        disabled={busy || !value.name.trim() || !value.enemies.trim()}
        onClick={onSubmit}
        data-tour="encounters-save"
        className={ui.btnPrimary}
      >
        {busy ? <Loader2 className="size-3 animate-spin" /> : null}
        {submitLabel}
      </button>
    </section>
  );
}

// A saved fight as it was (src/lib/db/encounter-templates.ts
// encounterVersionData), in the form's own shape.
function draftFromVersion(data: Record<string, unknown>, current: EncounterDraft): EncounterDraft {
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const map = data.map && typeof data.map === "object" ? (data.map as { scene?: unknown; mapId?: unknown }) : {};
  return {
    ...current,
    name: text(data.name) || current.name,
    enemies: formatRoster(parseRoster(data.enemies)),
    battlefield: text(data.battlefield),
    scene: text(map.scene),
    notes: text(data.notes),
    mapId: text(map.mapId),
    extras: normalizeTemplateExtras(data.extras ?? {}),
  };
}
