"use client";

import { Shield } from "lucide-react";
import { useId } from "react";
import { contentSlug } from "@/lib/help";
import { gearPriceCopper, gearWeightLb } from "@/lib/srd/adventuring-gear";
import { formatPrice } from "@/lib/srd/currency";
import {
  focusFormOf,
  kitSlotsByLine,
  optionAllowed,
  slotChoices,
  describeSlot,
  type ClassKit,
  type KitChoices,
  type KitTraining,
} from "@/lib/srd/starting-kit";
import { SRD_WEAPONS } from "@/lib/srd/weapons";
import type { DerivedLine } from "./derivedReasons";
import OptionPicker from "./OptionPicker";
import { PickPill, inputClass } from "./steps/shared";
import { useLocale, useT } from "@/lib/locale";
import { contentName } from "@/lib/content/names";
import { damageWords } from "@/lib/dm/damage-logic";

const LETTERS = "abcdef";

// This module's words, in the reader's language. A plain helper since the
// section is one component; `t` arrives from the hook below.
const damageOf = new Map(SRD_WEAPONS.map((weapon) => [weapon.name, weapon.damage]));
const capital = (text: string) => text.replace(/^./, (first) => first.toUpperCase());

// The class's starting equipment as the book prints it, one line at a time:
// an either-or line is a row of pills, an "any simple weapon" a picker over
// the weapons that qualify, "a druidic focus" a picker over its forms, and a
// line with no choice is simply read out.
// What the choices come to is on the chips below, and the armor class
// follows from them.
export default function KitChoicesSection({
  kit,
  choices,
  training,
  className,
  armorClass,
  onOption,
  onPick,
}: {
  kit: ClassKit;
  choices: KitChoices;
  training: KitTraining;
  className: string;
  // The armor engine's number for the gear as it stands (derivedReasons.ts).
  armorClass: DerivedLine;
  onOption: (line: number, option: number) => void;
  onPick: (slot: number, name: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const slotLines = kitSlotsByLine(kit, choices.options);
  // A row of the picker: a weapon by its name and its damage, a focus by its
  // form ("Orb", "Wooden staff") and what it costs and weighs, since the
  // forms differ in nothing else a player would weigh up here.
  const pickerOption = (name: string) => {
    const form = focusFormOf(name);
    const cost = gearPriceCopper(name);
    const pounds = gearWeightLb(name);
    return {
      id: name,
      name: form ? t(form) : contentName("items", name, locale),
      meta: form
        ? [cost === null ? null : formatPrice(cost, " ", locale), pounds ? t("{n} lb.", { n: pounds }) : null].filter(Boolean).join(" · ")
        : damageWords(damageOf.get(name) ?? "", locale),
      reference: { kind: "items" as const, slug: contentSlug(name), name },
    };
  };
  const captionId = useId();
  return (
    <div className="mb-3 space-y-2.5">
      <p className="text-xs text-stone-500">
        {kit.source === "odm"
          ? t("The {klass}'s kit, free. Remove what you will not carry.", { klass: className })
          : t("The {klass}'s starting equipment, free. Where the book offers a choice, pick one.", { klass: className })}
      </p>
      {kit.lines.map((line, lineIndex) => {
        const chosen = choices.options[lineIndex] ?? 0;
        const { start, slots } = slotLines[lineIndex];
        return (
          <div key={lineIndex} className="space-y-1.5">
            {line.options.length > 1 ? (
              <div role="group" aria-label={t("Equipment choice {n}", { n: lineIndex + 1 })} className="flex flex-wrap gap-1.5">
                {line.options.map((option, optionIndex) => {
                  const allowed = optionAllowed(option, training);
                  return (
                    <PickPill
                      key={option.label}
                      selected={chosen === optionIndex}
                      disabled={!allowed}
                      onClick={() => onOption(lineIndex, optionIndex)}
                    >
                      <span className="text-stone-500">({LETTERS[optionIndex]})</span> {t(option.label)}
                    </PickPill>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-stone-300">{capital(t(line.options[0].label))}</p>
            )}
            {slots.length ? (
              <div key={`${lineIndex}-${chosen}`} className="reveal grid gap-1.5 sm:grid-cols-2">
                {slots.map((slot, at) => (
                  <div key={at}>
                    <span id={`${captionId}-${start + at}`} className="mb-1 block text-sm text-stone-400">
                      {capital(describeSlot(slot, t, (name) => contentName("items", name, locale)))}
                    </span>
                    <OptionPicker
                      labelledBy={`${captionId}-${start + at}`}
                      value={choices.picks[start + at] ?? slot.default}
                      onChange={(name) => onPick(start + at, name)}
                      className={inputClass}
                      groups={[
                        {
                          label: null,
                          options: slotChoices(slot).map(pickerOption),
                        },
                      ]}
                    />
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
      <div className="flex items-baseline gap-2">
        <Shield className="size-3.5 self-center text-amber-300/80" aria-hidden="true" />
        <span className="text-xs text-stone-400">{t("Armor class with this kit")}</span>
        <span key={armorClass.value} className="reveal font-mono text-sm text-amber-200">
          {armorClass.value}
        </span>
      </div>
      <p className="text-sm text-stone-500">{armorClass.reason}</p>
    </div>
  );
}
