// A player's own words that end their combat turn, at a table that plays in
// German, French or Spanish: the plain ways a player says it, read beside
// the reader's reading of the same words (player-word-read.ts `ends`, and
// claims.ts readTurnEndInWords's turn_over claim), which serves every
// language. English is claims-logic.ts englishEndsTurn. A miss here costs
// what any other phrasing already pays, the reader's reading alone; the
// pattern is kept because a reader alone read "Ich beende meinen Zug noch
// nicht" as the end and "Dann beende ich meinen Zug" as none (PR 1292's
// German playtest), and a player's turn now ends only on their word.
//
// Read sentence by sentence. A question ends nothing ("Beende ich meinen
// Zug?", "¿Termino mi turno?"); a negation in the phrase's own clause keeps
// the turn ("Ich beende meinen Zug noch nicht", "je ne termine pas mon
// tour"), while one in another clause leaves it ("Ich greife nicht mehr an,
// ich beende meinen Zug", issue 761's turned-down attack); and a condition
// anywhere before it in the sentence makes it a plan, not the end ("Wenn ich
// treffe, beende ich meinen Zug", "Si je touche, je termine mon tour").

// `turn` holds every word a player could end a turn with, the plain phrasings
// above and the looser ones the reader still reads ("Weiter zum Goblin",
// "Au suivant", "Listo, siguiente"). Words with none of them only declare
// what the character does ("Kara greift Kaelen mit dem Holzschwert an."),
// and end nothing: Qwen as the reader read that line as the end of Kara's
// turn and the foes went before she could move (play-test 2026-12-18), as
// the helper model did in English (claims-logic.ts englishOnlyDeclares,
// issue 966). The list errs wide: a word too many only asks the reader.
type TurnWords = { ends: RegExp[]; not: RegExp; condition: RegExp; turn: RegExp };

// Letters by Unicode: \b would take "è" or "ñ" for a gap.
const L = "\\p{L}\\p{N}_";
const at = (body: string) => new RegExp(`(?<![${L}])(?:${body})(?![${L}])`, "giu");
// A phrase that closes a turn only as a sentence of its own ("Ich bin
// fertig", "J'ai fini", "Eso es todo"), as English's "I'm done".
const alone = (body: string) => new RegExp(`(?<![${L}])(?:${body})(?=\\s*(?:[.!;\\n]|$))`, "giu");
const word = (body: string) => new RegExp(`(?<![${L}])(?:${body})(?![${L}])`, "iu");

const WORDS: Partial<Record<string, TurnWords>> = {
  german: {
    ends: [
      at("beend(?:ig)?e(?:\\s+\\p{L}+){0,3}?\\s+(?:meinen|den)\\s+zug"),
      at("(?:meinen|den)\\s+zug(?:\\s+\\p{L}+){0,2}?\\s+(?:beenden|beende|beendet)"),
      at("mein\\s+zug\\s+ist(?:\\s+\\p{L}+){0,2}?\\s+(?:vorbei|beendet|zu\\s+ende|um)"),
      at("zug\\s+(?:beendet|vorbei|ende)"),
      alone("ich\\s+bin\\s+(?:jetzt\\s+|dann\\s+)?fertig(?:\\s+(?:mit\\s+meinem\\s+zug|für\\s+(?:jetzt|diesen\\s+zug|diese\\s+runde)))?"),
      alone("das\\s+(?:war['’]?s|war\\s+es)(?:\\s+(?:für\\s+(?:mich|jetzt|diesen\\s+zug|diese\\s+runde)|von\\s+mir))?"),
    ],
    not: word("nicht|kein|keinen|nie|niemals"),
    condition: word("wenn|falls|sobald|bevor|ob|bis|ohne|sollte"),
    turn: word("z(?:u|ü)g(?:e|es)?|runden?|fertig|vorbei|war['’]?s|wär['’]?s|war\\s+es|alles|reicht|mehr\\s+nicht|pass(?:e|en|t)?|ende|beend\\p{L}*|schluss|nichts\\s+(?:mehr|weiter)|weiter|dran|nächste\\p{L}*|durch|erledigt"),
  },
  french: {
    ends: [
      at("(?:termine|finis|achève|acheve|clos)(?:\\s+\\p{L}+){0,2}?\\s+(?:mon|le)\\s+tour"),
      at("(?:terminer|finir|achever)\\s+(?:mon|le)\\s+tour"),
      at("fin\\s+de\\s+(?:mon|ce)\\s+tour"),
      at("mon\\s+tour\\s+est(?:\\s+\\p{L}+){0,1}?\\s+(?:fini|terminé|termine|achevé)"),
      at("(?:je\\s+)?passe\\s+mon\\s+tour"),
      alone("j['’]ai\\s+(?:\\p{L}+\\s+)?(?:fini|terminé)(?:\\s+(?:mon\\s+tour|pour\\s+ce\\s+tour))?"),
      alone("c['’]est\\s+tout(?:\\s+pour\\s+(?:moi|ce\\s+tour|l['’]instant))?"),
    ],
    not: new RegExp(`(?<![${L}])(?:ne|pas|jamais)(?![${L}])|(?<![${L}])n['’]`, "iu"),
    condition: new RegExp(`(?<![${L}])(?:si|quand|lorsque|dès\\s+que|avant\\s+de|avant\\s+que|sans|jusqu['’]à)(?![${L}])|(?<![${L}])s['’]il`, "iu"),
    turn: word("tours?|fini\\p{L}*|finis|termin\\p{L}*|ach[eè]v\\p{L}*|clos|fin|tout|pass\\p{L}*|rien\\s+(?:d['’]autre|de\\s+plus)|c['’]est\\s+bon|voilà|fait|suivant\\p{L}*|à\\s+toi|a\\s+toi|à\\s+vous|prochain\\p{L}*"),
  },
  spanish: {
    ends: [
      at("(?:termino|acabo|finalizo|cierro)(?:\\s+\\p{L}+){0,2}?\\s+(?:mi|el)\\s+turno"),
      at("(?:terminar|acabar|finalizar)\\s+(?:mi|el)\\s+turno"),
      at("fin\\s+de\\s+mi\\s+turno"),
      at("mi\\s+turno\\s+(?:\\p{L}+\\s+)?(?:termina|terminó|acaba|acabó|terminado|acabado)"),
      at("paso\\s+(?:mi\\s+)?turno"),
      alone("(?:ya\\s+)?(?:he\\s+)?(?:terminado|acabado|terminé|acabé)(?:\\s+(?:mi\\s+turno|por\\s+ahora|este\\s+turno))?"),
      alone("eso\\s+es\\s+todo(?:\\s+por\\s+(?:ahora|este\\s+turno|mi\\s+parte))?"),
    ],
    not: word("no|nunca|jamás|jamas"),
    condition: word("si|cuando|antes\\s+de|antes\\s+que|sin|hasta|en\\s+cuanto|mientras"),
    turn: word("turnos?|termin\\p{L}*|acab\\p{L}*|finaliz\\p{L}*|cierro|fin|todo|paso|pas[aoé]\\p{L}*|nada|ya\\s+est[aá]|hecho|siguiente|listo|lista|te\\s+toca|os\\s+toca|pr[oó]xim\\p{L}*"),
  },
};

// A player may write English at any table ("then I end my turn" at a French
// one): its words of a turn's end leave the line to the reader too, as
// claims-logic.ts ENGLISH_TURN_WORDS.
const ENGLISH_TURN = word("turn|done|finish(?:ed|es)?|over|pass(?:es|ing)?|end(?:s|ed|ing)?|nothing\\s+(?:else|more)|that['’]?s\\s+(?:it|all)|next");

const SENTENCE_END = /[.!?\n]/g;
const CLAUSE_MARK = /[,;:]/;

// True when the words end the turn now, false when they name its end only to
// keep it open, ask about it or plan it, or hold no word of a turn's end at
// all, and null when they end it some other way or the language has no list
// (the reader decides).
export function turnEndInWords(text: string, language: string): boolean | null {
  const words = WORDS[language];
  if (!words) {
    return null;
  }
  let named = false;
  for (const pattern of words.ends) {
    for (const match of text.matchAll(pattern)) {
      named = true;
      const start = match.index ?? 0;
      const end = start + match[0].length;
      const sentenceStart = Math.max(0, ...[...text.slice(0, start).matchAll(SENTENCE_END)].map((mark) => (mark.index ?? 0) + 1));
      const rest = text.slice(end);
      const stop = rest.search(/[.!?\n]/);
      const closing = stop < 0 ? "" : rest[stop];
      const before = text.slice(sentenceStart, start);
      // "¿" opens a Spanish question; "?" closes one in every language.
      const asks = closing === "?" || before.includes("¿");
      const clauseStart = Math.max(...[...before].map((char, index) => (CLAUSE_MARK.test(char) ? index + 1 : 0)), 0);
      const after = stop < 0 ? rest : rest.slice(0, stop);
      const clauseEnd = after.search(CLAUSE_MARK);
      const clause = `${before.slice(clauseStart)} ${clauseEnd < 0 ? after : after.slice(0, clauseEnd)}`;
      if (!asks && !words.not.test(clause) && !words.condition.test(before)) {
        return true;
      }
    }
  }
  return named || !(words.turn.test(text) || ENGLISH_TURN.test(text)) ? false : null;
}

// Whether the words end the turn and say nothing else ("I end my turn.",
// "Ok, dann beende ich meinen Zug."): there is no deed in them to rule on, so
// the server ends the turn itself. `english` is claims-logic.ts
// ENGLISH_ENDS_TURN, read at every table as above. False for a phrasing or a
// language the lists do not hold: that one goes to the GM's tools.
const BESIDE_AN_END = word("i|i['’]ll|will|ok|okay|okey|well|so|then|and|now|just|alright|please|ich|ja|nun|gut|dann|und|jetzt|also|damit|bitte|je|j['’]ai|bon|puis|et|alors|maintenant|donc|yo|pues|bueno|entonces|y|ahora|vale|ya");
export function onlyEndsTurn(text: string, language: string, english: RegExp): boolean {
  const left = [english, ...(WORDS[language]?.ends ?? [])].reduce((rest, pattern) => rest.replace(pattern, " "), text);
  return left !== text && (left.match(/[\p{L}\p{N}'’]+/gu) ?? []).every((entry) => BESIDE_AN_END.test(entry));
}

// The send-back for a fight turn its player declared and ended in words that
// the reply told with no call (turn.ts): the move, the attack and the end
// are the engine's, and only a call makes them.
export function declaredTurnPrompt(name: string): string {
  return `[System] ${name}'s player declared what ${name} does and said the turn ends, but your reply called no tool, so nothing happened: no move, no attack, and it is still ${name}'s turn. Resolve with the tools now only what the player declared, in their order, then call end_turn for ${name}. Tell nothing the tools did not do.`;
}
