// A block of the game state in its parts: a line that opens it, sections of
// entries under a heading each, and a line that closes it.
//
// A local narrator whose server keeps a slot for the table reads what of a
// block rides whatever is said (the pinned lore, the house rules that are
// always on) before the transcript, and what the table's last lines picked
// beyond that after it (src/lib/dm/prompt.ts nowLast). Told apart on the
// rendered text, an entry of more than one line was cut up: its first line
// kept, the rest dropped or taken for a heading, a secret's second line said
// with no mark. An entry is a rule or an article as its author wrote it, with
// its own line breaks, so the blocks say what their parts are and an entry
// goes whole or not at all. Pure.

export type BlockParts = {
  // Said before the first section when the block has one (a legend).
  lead?: string;
  sections: Array<{ heading: string; entries: string[] }>;
  // Said after the last entry (what was left out for room).
  closing?: string;
};

export function blockText(parts: BlockParts): string {
  return [parts.lead ?? "", ...parts.sections.flatMap((section) => [section.heading, ...section.entries]), parts.closing ?? ""].filter(Boolean).join("\n");
}

// What `full` holds beyond `stood`: each entry `stood` lacks, whole, under
// the heading of its own section (which says whose it is and how to use it),
// the lead when it is another, and the closing line when it is another. ""
// when there is nothing more.
export function partsBeyond(full: BlockParts, stood: BlockParts): string {
  const known = new Set(stood.sections.flatMap((section) => section.entries));
  const lines: string[] = [];
  for (const section of full.sections) {
    const added = section.entries.filter((entry) => !known.has(entry));
    if (added.length) {
      lines.push(...(section.heading ? [section.heading] : []), ...added);
    }
  }
  const closing = full.closing && full.closing !== stood.closing ? full.closing : "";
  if (!lines.length && !closing) {
    return "";
  }
  if (!lines.length) {
    // The closing line alone still says of what it speaks.
    const heading = full.sections.at(-1)?.heading ?? "";
    return [heading, closing].filter(Boolean).join("\n");
  }
  const lead = full.lead && full.lead !== stood.lead ? full.lead : "";
  return [lead, ...lines, closing].filter(Boolean).join("\n");
}

// What follows the transcript of a block the table's lines picked for, given
// the block as it stands: nothing when they are the same, the whole block
// when nothing stands, else what it holds beyond. A block whose parts are not
// known is said whole, since nothing can be left out of it safely.
export function pickedBeyond(full: { text: string; parts?: BlockParts | null }, stood: { text: string; parts?: BlockParts | null }): string {
  if (!full.text || full.text === stood.text) {
    return "";
  }
  if (!stood.text || !full.parts || !stood.parts) {
    return full.text;
  }
  return partsBeyond(full.parts, stood.parts);
}
