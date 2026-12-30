// Why an enemy's card is shut, in the GM's language (issue #1499). The engine
// composes these in English (src/lib/dm/can-act.ts, monster-abilities.ts,
// legendary-logic.ts, enemy-actions-view.ts): the model reads the same
// sentences as the protocol's words, so they stay English where they are made
// and are read here, where the foe's hand shows them. The names of the foe and
// of its abilities stay as its stat block writes them. A sentence this file
// does not know keeps the engine's English. Pure and database-free.
import { conditionWord } from "@/lib/battlemap/hand-display";
import type { Locale } from "@/lib/messages-logic";

type T = (key: string, vars?: Record<string, string | number>) => string;
type Refusal = { re: RegExp; line: (m: RegExpExecArray, t: T, condition: (word: string) => string) => string };

// enemy-turn-logic.ts spentOnSentence: each thing the action went on is its
// own whole sentence to translate.
const SPENT: Record<string, string> = {
  "took the Dash action": "{name} took the Dash action this turn: its action is spent, so it makes no attack with it. It can still move, or use a bonus action or reaction.",
  "took the Disengage action": "{name} took the Disengage action this turn: its action is spent, so it makes no attack with it. It can still move, or use a bonus action or reaction.",
  "took the Dodge action": "{name} took the Dodge action this turn: its action is spent, so it makes no attack with it. It can still move, or use a bonus action or reaction.",
  "spent its action trying to escape": "{name} spent its action trying to escape this turn: its action is spent, so it makes no attack with it. It can still move, or use a bonus action or reaction.",
  "spent its action shaking a sleeper awake": "{name} spent its action shaking a sleeper awake this turn: its action is spent, so it makes no attack with it. It can still move, or use a bonus action or reaction.",
};

const REFUSALS: Refusal[] = [
  // can-act.ts canEnemyAct
  {
    re: /^(.+) is (.+) and cannot act until the condition ends\.$/,
    line: (m, t, condition) => t("{name} is {condition} and cannot act until the condition ends.", { name: m[1], condition: condition(m[2]) }),
  },
  {
    re: /^(.+) is (.+) and loses its action this turn\.$/,
    line: (m, t, condition) => t("{name} is {condition} and loses its action this turn.", { name: m[1], condition: condition(m[2]) }),
  },
  { re: /^(.+) is (?:dead|fled) and cannot act\.$/, line: (m, t) => t("{name} is out of the fight and cannot act.", { name: m[1] }) },
  {
    re: /^(.+) is surprised and does nothing in the first round\. It acts from round 2\.$/,
    line: (m, t) => t("{name} is surprised and does nothing in the first round. It acts from round 2.", { name: m[1] }),
  },
  {
    re: /^Initiative is still being rolled, so (.+) cannot act yet\. Roll initiative for every character first\.$/,
    line: (m, t) => t("Initiative is still being rolled, so {name} cannot act yet. Roll initiative for every character first.", { name: m[1] }),
  },
  {
    re: /^(.+) has already taken its bonus action this round \(round (\d+)\)\. Its action is separate\.$/,
    line: (m, t) => t("{name} has already taken its bonus action this round (round {round}). Its action is separate.", { name: m[1], round: m[2] }),
  },
  {
    re: /^(.+) has already taken its action this round \(round (\d+)\)\. It acts again next round; legendary actions and reactions are separate\.$/,
    line: (m, t) => t("{name} has already taken its action this round (round {round}). It acts again next round; legendary actions and reactions are separate.", { name: m[1], round: m[2] }),
  },
  {
    re: /^(.+?) (took the (?:Dash|Disengage|Dodge) action|spent its action (?:trying to escape|shaking a sleeper awake)) this turn: its action is spent, so it makes no attack with it\. It can still move, or use a bonus action or reaction\.$/,
    line: (m, t) => t(SPENT[m[2]], { name: m[1] }),
  },
  // monster-abilities.ts abilityRefusal
  {
    re: /^(.+) is the second save of (.+)'s (.+): it comes with that use, on the same turn\. Use \3 first\.$/,
    line: (m, t) => t("{ability} is the second save of {name}'s {parent}: it comes with that use, on the same turn. Use {parent} first.", { ability: m[1], name: m[2], parent: m[3] }),
  },
  {
    re: /^(.+?)'s (.+) has not recharged: it comes back on a 6 on the d6 rolled at the start of its turn\. Pick another action\.$/,
    line: (m, t) => t("{name}'s {ability} has not recharged: it comes back on a 6 on the d6 rolled at the start of its turn. Pick another action.", { name: m[1], ability: m[2] }),
  },
  {
    re: /^(.+?)'s (.+) has not recharged: it comes back on a (\d) or higher on the d6 rolled at the start of its turn\. Pick another action\.$/,
    line: (m, t) => t("{name}'s {ability} has not recharged: it comes back on a {value} or higher on the d6 rolled at the start of its turn. Pick another action.", { name: m[1], ability: m[2], value: m[3] }),
  },
  {
    re: /^(.+?) has used (.+) already and cannot use it again until it rests\. Pick another action\.$/,
    line: (m, t) => t("{name} has used {ability} already and cannot use it again until it rests. Pick another action.", { name: m[1], ability: m[2] }),
  },
  {
    re: /^(.+?) has used (.+) already and cannot use it again today\. Pick another action\.$/,
    line: (m, t) => t("{name} has used {ability} already and cannot use it again today. Pick another action.", { name: m[1], ability: m[2] }),
  },
  {
    re: /^(.+?) has used (.+) all (\d+) times and cannot use it again today\. Pick another action\.$/,
    line: (m, t) => t("{name} has used {ability} all {count} times and cannot use it again today. Pick another action.", { name: m[1], ability: m[2], count: m[3] }),
  },
  {
    re: /^(.+?) has used (.+) already and cannot use it again this fight: its block says what brings it back, and the server holds it to one use\. Pick another action\.$/,
    line: (m, t) => t("{name} has used {ability} already and cannot use it again this fight: its block says what brings it back, and the server holds it to one use. Pick another action.", { name: m[1], ability: m[2] }),
  },
  {
    re: /^(.+?) has used (.+) this turn already: it is once a turn\. Pick another action\.$/,
    line: (m, t) => t("{name} has used {ability} this turn already: it is once a turn. Pick another action.", { name: m[1], ability: m[2] }),
  },
  {
    re: /^(.+?) has used (.+) this round already: it is once a round\. Pick another action\.$/,
    line: (m, t) => t("{name} has used {ability} this round already: it is once a round. Pick another action.", { name: m[1], ability: m[2] }),
  },
  // legendary-logic.ts spendLegendaryAction
  {
    re: /^(.+) costs (\d+); only (\d+) legendary actions? left this round\. Pick a cheaper one, or wait for the next round\.$/,
    line: (m, t) => t("{action} costs {cost}, and the legendary actions left this round are {left}. Pick a cheaper one, or wait for the next round.", { action: m[1], cost: m[2], left: m[3] }),
  },
  // enemy-actions-view.ts, a legendary action's route
  {
    re: /^(.+?) cannot regain hit points while (.+) holds it\.$/,
    line: (m, t) => t("{name} cannot regain hit points while {effect} holds it.", { name: m[1], effect: m[2] }),
  },
  { re: /^(.+) has no cantrip on its list to cast\.$/, line: (m, t) => t("{name} has no cantrip on its list to cast.", { name: m[1] }) },
  { re: /^(.+) has no spell on its list to cast\.$/, line: (m, t) => t("{name} has no spell on its list to cast.", { name: m[1] }) },
];

// A foe's refusal as the reader reads it; any other text unchanged.
export function enemyRefusalLine(error: string, t: T, locale: Locale): string {
  if (!error || locale === "en") return error;
  for (const refusal of REFUSALS) {
    const m = refusal.re.exec(error);
    if (m) return refusal.line(m, t, (word) => conditionWord(word, t, locale));
  }
  return error;
}
