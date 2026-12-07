// Pure scene chunking, kept free of alias imports so node test scripts
// (scripts/test-scene-chunk.mjs) can load it directly.
//
// A "scene" is a contiguous span of transcript kept VERBATIM for the
// semantic memory index: recall injects the original words, not a summary.
// Spans aim for 600-1200 characters and break early at system messages
// (chapter dividers, table notes mark scene seams) so a chunk rarely
// straddles two unrelated moments.

export type ChunkableMessage = {
  seq: number;
  authorType: string;
  content: string;
  // The character a player wrote the line as.
  characterId?: string | null;
};

// Who wrote a line, for a helper call that reads a transcript: the rolling
// summary and its fact extraction (compaction.ts), a chapter's close
// (chapter-close.ts), the recap (recap.ts) and the scenes kept for recall
// (below). Every line that was not the GM's used to read "Player:", the
// server's own table notes among them, so at a table of two a summary could
// not say who pocketed the amulet or who swore the oath, and the summary is
// what is left once those lines leave the window (audit 2026-12-06, E10).
// `names` is each character's name by its id (src/lib/db/sheets.ts
// sheetNamesById); a line with no character on record stays "Player". The
// words are the ones Ask reads its transcript under (ask.ts transcriptLines).
type SpokenLine = { authorType: string; characterId?: string | null };

export function transcriptSpeaker(message: SpokenLine, names?: ReadonlyMap<string, string>): string {
  if (message.authorType === "dm") {
    return "GM";
  }
  if (message.authorType === "system") {
    return "Table note";
  }
  return (message.characterId && names?.get(message.characterId)) || "Player";
}

export function transcriptLine(message: SpokenLine & { content: string }, names?: ReadonlyMap<string, string>): string {
  return `${transcriptSpeaker(message, names)}: ${message.content}`;
}

export type SceneChunk = {
  seqStart: number;
  seqEnd: number;
  text: string;
};

const TARGET_MIN = 600;
const TARGET_MAX = 1200;
// A dangling remainder shorter than this merges into the previous chunk
// rather than becoming a fragment with no context.
const MIN_FRAGMENT = 200;

export function chunkScenes(messages: ChunkableMessage[], names?: ReadonlyMap<string, string>): SceneChunk[] {
  const chunks: SceneChunk[] = [];
  let lines: string[] = [];
  let length = 0;
  let seqStart: number | null = null;
  let seqEnd = 0;

  const flush = () => {
    if (seqStart === null || !lines.length) {
      return;
    }
    const text = lines.join("\n\n");
    const previous = chunks[chunks.length - 1];
    if (text.length < MIN_FRAGMENT && previous) {
      previous.text = `${previous.text}\n\n${text}`;
      previous.seqEnd = seqEnd;
    } else {
      chunks.push({ seqStart, seqEnd, text });
    }
    lines = [];
    length = 0;
    seqStart = null;
  };

  for (const message of messages) {
    // System messages (table notes, dividers) are seams, not content.
    if (message.authorType === "system" || !message.content.trim()) {
      if (length >= MIN_FRAGMENT) {
        flush();
      }
      continue;
    }
    const line = transcriptLine(message, names);
    // A single oversized message becomes its own chunk, split hard.
    if (line.length > TARGET_MAX) {
      flush();
      for (let offset = 0; offset < line.length; offset += TARGET_MAX) {
        chunks.push({
          seqStart: message.seq,
          seqEnd: message.seq,
          text: line.slice(offset, offset + TARGET_MAX),
        });
      }
      continue;
    }
    if (length + line.length > TARGET_MAX && length >= TARGET_MIN) {
      flush();
    }
    if (seqStart === null) {
      seqStart = message.seq;
    }
    lines.push(line);
    length += line.length + 2;
    seqEnd = message.seq;
    if (length >= TARGET_MAX) {
      flush();
    }
  }
  flush();
  return chunks;
}
