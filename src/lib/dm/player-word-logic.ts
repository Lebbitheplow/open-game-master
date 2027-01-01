// What a player's words since the DM last spoke let the AI do with their
// character's own turn in a fight (src/lib/dm/player-word.ts reads the lines
// and gates the calls). Pure: no database, no model.
//
// Counting any line as the player's word let the AI play a turn its player
// never declared. A player answered a scene with "hold still"; the AI opened
// a fight in the same reply, their character won the initiative, and the
// pre-fight "hold still" counted as their turn: pc_attack with approach
// walked them 30 feet through two opportunity attacks toward a goblin they
// never meant to fight, and the swing was then refused for reach (0.34.0
// report).
// So the words are read for three things:
//   - a hold ("hold still", "I stay put", "I don't move") keeps the
//     character where they stand: no walk of theirs is made this turn;
//   - words written before the fight began were about the scene, so they
//     declare a fight turn only when they name something the character does
//     in it (an attack, a spell, a move, a foe of the fight);
//   - a line that only asks a question declares nothing;
//   - a line that only says what the character will not do ("I won't attack
//     again", "No more attacks from me") declares nothing either, unless it
//     also ends the turn in words ("...that's my turn");
//   - a line that is only the character's speech ('"He won't get the
//     chance."', the Say box's line) declares nothing: talking is free, and
//     read as the player's word it let the AI swing a scimitar for a player
//     who had only answered a taunt (issue 1108).
// A card played from the Hand is a structured action and always declares.
// English is read here; any other table language is read once by the
// utility model (src/lib/dm/player-word-read.ts) and handed in as `read`.

import { englishEndsTurn } from "@/lib/dm/claims-logic";
import { containsPhrase, phraseOffsets, textKey, words } from "@/lib/language/text-logic";
import { asksForCheck } from "@/lib/dm/asked-check-logic";
import { withoutRefused } from "@/lib/dm/turned-down-logic";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";

export type WordLine = {
  content: string;
  createdAt: string;
  // The Hand card the line was played with, if any (reactions are filtered
  // out before this: they answer someone else's turn).
  card: string | null;
};

// The utility model's reading of the words at a table in another language.
// `declines`: they turn an action down, and `ends`: they end the turn, read
// as englishDeclines and englishEndsTurn read English (absent from a reply
// that left them out: then neither is said). `strikes`: a blow declared now,
// out of a fight (hero-strike.ts).
export type WordReading = { acts: boolean; holds: boolean; declines?: boolean; ends?: boolean; looks?: boolean; moves?: boolean; strikes?: boolean };

export type PlayerWord = {
  // Any own line since the DM last spoke.
  spoke: boolean;
  // The words ask for something the character does on this turn.
  declares: boolean;
  // The words keep the character where they stand this turn.
  holds: boolean;
  // The words the hold was read from, for the refusal.
  holdQuote: string | null;
  // Why the words declare nothing: never spoke, only asked a question, spoke
  // only before the fight began about something else, chose to stay put
  // and do nothing, only said what the character will not do, or only spoke
  // in character.
  why: "silent" | "asked" | "before_fight" | "held" | "declined" | "spoke" | null;
};

const SILENT: PlayerWord = { spoke: false, declares: false, holds: false, holdQuote: null, why: "silent" };

// Keeping still, in the forms players write it. "Hold Person" and "hold the
// door" are not holds: the verb needs a word of staying after it.
const HOLD_VERB =
  /\b(?:hold(?:s|ing)?|stand(?:s|ing)?|stay(?:s|ing)?|keep(?:s|ing)?|remain(?:s|ing)?)\s+(?:very\s+|perfectly\s+|completely\s+|totally\s+|dead\s+)?(?:still|steady|put|fast|firm|motionless|in place|here|back|(?:my|our|his|her|their) ground|ground|(?:my|our|his|her|their) position|position|where (?:i|we|he|she|they) (?:am|are|is|stand))\b/gi;
const HOLD_NOT_MOVING = /\b(?:don['’]?t|do not|doesn['’]?t|does not|won['’]?t|will not|not going to)\s+(?:move|budge|step|go anywhere)\b/gi;
const HOLD_WAIT = /\b(?:i|we)\s+(?:just\s+|quietly\s+|silently\s+)?wait\b|\bwaits\b|\bfreez(?:e|es|ing)\b/gi;
// A negation right before the hold, in its own clause, undoes it: "I don't
// hold still, I charge".
const HOLD_UNDONE = /\b(?:don['’]?t|do not|doesn['’]?t|does not|won['’]?t|will not|not|never|stop|no longer|instead of)\s+(?:\w+\s+)?$/i;

// Something done in a fight. Used only where a line could otherwise be a
// remark about the scene: words from before the fight, and a hold.
const ACT_VERBS =
  "attack|swing|strike|stab|slash|hit|smash|bash|shoot|fire|loose|throw|hurl|cast|charge|rush|lunge|close in|move|run|dash|disengage|dodge|help|hide|grapple|shove|ready|drink|draw|punch|kick|bite|smite|rage|heal|bless|walk|step|approach|advance|retreat|flee|climb|jump|leap|tackle|grab|aim|cut|slice|thrust|parry|go (?:to|for|after|toward|towards)|head (?:to|for|toward|towards)|use";
const ACTS = new RegExp(`\\b(?:${ACT_VERBS})(?:s|es|ed|ing)?\\b`, "i");

// An action named only to turn it down: "I won't attack again", "Don't
// attack again this turn", "Bryn doesn't attack", "not casting anything
// else", "No more attacks from me". Read as acting, "won't attack" let the
// model's end_turn through with the move and the bonus action unspent: 8 of
// 16 such turns ended at the 0.34.1 play-test (issue 761). A few words may
// stand between ("I won't make another attack"), but not a new subject or a
// word that starts another thought: "I never miss when I attack" and "I
// can't let them hit Corin" turn nothing down.
const DECLINED = new RegExp(
  `\\b(?:(?:don['’]?t|do not|doesn['’]?t|does not|didn['’]?t|won['’]?t|will not|can['’]?t|cannot|not|never|no longer)\\s+(?:(?!(?:i|you|he|she|it|we|they|when|whenever|if|unless|until|because|let|lets|that)\\b)\\w+\\s+){0,3}?|no\\s+(?:more\\s+|further\\s+|other\\s+)?)(?:${ACT_VERBS})(?:s|es|ed|ing)?\\b`,
  "i",
);

// Someone else's act, in a question: "Don't you attack?" and "Will they
// flee?" ask nothing of the character's turn, where "Can I attack it?" does.
const OTHERS_ACT = new RegExp(`\\b(?:you|he|she|they)\\s+(?:\\w+\\s+){0,2}?(?:${ACT_VERBS})(?:s|es|ed|ing)?\\b`, "gi");

// A name said with an article or a possessive is a thing spoken of, not an
// act asked for: "I keep my shield up" with Shield on the sheet, "the goblin
// has had enough" beside a turned-down attack.
const SPOKEN_OF = /\b(?:the|a|an|this|that|my|your|his|her|its|our|their)\s+$/;

// "Ready" said of hands or a weapon kept ready is a stance, not the Ready
// action: "I keep my hands ready but don't attack again" acted on "ready".
const STANCE = /\b(?:(?:keep|stay|remain|get)(?:s|ing)?|kept|be|am|is|are|i['’]m|we['’]re|they['’]re|he['’]s|she['’]s)\s+(?:\w+\s+){0,2}?ready\b/gi;

// Where one clause of a line ends and the next begins.
const CLAUSE_BREAK = /([.!?;,\n]|\b(?:and|but|then|so|instead|while)\b)/i;

// The words with every clause that turns an action down taken out, and
// whether there was one. The rest of a declining clause goes with it: the
// goblin in "I won't attack the goblin again" is the foe declined.
function withoutDeclined(text: string): { rest: string; declined: boolean } {
  let declined = false;
  const rest = text
    .split(CLAUSE_BREAK)
    .map((piece, at) => {
      if (at % 2 === 0 && DECLINED.test(piece)) {
        declined = true;
        return ".";
      }
      return piece;
    })
    .join("");
  return { rest, declined };
}

function clauseBefore(text: string, at: number): string {
  const before = text.slice(0, at);
  return before.slice(Math.max(...[".", "!", "?", ";", ",", "\n"].map((mark) => before.lastIndexOf(mark))) + 1);
}

// The hold phrase in English words, or null.
export function englishHold(text: string): string | null {
  for (const pattern of [HOLD_VERB, HOLD_NOT_MOVING, HOLD_WAIT]) {
    for (const match of text.matchAll(pattern)) {
      if (!HOLD_UNDONE.test(clauseBefore(text, match.index))) {
        return match[0];
      }
    }
  }
  return null;
}

// Whether English words name something done in a fight: an action verb, or
// a name the fight knows (a foe, a spell on the sheet), outside a clause that
// turns it down.
export function englishActs(text: string, names: readonly string[]): boolean {
  const { rest } = withoutDeclined(text);
  return ACTS.test(rest.replace(STANCE, " ")) || names.some((name) => name.trim().length > 1 && containsPhrase(rest, name));
}

// Whether English words that also turn an action down ask for another one:
// a fight verb, or a name said as the thing to do ("Fire Bolt on the
// archer"), not one only spoken of beside it.
function actsBesideDeclined(text: string, names: readonly string[]): boolean {
  const { rest } = withoutDeclined(text);
  const key = textKey(rest);
  return (
    ACTS.test(rest.replace(STANCE, " ")) ||
    names.some((name) => name.trim().length > 1 && phraseOffsets(rest, name).some((at) => !SPOKEN_OF.test(key.slice(0, at))))
  );
}

// How a question asks for an action of the speaker's own: leave ("Can I",
// "Could I", "May I", "Let me") or a wish ("I'd like to", "I want to").
const ASKS_LEAVE = /\b(?:(?:can|could|may|might)\s+(?:i|we)|let\s+(?:me|us)|(?:i|we)(?:['’]d|\s+would)\s+(?:like|love)\s+to|(?:i|we)\s+want\s+to)\b/i;
// A question that weighs or asks how the rules work, by its first word: "What
// happens if I attack?", "Should I ...?", "Would ...?", "Do I still have my
// move?", "Does Second Wind use my bonus action?", "How much ...?".
const WEIGHS = /^["'“‘\s]*(?:what|how|why|when|where|which|who|should|shall|would|will|do|does|did|is|are|am|was|were|have|has)\b/i;

// Whether an English question asks for something the character does ("Can
// I attack it?"), not about what someone else does. Audit 2026-12-06 (B10):
// any question that held a fight verb declared the turn, so "Should I attack
// the goblin or go for the wolf?" walked the token, "Does Second Wind use my
// bonus action?" spent it and "Do I still have my move this turn?" let
// end_turn end the turn. A question declares only when one sentence of it
// asks leave for the action, or wishes it, with the action after those
// words; one that weighs, asks how the rules work, or offers a choice ("...
// or the wolf?") is answered, and the player then says what they do.
function asksToAct(text: string): boolean {
  return text.split(/(?<=[.!?\n])\s*/).some((sentence) => {
    const leave = ASKS_LEAVE.exec(sentence);
    return leave !== null && !WEIGHS.test(sentence) && !/\bor\b/i.test(sentence) && englishActs(sentence.slice(leave.index + leave[0].length).replace(OTHERS_ACT, " "), []);
  });
}

// Whether English words turn an action down ("I won't attack again").
export function englishDeclines(text: string): boolean {
  return withoutDeclined(text).declined;
}

// The English words around a quoted question that say only who asks it:
// '"Do you know this place?" I ask Corin.' Without them, the commonest way
// to write a question to someone ("..." I ask) read as an act, and a
// companion asked about the road got a Persuasion check (0.34.1 report).
// "I ask him to open the gate" and "I ask for help" ask for something done,
// and "and", "then" or "but" add a second act: none of those is a tag.
const ASK_TAG =
  /^[\p{L}'’-]+\s+(?:[\p{L}]+ly\s+)?(?:ask|asks|asked|inquire|inquires|wonder|wonders)\b(?:[\s,]+(?!(?:to|for|and|then|but)\b)[\p{L}'’-]+){0,5}[\s,.!…]*$/iu;
// An indirect question: "I ask Corin what he thinks of the road."
const ASK_INDIRECT =
  /^[\p{L}'’-]+\s+(?:[\p{L}]+ly\s+)?(?:ask|asks|asked|inquire|inquires|wonder|wonders)\b(?:\s+(?!(?:to|for)\b)[\p{L}'’-]+){0,3}?\s+(?:what|whether|if|how|why|where|who|whom|when|which|about)\b(?![^]*\b(?:and|then|but)\b)[^]*$/iu;

// One word of whom or what is listened to: never a joining word, which
// starts a second act ("I listen to her, and then bribe him"), nor "me" or
// "us" ("You listen to me" is an order, and one meant to sway).
const HEARD_WORD = String.raw`(?!(?:and|then|but|or|me|us)\b)\p{L}[\p{L}'-]*`;
// The ways a table writes listening: "I listen to her story", "I hear him
// out", "I let her finish", "I keep quiet", "I motion for him to go on".
// The first reader knew only "listen" with "to him", "to her" or "to
// them", and "I listen to the captain" or "I hear him out" still rolled
// Persuasion toward the one talking (issue #896).
const HEARING_VERB = String.raw`(?:(?:listen|listens|listened)(?:\s+(?:closely|carefully|quietly|intently|along))?(?:\s+to\s+(?:what\s+(?:he|she|they|you|it)\s+(?:has|have|had)\s+to\s+say|(?:the|his|her|their|this|that|my|our)\s+${HEARD_WORD}(?:\s+${HEARD_WORD})?|${HEARD_WORD}))?(?:\s+(?:closely|carefully|quietly|intently))?|(?:hear|hears|heard)\s+${HEARD_WORD}\s+out|(?:let|lets)\s+${HEARD_WORD}\s+(?:talk|speak|finish|continue|explain|go\s+on)|(?:keep|keeps|kept|stay|stays|stayed|remain|remains|remained|fall|falls|fell)\s+(?:quiet|silent)|(?:say|says|said)\s+nothing|(?:nod|nods|nodded)\s+along|(?:wait|waits|waited)\s+for\s+${HEARD_WORD}\s+to\s+(?:finish|continue|go\s+on|speak|talk)|(?:gesture|gestures|gestured|motion|motions|motioned|wave|waves|waved|nod|nods|nodded)\s+for\s+${HEARD_WORD}\s+to\s+(?:continue|go\s+on|keep\s+talking|speak|talk|explain))`;
// The English words a character settles in to hear someone out with, or
// says they speak with: "I sit and say", "Kara leans back and listens", "I
// tell Borin", "I lean in to listen". Said alone they ask nothing and try
// nothing.
const SETTLE_VERB = String.raw`(?:(?:\p{L}+ly|just|simply|only)\s+)?(?:${HEARING_VERB}|(?:(?:sit|sits|sat)(?:\s+(?:down|back))?|(?:lean|leans|leaned)\s+(?:back|in|forward)|(?:settle|settles|settled)(?:\s+(?:in|back))?)(?:\s+\p{L}+ly)?(?:\s+to\s+(?:listen|hear\s+${HEARD_WORD}\s+out))?|(?:nod|nods|nodded)|(?:smile|smiles|smiled)|say|says|said|reply|replies|replied|answer|answers|answered|(?:tell|tells|told)\s+[\p{L}'-]+)`;
// The one settling in is the speaker or their character, never "you":
// "You sit down and listen" tells someone else what to do.
const SETTLE = String.raw`(?!you\b)[\p{L}'-]+\s+${SETTLE_VERB}(?:\s*,?\s+(?:and\s+then|and|then)\s+${SETTLE_VERB})*`;
const HEARING = new RegExp(`\\b${HEARING_VERB}`, "iu");
// A word that only answers before the rest ("Alright, go on", "Sure, I'm
// listening"), or a whole sentence of one ("Okay. Go on.").
const INTERJECTION = String.raw`(?:okay|ok|alright|all\s+right|sure|fine|very\s+well|well|yes|aye|right|hmm+|mm+)`;
const LEADING_INTERJECTION = new RegExp(`^${INTERJECTION}\\s*,?\\s+(?=\\S)`, "iu");
const ONLY_INTERJECTION = new RegExp(`^${INTERJECTION}[\\s,.!…]*$`, "iu");
// Words that only invite the other to go on talking: "I'm all ears", "Go
// on", "Tell me more", with a name or "please" beside them. "Go on, give me
// the key" and "I'm all ears, but you pay first" say more, and are not this.
const HEAR_OUT = String.raw`(?:(?:i'm|im|i\s+am|we're|we\s+are)\s+(?:all\s+ears|listening)|(?:please\s*,?\s*)?(?:go\s+on|go\s+ahead|carry\s+on|continue|keep\s+talking|tell\s+me\s+more|let's\s+hear\s+it)(?:\s*,?\s*please)?)`;
const SETTLES = new RegExp(`^${SETTLE}[\\s,.!…]*$`, "iu");
const HEARS = new RegExp(`^(?:${SETTLE}\\s*[,:]?\\s+)?${HEAR_OUT}(?<called>(?:\\s*,\\s*[\\p{L}'-]+){0,2})(?:\\s*,?\\s+${SETTLE})?[\\s,.!…]*$`, "iu");
// A word set off by a comma beside the invitation is the one spoken to
// ("Go on, Borin") or a softener ("Go on, then"); a lower-case word is a
// second order ("Go on, confess"), which is more than listening.
const CALLED = /^(?:\p{Lu}[\p{L}'-]*|then|please|friend)$/u;

// Hearing someone out at a German, French or Spanish table: a short list of
// what a player writes for it, with the settling in and the "I say" a line
// may open with, and the one spoken to named after it. Audit 2026-12-06
// (B9): read in English only, "Ich höre ihr zu.", "Je l'écoute." and "La
// escucho." let the Persuasion roll through that "I listen to her" refuses.
// The whole sentence must be this: "Ich höre ein Geräusch", "Continue tout
// droit" and "Sigue al guardia" do something, and "Hör zu!" tells someone
// else to listen.
const HEARD_END = String.raw`(?:\s*,\s*(?:\p{Lu}[\p{L}'’-]*|bitte|s['’]il\s+(?:te|vous)\s+pla[iî]t|por\s+favor))?[\s,.!…]*$`;
const HEARS_ELSEWHERE = new RegExp(
  [
    // German: "Ich höre (ihr) (aufmerksam) (zu)", "Ich bin ganz Ohr", "Ich
    // möchte nur zuhören", "Erzähl weiter", "Sprich weiter".
    String.raw`^(?:ich\s+(?:setze\s+mich(?:\s+hin)?|lehne\s+mich\s+zurück|nicke)\s+und\s+(?:sage\s*[:,]?\s*)?|ich\s+sage\s*[:,]?\s*)?(?:(?:ich\s+)?(?:bin\s+ganz\s+ohr|(?:will|möchte)\s+(?:(?:dir|ihm|ihr|ihnen|euch)\s+)?(?:(?:nur|einfach)\s+)?zuhören)|(?:(?<=\sund\s)|ich\s+)höre(?:\s+(?:dir|ihm|ihr|ihnen|euch))?(?:\s+(?:aufmerksam|genau|gut|still|einfach|nur))?(?:\s+zu)?|ganz\s+ohr|(?:erzähle?|sprich|rede)\s+(?:ruhig\s+)?weiter)${HEARD_END}`,
    // French: "Je t'écoute", "Je l'écoute", "Je vous écoute", "J'écoute",
    // "Je suis tout ouïe", "Continue", "Continuez".
    String.raw`^(?:je\s+(?:m['’]assieds|m['’]installe|hoche\s+la\s+tête)\s+et\s+(?:je\s+dis\s*[:,]?\s*)?|je\s+dis\s*[:,]?\s*)?(?:je\s+(?:[tl]['’]|(?:vous|les|la|le)\s+)écoute|j['’]écoute|je\s+suis\s+toute?\s+ouïe|continue[zs]?)${HEARD_END}`,
    // Spanish: "Te escucho", "La escucho", "Lo escucho", "Escucho", "Soy todo
    // oídos", "Sigue", "Continúa".
    String.raw`^(?:me\s+siento\s+y\s+(?:digo\s*[:,]?\s*)?|digo\s*[:,]?\s*)?(?:(?:(?:te|la|lo|le|los|las|les)\s+)?escucho|(?:soy\s+)?todo\s+oídos|sigue|siga|continúa|continúe)${HEARD_END}`,
  ].join("|"),
  "iu",
);

// A greeting or a thank-you around a question, and words that say the asker
// is not doing the thing yet or only wants to know: "Good afternoon. May we
// go in? We are not going in just yet, we only want to know if we may." Read
// as acts, they let a Persuasion roll through for an attendant the table's
// own premise says admits whoever asks (issue 1320), where the same question
// alone is refused. Neither asks nor tries anything, so like settling in they
// leave a line that asks still only asking. Each language by its own words,
// as the listening lists above; a sentence that says anything more, a "but
// let us in now" or a "no, we go in", is read as before.
const COURTESY_EN = String.raw`(?:good\s+(?:morning|afternoon|evening|day)|hello|hi|hey|greetings|well\s+met|excuse\s+me|pardon(?:\s+me)?|forgive\s+me|thank\s+you(?:\s+(?:kindly|so\s+much))?|thanks|many\s+thanks|please)`;
const COURTESY_ELSEWHERE = String.raw`(?:guten\s+(?:tag|morgen|abend)|hallo|grüß\s+(?:gott|dich|euch|sie)|servus|moin|entschuldigung|entschuldigen\s+sie|verzeihung|danke(?:\s+schön)?|vielen\s+dank|bitte|bonjour|bonsoir|salut|excusez-moi|excuse-moi|pardon|merci(?:\s+beaucoup)?|s['’]il\s+vous\s+pla[iî]t|buen(?:os|as)\s+(?:días|tardes|noches)|buen\s+día|hola|disculpe|disculpa|perdón|perdone|gracias|muchas\s+gracias|por\s+favor)`;
// A courtesy may name the one spoken to: "Thank you, Ilse", "Hello there",
// "Guten Tag, Frau Varn", "Merci, madame". A name is capitalised: "Thanks,
// now open it" says more.
const COURTESY_TITLE = String.raw`(?:sir|madam|ma['’]am|miss|friend|my\s+(?:lady|lord)|there|frau|herr|madame|monsieur|mademoiselle|señora?|señorita)`;
const courtesyWords = (words: string) => new RegExp(String.raw`^${words}(?:\s+${COURTESY_TITLE}(?:\s+[\p{L}'’-]+)?)?$`, "iu");
const COURTESY = courtesyWords(COURTESY_EN);
const COURTESY_OTHER = courtesyWords(COURTESY_ELSEWHERE);
const TITLE_ONLY = new RegExp(String.raw`^${COURTESY_TITLE}(?:\s+[\p{L}'’-]+)?$`, "iu");
const NAME_ONLY = /^\p{Lu}[\p{L}'’-]*(?:\s+\p{Lu}[\p{L}'’-]*)?$/u;

// Whether a sentence is only courtesies, with the one spoken to named.
function onlyCourtesy(sentence: string, words: RegExp): boolean {
  const pieces = sentence
    .split(/\s*[,.!…]+\s*/u)
    .map((piece) => piece.trim())
    .filter(Boolean);
  return pieces.some((piece) => words.test(piece)) && pieces.every((piece) => words.test(piece) || TITLE_ONLY.test(piece) || NAME_ONLY.test(piece));
}
// What an indirect "...if we may" runs on to, with no second thought joined.
const IF_TAIL = (word: string) => String.raw`(?:\s*,?\s*${word}\b(?![^,;]*\b(?:and|then|but|or|und|dann|aber|oder|et|puis|mais|ou|y|luego|pero|o)\b)[^,;]*)?`;
const HOLD_OFF_EN = [
  // "We are not going in just yet", "I'm not entering yet".
  String.raw`(?:i|we)(?:['’](?:m|re)|\s+(?:am|are))\s+not\s+\p{L}+ing(?:\s+(?:in|inside|there|in\s+there|anywhere))?(?:\s+just)?\s+yet`,
  // "We won't go in yet", "I don't enter just yet".
  String.raw`(?:i|we)\s+(?:won['’]t|will\s+not|don['’]t|do\s+not)\s+\p{L}+(?:\s+(?:in|inside|there|in\s+there))?(?:\s+just)?\s+yet`,
  // "We only want to know if we may", "I'd just like to ask".
  String.raw`(?:i|we)(?:\s+(?:just|only)\s+(?:want|wanted|wish|wished)|(?:['’]d|\s+would)\s+(?:just|only)\s+like)\s+to\s+(?:know|ask)${IF_TAIL("(?:if|whether)")}`,
  // "I'm just asking", "Only asking", "Not yet".
  String.raw`(?:(?:i|we)(?:['’](?:m|re)|\s+(?:am|are))\s+)?(?:just|only)\s+asking`,
  String.raw`not\s+(?:just\s+)?yet`,
];
const HOLD_OFF_ELSEWHERE = [
  // German: "Wir gehen aber noch nicht hinein", "Noch nicht", "Wir wollen nur
  // wissen, ob wir dürfen", "Ich frage nur".
  String.raw`(?:(?:ich|wir)\s+\p{L}+(?:\s+(?:aber|jetzt|erst|doch|ja))*\s+)?noch\s+nicht(?:\s+(?:hinein|herein|rein|ein|hin|los|weiter|rüber))?`,
  String.raw`(?:ich|wir)\s+(?:will|wollen|möchte|möchten)\s+(?:nur|bloß|erst\s*(?:ein)?mal)(?:\s+kurz)?\s+(?:wissen|fragen)${IF_TAIL("ob")}`,
  String.raw`(?:ich|wir)\s+(?:frage|fragen)\s+(?:ja\s+)?(?:nur|bloß)`,
  // French: "Nous n'entrons pas encore", "Pas encore", "Nous voulons juste
  // savoir si nous pouvons", "Je demande juste".
  String.raw`(?:(?:je|nous|on)\s+(?:n['’]|ne\s+)(?:y\s+)?\p{L}+\s+)?pas\s+(?:encore|tout\s+de\s+suite)(?:\s+\p{L}+)?`,
  String.raw`(?:je|nous|on)\s+(?:veux|voulons|veut|voudrais|voudrions)\s+(?:juste|seulement|simplement)\s+(?:savoir|demander)${IF_TAIL("si")}`,
  String.raw`je\s+demande\s+(?:juste|seulement|simplement)`,
  // Spanish: "Todavía no entramos", "No entramos todavía", "Solo queremos
  // saber si podemos", "Solo pregunto".
  String.raw`(?:todavía|aún)\s+no(?:\s+\p{L}+){0,2}`,
  String.raw`no\s+\p{L}+(?:\s+\p{L}+)?\s+(?:todavía|aún)`,
  String.raw`(?:solo|sólo)\s+(?:quiero|queremos|quería|queríamos)\s+(?:saber|preguntar)${IF_TAIL("si")}`,
  String.raw`(?:solo|sólo)\s+(?:pregunto|preguntamos)`,
];
// A sentence of hold-offs alone, joined by commas or an "and" or a "but".
const holdOffSentence = (clauses: readonly string[]) => {
  const clause = `(?:${clauses.join("|")})`;
  const join = String.raw`(?:\s*[,;]\s*|\s+)(?:(?:and|but|und|aber|et|mais|y|pero)\s+)?`;
  return new RegExp(String.raw`^(?:(?:but|and|aber|und|mais|et|pero|y)\s+)?${clause}(?:${join}${clause})*[\s,.!…]*$`, "iu");
};
const HOLDS_OFF = holdOffSentence(HOLD_OFF_EN);
const HOLDS_OFF_OTHER = holdOffSentence(HOLD_OFF_ELSEWHERE);

// "holdoff": a sentence that says the speaker is not doing it yet, read as
// settling in is, and also by heldOff.
type SentenceKind = "question" | "tag" | "listen" | "settle" | "holdoff" | null;

// A deed said with a tag question: "I climb the wall, ok?", "Wir klettern
// einfach hoch, oder?", "Je grimpe au mur, d'accord ?", "Trepo el muro,
// ¿vale?". The tag asks the table to nod, and the deed before it is the
// player's own. Read as a question for its mark, it was refused as only
// asked (audit 2026-12-06, B4). Only a clause in the speaker's own first
// person counts, in the tag's language: "The door is locked, right?", "Das
// ist der Hauptmann, oder?" and "Es el capitán, ¿no?" still ask, and so does
// what asks leave ("I can climb that, right?", "Kann ich da hoch, oder?",
// "Je peux grimper, non ?"): a GM says what it takes first.
const TAG_END = String.raw`\s*[?？؟]["'”’“»)\]]*$`;
const OWN_WORD = String.raw`(?![\p{L}\p{M}\p{N}_'’])`;
const TAGGED_DEEDS: readonly { tag: RegExp; own: RegExp }[] = [
  {
    tag: new RegExp(String.raw`,\s*(?:ok|okay|alright|all\s+right|right|shall\s+we|is\s+that\s+ok(?:ay)?|does\s+that\s+work|no)${TAG_END}`, "iu"),
    own: new RegExp(String.raw`^(?:(?:then|so|ok|okay|and|well|alright|right)[,\s]+)?(?:(?:i|we)(?:['’]ll|['’]m|['’]re|['’]d)?\s+(?!(?:can|could|may|might|should|would|wonder|ask)${OWN_WORD})\p{L}|let['’]s\s)`, "iu"),
  },
  {
    tag: new RegExp(String.raw`,\s*(?:oder|ok|okay|ja|ne|gell|geht\s+das)${TAG_END}`, "iu"),
    // The subject first, or after an adverb and the verb ("Dann schleiche
    // ich"); the verb first asks ("Klettern wir hoch, oder?").
    own: new RegExp(
      String.raw`^(?:(?:ich|wir)\s+(?!(?:kann|können|könnte|könnten|darf|dürfen|frage|fragen)${OWN_WORD})\p{L}|(?:dann|also|jetzt|danach|gut|ok|okay)[,\s]+(?:(?:ich|wir)\s+(?!(?:kann|können|könnte|könnten|darf|dürfen)${OWN_WORD})\p{L}|(?!(?:kann|können|könnte|könnten|darf|dürfen)${OWN_WORD})\p{L}+\s+(?:ich|wir)${OWN_WORD}))`,
      "iu",
    ),
  },
  {
    tag: new RegExp(String.raw`,\s*(?:d['’]accord|non|ça\s+marche)${TAG_END}`, "iu"),
    own: new RegExp(String.raw`^(?:(?:alors|donc|bon|et)[,\s]+)?(?:je\s+|j['’]|on\s+|nous\s+)(?!(?:peux|peut|pouvons|pourrais|pourrait|me\s+demande)${OWN_WORD})\p{L}`, "iu"),
  },
  {
    // Spanish drops the subject: the verb's own ending says who ("Trepo",
    // "Me escabullo", "Trepamos"). "no" counts only behind its "¿": bare, it
    // is the English tag above.
    tag: new RegExp(String.raw`,\s*(?:¿\s*(?:vale|no|verdad)|vale|verdad)${TAG_END}`, "iu"),
    own: new RegExp(
      String.raw`^(?:(?:entonces|pues|bueno)[,\s]+)?(?:(?:yo|nosotros)\s+)?(?:(?:me|nos|lo|la|le|se)\s+)?(?!(?:eso|esto|ello|todo|algo|como|cuando|solo|pero|uno|otro|no|lo|yo|puedo|podemos)${OWN_WORD})\p{L}+(?:o|oy|[aei]mos)${OWN_WORD}`,
      "iu",
    ),
  },
];

// The deed a sentence states before its tag question, or null when it has
// no such tag or what stands before it is not the speaker's own doing.
function taggedDeed(part: string): string | null {
  for (const { tag, own } of TAGGED_DEEDS) {
    const found = tag.exec(part);
    const head = found ? part.slice(0, found.index).replace(/^["'“„«‘¿\s]+/, "") : "";
    if (head && own.test(head)) {
      return head;
    }
  }
  return null;
}

// What each sentence of a line is. Every script reads a question mark (but
// for a deed said with a tag question, taggedDeed); an English table also
// reads who asks, an indirect question, and, when `hearing`, words that only
// listen and the settling in around them.
function sentenceKinds(text: string, english: boolean, hearing: boolean): SentenceKind[] {
  const parts = text
    .split(/(?<=[.!?。！？؟\n])\s*/)
    .map((part) => part.trim())
    .filter((part) => /[\p{L}\p{N}]/u.test(part));
  const kindOf = (part: string): SentenceKind => {
    if (/[?？؟]["'”’)\]]*$/.test(part)) {
      // A deed with a tag question is read as the deed alone.
      const deed = taggedDeed(part);
      return deed === null ? "question" : kindOf(deed);
    }
    // The quote mark a question closed with opens the tag's part.
    const bare = part.replace(/^["'”’“‘)\]\s]+/, "");
    if (!english) {
      if (!hearing) {
        return null;
      }
      // Speech marks are only where the words were said, as below; a
      // Spanish "¡" opens a sentence the way a quote mark does.
      const said = part.replace(/["“”„«»‹›¡]/g, " ").replace(/\s+/g, " ").trim();
      return HEARS_ELSEWHERE.test(said) ? "listen" : HOLDS_OFF_OTHER.test(said) ? "holdoff" : onlyCourtesy(said, COURTESY_OTHER) ? "settle" : null;
    }
    if (ASK_INDIRECT.test(bare)) {
      return "question";
    }
    if (ASK_TAG.test(bare)) {
      return "tag";
    }
    if (!hearing) {
      return null;
    }
    // Speech marks, double or single, are only where the words were said:
    // 'I sit and say, "I'm all ears."' reads as I sit and say, I'm all ears.
    const quoted = part
      .replace(/[’‘]/g, "'")
      .replace(/["“”]/g, " ")
      .replace(/(^|\s)'|'(?=[\s,.!…]|$)/g, "$1 ")
      .replace(/\s+/g, " ")
      .trim();
    if (ONLY_INTERJECTION.test(quoted)) {
      return "settle";
    }
    const plain = quoted.replace(LEADING_INTERJECTION, "");
    const heard = HEARS.exec(plain);
    if (heard) {
      const called = (heard.groups?.called ?? "").split(",").map((word) => word.trim()).filter(Boolean);
      return called.every((word) => CALLED.test(word)) ? "listen" : null;
    }
    if (SETTLES.test(plain)) {
      return HEARING.test(plain) ? "listen" : "settle";
    }
    return HOLDS_OFF.test(plain) ? "holdoff" : onlyCourtesy(plain, COURTESY) ? "settle" : null;
  };
  return parts.map(kindOf);
}

// A line that only asks: every sentence of it ends in a question mark, in
// any script, or at an English table only says who asks. A line of tags
// alone ("I ask.") asks nothing.
export function onlyAsks(text: string, english = true): boolean {
  const kinds = sentenceKinds(text, english, false);
  return kinds.includes("question") && kinds.every((entry) => entry !== null);
}

// A line that only asks or only hears someone out: every sentence asks, says
// who asks, invites the other to go on ("I'm all ears", "Go on"), or settles
// in to listen ("I sit back"), and one of them asks or listens. Issue #896:
// 'I sit and say, "I'm all ears."' got a Persuasion check toward the one
// speaking. The fight-turn reader keeps onlyAsks: a listener in a fight has
// still not said what their turn is.
export function onlyAsksOrListens(text: string, english = true): boolean {
  const kinds = sentenceKinds(text, english, true);
  return kinds.some((entry) => entry === "question" || entry === "listen") && kinds.every((entry) => entry !== null);
}

// A "not" and what it turns down, to the end of its clause or to the next
// subject or joining word: the "don't want to waste Detect Magic here" of "I
// don't want to waste Detect Magic here. I just look around.", and only the
// "can't reach him" of "I can't reach him, so I cast Fire Bolt". DECLINED
// reads a fight verb turned down; this reads a name, whatever the verb.
const TURNED_DOWN =
  /\b(?:don['’]?t|do not|doesn['’]?t|does not|didn['’]?t|won['’]?t|will not|wouldn['’]?t|would not|can['’]?t|cannot|not|never|no|without|instead of|rather than)\b(?:\s+(?!(?:i|you|he|she|it|we|they|when|whenever|if|unless|until|because|let|lets|that|and|but|then|so|instead|while)\b)[\p{L}\p{N}'’-]+)*/giu;

// What of a player's lines can declare a thing by naming it: the lines that
// do more than ask or listen, without what a "not" turns down, in the table's
// language (turned-down-logic.ts for every one but English). Audit 2026-12-06 (B2): the words naming a
// spell or a carried thing counted as asking for it, so "Would Detect Magic
// show anything in here?" and "I don't want to waste Detect Magic here" had
// the server cast it once the narrator told it cast, "What does this healing
// potion do?" drank the potion, and a Say line offering a dagger gave it
// away.
export function declaringWords(lines: readonly string[], language: TableLanguage): string {
  return lines
    .filter((line) => !onlyAsksOrListens(line, language === "english"))
    .map((line) => (language === "english" ? line.replace(TURNED_DOWN, " ") : withoutRefused(line, language)))
    .join("\n");
}

// Whether every one of the character's lines only asks or listens: no Hand
// card, and nothing said beside it. A roll to sway someone is the answer to
// an attempt, and a question or an ear is none (SRD 5.1, Ability Checks:
// the GM calls for one when a character tries something whose outcome is in
// doubt), so the AI answers in character and the player decides whether to
// press. No line at all is not this: the GM may still call for a check the
// scene forces. A question that asks for the check by name (`skill`, the
// check the call would roll) or asks to roll is a request (asksForCheck).
export function onlyAsked(lines: readonly Pick<WordLine, "content" | "card">[], english: boolean, skill?: string): boolean {
  return lines.length > 0 && lines.every((line) => !line.card && onlyAsksOrListens(line.content, english) && !asksForCheck(line.content, skill));
}

// Whether the players' lines since the GM spoke only ask, listen or greet,
// and one of them says they are not going yet: "May we go in? We are not
// going in just yet." (issue 1320, where the report asked for leave to be
// granted "without moving the party"). A Hand card, or any sentence that
// does more, is a choice made; a plain "Can we head to the inn?" says nothing
// of waiting, and moves as before.
export function heldOff(lines: readonly Pick<WordLine, "content" | "card">[], english: boolean): boolean {
  const kinds = lines.map((line) => (line.card ? null : sentenceKinds(line.content, english, true)));
  return kinds.length > 0 && kinds.every((each) => each !== null && each.every((kind) => kind !== null)) && kinds.some((each) => each?.includes("holdoff"));
}

// The answer to a move made while the players said they are not going yet.
export function heldOffRefusal(names: readonly string[]): string {
  const who = names.length ? `${names.join(" and ")}'s ${names.length > 1 ? "players" : "player"}` : "The players";
  return `${who} said they are not going yet, so the party did not move. Answer where the party stands, and do not narrate them arriving: they go when a player says so.`;
}

// What a line holds between double quotation marks, of any script's kind. A
// mark left open runs to the end of the line.
const QUOTED_SPAN = /["“”«»„][^"“”«»„]*["“”«»„]?/g;
// The English words around a spoken line that say only who says it and how:
// 'I mutter under my breath', 'Jason growls back at him'. "I shout as I
// charge" says more, and is not this.
const SPEECH_TAG =
  /^(?:(?:i|he|she|they)|\p{Lu}[\p{L}'’-]*)\s+(?:\p{L}+ly\s+)?(?:say|says|said|reply|replies|replied|answer|answers|answered|shout|shouts|yell|yells|call|calls|whisper|whispers|mutter|mutters|murmur|murmurs|growl|growls|snarl|snarls|hiss|hisses|spit|spits|snap|snaps|laugh|laughs|taunt|taunts)(?:\s+(?:back|out|softly|quietly|coldly|under (?:my|his|her|their) breath))?(?:\s+(?:to|at)\s+(?:him|her|them|it|myself|himself|herself|themselves|(?:the\s+)?[\p{L}'’-]+(?:\s+\d+)?))?[\s,.:!…]*$/iu;
// Spoken words that say what the speaker does now, in the first person: a
// player who writes their action into the Say box ("I attack him!") still
// declared it.
const SPOKEN_ACT = new RegExp(`\\b(?:i|i['’]ll|i will|i['’]m going to|i am going to)\\s+(?:(?:also|then|now|just|quickly)\\s+)?(?:${ACT_VERBS})\\b`, "i");

// Leave asked for one's own deed: "Can I drink it?", "Darf ich die Rolle
// lesen?", "Je peux la boire ?", "¿Puedo usarlo?". At a table that is the
// player doing it once the GM says yes, so it is no bare question about a
// thing. "Should I ...?" weighs and is left out.
const ASKS_LEAVE_TO_USE = new RegExp(
  [
    String.raw`(?<!\p{L})(?:can|could|may|might)\s+(?:i|we)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:kann|darf|könnte|dürfte)\s+ich(?!\p{L})`,
    String.raw`(?<!\p{L})(?:können|dürfen|könnten|dürften)\s+wir(?!\p{L})`,
    String.raw`(?<!\p{L})(?:puis-je|je\s+peux|on\s+peut|pourrais-je|je\s+pourrais)(?!\p{L})`,
    String.raw`(?<!\p{L})(?:puedo|podemos|podr[ií]a)(?!\p{L})`,
  ].join("|"),
  "iu",
);

// Whether what the players wrote only asks about something, so that using
// it up is no answer (a potion drunk for "What does this potion do?", Second
// Wind spent for "Does it come back on a short rest?": 3 of 6 such turns on
// gpt-oss-20b, audit of 2026-12-06, B5). A line that asks leave to do it is
// the player's own choice and spends as before.
export function onlyAskedAbout(lines: readonly Pick<WordLine, "content" | "card">[], english: boolean): boolean {
  return onlyAsked(lines, english) && !lines.some((line) => ASKS_LEAVE_TO_USE.test(line.content));
}

// A line that only looks: "I look at the hole.", "I examine the door closely."
// The verbs name seeing alone: searching, checking or touching can find or
// move something, so they are left out. Any "and"/"then"/comma after the look
// that goes on to another verb makes it more than a look, so the line must
// hold no more than the look and what it looks at. "Look for" and "look
// through" are a search, and "look to buy" is a wish to do it.
const LOOK_LINE =
  /^(?:(?:ok|okay|so|now|then)[,\s]+)?(?:i|we)\s+(?:(?:also|just|carefully|closely|quickly|slowly|first)\s+)?(?:look|peer|peek|glance|gaze|stare|examine|inspect|study|observe|watch)(?:s|ed)?\b(?:(?!\b(?:for|through|and|then|before|after|while|so|but|to(?!\s+(?:see|the|my|our|his|her|its|their|a|an)\b))\b|[,;])[^.!?\n])*[.!]?$/i;

// A look at the thing itself ("I look at the hole."), and not under, behind or
// around something, where a character may find what lies there.
const LOOK_AT = /\b(?:(?:look|peer|peek|glance|gaze|stare)(?:s|ed)?\s+(?:(?:closely|carefully|intently)\s+)?at|examine|inspect|study|observe|watch)/i;

// Counting or checking what one already holds changes nothing ("I count my
// gold.", "We check our purse."): a look at the character's own things, with
// the same limit as LOOK_LINE: nothing after it that goes on to do more.
const COUNT_LINE =
  /^(?:(?:ok|okay|so|now|then)[,\s]+)?(?:i|we)\s+(?:(?:also|just|carefully|quickly|first)\s+)?(?:count|recount|tally|check|inventory|take stock of)(?:s|ed)?\s+(?:(?:my|our|the|all (?:my|our))\s+)?(?:[\p{L}'’-]+\s+)?(?:gold|coins?|money|silver|copper|purses?|pouch(?:es)?|packs?|bags?|backpacks?|satchels?|inventory|supplies|rations|gear|equipment|belongings|wealth|funds)\b(?:(?!\b(?:and|then|before|after|while|so|but)\b|[,;])[^.!?\n])*[.!]?$/iu;

// The same asked as a question ("How much gold do I have?", "What is in my
// pack?").
const COUNT_QUESTION =
  /\bhow (?:much|many)\b[^?]*\b(?:(?:i|we)\s+(?:still\s+)?(?:have|got|hold|carry|own)|(?:have|am|are)\s+(?:i|we)\s+(?:still\s+)?(?:got|left|holding|carrying))\b|\bwhat(?:['’]s| is| do (?:i|we) have) in (?:my|our)\b/i;

// A search of the place where the party stands ("I search the camp."): it
// finds, it does not travel. Any word of going leaves it out.
const SEARCH_LINE =
  /^(?:(?:ok|okay|so|now|then)[,\s]+)?(?:i|we)\s+(?:(?:also|just|carefully|closely|quickly|slowly|first|all)\s+)?(?:search|rummage|ransack|scour|comb|loot|rifle|forage)(?:s|ed)?\b(?:(?!\b(?:and|then|before|after|while|so|but)\b|[,;])[^.!?\n])*[.!]?$/i;
const GOING_WORD = /\b(?:go|goes|going|walk|walks|head|heads|heading|move|moves|moving|enter|enters|leave|leaves|travel|travels|run|runs|ride|rides|follow|follows|climb|climbs|into|toward|towards|onward|ahead|out of|down the|up the)\b/i;

// Whether the players' lines since the GM spoke say nothing of going anywhere:
// every one only looks, counts what it holds or searches where the party
// stands (play test r32: "Ich durchsuche das Lager" had the AI move the
// party). Conservative on purpose, English only; another language is the
// reader's `moves`. A card, or no line, is not this.
export function statesNoGoing(lines: readonly Pick<WordLine, "content" | "card">[]): boolean {
  return (
    lines.length > 0 &&
    lines.every((line) => {
      const text = line.content.trim();
      return !line.card && (LOOK_LINE.test(text) || COUNT_LINE.test(text) || (SEARCH_LINE.test(text) && !GOING_WORD.test(text)));
    })
  );
}

// Whether the players' own words name the place a move_party goes to: "We
// search the forest" from the camp is a trip to the forest, whatever its verb.
// A word the place the party stands in has too says nothing.
export function namesPlace(lines: readonly Pick<WordLine, "content">[], name: string, here: string): boolean {
  const keys = (text: string) => words(text).map(textKey);
  const known = new Set(keys(here));
  const named = keys(name).filter((word, at, all) => (word.length > 3 || at === all.length - 1) && !known.has(word));
  const said = new Set(lines.flatMap((line) => keys(line.content)));
  return named.some((word) => said.has(word));
}

// The answer to a move_party sent while no line says the party goes.
export function movedUnstatedRefusal(): string {
  return "No player line since the GM last spoke says the party goes or arrives anywhere: they only looked, asked or searched where they stand, so the party did not move. Describe what the characters find where they stand, then stop: move only when a player says they go.";
}

// Whether every line since the GM spoke only looks, asks or listens, with no
// Hand card: "Ich schaue mir das Loch an" is seen from what the characters
// see, and the GM describes it without using, giving, taking or moving
// anything. A table in another language is read by the utility model's
// reading (acts false), which player-word.ts passes in.
export function onlyLooks(lines: readonly Pick<WordLine, "content" | "card">[], english: boolean, readLooks = false): boolean {
  if (!lines.length || lines.some((line) => line.card || ASKS_LEAVE_TO_USE.test(line.content))) {
    return false;
  }
  if (!english) {
    return onlyAsked(lines, english) || readLooks;
  }
  return lines.every((line) => LOOK_LINE.test(line.content.trim()) || COUNT_LINE.test(line.content.trim()) || (onlyAsksOrListens(line.content, english) && !asksForCheck(line.content)));
}

// Whether every line only looks at something or counts what the character
// already holds, so it finds nothing. "I look under the bench." may. A question is not this unless it asks for that count: "What
// is the reward?" may be answered with the purse, and "What do we find on
// them?" asks for the loot.
export function onlyLooksOver(lines: readonly Pick<WordLine, "content" | "card">[], english: boolean, readLooks = false): boolean {
  if (!onlyLooks(lines, english, readLooks)) {
    return false;
  }
  return english
    ? lines.every(({ content }) => {
        const text = content.trim();
        return COUNT_LINE.test(text) || COUNT_QUESTION.test(text) || (LOOK_LINE.test(text) && LOOK_AT.test(text));
      })
    : readLooks && !lines.some((line) => /[?？؟]/.test(line.content));
}

// The answer to a state change sent for a line that only looks. `loss`: the
// call takes something from the character, which the world may do to someone
// who only looks (a cutpurse, a tax), so it stands when it is sent again.
export function lookedOnlyRefusal(name: string, loss = false): string {
  if (loss) {
    return `${name}'s player only looked or asked, and nothing in it has ${name} give, pay or use anything, so nothing was changed. Describe what ${name} sees from where they stand, then stop and let the player choose. Only if someone takes it from ${name} against their will (a theft, a seizure), send it again with a reason that says who, and it will stand.`;
  }
  return `${name}'s player only looked or asked, and nothing in it has ${name} take, use, give, climb or move anything, so nothing was changed. Describe what ${name} sees from where they stand, then stop and let the player choose. Do not narrate ${name} doing more.`;
}

// The answer to a hoard or purse rolled for words that only look or count.
export function lookedLootRefusal(): string {
  return "The players only looked at something or counted what they already hold since the GM last spoke, so nothing was found and no coin or loot was paid: counting a purse changes nothing in it. Answer what they see or what they carry, then stop. Treasure is rolled when the players actually take or find it.";
}

// The answer to a spend sent for a question.
export function askedSpendRefusal(name: string): string {
  return `${name}'s player only asked a question, and nothing in it has ${name} use, drink or spend anything, so nothing was used. Answer the question from what ${name} knows (what it does, what it costs, when it comes back), then stop and let the player choose. Do not narrate ${name} using it.`;
}

// A line that is only the character's speech: everything in it stands between
// quotation marks, in any language, or at an English table the rest only says
// who speaks. The Say box sends its line this way (speech.ts spokenLine).
// Speech that names the speaker's own action in the first person is that
// action, declared, and speech that ends the turn ("That's my turn.") is the
// player ending it.
export function onlySpeaks(text: string, english = true): boolean {
  if (!/["“«»„]/.test(text)) {
    return false;
  }
  const outside = text.replace(QUOTED_SPAN, " ").trim();
  if (/[\p{L}\p{N}]/u.test(outside) && !(english && SPEECH_TAG.test(outside))) {
    return false;
  }
  return !(english && (SPOKEN_ACT.test(text) || englishEndsTurn(text)));
}

// The skills social_check rolls: the checks that try to change a mind.
const SWAY_SKILLS = new Set(["persuasion", "deception", "intimidation"]);

// Whether a request_roll's skill is one that sways someone.
export function swaySkill(skill: string | undefined): boolean {
  return SWAY_SKILLS.has(textKey(skill ?? ""));
}

// The refusal of a roll to sway someone the player only asked a question of
// or listened to.
export function askedSwayRefusal(name: string): string {
  return `${name}'s player only asked a question or listened, and that sways no one, so nothing was rolled. Answer in character, as the one spoken to feels about the party, and do not narrate a check. If the player then presses, argues or bargains, that attempt is the roll.`;
}

// The skills and abilities whose check is a deed done to the world: a climb,
// a leap, a sneak, a palmed coin, a calmed horse, a song, a door forced. A
// question asks none of them (issue 1189: "How do we get up there?" had the
// party climb, with a roll for each of them). The checks that read the world
// for an answer (Perception, Investigation, Insight, the lore skills,
// Survival, Medicine) stay open to a question: they are how a GM answers one.
const DEED_SKILLS = new Set(["athletics", "acrobatics", "stealth", "sleight of hand", "animal handling", "performance"]);
const DEED_ABILITIES = new Set(["str", "dex"]);

// Whether a check is a deed: a deed skill, or a bare Strength or Dexterity
// check with no skill.
export function deedCheck(check: { kind?: string; skill?: string; ability?: string }): boolean {
  if (check.kind !== "skill_check" && check.kind !== "ability_check") {
    return false;
  }
  if (check.skill) {
    return DEED_SKILLS.has(textKey(check.skill.replace(/[_-]+/g, " ")));
  }
  return check.kind === "ability_check" && DEED_ABILITIES.has(textKey(check.ability ?? ""));
}

// The refusal of a deed's check (a climb, a sneak) no one at the table chose:
// the character's player, and everyone else since the DM last spoke, only
// asked or listened.
export function askedDeedRefusal(names: readonly string[]): string {
  const who = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "The character");
  return `${who}'s ${names.length > 1 ? "players" : "player"} only asked a question or listened, and a check answers something a character tries, which a question is not, so nothing was rolled. Answer the question from what the characters see and know (what is there, the ways it could be done, how hard each looks), then stop and let the players choose what to try. Do not narrate an attempt, a move or a check for them. If a player then tries it, that attempt is the roll.`;
}

// Whether every line only speaks or only asks: no Hand card and nothing
// done beside the words. The Say box sends its line as speech (speech.ts
// spokenLine), and a line typed whole between quotation marks is the same.
// What such words declare is not read here in any language but English's
// first person (onlySpeaks): the word reader says it (player-word-read.ts),
// and this only finds the lines that are its to read. PR 1264: a question
// said with no question mark, as dictation writes one ("habt ihr ne idee wie
// wir da hoch kommen ich hab nen seil aber ..."), read as no question, and
// the one who asked climbed.
export function onlySpoke(lines: readonly Pick<WordLine, "content" | "card">[], english: boolean, skill?: string): boolean {
  return lines.length > 0 && lines.every((line) => !line.card && (onlySpeaks(line.content, english) || onlyAsksOrListens(line.content, english)) && !asksForCheck(line.content, skill));
}

// The refusal of a deed's check (a climb, a sneak) for characters whose
// players only spoke in character, in words that declare nothing done.
export function spokenDeedRefusal(names: readonly string[]): string {
  const who = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "The character");
  return `${who}'s ${names.length > 1 ? "players" : "player"} only spoke in character, and the words say nothing their character does, so nothing was rolled. A check answers something a character tries. Answer what was said, in the voices of those spoken to and from what the characters see and know, then stop and let the players choose what to try. Do not narrate an attempt, a move or a check for them. If a player then says their character does it, that attempt is the roll.`;
}

export function readPlayerWord(
  said: readonly WordLine[],
  options: {
    // When the running fight began; lines before it were about the scene.
    fightStartedAt: string | null;
    english: boolean;
    // Foes of the fight and spells on the sheet, read as naming an action.
    names: readonly string[];
    // The utility model's reading at a table in another language; null when
    // it was not made or failed.
    read: WordReading | null;
  },
): PlayerWord {
  if (!said.length) {
    return SILENT;
  }
  if (said.some((line) => line.card)) {
    const text = said.filter((line) => !line.card).map((line) => line.content).join("\n");
    const holdQuote = options.english ? englishHold(text) : options.read?.holds ? text.trim().slice(0, 80) : null;
    return { spoke: true, declares: true, holds: holdQuote !== null, holdQuote, why: null };
  }
  // Words spoken in character are no action (issue 1108): the rest of what
  // the player wrote is read as before, and with nothing else written the
  // turn still waits on them. A reading that found an act in another
  // language's words keeps them.
  const lines = options.read?.acts ? said : said.filter((line) => !onlySpeaks(line.content, options.english));
  if (!lines.length) {
    return { spoke: true, declares: false, holds: false, holdQuote: null, why: "spoke" };
  }
  const started = options.fightStartedAt;
  // A line written in the same instant the fight began counts as in it.
  const before = started ? lines.filter((line) => line.createdAt < started) : [];
  const during = started ? lines.filter((line) => line.createdAt >= started) : [...lines];
  const all = lines.map((line) => line.content).join("\n");
  const asking = (line: WordLine) => onlyAsks(line.content, options.english);

  if (options.english) {
    const acts = englishActs(all, options.names);
    const holdQuote = englishHold(all);
    const holds = holdQuote !== null;
    // A question counts only when it asks leave for the action by its verb
    // ("Can I attack it?"): naming the goblin in "Is the goblin still
    // there?" asks nothing of the turn, and neither does weighing an attack
    // ("Should I attack the goblin or go for the wolf?").
    const saidDuring = during.some((line) => !asking(line) || asksToAct(line.content));
    const saidBefore = before.length > 0 && englishActs(before.map((line) => line.content).join("\n"), options.names);
    if (holds && !acts) {
      return { spoke: true, declares: false, holds, holdQuote, why: during.length ? "held" : "before_fight" };
    }
    // Words in the fight that only turn an action down leave the rest of the
    // turn to the player: the move and the bonus action may still follow, so
    // the turn ends only when they say so (issue 761). A question with a "not"
    // in it only asks, and is read as one below.
    const told = during.filter((line) => !asking(line)).map((line) => line.content).join("\n");
    if (englishDeclines(told) && !actsBesideDeclined(all, options.names) && !englishEndsTurn(told)) {
      return { spoke: true, declares: false, holds, holdQuote, why: "declined" };
    }
    if (saidDuring || saidBefore) {
      return { spoke: true, declares: true, holds, holdQuote, why: null };
    }
    return { spoke: true, declares: false, holds, holdQuote, why: during.length ? "asked" : "before_fight" };
  }

  // Another language: the reading decides; without one, a line written in
  // the fight still counts as it always did, and words from before it wait
  // for the player (asking again costs a line, acting for them costs their
  // turn).
  const read = options.read;
  const holdQuote = read?.holds ? all.trim().slice(0, 80) : null;
  const holds = holdQuote !== null;
  if (read) {
    if (holds && !read.acts) {
      return { spoke: true, declares: false, holds, holdQuote, why: during.length ? "held" : "before_fight" };
    }
    // An end said in the fight is the player's word, as in English.
    if (read.acts || (read.ends && during.length)) {
      return { spoke: true, declares: true, holds, holdQuote, why: null };
    }
    const why = !during.length ? "before_fight" : read.declines ? "declined" : "asked";
    return { spoke: true, declares: false, holds, holdQuote, why };
  }
  if (during.some((line) => !asking(line))) {
    return { spoke: true, declares: true, holds: false, holdQuote: null, why: null };
  }
  return { spoke: true, declares: false, holds: false, holdQuote: null, why: during.length ? "asked" : "before_fight" };
}

// The refusal of a turn-spending call the words did not ask for.
export function unaskedRefusal(name: string, word: Pick<PlayerWord, "why">): string {
  const tail = `Nothing was spent. Don't narrate an attempt; wait for them to say what ${name} does, or narrate the moment and stop.`;
  switch (word.why) {
    case "asked":
      return `${name} has not acted: their player only asked a question this turn. Answer it, then wait for them to say what ${name} does. ${tail}`;
    case "before_fight":
      return `${name} has not acted: their player spoke before this fight began and named nothing ${name} does in it. ${tail}`;
    case "held":
      return `${name} has not acted: their player said ${name} stays where they are and named nothing else. Nothing was spent. Ask what ${name} does next or whether they want to end their turn. Keep it open until the player ends it.`;
    case "declined":
      return `${name}'s player only said what ${name} will not do; they did not end the turn. Nothing was spent and the turn stays open. Ask them whether ${name} moves, uses a bonus action, or ends the turn, and wait for their answer.`;
    case "spoke":
      return `${name} has not acted: their player only spoke in character this turn, and talking costs no action. Nothing was spent. Let whoever they spoke to answer in the story, with no attack or other action made for ${name}, then wait for them to say what ${name} does.`;
    default:
      return `${name} has not acted: their player hasn't declared an action this turn. ${tail}`;
  }
}

// Of an action for a hero whose player only handled gear this turn.
export function gearOnlyRefusal(name: string, said: string): string {
  return `${name}'s player only played a card: "${said.slice(0, 120)}" That is all ${name} does until they say more, and any plan from before the fight waits for their word. Nothing was spent. Narrate that and ask what ${name} does next.`;
}

// The refusal of a walk the words held still.
export function heldRefusal(name: string, quote: string | null, tail = " Nothing was spent."): string {
  return `${name}'s player said ${name} stays where they are${quote ? ` ("${quote}")` : ""}, so the server will not walk them.${tail} Resolve only what they asked from where they stand, or ask them.`;
}
