// Whether a passage the reader says casts a spell holds any word of casting
// at all: the pure half of the slotless-cast check (narration-guard.ts).
//
// The claims reader files a cast for a party character's spell that nothing
// paid for, and the turn asks the narrator to rewrite the passage, then cuts
// the sentence when the rewrite is unusable. At a German table Qwen3.6-35B as
// the reader read "Sera sichtet die spärlichen Habseligkeiten der Goblins ...
// findet sie das kleine, in Leder gewickelte Päckchen" as Sera casting Detect
// Thoughts. The rewrite came back empty, and the two sentences that found the
// stolen heirloom were cut from the story, while the heirloom itself was
// granted (play test 2026-12-19). A passage with no word of magic in the
// table's language or in English, and no word of the spell's own name, in
// English or as the table's language prints it, casts nothing.
//
// The stems err wide: a passage holding any of them still goes to the
// reader's claim as before, so a list too long costs nothing but the case it
// was written for. A language with no list leaves every claim standing.
//
// A spell told by what it throws is told in words of magic too: fire,
// lightning, frost and thunder stand beside the flames and sparks, and a
// scroll beside the wand. Without them "Mira hurls a ball of fire into the
// goblins" and "Sera schleudert einen Feuerball" held no word of casting, so
// a Fireball nothing paid for stood as told. A class feature told with none
// of these words (hands laid on a wound, a body turning wolf) is left as it
// is told: it is no spell, and a reader that files it as one is misreading.

// Stems matched anywhere in a word, so compounds count ("Heilzauber",
// "contresort", "hechizos").
const STEMS: Partial<Record<string, readonly string[]>> = {
  german: [
    "zauber", "spruch", "sprüch", "magi", "wirkt", "wirke", "gewirkt", "beschwör", "ritual", "gebet", "betet", "segen", "segn",
    "göttlich", "gottheit", "arkan", "rune", "formel", "fluch", "verfluch", "heil", "kraft", "energie", "aura", "leucht", "glüh",
    "strahl", "schimmer", "funke", "flamme", "geist", "gedanke", "beschwört", "anrufung", "ruft", "murmel", "geste", "fokus",
    "symbol", "amulett", "stab", "mana", "bann", "illusion", "unsichtbar", "telepath", "hellseh", "vision", "erkenn", "spür",
    "feuer", "blitz", "frost", "donner", "schriftrolle",
  ],
  french: [
    "sort", "magi", "incant", "lance", "rituel", "prière", "pri", "béni", "bénédiction", "divin", "arcan", "rune", "formule",
    "malédiction", "soign", "guéri", "énergie", "aura", "lumi", "lueur", "brill", "rayon", "étincel", "flamme", "esprit",
    "pensée", "invoqu", "murmur", "geste", "focal", "symbole", "amulette", "bâton", "illusion", "invisible", "télépath", "vision",
    "feu", "foudre", "éclair", "givre", "tonnerre", "parchemin",
  ],
  spanish: [
    "hechiz", "conjur", "magi", "mágic", "lanza", "ritual", "oración", "reza", "bendic", "divin", "arcan", "runa", "fórmula",
    "maldic", "cura", "sana", "energía", "aura", "luz", "brill", "resplandec", "rayo", "chispa", "llama", "espíritu", "mente",
    "pensamiento", "invoca", "murmura", "gesto", "foco", "símbolo", "amuleto", "bastón", "ilusión", "invisible", "telepat", "visión",
    "fuego", "relámpago", "trueno", "escarcha", "pergamino",
  ],
  russian: [
    "закл", "колд", "чар", "маги", "волшеб", "ритуал", "молит", "молюсь", "благослов", "божеств", "тайн", "аркан", "рун", "формул",
    "прокля", "исцел", "лечен", "лечит", "лечи", "сил", "энерги", "аур", "свет", "свеч", "сия", "мерца", "луч", "искр", "плам", "дух",
    "мысл", "разум", "призыв", "призва", "шепч", "шёпот", "шепот", "жест", "фокус", "символ", "амулет", "посох", "жезл", "иллюз",
    "невидим", "телепат", "виден", "чувств", "слов", "огн", "огон", "молни", "гром", "мороз", "иней", "свит", "затяг", "заруб", "зажив",
  ],
  turkish: [
    "büyü", "sihir", "sihr", "efsun", "ritüel", "dua", "kutsa", "kutsal", "ilahi", "tanrı", "gizem", "rün", "formül", "lanet", "şifa",
    "iyileş", "güç", "gücü", "enerji", "aura", "ışı", "parıl", "parla", "kıvılcım", "alev", "ruh", "düşünce", "zihin", "zihn", "çağır",
    "fısılda", "mırılda", "jest", "odak", "sembol", "simge", "muska", "asa", "illüzyon", "yanılsama", "görünmez", "telepat", "sezgi",
    "hisse", "ateş", "şimşek", "yıldırım", "gök gürültü", "don", "buz", "parşömen", "tılsım",
  ],
};

const ENGLISH_STEMS = [
  "spell", "cast", "magic", "arcane", "divine", "ritual", "pray", "prayer", "bless", "curse", "incant", "chant", "invoke",
  "conjur", "rune", "glow", "shimmer", "light", "radian", "spark", "flame", "energy", "aura", "power", "heal", "mend", "mind",
  "thought", "sense", "vision", "illusion", "invisib", "telepath", "gesture", "focus", "symbol", "amulet", "staff", "wand", "word",
  "fire", "frost", "thunder", "scroll",
];

// True when the passage holds a word of casting or of the spell's name, false
// when it holds none, and null when the table's language has no list.
// `localName`: the spell as the table's language prints it (content/names.ts
// contentName), which is how a narrator at that table names it: "Feuerball",
// "Schlaf", "Boule de feu".
export function castInWords(quote: string, spell: string, language: string, localName = ""): boolean | null {
  const stems = STEMS[language];
  if (!stems && language !== "english") {
    return null;
  }
  const text = quote.toLocaleLowerCase();
  const spellWords = `${spell} ${localName}`.toLocaleLowerCase().split(/[^\p{L}]+/u).filter((part) => part.length >= 4);
  return [...(stems ?? []), ...ENGLISH_STEMS, ...spellWords].some((stem) => text.includes(stem));
}
