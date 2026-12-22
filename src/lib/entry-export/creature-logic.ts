import type { EnemyAttack, EnemyStats, SaveAbility } from "../bestiary/statblock.ts";
import { crLabel, statBlockOf } from "../book/book-statblock-logic.ts";
import type { BookStatEntry } from "../book/book-model.ts";

// A creature as every exporter reads it: the stat block the bestiary keeps
// (EnemyStats) laid out once into the parts the other tools' formats name.
// Traits and actions are the words the adventure book prints for the same
// creature (book-statblock-logic.ts statBlockOf): a copy of a published
// creature keeps its book's lines, a creature built here has its compact
// lines written out the way a book writes them. Pure.

export const ABILITIES: readonly SaveAbility[] = ["str", "dex", "con", "int", "wis", "cha"];

export type SpeedSet = { walk: number; fly?: number; swim?: number; climb?: number; burrow?: number; hover?: boolean };

export type ExportCreature = {
  name: string;
  size: string;
  type: string;
  subtype: string;
  alignment: string;
  ac: number;
  hp: number;
  // "4d8 + 4" where the hit points come out of a creature's own hit dice
  // exactly, else "" (nothing here stores a block's hit dice).
  hitDice: string;
  speed: SpeedSet;
  speedText: string;
  abilities: Record<SaveAbility, number>;
  // Only the saves the block is proficient in: those that differ from the
  // ability's own modifier.
  saves: Partial<Record<SaveAbility, number>>;
  skills: Record<string, number>;
  vulnerable: string;
  resist: string;
  immune: string;
  conditionImmune: string;
  senses: { darkvision?: number; blindsight?: number; tremorsense?: number; truesight?: number };
  passive: number;
  languages: string;
  cr: number;
  crText: string;
  xp: number;
  traits: BookStatEntry[];
  actions: BookStatEntry[];
  bonus: BookStatEntry[];
  reactions: BookStatEntry[];
  legendary: BookStatEntry[];
  legendaryIntro: string;
  lair: BookStatEntry[];
  // The attacks the engine rolls, for the formats that roll them themselves.
  attacks: EnemyAttack[];
  // Its lore, what the bestiary keeps as its description.
  lore: string;
};

export const modOf = (score: number) => Math.floor((score - 10) / 2);
export const signed = (value: number) => (value >= 0 ? `+${value}` : `${value}`);

const SIZE_DIE: Record<string, number> = { tiny: 4, small: 6, medium: 8, large: 10, huge: 12, gargantuan: 20 };

// "30 ft., fly 60 ft. (hover), swim 30 ft."
export function speedOf(text: string): SpeedSet {
  const out: SpeedSet = { walk: 0 };
  for (const part of text.split(/[,;]/)) {
    const match = /^\s*(walk|fly|swim|climb|burrow)?\s*(\d+)/i.exec(part.trim());
    if (!match) continue;
    const mode = (match[1]?.toLowerCase() ?? "walk") as keyof Omit<SpeedSet, "hover">;
    out[mode] = Number(match[2]);
    if (mode === "fly" && /hover/i.test(part)) out.hover = true;
  }
  return out;
}

export function speedText(speed: SpeedSet): string {
  const parts = [`${speed.walk} ft.`];
  for (const mode of ["burrow", "climb", "fly", "swim"] as const) {
    const feet = speed[mode];
    if (feet) parts.push(`${mode} ${feet} ft.${mode === "fly" && speed.hover ? " (hover)" : ""}`);
  }
  return parts.join(", ");
}

// The hit dice a creature of its size and Constitution would have, when
// their average is exactly its hit points: a block written by hand with
// round numbers gets none rather than a formula that disagrees with it.
export function hitDiceFor(hp: number, size: string, con: number): string {
  const die = SIZE_DIE[size.toLowerCase()] ?? 8;
  const mod = modOf(con);
  for (let count = 1; count <= 40; count += 1) {
    const average = Math.floor(count * ((die + 1) / 2)) + count * mod;
    if (average === hp) return mod ? `${count}d${die} ${mod > 0 ? "+" : "-"} ${Math.abs(count * mod)}` : `${count}d${die}`;
    if (average > hp) break;
  }
  return "";
}

export function creatureOf(name: string, stats: EnemyStats, lore = ""): ExportCreature {
  const abilities = Object.fromEntries(ABILITIES.map((ability) => [ability, stats.abilities?.[ability] ?? 10])) as Record<SaveAbility, number>;
  const saves: Partial<Record<SaveAbility, number>> = {};
  for (const ability of ABILITIES) {
    const mod = stats.saveMods?.[ability];
    if (typeof mod === "number" && mod !== modOf(abilities[ability])) saves[ability] = mod;
  }
  const hitDice = hitDiceFor(stats.maxHp, stats.size ?? "Medium", abilities.con);
  const block = statBlockOf(name, stats, hitDice ? { hitDice } : {});
  const section = (title: string) => block.sections.find((entry) => entry.title === title);
  const speed = speedOf(stats.speed);
  const senses = stats.senses ?? {};
  return {
    name,
    size: stats.size ?? "Medium",
    type: (stats.type ?? "monstrosity").toLowerCase(),
    subtype: stats.subtype ?? "",
    alignment: stats.alignment ?? "unaligned",
    ac: stats.ac,
    hp: stats.maxHp,
    hitDice,
    speed,
    speedText: speedText(speed),
    abilities,
    saves,
    skills: { ...(stats.skills ?? {}) },
    vulnerable: stats.vulnerable ?? "",
    resist: stats.resist ?? "",
    immune: stats.immune ?? "",
    conditionImmune: stats.conditionImmune ?? "",
    senses: {
      ...(senses.darkvision ? { darkvision: senses.darkvision } : {}),
      ...(senses.blindsight ? { blindsight: senses.blindsight } : {}),
      ...(senses.tremorsense ? { tremorsense: senses.tremorsense } : {}),
      ...(senses.truesight ? { truesight: senses.truesight } : {}),
    },
    passive: typeof senses.passivePerception === "number" ? senses.passivePerception : 10 + (stats.skills?.perception ?? modOf(abilities.wis)),
    languages: stats.languages ?? "",
    cr: stats.cr,
    crText: crLabel(stats.cr),
    xp: stats.xp,
    // No other tool has a place for a phase or a regional effect, so each
    // goes out as a trait in words: carried, not run.
    traits: [
      ...(block.sections.find((entry) => entry.title === "")?.entries ?? []),
      ...(section("Phases")?.entries ?? []).map((entry) => ({ name: `Phase: ${entry.name}`, text: entry.text })),
      ...(section("Regional Effects") ? [{ name: "Regional Effects", text: [...section("Regional Effects")!.entries.map((entry) => entry.text), section("Regional Effects")!.intro].join(" ") }] : []),
    ],
    actions: section("Actions")?.entries ?? [],
    bonus: section("Bonus Actions")?.entries ?? [],
    reactions: section("Reactions")?.entries ?? [],
    legendary: section("Legendary Actions")?.entries ?? [],
    legendaryIntro: section("Legendary Actions")?.intro ?? "",
    lair: section("Lair Actions")?.entries ?? [],
    attacks: stats.attacks,
    lore,
  };
}

// The typed damage dice an attack's hit deals, as (dice, type) pairs: its
// own damage and each rider.
export function attackDamage(attack: EnemyAttack): Array<{ dice: string; type: string }> {
  const [ownType] = attack.type.split("/");
  const own = attack.damage.split(/\+(?=\d+d)/)[0];
  return [{ dice: own, type: ownType }, ...(attack.riders ?? []).map((rider) => ({ dice: rider.dice, type: rider.type }))];
}

