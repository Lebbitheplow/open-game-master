"use client";

import { Plus, X } from "lucide-react";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { Select } from "@/components/ui/Select";
import { EFFECT_FIELDS, EFFECT_FIELD_LABELS, FIELD_MODES, MAX_EFFECT_VALUE, type EffectField, type EffectMode, type EffectModifier } from "@/lib/dm/effects-logic";
import { MAX_BLESSING_MODIFIERS, type RankBlessing } from "@/lib/dm/faction-ranks-logic";
import { useT } from "@/lib/locale";
import { KitButton, panelField } from "./PanelKit";

// A rank's blessing or curse (src/lib/dm/faction-ranks-logic.ts): a name and
// up to four modifiers picked from what the effect engine reads, so it can
// only change a number the table rolls. The server lays it on whoever holds
// the rank and lifts it when the rank is lost.

const MODE_WORDS: Record<EffectMode, string> = { add: "Add", override: "Set to", advantage: "Advantage", disadvantage: "Disadvantage" };

export function FactionRankEffect({
  blessing,
  curse,
  onChange,
}: {
  blessing: RankBlessing | null;
  // A rank below zero lays a curse; the words follow.
  curse: boolean;
  onChange: (next: RankBlessing | null) => void;
}) {
  const t = useT();
  const fieldLabel = (field: EffectField) => t(EFFECT_FIELD_LABELS[field]);
  if (!blessing) {
    return (
      <KitButton tone="link" onClick={() => onChange({ name: "", modifiers: [{ field: "save", mode: "add", value: curse ? -1 : 1 }] })}>
        <Plus className="size-3.5" /> {curse ? t("Lay a curse on whoever holds it") : t("Give a blessing to whoever holds it")}
      </KitButton>
    );
  }
  const setModifier = (index: number, next: EffectModifier) => onChange({ ...blessing, modifiers: blessing.modifiers.map((modifier, at) => (at === index ? next : modifier)) });
  return (
    <fieldset className="reveal space-y-1.5 rounded-md border border-stone-700/70 p-2">
      <legend className="px-1 text-[11px] text-stone-400">{curse ? t("Curse while they hold it") : t("Blessing while they hold it")}</legend>
      <input
        value={blessing.name}
        onChange={(event) => onChange({ ...blessing, name: event.target.value })}
        maxLength={60}
        placeholder={curse ? t("Marked by the Court") : t("Dawn's Grace")}
        aria-label={curse ? t("The curse's name") : t("The blessing's name")}
        className={panelField}
      />
      <ul className="stagger space-y-1">
        {blessing.modifiers.map((modifier, index) => (
          <li key={index} className="flex flex-wrap items-center gap-1.5">
            <Select
              size="sm"
              label={t("What it changes")}
              value={modifier.field}
              options={EFFECT_FIELDS.map((field) => ({ value: field, label: fieldLabel(field) }))}
              onChange={(field) => {
                const mode = FIELD_MODES[field].includes(modifier.mode) ? modifier.mode : FIELD_MODES[field][0];
                setModifier(index, { field, mode, value: mode === "add" || mode === "override" ? modifier.value || 1 : 0 });
              }}
            />
            <Select
              size="sm"
              label={t("How it changes it")}
              value={modifier.mode}
              options={FIELD_MODES[modifier.field].map((mode) => ({ value: mode, label: t(MODE_WORDS[mode]) }))}
              onChange={(mode) => setModifier(index, { ...modifier, mode, value: mode === "add" || mode === "override" ? modifier.value || 1 : 0 })}
            />
            {modifier.mode === "add" || modifier.mode === "override" ? (
              <NumberStepper
                size="sm"
                label={t("By how much")}
                value={modifier.value}
                min={modifier.mode === "override" ? 1 : -MAX_EFFECT_VALUE}
                max={MAX_EFFECT_VALUE}
                onChange={(value) => setModifier(index, { ...modifier, value: value || (curse ? -1 : 1) })}
              />
            ) : null}
            <KitButton
              tone="iconDanger"
              always
              aria-label={t("Take out {what}", { what: fieldLabel(modifier.field) })}
              onClick={() => {
                const modifiers = blessing.modifiers.filter((_, at) => at !== index);
                onChange(modifiers.length ? { ...blessing, modifiers } : null);
              }}
            >
              <X className="size-3.5" />
            </KitButton>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-1.5">
        {blessing.modifiers.length < MAX_BLESSING_MODIFIERS ? (
          <KitButton tone="link" onClick={() => onChange({ ...blessing, modifiers: [...blessing.modifiers, { field: "check", mode: "add", value: curse ? -1 : 1 }] })}>
            <Plus className="size-3.5" /> {t("Change one more thing")}
          </KitButton>
        ) : null}
        <KitButton tone="link" onClick={() => onChange(null)}>
          <X className="size-3.5" /> {curse ? t("No curse") : t("No blessing")}
        </KitButton>
      </div>
      {!blessing.name.trim() ? <p className="live-in text-[11px] text-amber-300/90">{t("Name it, or it is not kept.")}</p> : null}
    </fieldset>
  );
}
