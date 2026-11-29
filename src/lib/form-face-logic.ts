// The picture of a character while a spell or a feature holds them in
// another form, in one place for the screens that draw a character in a
// fight (the board, the tracker, the cinematic view and the party card).
//
// Wild Shape, Elemental Wild Shape, Polymorph, True Polymorph, Shapechange
// and Animal Shapes all keep the form on the sheet (sheet.wildShape). It was
// words on the sheet and the party card and nothing else: the board and the
// tracker drew the druid's portrait on a wolf, and the player hunting for
// "the wolf" on the board found a half-elf. The form is read here from where
// the engine keeps it, so the picture comes and goes with the form by every
// way one ends (reverting, the beast's hit points gone, a rest, lost
// concentration) with nothing else to keep in step.
//
// Pure, so the screens and their tests read one rule. An enemy's form is
// drawn by enemyFace (src/lib/enemy-face-logic.ts).
import { formPlaceholder, mistPlaceholder } from "@/lib/placeholders";
import { isConditionNamed } from "@/lib/srd/feature-names";

// What a screen needs of a sheet to ask: the sheet's own fields.
export type FormSheet = {
  name: string;
  wildShape?: { form: string; type?: string } | null;
  conditions?: readonly string[] | null;
};

// Whether a creature is a cloud of mist just now. Gaseous Form (the spell
// and the potion) and Wind Walk are kept as conditions, on a character and
// on an enemy alike, and the engine already reads them there for the walk,
// the flight and what the creature may do.
export function inMist(conditions: readonly string[] | null | undefined): boolean {
  return (conditions ?? []).some((entry) => isConditionNamed(entry, "gaseous form", "wind walk"));
}

// The plate of the form a character is in, or null in their own body. It
// goes before their portrait: a painted face is the character's own form,
// and returns with it. A form recorded before its type was kept, and a
// beast the form table does not list, read as a beast. Mist goes before
// both: a wolf turned to mist is mist.
export function sheetFormFace(sheet: FormSheet, genre?: string | null): string | null {
  if (inMist(sheet.conditions)) {
    return mistPlaceholder();
  }
  const shape = sheet.wildShape;
  return shape ? formPlaceholder(shape.form, shape.type || "beast", { genre: genre ?? undefined, seed: sheet.name }) : null;
}
