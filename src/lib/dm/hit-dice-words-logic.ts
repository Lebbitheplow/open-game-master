// How many hit dice a player's own words spend, inside the short rest just
// taken: "Einen Trefferwürfel.", "I spend 2 hit dice", "je dépense deux dés
// de vie", "gasto un dado de golpe". The count is the player's (SRD 5.1,
// Short Rest), and the GM is told to pass it on with take_rest; Qwen asked
// "Wie viele Trefferwürfel?", read "Einen Trefferwürfel." and spent nothing
// (play-test 2026-12-18), so the engine spends what the words name when the
// turn did not (rest-tools.ts spendHitDiceInWords). Null when the words name
// no count of hit dice, refuse them ("keine Trefferwürfel") or ask about them.
//
// Dice are spent on these words alone, so they are read for a spend and for
// nothing else. The first reader took any count beside the die's name: "I
// have two hit dice left" spent two, "I already spent two hit dice" two more,
// and one player's "Kara should spend two hit dice" spent the speaker's. A
// count is a spend only where its own clause says so: a word of spending
// beside it ("I spend", "gibt ... aus", "je dépense", "gasto"), or the count
// standing as the answer by itself ("Two hit dice, please."). It is none
// where that clause says the dice are had, left or already spent, or only
// weighs it ("have", "übrig", "il me reste", "ya gasté", "should", "or"),
// nor in a sentence that names another of the party. Words between the count
// and the die are the few that belong there ("two of my hit dice", "einen
// weiteren Trefferwürfel"): "a few hit dice" and "ein paar Trefferwürfel"
// name no count. A miss leaves the spend to the GM or the player's sheet, as
// before the reader.
//
// English, German, French and Spanish, as the other readers of a player's
// words are (turn-end-words-logic.ts, item-claims-logic.ts NUMBER_WORDS),
// with English read at every table.

import { containsPhrase } from "../language/text-logic.ts";

const L = "\\p{L}\\p{N}_";
const at = (body: string) => new RegExp(`(?<![${L}])(?:${body})(?![${L}])`, "iu");

type Words = {
  // Index + 1 is the count.
  numbers: readonly string[];
  // The die's own name, as the SRD's translations and the sheet call it, and
  // the two letters a table shortens it to ("2 HD", "2 TW").
  noun: string;
  short: string;
  // What may stand between the count and the die.
  between: string;
  // Words of spending, and of wanting to.
  spends: RegExp;
  // The dice had, left over or spent before, and a spend only weighed.
  keeps: RegExp;
  // What a count said alone may come with ("Just two, please.").
  filler: RegExp;
};

const WORDS: Record<string, Words> = {
  english: {
    numbers: ["a|an|one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"],
    noun: "hit\\s+di(?:c)?e",
    short: "hd",
    between: "of|my|her|his|their|our|the|more|single|whole|own",
    spends: at("spend|spends|spending|use|uses|using|roll|rolls|rolling|take|takes|taking|burn|burns|burning|expend|expends|expending|want|wants|like"),
    keeps: at("have|has|had|having|got|left|remaining|remain|remains|already|spent|used|rolled|took|burned|burnt|expended|should|could|can|might|maybe|perhaps|if|whether|or"),
    filler: at("just|only|please|thanks|ok|okay|then|yes|yeah|sure"),
  },
  german: {
    numbers: ["ein|eine|einen|einem|einer|eins", "zwei", "drei", "vier", "fünf|fuenf", "sechs", "sieben", "acht", "neun", "zehn"],
    noun: "trefferw(?:ü|ue)rfel\\p{L}*",
    short: "tw",
    between: "meiner|meine|meinen|ihrer|ihre|ihren|seiner|seine|seinen|der|von|weitere|weiteren|weiteres|einzigen|einzelnen",
    spends: at("gebe|gibt|geben|ausgeben|auszugeben|nutze|nutzt|nutzen|benutze|benutzt|benutzen|verwende|verwendet|verwenden|verbrauche|verbraucht|verbrauchen|würfle|würfelt|würfeln|werfe|wirft|werfen|nehme|nimmt|nehmen|setze|setzt|einsetzen|einzusetzen|möchte|möchten|will"),
    keeps: at("habe|hab|hat|haben|hast|hatte|hatten|übrig|verbleibend\\p{L}*|ausgegeben|sollte|sollten|solltest|könnte|könnten|kann|vielleicht|falls|wenn|ob|oder"),
    filler: at("nur|bitte|danke|ok|okay|dann|also|ja|genau|gut"),
  },
  french: {
    numbers: ["un|une", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix"],
    noun: "d[ée]s?\\s+de\\s+vie",
    short: "dv",
    between: "de|mes|ses|des|seul|seule|autre|autres|plus",
    spends: at("dépense|dépenses|dépenser|dépensons|depense|depenses|depenser|utilise|utilises|utiliser|utilisons|lance|lances|lancer|prends|prend|prendre|jette|jettes|jeter|consomme|consommer|voudrais|veux|veut"),
    keeps: at("ai|as|a|avons|avez|ont|avais|avait|reste|restent|restant|restants|dépensé|dépensés|utilisé|utilisés|lancé|lancés|devrais|devrait|pourrais|pourrait|peux|peut|si|ou"),
    filler: at("juste|seulement|merci|ok|alors|oui|bon"),
  },
  spanish: {
    numbers: ["un|uno|una", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez"],
    noun: "dados?\\s+de\\s+golpe",
    short: "dg",
    between: "de|mis|sus|los|solo|sólo|más|mas|otro|otros",
    spends: at("gasto|gasta|gastar|gastamos|uso|usa|usar|usamos|utilizo|utiliza|utilizar|tiro|tira|tirar|lanzo|lanza|lanzar|consumo|consume|consumir|empleo|emplea|quiero|quiere|quisiera"),
    keeps: at("tengo|tiene|tienes|tenemos|tienen|quedan|queda|restan|restantes|he|ha|has|hemos|han|gasté|gastó|gastado|gastados|usé|usó|usado|usados|debería|deberías|podría|puedo|puede|quizá|quizás|si|o"),
    filler: at("solo|sólo|gracias|ok|vale|entonces|sí|bueno|pues"),
  },
};

// Words that say no die at all, or not yet, before the count.
const REFUSE = at("no|none|not|never|zero|without|\\p{L}+n['’]t|dont|wont|cant|kein|keine|keinen|keiner|nicht|nie|niemals|ohne|aucun|aucune|pas|jamais|sans|ningún|ninguno|ninguna|ningun|nunca|sin");

const SENTENCE_END = /[.!?\n]/;
const CLAUSE_MARK = /[,;:()\u2013\u2014]/;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The count a matched word is: its digits, or its place in the list.
function amountOf(said: string, numbers: readonly string[]): number {
  const amount = /^\d+$/.test(said) ? Number(said) : numbers.findIndex((words) => at(words).test(said)) + 1;
  return amount >= 1 && amount <= 20 ? amount : 0;
}

export function hitDiceInWords(
  text: string,
  language: string,
  options: {
    // The first names of the rest of the party: a sentence that names one is
    // about their dice, not the speaker's.
    others?: readonly string[];
    // The GM's last words asked about hit dice: a count said alone answers
    // them ("Wie viele Trefferwürfel gibt Kara aus?" "Zwei.").
    asked?: boolean;
  } = {},
): number | null {
  const languages = [language, "english"].filter((name, index, all) => WORDS[name] && all.indexOf(name) === index);
  const others = (options.others ?? []).filter((name) => name.trim()).map((name) => at(escape(name.trim())));
  for (const name of languages) {
    const words = WORDS[name];
    const count = `\\d{1,2}|${words.numbers.join("|")}`;
    const pattern = new RegExp(
      `(?<![${L}])(${count})(?![${L}])(?:\\s+(?:${words.between})(?![${L}]))*\\s+(?:${words.noun}|${words.short})(?![${L}])|(?<![${L}])(\\d{1,2})(?:${words.short})(?![${L}])`,
      "giu",
    );
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      const sentenceStart = Math.max(0, ...[...text.slice(0, start).matchAll(/[.!?\n]/g)].map((mark) => (mark.index ?? 0) + 1));
      const stop = text.slice(end).search(SENTENCE_END);
      const sentenceEnd = stop < 0 ? text.length : end + stop;
      const before = text.slice(sentenceStart, start);
      const after = text.slice(end, sentenceEnd);
      const sentence = text.slice(sentenceStart, sentenceEnd);
      // "¿" opens a Spanish question; "?" closes one in every language.
      if ((stop >= 0 && text[sentenceEnd] === "?") || before.includes("¿") || REFUSE.test(before) || others.some((other) => other.test(sentence))) {
        continue;
      }
      // The count's own clause: what stands between the marks around it.
      const lead = before.slice(Math.max(...[...before].map((char, index) => (CLAUSE_MARK.test(char) ? index + 1 : 0)), 0));
      const cut = after.search(CLAUSE_MARK);
      const tail = cut < 0 ? after : after.slice(0, cut);
      const clause = `${lead} ${tail}`;
      if (words.keeps.test(clause) || REFUSE.test(tail)) {
        continue;
      }
      // Said as the answer by itself: at most one word leads up to it
      // ("Then two hit dice.", "Kara zwei Trefferwürfel").
      const alone = (lead.match(/[\p{L}\p{N}]+/gu) ?? []).length <= 1;
      if (!alone && !words.spends.test(clause)) {
        continue;
      }
      const amount = amountOf((match[1] ?? match[2]).toLowerCase(), words.numbers);
      if (amount) {
        return amount;
      }
    }
  }
  if (!options.asked) {
    return null;
  }
  // A count said alone, in answer to the GM's question about hit dice: one
  // sentence that holds a number and at most a courtesy.
  for (const found of text.matchAll(/[^.!?\n]+[.!?]*/g)) {
    const sentence = found[0];
    if (sentence.includes("?") || sentence.includes("¿")) {
      continue;
    }
    for (const name of languages) {
      const words = WORDS[name];
      const said = (sentence.match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => !words.filler.test(word));
      // English's "a" and "an" count a die only before its name.
      const amount = said.length === 1 && !/^an?$/i.test(said[0]) ? amountOf(said[0].toLowerCase(), words.numbers) : 0;
      if (amount) {
        return amount;
      }
    }
  }
  return null;
}

// Whether the GM's words ask about hit dice: a question that holds the die's
// name, in the table's language or English.
export function asksAboutHitDice(text: string, language: string): boolean {
  const nouns = [language, "english"].flatMap((name) => (WORDS[name] ? [WORDS[name].noun] : []));
  const named = at(nouns.join("|"));
  return (text.match(/[^.!?\n]+[.!?]*/g) ?? []).some((sentence) => (sentence.includes("?") || sentence.includes("¿")) && named.test(sentence));
}

// "Ilvane studies her spellbook to recover a slot", or the feature by its
// name: a player using their once-a-day recovery on this rest. Said to be
// kept for later, it is kept.
const RECOVERS_SLOTS = /\b(?:recover|regain|restore|get|win|bring|take)(?:s|ing)?\b[^.!?\n]{0,40}\b(?:spell )?slots?\b/i;
const KEEPS_IT = /\b(?:saves?|saving|keeps?|keeping|holds?|holding|skips?|not|no|without|later|don.?t|doesn.?t|won.?t)\b/i;

// A question ("Can I use Arcane Recovery now?") is one for the storyteller
// to answer, and the answer is theirs to say yes to.
export function asksForRecovery(words: string, feature: string): boolean {
  return (words.match(/[^.!?\n]+[.!?]?/g) ?? []).some((sentence) => !sentence.endsWith("?") && (containsPhrase(sentence, feature) || RECOVERS_SLOTS.test(sentence)) && !KEEPS_IT.test(sentence));
}
