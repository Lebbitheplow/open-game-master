// Original Russian name seeds, used only when rolling a NEW suggestion.
// Existing character/NPC names never pass through this generator.
export const HERO_NAMES_RU: Record<string, { given: string[]; family: string[] }> = {
  human: { given: ["Роуэн", "Эш", "Морган", "Квинн", "Тэмсин", "Корин"], family: ["Ясеневая Долина", "Терновое Поле", "Светлая Вода", "Вольный Ветер"] },
  elf: { given: ["Аэрин", "Илира", "Фаэн", "Сильвар", "Лиран", "Эриндель"], family: ["Лунный Ручей", "Серебряный Лист", "Шёпот Сумерек", "Звёздный Ветер"] },
  "half-elf": { given: ["Роуэн", "Морган", "Илира", "Сильвар", "Лиран", "Корин"], family: ["Ясеневая Долина", "Серебряный Лист", "Лунный Ручей", "Вольный Ветер"] },
  dwarf: { given: ["Бранн", "Сигра", "Торвик", "Руна", "Хальдор", "Кетта"], family: ["Железная Стопа", "Медная Жила", "Каменная Мантия", "Гравийная Борода"] },
  halfling: { given: ["Пип", "Рози", "Тобин", "Мило", "Поппи", "Нелл"], family: ["Яблочный Свист", "Медный Котелок", "Мшистая Низина", "Озорной Ручей"] },
  gnome: { given: ["Физз", "Ним", "Бимбл", "Тинк", "Зук", "Оррин"], family: ["Шестерёнкин", "Искроверх", "Латунная Пряжка", "Звонкая Пружина"] },
  "half-orc": { given: ["Драка", "Мурга", "Раск", "Варга", "Крулл", "Шарн"], family: ["Косторез", "Железная Челюсть", "Каменный Лоб", "Красная Рука"] },
  dragonborn: { given: ["Виррат", "Кеш", "Травик", "Балекса", "Разул", "Завет"], family: ["Пепельная Чешуя", "Грозовой Коготь", "Светлый Клык", "Огненный Гребень"] },
  tiefling: { given: ["Веспер", "Никс", "Кай", "Мордай", "Ривен", "Эмбер"], family: ["Ясеневая Долина", "Шёпот Сумерек", "Холодный Ручей", "Терновое Поле"] },
};

// A world may supply its own new-name seeds. Transcription is limited to
// that explicit generator input; it is never applied to saved/free text.
export function transcribeNameSeed(name: string): string {
  // Curated pronunciations take precedence over the letter fallback for
  // supplied fantasy seeds whose English spelling is otherwise ambiguous.
  const known: Record<string, string> = { sylvar: "Сильвар", ashvale: "Эшвейл" };
  const sounds: Record<string, string> = { shch: "щ", sch: "щ", th: "т", sh: "ш", ch: "ч", ph: "ф", kh: "х", zh: "ж", qu: "кв", ng: "нг", ee: "и", oo: "у", ae: "э", ai: "ай", ay: "эй", ey: "эй", a: "а", b: "б", c: "к", d: "д", e: "э", f: "ф", g: "г", h: "х", i: "и", j: "дж", k: "к", l: "л", m: "м", n: "н", o: "о", p: "п", q: "к", r: "р", s: "с", t: "т", u: "у", v: "в", w: "в", x: "кс", y: "и", z: "з" };
  return name.split(/([A-Za-z]+)/).map(token => known[token.toLowerCase()] ?? token.replace(/shch|sch|th|sh|ch|ph|kh|zh|qu|ng|ee|oo|ae|ai|ay|ey|[a-z]/gi, part => {
    const word = sounds[part.toLowerCase()];
    return part[0] === part[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word;
  })).join("");
}
