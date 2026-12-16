import type { ListedTheme } from "@/app/api/themes/route";
import { customThemeChoice, isCustomThemeChoice } from "@/lib/custom-themes/client";
import { noteThemeServer, readAppearanceChoice, wearCustomTheme, writeAppearanceChoice } from "@/lib/theme-mode";

// The player-made themes the reader can put on, or null when the server did
// not answer, so a dropped connection never takes a worn theme off.
export async function readMadeThemes(campaignId?: string): Promise<ListedTheme[] | null> {
  try {
    const response = await fetch(campaignId ? `/api/themes?campaign=${encodeURIComponent(campaignId)}` : "/api/themes");
    if (!response.ok) return null;
    const answer = (await response.json()) as { themes?: ListedTheme[]; server?: string };
    noteThemeServer(answer.server);
    return answer.themes ?? null;
  } catch {
    return null;
  }
}

// The one worn on this screen follows its workshop: edited since, here or on
// another device, it is put on afresh; deleted, the screen goes back to the
// campaign's. Its old pictures may be gone from the server either way.
export function refreshWornTheme(themes: ListedTheme[] | null) {
  const worn = readAppearanceChoice();
  if (!themes || !isCustomThemeChoice(worn)) return;
  const now = themes.find((entry) => entry.workshop && customThemeChoice(entry.look.id) === worn);
  if (now) wearCustomTheme(now.look);
  else writeAppearanceChoice("campaign");
}
