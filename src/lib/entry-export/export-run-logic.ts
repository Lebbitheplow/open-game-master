import { creatureOf } from "./creature-logic.ts";
import { clearanceOf, EXPORT_FORMAT_INFO, fileStem, uniqueNames, type Clearance, type ExportEntry, type ExportFile, type ExportFormat, type ExportKind } from "./export-entry-logic.ts";
import { fantasyStatblock, improvedInitiativeCreature, improvedInitiativeSpell } from "./flat-export-logic.ts";
import { fivetoolsFile } from "./fivetools-export-logic.ts";
import { foundryActor } from "./foundry-actor-logic.ts";
import { foundryFeat, foundryItem, foundrySpell } from "./foundry-item-logic.ts";
import { homebreweryCreature, homebreweryFeat, homebreweryItem, homebrewerySpell } from "./homebrewery-export-logic.ts";
import { toYaml } from "./yaml-write-logic.ts";
import { zipFiles } from "./zip-write-logic.ts";

// Runs one export: which entries leave and which are refused (their licence)
// or left out (a kind the format does not hold), each one written, and the
// files gathered into one download. Pure; the dialog hands the bytes to the
// browser.

export type ExportContext = { title: string; author: string; now: Date };

export type ExportResult = {
  format: ExportFormat;
  files: ExportFile[];
  included: string[];
  refused: Array<{ name: string; reason: string }>;
  skipped: Array<{ name: string; reason: string }>;
  // What each entry's format had no place for, in plain words.
  lost: Array<{ name: string; what: string[] }>;
};

const KIND_WORDS: Record<ExportKind, string> = { monster: "creatures", spell: "spells", item: "items", feat: "feats", option_pool: "option lists", race: "species", class: "classes", archetype: "subclasses", background: "backgrounds", enhancement: "enhancements", language: "languages", hazard: "hazards" };

type Cleared = { entry: ExportEntry; clearance: Clearance & { ok: true } };

const lore = (entry: ExportEntry) => (typeof entry.data.desc === "string" ? entry.data.desc : "");

export function runExport(format: ExportFormat, entries: ExportEntry[], context: ExportContext): ExportResult {
  const info = EXPORT_FORMAT_INFO[format];
  const result: ExportResult = { format, files: [], included: [], refused: [], skipped: [], lost: [] };
  const cleared: Cleared[] = [];
  for (const entry of entries) {
    if (!info.kinds.includes(entry.kind) || (entry.kind === "monster" && !entry.monster)) {
      result.skipped.push({ name: entry.name, reason: `${info.label} holds no ${KIND_WORDS[entry.kind] ?? `${entry.kind}s`}.` });
      continue;
    }
    const clearance = clearanceOf(entry);
    if (!clearance.ok) {
      result.refused.push({ name: entry.name, reason: clearance.reason });
      continue;
    }
    cleared.push({ entry, clearance });
    result.included.push(entry.name);
  }
  if (!cleared.length) return result;
  const book = context.title;
  const source = context.title || "Open Game Master";
  const note = (name: string, what: string[]) => {
    if (what.length) result.lost.push({ name, what });
  };
  switch (format) {
    case "5etools": {
      const { json, lost } = fivetoolsFile(cleared, context);
      result.lost.push(...lost);
      const stem = context.author ? `${fileStem(context.author, "Author")}; ${fileStem(context.title, "Homebrew")}` : fileStem(context.title, "Homebrew");
      result.files.push({ name: `${stem}.json`, text: `${JSON.stringify(json, null, "\t")}\n` });
      break;
    }
    case "foundry": {
      for (const { entry, clearance } of cleared) {
        const written =
          entry.kind === "monster"
            ? foundryActor(creatureOf(entry.name, entry.monster!.stats, lore(entry)), clearance, book)
            : entry.kind === "spell"
              ? foundrySpell(entry, clearance, book)
              : entry.kind === "item"
                ? foundryItem(entry, clearance, book)
                : foundryFeat(entry, clearance, book);
        note(entry.name, written.lost);
        result.files.push({ name: `fvtt-${entry.kind === "monster" ? "Actor" : "Item"}-${fileStem(entry.name)}.json`, text: `${JSON.stringify(written.value, null, 2)}\n` });
      }
      break;
    }
    case "improved-initiative": {
      for (const { entry, clearance } of cleared) {
        const written = entry.kind === "monster" ? improvedInitiativeCreature(creatureOf(entry.name, entry.monster!.stats, lore(entry)), source, clearance) : improvedInitiativeSpell(entry, source, clearance);
        note(entry.name, written.lost);
        result.files.push({ name: `${fileStem(entry.name)}.json`, text: `${JSON.stringify(written.value, null, 2)}\n` });
      }
      break;
    }
    case "fantasy-statblocks": {
      for (const { entry, clearance } of cleared) {
        const written = fantasyStatblock(creatureOf(entry.name, entry.monster!.stats, lore(entry)), source, clearance);
        note(entry.name, written.lost);
        const comments = [`${entry.name}, exported from Open Game Master.`, ...(clearance.ai ? ["Contains AI-drafted content."] : [])];
        result.files.push({ name: `${fileStem(entry.name)}.yaml`, text: toYaml(written.value as Parameters<typeof toYaml>[0], comments) });
      }
      break;
    }
    case "homebrewery": {
      const blocks = cleared.map(({ entry, clearance }) => {
        const written =
          entry.kind === "monster"
            ? homebreweryCreature(creatureOf(entry.name, entry.monster!.stats, lore(entry)), clearance)
            : entry.kind === "spell"
              ? homebrewerySpell(entry, clearance)
              : entry.kind === "item"
                ? homebreweryItem(entry, clearance)
                : homebreweryFeat(entry, clearance);
        note(entry.name, written.lost);
        return written.value;
      });
      result.files.push({ name: `${fileStem(context.title, "homebrew")}.md`, text: `${blocks.join("\n\n")}\n` });
      break;
    }
  }
  // A PDF is set in the browser, with its typefaces, from the same cleared
  // entries (collection-download.ts), so it has no file here.
  const names = uniqueNames(result.files.map((file) => file.name));
  result.files = result.files.map((file, index) => ({ ...file, name: names[index] }));
  return result;
}

// The one download: the file itself, or a zip of several.
export function downloadOf(result: ExportResult, context: Pick<ExportContext, "title" | "now">): { name: string; bytes: Uint8Array; mime: string } | null {
  if (!result.files.length) return null;
  if (result.files.length === 1) {
    const [file] = result.files;
    return { name: file.name, bytes: new TextEncoder().encode(file.text), mime: EXPORT_FORMAT_INFO[result.format].mime };
  }
  return { name: `${fileStem(context.title, "export")}-${result.format}.zip`, bytes: zipFiles(result.files, context.now), mime: "application/zip" };
}
