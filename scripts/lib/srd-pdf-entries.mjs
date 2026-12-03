// Pairing a translated print's entries (spells, magic items, stat blocks)
// with the English book's pages, for scripts/import-srd-rulebook-es.mjs and
// scripts/import-srd-rulebook-de.mjs.
//
// The prints sort their entries by their own alphabets, so a translated entry
// is not in its English twin's place. What the two share is numbers: a stat
// block's Armor Class, hit points, six scores and challenge; a spell's level,
// school and components; an item's kind, rarity and attunement; and the dice
// and counts in the text, and the many words the languages spell alike
// (invulnerability, invulnerabilidad). `signature` reads those from any of
// the languages below, and `suggest` pairs entries by them; the importer
// asks every pair again on every run whether the two still agree.

// What each language prints where the English book prints the same fact.
// `dice` is the letter of a die («W6» for «d6»); a rarity or an item's kind
// is [pattern, code], tried in order (so "very rare" before "rare").
const LANGUAGES = {
  en: {
    dice: "d",
    armorClass: /Armor Class:? (\d+)/,
    hitPoints: /Hit Points:? (\d+)(?: \(([^)]+)\))?/,
    challenge: /Challenge:? ([\d/]+)/,
    cantrip: /cantrip/,
    components: /Components: ([VSM, ]+)/,
    duration: /Duration: ([^\n]*)/,
    schools: { abjuration: "abj", conjuration: "con", divination: "div", enchantment: "enc", evocation: "evo", illusion: "ill", necromancy: "nec", transmutation: "tra" },
    rarities: [["very rare", "V"], ["uncommon", "U"], ["legendary", "L"], ["rare", "R"], ["common", "C"], ["rarity varies|varies", "?"]],
    kinds: [["wondrous item", "wondrous"], ["armor", "armor"], ["weapon", "weapon"], ["potion", "potion"], ["ring", "ring"], ["rod", "rod"], ["scroll", "scroll"], ["staff", "staff"], ["wand", "wand"]],
    attunement: /attunement/,
  },
  es: {
    dice: "d",
    armorClass: /Clase de Armadura: (\d+)/,
    hitPoints: /Puntos de golpe: (\d+)(?: \(([^)]+)\))?/,
    challenge: /Desafío: ([\d/]+)/,
    cantrip: /truco/,
    components: /Componentes: ([VSM, ]+)/,
    duration: /Duración: ([^\n]*)/,
    schools: { abjuración: "abj", conjuración: "con", adivinación: "div", encantamiento: "enc", evocación: "evo", ilusionismo: "ill", ilusión: "ill", nigromancia: "nec", transmutación: "tra" },
    rarities: [["muy rar[oa]", "V"], ["infrecuente", "U"], ["legendari[oa]", "L"], ["rar[oa]", "R"], ["común", "C"], ["rareza variable|variable|varía", "?"]],
    kinds: [["objeto maravilloso", "wondrous"], ["armadura", "armor"], ["arma", "weapon"], ["poción", "potion"], ["anillo", "ring"], ["cetro|vara", "rod"], ["pergamino", "scroll"], ["bastón", "staff"], ["varita", "wand"]],
    attunement: /sintonizaci/,
  },
  // German rolls «W6» (Würfel) for «d6» and sets a somatic component as «G»
  // (gestisch). «Seltenheit variiert» is not «selten».
  de: {
    dice: "W",
    armorClass: /Rüstungsklasse:? (\d+)/,
    hitPoints: /Trefferpunkte:? (\d+)(?: \(([^)]+)\))?/,
    challenge: /Herausforderungsgrad:? ([\d/]+)/,
    cantrip: /zaubertrick/,
    components: /Komponenten: ([VGM, ]+)/,
    duration: /Wirkungsdauer: ([^\n]*)/,
    schools: { bann: "abj", beschwörung: "con", erkenntnis: "div", verzauberung: "enc", hervorrufung: "evo", illusion: "ill", nekromantie: "nec", verwandlung: "tra" },
    rarities: [["sehr selten", "V"], ["ungewöhnlich", "U"], ["legendär", "L"], ["selten(?!heit)", "R"], ["gewöhnlich", "C"], ["seltenheit variiert|variiert", "?"]],
    kinds: [["wundersamer gegenstand", "wondrous"], ["rüstung", "armor"], ["waffe", "weapon"], ["trank", "potion"], ["ring", "ring"], ["zepter", "rod"], ["schriftrolle", "scroll"], ["stab", "staff"], ["zauberstab", "wand"]],
    attunement: /einstimmung/,
  },
};

// Minus signs as hyphens, and every die as the English book writes it.
const num = (text, language) => {
  const plain = text.replace(/\u2212|\u2013/g, "-");
  const letter = LANGUAGES[language].dice;
  return letter === "d" ? plain : plain.replace(new RegExp(`(\\d|\\b)${letter}(\\d)`, "g"), "$1d$2");
};

// The dice a text rolls ("2d6", "1d10"), sorted: the same in both prints.
function dice(text, language) {
  return [...num(text, language).matchAll(/\b\d*d\d+\b/g)].map((match) => match[0]).sort();
}

// Every number a text prints, with the English measures turned into the
// print's metric ones (5 feet is 1,5 m, a mile 1,5 km, a pound half a kilo).
function numbers(text, language) {
  let plain = num(text, language);
  if (language === "en") {
    plain = plain
      .replace(/(\d),(\d{3})\b/g, "$1$2")
      .replace(/(\d+(?:\.\d+)?)[- ](?:foot|feet|ft\.?)/g, (_, feet) => `${+(feet * 0.3).toFixed(2)} m`)
      .replace(/(\d+(?:\.\d+)?)[- ](?:miles?)/g, (_, miles) => `${+(miles * 1.5).toFixed(2)} km`)
      .replace(/(\d+(?:\.\d+)?)[- ](?:pounds?|lb\.?)/g, (_, pounds) => `${+(pounds * 0.5).toFixed(2)} kg`);
  } else {
    plain = plain.replace(/(\d)[.\u00a0 ](\d{3})\b/g, "$1$2").replace(/(\d),(\d)/g, "$1.$2");
  }
  return [...plain.matchAll(/\d+(?:\.\d+)?/g)].map((match) => String(Number(match[0]))).sort();
}

// The words two languages are likely to share: the first five letters of
// every long word, accents dropped ("invul", "eleme", "resis").
function cognates(text) {
  const plain = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return new Set([...plain.matchAll(/[a-z]{6,}/g)].map((match) => match[0].slice(0, 5)));
}

// How alike two sorted lists are: shared entries over all entries.
function overlap(one, other) {
  const left = new Map();
  for (const each of one) left.set(each, (left.get(each) ?? 0) + 1);
  let shared = 0;
  for (const each of other) {
    const have = left.get(each) ?? 0;
    if (have > 0) {
      shared += 1;
      left.set(each, have - 1);
    }
  }
  const all = one.length + other.length - shared;
  return all === 0 ? 1 : shared / all;
}

function monster(text, language) {
  const words = LANGUAGES[language];
  const plain = num(text, language).replace(/\*/g, "");
  const ac = words.armorClass.exec(plain)?.[1];
  const hp = words.hitPoints.exec(plain);
  const scores = [...plain.matchAll(/(\d+) \([+-]\d+\)/g)].slice(0, 6).map((match) => match[1]);
  const challenge = words.challenge.exec(plain)?.[1];
  if (!ac) return null;
  return [ac, hp?.[1], (hp?.[2] ?? "").replace(/\s/g, ""), scores.join(","), challenge].join("|");
}

function spell(text, language) {
  const words = LANGUAGES[language];
  const plain = num(text, language).replace(/\*/g, "");
  const head = plain.split("\n").find((line) => line.trim())?.toLowerCase() ?? "";
  const school = Object.entries(words.schools).find(([word]) => head.includes(word))?.[1];
  const level = words.cantrip.test(head) ? "0" : /(\d)/.exec(head)?.[1];
  const components = words.components.exec(plain)?.[1].replace(/[, ]/g, "").replace("G", "S");
  const duration = words.duration.exec(plain)?.[1] ?? "";
  return [level, school, components, /concentra|konzentration/i.test(duration) ? "c" : "", /ritual/.test(head) ? "r" : ""].join("|");
}

function item(text, language) {
  const words = LANGUAGES[language];
  const head = (text.split("\n").find((line) => line.trim()) ?? "").replace(/\*/g, "").toLowerCase();
  const kind = words.kinds.find(([pattern]) => new RegExp(`^(?:${pattern})\\b`).test(head))?.[1];
  let rest = head;
  const rarities = [];
  for (const [pattern, code] of words.rarities) {
    const found = new RegExp(`(?:${pattern})`, "g");
    if (found.test(rest)) {
      rarities.push(code);
      rest = rest.replace(found, " ");
    }
  }
  return [kind, rarities.sort().join(""), words.attunement.test(head) ? "a" : ""].join("|");
}

const READERS = { monster, spell, item };

// What an entry's text says of itself: `hard` must be the same in both
// prints, `dice` and `numbers` are how alike two texts are beyond that.
// `language` is the text's: «en» for the English book, or the print's.
export function signature(kind, text, language) {
  if (!LANGUAGES[language]) throw new Error(`no entry words in «${language}»`);
  return { hard: READERS[kind](text, language), dice: dice(text, language), numbers: numbers(text, language), words: cognates(text), size: text.length };
}

// `weight` is how telling a shared word is: one few entries use says more.
function likeness(en, es, weight) {
  let shared = 0;
  let left = 0;
  let right = 0;
  for (const word of en.words) {
    left += weight(word);
    if (es.words.has(word)) shared += weight(word);
  }
  for (const word of es.words) right += weight(word);
  const words = left && right ? shared / Math.sqrt(left * right) : 0;
  return words * 0.5 + overlap(en.dice, es.dice) * 0.2 + overlap(en.numbers, es.numbers) * 0.2 + (Math.min(en.size, es.size) / Math.max(en.size, es.size)) * 0.1;
}

// Pairs each English entry with a translated one: only entries whose hard facts
// agree are candidates, and among them the most alike are paired first.
// Returns the pairs with how far ahead of the next candidate each one was,
// so the close calls can be read by a person.
export function suggest(english, spanish) {
  const uses = new Map();
  for (const entry of [...english, ...spanish]) {
    for (const word of entry.sig.words) uses.set(word, (uses.get(word) ?? 0) + 1);
  }
  const weight = (word) => Math.log((english.length + spanish.length) / (uses.get(word) ?? 1));
  const pairs = [];
  for (const en of english) {
    for (const es of spanish) {
      if (en.sig.hard === es.sig.hard) pairs.push({ en, es, score: likeness(en.sig, es.sig, weight) });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  const takenEn = new Map();
  const takenEs = new Set();
  for (const pair of pairs) {
    if (takenEn.has(pair.en.id) || takenEs.has(pair.es.title)) continue;
    takenEn.set(pair.en.id, pair);
    takenEs.add(pair.es.title);
  }
  const result = [];
  for (const en of english) {
    const pair = takenEn.get(en.id);
    if (!pair) {
      result.push({ id: en.id, title: en.title, es: null, margin: 0 });
      continue;
    }
    // `pairs` is sorted, so the first other pair either side is in is the
    // best one the choice was made against.
    const rival = pairs.find((other) => other !== pair && (other.en.id === en.id || other.es.title === pair.es.title));
    result.push({ id: en.id, title: en.title, es: pair.es.title, score: pair.score, margin: rival ? pair.score - rival.score : 1 });
  }
  return { pairs: result, unpaired: spanish.filter((es) => !takenEs.has(es.title)).map((es) => es.title) };
}
