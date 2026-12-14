"use client";

import { workshopOptionLabel } from "@/lib/i18n/workshop-display-logic";
import { contentName } from "@/lib/content/names";

import { Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { ContentPick } from "@/components/ui/ContentPick";
import { CREATURE_TYPES } from "@/lib/bestiary/creature-type";
import { CLASS_WORDS, ON_HIT_CONDITIONS, SKILL_IDS, attunedByText } from "@/lib/homebrew/item-magic-schema";
import { CheckField, NumberField, SelectField, TextField, ToggleChips } from "@/app/workshop/homebrew/fields";
import { DAMAGE_TYPES } from "@/app/workshop/homebrew/types";
import { ABILITY_OPTIONS, MechGroup, list, num, sub, type Mech } from "@/app/workshop/homebrew/MechGroup";
import { FieldLabel, addChip, rowIcon } from "@/app/workshop/kit";
import { textKey } from "@/lib/language/text-logic";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { useT } from "@/lib/locale";
import { useDisplayT } from "@/components/ui/LocalizedText";


// The rest of a magic item's magic, in the words the engines read the SRD's
// by (src/lib/homebrew/item-magic-schema.ts): what a magic weapon adds to a
// hit, what magic armour forgives, charges and how they come back, the
// spells charges cast, what it adds to checks, who may attune, a curse. A
// copy of a published item arrives with these filled from the book.

type Props = { data: Mech; set: (patch: Mech) => void };

const CREATURE_WORDS = CREATURE_TYPES.map((type) => type as string);
const SKILL_LABELS = Object.fromEntries(SKILL_IDS.map((id) => [id, id.replace(/_/g, " ")])) as Record<(typeof SKILL_IDS)[number], string>;
// One more check a bonus can ride beside the skills: a Dexterity check to
// pick a lock (SRD 5.1, Gloves of Thievery), kept as the item's lockBonus.
const LOCKS = "locks";
const CHECK_TARGETS = [...SKILL_IDS, LOCKS] as const;
const CHECK_LABELS: Record<(typeof CHECK_TARGETS)[number], string> = { ...SKILL_LABELS, [LOCKS]: "picking locks" };
const RIDER_TYPES = [{ value: "weapon", label: "the weapon's own" }, ...DAMAGE_TYPES.map((value) => ({ value, label: value }))];
const optional = (value: number | ""): number | undefined => (value === "" || value === 0 ? undefined : value);
const clean = (value: Mech): Mech | undefined => {
  const out = Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== "" && !(Array.isArray(entry) && !entry.length)));
  return Object.keys(out).length ? out : undefined;
};

function DiceRows({ title, rows, onChange }: { title: string; rows: Mech[]; onChange: (next: Mech[]) => void }) {
  const t = useT();
  return (
    <div className="col-span-2 space-y-1.5 sm:col-span-4">
      <span className="text-[11px] text-stone-400">{title}</span>
      {rows.map((row, index) => (
        <div key={index} className="live-in flex flex-wrap items-end gap-2">
          <TextField label={t("Dice")} value={String(row.dice ?? "")} onChange={(dice) => onChange(rows.map((entry, at) => (at === index ? { ...entry, dice } : entry)))} maxLength={40} className="w-24" />
          <SelectField label={t("Type", { context: "workshop.bestiary.attack.type" })} value={String(row.type ?? "weapon")} options={RIDER_TYPES} onChange={(type) => onChange(rows.map((entry, at) => (at === index ? { ...entry, type } : entry)))} className="w-40" />
          <CheckField label={t("Ranged only")} checked={row.ranged === true} onChange={(ranged) => onChange(rows.map((entry, at) => (at === index ? { ...entry, ranged: ranged || undefined } : entry)))} />
          <button type="button" aria-label={t("Remove these dice")} onClick={() => onChange(rows.filter((_, at) => at !== index))} className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}>
            <Trash2 className="size-3.5" />
          </button>
          <div className="basis-full">
            <FieldLabel>{t("Only against")}</FieldLabel>
            <ToggleChips options={CREATURE_WORDS} selected={list(row.vs)} onChange={(vs) => onChange(rows.map((entry, at) => (at === index ? { ...entry, vs: vs.length ? vs : undefined } : entry)))} />
          </div>
        </div>
      ))}
      {rows.length < 4 ? (
        <button type="button" onClick={() => onChange([...rows, { dice: "1d6", type: "fire" }])} className={cn(ui.btnSmall, addChip, "w-fit")}>
          <Plus className="size-3" /> {t("Dice")}
        </button>
      ) : null}
    </div>
  );
}

// A save is always some ability: the shared list less its "none".
const SAVE_OPTIONS = ABILITY_OPTIONS.filter((option) => option.value);

// The saves a hit forces, each with the condition a failure leaves (Giant
// Slayer: a giant's DC 15 Strength save or prone). The attack rolls each one
// on a hit and lays the condition (src/lib/dm/gear-attack.ts).
function OnHitRows({ rows, onChange }: { rows: Mech[]; onChange: (next: Mech[]) => void }) {
  const t = useT();
  const edit = (index: number, patch: Mech) => onChange(rows.map((entry, at) => (at === index ? { ...entry, ...patch } : entry)));
  return (
    <div className="col-span-2 space-y-1.5 sm:col-span-4">
      <FieldLabel>{t("Save on a hit, or a condition")}</FieldLabel>
      {rows.map((row, index) => (
        <div key={index} className="live-in flex flex-wrap items-end gap-2">
          <SelectField label={t("Save", { context: "workshop.bestiary.attack.save" })} value={String(row.save ?? "str")} options={SAVE_OPTIONS} onChange={(save) => edit(index, { save })} className="w-24" />
          <NumberField label={t("DC")} value={num(row.dc, 15)} min={1} max={30} onChange={(dc) => edit(index, { dc: dc === "" ? 15 : dc })} className="w-32" />
          <SelectField label={t("On a failure")} value={String(row.condition ?? "prone")} options={ON_HIT_CONDITIONS.map((value) => ({ value, label: value }))} onChange={(condition) => edit(index, { condition })} className="w-40" />
          <button type="button" aria-label={t("Remove this save")} onClick={() => onChange(rows.filter((_, at) => at !== index))} className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}>
            <Trash2 className="size-3.5" />
          </button>
          <div className="basis-full">
            <FieldLabel>{t("Only against")}</FieldLabel>
            <ToggleChips options={CREATURE_WORDS} selected={list(row.vs)} onChange={(vs) => edit(index, { vs: vs.length ? vs : undefined })} />
          </div>
        </div>
      ))}
      {rows.length < 4 ? (
        <button type="button" onClick={() => onChange([...rows, { save: "str", dc: 15, condition: "prone" }])} className={cn(ui.btnSmall, addChip, "w-fit")}>
          <Plus className="size-3" /> {t("Save on a hit")}
        </button>
      ) : null}
    </div>
  );
}

export function WeaponRidersBlock({ data, set }: Props) {
  const t = useT();
  const riders = sub(data.weaponRiders);
  const put = (patch: Mech) => set({ weaponRiders: clean({ ...riders, ...patch }) });
  const extra = Array.isArray(riders.extra) ? (riders.extra as Mech[]) : [];
  const crit = Array.isArray(riders.critExtra) ? (riders.critExtra as Mech[]) : [];
  const bonusVs = sub(riders.bonusVs);
  const onHit = Array.isArray(riders.onHit) ? (riders.onHit as Mech[]) : [];
  // Hidden on a host whose schema would drop the rows unread.
  const offersOnHit = hostOffers(useCapabilities(), "weaponOnHit");
  const summary = [num(riders.bonus) ? `+${num(riders.bonus)}` : "", ...extra.map((row) => `+${String(row.dice)} ${workshopOptionLabel(String(row.type), t.locale)}`), ...onHit.map((row) => t("DC {dc} or {condition}", { dc: num(row.dc), condition: workshopOptionLabel(String(row.condition), t.locale) }))].filter(Boolean).join(", ");
  return (
    <MechGroup title={t("What the weapon's magic adds")} summary={summary || t("nothing yet")} open={Object.keys(riders).length > 0}>
      <NumberField label={t("Bonus to hit and damage")} value={num(riders.bonus)} min={0} max={3} onChange={(bonus) => put({ bonus: optional(bonus) })} />
      <SelectField label={t("Damage type becomes")} value={String(riders.damageType ?? "")} options={[{ value: "", label: t("unchanged") }, ...DAMAGE_TYPES.map((value) => ({ value, label: value }))]} onChange={(damageType) => put({ damageType: damageType || undefined })} />
      <NumberField label={t("Thrown range (ft)")} value={num(riders.rangeFt)} min={0} max={600} step={5} onChange={(rangeFt) => put({ rangeFt: optional(rangeFt) })} />
      <NumberField label={t("Long range (ft)")} value={num(riders.longRangeFt)} min={0} max={1200} step={5} onChange={(longRangeFt) => put({ longRangeFt: optional(longRangeFt) })} />
      <DiceRows title={t("Extra dice on every hit")} rows={extra} onChange={(next) => put({ extra: next.length ? next : undefined })} />
      <DiceRows title={t("Extra dice on a critical hit")} rows={crit} onChange={(next) => put({ critExtra: next.length ? next : undefined })} />
      {offersOnHit ? <OnHitRows rows={onHit} onChange={(next) => put({ onHit: next.length ? next : undefined })} /> : null}
      <NumberField label={t("More to hit and damage against")} value={num(bonusVs.bonus)} min={0} max={3} onChange={(bonus) => put({ bonusVs: bonus ? { types: list(bonusVs.types), bonus } : undefined })} />
      {riders.bonusVs ? (
        <div className="col-span-2 sm:col-span-3">
          <ToggleChips options={CREATURE_WORDS} selected={list(bonusVs.types)} onChange={(types) => put({ bonusVs: { ...bonusVs, types } })} />
        </div>
      ) : null}
    </MechGroup>
  );
}

export function ArmorRidersBlock({ data, set }: Props) {
  const t = useT();
  const riders = sub(data.armorRiders);
  const put = (patch: Mech) => set({ armorRiders: clean({ ...riders, ...patch }) });
  return (
    <MechGroup title={t("What the armour's magic adds")} summary={num(riders.bonus) ? t("+{bonus} AC", { bonus: num(riders.bonus) }) : t("nothing yet")} open={Object.keys(riders).length > 0}>
      <NumberField label={t("Bonus to AC")} value={num(riders.bonus)} min={0} max={3} onChange={(bonus) => put({ bonus: optional(bonus) })} />
      <div className="col-span-2 flex flex-wrap items-end gap-3 pb-1 sm:col-span-3">
        <CheckField label={t("No Strength requirement")} checked={riders.noStrength === true} onChange={(on) => put({ noStrength: on || undefined })} />
        <CheckField label={t("No Stealth disadvantage")} checked={riders.noStealthPenalty === true} onChange={(on) => put({ noStealthPenalty: on || undefined })} />
        <CheckField label={t("Worn as if trained")} checked={riders.proficientAnyway === true} onChange={(on) => put({ proficientAnyway: on || undefined })} />
        <CheckField label={t("Critical hits become normal hits")} checked={riders.critProof === true} onChange={(on) => put({ critProof: on || undefined })} />
      </div>
    </MechGroup>
  );
}

export function ChargesBlock({ data, set }: Props) {
  const _displayRu = useDisplayT();
  const t = useT();
  const charges = sub(data.charges);
  const put = (patch: Mech) => set({ charges: clean({ ...charges, ...patch }) });
  const regain = String(charges.regain ?? "");
  return (
    <MechGroup title={t("Charges")} summary={charges.max ? `${String(charges.max)}${regain ? t(charges.regainAtDusk === true ? ", {regain} back at dusk" : ", {regain} back at dawn", { regain: regain === "all" ? t("all") : regain }) : t(", never refill")}` : t("none", { context: "workshop.homebrew.hazard.none" })} open={Boolean(charges.max)}>
      <TextField label={t("Most it holds")} value={String(charges.max ?? "")} onChange={(max) => (max ? put({ max: /^\d+$/.test(max) ? Number(max) : max }) : set({ charges: undefined }))} placeholder={_displayRu("7 or 1d4-1")} maxLength={20} hint={t("A number, or dice rolled the first time it is used.")} />
      <SelectField label={t("At dawn")} value={regain === "all" ? "all" : regain ? "dice" : ""} options={[{ value: "", label: t("nothing comes back") }, { value: "all", label: t("every charge") }, { value: "dice", label: t("dice of charges") }]} onChange={(next) => put({ regain: next === "all" ? "all" : next === "dice" ? "1d6+1" : undefined })} />
      {regain && regain !== "all" ? <TextField label={t("Regains")} value={regain} onChange={(dice) => put({ regain: dice || undefined })} maxLength={20} /> : null}
      <div className="col-span-2 flex flex-wrap items-end gap-3 pb-1">
        <CheckField label={t("Last charge: d20, a 1 destroys it")} checked={charges.lastChargeD20 === true} onChange={(on) => put({ lastChargeD20: on || undefined })} />
        <CheckField label={t("Gone when the last is spent")} checked={charges.spentAway === true} onChange={(on) => put({ spentAway: on || undefined })} />
        {regain ? <CheckField label={t("Comes back at dusk, not dawn")} checked={charges.regainAtDusk === true} onChange={(on) => put({ regainAtDusk: on || undefined })} /> : null}
      </div>
      {/* The staffs' last-charge d20 (SRD 5.1): a 1 can leave a plain item, a 20 refill it. */}
      <TextField label={t("Last charge, on a 1 it becomes")} value={String(charges.lastChargeBecomes ?? "")} onChange={(item) => put({ lastChargeBecomes: item || undefined })} placeholder={_displayRu("Quarterstaff")} maxLength={60} hint={t("The plain item left when the last charge's d20 shows 1. Leave empty if a 1 destroys it or does nothing.")} />
      <TextField label={t("Last charge, on a 20 it regains")} value={String(charges.lastChargeRegain ?? "")} onChange={(dice) => put({ lastChargeRegain: dice || undefined })} placeholder="1d8+2" maxLength={20} hint={t("Dice of charges back when the last charge's d20 shows 20.")} />
      <TextField label={t("Once a day it can")} value={String(charges.daily ?? "")} onChange={(daily) => put({ daily: daily || undefined })} placeholder={_displayRu("turn resistance into immunity for 10 minutes")} maxLength={200} className="col-span-2 sm:col-span-4" />
    </MechGroup>
  );
}

export function ItemSpellsBlock({ data, set }: Props) {
  const t = useT();
  const spells = Array.isArray(data.spells) ? (data.spells as Mech[]) : [];
  const put = (next: Mech[]) => set({ spells: next.length ? next : undefined });
  const edit = (index: number, patch: Mech) => put(spells.map((entry, at) => (at === index ? { ...entry, ...patch } : entry)));
  // A host from before these fields drops them unread.
  const offersCast = hostOffers(useCapabilities(), "itemCastFields");
  return (
    <MechGroup title={t("Spells its charges cast")} summary={spells.length ? spells.map((row) => contentName("spells", String(row.spell), t.locale)).join(", ") : t("none", { context: "workshop.homebrew.hazard.none" })} open={spells.length > 0}>
      {spells.map((row, index) => (
        // Tops aligned: a hint under a field lifted its input above its
        // neighbours' when the row sat on its bottom edge. What has no caption
        // (the spell's name, the switches, the remove button) drops by one.
        <div key={index} className="live-in col-span-2 flex flex-wrap items-start gap-2 sm:col-span-4">
          <span className="min-w-32 pt-7 text-xs text-stone-200">{String(row.spell)}</span>
          <NumberField label={t("Charges")} value={num(row.charges, 1)} min={0} max={50} onChange={(charges) => put(spells.map((entry, at) => (at === index ? { ...entry, charges: charges === "" ? 1 : charges } : entry)))} className="w-24" />
          <NumberField label={t("Cast at level")} value={num(row.level, 1)} min={0} max={9} onChange={(level) => put(spells.map((entry, at) => (at === index ? { ...entry, level: level === "" ? 1 : level } : entry)))} className="w-24" />
          <div className="pt-5"><CheckField label={t("Each charge more, a level up")} checked={row.perCharge === true} onChange={(perCharge) => put(spells.map((entry, at) => (at === index ? { ...entry, perCharge: perCharge || undefined } : entry)))} /></div>
          {/* A row with no DC of its own (a copied Staff of Healing's) shows
              empty, as its hint reads, not the 0 the number's fallback made. */}
          <NumberField label={t("Save DC")} value={num(row.dc) >= 1 ? num(row.dc) : ""} min={1} max={30} onChange={(dc) => put(spells.map((entry, at) => (at === index ? { ...entry, dc: optional(dc) } : entry)))} hint={t("Empty: the wielder's own.")} className="w-28" />
          {/* A potion of a spell, a bead that bursts, a wand of one bolt:
              the engine spends the item on the cast (src/lib/dm/item-use.ts). */}
          {offersCast ? (
            <>
              <NumberField label={t("Attack bonus")} value={typeof row.attackBonus === "number" ? row.attackBonus : ""} min={-5} max={20} onChange={(attackBonus) => edit(index, { attackBonus: attackBonus === "" ? undefined : attackBonus })} hint={t("Empty: the wielder's own.")} className="w-28" />
              <div className="pt-5"><CheckField label={t("Used up when cast")} checked={row.usesUp === true} onChange={(usesUp) => edit(index, { usesUp: usesUp || undefined })} /></div>
              <div className="pt-5"><CheckField label={t("Cast as a bonus action")} checked={row.bonusAction === true} onChange={(bonusAction) => edit(index, { bonusAction: bonusAction || undefined })} /></div>
            </>
          ) : null}
          <button type="button" aria-label={t("Remove {name}", { name: String(row.spell) })} onClick={() => put(spells.filter((_, at) => at !== index))} className={cn(ui.iconAction, rowIcon, "mt-6 hover:text-red-300")}>
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ))}
      <div className="col-span-2 sm:col-span-4">
        <ContentPick
          kind="spells"
          label={t("Find a spell the item casts")}
          placeholder={t("Add a spell it casts...")}
          onPick={(entry) => {
            if (spells.some((row) => textKey(String(row.spell)) === textKey(entry.name))) return;
            put([...spells, { spell: entry.name, charges: 1, level: typeof entry.level === "number" ? entry.level : 1 }]);
          }}
        />
      </div>
    </MechGroup>
  );
}

export function ChecksBlock({ data, set }: Props) {
  const t = useT();
  const checks = sub(data.checks);
  const skillBonus = sub(checks.skillBonus) as Record<string, number>;
  const put = (patch: Mech) => set({ checks: clean({ ...checks, ...patch }) });
  const bonused = Object.keys(skillBonus);
  const locks = typeof checks.lockBonus === "number";
  // The app's workshop can open a host from before the lock pick, whose item
  // schema drops lockBonus unread: the chip is offered only where it keeps.
  const offersLocks = hostOffers(useCapabilities(), "itemLockBonus");
  return (
    <MechGroup title={t("What it adds to checks")} summary={[num(checks.bonus) ? t("+{bonus} to every check", { bonus: num(checks.bonus) }) : "", ...bonused.map((skill) => `+${skillBonus[skill]} ${workshopOptionLabel(skill, t.locale)}`), locks ? `+${num(checks.lockBonus)} ${t("picking locks")}` : "", list(checks.advantage).length ? t("advantage on {list}", { list: list(checks.advantage).map(value => workshopOptionLabel(value, t.locale)).join(", ") }) : ""].filter(Boolean).join(", ") || t("nothing")} open={Object.keys(checks).length > 0}>
      <NumberField label={t("Every ability check")} value={num(checks.bonus)} min={-5} max={5} onChange={(bonus) => put({ bonus: optional(bonus) })} />
      <div className="col-span-2 sm:col-span-4">
        <span className="text-[11px] text-stone-400">{t("A bonus to these checks")}</span>
        <ToggleChips
          options={offersLocks ? CHECK_TARGETS : SKILL_IDS}
          labels={CHECK_LABELS}
          selected={locks ? [...bonused, LOCKS] : bonused}
          onChange={(next) =>
            put({
              skillBonus: clean(Object.fromEntries(next.filter((skill) => skill !== LOCKS).map((skill) => [skill, skillBonus[skill] ?? 2]))),
              lockBonus: next.includes(LOCKS) ? (locks ? num(checks.lockBonus) : 2) : undefined,
            })
          }
        />
      </div>
      {bonused.map((skill) => (
        <NumberField key={skill} label={skill.replace(/_/g, " ")} value={skillBonus[skill]} min={-10} max={10} onChange={(value) => put({ skillBonus: clean({ ...skillBonus, [skill]: value === "" ? undefined : value }) })} />
      ))}
      {locks ? (
        <NumberField label="picking locks" value={num(checks.lockBonus)} min={-10} max={10} onChange={(value) => put({ lockBonus: value === "" ? undefined : value })} hint="A Dexterity check to pick a lock, with thieves' tools or without." />
      ) : null}
      <div className="col-span-2 sm:col-span-4">
        <span className="text-[11px] text-stone-400">{t("Advantage on")}</span>
        <ToggleChips options={SKILL_IDS} labels={SKILL_LABELS} selected={list(checks.advantage)} onChange={(next) => put({ advantage: next.length ? next : undefined })} />
      </div>
    </MechGroup>
  );
}

export function AttunementBlock({ data, set }: Props) {
  const _displayRu = useDisplayT();
  const t = useT();
  const rule = sub(data.attunedBy);
  const classes = list(rule.classes);
  const put = (patch: Mech) => {
    const next = { ...rule, ...patch };
    const text = attunedByText({
      classes: list(next.classes),
      spellcaster: next.spellcaster === true,
      race: next.race ? String(next.race) : undefined,
      alignment: next.alignment ? String(next.alignment) : undefined,
    });
    set({ attunedBy: text ? clean({ ...next, text }) : undefined });
  };
  // Who may attune and a curse both mean nothing to an item nobody attunes.
  const idle = data.requiresAttunement !== true && Boolean(data.attunedBy || data.cursed);
  return (
    <MechGroup title={t("Who may attune, and a curse")} summary={[String(rule.text ?? ""), data.cursed ? t("cursed") : "", data.carried ? t("works from the pack") : ""].filter(Boolean).join(", ") || t("anyone")} open={Boolean(data.attunedBy || data.cursed || data.carried)}>
      <div className="col-span-2 sm:col-span-4">
        <span className="text-[11px] text-stone-400">{t("Only these classes")}</span>
        <ToggleChips options={CLASS_WORDS} selected={classes} onChange={(next) => put({ classes: next.length ? next : undefined })} />
      </div>
      <div className="flex items-end pb-1">
        <CheckField label={t("Any spellcaster")} checked={rule.spellcaster === true} onChange={(on) => put({ spellcaster: on || undefined })} />
      </div>
      <TextField label={t("Only a (race)")} value={String(rule.race ?? "")} onChange={(race) => put({ race: race || undefined })} placeholder={_displayRu("dwarf")} maxLength={40} />
      <TextField label={t("Only of alignment")} value={String(rule.alignment ?? "")} onChange={(alignment) => put({ alignment: alignment || undefined })} placeholder={_displayRu("good")} maxLength={40} />
      {idle ? (
        <p role="note" className="col-span-2 text-xs text-amber-300 sm:col-span-4">
          {t("These take effect only when the item requires attunement: tick \"Requires attunement\" above.")}
        </p>
      ) : null}
      <div className="col-span-2 flex flex-wrap items-end gap-3 pb-1 sm:col-span-4">
        <CheckField label={t("Cursed: the attunement holds until remove curse")} checked={data.cursed === true} onChange={(on) => set({ cursed: on || undefined })} />
        <CheckField label={t("Works from the pack, worn or not")} checked={data.carried === true} onChange={(on) => set({ carried: on || undefined })} />
      </div>
    </MechGroup>
  );
}

// What the item heals when it is eaten, drunk or used (a baker's loaf's 5, a
// tonic's 2d4+2): use_item rolls it on whoever takes it and the item is used
// up, and in a fight the Hand deals it as a card (src/lib/dm/item-logic.ts).
// Hidden on a host that would drop it unread.
export function HealsField({ data, set }: Props) {
  const t = useT();
  if (!hostOffers(useCapabilities(), "itemHeals")) {
    return null;
  }
  return (
    <TextField
      label={t("Heals when used")}
      value={String(data.heals ?? "")}
      onChange={(heals) => set({ heals: heals.trim() ? heals : undefined })}
      placeholder={t("5 or 2d4+2")}
      maxLength={20}
      hint={t("A number or dice. Eaten, drunk or used, it is used up and heals that much; in a fight it is a card in the Hand. Leave empty if it heals nothing.")}
      className="col-span-2"
    />
  );
}

// The spell a workshop scroll holds, picked from the spells the table knows:
// read with the scroll's rules (src/lib/srd/scrolls.ts), its class lists and
// its level checked. Shown only for an item tagged a scroll, and hidden on a
// host that would drop it unread.
export function ScrollSpellField({ data, set }: Props) {
  const t = useT();
  if (!hostOffers(useCapabilities(), "itemCastFields")) {
    return null;
  }
  const held = typeof data.scrollSpell === "string" ? data.scrollSpell : "";
  return (
    <div className="space-y-1">
      <FieldLabel>{t("The spell it holds")}</FieldLabel>
      {held ? (
        <div className="live-in flex items-center gap-2">
          <span className="text-sm text-stone-200">{contentName("spells", held, t.locale)}</span>
          <button type="button" aria-label={t("Remove {name}", { name: contentName("spells", held, t.locale) })} onClick={() => set({ scrollSpell: undefined })} className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}>
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ) : (
        <ContentPick kind="spells" field label={t("Find the spell the scroll holds")} placeholder={t("Pick the spell it holds...")} onPick={(entry) => set({ scrollSpell: entry.name })} />
      )}
      <p className="text-[11px] text-stone-500">{t("Read as a spell scroll: only a class with the spell on its list can read it, and one above the reader's level needs a check.")}</p>
    </div>
  );
}

// The published item this one runs as under its own name ("Runs as"), as a
// spell copy runs as its own: a renamed Alchemist's Fire is thrown as one,
// a renamed Potion of Invisibility turns its drinker invisible, a renamed
// Pearl of Power recovers a slot (src/lib/srd/item-row.ts itemRunsAs). A copy
// starts with the item it came from; picked from the catalog, never typed.
// Hidden on a host that would drop it unread.
export function RunsAsField({ data, set }: Props) {
  const t = useT();
  if (!hostOffers(useCapabilities(), "itemRunsAs")) {
    return null;
  }
  const runsAs = typeof data.runsAs === "string" ? data.runsAs : "";
  return (
    <div className="space-y-1">
      <FieldLabel>{t("Runs as")}</FieldLabel>
      {runsAs ? (
        <div className="live-in flex items-center gap-2">
          <span className="text-sm text-stone-200">{contentName("items", runsAs, t.locale)}</span>
          {/* Cleared, it stays empty: the copy's source no longer stands in. */}
          <button type="button" aria-label={t("Remove {name}", { name: contentName("items", runsAs, t.locale) })} onClick={() => set({ runsAs: "" })} className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}>
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ) : (
        <ContentPick kind="items" field label={t("Find the published item it runs as")} placeholder={t("Pick a published item...")} onPick={(entry) => set({ runsAs: entry.name })} />
      )}
      <p className="text-[11px] text-stone-500">{t("The engine uses that item's rules for this one, under this item's name: what a potion does when drunk, a flask when thrown, a poison when it coats a blade. Leave empty for an item of its own.")}</p>
    </div>
  );
}
