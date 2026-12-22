import { parseMonster, type EnemyStats } from "@/lib/bestiary/statblock";
import { checkMonsterDraft, describeMonster, readMonster, type MonsterDraft, type MonsterReadout } from "@/lib/bestiary/monster-draft";
import { isValidExpression } from "@/lib/dice";
import { conversionNote, srdStats } from "@/lib/pdf-import/equivalents";
import { SYSTEM_LABELS } from "@/lib/pdf-import/foreign-statblock-logic";
import { GUESS_FLOOR, guessCreatures, matchOptions, type MatchOption } from "@/lib/pdf-import/match-logic";
import { isSrdCreature, matchCreature, matchItem, matchSpell, srdAvailable, srdCreatures } from "@/lib/pdf-import/srd-match";
import type { PrintedMonster } from "@/lib/pdf-import/statblock-text-logic";
import { normalizeHomebrewData } from "@/lib/homebrew/gear";
import { serverPublishedNameProblem } from "@/lib/homebrew/published-names-server";
import { engineSpellNamed } from "@/lib/srd/spell-facts";
import { SRD_WEAPONS } from "@/lib/srd/weapons";
import { SRD_ARMOR } from "@/lib/srd/armor";
import { textKey } from "@/lib/language/text-logic";
import { importedProvenance, IMPORT_FORMATS, type Provenance } from "@/lib/provenance/provenance-logic";
import { readPaste, type PasteKind, type PasteLine } from "@/lib/paste-import/paste-logic";
import type { PastedItem, PastedSpell } from "@/lib/paste-import/spell-item-text-logic";

// The server half of "Paste a stat block" (paste-logic.ts reads the text):
// what was read, turned into the draft the editor for its kind opens, and
// set beside SRD 5.1. A creature is checked by the bestiary's own check and
// offered its closest SRD 5.1 creatures, as the PDF import's Match to SRD
// 5.1 offers them; the author keeps the pasted numbers or takes an SRD
// creature's. A spell or an item the SRD has by name runs as the SRD's.
// Nothing here is stored: the draft opens unsaved, with its provenance.

export type PasteMatch = {
  // The SRD creature the name is, or the closest guess, or null.
  suggested: string | null;
  how: "name" | "guess" | "none";
  options: MatchOption[];
  // What the draft's numbers are now: an SRD creature's, or null for the
  // pasted ones.
  current: string | null;
};

export type PastePreview = {
  kind: PasteKind;
  guessed: PasteKind;
  name: string;
  lines: PasteLine[];
  // Plain-word notes on what to check.
  notes: string[];
  provenance: Provenance;
  // A creature, as the bestiary's editor opens it.
  monster?: { draft: MonsterDraft; desc: string; readout: MonsterReadout; summary: string };
  match?: PasteMatch;
  // A spell or an item, as the Homebrew editor opens it.
  entry?: { kind: "spell" | "item"; name: string; data: Record<string, unknown> };
  // The SRD 5.1 entry of this name, for a spell or an item: the author can
  // start from it instead.
  published?: string;
};

// The bestiary's check on numbers read from text; an attack whose dice
// cannot be rolled is left as words rather than losing the whole block
// (as the PDF import's equivalents.ts does).
export function playable(name: string, stats: EnemyStats, notes: string[]): MonsterDraft | null {
  const first = checkMonsterDraft({ name, ...stats });
  if (!("error" in first)) return first.draft;
  const kept = (stats.attacks ?? []).filter((attack) => attack.name && attack.damage && isValidExpression(attack.damage));
  const dropped = (stats.attacks ?? []).length - kept.length;
  const second = checkMonsterDraft({ name, ...stats, attacks: kept, specials: undefined });
  if ("error" in second) {
    notes.push(`These numbers do not make a creature a fight can play (${second.error}). Fix the lines marked below and it is read again.`);
    return null;
  }
  if (dropped) notes.push(`${dropped} attack${dropped === 1 ? "" : "s"} could not be read into dice and ${dropped === 1 ? "is" : "are"} kept as words.`);
  return second.draft;
}

const ORDINAL = ["cantrip", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th"];

export function spellData(spell: PastedSpell, name: string): Record<string, unknown> {
  const runsAs = engineSpellNamed(name);
  return {
    desc: spell.desc,
    higher_level: spell.higher_level,
    level: spell.level,
    school: spell.school,
    classes: spell.classes,
    casting_time: spell.casting_time,
    range: spell.range,
    components: spell.components,
    duration: spell.duration,
    ...(spell.material ? { material: spell.material } : {}),
    ...(spell.concentration ? { concentration: true } : {}),
    ...(spell.ritual ? { ritual: true } : {}),
    // A spell the engine already casts under this name is cast as that one.
    ...(runsAs ? { runsAs } : {}),
  };
}

export function itemData(item: PastedItem): Record<string, unknown> {
  const data: Record<string, unknown> = {
    desc: item.desc,
    itemKind: item.itemKind,
    rarity: item.rarity,
    cost: item.cost,
    ...(item.weight !== null ? { weight: item.weight } : {}),
  };
  const base = textKey(item.base);
  if (item.itemKind === "weapon") {
    const weapon = SRD_WEAPONS.find((entry) => textKey(entry.name) === base);
    if (weapon) data.weapon = { base: weapon.name, category: weapon.category, kind: weapon.kind, damage: weapon.damage, properties: weapon.properties ?? [], ...(weapon.rangeFt ? { rangeFt: weapon.rangeFt } : {}), ...(weapon.longRangeFt ? { longRangeFt: weapon.longRangeFt } : {}) };
    if (item.bonus) data.weaponRiders = { bonus: item.bonus };
  }
  if (item.itemKind === "armor") {
    const armor = SRD_ARMOR.find((entry) => textKey(entry.name) === base || textKey(entry.name) === textKey(`${item.base} armor`));
    if (armor) data.armor = { ...armor };
    if (item.acBonus) data.armorRiders = { bonus: item.acBonus };
  }
  // Effects the editor holds, from the plain phrasings only.
  const effects: Array<Record<string, unknown>> = [];
  if (item.acBonus && item.itemKind !== "armor") effects.push({ kind: "ac_bonus", amount: item.acBonus });
  if (item.saveBonus) effects.push({ kind: "save_bonus", amount: item.saveBonus });
  if (item.resistances.length) effects.push({ kind: "resistance", types: item.resistances });
  if (item.itemKind === "magic_item" || item.rarity) {
    data.itemKind = item.itemKind === "gear" ? "magic_item" : item.itemKind;
    data.requiresAttunement = item.requiresAttunement;
    data.effects = effects;
  }
  return data;
}

export function pastePreview(input: { text: string; kind?: PasteKind; srd?: string | null; at?: string }): PastePreview {
  const read = readPaste(input.text, input.kind);
  const notes: string[] = [];
  const provenance = importedProvenance({ format: IMPORT_FORMATS.paste, at: input.at });
  const base = { kind: read.kind, guessed: read.guessed, name: read.name, lines: read.lines, notes, provenance };
  if (!read.name) notes.push("Start with the name on a line of its own.");

  if (read.kind === "monster") {
    const printed: PrintedMonster | null = read.monster;
    if (!printed) {
      notes.push("No stat block was found. A creature's block needs at least its name, its Armor Class and its hit points.");
      return base;
    }
    const name = printed.name.slice(0, 80);
    const foreign = read.system === "bx" || read.system === "pathfinder";
    if (foreign) notes.push(conversionNote(read.system, true));
    if (read.system === "5e-2024") notes.push(`Printed for ${SYSTEM_LABELS["5e-2024"]}: its lines are read as SRD 5.1's. Check its numbers.`);
    // The SRD 5.1 creature it is, by name, or its closest guesses.
    const available = srdAvailable();
    const hit = available ? matchCreature(name) : null;
    const named = hit && hit.via !== "within" ? hit.entry.name : null;
    const guesses = available ? guessCreatures({ name, type: printed.type, size: printed.size, cr: printed.cr || null, text: printed.special_abilities.map((entry) => entry.desc).join(" ") }, srdCreatures()).filter((guess) => guess.score >= GUESS_FLOOR) : [];
    const suggested = named ?? guesses[0]?.candidate.name ?? null;
    const chosen = input.srd && available && isSrdCreature(input.srd) ? input.srd : null;
    const match: PasteMatch = {
      suggested,
      how: named ? "name" : suggested ? "guess" : "none",
      options: available ? matchOptions(suggested, guesses, srdCreatures(), 6) : [],
      current: chosen,
    };
    let draft: MonsterDraft | null = null;
    if (chosen) {
      const srd = srdStats(chosen);
      const checked = srd ? checkMonsterDraft({ name, ...srd.stats }) : null;
      if (checked && !("error" in checked)) {
        draft = checked.draft;
        notes.push(`Plays as the SRD 5.1 ${chosen}, under the pasted name.`);
      }
    }
    if (!draft) draft = playable(name, parseMonster(printed as unknown as Record<string, unknown>, printed.cr), notes);
    if (!draft) return { ...base, match };
    if (named && !chosen) notes.push(`The SRD 5.1 has a ${named}. Keep the pasted numbers, or pick it under Match to SRD 5.1.`);
    const desc = printed.desc.slice(0, 8_000);
    return { ...base, name, match, monster: { draft, desc, readout: readMonster(draft), summary: describeMonster(draft) } };
  }

  if (read.kind === "spell" && read.spell) {
    let name = read.name || "Pasted spell";
    const hit = srdAvailable() ? matchSpell(name) : null;
    const published = hit && hit.via !== "within" ? hit.entry.name : undefined;
    const data = spellData(read.spell, name);
    if (published) notes.push(`This is the SRD 5.1 spell ${published}; the table casts it as the SRD's.`);
    const refused = serverPublishedNameProblem("spell", name);
    if (refused) {
      name = `${name} Variant`.slice(0, 80);
      notes.push(`Named "${name}" so it does not take the published spell's name.`);
    }
    if (!read.spell.desc) notes.push("No description was found under the spell's lines.");
    const normalized = normalizeHomebrewData("spell", data, name);
    if ("error" in normalized) notes.push(normalized.error);
    notes.push(`Read as a ${ORDINAL[read.spell.level] ?? "1st"}${read.spell.level ? "-level" : ""} ${read.spell.school} spell.`);
    return { ...base, name, entry: { kind: "spell", name, data: "data" in normalized ? normalized.data : data }, ...(published ? { published } : {}) };
  }

  if (read.kind === "item" && read.item) {
    let name = read.name || "Pasted item";
    const hit = srdAvailable() ? matchItem(name) : null;
    const published = hit && hit.via !== "within" && hit.via !== "family" ? hit.entry.name : undefined;
    if (published) notes.push(`The SRD 5.1 has ${published}.`);
    const refused = serverPublishedNameProblem("item", name);
    if (refused) {
      name = `${name} Variant`.slice(0, 80);
      notes.push(`Named "${name}" so it does not take the published item's name.`);
    }
    const data = itemData(read.item);
    if (read.item.base && !data.weapon && !data.armor && read.item.itemKind !== "magic_item") {
      notes.push(`"${read.item.base}" is not a weapon or armor the SRD 5.1 has: pick its base in the editor.`);
    }
    const normalized = normalizeHomebrewData("item", data, name);
    if ("error" in normalized) notes.push(normalized.error);
    return { ...base, name, entry: { kind: "item", name, data: "data" in normalized ? normalized.data : data }, ...(published ? { published } : {}) };
  }
  return base;
}
