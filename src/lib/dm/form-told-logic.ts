// A Wild Shape told and never made (arc run 2026-12-28, G90 and G92). Refused
// a dire wolf, the storyteller told Wren into a wolf instead with no second
// use_resource, and went on telling the wolf for ten posts: the sheet had her
// on two feet, with her own Armor Class, her own hit points and no nose to
// follow a trail by. Asked plainly for "Wild Shape: Wolf" a post later, it
// told her changing again and called nothing.
//
// Two readings, both pure. formAsked: the druid's player named the feature and
// one beast they may become, so the server makes the call itself. formTold: a
// reply shows a druid in a beast's shape while their sheet has none on.

import { declaringWords } from "@/lib/dm/player-word-logic";
import { saysName } from "@/lib/dm/slotless-cast-logic";
import { unsettled } from "@/lib/dm/typed-feature-logic";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";

const SENTENCE = /[^.!?\n]+[.!?]*/g;

// Two beasts named in one line ("not a rat, a wolf"; "wolf or bear?") leave
// the choice open, but "dire wolf" names no wolf: longer names are taken out
// of the words before shorter ones are looked for.
export function formNamed(words: string, forms: readonly string[], language: TableLanguage): string | null {
  let left = words;
  const found: string[] = [];
  for (const form of [...forms].sort((a, b) => b.length - a.length)) {
    if (saysName(left, form, language)) {
      found.push(form);
      left = left.replace(new RegExp(form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu"), " ");
    }
  }
  return found.length === 1 ? found[0] : null;
}

// The form a druid's own player asks for this turn, or null. `feature`: what
// Wild Shape is called at this table. `forms`: every beast's name, so one out
// of reach is told apart; `open`: those this druid may take now.
export function formAsked(lines: readonly string[], input: { feature: readonly string[]; forms: readonly string[]; open: ReadonlySet<string>; language: TableLanguage }): string | null {
  // "If he comes at me I use Wild Shape into a wolf" waits for him.
  const now = lines.map((line) => (line.match(SENTENCE) ?? []).filter((sentence) => !unsettled(sentence, input.language)).join(" "));
  const words = declaringWords(now, input.language);
  if (!input.feature.some((name) => saysName(words, name, input.language))) {
    return null;
  }
  const form = formNamed(words, input.forms, input.language);
  return form && input.open.has(form) ? form : null;
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// What a sentence says of a shape that is being left, wished for or refused,
// not worn.
const LEAVING = /\b(?:out of|from|sheds?|shedding|leaves?|leaving|no longer|back (?:in)?to (?:her|his|their|its) own|would|could|might|may|can|if|as if|like|not|never|n['’]t|remembers?|recalls?|once|instead of becoming)\b/i;

// Someone else's clause begun before the change.
const OTHERS = /(?:\b(?:as|while|when|where|until|and|but|before|after)|[;,:])\s+(?:the|an?|his|her|their|its|\p{Lu}\p{L}+)\b/u;
// Somebody else changed by them, between the verb and "into": "Wren turns the
// goblin into a wolf" is her Polymorph. "Folds her body into" is her own.
const SOMEBODY = /\b(?:him|her|it|them|the|an?|one|another|each|his|their|its)\b(?!\s+(?:own\s+)?(?:body|shape|form|frame|limbs|bones|skin|flesh)\b)/iu;
const NAMED = /\s\p{Lu}/u;

// Where a reply has one of these druids in a beast's shape: who, which beast,
// and the sentence. English only: the shapes of the phrase are English ones.
export function formTold(narration: string, druids: readonly { id: string; name: string }[], forms: readonly string[]): { id: string; name: string; form: string; quote: string } | null {
  if (!druids.length || !forms.length) {
    return null;
  }
  const beast = `(${[...forms].sort((a, b) => b.length - a.length).map(escaped).join("|")})`;
  // Into the shape: "drops instead into a wolf", "shifts into the form of a brown bear".
  const into = new RegExp(`\\b(?:drops?|dropped|shifts?|shifted|changes?|changed|turns?|turned|melts?|melted|flows?|flowed|folds?|folded|slips?|slipped|twists?|twisted|transforms?|transformed|sinks?|sank|becomes?|became)\\b(?:\\s+[\\p{L}'’]+){0,4}?\\s*(?:\\binto\\b|(?<=becomes?|became))\\s+(?:the\\s+(?:shape|form|body|skin)\\s+of\\s+)?(?:an?|the)\\s+(?:[\\p{L}'’-]+\\s+){0,2}?${beast}\\b`, "iu");
  const narrated = narration.replace(/["“][^"“”]*["”]/g, " ");
  // Whose the pronoun is: the last name said before it, of any druid here.
  let last: (typeof druids)[number] | null = null;
  for (const [sentence] of narrated.matchAll(SENTENCE)) {
    const named = druids.find((druid) => new RegExp(`\\b${escaped(druid.name)}\\b`, "iu").test(sentence)) ?? null;
    const who = named ?? (/^\s*(?:she|he|they)\b/i.test(sentence) ? last : null);
    last = named ?? (/\b\p{Lu}\p{L}+['’]s\b/u.test(sentence) ? null : last);
    if (!who) {
      continue;
    }
    const own = new RegExp(`\\b${escaped(who.name)}['’]s\\s+${beast}[\\s-](?:form|shape|body|self)\\b`, "iu").exec(sentence);
    const paws = new RegExp(`\\b${escaped(who.name)}\\b[^.!?]*\\bon\\s+${beast}(?:['’]s)?\\s+(?:paws|feet|legs|claws|hooves)\\b`, "iu").exec(sentence);
    const change = into.exec(sentence);
    // The change is theirs only when no one else takes the sentence over
    // before it: "Wren steps back as the witch turns into a wolf".
    const before = change ? sentence.slice(0, change.index) : "";
    const at = named ? before.search(new RegExp(`\\b${escaped(who.name)}\\b`, "iu")) : 0;
    const between = change ? change[0].slice(0, Math.max(0, change[0].search(/\binto\b/iu))) : "";
    const turned = change && !SOMEBODY.test(between) && !NAMED.test(between) && at >= 0 && !OTHERS.test(before.slice(at + (named ? who.name.length : 0))) ? change : null;
    const hit = own ?? paws ?? turned;
    if (!hit || (LEAVING.test(sentence.slice(0, hit.index + hit[0].length)) && !(turned && /\binstead\b/i.test(turned[0])))) {
      continue;
    }
    const form = forms.find((entry) => entry.toLowerCase() === hit[1].toLowerCase()) ?? hit[1];
    return { ...who, form, quote: sentence.trim() };
  }
  return null;
}

// The one correction: make the change, or tell the scene without it.
export function formToldPrompt(told: { id: string; name: string; form: string; quote: string }, left: number): string {
  return `[System] Your reply has ${told.name} in the shape of a ${told.form.toLowerCase()} ("${told.quote}"), but no Wild Shape was made: on the sheet ${told.name} is in their own body. ${
    left > 0 ? `If their player asked for it, call use_resource now with characterId "${told.id}", resource "Wild Shape", form "${told.form}", and tell the change from its result. Otherwise t` : "They have no use of Wild Shape left. T"
  }ell the scene again with ${told.name} as they are.`;
}
