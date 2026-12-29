// Which quest a payment is for, read from the reason a call gives (arc run
// 2026-12-28, #55). Apart from the counting (quest-reward-logic.ts), which
// the quest log on the page loads: the stemmers of every table language are
// the server's to carry.
//
// Pure, so scripts/test-enforce-quest-pay.mjs loads it directly.

import { stems } from "../language/language.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import type { QuestReward } from "./quest-reward-logic.ts";

type Named = { title: string; objectives: ReadonlyArray<{ text: string }>; reward?: QuestReward | null };

// How surely the reason given for a coin names a quest as what it pays for.
// By its title, whole ("the Veydra contract's promised pay"), or by a word of
// its title or its giver and two more of its own ("the Dusk-Road contract's
// pay, handed over at the lamp-warden's table"). 0 when it does not: loot,
// a sale and a wager name no quest.
export function paysFor(reason: string, quest: Named, language: TableLanguage): number {
  // "Lamp-warden" and "Dusk-Road" are the words they are made of here: one
  // reason writes the hyphen, the next does not.
  const wordsOf = (text: string) => stems(text.replace(/(?<=\p{L})[-\u2010\u2011](?=\p{L})/gu, " "), language);
  const why = new Set(wordsOf(reason));
  const title = [...new Set(wordsOf(quest.title))];
  if (!why.size || !title.length) {
    return 0;
  }
  const inTitle = title.filter((stem) => why.has(stem)).length;
  const giver = wordsOf(quest.reward?.from ?? "").filter((stem) => why.has(stem)).length;
  const all = new Set([...title, ...wordsOf(`${quest.reward?.from ?? ""} ${quest.objectives.map((objective) => objective.text).join(" ")}`)]);
  const shared = [...all].filter((stem) => why.has(stem)).length;
  if (inTitle === title.length) {
    return 10 + shared;
  }
  return inTitle + giver > 0 && shared >= 3 ? shared : 0;
}
