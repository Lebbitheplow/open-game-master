import { LEAD_NOTE_PREFIX } from "@/lib/campaign-types";
import type { CampaignMessage } from "@/lib/db/messages";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import { isNarration } from "@/lib/dm/ooc-question";
import { attributeSpeech, type Speaker } from "@/lib/dm/speech";
import { textKey } from "@/lib/language/text-logic";
import type { Campaign } from "@/lib/db/campaigns";

type Person = Speaker & { human?: boolean };
export type DirectQuestion = { question: string; subjectQuestion: string; speaker: Speaker; prefix: string };

const QUOTED = /^(?:"([^"\n]+)"|„([^“\n]+)“|“([^”\n]+)”|«([^»\n]+)»)$/u;
const DEED_REQUEST = /(?:^|\s)(?:please|bitte|por favor|s['’]il (?:te|vous) pla[iî]t)(?=$|[,?!\s])/iu;
const HYPOTHETICAL = /^(?:(?:what|how) (?:would|might|could)\b|(?:was|wie) (?:würde|könnte)\b)|(?:^|[,;]\s*)(?:if|wenn|falls|si)\s+/iu;
const ROLL_REQUEST = /(?:^|\s)(?:roll|würfel\p{L}*|würfeln|jette|lance|tira)\s+(?:the dice|for|auf|sur|por|d20|einen?\s+wurf)/iu;
const INFORMATION: Record<string, RegExp> = {
  english: /^(?:(?:what|which|when|where|why|who|whose|how|is|are|was|were|did|does|has|have)\b)/iu,
  german: /^(?:(?:(?:an|auf|bei|in|mit|von|vor|zu)\s+)?(?:was|wer|wen|wem|wessen|wie|wo|woher|wohin|warum|wann|welch[\p{L}]*|ist|sind|war|waren|hat|hast|haben)\b)/iu,
  french: /^(?:(?:qui|que|quoi|quand|comment|pourquoi|quel[\p{L}]*|où|est-ce|est|sont|a-t|as-tu)(?![\p{L}]))/iu,
  spanish: /^(?:¿\s*)?(?:(?:qu[ée]|qui[ée]n(?:es)?|cu[áa]l(?:es)?|cu[áa]ndo|d[óo]nde|c[óo]mo|por qu[ée]|hay|es|son|ha)(?![\p{L}]))/iu,
};

// Known names, not a hardcoded companion or a comma requirement. Mixed
// input is returned separately so the turn can check whether it declared
// a deed. Combat/whispers/system direction are the caller's responsibility.
export function directQuestion(history: readonly CampaignMessage[], people: readonly Person[], language: string): DirectQuestion | null {
  const pattern=INFORMATION[language];
  if (!pattern) return null;
  let previous = history.length - 1;
  while (previous >= 0 && !isNarration(history[previous])) previous--;
  const newer = history.slice(previous + 1);
  const lines = newer.filter((m) => m.authorType === "player");
  if (lines.length !== 1 || lines[0].intent || newer.some(m=>m.authorType==="system" && m.content.startsWith(LEAD_NOTE_PREFIX))) return null;
  const spoken = lines[0].content.trim().match(QUOTED)?.slice(1).find(Boolean)?.trim();
  if (!spoken || spoken.length > 420 || !/[?？]$/u.test(spoken)) return null;
  const parts = spoken.split(/(?<=[.!?])\s+/u);
  const question = parts.at(-1) ?? "";
  if (!question || DEED_REQUEST.test(question) || ROLL_REQUEST.test(question)) return null;
  const direct = question.match(/^(.+?)[,:]\s*(.+)$/u);
  const splits = [
    ...(direct ? [[direct[1],direct[2]]] : []),
    ...[...question.matchAll(/\s+/gu)].reverse()
      .map(m => [question.slice(0,m.index),question.slice(m.index!+m[0].length)]),
  ];
  for (const [name, content] of splits) {
    if (!pattern.test(content) || HYPOTHETICAL.test(content)) continue;
    const matches=people.filter(p=>[p.name,...(p.aliases??[])].some(n=>textKey(n)===textKey(name)));
    if (matches.length!==1 || matches[0].human) continue;
    return { question, subjectQuestion: content, speaker: matches[0], prefix: parts.slice(0,-1).join(" ") };
  }
  return null;
}

const NO_ANSWER = {
  en: "I can’t say for sure.",
  de: "Das kann ich nicht sicher sagen.",
  fr: "Je ne peux pas en être certain.",
  es: "No puedo asegurarlo.",
} as const;

export function dialogueFallback(language: Campaign["gameSettings"]["tableLanguage"]): string {
  return NO_ANSWER[localeOfTableLanguage(language)];
}

// An NPC's words may be kept but narration around the words is not. A
// useful structured answer needs no speaker tag from the model; the
// server already knows the person addressed. A different speaker's words
// and player movement or rolls are never rendered by this path.
export function dialogueAnswer(raw: string, speaker: Speaker, english: boolean): string | null {
  const cleaned=raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi,"");
  let proposed: unknown;
  try {
    const obj=JSON.parse(cleaned);
    if (obj && typeof obj === "object" && Object.keys(obj).length === 1) proposed=obj.answer;
  } catch {
    const spans=attributeSpeech(cleaned,[speaker],{englishPronouns:english});
    proposed=spans.filter(s=>s.kind==="speech").map(s=>s.text).join(" ") || cleaned.match(QUOTED)?.slice(1).find(Boolean);
  }
  if (typeof proposed !== "string" || !proposed.trim() || proposed.length > 550 || /[\[\]<>\n`"“”„«»]/u.test(proposed)) return null;
  return proposed.trim();
}
