import type { Block } from "./layout-logic.ts";
import { fold, withoutAccents } from "./title-words-logic.ts";

// Stat blocks as printed in other languages, and ones a program flowed into
// a single paragraph, put into the shape statblock-text-logic.ts reads: one
// label to a line, in the SRD's own words. Names and descriptions stay as
// the book has them. Pure.

type Label = "Armor Class" | "Hit Points" | "Speed" | "Saving Throws" | "Skills" | "Damage Vulnerabilities" | "Damage Resistances" | "Damage Immunities" | "Condition Immunities" | "Senses" | "Languages" | "Challenge" | "Proficiency Bonus";

// Each label as the English book prints it, then as others do: Spanish,
// French, German, Italian, Russian, Turkish, Chinese.
const LABELS: Array<[Label, string]> = [
  ["Armor Class", "armou?r class|clase de armadura|classe d['\u2019]\\s?armure|r\u00fcstungsklasse|classe armatura|\u043a\u043b\u0430\u0441\u0441 (?:\u0434\u043e\u0441\u043f\u0435\u0445\u0430|\u0431\u0440\u043e\u043d\u0438)|z\u0131rh s\u0131n\u0131f\u0131|\u62a4\u7532\u7b49\u7ea7"],
  ["Hit Points", "hit points|puntos de (?:golpe|vida)|points de vie|trefferpunkte|punti ferita|\u0445\u0438\u0442\u044b|can puan\u0131|\u751f\u547d\u503c"],
  ["Speed", "speed|velocidad|vitesse|bewegungsrate|velocit\u00e0|\u0441\u043a\u043e\u0440\u043e\u0441\u0442\u044c|h\u0131z|\u901f\u5ea6"],
  ["Saving Throws", "saving throws|tiradas? de salvaci[o\u00f3]n|tiros? de salvaci[o\u00f3]n|jets? de sauvegarde|rettungsw\u00fcrfe|tiri salvezza|\u0441\u043f\u0430\u0441\u0431\u0440\u043e\u0441\u043a\u0438|kurtulma zarlar\u0131|\u8c41\u514d"],
  ["Skills", "skills|habilidades|comp\u00e9tences|fertigkeiten|abilit\u00e0|\u043d\u0430\u0432\u044b\u043a\u0438|beceriler|\u6280\u80fd"],
  ["Damage Vulnerabilities", "damage vulnerabilities|vulnerabilidad(?:es)?(?: al? da\u00f1o| de da\u00f1o)?|vuln\u00e9rabilit\u00e9s?(?: aux d\u00e9g\u00e2ts)?|schadensanf\u00e4lligkeiten|\u0443\u044f\u0437\u0432\u0438\u043c\u043e\u0441\u0442\u0438 \u043a \u0443\u0440\u043e\u043d\u0443"],
  ["Damage Resistances", "damage resistances|resistencias?(?: al? da\u00f1o| de da\u00f1o)?|r\u00e9sistances?(?: aux d\u00e9g\u00e2ts)?|schadensresistenzen|\u0441\u043e\u043f\u0440\u043e\u0442\u0438\u0432\u043b\u0435\u043d\u0438\u0435 \u0443\u0440\u043e\u043d\u0443"],
  ["Damage Immunities", "damage immunities|inmunidad(?:es)? (?:al? |de )da\u00f1o|immunit\u00e9s? (?:aux|contre les) d\u00e9g\u00e2ts|schadensimmunit\u00e4ten|\u0438\u043c\u043c\u0443\u043d\u0438\u0442\u0435\u0442 \u043a \u0443\u0440\u043e\u043d\u0443"],
  ["Condition Immunities", "condition immunities|inmunidad(?:es)? (?:a |de )(?:estados?|condici[o\u00f3]n(?:es)?)|immunit\u00e9s? (?:aux \u00e9tats|contre les \u00e9tats)|zustandsimmunit\u00e4ten|\u0438\u043c\u043c\u0443\u043d\u0438\u0442\u0435\u0442 \u043a \u0441\u043e\u0441\u0442\u043e\u044f\u043d\u0438\u044e"],
  ["Senses", "senses|sentidos|sens|sinne|sensi|\u0447\u0443\u0432\u0441\u0442\u0432\u0430|duyular|\u611f\u5b98"],
  ["Languages", "languages|idiomas|lenguajes|langues|sprachen|linguaggi|\u044f\u0437\u044b\u043a\u0438|diller|\u8bed\u8a00"],
  ["Challenge", "challenge(?: rating)?|valor de desaf[i\u00ed]o|desaf[i\u00ed]o|puissance|facteur de puissance|herausforderungsgrad|sfida|(?:\u043f\u043e\u043a\u0430\u0437\u0430\u0442\u0435\u043b\u044c )?\u043e\u043f\u0430\u0441\u043d\u043e\u0441\u0442(?:\u044c|\u0438)|zorluk(?: derecesi)?|\u6311\u6218\u7b49\u7ea7"],
  ["Proficiency Bonus", "proficiency bonus|bonificador (?:de|por) competencia|bonus de ma\u00eetrise|\u00fcbungsbonus|\u0431\u043e\u043d\u0443\u0441 \u043c\u0430\u0441\u0442\u0435\u0440\u0441\u0442\u0432\u0430"],
];
const ANY = LABELS.map(([, words]) => words).join("|");
// A label at the start of a line, or run into the line before it. One in
// lower case in the middle of a line is prose ("a speed of 30 feet").
const AT_START = new RegExp(`^\\*{0,2}(?:${ANY})(?![\\p{Ll}])`, "iu");
// ("Resistencia a la magia" is a trait, not a line of resistances.)
const INSIDE = new RegExp(`(?:${ANY})(?![\\p{Ll}])(?! (?:de|\u00e0|a|al|to|zur|gegen) )`, "giu");
const labelOf = (words: string): Label | undefined => LABELS.find(([, pattern]) => new RegExp(`^(?:${pattern})$`, "iu").test(words))?.[0];

// The six scores' heads, in the order every edition prints them.
const SCORES = /(?:FUE|FOR|ST\u00c4|STR|FOR|\u0421\u0418\u041b|KUV|\u529b\u91cf)[\s|/]+(?:DES|DEX|GES|\u041b\u041e\u0412|\u00c7EV|\u654f\u6377)[\s|/]+(?:CON|KON|COS|\u0422\u0415\u041b|DAY|\u4f53\u8d28)[\s|/]+(?:INT|\u0418\u041d\u0422|ZEK|\u667a\u529b)[\s|/]+(?:SAB|SAG|WEI|SAG|WIS|\u041c\u0414\u0420|B\u0130L|\u611f\u77e5)[\s|/]+(?:CAR|CHA|\u0425\u0410\u0420|KAR|\u9b45\u529b)/iu;

const SIZES: Array<[string, RegExp]> = [
  ["Tiny", /(?:diminut[oa]|minuscul[eo]|taille TP|winzig\p{L}*|крошечн\p{L}*|minik|超小型)/iu],
  ["Small", /(?:pequen[oa]|petite?|taille P(?!\p{L})|klein\p{L}*|piccol[oa]|маленьк\p{L}*|kucuk|小型)/iu],
  ["Medium", /(?:median[oa]|moyen(?:ne)?|taille M(?!\p{L})|mittelgro\p{L}*|medi[oa]|средн\p{L}*|orta|中型)/iu],
  ["Large", /(?:grande?|taille G(?!\p{L})|gro(?:ss|ß)\p{L}*|больш\p{L}*|buyuk|大型)/iu],
  ["Huge", /(?:enorme|taille TG|tres grande?|riesig\p{L}*|огромн\p{L}*|devasa|巨型)/iu],
  ["Gargantuan", /(?:gargantuesc[oa]|gigantesque|taille Gig|gigantisch\p{L}*|gargantuesk\p{L}*|исполинск\p{L}*|muazzam|超巨型)/iu],
];
const TYPES: Array<[string, RegExp]> = [
  ["humanoid", /humanoid\p{L}*|umanoide|гуманоид\p{L}*|insansi|类人生物/iu],
  ["undead", /no[ -]muert[oa]|muert[oa] viviente|mort[ -]vivant|untot\p{L}*|non[ -]morto|нежить|yasayan olu|不死生物/iu],
  ["beast", /bestia|bete(?!\p{L})|tier(?!\p{L})|зверь|canavar|野兽/iu],
  ["monstrosity", /monstruosidad|creature monstrueuse|monstruosite|monstrositat|mostruosita|монстр\p{L}*|чудовищ\p{L}*|怪兽/iu],
  ["fiend", /infernal|demoni[oa]|diable|fielon|fielon|unhold\p{L}*|immondo|исчадие|iblis|邪魔/iu],
  ["dragon", /dragon|drache|drago(?!\p{L})|дракон|ejderha|龙/iu],
  ["fey", /feeri[co]\p{L}*|hada|fee(?!\p{L})|feenwesen|folletto|фея|peri(?!\p{L})|精类/iu],
  ["elemental", /elemental|elementaire|elementar\p{L}*|elementale|элементаль|元素/iu],
  ["construct", /constructo|automate|creature artificielle|konstrukt|costrutto|конструкт|构装/iu],
  ["giant", /gigante|geant|riese|великан|dev(?!\p{L})|巨人/iu],
  ["plant", /planta|plante|pflanze|pianta|растение|bitki|植物/iu],
  ["ooze", /cieno|limo|vase(?!\p{L})|schlick|melma|слизь|泥怪/iu],
  ["aberration", /aberracion|aberration|aberrazione|аберрация|异怪/iu],
  ["celestial", /celestial|celeste|himmlisch\p{L}*|небожитель|天界/iu],
];
const LAW: Array<[string, RegExp]> = [
  ["unaligned", /sin alineamiento|non aligne|sans alignement|gesinnungslos|без мировоззрения|无阵营/iu],
  ["any alignment", /cualquier alineamiento|tout alignement|n ?importe quel alignement|beliebige gesinnung|любое мировоззрение|任意阵营/iu],
];
const WAYS: Array<[string, RegExp]> = [
  ["lawful", /legal|loyale?|rechtschaffen|законно|законопослушн\p{L}*|守序/iu],
  ["chaotic", /caotic[oa]|chaotique|chaotisch|хаотичн\p{L}*|混乱/iu],
  ["neutral", /neutral|neutre|neutrale|нейтральн\p{L}*|中立/iu],
];
const ENDS: Array<[string, RegExp]> = [
  ["good", /buen[oa]|bon(?:ne)?(?!\p{L})|bueno|gut(?!\p{L})|добр\p{L}*|善良/iu],
  ["evil", /malign[oa]|mal[oa](?!\p{L})|malvad[oa]|mauvaise?|bose|зл\p{L}*|邪恶/iu],
];
const bare = withoutAccents;
const pick = (words: Array<[string, RegExp]>, text: string) => words.find(([, pattern]) => pattern.test(text))?.[0] ?? "";

const ENGLISH_TYPE = /^(?:tiny|small|medium|large|huge|gargantuan)\b/i;

// "Humanoide (trasgoide) Pequeño, neutral maligno" as "Small humanoid
// (trasgoide), neutral evil"; null when it is no such line. What follows on
// the same line comes back as `rest`.
function typeLine(text: string): { line: string; rest: string } | null {
  if (ENGLISH_TYPE.test(text)) return null;
  const head = bare(text).slice(0, 110);
  const kind = pick(TYPES, head.slice(0, 60));
  const size = pick(SIZES, head.slice(0, 70));
  if (!kind || !size) return null;
  const sub = /\(([^)]{2,40})\)/.exec(text.slice(0, 80))?.[1] ?? "";
  const from = sub ? head.indexOf(")") + 1 : 0;
  const told = head.slice(from);
  const whole = pick(LAW, told);
  const alignment = whole || [pick(WAYS, told), pick(ENDS, told)].filter(Boolean).join(" ") || "any alignment";
  const stop = text.search(/\.\s+\p{Lu}/u);
  return { line: `${size} ${kind}${sub ? ` (${sub})` : ""}, ${alignment}`, rest: stop > 0 && stop < 140 ? text.slice(stop + 1).trim() : "" };
}

const LISTS: Array<[string, RegExp]> = [
  ["Legendary Actions", /^(?:acciones legendarias|actions? legendaires?|legendare aktionen|azioni leggendarie|легендарные действия|efsanevi eylemler|传奇动作)$/u],
  ["Bonus Actions", /^(?:acciones (?:adicionales|bonus)|actions? bonus|bonusaktionen|azioni bonus|бонусные действия|bonus eylemler|附赠动作)$/u],
  ["Lair Actions", /^(?:acciones de guarida|actions? dantre)$/u],
  ["Reactions", /^(?:reacciones|reactions?|reaktionen|reazioni|реакции|tepkiler|反应)$/u],
  ["Actions", /^(?:acciones|actions?|aktionen|azioni|действия|eylemler|动作)$/u],
];
const TRAITS = /^(?:rasgos|atributos|traits|aptitudes|capacites|eigenschaften|tratti|особенности|特性)$/u;

const SKILLS: Array<[string, RegExp]> = [
  ["acrobatics", /^(?:acrobacias?|acrobaties|akrobatik|акробатика)$/],
  ["animal_handling", /^(?:trato con animales|dressage|mit tieren umgehen|уход за животными)$/],
  ["arcana", /^(?:arcanos?|conocimiento arcano|arcanes?|arkane kunde|магия)$/],
  ["athletics", /^(?:atletismo|atleticos?|athletisme|athletik|атлетика)$/],
  ["deception", /^(?:engano|supercherie|tromperie|tauschen|обман)$/],
  ["history", /^(?:historia|histoire|geschichte|история)$/],
  ["insight", /^(?:perspicacia|intuition|motiv erkennen|проницательность)$/],
  ["intimidation", /^(?:intimidacion|intimidation|einschuchtern|запугивание)$/],
  ["investigation", /^(?:investigacion|investigation|nachforschungen|расследование|анализ)$/],
  ["medicine", /^(?:medicina|medecine|heilkunde|медицина)$/],
  ["nature", /^(?:naturaleza|nature|naturkunde|природа)$/],
  ["perception", /^(?:percepcion|perception|wahrnehmung|восприятие|внимательность)$/],
  ["performance", /^(?:interpretacion|representation|auftreten|выступление)$/],
  ["persuasion", /^(?:persuasion|uberzeugen|убеждение)$/],
  ["religion", /^(?:religion|религия)$/],
  ["sleight_of_hand", /^(?:juego de manos|escamotage|fingerfertigkeit|ловкость рук)$/],
  ["stealth", /^(?:sigilo|discretion|heimlichkeit|скрытность)$/],
  ["survival", /^(?:supervivencia|survie|uberlebenskunst|выживание)$/],
];
const SAVES: Array<[string, RegExp]> = [
  ["Str", /^(?:fue|for|sta|сил)/],
  ["Dex", /^(?:des|dex|ges|лов)/],
  ["Con", /^(?:con|kon|тел)/],
  ["Int", /^(?:int|инт)/],
  ["Wis", /^(?:sab|sag|wei|wis|мдр|муд)/],
  ["Cha", /^(?:car|cha|хар)/],
];
const WAYS_TO_MOVE: Array<[string, RegExp]> = [
  ["fly", /vol(?:ar|ando|ando|\b)|vuelo|flieg|лет/iu],
  ["swim", /nad(?:ar|ando)|nage|schwimm|плав/iu],
  ["climb", /trep|escal|kletter|лаза/iu],
  ["burrow", /excav|cavar|fouiss|graben|копа/iu],
];

// Feet, in a book that prints metres or its own word for them.
function speedIn(text: string): string {
  return text
    .split(/[,;]/)
    .map((part) => {
      const metres = /(\d+(?:[.,]\d+)?)\s*(?:m|\u043c)(?!\p{L})/u.exec(part);
      const feet = /(\d+)\s*(?:ft|feet|pies|pieds|fu\u00df|\u0444\u0443\u0442\p{L}*|fit|\u5c3a)/iu.exec(part);
      const value = feet ? Number(feet[1]) : metres ? Math.round((Number(metres[1].replace(",", ".")) * 10) / 3 / 5) * 5 : 0;
      if (!value) return part;
      const way = pick(WAYS_TO_MOVE, bare(part));
      return `${way ? `${way} ` : ""}${value} ft.`;
    })
    .join(", ");
}

// "Dagger. Melee Weapon Attack: ...": an entry whose name the book sets in
// the same letters as its words.
const ENTRY = /^(\p{Lu}[^.:!?]{1,50}?(?:\s*\([^)]{1,40}\))?)[.:]\s+(?=\S)/u;
const DOES = /\b(?:attack|hit|saving throw|save|DC|recharge|ataque|impacto|salvaci[o\u00f3]n|attaque|touch[e\u00e9]|sauvegarde|angriff|treffer)\b/i;
function asEntry(text: string, boxed: boolean): string {
  const name = text.startsWith("**") ? null : ENTRY.exec(text);
  if (!name || name[1].replace(/\([^)]*\)/, "").trim().split(/\s+/).length > 5 || (!boxed && !DOES.test(text.slice(0, 260)))) return text;
  return `**${name[1]}.** ${text.slice(name[0].length)}`;
}

const signed = (text: string, words: Array<[string, RegExp]>) =>
  text.replace(/([\p{L}][\p{L} ]*?)\s*([+\u2212-]\s*[\dO]+)/gu, (all, name: string, bonus: string) => {
    const known = pick(words, fold(name));
    return known ? `${known.replace(/_/g, " ")} ${bonus.replace("O", "0")}` : all;
  });

function valueOf(label: Label, rest: string): string {
  // "1 4 (1 0d8)": a font that sets its ones apart, and an "O" for a nought.
  let text = rest.replace(/^[\s:.*]+/, "").trim();
  if (label !== "Languages") text = text.replace(/(\d) (?=\d)/g, "$1").replace(/(?<=\d)[Oo]\b/g, "0").replace(/^[Oo]\s?(?=\()/, "0 ");
  if (label === "Hit Points") text = text.replace(/(\d)\s+[dD]/g, "$1d").replace(/^([^(]*\()([^)]*)/, (_, lead: string, dice: string) => lead + dice.replace(/[wW\u043a]/g, "d"));
  if (label === "Speed") return speedIn(text);
  if (label === "Skills") return signed(text, SKILLS);
  if (label === "Saving Throws") return signed(text, SAVES);
  return text;
}

// One block as the lines a stat block is made of. A block that holds no
// more than one label, in English, is given back as it is.
function linesOf(block: Block): string[] | null {
  const marked = block.text.replace(/-{8,}/g, "\n").trim();
  const text = marked.replace(/\*\*/g, "");
  // A label is printed with a capital; "a speed of 30 feet" is prose.
  const cuts = [...text.matchAll(INSIDE)].filter((found) => /^[\p{Lu}\u4e00-\u9fff]/u.test(found[0]));
  const scores = SCORES.exec(text);
  const typed = typeLine(text);
  const english = !typed && cuts.every((found) => LABELS.some(([label]) => label.toLowerCase() === found[0].toLowerCase()));
  if (cuts.length + (scores ? 1 : 0) < 2 && english) return null;
  if (!cuts.length && !scores && !typed) return null;
  // Two labels in a paragraph that opens on neither are words about them.
  if (!typed && cuts.length < 3 && cuts[0]?.index !== 0 && scores?.index !== 0 && !ENGLISH_TYPE.test(text)) return null;
  const at = [...cuts.map((found) => found.index), ...(scores ? [scores.index] : [])].sort((a, b) => a - b).filter((value, index, all) => value !== all[index - 1]);
  const out: string[] = [];
  const lead = text.slice(0, at[0] ?? text.length).trim();
  if (typed) {
    out.push(typed.line);
    if (typed.rest) out.push(typed.rest);
  } else if (lead) out.push(lead);
  at.forEach((from, index) => {
    const piece = text.slice(from, at[index + 1] ?? text.length).replace(/\s+/g, " ").trim();
    if (scores && from === scores.index) {
      const numbers = piece.slice(scores[0].length).trim();
      out.push(`STR DEX CON INT WIS CHA ${numbers.replace(/(\d) (?=\d+\s*\()/g, "$1").replace(/\(\+(?=[-\u2212])/g, "(").replace(/\((\s*)(\d+)\)/g, "(+$2)").replace(/\b[Oo]\b/g, "0")}`.trim());
      return;
    }
    const words = AT_START.exec(piece)?.[0] ?? "";
    const label = labelOf(words);
    if (!label) return void out.push(piece);
    // "Challenge 2 (450 XP) Multiattack. ..." keeps the trait after it.
    const rest = piece.slice(words.length);
    const after = label === "Challenge" ? /^[\s:.]*[^A-Za-z]{0,12}\([^)]*\)/.exec(rest) : null;
    const tail = after ? rest.slice(after[0].length).trim() : "";
    out.push(`**${label}** ${valueOf(label, after ? after[0] : rest)}`.trim());
    if (tail) out.push(tail);
  });
  return out;
}

// The six scores broken over lines by a narrow box ("FOR DEX CON INT 14
// (+2) ..." and then "SAG CHA ...", or three lines of two or three with
// their numbers under each): on one line again.
const HEADS = ["FUE|FOR|ST\u00c4|STR|\u0421\u0418\u041b", "DES|DEX|GES|\u041b\u041e\u0412", "CON|KON|\u0422\u0415\u041b", "INT|\u0418\u041d\u0422", "SAB|SAG|WEI|WIS|\u041c\u0414\u0420", "CAR|CHA|\u0425\u0410\u0420"].map((words) => new RegExp(`^(?:${words})(?=\\s|$)\\s*`, "iu"));
const SCORE = /\d{1,2}\s*\([+\u2212-]*\s*\d+\s*\)/g;
function joinScores(blocks: Block[]): void {
  const plain = (at: number) => blocks[at]?.text.replace(/\*\*/g, "").trim() ?? "";
  for (let at = 0; at < blocks.length; at += 1) {
    if (!HEADS[0].test(plain(at))) continue;
    const scores: string[] = [];
    const used: number[] = [];
    let rows = 0;
    for (let next = at; next < blocks.length && next <= at + 8 && scores.length < 6; next += 1) {
      let rest = plain(next);
      let heads = 0;
      while (scores.length + heads < 6 && HEADS[scores.length + heads].test(rest)) {
        rest = rest.replace(HEADS[scores.length + heads], "");
        heads += 1;
      }
      if (!heads || (rest && !/^\d/.test(rest))) continue;
      used.push(next);
      rows += 1;
      const found = rest ? rest : plain((next += 1));
      if (!rest) used.push(next);
      const numbers = found.match(SCORE) ?? [];
      if (numbers.length !== heads) break;
      scores.push(...numbers);
    }
    if (scores.length !== 6 || rows < 2) continue;
    blocks[at].text = `STR DEX CON INT WIS CHA ${scores.map((score) => score.replace(/\((\d)/, "(+$1").replace("+-", "-")).join(" ")}`;
    for (const drop of used.slice(1).reverse()) blocks.splice(drop, 1);
  }
}

// The blocks of a section with its stat blocks set as the SRD sets them, and
// which of the book's own blocks each came from.
export function plainStatLines(blocks: Block[]): { blocks: Block[]; from: Map<Block, Block> } {
  const from = new Map<Block, Block>();
  const out: Block[] = [];
  let touched = false;
  // Whether the lines are a stat block's still: from its first label to the
  // next heading, and past the title of its actions.
  let within = false;
  let listing = false;
  const put = (block: Block, source: Block) => {
    out.push(block);
    from.set(block, source);
  };
  for (const block of blocks) {
    const title = block.text.length <= 40 ? fold(block.text) : "";
    const list = title ? pick(LISTS, title) : "";
    if (list) {
      touched = true;
      listing = within;
      put({ ...block, kind: block.kind === "heading" ? "text" : block.kind, level: 0, text: list }, block);
      continue;
    }
    // "Rasgos" stands where the SRD prints nothing: over the traits.
    if (title && TRAITS.test(title)) {
      touched = true;
      continue;
    }
    if (block.kind === "heading" && block.level <= 3) within = listing = false;
    // A rule drawn with hyphens between the parts of the block.
    if (within && /^[-_\s]+$/.test(block.text)) {
      touched = true;
      continue;
    }
    const lines = block.kind === "heading" || block.kind === "table" ? null : linesOf(block);
    if (AT_START.test(block.text)) within = true;
    if (!lines) {
      // "Actions Dagger. Melee Weapon Attack...": the title run into the
      // first of its entries.
      const led = within ? /^\*{0,2}((?:Bonus |Legendary )?(?:Actions|Reactions))\*{0,2} (?=\p{Lu})/u.exec(block.text) : null;
      const rest = led ? block.text.slice(led[0].length) : block.text;
      if (led) {
        listing = true;
        put({ ...block, level: 0, text: led[1] }, block);
      }
      const text = listing && block.kind !== "heading" && block.kind !== "table" ? asEntry(rest, block.kind === "boxed") : rest;
      if (text === block.text) put(block, block);
      else {
        touched = true;
        put({ ...block, text, bold: false }, block);
      }
      continue;
    }
    touched = true;
    within = true;
    listing = false;
    for (const text of lines) put({ ...block, text, bold: false }, block);
  }
  joinScores(out);
  return touched ? { blocks: out, from } : { blocks, from: new Map(blocks.map((block) => [block, block])) };
}
