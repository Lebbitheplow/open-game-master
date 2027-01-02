import type { CustomThemeLook } from "@/lib/custom-themes/look";

// The little every page needs to know about a player's own theme: how its id
// is written as a setting, and how its worked-out look goes onto an element.
// No colour work here; the server sends that done (look.ts).

export type CustomThemeChoice = `custom:${string}`;
const CHOICE = /^custom:[A-Za-z0-9_-]{1,64}$/;
export const isCustomThemeChoice = (value: unknown): value is CustomThemeChoice => typeof value === "string" && CHOICE.test(value);
export const customThemeChoice = (id: string): CustomThemeChoice => `custom:${id}`;
export const customThemeIdOf = (choice: CustomThemeChoice) => choice.slice("custom:".length);

// A bottom piece can be the only ornament left after removing the frame.
export function hasThemeOrnaments(style: Record<string, string>): boolean {
  return ["--theme-art-frame", "--theme-art-corner", "--theme-art-corner-lower"].some((key) => style[key] && style[key] !== "none");
}

// Which look is on, for telling a change from a repeat.
export const lookKey = (look: CustomThemeLook | null) => (look ? `${look.id}@${look.version}` : "");

// A look kept in the browser's storage between visits. It is this app's own
// writing, but it is read back as data: only variables with text values.
export function parseStoredLook(raw: string | null): CustomThemeLook | null {
  if (!raw) return null;
  try {
    const look = JSON.parse(raw) as Partial<CustomThemeLook>;
    const variables = (style: unknown) => typeof style === "object" && style !== null && Object.entries(style).every(([name, value]) => name.startsWith("--") && typeof value === "string");
    const worded = [look.id, look.name, look.base, look.own, look.version].every((value) => typeof value === "string");
    return worded && variables(look.dark) && variables(look.light) ? (look as CustomThemeLook) : null;
  } catch {
    return null;
  }
}