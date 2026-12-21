import { detectFormat, FILE_FORMAT_LABELS, FILE_LIMITS, FileRefusal, nextTask, type FileFormat, type FileRead, type Pause } from "./format-logic.ts";
import { readFiveTools } from "./fivetools-logic.ts";
import { readImprovedInitiative } from "./improved-initiative-logic.ts";
import { readFightClub } from "./fight-club-logic.ts";
import { readFantasyStatblocks } from "./fantasy-statblocks-logic.ts";

// One door for every format: the file's text, its format found from its
// name and its first characters, then read by that format's reader with a
// pause every few entries so a file of hundreds of creatures never holds
// the page. Null when the text is none of these (a workshop bundle, which
// the bundle import reads as it always did). Pure.

const READERS: Record<FileFormat, (fileName: string, text: string, pause: Pause) => Promise<FileRead>> = {
  "5etools": readFiveTools,
  "improved-initiative": readImprovedInitiative,
  "fight-club": readFightClub,
  "fantasy-statblocks": readFantasyStatblocks,
};

// The file types the picker offers, beside a workshop bundle's .json.
export const FILE_ACCEPT = ".json,.xml,.yaml,.yml,.md,application/json,text/xml,application/xml";

export async function readImportFile(fileName: string, text: string, pause: Pause = nextTask): Promise<FileRead | null> {
  if (text.length > FILE_LIMITS.bytes) throw new FileRefusal(`That file is larger than ${FILE_LIMITS.bytes / 1024 / 1024} MB. Split it and import the parts.`);
  const format = detectFormat(fileName, text);
  if (!format) return null;
  return READERS[format](fileName, text, pause);
}

export function formatLabel(format: FileFormat): string {
  return FILE_FORMAT_LABELS[format];
}
