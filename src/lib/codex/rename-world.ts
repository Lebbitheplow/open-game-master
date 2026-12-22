import { getWorldDoc, hasWorldDoc, saveWorldDoc } from "@/lib/db/world-forge";
import type { RenameChange } from "@/lib/codex/rename-logic";
import type { WorldDoc } from "@/lib/worldforge/model";
import { readDocText, writeDocText } from "@/lib/worldforge/rename-texts";

// The WorldForge document is one stored value, not rows: a change to it names
// this table, the text's address in the document as its id and the field as
// its column (src/lib/worldforge/rename-texts.ts), and is written to that one
// field of the document.
export const WORLD = "world_forge";

// The document while a rename or an undo is being written: read once, each
// text set in place, kept once at the end, inside the same transaction as
// the rows.
export function worldSession(campaignId: string) {
  let doc: WorldDoc | null = null;
  let dirty = false;
  const open = () => (doc ??= getWorldDoc(campaignId));
  return {
    read: (change: Pick<RenameChange, "id" | "column">) => (hasWorldDoc(campaignId) ? readDocText(open(), change.id, change.column) : null),
    write(change: Pick<RenameChange, "id" | "column">, value: string) {
      if (!hasWorldDoc(campaignId) || !writeDocText(open(), change.id, change.column, value)) {
        throw new Error(`A rename may not write the world's ${change.id} ${change.column}.`);
      }
      dirty = true;
    },
    save() {
      if (dirty && doc) saveWorldDoc(campaignId, doc);
      return dirty;
    },
  };
}
export type WorldSession = ReturnType<typeof worldSession>;
