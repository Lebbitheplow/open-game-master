// A spell that rides one ability check (Guidance), asked for in the same words
// as the check it is for. "I cast Guidance on myself and search the desk" came
// back as a check and a cast in one reply, and the check lost the die three
// ways: the cast sent after the roll, the cast sent to use_spell_slot and
// refused as the wrong tool while the roll beside it went ahead, and no cast
// at all. Each time the table saw a check rolled at once with no Guidance on
// it (players' report, 2027-01-02). The words name the spell, its caster and
// who it is for, so the server puts the cast in front of the check
// (check-cast.ts).
//
// Only a plain casting counts, and a doubt leaves the reply as it came: a
// question, a condition, a refusal, a spell somebody else is asked for, and
// "guidance" that is no spell ("I pray for guidance"). Pure.

import { namesPattern } from "@/lib/language/text-logic";
import { declaringWords } from "@/lib/dm/player-word-logic";
import { saysName } from "@/lib/dm/slotless-cast-logic";
import { unsettled } from "@/lib/dm/typed-feature-logic";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";

// What the spell's name stands as while its sentence is read: a word no
// language has.
const NAMED = "xspellx";
const SENTENCE = /[^.!?。！？\n]+[.!?。！？]*/gu;
const QUOTED = /["“”«»„][^"“”«»„]*["“”«»„]?/gu;
const BRACKETED = new RegExp(`[(\\[（][^()\\[\\]（）]*${NAMED}[^()\\[\\]（）]*[)\\]）]`, "u");

// What leaves the casting for another time, or to somebody else.
const HELD = new RegExp(
  `\\b(?:if|unless|until|whenever|later|already|still|next (?:turn|time|round))\\b|\\b(?:could|can|might|may|would|should|maybe|perhaps|consider(?:ing)?|wonder(?:ing)?|remember|save|keep)\\b[^,;]*${NAMED}|${NAMED}\\s+from\\b`,
  "i",
);
// "I pray for guidance", "her guidance", "Pip's guidance": the plain word.
const PLAIN_WORD = new RegExp(`(?:\\b(?:for|of|as|some|any|more|no|his|her|their|your|its)|['’]s)\\s+${NAMED}`, "i");
const CASTS = new RegExp(`\\b(?:casts?|casting|uses?|using)\\b[^;]*${NAMED}`, "i");
const LAID_ON = new RegExp(`^\\W*${NAMED}\\s+(?:on|onto|upon)\\b`, "i");
// The everyday words for casting in the other languages a table plays in, by
// how they begin.
const CAST_WORD = /(?<!\p{L})(?:cast|wirk|zauber|sprech|lanz|lanç|lanc|conjur|invoc|invoqu|incant|колд|накладыв|наклады|примен|читаю|kast|trylle|loits|varázs|rapal|caith)|büyü|施放|施展|使用/iu;

// Whether a sentence has the spell cast now.
function castsNow(sentence: string, names: readonly string[], language: TableLanguage): boolean {
  const pattern = namesPattern(names, "giu");
  const told = sentence.replace(pattern, NAMED);
  if (language !== "english") {
    const left = declaringWords([sentence], language);
    return names.some((name) => saysName(left, name, language)) && !unsettled(sentence, language) && (CAST_WORD.test(left) || BRACKETED.test(told));
  }
  const left = declaringWords([told], language);
  if (!left.includes(NAMED) || HELD.test(left) || PLAIN_WORD.test(left)) {
    return false;
  }
  // "I give them Guidance": a capital in the middle of a sentence is the name.
  const capital = [...sentence.matchAll(pattern)].some((found) => /^\p{Lu}/u.test(found[0]) && /\p{L}/u.test(sentence.slice(0, found.index)));
  return CASTS.test(left) || LAID_ON.test(left) || BRACKETED.test(left) || capital;
}

// A hero who holds such a spell. `ai`: the storyteller plays them, so their
// casting is asked of them by name by any player; anybody else's is their own
// player's to ask for. `spells`: each by every name it goes by at this table.
export type CheckCaster = { id: string; name: string; ai: boolean; spells: ReadonlyArray<{ spell: string; names: readonly string[] }> };
export type CheckCast = { casterId: string; spell: string; targetId: string };

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const firstName = (name: string) => name.trim().split(/\s+/u)[0] ?? name;
const named = (text: string, name: string, language: TableLanguage) => saysName(text, name, language) || saysName(text, firstName(name), language);

// "Tobin, cast Guidance on me", "Tobin casts Guidance on me", "I ask Tobin to
// cast Guidance": the one spoken to is the one who casts.
function asked(sentence: string, name: string): boolean {
  const who = `(?:${escaped(name)}|${escaped(firstName(name))})`;
  return new RegExp(`^[^\\p{L}]*${who}\\s*[,:]|(?<!\\p{L})${who}\\s+(?:to\\s+)?(?:casts?|uses?)(?!\\p{L})`, "iu").test(sentence);
}

// The castings the players' words put before the checks of this reply.
// `checking`: who those checks are rolled for.
export function castsForChecks(input: {
  lines: ReadonlyArray<{ characterId: string; content: string }>;
  casters: readonly CheckCaster[];
  party: ReadonlyArray<{ id: string; name: string }>;
  checking: ReadonlySet<string>;
  language: TableLanguage;
}): CheckCast[] {
  const { casters, party, checking, language } = input;
  const found = new Map<string, CheckCast>();
  for (const line of input.lines) {
    for (const sentence of line.content.match(SENTENCE) ?? []) {
      const companion = casters.find((caster) => caster.ai && caster.id !== line.characterId && asked(sentence, caster.name));
      const caster = companion ?? casters.find((entry) => entry.id === line.characterId && !entry.ai);
      // Words said aloud cast nothing of the speaker's own.
      const told = companion ? sentence : sentence.replace(QUOTED, " ");
      const spell = caster?.spells.find((entry) => castsNow(told, entry.names, language));
      if (!caster || !spell) {
        continue;
      }
      const targetId = targetOf(told, caster.id, line.characterId, party, checking, language);
      const key = `${targetId}|${spell.spell}`;
      if (targetId && !found.has(key)) {
        found.set(key, { casterId: caster.id, spell: spell.spell, targetId });
      }
    }
  }
  return [...found.values()];
}

// Whom the words lay it on: the one they name, the speaker for "on me", else
// whoever's check it is, the caster's own first. Null when that is nobody who
// rolls in this reply.
function targetOf(sentence: string, casterId: string, speakerId: string, party: ReadonlyArray<{ id: string; name: string }>, checking: ReadonlySet<string>, language: TableLanguage): string | null {
  const rolls = (id: string) => (checking.has(id) ? id : null);
  if (/\b(?:me|myself|himself|herself|themself|themselves)\b/i.test(sentence) && language === "english") {
    return rolls(/\b(?:me|myself)\b/i.test(sentence) ? speakerId : casterId);
  }
  const others = party.filter((hero) => hero.id !== casterId && named(sentence, hero.name, language));
  if (others.length) {
    const rolling = others.filter((hero) => checking.has(hero.id));
    return rolling.length === 1 ? rolling[0].id : null;
  }
  return rolls(casterId) ?? rolls(speakerId) ?? (checking.size === 1 ? [...checking][0] : null);
}

// A call of the reply as the order is read. `rolls`: whom a check is rolled
// for; `cast`: the check spell a cast_buff lays, and on whom.
export type OrderedCall = { rolls?: readonly string[]; cast?: { casterId: string; spell: string; targetIds: readonly string[] } };

// Where a check spell the model sent after its target's check belongs: in
// front of that check, unless a later check of theirs is the one it is for.
// Null where it stands well.
export function castMovesTo(calls: readonly OrderedCall[], at: number): number | null {
  const targets = calls[at].cast?.targetIds ?? [];
  const checks = calls.flatMap((call, place) => (call.rolls?.some((id) => targets.includes(id)) ? [place] : []));
  return checks.length && checks.every((place) => place < at) ? checks[0] : null;
}
