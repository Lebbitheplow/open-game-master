// Offline preparation only. Every accepted expression covers a complete
// published field; no part of this module is imported by the application.
import { translateFalseAppearance } from "./localization-false-appearance.mjs";
import bfrdResilience from "./localization-bfrd-resilience.json" with { type: "json" };
const identity = text => text.toLowerCase().replace(/^(?:the|an?) /, "").replace(/[’']/g, "'").trim();
const ownActor = (actor, name) => {
  if (!actor || ["it", "the creature", "this creature"].includes(actor.toLowerCase())) return true;
  const a = identity(actor), n = identity(name);
  return a === n || n.startsWith(`${a} `) || n.startsWith(`${a},`) || n.endsWith(` ${a}`);
};
const natureNames = { "Undead Nature": "Природа нежити", "Construct Nature": "Природа конструкта", "Elemental Nature": "Природа элементаля", "Ooze Nature": "Природа слизи" };

export function translatePublishedTrait(ability, sourceName, sourceSlug = "", sourceDocument = "") {
  if (ability.name === "False Appearance") return translateFalseAppearance(ability, sourceName, ownActor);
  const text = ability.desc.replaceAll("’", "'");
  const result = (russianName, russian, rule, parameters = {}) => ({ russianName, russian, parameters: { rule, ...parameters } });
  let m;
  if (sourceDocument === bfrdResilience.sourceDocument && bfrdResilience.names[ability.name]) {
    m = /^(.+?) ((?:is (?:resistant|immune)|has advantage) .+)$/.exec(text);
    const alias = bfrdResilience.exactActorAliases[sourceSlug];
    const actor = m?.[1].replace(/^The /, "").toLowerCase();
    const self = m && (sourceName.split(",").some(part => ownActor(m[1], part.trim())) || actor === alias);
    const complete = m && bfrdResilience.bodyPairs.find(pair => pair.english === m[2]);
    if (self && complete) return result(bfrdResilience.names[ability.name], complete.russian, "bfrd-resilience", { sourceActor: m[1], sourceBody: complete.english, exactSourceAlias: actor === alias ? alias : null });
    return null;
  }
  const selfAliases = { "aboleth-nihilith": ["the nihileth"], "nihilethic-zombie": ["the nihileth"], androsphinx_bf: ["the sphinx"], gynosphinx_bf: ["the sphinx"] };
  const self = actor => ownActor(actor, sourceName) || selfAliases[sourceSlug]?.includes(actor.toLowerCase());
  if (ability.name === "Undead Fortitude") {
    m = /^If damage reduces (.+?) to 0 (?:hit points|hp),? it (?:must make|makes) a (?:Constitution saving throw|CON save) with (?:a )?DC (?:of|equal to) 5 ?\+ ?the damage taken,? unless the damage is radiant or from a critical hit\. On a success,? (.+?) drops to 1 (?:hit point|hp) instead\.$/i.exec(text);
    if (m && self(m[1]) && self(m[2])) return result("Стойкость нежити", "Если урон уменьшает хиты существа до 0, оно должно совершить спасбросок Телосложения со Сл, равной 5 + полученный урон, кроме случаев урона излучением или урона от критического попадания. При успехе у существа вместо этого остаётся 1 хит.", "undead-fortitude", { ability: "con", dcBase: 5, damagedHitPoints: 0, successHitPoints: 1, excludedDamage: "radiant", criticalHitsExcluded: true, sourceActors: [m[1], m[2]], exactSourceAlias: selfAliases[sourceSlug] ?? null });
  }
  if (ability.name === "Monstrosity Resilience") {
    m = /^(.+?) is resistant to exhaustion( and to the frightened condition)?\.$/.exec(text);
    if (m && self(m[1])) return result("Устойчивость чудовища", `У существа есть устойчивость к истощению${m[2] ? " и к состоянию «Испуганный»" : ""}.`, "monstrosity-resilience", { conditions: m[2] ? ["exhaustion", "frightened"] : ["exhaustion"], sourceActor: m[1], exactSourceAlias: selfAliases[sourceSlug] ?? null });
  }
  if (natureNames[ability.name]) {
    m = /^(?:(.+?) )?(?:[Dd]oes(?:n't|nt| not)|[Dd]o(?:n't|nt| not)) require (.+)\.$/.exec(text);
    if (!m || !ownActor(m[1], sourceName)) return null;
    const needs = m[2].split(/,? (?:or|and) |, ?| /).filter(Boolean);
    const words = { air: "воздухе", food: "еде", drink: "питье", sleep: "сне", sustenance: "пище" };
    if (!needs.length || needs.some(word => !words[word]) || new Set(needs).size !== needs.length) return null;
    const list = needs.map(word => words[word]);
    const joined = list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} и ${list.at(-1)}`;
    return result(natureNames[ability.name], `Существо не нуждается ${needs[0] === "sleep" ? "во" : "в"} ${joined}.`, "nature-needs", { needs });
  }
  if (ability.name === "Magic Resistance") {
    m = /^(?:(.+?) )?[Hh]as advantage on (?:saving throws|saves) against spells and other magical effects\.$/.exec(text);
    if (m && ownActor(m[1], sourceName)) return result("Сопротивление магии", "Существо совершает с преимуществом спасброски от заклинаний и прочих магических эффектов.", "magic-resistance");
  }
  if (ability.name === "Magic Weapons") {
    m = /^(.+?)'s weapon attacks are magical\.$/.exec(text);
    if (m && ownActor(m[1], sourceName)) return result("Магическое оружие", "Атаки существа оружием являются магическими.", "magic-weapons");
  }
  if (ability.name === "Pack Tactics") {
    m = /^(.+?) has advantage on attack rolls against a creature if at least one of (.+?) allies is within (\d+) (feet|ft\.) of the creature and (?:the ally isn't|the ally is not|not) incapacitated\.$/.exec(text);
    if (m && ownActor(m[1], sourceName) && ownActor(m[2].replace(/'s$|s'?$|s$/, ""), sourceName)) {
      const n = Number(m[3]), foot = n % 100 >= 11 && n % 100 <= 14 ? "футов" : n % 10 === 1 ? "фута" : "футов";
      return result("Тактика стаи", `Существо совершает с преимуществом броски атаки по другому существу, если хотя бы один из его союзников находится в пределах ${m[3]} ${foot} от этого другого существа и не является недееспособным.`, "pack-tactics", { distance: m[3], incapacitatedAllyExcluded: true });
    }
  }
  if (ability.name === "Amorphous") {
    m = /^(?:(.+?) )?[Cc]an (?:move through a space|move through space|pass through an opening) as narrow as (\d+) (inch|inches|foot|feet) wide without squeezing\.$/.exec(text);
    if (m && ownActor(m[1], sourceName)) {
      const n = Number(m[2]);
      const forms = m[3].startsWith("inch") ? ["дюйм", "дюйма", "дюймов"] : ["фут", "фута", "футов"];
      const unit = forms[n % 100 >= 11 && n % 100 <= 14 ? 2 : n % 10 === 1 ? 0 : n % 10 >= 2 && n % 10 <= 4 ? 1 : 2];
      return result("Аморфность", `Существо может проходить через пространство шириной всего ${m[2]} ${unit}, не протискиваясь.`, "amorphous-opening", { width: m[2], unit: m[3], squeezing: false });
    }
  }
  if (ability.name === "Incorporeal Movement") {
    m = /^(?:(.+?) )?[Cc]an move through (other )?creatures and objects( as if they were difficult terrain)?\. It takes (\d+) \((\d+d\d+(?: ?[+-] ?\d+)?)\) force damage if it ends its turn inside (?:a |an )(solid )?object\.$/.exec(text);
    if (m && ownActor(m[1], sourceName)) {
      return result("Бестелесное перемещение", `Существо может проходить сквозь других существ и предметы${m[3] ? ", словно это труднопроходимая местность" : ""}. Если оно заканчивает ход внутри ${m[6] ? "твёрдого " : ""}предмета, оно получает ${m[4]} (${m[5]}) урона силовым полем.`, "incorporeal-movement", { difficultTerrain: Boolean(m[3]), damage: m[4], dice: m[5], solidObject: Boolean(m[6]) });
    }
  }
  if (ability.name === "Flyby") {
    m = /^(?:(.+?) )?[Dd]oesn't provoke (?:an )?opportunity attacks? when it flies out of (an enemy's )?reach\.$/.exec(text);
    if (m && ownActor(m[1], sourceName)) return result("Пролёт", `Существо не провоцирует атаки, когда вылетает из досягаемости${m[2] ? " противника" : ""}.`, "flyby", { enemyReach: Boolean(m[2]) });
  }
  if (ability.name === "Blood Frenzy") {
    m = /^(?:(.+?) )?[Hh]as advantage on melee attack rolls against any creature that doesn't have all (?:of )?its (?:hp|hit points)\.$/i.exec(text);
    if (m && ownActor(m[1], sourceName)) return result("Кровавое неистовство", "Существо совершает с преимуществом броски рукопашных атак по любому существу, у которого не полное количество хитов.", "blood-frenzy");
  }
  if (["Keen Hearing", "Keen Smell", "Keen Sight", "Keen Hearing and Smell"].includes(ability.name)) {
    m = /^(?:(.+?) )?[Hh]as advantage on (Wisdom \(Perception\)|Wis \(Perception\)|Perception) checks that rely on (hearing|smell|sight|hearing or smell|hearing and smell)\.$/.exec(text);
    if (m && ownActor(m[1], sourceName)) {
      const types = { hearing: "слух", smell: "обоняние", sight: "зрение", "hearing or smell": "слух или обоняние", "hearing and smell": "слух и обоняние" };
      const labels = { "Keen Hearing": "Острый слух", "Keen Smell": "Острый нюх", "Keen Sight": "Острое зрение", "Keen Hearing and Smell": "Острый слух и нюх" };
      return result(labels[ability.name], `Существо совершает с преимуществом проверки ${m[2] === "Perception" ? "Внимательности" : "Мудрости (Внимательность)"}, полагающиеся на ${types[m[3]]}.`, "keen-senses", { explicitWisdom: m[2] !== "Perception", senses: m[3] });
    }
  }
  return null;
}
