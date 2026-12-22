import { sectionOfLine } from "@/lib/bestiary/block-sections";
import { areaShapeFromText, type AreaShape } from "@/lib/battlemap/area-shape";
import { entryOptions } from "@/lib/dm/ability-entries";
import { abilityFromLine, abilityKey, type MonsterAbility } from "@/lib/dm/monster-abilities";

// What a creature's special is worth on a turn the server plays for it
// (encounter-tools.ts playSkippedEnemy: the turns the AI GM left and "Play
// the rest for me"). Those turns only ever swung an attack, so a dragon the
// storyteller skipped never breathed and no creature spent a recharge
// (issues #1500 and #1501: the server decides, the model gets no tool for
// it). The choices here are the ones a table makes by the book (SRD 5.1,
// Monsters: Limited Usage, and Areas of Effect): a limited action is used
// when it is ready and catches enough, and its attacks are used otherwise.
//
// Pure: enemy-special.ts reads the board and plays what this picks, and
// scripts/test-enemy-special.mjs drives every branch with no database.

type Block = { specials?: MonsterAbility[]; traits?: string[]; fullTraits?: string[]; size?: string };

// "Name: text" or "Name. text" of a printed line, without the section it is
// filed under.
function splitLine(line: string): { name: string; text: string } | null {
  const split = /^([^.:]{2,80}?)\s*[.:]\s+([\s\S]*)$/.exec(sectionOfLine(line).text);
  return split ? { name: split[1], text: split[2] } : null;
}

// The section a special's printed line is filed under, or null when the
// block prints no line for it (a workshop block's numbers alone).
function sectionOf(stats: Block, ability: MonsterAbility): string | null {
  const key = abilityKey(ability.name);
  const line = (stats.traits ?? []).find((entry) => {
    const named = splitLine(entry);
    return named !== null && abilityKey(named.name) === key;
  });
  return line ? sectionOfLine(line).section : null;
}

// The specials a played turn may spend its action on: an action that forces
// a save for damage or a condition, and has a limit of its own (Recharge
// 5-6, so many a day, once a rest). The limit is what tells an action from a
// trait in a pack's block, which files both in one list: an aura, a gaze that
// answers a look and a death burst print none. A legendary action, a bonus
// action, a reaction, a lair option and a second save are not the turn's
// action, and are left to the doors that play them.
export function standInSpecials(stats: Block): MonsterAbility[] {
  const listed = stats.specials?.length
    ? stats.specials
    : (stats.traits ?? []).map(abilityFromLine).filter((entry): entry is MonsterAbility => entry !== null);
  const seen = new Set<string>();
  return listed.filter((ability) => {
    const key = abilityKey(ability.name);
    if (!key || seen.has(key)) {
      return false;
    }
    seen.add(key);
    const limited = Boolean(ability.recharge || ability.perDay || ability.perRest || ability.rechargeSpecial);
    const runs = Boolean(ability.save && ability.dc && (ability.damage || ability.condition));
    const section = sectionOf(stats, ability);
    const turnAction = !ability.legendaryCost && !ability.bonusAction && !ability.partOf && !ability.oncePer && (section === null || section === "trait" || section === "action");
    return limited && runs && turnAction;
  });
}

// What the block prints for a special: its own line, or its part of the
// entry it shares a limit with ("Breath Weapons (Recharge 5-6). The dragon
// uses one of the following breath weapons. Fire Breath. ..."). The uncut
// lines first: the engine's own are capped for the prompt.
export function printedTextOf(stats: Block, ability: MonsterAbility): string | null {
  const lines = [...(stats.fullTraits ?? []), ...(stats.traits ?? [])].map(splitLine).filter((entry): entry is { name: string; text: string } => entry !== null);
  const key = abilityKey(ability.name);
  const own = lines.find((entry) => abilityKey(entry.name) === key);
  if (own) {
    return own.text;
  }
  const shared = ability.group ? lines.find((entry) => abilityKey(entry.name) === abilityKey(ability.group ?? "")) : undefined;
  return shared ? (entryOptions(shared.text).find((option) => abilityKey(option.name) === key)?.desc ?? null) : null;
}

// "Each creature within 30 feet of it", "All other creatures within 30 feet
// of her": a burst around the creature that the text gives no shape word.
const AROUND = /\b(?:each|every|all|any)(?: other)? creatures?\b[^.]{0,60}?\bwithin (\d+) feet of (?:it|him|her|them|the \w+)\b/i;

// A blast whose block gives no area is laid as the cone the SRD's dragons
// breathe at that size: 15 feet for a wyrmling (Medium), 30 for a young
// dragon (Large), 60 for an adult (Huge), 90 for an ancient (Gargantuan). A
// workshop block's special carries its numbers and no words, so without this
// the server had nothing to aim.
export function breathConeFor(size: string | undefined): AreaShape {
  const feet = { large: 30, huge: 60, gargantuan: 90 }[(size ?? "").trim().toLowerCase()] ?? 15;
  return { shape: "cone", feet, self: true };
}

// The area a special fills, beyond what its own line's shape words give the
// engine's check (aoe-shape.ts abilityAreaShape): the words of its part of a
// shared entry, a burst the text counts in feet, and for one whose block
// gives no area, a cone by size when its damage is halved on a save. Half on
// a save is the mark of a blast in the SRD's blocks (every breath weapon),
// where an action aimed at one creature is all or nothing; it is read from
// the special's own fields, so a block written in any language is aimed the
// same. Null for a special aimed at one creature.
export function specialArea(stats: Block, ability: MonsterAbility): AreaShape | null {
  const text = printedTextOf(stats, ability);
  const worded = text ? areaShapeFromText(text) : null;
  if (worded) {
    return worded;
  }
  const around = text ? AROUND.exec(text) : null;
  if (around) {
    return { shape: "sphere", feet: Number(around[1]), self: true };
  }
  return ability.damage && ability.halfOnSave ? breathConeFor(stats.size) : null;
}

// How far a special aimed at one creature reaches: the feet its text prints
// ("one creature it can see within 30 feet"), else 30, the reach the SRD's
// gazes and rays share.
export function specialReachFeet(stats: Block, ability: MonsterAbility): number {
  const printed = /\bwithin (\d+) feet\b/i.exec(printedTextOf(stats, ability) ?? "");
  return printed ? Math.max(5, Number(printed[1])) : 30;
}

// How many creatures an area catches where no board places anybody: the
// table's rule of thumb for a fight in the theatre of the mind, a cone's
// length in tens of feet, a burst's radius in fives, a line's length in
// thirties, and never fewer than one.
export function unplacedCatch(area: AreaShape | null): number {
  if (!area) {
    return 1;
  }
  const per = area.shape === "cone" ? 10 : area.shape === "line" ? 30 : 5;
  return Math.max(1, Math.ceil(area.feet / per));
}

export type SpecialCatch = {
  // The creatures of the other side it catches, those of its own side, and
  // the squares it walks to get there.
  foes: number;
  allies: number;
  cost: number;
};

// Whether a special is worth the turn. Its own side counts against it one
// for one: it is used when it catches two more of the other side than of its
// own, or everyone still standing against it, or when on the one creature it
// is ahead by it lays a condition or rolls dice worth at least the attacks
// the turn would make instead. Never when it would catch as many of its own
// side as of the other.
export function worthUsing(caught: SpecialCatch, against: { standing: number; average: number; routineAverage: number; condition: boolean }): boolean {
  const ahead = caught.foes - caught.allies;
  if (ahead <= 0) {
    return false;
  }
  if (ahead >= 2 || caught.foes >= against.standing) {
    return true;
  }
  return against.condition || (against.average > 0 && against.average >= against.routineAverage);
}

// Whether placement `a` is the better of two worth using: the one further
// ahead (the other side caught, less its own), then the one that spares more
// of its own side, then the nearer.
export function betterCatch(a: SpecialCatch, b: SpecialCatch): boolean {
  const ahead = (caught: SpecialCatch) => caught.foes - caught.allies;
  if (ahead(a) !== ahead(b)) {
    return ahead(a) > ahead(b);
  }
  if (a.allies !== b.allies) {
    return a.allies < b.allies;
  }
  return a.cost < b.cost;
}

// One creature's row of an area's result, as aoe_damage reports it.
export type SaveRow = {
  target?: unknown;
  save?: unknown;
  success?: unknown;
  damage?: unknown;
  damageApplied?: unknown;
  conditionApplied?: unknown;
  autoFailed?: unknown;
  immune?: unknown;
  dead?: unknown;
  dying?: unknown;
};

function rowWords(row: SaveRow, type: string): string {
  const landed = typeof row.damageApplied === "number" ? row.damageApplied : typeof row.damage === "number" ? row.damage : 0;
  const rolled = typeof row.save === "number" ? ` ${row.save}` : "";
  const outcome = typeof row.immune === "string" ? "is immune to it" : row.autoFailed ? "fails" : row.success ? `saves${rolled ? ` (${rolled.trim()})` : ""}` : `fails${rolled ? ` (${rolled.trim()})` : ""}`;
  const parts = [
    outcome,
    landed > 0 ? `${landed}${type ? ` ${type}` : ""} damage` : "",
    typeof row.conditionApplied === "string" && row.conditionApplied ? row.conditionApplied : "",
  ].filter(Boolean);
  const fate = row.dead ? " and dies" : row.dying ? " and falls" : "";
  return `${String(row.target ?? "a creature")} ${parts.join(", ")}${fate}`;
}

// The line for a special the server played, in the words the attack line
// beside it uses: who used what, the save it forced, and each creature's
// roll, damage and condition.
export function specialLine(input: { name: string; ability: string; save: string; dc: number; type?: string; rows: SaveRow[]; movedTo?: string }): string {
  const walked = input.movedTo ? `moves to ${input.movedTo} and ` : "";
  const rows = input.rows.map((row) => rowWords(row, input.type ?? ""));
  return `${input.name} ${walked}uses ${input.ability} (${input.save.toUpperCase()} save DC ${input.dc}): ${rows.join("; ")}.`;
}
