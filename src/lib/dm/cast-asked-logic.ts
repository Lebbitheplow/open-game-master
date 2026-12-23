// The question cast-asked.ts puts to the utility model about a player's
// words, and its answer. Pure (scripts/test-slotless-cast.mjs).
import { z } from "zod";
import { stems } from "@/lib/language/language";
import { textKey } from "@/lib/language/text-logic";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";
import { replyJsonObject } from "@/lib/reply-json-logic";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import type { CastCreature } from "@/lib/dm/slotless-cast-logic";

// `on`: who the words aim the spell at, by name: "self" for the caster, null
// when the words do not say.
export type CastAsked = { casts: boolean; on: string | null };

export const CAST_ASKED_PROMPT_START = "You read what a tabletop RPG player wrote for their own character and tell whether they cast one spell";

const SYSTEM = `${CAST_ASKED_PROMPT_START}. The words may be in any language. Answer with exactly one JSON object and nothing else: {"casts":true|false,"on":NAME|"self"|null}.
casts: true only when the words name that spell, in any language or spelling, and have the character cast it now. False for another spell, for a question about the spell, for a plan or a condition not yet met ("if he falls, I cast it"), and for words that turn it down ("I won't cast it").
on: the one creature the words aim it at. Copy a listed name when it is one of the listed creatures; otherwise the player's own word for them, kept in the player's language and never translated ("dog" from "the dog", "perro" from "al perro"); "self" for the character themselves; null when the words name nobody, name several, or only say a pronoun ("him", "her", "it"): never answer with a pronoun.`;

export function castAskedMessages(input: { caster: string; spell: string; names: readonly string[]; others: readonly string[]; said: string }): Array<{ role: "system" | "user"; content: string }> {
  const also = input.names.filter((name) => textKey(name) !== textKey(input.spell));
  return [
    { role: "system", content: SYSTEM },
    {
      role: "user",
      content: `Character: ${input.caster}\nSpell: ${input.spell}${also.length ? ` (also: ${also.join(", ")})` : ""}\nListed creatures: ${input.others.join(", ") || "(none)"}\n\nPlayer wrote:\n<<<\n${input.said.slice(0, 2000)}\n>>>`,
    },
  ];
}

const answerSchema = z.object({ casts: z.boolean(), on: z.string().trim().max(80).nullable().optional() });

export function parseCastAsked(reply: string): CastAsked | null {
  const answer = answerSchema.safeParse(replyJsonObject(stripReasoningArtifacts(reply)));
  // Some models write the word null as text.
  const on = answer.success && answer.data.on && !/^(?:null|none)$/i.test(answer.data.on) ? answer.data.on : null;
  return answer.success ? { casts: answer.data.casts, on } : null;
}

// Who the reading aims the spell at: the caster, a creature the server keeps,
// or a stranger, someone with no sheet. `pets` have hit points on their
// owner's sheet and are the model's to heal, never a stranger.
export function aimedAt(on: string | null, caster: { id: string; name: string }, creatures: readonly CastCreature[], pets: readonly string[], language: TableLanguage): CastCreature | null {
  const key = textKey(on ?? "");
  if (!key) {
    return null;
  }
  if (key === "self" || key === textKey(caster.name)) {
    return { ...caster, kind: "self" };
  }
  const listed = creatures.filter((creature) => textKey(creature.name) === key);
  if (listed.length) {
    return listed.length === 1 ? listed[0] : null;
  }
  // "him" answered all the same says nobody (Qwen3.5-9B did): a pronoun is a
  // stop word of the player's language, or of the English the reader is asked in.
  const nobody = !stems(key, language).length || !stems(key, "english").length;
  return nobody || pets.some((pet) => textKey(pet) === key) ? null : { id: "", name: (on ?? "").trim(), kind: "stranger" };
}
