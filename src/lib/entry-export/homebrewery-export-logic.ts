import { modOf, signed, type ExportCreature } from "./creature-logic.ts";
import { AI_LINE, type Clearance, type ExportEntry, type Written } from "./export-entry-logic.ts";
import { featWords, itemLines, itemWords, paragraphs, spellWords } from "./entry-text-logic.ts";
import { actionLine } from "./action-text-logic.ts";
import { actionsOf } from "./foundry-actions-logic.ts";

// A feature's actions as lines of words: Markdown has no place to roll them.
const actionLines = (data: Record<string, unknown>): string[] => actionsOf(data).flatMap((action) => [`***${action.name}.*** ${actionLine(action).slice(action.name.length + 1).trim()}`, ""]);

// Homebrewery's Markdown, in the snippet styles its editor inserts: a
// creature in a `{{monster,frame ...}}` block (its V3 renderer), a spell or
// an item as a small heading, an italic line under it and its labelled
// lines. Several entries are one document, a page break between creatures.
// Every block ends on its licence notice and the model's part, set small
// under it. Pure.

const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;

function tail(clearance: Clearance & { ok: true }): string[] {
  const lines = [clearance.notice, clearance.ai ? AI_LINE : ""].filter(Boolean);
  return lines.length ? ["", ...lines.map((line) => `<sub>${line}</sub>`)] : [];
}

const entryLine = (entry: { name: string; text: string }) => (entry.name ? `***${entry.name}.*** ${entry.text}` : entry.text).replace(/(Melee|Ranged|Melee or Ranged) (Weapon|Spell) Attack:/g, "*$1 $2 Attack:*").replace(/\bHit:/g, "*Hit:*");

export function homebreweryCreature(creature: ExportCreature, clearance: Clearance & { ok: true }): Written<string> {
  const kind = `${creature.size} ${creature.type}${creature.subtype ? ` (${creature.subtype})` : ""}`;
  const lines = [
    "{{monster,frame",
    `## ${creature.name}`,
    `*${creature.alignment ? `${kind}, ${creature.alignment}` : kind}*`,
    "___",
    `**Armor Class** :: ${creature.ac}`,
    `**Hit Points** :: ${creature.hp}${creature.hitDice ? ` (${creature.hitDice})` : ""}`,
    `**Speed** :: ${creature.speedText}`,
    "___",
    `|${ABILITIES.map((ability) => ability.toUpperCase()).join("|")}|`,
    `|${ABILITIES.map(() => ":---:").join("|")}|`,
    `|${ABILITIES.map((ability) => `${creature.abilities[ability]} (${signed(modOf(creature.abilities[ability]))})`).join("|")}|`,
    "___",
  ];
  const detail = (label: string, text: string) => text && lines.push(`**${label}** :: ${text}`);
  detail("Saving Throws", Object.entries(creature.saves).map(([ability, mod]) => `${ability.charAt(0).toUpperCase()}${ability.slice(1)} ${signed(mod)}`).join(", "));
  detail("Skills", Object.entries(creature.skills).map(([skill, mod]) => `${skill.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())} ${signed(mod)}`).join(", "));
  detail("Damage Vulnerabilities", creature.vulnerable);
  detail("Damage Resistances", creature.resist);
  detail("Damage Immunities", creature.immune);
  detail("Condition Immunities", creature.conditionImmune);
  detail("Senses", [...Object.entries(creature.senses).map(([sense, feet]) => `${sense} ${feet} ft.`), `passive Perception ${creature.passive}`].join(", "));
  detail("Languages", creature.languages || "—");
  detail("Challenge", `${creature.crText} (${creature.xp.toLocaleString("en-US")} XP)`);
  lines.push("___");
  creature.traits.forEach((entry, index) => {
    if (index) lines.push(":");
    lines.push(entryLine(entry));
  });
  const section = (title: string, entries: Array<{ name: string; text: string }>, intro = "") => {
    if (!entries.length) return;
    lines.push(`### ${title}`);
    if (intro) lines.push(intro, ":");
    entries.forEach((entry, index) => {
      if (index) lines.push(":");
      lines.push(entryLine(entry));
    });
  };
  section("Actions", creature.actions);
  section("Bonus Actions", creature.bonus);
  section("Reactions", creature.reactions);
  section("Legendary Actions", creature.legendary, creature.legendaryIntro);
  section("Lair Actions", creature.lair);
  lines.push("}}");
  if (creature.lore) lines.push("", ...paragraphs(creature.lore).flatMap((part) => [part, ""]));
  lines.push(...tail(clearance));
  return { value: lines.join("\n").replace(/\n{3,}/g, "\n\n"), lost: [] };
}

export function homebrewerySpell(entry: ExportEntry, clearance: Clearance & { ok: true }): Written<string> {
  const words = spellWords(entry.data);
  const lines = [
    `#### ${entry.name}`,
    `*${words.line}*`,
    "___",
    `- **Casting Time:** ${words.castingTime}`,
    `- **Range:** ${words.range}`,
    `- **Components:** ${words.components}`,
    `- **Duration:** ${words.duration}`,
    "",
    ...paragraphs(words.desc).flatMap((part) => [part, ""]),
    ...(words.higher ? [`***At Higher Levels.*** ${words.higher}`] : []),
    ...tail(clearance),
  ];
  return { value: lines.join("\n").trimEnd(), lost: [] };
}

export function homebreweryItem(entry: ExportEntry, clearance: Clearance & { ok: true }): Written<string> {
  const words = itemWords(entry.data);
  const labelled = itemLines(words).map((line) => `- **${line.label}:** ${line.text}`);
  const lines = [`#### ${entry.name}`, `*${words.line}*`, ":", ...(labelled.length ? [...labelled, ""] : []), ...paragraphs(words.desc).flatMap((part) => [part, ""]), ...actionLines(entry.data), ...tail(clearance)];
  return { value: lines.join("\n").trimEnd(), lost: actionsOf(entry.data).length ? ["Its actions are written as text: the page rolls none of them."] : [] };
}

export function homebreweryFeat(entry: ExportEntry, clearance: Clearance & { ok: true }): Written<string> {
  const words = featWords(entry.data);
  const lines = [`#### ${entry.name}`, ...(words.prerequisite ? [`*Prerequisite: ${words.prerequisite}*`] : []), ":", ...paragraphs(words.desc).flatMap((part) => [part, ""]), ...(words.uses ? [words.uses, ""] : []), ...actionLines(entry.data), ...tail(clearance)];
  return { value: lines.join("\n").trimEnd(), lost: actionsOf(entry.data).length ? ["Its actions are written as text: the page rolls none of them."] : [] };
}
