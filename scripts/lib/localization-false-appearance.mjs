// Complete published False Appearance fields, prepared offline. The noun
// phrases and condition clauses are finite; unfamiliar additions are refused.
const objects = {
  "an ordinary fungus": "обычного гриба",
  "normal stones": "обычных камней",
  "a formation of frost and ice": "образования из инея и льда",
  "a statue or a carved column": "статуи или резной колонны",
  "an altar bearing an eternal flame": "алтаря с вечным пламенем",
  "a normal bearskin rug": "обычного ковра из медвежьей шкуры",
  "a normal cloud of ash and smoke": "обычного облака пепла и дыма",
  "a normal pile of rocks": "обычной груды камней",
  "a pile of bones or ordinary, inanimate skeleton": "груды костей или обычного неоживлённого скелета",
  "a dirty puddle of water": "грязной лужи воды",
  "other large flowering plants": "других крупных цветущих растений",
  "a normal patch of grass": "обычного участка травы",
  "a normal melon plant": "обычного растения дыни",
  "a giant crystal": "гигантского кристалла",
  "a flowering shrub or small tree": "цветущего кустарника или небольшого дерева",
  "a shroud, cloak, or similar piece of fabric": "савана, плаща или подобного куска ткани",
  "an inanimate statue": "неоживлённой статуи",
  "a normal bear trap": "обычного медвежьего капкана",
  "other plants or trees": "других растений или деревьев",
  "a pile of dragon bones": "груды драконьих костей",
  "ordinary fresh or curing mortar": "обычного свежего или затвердевающего строительного раствора",
  "a normal pile of coins and valuables": "обычной груды монет и ценностей",
  "a normal statue": "обычной статуи",
  "ordinary kelp": "обычных бурых водорослей",
  "an ordinary earthen hill": "обычного земляного холма",
  "a normal statue or monument of the individual it represents": "обычной статуи или памятника тому, кого оно изображает",
  "an ordinary mound of molten rock": "обычной груды расплавленной породы",
  "an ordinary mangrove tree": "обычного мангрового дерева",
  "an ordinary sheet of paper": "обычного листа бумаги",
  "ordinary sheets of paper": "обычных листов бумаги",
  "an ordinary pine tree": "обычной сосны",
  "an ordinary humanoid corpse": "обычного трупа гуманоида",
  "a normal conical or spire-like cave formation, such as a stalagmite or stalactite": "обычного конусообразного или остроконечного пещерного образования, например сталагмита или сталактита",
  "a pile of rubies": "груды рубинов",
  "the stump of a dead tree": "пня мёртвого дерева",
  "an ordinary vine": "обычной лозы",
  "a normal pool of water": "обычного водоёма",
  "a normal plant": "обычного растения",
  "a normal scroll": "обычного свитка",
  "an ordinary object": "обычного предмета",
  "a natural rocky outcropping": "естественного скального выступа",
  "large rock formation": "крупного скального образования",
  "group of musical instruments": "группы музыкальных инструментов",
  "inanimate statue": "неоживлённой статуи",
  "normal cluster of vines": "обычного сплетения лоз",
  "normal barnacle": "обычного морского жёлудя",
  "normal armor": "обычного доспеха",
  "its extradimensional bag with an ajar lid or opening": "своей внепространственной сумки с приоткрытой крышкой или отверстием",
  "large geode": "крупной жеоды",
  "ordinary sand": "обычного песка",
  "the liquid it imitates": "жидкости, которую оно имитирует",
  "tall branched cactus": "высокого ветвистого кактуса",
  "an ordinary cloud of dust": "обычного облака пыли",
  "ordinary fog": "обычного тумана",
  "patch of glowing fungus": "участка светящихся грибов",
  "ice-covered willow tree": "покрытой льдом ивы",
  "normal rock": "обычного камня",
  "tangled mass of blackened dusty webbing": "спутанного клубка почерневшей пыльной паутины",
  "an inanimate minotaur skeleton": "неоживлённого скелета минотавра",
  "an inanimate object": "неодушевлённого предмета",
  "normal vine": "обычной лозы",
  "bed of lotus flowers": "зарослей цветущих лотосов",
  "ordinary oak tree": "обычного дуба",
  "normal boulder": "обычного валуна",
  "ordinary pile of leaves": "обычной кучи листьев",
  "that work of art": "того произведения искусства",
  "patch of snow": "участка снега",
  "a normal stalactite": "обычного сталактита",
  "a pile of muck and moss": "груды грязи и мха",
  "normal pile of gold nuggets": "обычной груды золотых самородков",
  "clump of crabgrass": "пучка росички",
  "a normal rug": "обычного ковра",
  "a patch of sand": "участка песка",
  "an ordinary scarecrow": "обычного пугала",
  "a normal pile of junk": "обычной груды хлама",
  "an inanimate Humanoid skeleton": "неоживлённого скелета гуманоида",
  "ordinary stained-glass window or artwork": "обычного витража или произведения искусства",
  "an ordinary cloud of steam": "обычного облака пара",
  "carpet of flower petals": "ковра цветочных лепестков",
  "normal pile of rocks pebbles and scree": "обычной груды камней, гальки и осыпи",
  "ordinary torch": "обычного факела",
  "normal patch of foliage such as flowers or bushes": "обычного участка растительности, например цветов или кустов",
  "a normal funerary statue": "обычной погребальной статуи",
  "ordinary cloud or fog bank": "обычного облака или полосы тумана",
  "an inanimate war horse skeleton": "неоживлённого скелета боевого коня",
  "diseased or dying alder tree": "больной или умирающей ольхи",
  "ordinary statue": "обычной статуи",
  "a normal pile of ball bearings": "обычной кучи металлических шариков",
  "a normal pile of caltrops": "обычной кучи калтропов",
};
const conditions = {
  "": "Пока существо остаётся неподвижным",
  " within its linked area": "Пока существо остаётся неподвижным в связанной с ним области",
  " and hovering": "Пока существо неподвижно парит",
  " and prone": "Пока существо остаётся неподвижным и лежит ничком",
  " and prone in swampy terrain": "Пока существо остаётся неподвижным и лежит ничком в болотистой местности",
  " and isn't flying": "Пока существо остаётся неподвижным и не летает",
};
// Whole-field source exceptions: none can fall back to the simple
// motionless formula. Names qualify source self-aliases, not user content.
const special = [
  ["Ash Phoenix", "While the ash phoenix hovers and remains motionless, except for drifting on air currents, it is indistinguishable from a normal cloud of ash and smoke.", "Пока существо парит и остаётся неподвижным, за исключением дрейфа с воздушными потоками, оно неотличимо от обычного облака пепла и дыма."],
  ["Blood Flurry", "While motionless indistinguishable from collection of snowflakes whether resting on the ground or carried by natural winds. It loses this trait if it has consumed blood in the last 24 hrs.", "Пока существо неподвижно, оно неотличимо от скопления снежинок, лежащих на земле или переносимых естественным ветром. Оно теряет эту особенность, если поглощало кровь за последние 24 часа."],
  ["Cobbleswarm", "While the swarm remains motionless, it is indistinguishable from normal stones.", "Пока существо остаётся неподвижным, оно неотличимо от обычных камней."],
  ["Earth Dragon Wyrmling", "While the dragon remains motionless within its linked area, it is indistinguishable from a natural rocky outcropping.", "Пока существо остаётся неподвижным в связанной с ним области, оно неотличимо от естественного скального выступа."],
  ["Giant Walking Stick", "While motionless indistinguishable from normal forest vegetation. Ex: small tree large branch.", "Пока существо неподвижно, оно неотличимо от обычной лесной растительности. Например, небольшого дерева или большой ветки."],
  ["Mirage Monster", "While the mimic is motionless, it is indistinguishable from an inanimate object.", "Пока существо остаётся неподвижным, оно неотличимо от неодушевлённого предмета."],
  ["Stryx", "Until a stryx speaks or opens its mouth, it is indistinguishable from a normal owl.", "Существо неотличимо от обычной совы до тех пор, пока не заговорит или не откроет рот."],
  ["Stryx", "While the stryx keeps its beak closed and doesn't speak, it is indistinguishable from a normal owl.", "Пока существо держит клюв закрытым и не говорит, оно неотличимо от обычной совы."],
  ["Swarm, Ice Borers", "While motionless indistinguishable from cluster of icicles. This trait doesn't function if swarm has damaged a creature with blood within the past 2 hrs.", "Пока существо неподвижно, оно неотличимо от скопления сосулек. Эта особенность не действует, если за последние 2 часа рой наносил урон существу, у которого есть кровь."],
  ["Wind's Harp", "While the wind's harp devil remains motionless, it is indistinguishable from an ordinary object.", "Пока существо остаётся неподвижным, оно неотличимо от обычного предмета."],
  ["Zaratan", "While the zaratan remains motionless on the surface of the ocean (except for drifting) it is indistinguishable from a small island.", "Пока существо остаётся неподвижным на поверхности океана, не считая дрейфа, оно неотличимо от небольшого острова."],
];

export function translateFalseAppearance(ability, sourceName, ownActor) {
  if (ability.name !== "False Appearance") return null;
  const text = ability.desc.replaceAll("’", "'");
  const exact = special.find(([name, english]) => name === sourceName && english === text);
  if (exact) return { russianName: "Ложная внешность", russian: exact[2], parameters: {
    rule: "false-appearance", condition: "complete-special-variant", sourceActor: sourceName,
    note: "Complete source exception, including every extra condition and sentence. Some original self-labels shorten the canonical source name; they are not a change to the creature's saved name or type.",
  } };
  let actor, referent = "it", object, condition = "", russianCondition;
  let m = /^While (.+?) remains motionless( within its linked area| and hovering| and prone in swampy terrain| and prone| and isn't flying)?, (.+?) is indistinguishable from (.+)\.$/.exec(text);
  if (m) [, actor, condition = "", referent, object] = m;
  else if ((m = /^(?:While|When) motionless, (.+?) is indistinguishable from (.+)\.$/.exec(text))) [, actor, object] = m;
  else if ((m = /^While motionless indistinguishable from (.+)\.$/.exec(text))) [, object] = m;
  else if ((m = /^While (.+?) is motionless, (.+?) is indistinguishable from (.+)\.$/.exec(text))) [, actor, referent, object] = m;
  else if ((m = /^While (.+?) is scattered, (.+?) is indistinguishable from (.+)\.$/.exec(text))) {
    [, actor, referent, object] = m; russianCondition = "Пока существо рассыпано";
  } else if ((m = /^While (.+?) hovers motionlessly, (.+?) is indistinguishable from (.+)\.$/.exec(text))) {
    [, actor, referent, object] = m; russianCondition = "Пока существо неподвижно парит";
  }
  if (!object || !objects[object] || !ownActor(actor, sourceName) || !ownActor(referent, sourceName)) return null;
  return { russianName: "Ложная внешность", russian: `${russianCondition ?? conditions[condition]}, оно неотличимо от ${objects[object]}.`,
    parameters: { rule: "false-appearance", object, condition: russianCondition ? "source-scattered-or-hovering" : condition, sourceActor: actor ?? null } };
}
