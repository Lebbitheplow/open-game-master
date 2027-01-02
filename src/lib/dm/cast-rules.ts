// May this character cast this spell, and what does the cast cost.
//
// Before this module every cast path asked its own version of the question.
// cast_at_enemy read hit points, use_spell_slot read the spell list and the
// wild shape, pc_attack read neither slot nor list, and none of them read the
// turn. The rules are gathered here, one function each, and
// src/lib/dm/cast-guard.ts asks them in order above the first spend.
//
// Pure: the sheet, the spell's facts and the turn budget come in as values,
// so scripts/test-cast-rules.mjs walks every branch without a database.

import { heldActionNamed, type ActionHolder } from "@/lib/srd/workshop-actions";
import { resourceName } from "@/lib/srd/class-resources";
import type { SubclassExtras } from "@/lib/srd/subclass-tables";
import { castsWithHandsFull } from "@/lib/srd/feat-combat";
import { holdsFeat } from "@/lib/srd/feat-effects";
import type { CharacterSheet, EquipmentItem } from "@/lib/schemas/sheet";
import { acBreakdownFor } from "@/lib/srd";
import { subclassSpellsFor } from "@/lib/srd/features";
import type { CastingTime, SpellFacts } from "@/lib/srd/spell-facts";
import { casterViewsOf, notReadyReason, spellbookOf, spellOnCasterList } from "@/lib/srd/spell-prep";
import { wearsUntrainedArmor } from "@/lib/srd/armor";
import { matchWeapon } from "@/lib/srd/weapons";
import { spendAction, type TurnBudget } from "@/lib/dm/action-budget";
import { spendActionCast } from "@/lib/dm/ar-ws-cantrip-attack";
import { masteredSpell, pactLevelFor } from "@/lib/dm/cast-slot-choice";
import { toolError, type ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { writtenRituals } from "@/lib/srd/ritual-book";
import { beastShapeMaterialProblem } from "@/lib/dm/mt-srd-druid";
import { subtleSpellPaid } from "@/lib/dm/mt-srd-metamagic-logic";
import { hasItemTag } from "@/lib/srd/item-tags";
import { focusMissing, focusProblem as focusRefusal } from "@/lib/dm/cast-materials";
import { wieldedWeaponFocus } from "@/lib/dm/ar-wbf-bard-casting-logic";
import { projectedComponents } from "@/lib/dm/ar-wbf-warlock-projection-logic";
import { telekineticComponents } from "@/lib/dm/ar-wbf-feat-doors-logic";
import { holdsFeature, isConditionNamed } from "@/lib/srd/feature-names";
import { classSpellGrants, pactRitualOf } from "@/lib/srd/class-spell-grants";
import { grantedCastFor, grantUses, type GrantedCast } from "@/lib/srd/granted-casts";
import type { RacialCantripChoices } from "@/lib/srd/racial-cantrips";
import { castElsewhere } from "@/lib/dm/sheet-name-logic";
import { stolenSpellsOf } from "@/lib/srd/stolen-spells";

export type CastRefusal = ToolError;

type Caster = Pick<
  CharacterSheet,
  | "name"
  | "class"
  | "level"
  | "subclass"
  | "classes"
  | "abilities"
  | "spellcasting"
  | "conditions"
  | "features"
  | "feats"
  | "equipment"
  | "proficiencies"
  | "wildShape"
  | "gold"
  | "copper"
> & {
  // An invocation's or a race's cast (src/lib/srd/granted-casts.ts) reads
  // these; a sheet always carries them.
  race?: string;
  racialChoices?: RacialCantripChoices;
  resources?: CharacterSheet["resources"];
};

// A spell's names, compared whole: as written, the content's name and its
// aliases.
export function namesOf(spell: string, facts: SpellFacts | null): Set<string> {
  return new Set([spell, facts?.name ?? "", ...(facts?.aliases ?? [])].map(textKey).filter(Boolean));
}

export const hasName = (list: string[] | undefined, names: Set<string>) =>
  (list ?? []).some((entry) => names.has(textKey(entry)));

// ---- who holds the spell ----

// Classes whose Spellcasting feature lets them cast a spell they hold as a
// ritual (SRD 5.1; the artificer is ODM's).
const RITUAL_CASTERS = new Set(["bard", "cleric", "druid", "wizard", "artificer"]);

export function canCastRituals(sheet: Caster): boolean {
  const classIds = sheet.classes?.length ? sheet.classes.map((entry) => entry.id) : [sheet.class];
  return (
    classIds.some((id) => RITUAL_CASTERS.has(id.trim().toLowerCase())) ||
    holdsFeat(sheet, "ritual caster") ||
    holdsFeat(sheet, "book of ancient secrets") ||
    // Hot-Sim Focus (netrunner): "May run any known program with the ritual
    // tag over 10 minutes without spending a slot".
    holdsFeature(sheet as Parameters<typeof holdsFeature>[0], "Hot-Sim Focus")
  );
}

// The caster has the spell ready: a cantrip they know, a spell they know or
// have prepared, or one their subclass keeps always prepared. A spell waiting
// for a long rest, or only written in a wizard's book, is not ready. A wizard
// casting a RITUAL reads it from the book.
export function spellHeldProblem(
  sheet: Caster,
  spell: string,
  facts: SpellFacts | null,
  // The table's workshop and pack subclasses, for their always-prepared lists.
  options: { ritual?: boolean; extras?: SubclassExtras } = {},
): ToolError | null {
  // A workshop feature's action the sheet holds is its own to play, with no
  // Spellcasting feature or list (src/lib/srd/workshop-actions.ts).
  if (heldActionNamed(sheet as ActionHolder, spell)) {
    return null;
  }
  const casting = sheet.spellcasting;
  const names = namesOf(spell, facts);
  if (!casting) {
    // A tiefling fighter's Infernal Legacy is cast with no Spellcasting
    // feature at all (granted-casts.ts).
    const granted = grantedCastFor(grantSheet(sheet), names);
    // A feature's ritual (Spirit Seeker) is cast as one and no other way.
    if (granted?.ritualOnly && !options.ritual) {
      return { error: `${sheet.name} casts ${facts?.name ?? spell} through ${granted.source} as a ritual only: ten minutes longer, no slot. Send ritual true.`, retry: true };
    }
    const grant = options.ritual && !granted?.ritualOnly ? null : granted;
    return grant
      ? grantUseProblem(sheet, grant, facts?.name ?? spell)
      : (castElsewhere(sheet, spell, facts?.name ?? null) ?? { error: `${sheet.name} has no Spellcasting feature and cannot cast spells.`, refused: "rules" });
  }
  const views = casterViewsOf(sheet);
  // A ritual is cast through the class (or book) that holds it, and only a
  // ritual caster's hold counts: a sorcerer's known ritual on a
  // sorcerer-cleric is cast from a slot. A spell without the ritual tag
  // falls through, and ritualProblem names that.
  if (options.ritual && facts?.ritual) {
    const ritual = ritualHolderProblem(sheet, views, names, facts.name, facts, options.extras);
    if (ritual !== undefined) {
      return ritual;
    }
  }
  const lists = [casting, ...(casting.casters ?? [])];
  if (lists.some((entry) => hasName([...(entry.cantrips ?? []), ...entry.known, ...entry.prepared], names))) {
    return null;
  }
  if (views.some((view) => hasName(spellsGivenTo(view, options.extras), names))) {
    return null;
  }
  // A spell the rogue stole (Spell Thief): theirs to cast with their own
  // slots while its mark lasts (src/lib/srd/stolen-spells.ts).
  if (hasName(stolenSpellsOf(sheet.conditions), names)) {
    return null;
  }
  // An invocation's spell (Armor of Shadows' mage armor) or a race's
  // (Infernal Legacy's hellish rebuke), which no list holds.
  const grant = options.ritual ? null : grantedCastFor(grantSheet(sheet), names);
  if (grant) {
    return grantUseProblem(sheet, grant, facts?.name ?? spell);
  }
  const ready = [...new Set(lists.flatMap((entry) => [...(entry.cantrips ?? []), ...entry.known, ...entry.prepared]))];
  // A spell the rules know that the caster lacks is the game saying no; a
  // name nobody knows (a typo, another language) is the call's to fix.
  return (
    notReadyReason(casting, facts?.name ?? spell, sheet.class) ??
    notReadyReason(casting, spell, sheet.class) ??
    // A feature sent as a spell (Lay on Hands), or a spell they carry a
    // scroll of: the tool that takes it (sheet-name-logic.ts).
    castElsewhere(sheet, spell, facts?.name ?? null) ??
    (facts
      ? {
          error: `${sheet.name} cannot cast "${spell}": it is not among the spells they know or have prepared (${ready.join(", ") || "none"}).`,
          refused: "rules",
        }
      : {
          error: `No spell called "${spell}" is known. ${sheet.name} knows or has prepared ${ready.join(", ") || "no spells"}: send the one meant, by the name on the sheet.`,
          retry: true,
        })
  );
}

// ---- a spell an invocation or a race casts ----

function grantSheet(sheet: Caster) {
  return { race: sheet.race ?? "", level: sheet.level, features: sheet.features, racialChoices: sheet.racialChoices };
}

// What a class gives its hero without a pick: the subclass's always-prepared
// spells, and a spell a class feature teaches (Pact of the Chain's find
// familiar). The sheet's lists hold the second only when the builder wrote it
// there: a hero made through the sheet route had the pact and was told they do
// not know its spell (arc run 2026-12-28, #38).
function spellsGivenTo(view: ReturnType<typeof casterViewsOf>[number], extras?: SubclassExtras): string[] {
  return [...subclassSpellsFor(view.classId, view.subclass, view.level, extras, view.features), ...classSpellGrants(view).learned];
}

// Whether the class's own lists (or its subclass's always-prepared spells)
// hold the spell: then it is cast as a class spell, with a slot.
function classHolds(sheet: Caster, names: Set<string>, extras?: SubclassExtras): boolean {
  const casting = sheet.spellcasting;
  if (!casting) {
    return false;
  }
  if ([casting, ...(casting.casters ?? [])].some((entry) => hasName([...(entry.cantrips ?? []), ...entry.known, ...entry.prepared], names))) {
    return true;
  }
  return casterViewsOf(sheet).some((view) => hasName(spellsGivenTo(view, extras), names));
}

// The invocation or racial trait the spell is cast through, when the class's
// lists do not hold it (src/lib/srd/granted-casts.ts), or null.
export function grantedCastOf(sheet: Caster, spell: string, facts: SpellFacts | null, extras?: SubclassExtras): GrantedCast | null {
  const names = namesOf(spell, facts);
  if (!classHolds(sheet, names, extras)) {
    return grantedCastFor(grantSheet(sheet), names);
  }
  // A race's free cast of a spell the class holds too (a tiefling wizard's
  // darkness, a Topaz wizard's misty step) is spent before a slot, as a
  // feat's free cast is (issue #833: the class's slot was always spent, and
  // the free use never was). The class's slots cast it once the use is gone.
  const grant = grantedCastFor(grantSheet(sheet), names);
  if (grant?.slot !== "free") {
    return null;
  }
  const uses = grantUses(sheet.resources, grant);
  // "at will, without expending a spell slot": an invocation's spell the
  // warlock has on a list as well (a multiclass wizard's mage armor) cost
  // them a slot every time.
  const atWill = !uses && !grant.ritualOnly && !grant.note && (facts?.level ?? 0) > 0;
  if (!atWill && !(uses && uses.left > 0)) {
    return null;
  }
  // "On yourself" holds the free casting alone, at will or counted: the slot
  // still casts it on anyone (a monk of Ride the Wind who prepares fly).
  const { selfOnly, ...free } = grant;
  return { ...free, slotsToo: true, ...(selfOnly ? { freeLimit: { words: "on themselves", ...grant.freeLimit, selfOnly: true } } : {}) };
}

// A grant whose uses are spent: Infernal Legacy's hellish rebuke cast
// today, Thief of Five Fates' bane. A counter the sheet does not carry yet
// has its use. A grant the character's own slots can cast too (a workshop
// option's misty step, issue #833) is not refused: a slot pays.
function grantUseProblem(sheet: Caster, grant: GrantedCast, spell: string): ToolError | null {
  const uses = grantUses(sheet.resources, grant);
  if (uses && uses.left <= 0 && !grant.slotsToo && grant.cost && grant.counter) {
    // A cast priced in a shared pool (a monk's ki, mt-mr-casts.ts).
    const pool = sheet.resources?.[grant.counter];
    return {
      error: `${sheet.name} casts ${spell} through ${grant.source} for ${grant.cost} ${resourceName(grant.counter)}, and has ${pool ? pool.max - pool.used : 0} left. It comes back after a ${grant.rest ?? "long"} rest.`,
      refused: "rules",
    };
  }
  if (uses && uses.left <= 0 && !grant.slotsToo) {
    const times = uses.max === 1 ? "once" : `${uses.max} times`;
    return {
      error: `${sheet.name} casts ${spell} through ${grant.source} ${times}, and again after a ${grant.rest ?? "long"} rest; ${uses.max === 1 ? "that use is" : "those uses are"} spent.`,
      refused: "rules",
    };
  }
  return null;
}

// Whether a free grant casts this time without a slot: a cantrip or an
// at-will grant always; a counted one while a use is left, at its own level
// (a level named above it, on a grant the slots can cast too, is a slot's
// casting, as a feat's free cast is).
export function grantCastsFree(sheet: Pick<Caster, "resources">, grant: GrantedCast | null, facts: SpellFacts | null, named: number | undefined): boolean {
  if (!grant || grant.slot !== "free") {
    return false;
  }
  const uses = grantUses(sheet.resources, grant);
  if (uses && uses.left <= 0) {
    return false;
  }
  const own = grant.castAt ?? facts?.level;
  return !(grant.slotsToo && named !== undefined && own !== undefined && named !== own);
}

// The components as this caster casts the spell: an invocation that casts
// "without ... material components" needs none, and an Archdruid ignores
// the verbal and somatic components of their druid spells and a material
// that has no cost and is not consumed (SRD 5.1, druid, Archdruid).
export function componentsAsCast(sheet: Caster, facts: SpellFacts | null, grant: GrantedCast | null, extras?: SubclassExtras): SpellFacts | null {
  if (!facts) {
    return facts;
  }
  let cast = grant?.noMaterial ? { ...facts, material: false } : facts;
  if (!grant && holdsFeature(sheet, "Archdruid") && druidHolds(sheet, namesOf(facts.name, facts), extras)) {
    cast = { ...cast, verbal: false, somatic: false, material: cast.material && (Boolean(cast.materialCostGp) || cast.materialConsumed) };
  }
  // Subtle Spell paid for this cast (mt-srd-metamagic.ts).
  if (subtleSpellPaid(sheet)) {
    cast = { ...cast, verbal: false, somatic: false };
  }
  // Spirit Projection: conjuration and necromancy cast with no components
  // but a costly material (ar-wbf-warlock-projection-logic.ts).
  // Telekinetic: Mage Hand with no components (ar-wbf-feat-doors-logic.ts).
  return telekineticComponents(sheet, projectedComponents(sheet, cast));
}

// The druid's own lists hold the spell (a druid spell of theirs).
function druidHolds(sheet: Caster, names: Set<string>, extras?: SubclassExtras): boolean {
  return casterViewsOf(sheet).some(
    (view) =>
      textKey(view.classId) === "druid" &&
      hasName([...view.cantrips, ...view.known, ...view.prepared, ...subclassSpellsFor(view.classId, view.subclass, view.level, extras, view.features)], names),
  );
}

// What each ritual caster casts as a ritual (SRD 5.1, each class's Ritual
// Casting): a wizard any ritual in the book, prepared or not; a cleric or
// druid (and ODM's artificer) a prepared one; a bard a known one. A
// subclass's always-prepared spells are prepared. Ritual Caster's book and
// the warlock's Book of Ancient Secrets are the sheet's spellbook, rituals
// only, whatever the class. Undefined: nothing holds it at all.
function ritualHolderProblem(
  sheet: Caster,
  views: ReturnType<typeof casterViewsOf>,
  names: Set<string>,
  spell: string,
  facts: SpellFacts | null,
  extras?: SubclassExtras,
): ToolError | null | undefined {
  const ritualViews = views.filter((view) => RITUAL_CASTERS.has(view.classId.trim().toLowerCase()));
  const holds = (view: (typeof views)[number]) =>
    hasName([...view.known, ...view.prepared, ...spellsGivenTo(view, extras)], names) ||
    (view.style === "spellbook" && hasName(spellbookOf(view), names));
  if (ritualViews.some(holds)) {
    return null;
  }
  // SRD 5.1, Pact of the Chain: "You learn the find familiar spell and can
  // cast it as a ritual."
  if (pactRitualOf(sheet, spell) && views.some(holds)) {
    return null;
  }
  // SRD 5.1, Book of Ancient Secrets: "You can also cast a warlock spell you
  // know as a ritual if it has the ritual tag." A warlock spell is one on
  // the warlock's list or their patron's, not one a feat taught.
  const warlockSpell = (view: (typeof views)[number]) =>
    textKey(view.classId) === "warlock" && holds(view) && (!facts || spellOnCasterList(view, facts) || hasName(spellsGivenTo(view, extras), names));
  if (holdsFeat(sheet, "book of ancient secrets") && views.some(warlockSpell)) {
    return null;
  }
  const book = holdsFeat(sheet, "ritual caster") || holdsFeat(sheet, "book of ancient secrets");
  if (book && hasName(sheet.spellcasting?.spellbook, names)) {
    return null;
  }
  // Hot-Sim Focus: "May run any known program with the ritual tag".
  if (views.some(holds) && holdsFeature(sheet as Parameters<typeof holdsFeature>[0], "Hot-Sim Focus")) {
    return null;
  }
  const other = views.find(holds);
  if (other) {
    return { error: `${sheet.name} holds ${spell} as a ${other.classId} spell, and a ${other.classId}'s Spellcasting does not cast rituals (bards, clerics, druids, wizards and artificers do, through their own spells). It can be cast from a slot instead.`, refused: "rules" };
  }
  if (book) {
    return { error: `${spell} is not written in ${sheet.name}'s ritual book, so it cannot be cast as a ritual. It goes in the book first (a ritual of a level they can cast, found and copied), or it is cast from a slot.`, refused: "rules" };
  }
  // Rituals paid for stay written once the invocation is given up, and nothing
  // casts them. Told only that they are cast as rituals, a GM sent ritual true
  // and was told so again.
  if (hasName(writtenRituals(sheet), names)) {
    return { error: `${spell} is written in ${sheet.name}'s ritual book, and nothing they have now lets them cast from it: that takes Book of Ancient Secrets or Ritual Caster. It cannot be cast.`, refused: "rules" };
  }
  return undefined;
}

// ---- the caster's own state ----

export function casterStateProblem(sheet: Caster): ToolError | null {
  if (sheet.conditions.some((entry) => entry.trim().toLowerCase() === "raging")) {
    return { error: `${sheet.name} is raging and cannot cast spells or concentrate on them. They can cast once the rage ends.`, refused: "rules" };
  }
  if (sheet.wildShape) {
    const polymorphed = sheet.wildShape.kind === "polymorph";
    const beastSpells =
      !polymorphed &&
      holdsFeature(sheet, "Beast Spells");
    if (!beastSpells) {
      return { error: polymorphed
        ? `${sheet.name} is polymorphed into a ${sheet.wildShape.form} and cannot cast spells; the form has no capacity for it. The spell waits until the transformation ends.`
        : `${sheet.name} is wild shaped as a ${sheet.wildShape.form} and cannot cast spells in beast form, cantrips included (that unlocks with Beast Spells at druid level 18). They can revert with use_resource on Wild Shape.`, refused: "rules" };
    }
  }
  // SRD 5.1, Armor: armor worn without the training for it bars casting.
  if (wearsUntrainedArmor(sheet)) {
    const armor = acBreakdownFor(sheet);
    const worn = [armor.armorName, armor.shieldName].filter(Boolean).join(" and ");
    return { error: `${sheet.name} is wearing armor they are not trained in (${worn || "their armor"}) and cannot cast spells in it. They cast again once it is off.`, refused: "rules" };
  }
  return null;
}

// ---- components ----

export const MUTE = ["silenced", "gagged", "muted"];

// How many of the caster's two hands are busy. A hand is busy when it holds
// the shield the character wears or a weapon marked as equipped on the sheet.
// A two-handed weapon needs both hands only for the swing, so between swings
// it is held in one. Nothing else on a sheet says what is in a hand, so
// nothing else counts. A row is one weapon in hand whatever its count, as
// the draw reads it (gear-hands.ts handsFor): a warlock's "Dagger x2" that
// the engine's guess held (held-default.ts, which leaves a caster a hand
// free) counted as both hands, and every spell with gestures was refused.
export function handsBusy(sheet: Pick<Caster, "equipment" | "proficiencies" | "class" | "level" | "features" | "classes" | "abilities" | "conditions">): number {
  const shield = acBreakdownFor(sheet).shieldName ? 1 : 0;
  const weapons = sheet.equipment.filter((item: EquipmentItem) => item.equipped === true && matchWeapon(item) !== null).length;
  return Math.min(2, shield + weapons);
}

// SRD 5.1, Grappling: "Using at least one free hand". take_action's grapple
// and the Hand's Grapple card both ask this, so the card is shut in the
// words the engine refuses with.
export function grappleHandsProblem(sheet: Parameters<typeof handsBusy>[0] & { name: string }): ToolError | null {
  return handsBusy(sheet) >= 2
    ? { error: `${sheet.name} has no free hand: a weapon and a shield (or two weapons) fill both. A grapple takes at least one free hand; unequip one on the sheet first. Nothing was spent.`, refused: "rules" }
    : null;
}

// Classes that may bear their spellcasting focus on a shield (a holy symbol
// as an emblem), which makes the shield hand the hand for a material.
const EMBLEM_BEARERS = new Set(["cleric", "paladin"]);

// `handsFree`: the hands are no obstacle to this casting. Outside a fight
// nobody walks about with a drawn hammer and a raised shield, and a caster
// who does just puts one away; in a fight a weapon goes back on the belt
// with the turn's free object interaction, which the cast guard spends
// (cast-guard.ts, weaponToStow below). Arc run F67, F81: Guidance was
// refused on the stairs for a hammer and a shield, the action lost, and the
// refusal pointed at the sheet.
export function componentProblem(sheet: Caster, facts: SpellFacts | null, options: { handsFree?: boolean } = {}): ToolError | null {
  if (!facts) {
    return null;
  }
  const mute = sheet.conditions.find((entry) => MUTE.includes(entry.trim().toLowerCase()));
  if (facts.verbal && mute) {
    return { error: `${facts.name} has a verbal component and ${sheet.name} is ${mute}: they cannot speak the words. A spell with no verbal component could still be cast.`, refused: "rules" };
  }
  if (!facts.somatic && !facts.material) {
    return null;
  }
  if (options.handsFree || handsBusy(sheet) < 2) {
    return null;
  }
  // War Caster frees the gestures only; a material is still handled by a
  // hand (the same hand may make the gestures too), unless the focus is on
  // the shield (a cleric's or paladin's emblem) or is the staff, rod or wand
  // they wield.
  if (!facts.material) {
    return castsWithHandsFull(sheet)
      ? null
      : { error: `${facts.name} needs a free hand for its gestures, and both of ${sheet.name}'s hands are full. They must put a weapon away or lower the shield first (unequip it on the sheet).`, refused: "rules" };
  }
  const classIds = sheet.classes?.length ? sheet.classes.map((entry) => entry.id) : [sheet.class];
  const emblem =
    Boolean(acBreakdownFor(sheet).shieldName) &&
    classIds.some((id) => EMBLEM_BEARERS.has(id.trim().toLowerCase()));
  const focusInHand = sheet.equipment.some(
    (item) => item.equipped === true && (hasItemTag(item, "staff") || hasItemTag(item, "rod") || hasItemTag(item, "wand")),
  );
  // A Swords bard's weapon is their focus, in the hand that holds it.
  if (emblem || focusInHand || wieldedWeaponFocus(sheet)) {
    return null;
  }
  return { error: `${facts.name} needs a free hand for its material component${facts.somatic ? " (the same hand makes the gestures)" : ""}, and both of ${sheet.name}'s hands are full${castsWithHandsFull(sheet) ? "; War Caster frees the gestures, not the material" : ""}. They must put a weapon away or lower the shield first (unequip it on the sheet).`, refused: "rules" };
}

// The components as this caster makes them, and the first refusal of them
// (the voice, the hands, the focus). The cast guard and the Hand's spell
// cards both ask this, so a card is never shut on a component the cast does
// not need: the Hand read the printed components, and shut every spell of a
// level 20 druid with both hands full though Archdruid casts them.
export function castComponents(sheet: Caster, facts: SpellFacts | null, grant: GrantedCast | null, extras?: SubclassExtras, options: { handsFree?: boolean; noMarket?: () => string | null } = {}): { facts: SpellFacts | null; problem: ToolError | null } {
  const cast = componentsAsCast(sheet, facts, grant, extras);
  // A beast's body provides no material (mt-srd-druid.ts, Beast Spells).
  // Where the caster stands is asked only once a pouch is missing.
  const focus = () => (focusMissing(sheet, cast) ? focusRefusal(sheet, cast, options.noMarket?.() ?? null) : null);
  return { facts: cast, problem: beastShapeMaterialProblem(sheet, cast) ?? componentProblem(sheet, cast, options) ?? focus() };
}

// The weapon a caster with both hands full puts away to cast: the last
// weapon row in hand, so beside a shield it is the weapon (a shield takes an
// action to lower) and of two weapons the second. Null when a hand is free.
export function weaponToStow(sheet: Pick<Caster, "equipment" | "proficiencies" | "class" | "level" | "features" | "classes" | "abilities" | "conditions">): EquipmentItem | null {
  if (handsBusy(sheet) < 2) {
    return null;
  }
  return sheet.equipment.findLast((item: EquipmentItem) => item.equipped === true && matchWeapon(item) !== null) ?? null;
}

// Silence around a caster (SRD 5.1: "Casting a spell that includes a verbal
// component is impossible there"), in the words zone-rules.ts silenceProblem
// refuses with and the Hand shuts a card with. `by` is who cast the Silence.
export function silenceRefusal(casterName: string, by: string | null, spell: string): ToolError {
  return { error: `${casterName} stands inside ${by ? `${by}'s ` : ""}Silence, where no sound is made: ${spell} has a verbal component and cannot be cast there. Step out of the silence first, or cast a spell with no verbal component. Nothing was spent.`, refused: "rules" };
}

// ---- a material that costs ----

// Structured components, carried worth and the purse (src/lib/dm/cast-materials.ts).
export { focusProblem, materialComponents, materialPlan } from "@/lib/dm/cast-materials";

// ---- the slot ----

export type SlotPlan =
  | { kind: "none"; note: string }
  | { kind: "slot" | "pact"; level: number; state: { max: number; used: number } };

export function slotPlan(
  sheet: Caster,
  spell: string,
  facts: SpellFacts | null,
  named: number | undefined,
): SlotPlan | CastRefusal {
  const casting = sheet.spellcasting;
  const names = namesOf(spell, facts);
  const cantrip =
    facts ? facts.level === 0 : hasName([casting, ...(casting?.casters ?? [])].flatMap((entry) => entry?.cantrips ?? []), names);
  if (spell && cantrip) {
    return { kind: "none", note: `${facts?.name ?? spell} is a cantrip: no spell slot is spent. Cantrips are unlimited.` };
  }
  // Spell Mastery (wizard 18): the chosen 1st and 2nd level spells, cast at
  // their own level, spend no slot.
  if (facts && facts.level <= 2 && (!named || named === facts.level) && masteredSpell(sheet, names)) {
    return { kind: "none", note: `${facts.name} is mastered (Spell Mastery): cast at its own level, no slot is spent.` };
  }
  const level = Math.floor(named && named > 0 ? named : (facts ? pactLevelFor(sheet, facts, names) : 0));
  if (level < 1 || level > 9) {
    return {
      error: `${
        spell
          ? `${spell} is not a spell the server knows, so the slot level it is cast from must be named (1 to 9).`
          : "A spell slot has a level from 1 to 9; name the level to spend."
      } ${freeSlotsLine(casting, 1, true)} Ask the player which, unless they named one.`,
      retry: true,
    };
  }
  if (facts && level < facts.level) {
    return {
      error: `${facts.name} is a level ${facts.level} spell; it cannot be cast from a level ${level} slot. Use a slot of level ${facts.level} or higher. ${freeSlotsLine(casting, facts.level, true)} Ask the player which, unless they named one.`,
      retry: true,
    };
  }
  // Multiclass warlock: a Pact Magic slot of the right level is spent first
  // when the spell sits on the warlock entry's list (it comes back on a short
  // rest, so burning it before the shared pool is strictly kind); shared
  // slots are the fallback in both directions.
  const pact = casting?.pact;
  const warlock = casting?.casters?.find((caster) => caster.classId.trim().toLowerCase() === "warlock");
  // An invocation's once-a-rest spell is cast "using a warlock spell slot".
  const onWarlockList =
    !spell ||
    Boolean(warlock && hasName([...(warlock.cantrips ?? []), ...warlock.known, ...warlock.prepared], names)) ||
    grantedCastFor(grantSheet(sheet), names)?.slot === "slot";
  const pactFree = Boolean(pact && pact.level === level && pact.used < pact.max);
  if (pact && pactFree && onWarlockList) {
    return { kind: "pact", level, state: { max: pact.max, used: pact.used + 1 } };
  }
  const slot = casting?.slots[String(level)];
  if (slot && slot.used < slot.max) {
    return { kind: "slot", level, state: { max: slot.max, used: slot.used + 1 } };
  }
  if (pact && pactFree) {
    return { kind: "pact", level, state: { max: pact.max, used: pact.used + 1 } };
  }
  return spentSlotRefusal(sheet.name, casting, {
    level,
    lowest: facts && facts.level <= level ? facts.level : level,
    what: facts?.name ?? (spell || "the spell"),
    withPact: true,
  });
}

// ---- a slot level that is spent ----

// The slot levels still free at `lowest` or above, lowest first: the shared
// slots and, where the spend takes one, a Pact Magic slot, with how many of
// each are left.
function freeSlotLevels(casting: CharacterSheet["spellcasting"], lowest: number, withPact: boolean): Array<{ level: number; left: number }> {
  const free = new Map<number, number>();
  for (const [key, slot] of Object.entries(casting?.slots ?? {})) {
    const level = Number(key);
    if (level >= lowest && slot.used < slot.max) {
      free.set(level, slot.max - slot.used);
    }
  }
  const pact = casting?.pact;
  if (withPact && pact && pact.level >= lowest && pact.used < pact.max) {
    free.set(pact.level, (free.get(pact.level) ?? 0) + pact.max - pact.used);
  }
  return [...free].sort(([a], [b]) => a - b).map(([level, left]) => ({ level, left }));
}

// The free slot levels as every slot refusal names them.
export function freeSlotsLine(casting: CharacterSheet["spellcasting"], lowest: number, withPact: boolean): string {
  const free = freeSlotLevels(casting, lowest, withPact);
  return free.length
    ? `Free slots, lowest first: ${free.map((entry) => `level ${entry.level} (${entry.left} left)`).join(", ")}.`
    : "No slot is free.";
}

// A slot level that is spent (the one named, or the spell's own). The caster
// chooses the slot, "of that spell's level or higher": with a usable level
// still free, the levels are named for the player to pick, lowest first; with
// none, the game says no (`none` overrides that refusal).
export function spentSlotRefusal(
  who: string,
  casting: CharacterSheet["spellcasting"],
  input: { level: number; lowest: number; what: string; withPact: boolean; none?: ToolError },
): ToolError {
  if (freeSlotLevels(casting, input.lowest, input.withPact).length) {
    return {
      error: `${who} has no free level ${input.level} spell slot for ${input.what}. ${freeSlotsLine(casting, input.lowest, input.withPact)} Ask the player which, unless they named one.`,
      retry: true,
    };
  }
  return (
    input.none ?? {
      error: `${who} has no spell slot of level ${input.lowest} or higher left for ${input.what}; spent slots come back on a long rest (a Pact Magic slot on a short one).`,
      refused: "rules",
    }
  );
}

// ---- rituals ----

// A ritual in a fight is no refusal: its ten extra minutes make it a casting
// held across the caster's turns (src/lib/dm/long-casting-logic.ts).
export function ritualProblem(
  sheet: Caster,
  spell: string,
  facts: SpellFacts | null,
): ToolError | null {
  if (!spell) {
    return { error: "A ritual is a named spell with the ritual tag; name the spell being cast.", retry: true };
  }
  if (!facts) {
    return { error: `${spell} is not a spell the server knows to be a ritual; it needs a slot.`, retry: true };
  }
  if (!facts.ritual) {
    return { error: `${facts.name} has no ritual tag; it cannot be cast as a ritual and needs a slot.`, refused: "rules" };
  }
  if (!canCastRituals(sheet) && !pactRitualOf(sheet, facts.name) && !grantedCastFor(grantSheet(sheet), namesOf(spell, facts))?.ritualOnly) {
    return { error: `${sheet.name}'s class does not cast rituals (bards, clerics, druids and wizards do); ${facts.name} needs a slot.`, refused: "rules" };
  }
  return null;
}

// The ritual a refusal points to (no slot left, or a wizard's spell only in
// the book), when the spell is one this caster could cast as a ritual right
// now: the same two checks a ritual cast is put through (ritualProblem and
// spellHeldProblem's ritual hold). Without it a storyteller told a player
// with Detect Magic and no slot left that the spell was out of reach
// (issue 1476).
export function ritualInsteadLine(
  sheet: Caster,
  spell: string,
  facts: SpellFacts | null,
  extras?: SubclassExtras,
): string | null {
  if (!facts?.ritual || facts.level < 1) {
    return null;
  }
  if (ritualProblem(sheet, spell, facts) || spellHeldProblem(sheet, spell, facts, { ritual: true, extras })) {
    return null;
  }
  return `${facts.name} is a ritual ${sheet.name} can cast as one now: no slot, ten minutes longer. Offer the player that; if they take it, send ritual true.`;
}

// ---- the turn ----

// What the turn budget remembers of the spells cast this turn, kept in its
// once-per-turn list so the budget's own shape stays as it is.
export const BONUS_SPELL = "spell:bonus-action";
// Any spell but a cantrip of one action: a levelled spell, or a reaction
// spell cast on the caster's own turn.
export const LEVELLED_SPELL = "spell:levelled";
// Quickened Spell (sorcerer Metamagic, 2 sorcery points) paid this turn:
// the next spell with a casting time of one action takes the bonus action.
export const QUICKENED = "metamagic:quickened";
// A one-action spell a feature lets the caster cast with the bonus action
// instead (issue 233): Mantle of Majesty's Command every turn ("always"),
// Elder Champion's paladin spells once the action is gone ("spare"), and an
// enchantment spell after a use of Embodiment of the Law paid this turn
// ("mark", the budget key it left).
export type BonusCast = {
  feature: string;
  mode: "always" | "spare" | "mark";
  mark?: string;
  // The feature casts the cantrip as a bonus action after a levelled spell,
  // which the bonus-action spell rule would otherwise refuse.
  afterLevelled?: boolean;
};
export const EMBODIMENT_MARK = "bonus-cast:embodiment of the law";
// The genre classes' "cast a cantrip as a bonus action after casting a
// leveled ..." (Surge Casting, Surge Momentum, Surge of Change, The Rite
// Remembers), paid for by a use this turn.
export const SURGE_MARK = "bonus-cast:surge";
export const SURGE_FEATURES = ["surge casting", "surge momentum", "surge of change", "the rite remembers"];
export const MANTLE_OF_MAJESTY = "mantle of majesty";

// The feature that lets this one-action spell take the bonus action, when
// one does. `school` is the spell's school when the caller knows it.
export function bonusCastOf(
  sheet: Pick<CharacterSheet, "conditions" | "features">,
  facts: SpellFacts | null,
  school: string | null,
): BonusCast | null {
  if (!facts || facts.castingTime !== "action") {
    return null;
  }
  const holding = (name: string) => sheet.conditions.some((entry) => isConditionNamed(entry, name));
  const engine = (facts.runsAs ?? facts.name).trim();
  if (holding(MANTLE_OF_MAJESTY) && /^command$/i.test(engine)) {
    return { feature: "Mantle of Majesty", mode: "always" };
  }
  if (holding("elder champion") && facts.classes.some((entry) => entry.toLowerCase() === "paladin")) {
    return { feature: "Elder Champion", mode: "spare" };
  }
  // Only a use of the surge leaves its mark, so a cantrip asks the mark.
  if (facts.level === 0) {
    const surge = sheet.features.find((feature) => SURGE_FEATURES.includes(textKey(feature.name)));
    return { feature: surge?.name.trim() ?? "The surge", mode: "mark", mark: SURGE_MARK, afterLevelled: true };
  }
  const embodies = sheet.features.some((feature) => textKey(feature.name) === "embodiment of the law");
  if (embodies && facts.level >= 1 && school === "enchantment") {
    return { feature: "Embodiment of the Law", mode: "mark", mark: EMBODIMENT_MARK };
  }
  return null;
}
const SHARES = "cast-shares";

// A casting whose attack rolls, darts or targets are resolved one call at a
// time (Eldritch Blast's beams, Scorching Ray, Bane on three creatures): how
// many the casting still holds, and the slot it was cast from. An area
// resolved a creature per call keeps who it has caught and its one damage
// roll (cast-at-enemy.ts), so every call is the same placement and the same
// dice. One an item paid for names the item (a Ring of Spell Storing's Scorching
// Ray): its later rays are no casting of the holder's own (cast-guard.ts).
// `rollSecond` is how much of that roll a two-type spell's second type is, so
// a later creature's resistance meets the same split. `damageType` is the type
// the casting was given in place of the spell's own (Transmuted Spell, Awakened
// Spellbook), dealt by its later rays too.
export type OpenCast = { spell: string; slotLevel: number | null; left: number; caught?: string[]; roll?: number; item?: string; rollSecond?: number; damageType?: string };

export function openCastOf(budget: TurnBudget | null, spell: string): OpenCast | null {
  const wanted = textKey(spell);
  for (const entry of budget?.oncePerTurn ?? []) {
    const [tag, name, slot, left, caught, roll, item, rollSecond, damageType] = entry.split("|");
    if (tag === SHARES && name === wanted && Number(left) > 0) {
      return {
        spell: wanted,
        slotLevel: slot === "-" ? null : Number(slot),
        left: Number(left),
        ...(caught ? { caught: caught.split(",") } : {}),
        ...(roll && roll !== "-" ? { roll: Number(roll) } : {}),
        ...(item ? { item } : {}),
        ...(rollSecond ? { rollSecond: Number(rollSecond) } : {}),
        ...(damageType ? { damageType } : {}),
      };
    }
  }
  return null;
}

export function withOpenCast(budget: TurnBudget, open: OpenCast): TurnBudget {
  const wanted = textKey(open.spell);
  const kept = budget.oncePerTurn.filter((entry) => {
    const [tag, name] = entry.split("|");
    return !(tag === SHARES && name === wanted);
  });
  return {
    ...budget,
    oncePerTurn:
      open.left > 0
        ? [...kept, [SHARES, wanted, open.slotLevel ?? "-", open.left, (open.caught ?? []).join(","), open.roll ?? "-", (open.item ?? "").replace(/\|/g, ""), open.rollSecond ?? "", open.damageType ?? ""].join("|").replace(/\|+$/, "")]
        : kept,
  };
}

export type TurnCharge =
  | { kind: "free" }
  | { kind: "budget"; budget: TurnBudget; cost: "action" | "bonus action"; note?: string }
  | { kind: "reaction"; budget?: TurnBudget };

// What the casting time costs of the turn. `budget` is the live budget of
// the caster's own turn, or null when it is not their turn or there is no
// fight. `reactionSpent` says whether their reaction is gone.
export function turnCharge(input: {
  who: string;
  facts: SpellFacts | null;
  spell: string;
  slotLevel: number | null;
  inFight: boolean;
  budget: TurnBudget | null;
  reactionSpent: boolean;
  bonusCast?: BonusCast | null;
  // One attack of the caster's Attack action may be a cantrip (the
  // Bladesinger's Extra Attack: src/lib/dm/ar-ws-cantrip-attack.ts).
  attackCantrip?: boolean;
}): TurnCharge | CastRefusal {
  const { who, facts, budget, inFight } = input;
  const name = facts?.name ?? input.spell;
  if (!inFight) {
    return { kind: "free" };
  }
  const marks = budget?.oncePerTurn ?? [];
  const printed = facts?.castingTime ?? "action";
  const quickened = printed === "action" && marks.includes(QUICKENED);
  const bonusCast = input.bonusCast;
  const featured =
    printed === "action" && !quickened && bonusCast
      ? bonusCast.mode === "always" ||
        (bonusCast.mode === "spare" && Boolean(budget?.actionUsed) && !(budget?.grantedActions ?? 0)) ||
        (bonusCast.mode === "mark" && Boolean(bonusCast.mark) && marks.includes(bonusCast.mark!))
      : false;
  const time = quickened || featured ? "bonus" : printed;
  const levelled = (facts ? facts.level : (input.slotLevel ?? 0)) > 0;
  const ruled = bonusSpellProblem(marks, { who, name, time, levelled, afterLevelled: Boolean(featured && bonusCast?.afterLevelled) });
  if (ruled) {
    return ruled;
  }
  if (time === "reaction") {
    if (input.reactionSpent) {
      return {
        error: `${who} has already used their reaction; it comes back at the start of their next turn. ${name} is not cast.`,
        refused: "rules",
      };
    }
    const own = reactionSpellOnOwnTurn(budget, who, name);
    if ("error" in own) {
      return own;
    }
    return { kind: "reaction", ...(own.budget ? { budget: own.budget } : {}) };
  }
  if (!budget) {
    return { kind: "free" };
  }
  const mark = (next: TurnBudget): TurnBudget =>
    withSpellMarks(
      { ...next, oncePerTurn: next.oncePerTurn.filter((entry) => !(quickened && entry === QUICKENED) && !(featured && entry === bonusCast?.mark)) },
      time,
      levelled,
    );
  const spent =
    time === "bonus"
      ? spendAction(budget, "bonus", `casting ${name}`, who)
      : spendActionCast(budget, name, who, { holder: Boolean(input.attackCantrip), cantrip: !levelled && time === "action" });
  if (!spent.ok) {
    return toolError(spent);
  }
  const note = [
    spent.note,
    quickened ? `Quickened Spell: ${name} took the bonus action instead of the action.` : "",
    featured ? `${bonusCast!.feature}: ${name} took the bonus action instead of the action.` : "",
  ].filter(Boolean).join(" ");
  return {
    kind: "budget",
    budget: mark(spent.budget),
    cost: time === "bonus" ? "bonus action" : "action",
    ...(note ? { note } : {}),
  };
}

// SRD 5.1, Casting Time, Bonus Action: a spell cast with a bonus action
// leaves the turn room for one other spell only, a cantrip with a casting
// time of one action. Every casting on the caster's own turn is asked it: a
// slot's (turnCharge above) and one read from a scroll or let loose from a
// wand (use_item), which is a spell cast all the same; before a scroll's
// counted, a cleric who cast Healing Word read a scroll of Bless with the
// action. `time` is what the casting takes of the turn.
export function bonusSpellProblem(
  marks: readonly string[],
  cast: { who: string; name: string; time: CastingTime; levelled: boolean; afterLevelled?: boolean },
): CastRefusal | null {
  if (cast.time === "bonus" && marks.includes(LEVELLED_SPELL) && !cast.afterLevelled) {
    return {
      error: `${cast.who} has already cast a levelled spell this turn, so ${cast.name} cannot be cast with the bonus action: beside a bonus action spell the only other spell of the turn is a cantrip.`,
      refused: "rules",
    };
  }
  if (cast.time !== "bonus" && cast.levelled && marks.includes(BONUS_SPELL)) {
    return {
      error: `${cast.who} has cast a spell with their bonus action this turn, so the only other spell they can cast is a cantrip with a casting time of one action. ${cast.name} waits for another turn.`,
      refused: "rules",
    };
  }
  return null;
}

// What a casting leaves on the turn for the rule above to read.
export function withSpellMarks(budget: TurnBudget, time: CastingTime, levelled: boolean): TurnBudget {
  return {
    ...budget,
    oncePerTurn: [
      ...budget.oncePerTurn,
      ...(time === "bonus" && !budget.oncePerTurn.includes(BONUS_SPELL) ? [BONUS_SPELL] : []),
      ...(time !== "bonus" && levelled && !budget.oncePerTurn.includes(LEVELLED_SPELL) ? [LEVELLED_SPELL] : []),
    ],
  };
}

// SRD 5.1, Casting Time, Bonus Action: the limit is on the turn, whatever
// the spell is cast with. A reaction spell on the caster's own turn (Shield
// against an opportunity attack, Absorb Elements against a trap) is the
// turn's other spell: it cannot follow a bonus action spell, and it bars
// one after it. `budget` is the live budget of the caster's own turn, or
// null on anyone else's turn, when the rule does not reach.
export function reactionSpellOnOwnTurn(
  budget: TurnBudget | null,
  who: string,
  name: string,
): CastRefusal | { budget: TurnBudget | null } {
  if (!budget) {
    return { budget: null };
  }
  if (budget.oncePerTurn.includes(BONUS_SPELL)) {
    return {
      error: `${who} has cast a spell with their bonus action this turn, so the only other spell they can cast on it is a cantrip with a casting time of one action; ${name} on their own turn is not one.`,
      refused: "rules",
    };
  }
  return {
    budget: budget.oncePerTurn.includes(LEVELLED_SPELL) ? budget : { ...budget, oncePerTurn: [...budget.oncePerTurn, LEVELLED_SPELL] },
  };
}
