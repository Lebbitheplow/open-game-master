// Three things a sentence can say that change what it proves, in every table
// language: that a thing is not there, that somebody struck a foe down, and
// that a hero holds an action back until something happens. Words, not
// grammar: each reader says what it does with a hit, and where a language's
// list misses a wording the reader falls back to what it did without the list.
// Pure.

import { stems } from "../language/language.ts";
import { containsPhrase, words } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";

// "The search comes up empty. The orders are not there" closed the step of
// finding them (full campaign of 2027-01-01).
const ABSENT: Record<TableLanguage, readonly string[]> = {
  english: ["not there", "not here", "aren't there", "isn't there", "aren't here", "isn't here", "wasn't there", "weren't there", "come up empty", "comes up empty", "came up empty", "turn up nothing", "turns up nothing", "turned up nothing", "is missing", "are missing", "was missing", "were missing", "no sign of", "no trace of", "nowhere to be found", "nowhere to be seen", "find nothing", "finds nothing", "found nothing", "find no", "finds no", "found no", "is gone", "are gone", "empty-handed"],
  danish: ["ikke der", "ikke her", "forgæves", "mangler", "manglede", "ingen spor af", "intet spor af", "finder intet", "finder ingenting", "fandt intet", "fandt ingenting", "er væk", "var væk", "tomhændet", "ingen steder"],
  dutch: ["niet daar", "niet hier", "er niet", "levert niets op", "leverde niets op", "ontbreekt", "ontbreken", "ontbrak", "ontbraken", "geen spoor van", "nergens te vinden", "nergens te bekennen", "vindt niets", "vinden niets", "vond niets", "vonden niets", "is weg", "zijn weg", "met lege handen"],
  finnish: ["ei ole siellä", "ei ole täällä", "eivät ole siellä", "eivät ole täällä", "puuttuu", "puuttuvat", "puuttui", "ei löydy", "ei löytynyt", "ei löydä mitään", "ei jälkeäkään", "on poissa", "ovat poissa", "tyhjin käsin"],
  french: ["n'est pas là", "ne sont pas là", "n'y est pas", "n'y sont pas", "manque", "manquent", "manquait", "manquaient", "aucune trace", "introuvable", "introuvables", "ne trouve rien", "ne trouvent rien", "ne trouvez rien", "ne donne rien", "a disparu", "ont disparu", "bredouille", "les mains vides"],
  german: ["nicht da", "nicht dort", "nicht hier", "fehlt", "fehlen", "fehlte", "fehlten", "keine spur", "nirgends", "nirgendwo", "findet nichts", "finden nichts", "findet ihr nichts", "fand nichts", "fanden nichts", "ist weg", "sind weg", "ergibt nichts", "bleibt erfolglos", "mit leeren händen", "verschwunden"],
  hungarian: ["nincs ott", "nincs itt", "nincsenek ott", "nincsenek itt", "hiányzik", "hiányoznak", "hiányzott", "nyoma sincs", "nem találtok semmit", "nem talál semmit", "nem találnak semmit", "eltűnt", "eltűntek", "üres kézzel", "sehol"],
  indonesian: ["tidak ada di sana", "tidak ada di sini", "tidak ditemukan", "tidak menemukan apa-apa", "tidak menemukan apa pun", "hilang", "tanpa jejak", "tidak ada jejak", "tangan kosong", "sudah tidak ada"],
  irish: ["níl sé ann", "níl sí ann", "níl siad ann", "níl sé anseo", "níl siad anseo", "ar iarraidh", "gan tásc", "ní bhfaigheann", "ní bhfuair", "imithe", "folamh"],
  italian: ["non c'è", "non ci sono", "non è lì", "non sono lì", "manca", "mancano", "mancava", "mancavano", "nessuna traccia", "introvabile", "introvabili", "non trova nulla", "non trova niente", "non trovano nulla", "non trovate nulla", "non trovate niente", "è sparito", "è sparita", "sono spariti", "sono sparite", "a mani vuote"],
  norwegian: ["ikke der", "ikke her", "mangler", "manglet", "ingen spor av", "ikke noe spor av", "finner ingenting", "finner intet", "fant ingenting", "er borte", "var borte", "tomhendt", "ingen steder"],
  portuguese: ["não está lá", "não está aqui", "não estão lá", "não estão aqui", "falta", "faltam", "faltava", "faltavam", "nenhum sinal", "nem sinal", "nenhum vestígio", "não encontra nada", "não encontram nada", "não encontrou nada", "desapareceu", "desapareceram", "sumiu", "sumiram", "de mãos vazias"],
  russian: ["там нет", "здесь нет", "нет на месте", "не хватает", "отсутствует", "отсутствуют", "пропал", "пропала", "пропало", "пропали", "ни следа", "нигде", "ничего не находит", "ничего не находят", "ничего не находите", "ничего не нашел", "ничего не нашёл", "ничего не нашли", "исчез", "исчезла", "исчезли", "с пустыми руками"],
  spanish: ["no está allí", "no está ahí", "no está aquí", "no están allí", "no están ahí", "no están aquí", "falta", "faltan", "faltaba", "faltaban", "ni rastro", "ningún rastro", "no encuentra nada", "no encuentran nada", "no encontráis nada", "no encontró nada", "ha desaparecido", "han desaparecido", "con las manos vacías"],
  swedish: ["inte där", "inte här", "saknas", "saknades", "inga spår av", "inget spår av", "hittar ingenting", "hittar inget", "hittade ingenting", "hittade inget", "är borta", "var borta", "tomhänt", "ingenstans"],
  turkish: ["orada değil", "burada değil", "eksik", "kayıp", "iz yok", "izi yok", "hiçbir şey bulamıyor", "hiçbir şey bulamadı", "hiçbir yerde", "ortada yok", "gitmiş", "eli boş"],
};

// The verbs of a killing blow, read as stems, and the phrasal ones as they
// stand. No noun for a death is among them ("the kill", "her death"): those
// name no one's blow.
const FELLED: Record<TableLanguage, readonly string[]> = {
  english: ["kills", "killed", "killing", "slays", "slew", "slain", "slaying", "slaughtered", "felled", "beheaded", "decapitated", "finished off", "cut down", "cuts down", "struck down", "strikes down", "took down", "takes down", "took out", "takes out", "brought down", "brings down", "shot dead", "dispatched", "ended the life of"],
  danish: ["dræber", "dræbte", "dræbt", "fælder", "fældede", "nedlagde", "slog ihjel", "slår ihjel"],
  dutch: ["doodt", "doodde", "gedood", "doden", "velt", "velde", "geveld", "versloeg", "verslaat", "vermoordde", "vermoordt"],
  finnish: ["tappaa", "tappoi", "tappanut", "tapettu", "surmaa", "surmasi", "surmannut", "kaatoi"],
  french: ["tue", "tua", "tué", "tuée", "tuer", "abat", "abattit", "abattu", "abattue", "abattre", "terrassa", "terrassé", "occit", "acheva", "achevé"],
  german: ["tötet", "tötete", "getötet", "töten", "erschlägt", "erschlug", "erschlagen", "erschießt", "erschoss", "erschossen", "erlegt", "erlegte", "streckte nieder", "niedergestreckt", "fällte", "gefällt"],
  hungarian: ["megöli", "megölte", "megölt", "megöl", "leteríti", "leterítette", "végzett vele"],
  indonesian: ["membunuh", "dibunuh", "menewaskan", "menghabisi", "merobohkan"],
  irish: ["maraíonn", "mharaigh", "marú", "maraithe"],
  italian: ["uccide", "uccise", "ucciso", "uccisa", "uccidere", "abbatte", "abbatté", "abbattuto", "abbattuta", "finì"],
  norwegian: ["dreper", "drepte", "drept", "feller", "felte", "felt", "slo ihjel", "slår ihjel"],
  portuguese: ["mata", "matou", "matar", "morto por", "morta por", "abate", "abateu", "abatido", "abatida"],
  russian: ["убивает", "убил", "убила", "убит", "убита", "убили", "убить", "сразил", "сразила", "сражён", "сражен", "прикончил", "прикончила"],
  spanish: ["mata", "mató", "matado", "matar", "muerto por", "muerta por", "abate", "abatió", "abatido", "abatida"],
  swedish: ["dödar", "dödade", "dödad", "dräper", "dräpte", "fäller", "fällde", "slog ihjäl", "slår ihjäl"],
  turkish: ["öldürür", "öldürdü", "öldürüyor", "öldürmüş", "öldüren", "yere serdi"],
};

// What a player writes when a hero lies in wait or holds something back.
const HELD_BACK: Record<TableLanguage, readonly string[]> = {
  english: ["readied", "i ready", "at the ready", "hold my action", "holding my action", "lie in wait", "lying in wait", "ambush", "wait for them", "waiting for them", "first one through", "when it opens", "ready for"],
  danish: ["holder mig klar", "ligger på lur", "på lur", "baghold", "venter på at"],
  dutch: ["houd me klaar", "sta klaar", "op de loer", "hinderlaag", "wacht tot"],
  finnish: ["valmiina", "väijyksissä", "väijytys", "odotan että"],
  french: ["me tiens prêt", "me tiens prête", "prêt à", "prête à", "à l'affût", "embuscade", "j'attends que"],
  german: ["halte mich bereit", "bereit für", "bereithalten", "halte bereit", "auf der lauer", "hinterhalt", "warte bis", "warte darauf"],
  hungarian: ["készenlétben", "lesben", "lesben állok", "rajtaütés", "várok amíg", "megvárom"],
  indonesian: ["bersiap untuk", "siap untuk", "mengintai", "penyergapan", "menunggu sampai"],
  irish: ["réidh le", "i luíochán", "luíochán", "ag fanacht le"],
  italian: ["mi tengo pronto", "mi tengo pronta", "pronto a", "pronta a", "in agguato", "imboscata", "aspetto che"],
  norwegian: ["holder meg klar", "ligger på lur", "på lur", "bakhold", "venter på at", "venter til"],
  portuguese: ["fico pronto", "fico pronta", "pronto para", "pronta para", "de tocaia", "emboscada", "espero que", "espero até"],
  russian: ["наготове", "в засаде", "засада", "засаду", "жду пока", "жду, пока", "готовлю действие"],
  spanish: ["me preparo para", "listo para", "lista para", "al acecho", "emboscada", "espero a que", "espero hasta"],
  swedish: ["håller mig redo", "redo att", "på lur", "bakhåll", "väntar tills", "väntar på att"],
  turkish: ["hazır bekliyorum", "hazırda", "pusuda", "pusu", "bekliyorum"],
};

// What stands before the one who struck, where a blow is told from the side
// of the one it fell on: "killed by the agent". One list for all the
// languages that do it with a word of its own.
const STRUCK_BY = new Set(["by", "af", "av", "door", "par", "von", "vom", "durch", "oleh", "ag", "da", "dal", "dalla", "por", "pelo", "pela"]);
export const isStruckBy = (word: string): boolean => STRUCK_BY.has(word);

// An apostrophe is written two ways.
const plain = (text: string) => text.replace(/[\u2018\u2019]/g, "'");
const says = (text: string, phrases: readonly string[]) => phrases.some((phrase) => containsPhrase(plain(text), phrase));

export const saysAbsent = (sentence: string, language: TableLanguage): boolean => says(sentence, ABSENT[language]);
export const holdsBack = (post: string, language: TableLanguage): boolean => says(post, HELD_BACK[language]);

const fellingStems = new Map<TableLanguage, ReadonlySet<string>>();
export function saysFelled(sentence: string, language: TableLanguage): boolean {
  let single = fellingStems.get(language);
  if (!single) {
    single = new Set(FELLED[language].filter((word) => words(word).length === 1).flatMap((word) => stems(word, language)));
    fellingStems.set(language, single);
  }
  const verbs = single;
  return stems(sentence, language).some((stem) => verbs.has(stem)) || says(sentence, FELLED[language].filter((phrase) => words(phrase).length > 1));
}
