import type { ExportItem } from "@/lib/export/export-model";
import type { T } from "@/lib/export/export-sections-logic";
import type { ExportReader, ExportScope } from "@/lib/export/export-collect";

// The seam the session recaps plug into (the session-recaps work: stored
// recaps per campaign and session, read through its own module). Until a
// server has them this answers null, and the export's checklist leaves the
// row out rather than offering a section that can never fill.
//
// When the recaps land, this returns one item per session in the scope, in
// order: heading "Session N", meta the date played, body "Where we left
// off" then "The full story", bullets "In short". A player's copy reads the
// recap written for that player (their own deeds, then the table's); the
// GM's copy reads the GM version. Nothing else in the export changes.
type RecapItems = (campaignId: string, reader: ExportReader, scope: ExportScope, t: T) => ExportItem[] | null;

export const sessionRecapItems: RecapItems = () => null;
