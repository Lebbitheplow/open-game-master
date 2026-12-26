// One line under an earlier version in its editor's list, so two saves of
// the same name can be told apart before one is opened. Pure: it reads only
// the version's own fields (src/lib/db/record-versions.ts).

const clip = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 3).trimEnd()}...`;
};

// A lore body's passages are fenced in ":::secret", ":::language" and
// ":::original" lines
// (src/lib/dm/world-lore-logic.ts); the fences say nothing in one line.
const words = (value: unknown) => (typeof value === "string" ? value.replace(/^[ \t]*:::(?:secret|original|language.*)?[ \t]*$/gm, " ") : "");

export function versionSummary(kind: string, data: Record<string, unknown>): string {
  if (kind === "encounter") {
    const enemies = Array.isArray(data.enemies) ? (data.enemies as Array<{ monster?: unknown; count?: unknown }>) : [];
    const roster = enemies
      .slice(0, 4)
      .map((enemy) => `${typeof enemy.count === "number" && enemy.count > 1 ? `${enemy.count} ` : ""}${words(enemy.monster).replace(/-/g, " ")}`)
      .filter((line) => line.trim())
      .join(", ");
    return roster ? `${roster}${enemies.length > 4 ? ", ..." : ""}` : clip(words(data.notes), 80) || "No creatures";
  }
  if (kind === "card") {
    return clip(words(data.body), 80) || words(data.kind);
  }
  if (kind === "clue") {
    return clip(words(data.text), 80);
  }
  if (kind === "clock") {
    const segments = typeof data.segments === "number" ? data.segments : 0;
    return `${clip(words(data.name), 60)}${segments ? ` (${segments} segments)` : ""}`;
  }
  if (kind === "world") {
    return clip(words(data.tagline) || words(data.text) || words(data.article), 80);
  }
  return clip(words(data.body), 80) || words(data.category);
}
