// A short fingerprint of the English a translated reading was made from.
// A reading pins every field to its source so a changed pack falls back to
// English. Storing that source as a fingerprint, not a second copy of the
// pack's text, keeps the published readings a third smaller in every
// install. Runs the same on the server and in the browser.

// Spacing is not part of the source: published exports change it, as the
// creature reader always allowed. Words, punctuation and type still count.
function sourceText(value: unknown): string {
  return JSON.stringify(typeof value === "string" ? value.replace(/\s+/g, " ").trim() : value ?? null) ?? "null";
}

// cyrb53: two 32-bit lanes, 53 bits in all. A collision would need the pack
// to change a field into a different text with the same print.
export function sourcePrint(value: unknown): string {
  const text = sourceText(value);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// A printed ability is pinned by its name and text together; whether the
// engine runs it is stored beside the print, as it was beside the text.
export const abilityPrint = (ability: { name?: unknown; desc?: unknown }): string =>
  sourcePrint([sourceText(ability.name), sourceText(ability.desc)]);
