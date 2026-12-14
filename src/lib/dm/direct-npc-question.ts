import { LEAD_NOTE_PREFIX } from "@/lib/campaign-types";
import type { CampaignMessage } from "@/lib/db/messages";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import { isNarration } from "@/lib/dm/ooc-question";
import { attributeSpeech, type Speaker } from "@/lib/dm/speech";
import { directQuestionTextRules, textKey } from "@/lib/language/text-logic";
import type { Campaign } from "@/lib/db/campaigns";

type Person = Speaker & { human?: boolean };
export type DirectQuestion = {
  question: string;
  subjectQuestion: string;
  speaker: Speaker;
  prefix: string;
  party?: readonly Speaker[];
  advice?: boolean;
};

const QUOTED = /^(?:"([^"\n]+)"|„([^“\n]+)“|“([^”\n]+)”|«([^»\n]+)»)$/u;
// Known names, not a hardcoded companion or a comma requirement. Mixed
// input is returned separately so the turn can check whether it declared
// a deed. Combat/whispers/system direction are the caller's responsibility.
export function directQuestion(history: readonly CampaignMessage[], people: readonly Person[], language: string, presentCompanions: () => readonly Speaker[] = () => []): DirectQuestion | null {
  const rules = directQuestionTextRules(language);
  if (!rules) return null;
  let previous = history.length - 1;
  while (previous >= 0 && !isNarration(history[previous])) previous--;
  const newer = history.slice(previous + 1);
  const lines = newer.filter((m) => m.authorType === "player");
  if (lines.length !== 1 || lines[0].intent || newer.some(m=>m.authorType==="system" && m.content.startsWith(LEAD_NOTE_PREFIX))) return null;
  const spoken = lines[0].content.trim().match(QUOTED)?.slice(1).find(Boolean)?.trim();
  if (!spoken || spoken.length > 420) return null;
  const parts = spoken.split(/(?<=[.!?])\s+/u);
  const question = parts.at(-1) ?? "";
  if (!question || rules.requestsAction(question)) return null;
  const prefix = parts.slice(0, -1).join(" ");
  // Speak for present companions only, never for human party members or
  // whoever originally narrated the scene. The rest can answer in chat.
  // Keep a follow-up question with its group address, but never swallow an
  // instruction or a declared deed that accompanies the group question.
  const followupOpinion = parts.length > 1
    && rules.isPartyOpinion(parts[0])
    && parts.every((part) => /[?？]$/u.test(part) && !rules.requestsAction(part))
    && parts.slice(1).every((part) => rules.isPartyOpinion(part) || rules.isInformationQuestion(part));
  const partyQuestion = followupOpinion ? spoken : question;
  if (followupOpinion || (!/[.!]|;/u.test(question) && rules.isPartyOpinion(question))) {
    const party = presentCompanions().slice(0, 4);
    if (party.length) {
      return { question: partyQuestion, subjectQuestion: partyQuestion, prefix: followupOpinion ? "" : prefix, speaker: party[0], party };
    }
  }
  const punctuated = /[?？]$/u.test(spoken);
  const direct = question.match(/^(.+?)[,:]\s*(.+)$/u);
  const splits = [
    ...(direct ? [[direct[1],direct[2]]] : []),
    ...[...question.matchAll(/\s+/gu)].reverse()
      .map(m => [question.slice(0,m.index),question.slice(m.index!+m[0].length)]),
  ];
  for (const [name, content] of splits) {
    const advice = rules.isNamedAdvice(content);
    if (!advice && (!punctuated || !rules.isInformationQuestion(content))) continue;
    const matches=people.filter(p=>[p.name,...(p.aliases??[])].some(n=>textKey(n)===textKey(name)));
    if (matches.length!==1 || matches[0].human) continue;
    return { question, subjectQuestion: content, speaker: matches[0], prefix, ...(advice ? { advice } : {}) };
  }
  return null;
}

const NO_ANSWER = {
  en: "I can’t say for sure.",
  de: "Das kann ich nicht sicher sagen.",
  fr: "Je ne peux pas en être certain.",
  es: "No puedo asegurarlo.",
  ru: "Не могу сказать наверняка.",
  zh: "我不能确定。",
  tr: "Kesin bir şey söyleyemem.",
} as const;

export function dialogueFallback(language: Campaign["gameSettings"]["tableLanguage"]): string {
  return NO_ANSWER[localeOfTableLanguage(language)];
}

// An NPC's words may be kept but narration around the words is not. A
// useful structured answer needs no speaker tag from the model; the
// server already knows the person addressed. A different speaker's words
// and player movement or rolls are never rendered by this path.
export function dialogueAnswer(raw: string, speaker: Speaker, english: boolean): string | null {
  const cleaned = unfenced(raw);
  let proposed: unknown;
  try {
    const obj=JSON.parse(cleaned);
    if (obj && typeof obj === "object" && Object.keys(obj).length === 1) proposed=obj.answer;
  } catch {
    const spans=attributeSpeech(cleaned,[speaker],{englishPronouns:english});
    proposed=spans.filter(s=>s.kind==="speech").map(s=>s.text).join(" ") || cleaned.match(QUOTED)?.slice(1).find(Boolean);
  }
  return plainSpoken(proposed);
}

function unfenced(raw: string): string {
  return raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, "");
}

function plainSpoken(proposed: unknown): string | null {
  if (typeof proposed !== "string" || !proposed.trim() || proposed.length > 550 || /[\[\]<>\n`"“”„«»]/u.test(proposed)) return null;
  return proposed.trim();
}

// Array slots are assigned by the server, not by a name generated by the
// model. Free-form narration is not a valid group answer.
export function partyDialogueAnswers(raw: string, max: number): Array<string | null> {
  try {
    const proposed: unknown = JSON.parse(unfenced(raw));
    // A one-speaker call can return just the JSON string, rather than a
    // one-element list. No unstructured narration or extra speaker is used.
    const options = typeof proposed === "string" && max === 1 ? [proposed] : proposed;
    if (Array.isArray(options) && options.length <= max) return options.map((line: unknown) => {
      // Some models quote the entire utterance inside an already quoted JSON string.
      if (typeof line !== "string") return null;
      const text = line.trim();
      const quotePair = [['"', '"'], ['„', '“'], ['“', '”'], ['«', '»']]
        .find(([open, close]) => text.length > 2 && text.startsWith(open) && text.endsWith(close));
      return plainSpoken(quotePair ? text.slice(1, -1) : text);
    });
  } catch {
    // A non-JSON scene recap is never published as a companion's line.
  }
  return [];
}
