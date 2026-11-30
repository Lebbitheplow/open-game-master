// Whether a creature's true form is hidden, for an effect that shows it.
//
// Turn the Faithless: "If the creature's true form is concealed by an
// illusion, shapeshifting, or other effect, that form is revealed while it is
// turned." Every fey and fiend that failed the save was marked revealed
// (reveal_enemy's mark, src/lib/dm/reveal-tools.ts), and the mark draws the
// creature the stat block names: a cyberpunk Repo Unit, which fights as a
// bone devil and hides nothing, lost the setting's picture of it to the
// fantasy devil. A reskin is the setting's name for a creature, not a
// disguise over one, and the rule only shows a form something concealed.
//
// What the engine can say is concealed:
//   - a stat block a table meets as somebody else (MET_AS_A_PERSON in
//     src/lib/placeholders.ts: the succubus, the hags, the rakshasa among the
//     fey and fiends), which the board draws as a person until it is seen;
//   - a block that list cannot speak for (somebody's own, a pack's) and that
//     says so itself: a shapechanger, Change Shape, Illusory Appearance.
// A listed block outside it hides nothing on the board: an imp is a
// shapechanger and is drawn as the imp, or as the setting's picture of it.
// Anything else the GM knows to be a disguise (a devil the Cast painted as a
// priest) is theirs to reveal, as at any table.
//
// Pure, so the turning and its test read one rule.
import type { EnemyStats } from "@/lib/bestiary/statblock";
import { isShapechanger } from "@/lib/dm/enemy-polymorph-logic";
import { metAsAPerson } from "@/lib/placeholders";

const CHANGES_ITS_LOOK = /^(change shape|illusory appearance)\b/i;

export function trueFormConcealed(enemy: {
  slug: string;
  stats: Pick<EnemyStats, "traits" | "fullTraits" | "type" | "subtype">;
}): boolean {
  const listed = metAsAPerson(enemy.slug);
  if (listed !== null) {
    return listed;
  }
  const lines = [...(enemy.stats.fullTraits ?? []), ...(enemy.stats.traits ?? [])];
  return isShapechanger(enemy.stats) || lines.some((line) => CHANGES_ITS_LOOK.test(line.trim()));
}
