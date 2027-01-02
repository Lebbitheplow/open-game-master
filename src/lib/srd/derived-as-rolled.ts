// The derived numbers a reader is shown, with what the dice always add to
// them. computeSheetDerived is the sheet's own arithmetic, and the engine adds
// a worn item's or a feature's bonus to a check as it rolls
// (src/lib/dm/roll-feature-riders.ts, passiveScore in src/lib/dm/check-tools.ts):
// a Stone of Good Luck's +1, the Gloves of Thievery's +5, Elegant Courtier's
// Wisdom. A sheet that explains its numbers has to say those as well, or it
// names a bonus the roll does not use. Only what holds on every such check is
// here; a bonus keyed to what a check is about, or to a condition, belongs to
// the roll that meets it. For screens alone: the engine reads
// computeSheetDerived and adds its own.
import { computeSheetDerived, SRD_SKILLS, type DerivedPart, type SheetDerived } from "@/lib/srd";
import { authoredCheckMod } from "@/lib/srd/authored-check-mod";
import { authoredCheckBonus } from "@/lib/srd/authored-mt-fb";
import { formSees } from "@/lib/srd/form-sees";
import { horrorCheckRider } from "@/lib/srd/genre-a-horror-holds";
import { itemCheckRiders } from "@/lib/srd/item-check-riders";

const sum = (parts: DerivedPart[]) => parts.reduce((total, part) => total + part.value, 0);

export function derivedAsRolled(sheet: Parameters<typeof computeSheetDerived>[0]): SheetDerived {
  const derived = computeSheetDerived(sheet);
  // A Polymorph's beast has none of the character's gear or features.
  const seen = formSees(sheet);
  const withStanding = (parts: DerivedPart[], items: number, features: number) => [
    ...parts,
    ...(features ? [{ label: "subclass features", value: features }] : []),
    ...(items ? [{ label: "magic items", value: items }] : []),
  ];
  // Forbidden Lore doubles the bonus on a skill whatever its training, as
  // the roll does.
  const doubled = SRD_SKILLS.filter(({ id, ability }) => horrorCheckRider(seen, id, ability).expertise).map(({ id }) => id);
  const ownParts = (id: string) =>
    doubled.includes(id) && !derived.parts.skills[id].some((part) => part.label === "expertise")
      ? [...derived.parts.skills[id].filter((part) => part.label !== "proficiency"), { label: "expertise", value: derived.proficiencyBonus * 2 }]
      : derived.parts.skills[id];
  const skills = Object.fromEntries(
    SRD_SKILLS.map(({ id, ability }) => [
      id,
      withStanding(
        ownParts(id),
        itemCheckRiders(seen.equipment, id, { ability }).bonus,
        authoredCheckMod(seen, ability, derived.abilityMods).bonus +
          authoredCheckBonus(seen, id, derived.abilityMods).bonus +
          horrorCheckRider(seen, id, ability).bonus,
      ),
    ]),
  );
  // Initiative is a Dexterity check, so what rides every check rides it too.
  const initiative = withStanding(
    derived.parts.initiative,
    itemCheckRiders(seen.equipment, undefined, { initiative: true }).bonus,
    authoredCheckMod(seen, "dex", derived.abilityMods).bonus,
  );
  // A passive score takes 5 for advantage and loses 5 for disadvantage (SRD
  // 5.1, Passive Checks): Eyes of the Eagle are worth 5 here and no number
  // on the skill.
  const senses = itemCheckRiders(seen.equipment, "perception", { ability: "wis" });
  const swing = senses.advantage === senses.disadvantage ? 0 : senses.advantage ? 5 : -5;
  const passivePerception = withStanding(derived.parts.passivePerception, senses.bonus + swing, 0);
  return {
    ...derived,
    skills: Object.fromEntries(SRD_SKILLS.map(({ id }) => [id, sum(skills[id])])),
    initiative: sum(initiative),
    passivePerception: sum(passivePerception),
    skillProficiencies: [...new Set([...derived.skillProficiencies, ...doubled])],
    parts: { ...derived.parts, skills, initiative, passivePerception },
  };
}
