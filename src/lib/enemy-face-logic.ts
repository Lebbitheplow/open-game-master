// The face an enemy draws in a fight, in one place for the server's view of
// the fight (src/lib/db/encounter-view.ts) and the four screens that draw it
// (the board, the tracker, the reaction cards and the cinematic view).
//
// A GM plans a villain ahead in the Cast, and the Cast paints them a
// portrait there. In the fight that villain is an enemy row, which borrowed
// the Cast's race and gender and nothing else, so the painting never showed:
// the doctor the GM had painted fought behind the genre's stand-in. An enemy
// who is a Cast member now wears that portrait until the table has seen what
// they really are (reveal_enemy), and the creature from then on.
//
// A Polymorph swaps the row's stat block (src/lib/db/enemy-form.ts) and
// leaves its slug and name alone, and the plate is found by slug and name, so
// an ogre turned into a goat still drew the ogre. The view now names the form
// while one holds (`form`), and it is drawn before anything else.
//
// Pure, so the view, the screens and their tests read one rule.
import { inMist } from "@/lib/form-face-logic";
import { textKey } from "@/lib/language/text-logic";
import { formPlaceholder, mistPlaceholder, monsterPlaceholder } from "@/lib/placeholders";

// The Cast portrait an enemy may show, or "" for none.
//
// It is the Cast's rule for a face, kept here too (src/lib/dm/cast.ts, issue
// 733): a seat is sent the face of a person the table knows, met through a
// rule or named by the story, and the person running the fight sees everyone.
// A player's seat is also held to the name the enemy fights under: a Cast
// member brought in under another name ("the Black Spider") is somebody the
// table has not connected to that person, and their portrait would do it.
// A revealed enemy shows no portrait, on any seat.
export function castPortraitFor(
  enemy: { displayName: string; revealed?: boolean | null },
  npc: { name: string; portraitUrl: string; metAt: string; heardAt: string } | null,
  runsTheFight: boolean,
): string {
  if (!npc?.portraitUrl || enemy.revealed) {
    return "";
  }
  if (runsTheFight) {
    return npc.portraitUrl;
  }
  const known = Boolean(npc.metAt || npc.heardAt);
  return known && textKey(enemy.displayName) === textKey(npc.name) ? npc.portraitUrl : "";
}

// Whether a Cast member taking the field is painted a face
// (src/lib/dm/fight-portraits.ts): they have none, and the table has pictures
// on and lets them be drawn unasked. Nobody chose this painting, so both of
// the table's switches have to allow it.
export function fightPortraitWanted(
  settings: { imageGenerationEnabled: boolean; autoImages: boolean },
  npc: { portraitUrl: string } | null,
): boolean {
  return Boolean(npc && !npc.portraitUrl && settings.imageGenerationEnabled && settings.autoImages);
}

// What a screen needs of an enemy to draw it: the fields the fight's view
// carries (PublicEncounter's enemies).
export type EnemyFaceFields = {
  name: string;
  type: string;
  cr: number;
  slug?: string;
  race?: string;
  gender?: string;
  revealed?: boolean | null;
  face?: string;
  form?: string;
  conditions?: readonly string[];
};

// The picture a screen draws for an enemy: the form a spell holds it in,
// else the creature once revealed, else the picture the view carries (their
// Cast portrait, or on a seat that is not sent the stat block the plate the
// server found with it, src/lib/enemy-identity-logic.ts), else the plate
// their stat block, name, race and gender pick.
// The reveal is asked before the portrait here as well as on the server, so
// a view from just before the reveal cannot keep the person's face on a
// creature the table has already seen.
//
// The form is asked first: a polymorphed creature is the beast to look at,
// whoever it was, so a disguise, a painted face and a reveal all wait under
// it and show again when the view stops carrying the form. `type` is already
// the form's (the view reads it off the swapped block).
//
// Mist is over all of it. A creature under Gaseous Form or Wind Walk (the
// conditions the view already carries) is a cloud, and the picture it would
// have drawn only decides which cloud: the vampire's own, or the plain one.
export function enemyFace(enemy: EnemyFaceFields, genre: string | null | undefined): string {
  const own = ownFace(enemy, genre);
  return inMist(enemy.conditions) ? mistPlaceholder(own) : own;
}

function ownFace(enemy: EnemyFaceFields, genre: string | null | undefined): string {
  if (enemy.form) {
    return formPlaceholder(enemy.form, enemy.type, { genre: genre ?? undefined, seed: enemy.name });
  }
  if (enemy.face && !enemy.revealed) {
    return enemy.face;
  }
  return monsterPlaceholder(enemy.type, {
    cr: enemy.cr,
    genre: genre ?? undefined,
    seed: enemy.name,
    slug: enemy.slug,
    name: enemy.name,
    race: enemy.race,
    gender: enemy.gender,
    revealed: enemy.revealed,
  });
}
