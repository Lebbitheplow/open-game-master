"use client";

import { hasMessage } from "@/lib/i18n/translate";
import { ArrowRight, Minus, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { SectionHead } from "@/components/ui/SectionHead";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";
import { AdjustFigure } from "@/app/workshop/AdjustFigure";
import { DescribeChange } from "@/app/workshop/DescribeChange";
import { Field, addChip } from "@/app/workshop/kit";
import { CR_CHOICES } from "@/app/workshop/bestiary/types";
import { glanceOf, isPlainRecipe, type AdjustRecipe, type RoleId } from "@/lib/bestiary/adjust-logic";
import { dealtTypes, THEME_IDS, themeRefused, type ThemeId } from "@/lib/bestiary/adjust-themes-logic";
import { crLabel, crRowIndex } from "@/lib/bestiary/derive-cr";
import { DRAGON_COLORS, type DragonColor } from "@/lib/bestiary/half-dragon";
import { DAMAGE_TYPES } from "@/lib/bestiary/kit";
import type { MonsterDraft } from "@/lib/bestiary/monster-draft";
import { lineName } from "@/lib/bestiary/block-sections";
import { adjustDraft, originDraft, originOf, sameValue, type MonsterOrigin } from "@/lib/bestiary/origin-logic";
import { cn } from "@/lib/cn";
import { legendaryProfile } from "@/lib/dm/legendary-logic";
import { translate } from "@/lib/i18n/translate";
import { useLocale, useT } from "@/lib/locale";
import type { Locale } from "@/lib/messages-logic";
import { ui } from "@/lib/ui";
import { applyToMonster, describedLook, pickedRecipe, type Suggestion } from "@/lib/workshop/describe-change-logic";

// The quick changes: how tough it is, its part in the fight, what its damage
// is made of, and a theme over it. Each is a pick, the numbers it makes show
// before and after, and nothing on the block moves until Apply, which writes
// ordinary fields. The picks are laid over the creature as it was copied
// (src/lib/bestiary/origin-logic.ts), so they can be changed or taken off
// again later, and whatever its author changed by hand stays theirs.

type T = (key: string, vars?: Record<string, string | number>) => string;

const THEME_LABELS: Record<ThemeId, (t: T) => { label: string; hint: string }> = {
  undead: (t) => ({ label: t("Undead"), hint: t("Immune to poison, sees in the dark, and can get back up at 1 hit point.") }),
  fiend: (t) => ({ label: t("Fiendish"), hint: t("Resists cold, fire and lightning, and saves better against magic.") }),
  celestial: (t) => ({ label: t("Celestial"), hint: t("Resists radiant damage, cannot be charmed or frightened, and saves better against magic.") }),
  construct: (t) => ({ label: t("Construct"), hint: t("Immune to poison, psychic damage and most conditions.") }),
  swarm: (t) => ({ label: t("Swarm"), hint: t("Many small bodies: resists weapons, is hard to pin down, and hits half as hard once bloodied.") }),
  "half-dragon": (t) => ({ label: t("Half-dragon"), hint: t("A dragon's breath weapon, senses and resistance.") }),
};

function roleHint(t: T, role: RoleId | "normal", legendary: boolean): string {
  switch (role) {
    case "minion":
      return t("A quarter of the hit points, a bit less damage, and 1 less to hit and to its AC. For a crowd.");
    case "elite":
      return t("Twice the hit points, a bit more damage, and 1 more to hit. For one that stands out.");
    case "boss":
      return legendary
        ? t("Two and a half times the hit points, a bit more damage, and 1 more to hit and to its AC. It keeps its own legendary actions.")
        : t("Two and a half times the hit points, a bit more damage, 1 more to hit and to its AC, Legendary Resistance, and two extra attacks a round outside its turn. For a fight on its own.");
    default:
      return t("As it stands.");
  }
}

// The dragon colours the French SRD prints ("dragon rouge", "dragon
// d'airain"). The stored value stays the English colour id.
const DRAGON_COLOR_WORDS_FR: Record<DragonColor, string> = {
  black: "noir", blue: "bleu", brass: "airain", bronze: "bronze", copper: "cuivre", gold: "or", green: "vert", red: "rouge", silver: "argent", white: "blanc",
};

const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const colorWord = (color: DragonColor, locale: Locale) => capital(hasMessage(locale, color, "monster.dragon-color") ? translate(locale, color, { context: "monster.dragon-color" }) : locale === "fr" ? DRAGON_COLOR_WORDS_FR[color] : color);
const signed = (value: number | null) => (value === null ? "0" : value >= 0 ? `+${value}` : String(value));

function pickWords(t: T, locale: Locale, recipe: AdjustRecipe): string {
  if (recipe.cr !== undefined) return t("CR {cr}", { cr: crLabel(recipe.cr) });
  if (recipe.role) return { minion: t("Minion"), elite: t("Elite"), boss: t("Boss") }[recipe.role];
  if (recipe.damage) return t("{from} damage becomes {to}", { from: t(recipe.damage.from), to: t(recipe.damage.to) });
  if (recipe.theme) return [THEME_LABELS[recipe.theme.id](t).label, recipe.theme.color ? colorWord(recipe.theme.color, locale) : ""].filter(Boolean).join(", ");
  return "";
}

export function AdjustPanel({
  draft,
  origin,
  adjust,
  onApply,
  onClose,
  campaignId,
}: {
  draft: MonsterDraft;
  // Null for a monster that is nobody's copy and was never adjusted: how it
  // stands now becomes what the adjustments are laid over.
  origin: MonsterOrigin | null;
  adjust: AdjustRecipe;
  // `look`: words for the creature's description, where some were asked for.
  // `fromModel`: a described change's suggestions were taken.
  onApply: (draft: MonsterDraft, origin: MonsterOrigin, adjust: AdjustRecipe, look: string | null, fromModel: boolean) => void;
  campaignId?: string;
  onClose: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [recipe, setRecipe] = useState<AdjustRecipe>(adjust);
  const base = useMemo(() => origin ?? originOf(draft, { name: draft.name, own: true }), [origin, draft]);
  const [ticked, setTicked] = useState<Suggestion[]>([]);
  const picks = useMemo(() => pickedRecipe(recipe, ticked), [recipe, ticked]);
  const next = useMemo(() => applyToMonster(adjustDraft(draft, base, adjust, picks), ticked), [draft, base, adjust, picks, ticked]);
  const before = glanceOf(draft);
  const after = glanceOf(next);
  const original = originDraft(base, draft.name).stats;
  const legendary = legendaryProfile(original) !== null;
  const put = (patch: Partial<AdjustRecipe>) => setRecipe((current) => ({ ...current, ...patch }));

  const types = dealtTypes(original);
  const word = (type: string) => (type ? capital(t(type)) : "");
  const from = recipe.damage?.from ?? types[0] ?? "";
  const row = crRowIndex(after.cr);
  const step = (by: number) => put({ cr: CR_CHOICES[Math.min(CR_CHOICES.length - 1, Math.max(0, row + by))] });
  const role = recipe.role ?? "normal";
  const had = new Set(draft.stats.traits.map(lineName));
  const gains = next.stats.traits.map(lineName).filter((name) => !had.has(name));
  const casts = Boolean(original.spellcasting?.spells.length) && (picks.role !== undefined || picks.cr !== undefined);

  return (
    <section aria-label={t("Adjust")} className="reveal flex flex-col gap-4 rounded-lg border border-amber-500/30 bg-stone-950/60 p-3" data-testid="adjust-panel">
      <SectionHead title={t("Adjust")} glyph="system-bestiary" className="mb-0" />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("How tough")} hint={t("Moves its hit points, damage, AC, attack bonus and save DCs together.")}>
          <div className="flex items-center gap-1.5">
            <button type="button" disabled={row <= 0} onClick={() => step(-1)} className={cn(ui.btnSmall, addChip)} data-testid="adjust-weaker">
              <Minus className="size-3.5" aria-hidden="true" /> {t("Weaker")}
            </button>
            <Select
              label={t("Challenge")}
              value={recipe.cr === undefined ? "follow" : String(recipe.cr)}
              onChange={(value) => put({ cr: value === "follow" ? undefined : Number(value) })}
              options={[
                { value: "follow", label: t("CR {cr}", { cr: crLabel(after.cr) }), hint: t("Follows the other changes") },
                ...CR_CHOICES.map((cr) => ({ value: String(cr), label: t("CR {cr}", { cr: crLabel(cr) }) })),
              ]}
              className="min-w-24 flex-1"
            />
            <button type="button" disabled={row >= CR_CHOICES.length - 1} onClick={() => step(1)} className={cn(ui.btnSmall, addChip)} data-testid="adjust-tougher">
              <Plus className="size-3.5" aria-hidden="true" /> {t("Tougher")}
            </button>
          </div>
        </Field>

        <Field label={t("Its part in the fight")} hint={roleHint(t, role, legendary)}>
          <SegmentedControl<RoleId | "normal">
            label={t("Its part in the fight")}
            value={role}
            onChange={(value) => put({ role: value === "normal" ? undefined : value })}
            options={[
              { value: "normal", label: t("Normal") },
              { value: "minion", label: t("Minion") },
              { value: "elite", label: t("Elite") },
              { value: "boss", label: t("Boss") },
            ]}
            size="sm"
            className="w-fit max-w-full"
            optionClassName="pointer-coarse:min-h-10"
          />
        </Field>

        {types.length ? (
          <Field label={t("Damage type")} hint={t("Its attacks and abilities deal the new type, and take its name where they had the old one.")}>
            <div className="flex items-center gap-1.5">
              {types.length > 1 ? (
                <Select
                  label={t("Damage it deals now")}
                  value={from}
                  onChange={(type) => put({ damage: recipe.damage && recipe.damage.to !== type ? { from: type, to: recipe.damage.to } : { from: type, to: type } })}
                  options={types.map((type) => ({ value: type, label: word(type) }))}
                  className="min-w-0 flex-1"
                />
              ) : (
                <span className="text-sm text-stone-300">{word(from)}</span>
              )}
              <ArrowRight className="size-4 shrink-0 text-stone-500" aria-hidden="true" />
              <Select
                label={t("Damage it should deal")}
                value={recipe.damage?.to ?? from}
                onChange={(type) => put({ damage: type === from ? undefined : { from, to: type } })}
                options={[{ value: from, label: t("Unchanged") }, ...DAMAGE_TYPES.filter((type) => type !== from).map((type) => ({ value: type as string, label: word(type) }))]}
                className="min-w-0 flex-1"
              />
            </div>
          </Field>
        ) : null}

        <Field label={t("Theme", { context: "workshop.bestiary.adjust.theme" })} hint={recipe.theme ? THEME_LABELS[recipe.theme.id](t).hint : t("Lays another kind of creature over this one.")}>
          <div className="flex items-center gap-1.5">
            <Select
              label={t("Theme", { context: "workshop.bestiary.adjust.theme" })}
              value={recipe.theme?.id ?? "none"}
              onChange={(value) => put({ theme: value === "none" ? undefined : value === "half-dragon" ? { id: value, color: "red" } : { id: value as ThemeId } })}
              options={[
                { value: "none", label: t("None", { context: "workshop.bestiary.catalogue.none" }) },
                ...THEME_IDS.map((id) => ({
                  value: id as string,
                  ...THEME_LABELS[id](t),
                  ...(themeRefused(original, id) ? { disabled: true, hint: t("Only for a beast, humanoid, giant or monstrosity.") } : {}),
                })),
              ]}
              className="min-w-0 flex-1"
            />
            {recipe.theme?.id === "half-dragon" ? (
              <Select
                label={t("Dragon half")}
                value={recipe.theme.color ?? "red"}
                onChange={(color) => put({ theme: { id: "half-dragon", color: color as DragonColor } })}
                options={DRAGON_COLORS.map((color) => ({ value: color as string, label: colorWord(color, locale) }))}
                className="min-w-0 flex-1"
              />
            ) : null}
          </div>
        </Field>
      </div>

      <DescribeChange
        campaignId={campaignId}
        body={() => ({ kind: "monster", draft: { name: draft.name, ...draft.stats, extraDamagePerRound: draft.extraDamagePerRound } })}
        placeholder={t("Make this a swamp version")}
        labelOf={(entry) => pickWords(t, locale, entry.recipe as AdjustRecipe)}
        ticked={ticked}
        onTicked={setTicked}
      />

      <div className="flex flex-col gap-2">
        <dl className="flex flex-wrap gap-1.5" aria-live="polite" data-testid="adjust-preview">
          <AdjustFigure label={t("Challenge")} from={crLabel(before.cr)} to={crLabel(after.cr)} />
          <AdjustFigure label={t("AC")} from={String(before.ac)} to={String(after.ac)} />
          <AdjustFigure label={t("Hit points")} from={String(before.maxHp)} to={String(after.maxHp)} />
          <AdjustFigure label={t("to hit")} from={signed(before.toHit)} to={signed(after.toHit)} />
          <AdjustFigure label={t("Damage a round")} from={String(before.perRound)} to={String(after.perRound)} />
        </dl>
        {gains.length ? <p className="live-in text-xs text-stone-400">{t("Gains: {list}.", { list: gains.join(", ") })}</p> : null}
        {casts ? <p className="live-in text-xs text-stone-500">{t("Its spells keep their own damage; their save DC and attack bonus move.")}</p> : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onApply(next, base, picks, describedLook(ticked), ticked.length > 0)}
          disabled={sameValue(picks, adjust) && !ticked.length}
          className={ui.btnPrimary}
          data-testid="adjust-apply"
        >
          {t("Apply")}
        </button>
        <button type="button" onClick={onClose} className={ui.btnSecondary}>
          {t("Cancel")}
        </button>
        {isPlainRecipe(picks) ? null : (
          <button
            type="button"
            onClick={() => {
              setRecipe({});
              setTicked([]);
            }}
            className={cn(ui.btnSmall, addChip)}>
            {t("Clear these")}
          </button>
        )}
      </div>
    </section>
  );
}
