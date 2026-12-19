import { currentUser, unauthorized } from "@/lib/auth";
import { getInstanceId } from "@/lib/db/app-settings";
import { capsFor, getCampaignForUser } from "@/lib/db/campaigns";
import { listCustomThemes, themeCopiesIn } from "@/lib/db/custom-themes";
import { listWorkshopsForUser } from "@/lib/db/workshops";
import { customThemeLook, type CustomThemeLook } from "@/lib/custom-themes/look";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A player-made theme as the theme panel lists it.
export type ListedTheme = {
  look: CustomThemeLook;
  // The workshop it is made in; null for one only this campaign still has.
  workshop: { id: string; title: string } | null;
  // This campaign's copy of it, when its table has worn it.
  tableId: string | null;
};

// The themes the reader can put on: every one in their own workshops and, at
// a table they steer, the ones the campaign holds that came from elsewhere
// (a workshop since deleted, or an earlier lead's).
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return unauthorized();
  const asked = new URL(request.url).searchParams.get("campaign");
  const table = asked ? getCampaignForUser(asked, user.id) : null;
  const campaign = table && capsFor(table, user.id).steersStory ? table : null;
  const copied = new Set<string>();
  const server = getInstanceId();
  const themes: ListedTheme[] = listWorkshopsForUser(user.id).flatMap((workshop) => {
    const copies = campaign ? themeCopiesIn(campaign.id, workshop.id) : new Map<string, string>();
    return listCustomThemes(workshop.id).map((theme) => {
      const tableId = copies.get(theme.id) ?? null;
      if (tableId) copied.add(tableId);
      return { look: { ...customThemeLook(theme), server }, workshop: { id: workshop.id, title: workshop.title }, tableId };
    });
  });
  if (campaign) {
    for (const theme of listCustomThemes(campaign.id)) {
      if (!copied.has(theme.id)) themes.push({ look: { ...customThemeLook(theme), server }, workshop: null, tableId: theme.id });
    }
  }
  return Response.json({ themes, server });
}
