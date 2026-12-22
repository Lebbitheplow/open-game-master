"use client";

import { ArrowRight, Minus, Plus } from "lucide-react";
import { provenanceOf, withAi } from "@/lib/provenance/provenance-logic";
import { useMemo, useState } from "react";
import { AdjustFigure } from "@/app/workshop/AdjustFigure";
import { DescribeChange } from "@/app/workshop/DescribeChange";
import { Field, addChip } from "@/app/workshop/kit";
import type { HomebrewDraft } from "@/app/workshop/homebrew/draft";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { SectionHead } from "@/components/ui/SectionHead";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";
import { DAMAGE_TYPES } from "@/app/workshop/homebrew/types";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { adjustEntry, baseOf, recipeOf } from "@/lib/workshop/adjust-entry-logic";
import { adjustableItem, itemBase, propertiesFor, propertyTypeWord, suggestedItemName, type T } from "@/lib/workshop/adjust-item-logic";
import { AREA_SHAPES, propertyTypes, type AdjustKind, type AreaShapeId, type EntryRecipe, type ItemPropertyId, type ItemRecipe, type SpellRecipe } from "@/lib/workshop/adjust-recipe-logic";
import { sizeForShape, spellArea, spellDamageTypes } from "@/lib/workshop/adjust-spell-logic";
import { describedLook, pickedRecipe, type Suggestion } from "@/lib/workshop/describe-change-logic";
import { sameValue } from "@/lib/workshop/merge-logic";

// Adjust for an item and a spell, as the bestiary's (AdjustPanel.tsx): a few
// picks, the figures they make before and after, and nothing on the entry
// moves until Apply. An item takes a bonus and one property, and the name,
// the rarity, the attunement and the words follow; a spell takes another
// damage type, another level or another shape.

type Data = Record<string, unknown>;
const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

const PROPERTY_WORDS: Record<ItemPropertyId, (t: T) => { label: string; hint: string }> = {
  elemental: (t) => ({ label: t("Extra damage"), hint: t("1d6 more on every hit, of a type you pick.") }),
  bane: (t) => ({ label: t("Bane of a creature"), hint: t("2d6 more against one kind of creature.") }),
  resistance: (t) => ({ label: t("Resistance"), hint: t("Halves one type of damage while it is worn.") }),
  adamantine: (t) => ({ label: t("Turns critical hits"), hint: t("A critical hit against the wearer becomes a normal one.") }),
  silent: (t) => ({ label: t("Light and quiet"), hint: t("No Strength needed, and no disadvantage on Stealth.") }),
};

const SHAPE_WORDS: Record<AreaShapeId, (t: T) => string> = {
  sphere: (t) => t("sphere"),
  cube: (t) => t("cube"),
  cone: (t) => t("cone"),
  line: (t) => t("line"),
  cylinder: (t) => t("cylinder"),
};

function pickWords(t: T, recipe: EntryRecipe): string {
  const item = recipe as ItemRecipe;
  const spell = recipe as SpellRecipe;
  if (item.bonus) return t("Magic bonus +{bonus}", { bonus: item.bonus });
  if (item.property) return [PROPERTY_WORDS[item.property.id](t).label, item.property.type ? propertyTypeWord(item.property.id, item.property.type, t) : ""].filter(Boolean).join(": ");
  if (spell.damage) return t("{from} damage becomes {to}", { from: t(spell.damage.from), to: t(spell.damage.to) });
  if (spell.level) return t("Level {level}", { level: spell.level });
  if (spell.area) return t("{feet}-foot {shape}", { feet: spell.area.feet, shape: SHAPE_WORDS[spell.area.shape](t) });
  return "";
}

// The first dice a spell rolls, for its figure.
function spellDice(data: Data): string {
  const mech = (data.mech ?? {}) as Data;
  const dice = (mech.dice ?? mech.aura ?? {}) as Data;
  return String(dice.base ?? dice.dice ?? "");
}

export function EntryAdjustPanel({
  kind,
  draft,
  campaignId,
  onApply,
  onClose,
}: {
  kind: AdjustKind;
  draft: HomebrewDraft;
  campaignId?: string;
  onApply: (draft: HomebrewDraft) => void;
  onClose: () => void;
}) {
  const t = useT();
  const held = useMemo(() => recipeOf(kind, draft.data), [kind, draft.data]);
  const [recipe, setRecipe] = useState<EntryRecipe>(held);
  const [ticked, setTicked] = useState<Suggestion[]>([]);
  const base = useMemo(() => baseOf(draft.data), [draft.data]);
  const picks = useMemo(() => pickedRecipe(recipe, ticked), [recipe, ticked]);
  const data = useMemo(() => adjustEntry(kind, draft.data, picks, t), [kind, draft.data, picks, t]);

  // The name follows the property only while it is still one nobody chose:
  // the copy's own, or the last one suggested here.
  const from = (draft.data.copiedFrom as { name?: string } | undefined)?.name ?? "";
  const plain = from || draft.name.replace(/ Variant$/, "");
  const untouched = draft.name === `${from} Variant` || (kind === "item" && draft.name === suggestedItemName(plain, held as ItemRecipe, t));
  const asked = ticked.find((entry) => entry.kind === "name")?.to;
  const name = asked ?? (kind === "item" && untouched ? (suggestedItemName(plain, picks as ItemRecipe, t) ?? (from ? `${from} Variant` : draft.name)) : draft.name);
  const look = describedLook(ticked);
  const changed = !sameValue(picks, held) || name !== draft.name || Boolean(look);

  const word = (type: string) => (type ? capital(t(type)) : "");

  const item = recipe as ItemRecipe;
  const spell = recipe as SpellRecipe;
  const put = (patch: Partial<ItemRecipe & SpellRecipe>) =>
    setRecipe((current) => {
      const next = { ...current, ...patch } as Record<string, unknown>;
      for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
      return next as EntryRecipe;
    });

  const deals = kind === "spell" ? spellDamageTypes(base) : [];
  const dealt = spell.damage?.from ?? deals[0] ?? "";
  const area = kind === "spell" ? spellArea(base) : null;
  const shown = spell.area ?? area;
  const level = spell.level ?? Number(base.level ?? 0);
  const properties = kind === "item" ? propertiesFor(base) : [];
  const property = item.property;

  return (
    <section aria-label={t("Adjust")} className="reveal flex flex-col gap-4 rounded-lg border border-amber-500/30 bg-stone-950/60 p-3" data-testid="adjust-panel">
      <SectionHead title={t("Adjust")} glyph={kind === "item" ? "tab-loot" : "cue-arcane"} className="mb-0" />

      <div className="grid gap-4 sm:grid-cols-2">
        {kind === "item" && adjustableItem(base) ? (
          <>
            <Field
              label={t("Magic bonus")}
              hint={itemBase(base) === "weapon" ? t("Added to its attack and damage rolls.") : itemBase(base) === "armor" ? t("Added to its AC.") : t("Added to AC and every saving throw while it is worn.")}
            >
              <SegmentedControl<string>
                label={t("Magic bonus")}
                value={String(item.bonus ?? 0)}
                onChange={(value) => put({ bonus: Number(value) ? (Number(value) as 1 | 2 | 3) : undefined })}
                options={[{ value: "0", label: t("None", { context: "workshop.bestiary.catalogue.none" }) }, ...[1, 2, 3].map((value) => ({ value: String(value), label: `+${value}` }))]}
                size="sm"
                className="w-fit max-w-full"
                optionClassName="pointer-coarse:min-h-10"
              />
            </Field>
            <Field label={t("Property")} hint={property ? PROPERTY_WORDS[property.id](t).hint : t("One thing it does besides. Fills in the rules and the rarity.")}>
              <div className="flex items-center gap-1.5">
                <Select
                  label={t("Property")}
                  value={property?.id ?? "none"}
                  onChange={(value) => {
                    const id = properties.find((entry) => entry === value);
                    const types = id ? propertyTypes(id) : [];
                    put({ property: id ? { id, ...(types.length ? { type: types.includes("fire") ? "fire" : types.includes("undead") ? "undead" : types[0] } : {}) } : undefined });
                  }}
                  options={[{ value: "none", label: t("None", { context: "workshop.bestiary.catalogue.none" }) }, ...properties.map((id) => ({ value: id as string, ...PROPERTY_WORDS[id](t) }))]}
                  className="min-w-0 flex-1"
                />
                {property && propertyTypes(property.id).length ? (
                  <Select
                    label={t("Of which kind")}
                    value={property.type ?? ""}
                    onChange={(type) => put({ property: { id: property.id, type } })}
                    options={propertyTypes(property.id).map((type) => ({ value: type, label: propertyTypeWord(property.id, type, t) }))}
                    className="min-w-0 flex-1"
                  />
                ) : null}
              </div>
            </Field>
          </>
        ) : (
          <>
            {deals.length ? (
              <Field label={t("Damage type")} hint={t("The spell deals the new type, and its words say so.")}>
                <div className="flex items-center gap-1.5">
                  {deals.length > 1 ? (
                    <Select label={t("Damage it deals now")} value={dealt} onChange={(type) => put({ damage: spell.damage && spell.damage.to !== type ? { from: type, to: spell.damage.to } : undefined })} options={deals.map((type) => ({ value: type, label: word(type) }))} className="min-w-0 flex-1" />
                  ) : (
                    <span className="text-sm text-stone-300">{word(dealt)}</span>
                  )}
                  <ArrowRight className="size-4 shrink-0 text-stone-500" aria-hidden="true" />
                  <Select
                    label={t("Damage it should deal")}
                    value={spell.damage?.to ?? dealt}
                    onChange={(type) => put({ damage: type === dealt ? undefined : { from: dealt, to: type } })}
                    options={[{ value: dealt, label: t("Unchanged") }, ...DAMAGE_TYPES.filter((type) => type !== dealt).map((type) => ({ value: type as string, label: word(type) }))]}
                    className="min-w-0 flex-1"
                  />
                </div>
              </Field>
            ) : null}
            {Number(base.level ?? 0) >= 1 ? (
              <Field label={t("Spell level")} hint={t("Its dice move by what a higher slot gives it.")}>
                <div className="flex items-center gap-2">
                  <button type="button" disabled={level <= 1} aria-label={t("One level lower")} onClick={() => put({ level: level - 1 === base.level ? undefined : level - 1 })} className={cn(ui.btnSmall, addChip)} data-testid="adjust-level-down">
                    <Minus className="size-3.5" aria-hidden="true" />
                  </button>
                  <span key={level} className="count-pop min-w-8 text-center font-display text-base text-amber-100">{level}</span>
                  <button type="button" disabled={level >= 9} aria-label={t("One level higher")} onClick={() => put({ level: level + 1 === base.level ? undefined : level + 1 })} className={cn(ui.btnSmall, addChip)} data-testid="adjust-level-up">
                    <Plus className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </Field>
            ) : null}
            {area && shown ? (
              <Field label={t("Shape")} hint={t("A new shape starts at a size that covers about the same ground.")}>
                <div className="flex items-center gap-1.5">
                  <Select
                    label={t("Shape")}
                    value={shown.shape}
                    onChange={(shape) => put({ area: shape === area.shape ? undefined : { shape, feet: sizeForShape(area, shape) } })}
                    options={AREA_SHAPES.map((shape) => ({ value: shape, label: capital(SHAPE_WORDS[shape](t)) }))}
                    className="min-w-0 flex-1"
                  />
                  <NumberStepper distance label={t("Size in feet")} value={shown.feet} min={5} max={300} step={5} onChange={(feet) => put({ area: feet === area.feet && shown.shape === area.shape ? undefined : { shape: shown.shape, feet } })} suffix={t("ft")} />
                </div>
              </Field>
            ) : null}
          </>
        )}
      </div>

      <DescribeChange
        campaignId={campaignId}
        body={() => ({ kind, name: draft.name, data: base })}
        placeholder={kind === "item" ? t("A blade the marsh folk would carry") : t("The same spell, as a druid of the ice would cast it")}
        labelOf={(entry) => pickWords(t, entry.recipe as EntryRecipe)}
        ticked={ticked}
        onTicked={setTicked}
      />

      <dl className="flex flex-wrap gap-1.5" aria-live="polite" data-testid="adjust-preview">
        {kind === "item" ? (
          <>
            <AdjustFigure label={t("Rarity")} from={String(draft.data.rarity || t("mundane"))} to={String(data.rarity || t("mundane"))} />
            <AdjustFigure label={t("Attunement")} from={draft.data.requiresAttunement ? t("yes") : t("no", { context: "workshop.homebrew.hazard.no" })} to={data.requiresAttunement ? t("yes") : t("no", { context: "workshop.homebrew.hazard.no" })} />
          </>
        ) : (
          <>
            <AdjustFigure label={t("Level")} from={String(draft.data.level ?? 0)} to={String(data.level ?? 0)} />
            {spellDice(data) ? <AdjustFigure label={t("Damage")} from={damageFigure(t, draft.data)} to={damageFigure(t, data)} /> : null}
            {spellArea(data) ? <AdjustFigure label={t("Area")} from={areaFigure(t, draft.data)} to={areaFigure(t, data)} /> : null}
          </>
        )}
        {name !== draft.name ? <AdjustFigure label={t("Name")} from={draft.name} to={name} /> : null}
      </dl>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!changed}
          onClick={() => {
            const described = look ? { ...data, desc: `${look}\n\n${String(data.desc ?? "")}`.trim() } : data;
            // A model's suggestion taken is a part a model wrote, said for
            // good on the entry (src/lib/provenance/provenance-logic.ts).
            onApply({ ...draft, name, data: ticked.length ? { ...described, provenance: withAi(provenanceOf(described)) } : described });
          }}
          className={ui.btnPrimary}
          data-testid="adjust-apply"
        >
          {t("Apply")}
        </button>
        <button type="button" onClick={onClose} className={ui.btnSecondary}>
          {t("Cancel")}
        </button>
        {Object.keys(picks).length ? (
          <button
            type="button"
            onClick={() => {
              setRecipe({});
              setTicked([]);
            }}
            className={cn(ui.btnSmall, addChip)}
          >
            {t("Clear these")}
          </button>
        ) : null}
      </div>
    </section>
  );
}

function damageFigure(t: T, data: Data): string {
  const type = String(((data.mech ?? {}) as Data).damageType ?? "");
  return [spellDice(data), type ? t(type) : ""].filter(Boolean).join(" ");
}

function areaFigure(t: T, data: Data): string {
  const area = spellArea(data);
  return area ? t("{feet}-foot {shape}", { feet: area.feet, shape: SHAPE_WORDS[area.shape](t) }) : "";
}
