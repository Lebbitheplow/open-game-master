import { parseMonster } from "@/lib/bestiary/statblock";
import { checkMonsterDraft, describeMonster, MONSTER_NAME_MAX, type MonsterDraft } from "@/lib/bestiary/monster-draft";
import { srdStats } from "@/lib/pdf-import/equivalents";
import { GUESS_FLOOR, guessCreatures, matchOptions } from "@/lib/pdf-import/match-logic";
import { isSrdCreature, matchCreature, matchItem, matchSpell, srdAvailable, srdCreatures } from "@/lib/pdf-import/srd-match";
import { itemData, playable, spellData } from "@/lib/paste-import/paste";
import { normalizeHomebrewData } from "@/lib/homebrew/gear";
import { serverPublishedNameProblem } from "@/lib/homebrew/published-names-server";
import { spellFactsFor } from "@/lib/characters/catalog";
import { dieForTable, normalizeRollEntries } from "@/lib/dm/roll-table-logic";
import type { HomebrewKind } from "@/lib/schemas/homebrew";
import type { PrintedMonster } from "@/lib/pdf-import/statblock-text-logic";
import type { ForeignEntry } from "@/lib/format-import/format-logic";
import { KIND_LABELS, type EntryReview } from "@/lib/format-import/review-logic";
import { srdOptionNamed } from "@/lib/format-import/srd-options-logic";
import { engineFeatNamed } from "@/lib/srd/feat-effects";

// The server's half of "Import from a file": each entry the page read
// (format-logic.ts) checked by the same code the paste uses
// (src/lib/paste-import/paste.ts) and set beside SRD 5.1. A creature is
// checked by the bestiary's own check and offered its closest SRD 5.1
// creatures; a spell or an item the SRD has by name says so; every other
// kind is held to the Homebrew editor's normalizer. Nothing is stored here:
// the ticked entries become a workshop bundle in the page.

const ORDINAL = ["cantrip", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th"];

// A spell the table can read by name: SRD 5.1's, the pack's or one on the
// GM's own shelf. A lookup that fails says nothing rather than sinking the
// creature that named it.
function knownSpell(name: string, userId: string, available: boolean): boolean {
  try {
    return Boolean(spellFactsFor(name, [userId]) || (available && matchSpell(name)));
  } catch {
    return true;
  }
}

function reviewMonster(entry: ForeignEntry, srd: string | null | undefined, userId: string): EntryReview {
  const printed = entry.monster as PrintedMonster;
  const notes: string[] = [];
  const name = entry.name.slice(0, MONSTER_NAME_MAX);
  const available = srdAvailable();
  const hit = available ? matchCreature(name) : null;
  const named = hit && hit.via !== "within" ? hit.entry.name : null;
  const basedHit = available && entry.basedOn ? matchCreature(entry.basedOn) : null;
  const based = basedHit && basedHit.via !== "within" ? basedHit.entry.name : null;
  const guesses = available
    ? guessCreatures({ name, type: printed.type ?? "", size: printed.size ?? "", cr: printed.cr || null, text: (printed.special_abilities ?? []).map((ability) => ability.desc).join(" ") }, srdCreatures()).filter((guess) => guess.score >= GUESS_FLOOR)
    : [];
  const suggested = based ?? named ?? guesses[0]?.candidate.name ?? null;
  // What it plays as unless the GM says: the SRD creature a copy is built
  // on when it carries no numbers of its own, and the SRD creature of its
  // name for a 2024 printing of one; else its own numbers.
  const ownNumbers = Boolean(printed.armor_class && printed.hit_points);
  const fallback = !ownNumbers && based ? based : entry.edition === "2024" && named ? named : null;
  const chosenName = srd === undefined ? fallback : srd;
  const chosen = chosenName && available && isSrdCreature(chosenName) ? chosenName : null;
  let draft: MonsterDraft | null = null;
  if (chosen) {
    const stats = srdStats(chosen);
    const checked = stats ? checkMonsterDraft({ name, ...stats.stats }) : null;
    if (checked && !("error" in checked)) {
      draft = checked.draft;
      notes.push(`Plays as the SRD 5.1 ${chosen}, under its own name.`);
    }
  }
  // A copy that carries no numbers of its own, of a creature this server
  // cannot play, is no creature yet: the GM picks what it plays as.
  if (!draft && !ownNumbers) {
    const match: EntryReview["match"] = { suggested, how: based ? "based" : named ? "name" : suggested ? "guess" : "none", options: available ? matchOptions(suggested, guesses, srdCreatures(), 6) : [], current: null };
    const problem = entry.basedOn
      ? `It has no numbers of its own, and ${entry.basedOn}, which it copies, is not an SRD 5.1 creature on this server. Pick what it plays as under Match to SRD 5.1, or bring in the file that holds ${entry.basedOn}.`
      : "It has no Armor Class or hit points to play with.";
    return { id: entry.id, kind: "monster", name, summary: "", ok: false, problem, notes, ticked: false, match };
  }
  if (!draft) draft = playable(name, parseMonster(printed as unknown as Record<string, unknown>, printed.cr || 0), notes);
  if (named && !chosen && entry.edition !== "2024") notes.push(`The SRD 5.1 has a ${named}. Keep these numbers, or pick it under Match to SRD 5.1.`);
  // The spells its text names that neither SRD 5.1 nor the GM's shelf has.
  // The page leaves out the spells the same file brings.
  const unknownSpells = (entry.refs?.spell ?? []).filter((spell) => !knownSpell(spell, userId, available));
  if (unknownSpells.length) notes.push(`It names spells that are not in SRD 5.1 or on your shelf: ${unknownSpells.slice(0, 6).join(", ")}${unknownSpells.length > 6 ? ` and ${unknownSpells.length - 6} more` : ""}. Bring them in from the same file, or the table reads them as words.`);
  const match: EntryReview["match"] = { suggested, how: based ? "based" : named ? "name" : suggested ? "guess" : "none", options: available ? matchOptions(suggested, guesses, srdCreatures(), 6) : [], current: chosen };
  if (!draft) {
    return { id: entry.id, kind: "monster", name, summary: "", ok: false, problem: notes.shift() ?? "These numbers do not make a creature a fight can play.", notes, ticked: false, match };
  }
  return {
    id: entry.id,
    kind: "monster",
    name,
    summary: [describeMonster(draft), printed.type].filter(Boolean).join(", "),
    ok: true,
    notes,
    // A 2024 printing of a creature the SRD 5.1 already has is the books'
    // own: left unticked, so nothing is doubled unless the GM wants it.
    ticked: !(entry.edition === "2024" && named),
    match,
    monster: { stats: draft.stats, desc: (printed.desc ?? "").slice(0, 8_000), extraDamagePerRound: draft.extraDamagePerRound },
  };
}

// A name the published books keep for their own takes "Variant", as the
// paste names it.
function freeOfPublished(kind: string, name: string, notes: string[]): string {
  if (!serverPublishedNameProblem(kind, name)) return name;
  const renamed = `${name} Variant`.slice(0, 80);
  notes.push(`Named "${renamed}" so it does not take the published ${KIND_LABELS[kind as keyof typeof KIND_LABELS]?.one ?? kind}'s name.`);
  return renamed;
}

function homebrewReview(entry: ForeignEntry, kind: NonNullable<EntryReview["homebrew"]>["kind"], data: Record<string, unknown>, notes: string[], summary: string, found?: string): EntryReview {
  const name = freeOfPublished(kind, entry.name.slice(0, 80), notes);
  // The books' own name, found in SRD 5.1 or by the published names a save
  // refuses: a 2024 printing of it is the books' entry again.
  const published = found ?? (name !== entry.name.slice(0, 80) ? entry.name : undefined);
  const normalized = normalizeHomebrewData(kind, data, name);
  if ("error" in normalized) {
    return { id: entry.id, kind: entry.kind, name, summary, ok: false, problem: normalized.error, notes, ticked: false, ...(published ? { published } : {}) };
  }
  // What the books already have under its name is left unticked: a
  // compendium often carries the whole SRD beside its own entries, and the
  // table already has those.
  const doubled = Boolean(published);
  if (doubled && !found) notes.push(`The books already have ${published}; this ${entry.edition === "2024" ? "2024 printing" : "copy"} is left unticked. Tick it to keep it as your own.`);
  return { id: entry.id, kind: entry.kind, name, summary, ok: true, notes, ticked: !doubled, homebrew: { kind, name, data: normalized.data }, ...(published ? { published } : {}) };
}

function reviewSpell(entry: ForeignEntry): EntryReview {
  const spell = entry.spell!;
  const notes: string[] = [];
  const hit = srdAvailable() ? matchSpell(entry.name) : null;
  const published = hit && hit.via !== "within" ? hit.entry.name : undefined;
  if (published) notes.push(entry.edition === "2024" ? `The SRD 5.1 has ${published}, which the table already casts. Tick it to keep this printing as your own.` : `This is the SRD 5.1 spell ${published}, which the table already casts, so it is left unticked. Tick it to keep this copy as your own.`);
  const data = {
    ...spellData(spell, entry.name),
    ...(spell.materialCostGp ? { materialCostGp: spell.materialCostGp } : {}),
    ...(spell.materialConsumed ? { materialConsumed: true } : {}),
  };
  const level = Math.max(0, Math.min(9, Number(spell.level) || 0));
  const summary = level ? `${ORDINAL[level]}-level ${spell.school || "spell"}` : `${spell.school || "spell"} cantrip`;
  return homebrewReview(entry, "spell", data, notes, summary, published);
}

function reviewItem(entry: ForeignEntry): EntryReview {
  const item = entry.item!;
  const notes: string[] = [];
  const hit = srdAvailable() ? matchItem(entry.name) : null;
  const published = hit && hit.via !== "within" && hit.via !== "family" ? hit.entry.name : undefined;
  if (published) notes.push(entry.edition === "2024" ? `The SRD 5.1 has ${published}. Tick it to keep this printing as your own.` : `The SRD 5.1 has ${published}, so this copy is left unticked. Tick it to keep it as your own.`);
  const data = itemData(item);
  // A weapon or armour of its own, when it is not built on an SRD one.
  if (!data.weapon && item.weapon) data.weapon = { ...item.weapon };
  if (!data.armor && item.armor) data.armor = { ...item.armor };
  if (data.weapon && data.itemKind === "gear") data.itemKind = "weapon";
  const summary = [item.rarity, item.type || (item.itemKind === "magic_item" ? "magic item" : item.itemKind)].filter(Boolean).join(" ");
  const review = homebrewReview(entry, "item", data, notes, summary, published);
  if (review.ok || (!item.weapon && !item.armor)) return review;
  // Its weapon or armour numbers do not hold: it comes as words, which the
  // GM fixes in the editor.
  const plain = { ...data };
  delete plain.weapon;
  delete plain.armor;
  if (plain.itemKind === "weapon" || plain.itemKind === "armor") plain.itemKind = "gear";
  const words = homebrewReview(entry, "item", plain, [...notes, `Its ${item.weapon ? "weapon" : "armor"} numbers could not be used (${review.problem}); it comes as words.`], summary, published);
  return words;
}

function reviewTable(entry: ForeignEntry): EntryReview {
  const entries = normalizeRollEntries(entry.rows ?? []);
  const name = entry.name.slice(0, 120);
  if (!entries.length) return { id: entry.id, kind: "table", name, summary: "", ok: false, problem: "It has no rows a die can land on.", notes: [], ticked: false };
  return { id: entry.id, kind: "table", name, summary: `d${dieForTable(entries)}, ${entries.length} row${entries.length === 1 ? "" : "s"}`, ok: true, notes: [], ticked: true, table: { name, entries } };
}

// A feat, background, species, option pool, class or subclass, set beside SRD 5.1: one
// the builder already offers under its name is left unticked, and a feat
// the engines run by its name keeps that feat's rules if the GM keeps it.
function reviewOption(entry: ForeignEntry, kind: "feat" | "background" | "race" | "option_pool" | "class" | "archetype"): EntryReview {
  const notes: string[] = [];
  let data = entry.data ?? {};
  // "subclass of Fighter": an SRD class's id read as its name.
  const parent = String(data.classSlug ?? "").replace(/^homebrew:@class:/, "");
  const options = Array.isArray(data.options) ? data.options.length : 0;
  const summary =
    kind === "archetype"
      ? `subclass of ${parent.charAt(0).toUpperCase()}${parent.slice(1)}`
      : kind === "option_pool"
        ? `${options} option${options === 1 ? "" : "s"} of ${String(data.noun ?? "")}`
        : KIND_LABELS[kind].one;
  const feat = kind === "feat" ? engineFeatNamed(entry.name) : null;
  const found = feat ?? srdOptionNamed(kind, entry.name) ?? undefined;
  if (feat) {
    data = { ...data, runsAs: feat };
    notes.push(`The engines already run the feat ${feat}, so this copy is left unticked. Tick it to keep it as your own: it runs as ${feat}.`);
  } else if (found) {
    notes.push(`The SRD 5.1 already has the ${KIND_LABELS[kind].one} ${found}, which the character builder offers, so this copy is left unticked. Tick it to keep it as your own.`);
  }
  return homebrewReview(entry, kind, data, notes, summary, found);
}

export function reviewEntry(entry: ForeignEntry, options: { srd?: string | null; userId: string }): EntryReview {
  try {
    switch (entry.kind) {
      case "monster":
        if (!entry.monster) break;
        return reviewMonster(entry, options.srd, options.userId);
      case "spell":
        if (!entry.spell) break;
        return reviewSpell(entry);
      case "item":
        if (!entry.item) break;
        return reviewItem(entry);
      case "table":
        return reviewTable(entry);
      default:
        return reviewOption(entry, entry.kind);
    }
  } catch (error) {
    // One entry that trips the checks never stops the rest of the file.
    console.warn("[format-import] an entry could not be checked", entry.kind, error);
  }
  return { id: entry.id, kind: entry.kind, name: entry.name.slice(0, 120), summary: "", ok: false, problem: "It could not be read into a workshop entry.", notes: [], ticked: false };
}
