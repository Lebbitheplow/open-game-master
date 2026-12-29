import { textKey } from "../language/text-logic.ts";

// What a section is, by its title: the words adventures use for the parts
// that are not a scene of their own (the background, the hooks, the credits,
// a stat block's lists), in the languages the game speaks. Titles are
// compared folded, so "INTRODUCCIÓN" and "Introduccion" are one word. Pure.

const plain = (text: string) => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

// Latin letters without their accents. A Cyrillic "й" is a letter of its
// own, not an "и" with a mark.
export const withoutAccents = (text: string): string =>
  text
    .normalize("NFKD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC")
    .replace(/\u0131/g, "i");

export const fold = (text: string): string =>
  withoutAccents(textKey(plain(text)))
    .replace(/['\u2019]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

// A word's end in a folded title, in any alphabet (`\b` knows only a to z).
const END = "(?![\\p{L}\\p{N}])";
const starting = (words: string) => new RegExp(`^(?:${words})${END}`, "u");

const OWNER = "(?:(?:the|a|adventure|campaign|story|scenario|module|quest|plot|general|gm|dm|gms|dms|game master|dungeon master|keeper|referee)s? )*";
export const BACKSTORY = new RegExp(
  [
    `^${OWNER}(?:background|back ?story|history|prehistory|origins?)(?: (?:and|of|for|to|story|information|info|notes)\\b.*)?$`,
    "^the story so far\\b|^story so far\\b|^what (?:has |had |really )*(?:happened|came before|has gone before|went before)\\b|^before the (?:adventure|story)\\b",
    `^(?:contexte|historique|arriere plan|tran?sfondo|antecedentes|historia previa|contexto general|hintergrund|hintergrundgeschichte|vorgeschichte|предыстория|история|arka plan|hikayenin gecmisi)${END}`,
    "^(?:背景|前情|故事背景)",
  ].join("|"),
  "u",
);
export const OVERVIEW = new RegExp(
  [
    `^${OWNER}(?:synopsis|summary|overview|premise|primer|introduction|outline|in brief|at a glance)(?: (?:and|of|for|to)\\b.*)?$|^adventure in brief$`,
    `^(?:resume|resumen|sinopsis|synopsis|introduccion|introduction|zusammenfassung|einleitung|uberblick|введение|краткое содержание|обзор|giris|ozet)${END}`,
    "^(?:简介|概述|引言|导言)",
  ].join("|"),
  "u",
);
export const THE_STORY = /^the (?:story|adventure|plot)$/;
// A chapter named for a rumour is still a chapter; a list of them is hooks.
export const HOOKS = new RegExp(
  [
    `\\bhooks?\\b|^(?:getting|involving) the (?:characters|party|players|heroes|pcs)\\b|^character (?:motivations?|involvement)\\b|^rumou?rs?(?: (?:and|table|list|heard|mill)\\b.*)?$`,
    `^(?:accroches?|ganchos?|aufhanger|abenteueraufhanger|зацепки|kancalar)${END}|^(?:冒险钩子|钩子)`,
  ].join("|"),
  "u",
);

const LISTS = "actions|bonus actions|reactions|legendary actions|lair actions|regional effects|mythic actions|traits";
const LISTS_ELSEWHERE =
  "acciones(?: adicionales| bonus| legendarias| de guarida)?|reacciones|rasgos|atributos|actions? bonus|actions? legendaires?|actions? dantre|aptitudes|capacites|aktionen|bonusaktionen|reaktionen|legendare aktionen|eigenschaften|azioni(?: bonus| leggendarie)?|reazioni|tratti|acoes|reacoes|tracos|действия|бонусные действия|реакции|легендарные действия|особенности|eylemler|bonus eylemler|tepkiler|efsanevi eylemler|动作|附赠动作|反应|传奇动作|特性";
// The titles inside a stat block, which are no headings of the book's.
export const STAT_LISTS = new RegExp(`^(?:${LISTS}|${LISTS_ELSEWHERE})$`, "u");

// About the book or how to run it, never a scene of it.
const ABOUT_ENGLISH =
  /^(?:credits?|contents|new monsters?$|using the |license|table of contents|foreword|preface|index|legal|licen[cs]e|copyright|acknowledg|design notes|about the|about this|open game|ogl|appendi|maps?$|handouts?|glossary|how to use|using th|using the rules|running (?:the|this|an?) (?:adventure|game|module|encounter|challenge)|before play|dungeon mastering|preparing|adjusting|scaling|determining|(?:character |party )?advancement|(?:character |dungeon master |dm |player |social )?rewards?(?: and .*)?$|treasure$|magic items?$|gold$|experience|dramatis personae|(?:key |major |important )?(?:npcs|characters|cast)$|monsters?$|creatures?$|bestiary|stat ?blocks?|(?:creature |monster |combat )?statistics|roleplaying|(?:dm |gm )?tips?\b|safety|content warning|materials|the (?:basics|rules|tools|experience)$|welcome to|character (?:sheets?|name|actions|creation)|random (?:encounters?|loot|treasures?)|playtest|special thanks|also available|further (?:adventures|thoughts)|some further thoughts|thank|feedback|contact|bonus content|treas?ure table|(?:dm|gm|dungeon master|game master)s? notes|(?:dm|gm)s? guide|set ?up$|pre ?gen|notice$|disclaimer|change ?log|version \d|get a free|free (?:adventure|preview)|tips for|themes|lore glossary|page$|section$|the d d |adventurers league|session timing|patreon|notes?$|note block|description blocks|sidebar|references?$|example of play|non combat awards|combat awards|renown$|downtime|potions? of |spellcasting services|wandering monsters|next chapter|alternative settings|adventure at a glance)/;
const ABOUT_ELSEWHERE = new RegExp(
  `^(?:creditos|bienvenida|licencia|acerca de|sobre (?:el|la) autor|guia para|sistema de juego|requisitos|diseno de personajes|desarrollo del juego|ejemplo|glosario|referencias|exemple|glossaire|beispiel|glossar|quellen|agradecimientos|indice|contenidos?|personajes(?: pregenerados| predisenados)?$|tesoros?$|recompensas?$|mapas?$|monstruos?$|bestiario|por |a propos|mentions legales|remerciements|sommaire|table des matieres|licence|bienvenue|recompenses?$|tresors?$|cartes?$|monstres?$|personnages?$|bestiaire|impressum|danksagung|inhalt|lizenz|uber (?:das|den|die) |belohnungen$|schatze?$|karten?$|monster$|charaktere$|благодарности|содержание|оглавление|лицензия|карты?$|награды?$|чудовища$|монстры$|icindekiler|tesekkurler|lisans|haritalar?$|oduller?$|canavarlar$)|^(?:目录|致谢|版权|许可|地图$|奖励$|怪物$)`,
  "u",
);
// A site's address, an edition's line.
const IMPRINT = /^(?:https?|www) | (?:com|org|net|blogspot com)$|\b(?:\d+|first|second|third) (?:edition|printing)\b|\brelease \d|\bcopyright\b|^by [\p{L} ]+$|\b(?:role playing|roleplaying) game\b/u;
const isAbout = (title: string): boolean => ABOUT_ENGLISH.test(title) || ABOUT_ELSEWHERE.test(title) || STAT_LISTS.test(title) || IMPRINT.test(title);
export const ABOUT = { test: (title: string): boolean => isAbout(title) || (NUMBERED.test(title) && isAbout(title.replace(NUMBERED, "").trim())) };

// A chapter that lists creatures or people: what stands under it is an
// entry of the list.
export const LISTING = starting(
  "(?:new |key |major |important |notable )?(?:monsters?|creatures?|npcs?|bestiary|stat ?blocks?|dramatis personae|statistics|characters)|(?:pre ?gen[a-z]*|pregenerated) (?:characters|heroes)|treasures?|magic items|items|rewards|handouts|credits|monstruos|bestiario|enemigos|tesoros?|tresors?|schatze|objetos magicos|personajes(?: pregenerados| predisenados)?|monstres|bestiaire|pnj|personnages|monster|kreaturen|nsc|монстры|чудовища|бестиарий|canavarlar",
);

// The people of the adventure, each under a name of their own. Not the
// heroes made ready for the players.
export const PEOPLE = new RegExp(
  `^(?:appendix \\p{L}+ |anexo \\p{L}+ |annexe \\p{N}+ |apendice \\p{N}+ |anhang \\p{L}+ )?(?:(?:the|key|important|major|notable|main|other) )*(?:npcs?|non ?player characters?|dramatis personae|cast(?: of characters)?|important characters|whos who|pnjs?|personnages non joueurs|personajes no jugadores|pnj importantes|nscs?|nichtspielercharaktere|нип|неигровые персонажи|npcler)${END}|^(?:主要人物|npc)`,
  "u",
);

export const OPENING = starting("prologue|starting the adventure|beginning the adventure|the adventure begins|adventure start|opening|part|the beginning|prologo|prolog|пролог");
export const CLOSING = starting("epilogue|conclusion|conclusion and aftermath|ending|endings|finale|the finale|climax|the final confrontation|aftermath|wrapping up|epilogo|epilog|conclusiones|fin|fin de la aventura|abschluss|schluss|эпилог|заключение|финал|sonuc");
export const NUMBERED = /^(?:chapter|part|act|scene|encounter|episode|event|stage|day|mission|kapitel|teil|szene|begegnung|chapitre|partie|acte|rencontre|capitulo|parte|acto|escena|encuentro|глава|часть|акт|сцена|bolum|sahne) (?:\d+|[ivx]+|one|two|three|four|five|six|seven|eight|nine|ten)(?![\p{L}\p{N}])|^第.{1,3}[章幕节]/u;

export const CONTENTS = /^(?:(?:table of )?contents|table des matieres|sommaire|(?:tabla de )?contenidos?|indice|inhalt(?:sverzeichnis)?|icindekiler|содержание|оглавление|目录)$/u;
// The back of the book, whatever is printed in it.
export const APPENDIX = /^(?:appendi|credits?|legal|open game|anhang|annexe|apendice|anexo|приложение|ek \p{L}\b|附录)/u;
