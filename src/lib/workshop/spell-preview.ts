import { translate, type Locale } from "@/lib/i18n/translate";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { baseDamageDice, baseHealingDice, damageTypeFor, halfOnSaveFor, saveAbilityFor } from "@/lib/srd/spell-scaling";
import { normalizeSpellMech } from "@/lib/homebrew/gear";
import { mechSpellDamage } from "@/lib/srd/spell-dice";

// The spell editor's preview (src/app/workshop/homebrew/SpellFields.tsx):
// what the engine resolves for a draft, worked out the way the server works
// it out for the saved spell (src/lib/content/index.ts spellDamageFor), so
// the line the DM reads is the one the table rolls.

type Data = Record<string, unknown>;

// What the engine resolves for this draft, as one line, and the places the
// words and the block disagree (the block wins; the words are for players).
export function effectiveSpellPreview(data: Data, locale: Locale = "en"): { line: string; conflicts: string[] } {
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const ability = (id: string) => locale === "ru" ? t(id.toUpperCase()) : id.toUpperCase();
  const desc = String(data.desc ?? "");
  const level = typeof data.level === "number" ? data.level : 1;
  // The block at the spell's level, as the save stores it (gear.ts).
  const mech = normalizeSpellMech(data.mech, level);
  const read = { dice: baseDamageDice(desc), heal: baseHealingDice(desc), save: saveAbilityFor(desc), half: halfOnSaveFor(desc), type: damageTypeFor(desc) };
  const rolled = mechSpellDamage({
    spell: String(data.runsAs ?? ""),
    mech,
    spellLevel: level,
    casterLevel: 1,
    desc,
    higherLevel: String(data.higher_level ?? ""),
  });
  const fromBlock = Boolean(mech?.dice || mech?.darts);
  const dice = rolled?.dice ?? null;
  const type = mech?.damageType ?? read.type;
  const save = mech?.save ?? read.save;
  const half = mech ? Boolean(mech.halfOnSave) : read.half;
  const heals = mech?.resolution === "heal" || (!mech && !dice && read.heal);
  const parts: string[] = [];
  if (mech?.noDamage || mech?.resolution === "utility" || mech?.resolution === "summon") {
    parts.push(t("rolls no damage (the block says so)"));
  } else if (heals && mech?.healing) {
    // The number the heal tool lands, with no modifier (heal-spell.ts).
    parts.push(t("heals {amount}{scaling} (from the block's number)", { amount: mech.healing.flat, scaling: mech.healing.perSlotLevel ? t(", +{amount} per slot level above", { amount: mech.healing.perSlotLevel }) : "" }));
  } else if (heals) {
    parts.push(t("heals {dice}", { dice: read.heal ?? t("what the block says") }));
  } else if (dice) {
    parts.push(t("{dice}{type} damage at level {level} ({source})", { dice: dice!, type: type ? ` ${damageTypeWord(type, locale)}` : "", level, source: t(fromBlock ? "from the block's dice" : "read from the description") }));
  } else {
    parts.push(t("no dice"));
  }
  if (save) parts.push(t("{ability} save{half}{source}", { ability: ability(save), half: half ? t(", half on a success") : "", source: mech?.save ? t(" (from the block)") : "" }));
  if (mech?.resolution === "attack") parts.push(t("a spell attack roll"));
  const conflicts: string[] = [];
  if (fromBlock && read.dice && mech?.dice && read.dice.replace(/\s+/g, "") !== String(mech.dice.base).replace(/\s+/g, "")) {
    conflicts.push(t("The description says {description}, the block {block}: the table rolls the block's. Change the dice in the block below, or clear them there to read the words.", { description: read.dice, block: String(mech.dice.base) }));
  }
  if (mech?.save && read.save && mech.save !== read.save) {
    conflicts.push(t("The description asks a {description} save, the block a {block} save: the block's is rolled.", { description: ability(read.save), block: ability(mech.save) }));
  }
  if (mech?.damageType && read.type && mech.damageType !== read.type) {
    conflicts.push(t("The description says {description} damage, the block {block}: the block's type is dealt.", { description: damageTypeWord(read.type, locale), block: damageTypeWord(mech.damageType, locale) }));
  }
  if ((mech?.noDamage || mech?.resolution === "utility") && read.dice) {
    conflicts.push(t("The description mentions {dice}, but the block deals no damage: none is rolled.", { dice: read.dice }));
  }
  return { line: parts.join(", "), conflicts };
}
