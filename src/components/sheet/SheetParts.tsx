"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { Tooltip } from "@/components/ui/Tooltip";
import { GameIcon } from "@/components/ui/GameIcon";
import { useLanguageBooks } from "@/components/language-books";
import { GameTerm } from "@/components/ui/GameTerm";
import { InfoChipList } from "@/components/ui/InfoDialog";
import { CountPop } from "@/components/ui/Reveal";
import { cn } from "@/lib/cn";
import { abilityIcon } from "@/lib/battlemap/ability-glyphs";
import { heldEntries, type EffectHolder } from "@/lib/srd/workshop-effects";
import { featureActionTableOf } from "@/lib/srd/workshop-actions-registry";
import { conditionIconKey } from "@/lib/battlemap/condition-glyphs";
import { describeConditionDuration } from "@/lib/dm/condition-logic";
import { backgroundFeatureReference, contentSlug, describeFeature, speciesTraitReference } from "@/lib/help";
import { useClassFeatureText } from "@/lib/classes/use-feature-text";
import { ABILITIES, type ExtraFeat } from "@/lib/schemas/sheet";
import { appliedExtras } from "@/lib/srd/extra-feats";
import { textKey } from "@/lib/language/text-logic";
import { giftWords } from "./extra-feat-words";
import { formatModifier, skillLabel, SRD_SKILLS } from "@/lib/srd";
import { useLocale, useT } from "@/lib/locale";
import { wearingIsExplicit } from "@/lib/srd/armor";
import { isTack, onMount } from "@/lib/srd/tack";
import { oneOfKind, wornButIdle } from "@/lib/srd/wear-slots";
import { rowName, srdNameWithBonus } from "@/lib/srd/item-row";
import { carriedItemLabel } from "@/lib/content/item-labels";
import { backgroundFeatureName, classFeatureName, contentName, speciesTraitName } from "@/lib/content/names";
import { matchWeapon } from "@/lib/srd/weapons";
import { ITEM_CATEGORY_LABEL, itemCategory, itemToneStyle, type CategoryItem } from "@/lib/srd/item-category-logic";
import { inventoryItemIcon } from "@/lib/inventory-art-logic";

// The pieces of the character sheet (docs/visual-overhaul-plan.md 8b.5), one
// implementation drawn by both the session's sheet dialog and the character
// page: a medallion portrait, painted ability tiles with tiered numbers,
// vitals medallions, save and skill rows with their icons, and the spell,
// equipment, feature and feat lists as icon chips that open their write-up.
// Styles are in src/app/styles/sheet.css.

type Ability = (typeof ABILITIES)[number];

// The abilities' names as message keys (sheet.ability.*), read with the
// component's own translator; the tile's eyebrow reads the localized short code.
const ABILITY_KEYS: Record<Ability, string> = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
};

const ABILITY_SHORT: Record<Ability, string> = {
  str: "STR",
  dex: "DEX",
  con: "CON",
  int: "INT",
  wis: "WIS",
  cha: "CHA",
};

// How a score reads at a glance: a weakness is dim, an ordinary score plain,
// a strength gold, and an exceptional one lit.
function scoreTier(score: number): "low" | "plain" | "high" | "peak" {
  if (score <= 9) return "low";
  if (score <= 13) return "plain";
  if (score <= 17) return "high";
  return "peak";
}

// The portrait in a gold ring with the class emblem riding its rim. The
// portrait itself is whatever the caller draws (a lightbox, a plate).
export function PortraitMedallion({
  classId,
  level,
  children,
  className,
  style,
}: {
  classId: string;
  level?: number;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div className={cn("sheet-medallion", className)} style={style}>
      <div className="sheet-medallion-face">{children}</div>
      <span className="sheet-medallion-emblem" title={classId}>
        <GameIcon icon={{ kind: "family", key: `class-${classId.toLowerCase()}` }} size="size-7" />
      </span>
      {level ? <span className="sheet-medallion-level">{level}</span> : null}
    </div>
  );
}

export function SheetBlock({
  title,
  aside,
  hint,
  children,
  className,
}: {
  title: ReactNode;
  aside?: ReactNode;
  // A hover explanation for the heading itself (how a DC was summed).
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("sheet-block", className)}>
      <header className="sheet-block-head" title={hint}>
        <h3 className="sheet-block-title">{title}</h3>
        <span className="sheet-block-rule motion-rule" aria-hidden="true" />
        {aside ? <span className="sheet-block-aside">{aside}</span> : null}
      </header>
      {children}
    </section>
  );
}

export function AbilityTiles({
  abilities,
  mods,
  saves,
  saveProficiencies = [],
  explainSave,
}: {
  abilities: Record<Ability, number>;
  mods: Record<Ability, number>;
  // With saves the tile carries the saving throw under the score.
  saves?: Record<Ability, number>;
  saveProficiencies?: string[];
  explainSave?: (ability: Ability) => string;
}) {
  const t = useT();
  return (
    <div className="stagger-up grid grid-cols-3 gap-2 sm:grid-cols-6">
      {ABILITIES.map((ability, index) => {
        const proficient = saveProficiencies.includes(ability);
        return (
          <div
            key={ability}
            className="sheet-ability motion-card"
            data-tier={scoreTier(abilities[ability])}
            style={{ animationDelay: `${index * 45}ms` }}
            title={t(ABILITY_KEYS[ability])}
          >
            <GameIcon icon={{ kind: "glyph", key: `ability-${ability}` }} size="size-9" className="mx-auto" />
            <p className="eyebrow mt-1 text-[10px] text-stone-400">{t(ABILITY_SHORT[ability], { context: "sheet.ability.short" })}</p>
            <p className="sheet-ability-mod">{formatModifier(mods[ability])}</p>
            <p className="sheet-ability-score">{abilities[ability]}</p>
            {saves ? (
              <p
                className={cn("sheet-ability-save", proficient && "sheet-ability-save-on")}
                title={explainSave ? explainSave(ability) : undefined}
              >
                <span className={cn("sheet-pip", proficient && "sheet-pip-on")} aria-hidden="true" />
                {t("Save {mod}", { mod: formatModifier(saves[ability]) })}
                <span className="sr-only">{proficient ? t("Proficient") : t("Not proficient")}</span>
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export type Vital = {
  glyph: string;
  label: ReactNode;
  value: ReactNode;
  title?: string;
  tone?: "plain" | "warn";
  // A tile that opens more about itself (Carried opens its load breakdown,
  // issue #206) is a button; `opens` is what it opens, for a screen reader.
  onOpen?: () => void;
  opens?: string;
};

export function VitalTiles({ vitals }: { vitals: Vital[] }) {
  return (
    <div className="stagger-up grid grid-cols-2 gap-1.5 sm:grid-cols-4">
      {vitals.map((vital, index) => {
        const body = (
          <>
            <GameIcon icon={{ kind: "glyph", key: vital.glyph }} size="size-7" />
            <span className="min-w-0">
              <span className="sheet-vital-label">{vital.label}</span>
              <span className="sheet-vital-value">
                {/* Gold spent, experience won, armour changed: the number pops. */}
                <CountPop value={typeof vital.value === "string" || typeof vital.value === "number" ? vital.value : null}>
                  {vital.value}
                </CountPop>
              </span>
            </span>
          </>
        );
        return vital.onOpen ? (
          <button
            key={index}
            type="button"
            className="sheet-vital sheet-vital-open"
            data-tone={vital.tone ?? "plain"}
            title={vital.title}
            aria-haspopup="dialog"
            onClick={vital.onOpen}
          >
            {body}
            <ChevronRight className="sheet-vital-more size-3.5" aria-hidden="true" />
            {vital.opens ? <span className="sr-only">{vital.opens}</span> : null}
          </button>
        ) : (
          <div key={index} className="sheet-vital" data-tone={vital.tone ?? "plain"} title={vital.title}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

// Hit points as a bar: what is left in red, temporary points riding on top
// in blue. The numbers stay beside it; the bar is the glance.
export function HpBar({
  current,
  max,
  temp = 0,
  note,
}: {
  current: number;
  max: number;
  temp?: number;
  // Why the maximum is not the sheet's own (exhaustion, an item).
  note?: string | null;
}) {
  const t = useT();
  const span = Math.max(1, max + temp);
  const width = (value: number) => `${Math.max(0, Math.min(100, (value / span) * 100))}%`;
  return (
    <div
      className="sheet-hp"
      title={`${current}${temp ? ` ${t("+{temp} temporary", { temp })}` : ""} ${t("of {max} hit points", { max })}${note ? `. ${note}` : ""}`}
    >
      <GameIcon icon={{ kind: "glyph", key: "rest-hp" }} size="size-7" />
      <div className="min-w-0 grow">
        <div className="flex items-baseline justify-between gap-2">
          <span className="sheet-vital-label">
            <GameTerm id="hit_points">Hit points</GameTerm>
          </span>
          <span className="font-display text-sm text-amber-50">
            {current}
            {temp ? <span className="text-sky-300"> +{temp}</span> : null}
            <span key={max} className={cn("motion-pop inline-block", note ? "text-orange-300" : "text-stone-500")}> / {max}</span>
          </span>
        </div>
        <div className="sheet-hp-track">
          <span
            key={`hp-${current}`}
            data-changed=""
            className="motion-bar sheet-hp-fill"
            data-low={current <= max / 4 ? "" : undefined}
            style={{ width: width(current) }}
          />
          {temp ? <span className="sheet-hp-temp" style={{ left: width(current), width: width(temp) }} /> : null}
        </div>
        {note ? <p className="reveal mt-0.5 text-[11px] text-orange-300/90">{note}</p> : null}
      </div>
    </div>
  );
}

// What the character speaks and is trained with, beside the skills, so a
// Linguist's languages or a feat's armor are never only in the DM's prompt
// (issue #125). Ids read as names; an empty kind says so.
export function TrainingLines({
  proficiencies,
  conditional = [],
}: {
  proficiencies: { languages: string[]; tools: string[]; armor: string[]; weapons: string[] };
  // Training that holds only while a condition does (SheetDerived
  // conditionalTraining): "Athletics while wearing the armor from Mystic
  // Metal (Juggernaut)", marked when it holds now.
  conditional?: Array<{ skill: string; by: string; while: string; active: boolean }>;
}) {
  const t = useT();
  const nice = (value: string) =>
    // A word's first letter, or the letter after a quote that opens one: never
    // the "s" after a possessive's apostrophe ("Alchemist'S Supplies").
    value.replace(/[-_]/g, " ").replace(/(^|\s)(['‘]?)([a-z])/g, (_, before: string, quote: string, letter: string) => `${before}${quote}${letter.toUpperCase()}`);
  const localizeValue = (value: string) => {
    const title = nice(value);
    const hit = t(title);
    if (hit !== title) return hit;
    const capFirst = value ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() : value;
    const capHit = t(capFirst);
    if (capHit !== capFirst) return capHit;
    return title;
  };
  // A language of the table's own with a dictionary opens it from here.
  const { book, open } = useLanguageBooks();
  const rows: Array<[string, string[]]> = [
    [t("Languages"), proficiencies.languages.filter((name) => !book(name))],
    [t("Tools"), proficiencies.tools],
    [t("Armor"), proficiencies.armor],
    [t("Weapons", { context: "sheet.training.weapons" }), proficiencies.weapons],
  ];
  const books = [...new Set(proficiencies.languages)].filter((name) => book(name));
  return (
    <dl className="stagger-up grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
      {rows.map(([label, values], at) => (
        <div key={label} className="contents">
          <dt className="text-stone-500">{label}</dt>
          <dd className="text-stone-200">{values.length ? [...new Set(values.map(localizeValue))].join(", ") : at === 0 && books.length ? null : <span className="text-stone-400">{t("none", { context: "sheet.training.none" })}</span>}{at === 0
            ? books.map((name, place) => (
                <span key={name}>
                  {place || values.length ? ", " : ""}
                  <button type="button" onClick={() => open(name)} title={t("Open the dictionary")} aria-haspopup="dialog" data-testid="sheet-language-book" className="relative cursor-help rounded-sm underline decoration-amber-500/60 decoration-dotted after:absolute after:-inset-x-1 after:-inset-y-3 underline-offset-2 transition-colors hover:text-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400">
                    {name}
                  </button>
                </span>
              ))
            : null}</dd>
        </div>
      ))}
      {conditional.length ? (
        <div className="contents">
          <dt className="text-stone-500">{t("Conditional")}</dt>
          <dd className="text-stone-200">
            {conditional.map((entry, at) => (
              <span key={`${entry.by}-${entry.skill}`}>
                {at ? ", " : ""}
                {localizeValue(entry.skill)} {entry.while} ({entry.by}){entry.active ? t(": holds now") : t(": not now")}
              </span>
            ))}
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

export function ProficiencyLegend() {
  const t = useT();
  return (
    <span className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 px-1 text-xs text-stone-300">
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="sheet-pip sheet-pip-on" aria-hidden="true" />
        {t("Proficient")}
      </span>
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="sheet-pip" aria-hidden="true" />
        {t("Not proficient")}
      </span>
    </span>
  );
}

type SheetSkill = (typeof SRD_SKILLS)[number];

export function SkillRows({
  skills,
  proficient,
  explain,
}: {
  skills: Record<string, number>;
  proficient: string[];
  explain?: (skillId: string) => string;
}) {
  // The skill's name follows the reader's language; the glyph stays keyed by
  // the English name, which is what the art is filed under.
  const locale = useLocale();
  const t = useT();
  // The skill last opened stays named while its dialog closes, or the panel
  // would empty and shrink in front of the reader as it leaves.
  const [selected, setSelected] = useState<SheetSkill | null>(null);
  const [open, setOpen] = useState(false);

  // Returning focus from the dialog must not reopen the hover preview.
  const returningTo = useRef<SheetSkill | null>(null);

  function details(skill: SheetSkill, expanded = false) {
    const bonus = formatModifier(skills[skill.id] ?? 0);
    return (
      <span className="flex flex-col items-center gap-2 py-2 text-center text-stone-200">
        <GameIcon icon={{ kind: "glyph", key: `skill-${skill.name}` }} size={expanded ? "size-28" : "size-20"} />
        {!expanded && <strong className="text-sm text-amber-200">{skillLabel(skill.id, locale)}</strong>}
        <span>{t(skill.description)}</span>
        <span className="w-full border-t border-stone-600/40 pt-2 text-amber-200">
          {t(ABILITY_KEYS[skill.ability])} · {bonus}
          {explain && <span className="mt-0.5 block text-xs text-stone-300">{explain(skill.id)}</span>}
        </span>
      </span>
    );
  }

  return (
    <>
      <div className="stagger-up grid grid-cols-1 gap-x-3 gap-y-0.5 min-[420px]:grid-cols-2">
        {SRD_SKILLS.map((skill) => {
          const on = proficient.includes(skill.id);
          return (
            <Tooltip key={skill.id} content={details(skill)} side="right">
              <button
                type="button"
                className={cn("sheet-skill", on && "sheet-skill-on")}
                aria-haspopup="dialog"
                onFocus={(event) => {
                  if (returningTo.current === skill) event.preventDefault();
                  returningTo.current = null;
                }}
                onClick={() => {
                  setSelected(skill);
                  setOpen(true);
                }}
              >
                <GameIcon icon={{ kind: "glyph", key: `skill-${skill.name}` }} size="size-5" />
                <span className="grow truncate">{skillLabel(skill.id, locale)}</span>
                <span className={cn("sheet-pip", on && "sheet-pip-on")} aria-hidden="true" />
                <span className="sr-only">{on ? t("Proficient") : t("Not proficient")}</span>
                <span className="w-7 text-right font-mono">{formatModifier(skills[skill.id] ?? 0)}</span>
              </button>
            </Tooltip>
          );
        })}
      </div>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) returningTo.current = selected;
          setOpen(next);
        }}
        title={selected && skillLabel(selected.id, locale)}
        width="w-[min(92vw,22rem)]"
      >
        {selected && details(selected, true)}
      </Dialog>
    </>
  );
}

// Every carried thing as an icon chip that opens its entry in the library,
// so a rope and a Flame Tongue both say what they are. Worn and attuned gear
// is marked on the chip. The chip uses the circular inventory painting;
// the hover keeps the Hand's rectangular painting where the item has one.
export function EquipmentChips({
  equipment,
  extra,
  grab,
}: {
  equipment: Array<{ name: string; qty: number; equipped?: boolean; attuned?: boolean; attuning?: boolean; layered?: boolean; detail?: string } & CategoryItem>;
  // More for a row's note, by its index: its charges ("4/7 charges").
  extra?: (index: number) => string | null | undefined;
  // Whether a row's chip can be dragged onto the sheet's paperdoll, by its index.
  grab?: (index: number) => boolean;
}) {
  // A worn second cloak (or pair of boots...) is marked as not in effect
  // (src/lib/srd/wear-slots.ts); one the DM let stand beside another says so.
  const t = useT();
  const locale = useLocale();
  const explicit = wearingIsExplicit(equipment);
  const wornNote = (item: (typeof equipment)[number]) => {
    // A saddle is on the mount unless it was packed (src/lib/srd/tack.ts).
    if (isTack(item)) return onMount(item) ? t("on the mount") : null;
    const idle = explicit ? wornButIdle(item, equipment) : null;
    if (idle) return t("worn, not in effect: {kind} at a time", { kind: oneOfKind(idle) ?? t("none", { context: "sheet.training.none" }) });
    if (item.equipped && item.layered) return t("worn beside another, on the GM's say");
    return item.equipped ? (matchWeapon(item) ? t("in hand") : t("worn")) : null;
  };
  return (
    <InfoChipList
      items={equipment.map((item, index) => {
        const category = itemCategory(item);
        const icon = inventoryItemIcon(item);
        return {
          id: item.name,
          grab: grab?.(index) ?? false,
          name: `${carriedItemLabel(item, locale)}${item.qty > 1 ? ` x${item.qty}` : ""}`,
          icon,
          lead: { icon, label: ITEM_CATEGORY_LABEL[category], tone: category, style: itemToneStyle(category, "chip") },
          note:
            [
              wornNote(item),
              item.attuned ? t("attuned") : item.attuning ? t("attuning") : null,
              extra?.(index) ?? null,
            ]
              .filter(Boolean)
              .join(", ") || undefined,
          // The card is the row's (src/lib/srd/item-row.ts), with the bonus the
          // item's own name declares.
          // A story thing described at more length than a name reads as it was
          // described (schemas/sheet.ts namedThing); no list knows it.
          ...(item.detail && !item.srdName ? { text: item.detail } : { reference: { kind: "items" as const, slug: contentSlug(rowName(item)), name: srdNameWithBonus(item) } }),
        };
      })}
    />
  );
}

function sheetAbilityIcon(holder: EffectHolder, kind: "feature" | "feat", name: string, family?: string) {
  const table = holder.campaignId ? featureActionTableOf(holder.campaignId) : null;
  const actions = table?.size ? heldEntries(table, holder, name, kind === "feat").flatMap(({ entry }) => entry.actions) : [];
  return abilityIcon(kind, name, actions, family);
}

export function FeatureChips({
  holder,
  features,
  classId,
  subclass,
  background,
  raceId,
}: {
  holder: EffectHolder;
  features: Array<{ name: string; source?: string; level?: number; classId?: string }>;
  classId: string;
  subclass?: string | null;
  // The sheet's background id: a content-pack background's feature opens
  // its row for the text the bundled tables lack.
  background?: string | null;
  // The sheet's species, so its racial traits read in the reader's language.
  raceId?: string;
}) {
  // A genre class's feature text arrives on demand (issue 411).
  const t = useT();
  const locale = useLocale();
  useClassFeatureText([classId, ...features.map((feature) => feature.classId)]);
  return (
    <InfoChipList
      items={features.map((feature) => ({
        // The class's own features read in the reader's language, as do the
        // species' trait lines and the background's granted feature; a story
        // feature stays as the DM wrote it.
        name:
          feature.source === "story"
            ? feature.name
            : feature.source === "race" && raceId
              ? speciesTraitName(raceId, feature.name, locale)
              : feature.source === "background"
                ? backgroundFeatureName(feature.name, locale)
                : classFeatureName(feature.classId ?? classId, feature.name, locale),
        icon: sheetAbilityIcon(holder, "feature", feature.name, `class-${classId.toLowerCase()}`),
        note: feature.source === "story" ? t("(story)") : undefined,
        meta: feature.level ? t("Level {level}", { level: feature.level }) : undefined,
        text: describeFeature(classId, subclass ?? "", feature.name, locale) ?? undefined,
        // A pack background's feature and a workshop or pack species' trait
        // are written on their own rows, which the card opens at them.
        reference:
          backgroundFeatureReference(feature, background, classId, subclass ?? "") ??
          speciesTraitReference(feature, raceId, classId, subclass ?? "") ??
          undefined,
      }))}
    />
  );
}

export function FeatChips({
  holder,
  feats,
  extraFeats,
  classId,
  subclass,
}: {
  holder: EffectHolder;
  feats: string[];
  // The ones beyond what the character earned (issue 1542): each says on its
  // chip who gave it.
  extraFeats?: ExtraFeat[];
  classId: string;
  subclass?: string | null;
}) {
  const t = useT();
  const locale = useLocale();
  const extras = [...appliedExtras({ extraFeats })];
  // An extra stands after an earned feat of the same name (extra-feats.ts).
  const giftOf = feats
    .map((_, index) => {
      const at = extras.findLastIndex((entry) => textKey(entry.feat) === textKey(feats[feats.length - 1 - index]));
      return at < 0 ? null : extras.splice(at, 1)[0];
    })
    .reverse();
  return (
    <InfoChipList
      items={feats.map((feat, index) => ({
        // The stored English name reads in the reader's language (the
        // official maps); the reference lookup stays the stored name.
        name: contentName("feats", feat, locale),
        icon: sheetAbilityIcon(holder, "feat", feat),
        note: giftOf[index] ? `(${giftWords(giftOf[index], t)})` : undefined,
        meta: giftOf[index] ? giftWords(giftOf[index], t) : undefined,
        text: describeFeature(classId, subclass ?? "", feat, locale) ?? undefined,
        reference: { kind: "feats", slug: contentSlug(feat), name: feat },
      }))}
    />
  );
}

export function ConditionChips({
  conditions,
  rounds,
  detail,
}: {
  conditions: string[];
  rounds?: Record<string, { rounds?: number } | undefined>;
  // What the condition's stored metadata says beyond a count of rounds:
  // "until Kael's turn", "save ends (WIS 13)", "from Goblin 2"
  // (src/components/sheet/sheet-state.ts conditionDetail). When given it
  // replaces the rounds tail, which it already includes.
  detail?: (condition: string) => string;
}) {
  const locale = useLocale();
  return (
    <div className="stagger-pop flex flex-wrap gap-1.5">
      {conditions.map((condition) => {
        const said = detail?.(condition) ?? "";
        return (
          <span key={condition} className="sheet-condition motion-pop" title={said || undefined}>
            <GameIcon icon={{ kind: "condition", key: conditionIconKey(condition) }} size="size-5" />
            {contentName("conditions", condition, locale)}
            {detail
              ? said
                ? ` (${said})`
                : ""
              : rounds?.[condition]?.rounds
                ? ` (${describeConditionDuration(rounds[condition]?.rounds ?? 0)})`
                : ""}
          </span>
        );
      })}
    </div>
  );
}
