// The engine's existing compact section-line format. Keep this independent
// of the full printed rules: display provenance can verify the exact same
// abbreviation without changing the engine's text or its 140-character cap.
export const ENEMY_TRAIT_CHARS = 140;

export function monsterSectionLine(name: string, rawDescription: string, label: string): string | null {
  const desc = rawDescription.replace(/\s+/g, " ").trim();
  if (!name || !desc) return null;
  const text = `${label}: ${name}. ${desc}`;
  return text.length > ENEMY_TRAIT_CHARS + label.length + 2 ? `${text.slice(0, ENEMY_TRAIT_CHARS + label.length - 1)}...` : text;
}
