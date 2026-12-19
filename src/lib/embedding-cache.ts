// The embedding model's download cache (models/embeddings). transformers.js
// writes each file to "<file>.tmp.<pid>.<random>" and renames it when the
// download completes, deleting it if the download fails. A process that dies
// mid-file never gets to either, so the part stays: about 90 MB for MiniLM's
// weights, again for every interrupted attempt (issue #1407: each fetch-model
// run that timed out left one behind).

import fs from "node:fs";
import path from "node:path";

const PART = /\.tmp\.(\d+)\.[a-z0-9]+$/;

// The process that wrote a part, or null for a name that is not one.
export function partWriter(name: string): number | null {
  const match = PART.exec(name);
  return match ? Number(match[1]) : null;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it runs, as someone else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

// Removes the parts no running process is still writing: a download in this
// process, or in a server and npm run fetch-model running side by side, keeps
// its own. Returns the paths removed.
export function sweepAbandonedParts(dir: string, isAlive: (pid: number) => boolean = alive): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true, recursive: true });
  } catch {
    // No cache yet: nothing was ever downloaded here.
    return [];
  }
  const removed: string[] = [];
  for (const entry of entries) {
    const writer = entry.isFile() ? partWriter(entry.name) : null;
    if (writer === null || writer === process.pid || isAlive(writer)) {
      continue;
    }
    const file = path.join(entry.parentPath, entry.name);
    try {
      fs.unlinkSync(file);
      removed.push(file);
    } catch {
      // Gone already, or not ours to remove: the download is unaffected.
    }
  }
  return removed;
}
