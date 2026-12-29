// What a seat that does not run the fight is told an enemy is.
//
// The fight's view sent every seat each enemy's stat block (`slug`, and again
// as `groupKey`), so the screens could find its plate. A horror table's Good
// Doctor went out as "werewolf" from the first round, to every player and to
// everyone at a table the AI runs: in the page's data, and on screen wherever
// a board view draws "a sprite by slug" (docs/addons/extension-points.md). No
// GM tells the table which stat block a stranger fights with. The table is
// shown a figure and a name, and learns the rest by playing.
//
// So that seat is sent the stat block only where its card already shows it:
//   - the table has seen what it is (reveal_enemy);
//   - the name on the card is the creature's own ("Goblin 2");
//   - the picture it draws is the creature's own plate (Grik the Sly, drawn
//     as the goblin), and then the plate's creature, not the block's own
//     slug, which can say more (a mummy lord shares the mummy's plate).
// Otherwise the stat block stays on the server and the seat is sent the
// picture itself (`face`), the Cast's portrait or the plate the server found,
// which is what its screens draw for an enemy not yet revealed
// (src/lib/enemy-face-logic.ts enemyFace).
//
// Its creature type follows what the table sees too: an enemy met as a person
// (MET_AS_A_PERSON, or one drawn as a person's portrait) is a humanoid until
// revealed. The type is what a board view picks a model by and what the Hand
// reads an advantage against a kind of creature from, and "undead" beside a
// night clerk's face was the same secret told another way. The engine rolls
// against the real block either way.
//
// The mob a row belongs to (`groupKey`) was the same slug. Where the stat
// block is withheld it is the name the mob shares, so four Street Gangers are
// still one line and Sister Anne is not filed with the other werewolf.
//
// Pure, so the view and its test read one rule.
import { unnumbered } from "@/lib/dm/encounter-logic";
import { textKey } from "@/lib/language/text-logic";
import { MONSTER_FAMILIES, metAsAPerson, monsterPlaceholder } from "@/lib/placeholders";

export type SeatIdentity = {
  slug?: string;
  face?: string;
  type: string;
  groupKey: string;
};

// The name a mob shares, as a key: a trailing number, bracket or weapon
// dropped, so "Giant Rat 3" and "Giant Rat (wounded)" are both "giant rat",
// and "Ash Raider 3, spear" is one of the ash raiders.
function sharedName(name: string): string {
  return textKey(unnumbered(name.replace(/\s*\([^)]*\)\s*$/, "")).base);
}

export function seatIdentity(
  enemy: {
    id: string;
    slug: string;
    name: string;
    cr: number;
    type: string;
    race?: string;
    gender?: string;
    revealed?: boolean | null;
    // The Cast portrait this seat may see (castPortraitFor), or none.
    portrait?: string;
    // The form a spell holds it in: its type is then the form's, whoever it is.
    form?: string;
  },
  genre: string | null | undefined,
): SeatIdentity {
  if (enemy.revealed) {
    return { slug: enemy.slug, type: enemy.type, groupKey: enemy.slug };
  }
  const named = sharedName(enemy.name);
  const plate = monsterPlaceholder(enemy.type, {
    cr: enemy.cr,
    genre: genre ?? undefined,
    seed: enemy.name,
    slug: enemy.slug,
    name: enemy.name,
    race: enemy.race,
    gender: enemy.gender,
  });
  if (!enemy.portrait) {
    // A slug spells its creature's name with hyphens ("giant-rat").
    if (named && named === textKey(enemy.slug.replaceAll("-", " "))) {
      return { slug: enemy.slug, type: enemy.type, groupKey: enemy.slug };
    }
    const family = Object.prototype.hasOwnProperty.call(MONSTER_FAMILIES, enemy.slug) ? MONSTER_FAMILIES[enemy.slug] : undefined;
    // Its own plate, or its role painted for its race (a dwarf cultist), and
    // only where the screen finds that same picture from the plate's creature.
    if (
      family &&
      (plate.endsWith(`/monster/${family}.webp`) || plate.includes(`/enemy-npc/${family}-`)) &&
      monsterPlaceholder(enemy.type, { cr: enemy.cr, genre: genre ?? undefined, seed: enemy.name, slug: family, name: enemy.name, race: enemy.race, gender: enemy.gender }) === plate
    ) {
      return { slug: family, type: enemy.type, groupKey: family };
    }
  }
  const person = metAsAPerson(enemy.slug) === true || plate.includes("/character-race/");
  return {
    face: enemy.portrait || plate,
    type: person && !enemy.form ? "humanoid" : enemy.type,
    groupKey: `name:${named || enemy.id}`,
  };
}
