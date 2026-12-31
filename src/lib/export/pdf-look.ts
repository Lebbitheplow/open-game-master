import { campaignAppearance } from "@/lib/appearance-themes";
import { lookInks, PLAIN_LOOK, type BookLook } from "@/lib/book/book-look-logic";
import { getCampaignById } from "@/lib/db/campaigns";
import { campaignThemeLook } from "@/lib/db/custom-themes";

// The story PDF in its campaign's colours. It is set on the server, which
// has nothing to redraw the theme's paintings with, so it wears the inks and
// the drawn ornaments and leaves the artwork to the workshop's book.
export function storyLook(campaignId: string): BookLook {
  const campaign = getCampaignById(campaignId);
  if (!campaign) return PLAIN_LOOK;
  const made = campaignThemeLook(campaign);
  return { ...lookInks(made?.base ?? campaignAppearance(campaign.gameSettings), made), art: {} };
}
