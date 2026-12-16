import type { ResidentView, Memory, StoryLine, Visit } from "@/lib/db/sanctuary-read";
import type { ResidentKind } from "@/lib/sanctuary/sanctuary-logic";

// What the sanctuary routes answer (src/app/api/sanctuary), as the page
// reads it.

export type Resident = ResidentView & { painting?: boolean };

export type SanctuaryData = {
  owner: { userId: string; username: string; self: boolean };
  imagesReady: boolean;
  residents: Resident[];
};

export type ResidentDetail = { moments: Memory[]; story: StoryLine[]; visits: Visit[]; lastVisitAt: string | null };

// The English each kind is shown as; the page passes each through t().
export { KIND_LABELS as KIND_WORDS } from "@/lib/sanctuary/sanctuary-logic";

// Groups for the list's filter, shown only once the list is long.
export const KIND_GROUPS = [
  { id: "all", label: "Everyone", kinds: null },
  { id: "mounts", label: "Mounts", kinds: ["mount"] },
  { id: "familiars", label: "Familiars", kinds: ["familiar"] },
  { id: "companions", label: "Companions", kinds: ["beast_companion", "drake"] },
  { id: "pets", label: "Pets", kinds: ["other"] },
] as const satisfies ReadonlyArray<{ id: string; label: string; kinds: readonly ResidentKind[] | null }>;

export type KindGroup = (typeof KIND_GROUPS)[number]["id"];

export const FILTER_AT = 9;

export function dateLabel(iso: string, locale: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(locale, { year: "numeric", month: "short", day: "numeric" });
}

// A gentle buzz under a finger where the device has one: the apps' own
// haptics first, the browser's vibration after, nothing on a desktop.
export function nudge(): void {
  if (typeof window === "undefined") return;
  if (window.odm?.haptic) {
    window.odm.haptic("light");
    return;
  }
  try {
    navigator.vibrate?.(12);
  } catch {
    // No vibration motor, or the browser refused: the hearts still show.
  }
}
