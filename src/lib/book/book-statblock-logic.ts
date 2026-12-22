import type { EnemyAttack, EnemyStats } from "../bestiary/statblock.ts";
import type { BookStatBlock, BookStatEntry } from "./book-model.ts";
import { abilityRow } from "./book-logic.ts";

// A creature's block as a book prints it, from the stats the fights run
// (src/lib/bestiary/statblock.ts EnemyStats). A block read from the books
// keeps its own words (`printed`); a block made by hand has only the compact
// lines, which are written out here as a book would write them. Pure, so
// scripts/test-adventure-book.mjs drives it without the content pack.

const signed = (value: number) => (value >= 0 ? `+${value}` : `−${Math.abs(value)}`);

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export function crLabel(cr: number): string {
  if (cr > 0 && cr < 1) {
    return cr <= 0.125 ? "1/8" : cr <= 0.25 ? "1/4" : "1/2";
  }
  return String(Math.round(cr));
}

// The average a book prints before the dice: "7 (2d6)" for 2d6.
export function averageOf(expression: string): number {
  let total = 0;
  const compact = expression.replace(/\s+/g, "");
  for (const term of compact.match(/[+-]?[^+-]+/g) ?? []) {
    const sign = term.startsWith("-") ? -1 : 1;
    const body = term.replace(/^[+-]/, "");
    const dice = /^(\d*)d(\d+)$/i.exec(body);
    total += sign * (dice ? (Number(dice[1] || 1) * (Number(dice[2]) + 1)) / 2 : Number(body) || 0);
  }
  return Math.max(0, Math.floor(total));
}

function attackEntry(attack: EnemyAttack): BookStatEntry {
  const mode = attack.mode === "ranged" ? "Ranged" : attack.mode === "both" ? "Melee or Ranged" : "Melee";
  const kind = `${mode} ${attack.spellAttack ? "Spell" : "Weapon"} Attack`;
  const reach = attack.mode === "ranged" ? "" : `reach ${attack.reach ?? 5} ft.`;
  const range = attack.range ? `range ${attack.range.normal}/${attack.range.long} ft.` : "";
  const where = [reach, range].filter(Boolean).join(" or ");
  const [ownType] = attack.type.split("/");
  const riders = (attack.riders ?? []).map((rider) => ` plus ${averageOf(rider.dice)} (${rider.dice}) ${rider.type} damage`).join("");
  const own = attack.damage.split(/\+(?=\d+d)/)[0];
  return {
    name: attack.name,
    text: `${kind}: ${signed(attack.toHit)} to hit, ${where ? `${where}, ` : ""}one target. Hit: ${averageOf(own)} (${own}) ${ownType} damage${riders}.`,
  };
}

const SECTION_LINE = /^(legendary|lair|reaction|bonus)(?: actions?)?\s*:\s*(.+)$/i;

// "Pack Tactics: The wolf has advantage..." or "Legendary: Detect. The dragon..."
function lineEntry(line: string): { section: string; entry: BookStatEntry } {
  const sectioned = SECTION_LINE.exec(line);
  const body = sectioned ? sectioned[2] : line;
  const cut = /^([^.:]{1,60})[.:]\s+([\s\S]+)$/.exec(body);
  const entry = cut ? { name: cut[1].trim(), text: cut[2].trim() } : { name: "", text: body.trim() };
  const section = sectioned ? sectioned[1].toLowerCase() : "traits";
  return { section, entry };
}

type Phase = NonNullable<EnemyStats["phases"]>[number];

// One phase as a book would print it: when it starts, then what the block
// becomes (src/lib/bestiary/phase-logic.ts says what each field does). Its
// new attacks and traits are written whole, since the printed page is all a
// GM at another table has of them.
function phaseEntry(phase: Phase): BookStatEntry {
  const when = phase.at <= 0 ? "When it drops to 0 hit points" : `When it has ${phase.at}% of its hit points or fewer`;
  const cast = phase.spellcasting;
  const changes = [
    phase.freshHp !== undefined ? `it rises with ${phase.freshHp} hit points` : "",
    phase.ac !== undefined ? `its AC becomes ${phase.ac}` : "",
    phase.attacksPerTurn !== undefined ? `it makes ${phase.attacksPerTurn} attacks a turn` : "",
    phase.legendaryActions !== undefined ? `it takes ${phase.legendaryActions} legendary actions a round` : "",
    phase.resist !== undefined ? (phase.resist ? `it resists ${phase.resist}` : "it loses its resistances") : "",
    phase.immune !== undefined ? (phase.immune ? `it is immune to ${phase.immune}` : "it loses its immunities") : "",
    phase.vulnerable ? `it is vulnerable to ${phase.vulnerable}` : "",
    phase.conditionImmune ? `its condition immunities become ${phase.conditionImmune}` : "",
    phase.attacks?.length ? "it attacks as written below, in place of its other attacks" : "",
    phase.specials?.length ? `it can use ${phase.specials.map((entry) => entry.name).join(", ")}` : "",
    phase.dropSpecials?.length ? `it can no longer use ${phase.dropSpecials.join(", ")}` : "",
    phase.dropSpellcasting ? "it casts no more spells" : cast?.spells.length ? `it casts ${cast.spells.map((spell) => spell.name).join(", ")}${cast.dc ? ` (spell save DC ${cast.dc})` : ""}` : "",
  ].filter(Boolean);
  const written = [
    ...(phase.attacks ?? []).map(attackEntry).map((entry) => `${entry.name}. ${entry.text}`),
    ...(phase.traits ?? []).map((line) => line.trim()).filter(Boolean),
  ];
  const sentence = changes.length ? `${when}, ${changes.join("; ")}.` : `${when}.`;
  return { name: phase.name, text: [phase.line ?? "", sentence, ...written].filter(Boolean).join(" ") };
}

// When a creature's regional effects end, as the books say it.
function fadeText(fadeDays: string): string {
  return fadeDays === "0" ? "These effects end the moment it dies." : `When it dies, these effects fade over ${fadeDays} days.`;
}

export function statBlockOf(name: string, stats: EnemyStats, options: { hitDice?: string } = {}): BookStatBlock {
  const kind = [stats.size, stats.type].filter(Boolean).join(" ") + (stats.subtype ? ` (${stats.subtype})` : "");
  const subtitle = capitalize([kind.trim(), stats.alignment ?? ""].filter(Boolean).join(", "));
  const abilities = abilityRow(stats.abilities);
  const details: BookStatBlock["details"] = [];
  const add = (label: string, text: string | undefined) => {
    if (text && text.trim()) details.push({ label, text: text.trim() });
  };
  const scores = stats.abilities ?? {};
  const saves = Object.entries(stats.saveMods ?? {}).filter(([ability, mod]) => {
    const score = scores[ability as keyof typeof scores];
    return typeof score === "number" && mod !== Math.floor((score - 10) / 2);
  });
  add("Saving Throws", saves.map(([ability, mod]) => `${capitalize(ability)} ${signed(mod)}`).join(", "));
  add("Skills", Object.entries(stats.skills ?? {}).map(([skill, bonus]) => `${capitalize(skill)} ${signed(bonus)}`).join(", "));
  add("Damage Vulnerabilities", stats.vulnerable);
  add("Damage Resistances", stats.resist);
  add("Damage Immunities", stats.immune);
  add("Condition Immunities", stats.conditionImmune);
  const senses = stats.senses ?? {};
  add(
    "Senses",
    [
      ...(["blindsight", "darkvision", "tremorsense", "truesight"] as const).filter((sense) => senses[sense]).map((sense) => `${sense} ${senses[sense]} ft.`),
      typeof senses.passivePerception === "number" ? `passive Perception ${senses.passivePerception}` : "",
    ]
      .filter(Boolean)
      .join(", "),
  );
  add("Languages", stats.languages || "none");
  add("Challenge", `${crLabel(stats.cr)} (${stats.xp.toLocaleString("en-US")} XP)`);

  const sections: BookStatBlock["sections"] = [];
  const printed = stats.printed;
  if (printed) {
    const section = (title: string, entries: Array<{ name: string; desc: string }> | undefined, intro = "") => {
      if (entries?.length) sections.push({ title, intro, entries: entries.map((entry) => ({ name: entry.name, text: entry.desc })) });
    };
    section("", printed.traits);
    section("Actions", printed.actions);
    section("Bonus Actions", printed.bonus);
    section("Reactions", printed.reactions);
    section("Legendary Actions", printed.legendary, printed.legendaryDesc ?? "");
  } else {
    const grouped: Record<string, BookStatEntry[]> = { traits: [], bonus: [], reaction: [], legendary: [], lair: [] };
    for (const line of stats.fullTraits?.length ? stats.fullTraits : stats.traits) {
      const { section, entry } = lineEntry(line);
      grouped[section]?.push(entry);
    }
    if (stats.spellcasting && stats.spellcasting.spells.length) {
      const cast = stats.spellcasting;
      grouped.traits.push({
        name: "Spellcasting",
        text: [
          cast.dc ? `Spell save DC ${cast.dc}` : "",
          typeof cast.attack === "number" ? `${signed(cast.attack)} to hit with spell attacks` : "",
          `Spells: ${cast.spells.map((spell) => spell.name).join(", ")}`,
        ]
          .filter(Boolean)
          .join(". ") + ".",
      });
    }
    const actions: BookStatEntry[] = [];
    if ((stats.attacksPerTurn ?? 1) > 1) {
      actions.push({ name: "Multiattack", text: `It makes ${stats.attacksPerTurn} attacks.` });
    }
    actions.push(...stats.attacks.filter((attack) => !attack.bonusAction).map(attackEntry));
    grouped.bonus.push(...stats.attacks.filter((attack) => attack.bonusAction).map(attackEntry));
    const push = (title: string, entries: BookStatEntry[]) => {
      if (entries.length) sections.push({ title, intro: "", entries });
    };
    push("", grouped.traits);
    push("Actions", actions);
    push("Bonus Actions", grouped.bonus);
    push("Reactions", grouped.reaction);
    push("Legendary Actions", grouped.legendary);
    push("Lair Actions", grouped.lair);
  }
  // The workshop's own two sections, on a copied block and a built one
  // alike: a printed card or a file for another tool that left them out
  // would lose the fight's turning points and what the creature does to
  // the land without saying so.
  if (stats.phases?.length) sections.push({ title: "Phases", intro: "", entries: stats.phases.map(phaseEntry) });
  const regional = stats.regional;
  if (regional?.effects.length) {
    sections.push({ title: "Regional Effects", intro: fadeText(regional.fadeDays), entries: regional.effects.map((effect) => ({ name: "", text: effect })) });
  }
  return {
    name,
    subtitle,
    ac: String(stats.ac),
    hp: options.hitDice ? `${stats.maxHp} (${options.hitDice})` : String(stats.maxHp),
    // The pack prints "40, climb 40, fly 80"; a book prints the feet.
    speed: stats.speed.replace(/(\d+)(?!\s*(?:ft|feet|\d))/g, "$1 ft."),
    abilities,
    details,
    sections,
  };
}
