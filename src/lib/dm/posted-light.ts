import { getActiveBattleMap } from "@/lib/battlemap/view";
import { campaignLanguage, type Campaign } from "@/lib/db/campaigns";
import { getClock } from "@/lib/db/clock";
import { listRecentMessages, type CampaignMessage } from "@/lib/db/messages";
import { listSheets } from "@/lib/db/sheets";
import { patchSheetAudited } from "@/lib/dm/audited-patch";
import { lightIn } from "@/lib/dm/carried-light-logic";
import { keepsDark, LIGHT_TAGS, lightLit, lightPosted, magicLightHeld } from "@/lib/dm/light-words";
import { getParty } from "@/lib/db/party";
import { inScene, unanswered } from "@/lib/dm/party-split-logic";
import { hasItemTag } from "@/lib/srd/item-tags";
import type { EquipmentItem } from "@/lib/schemas/sheet";

// The light the players' own posts speak of (light-words.ts), read off the
// transcript: which hero lights what, who swims or hides and is handed no
// light, and who holds one made by magic. At an English table; any other goes
// by the sheets.

const RECENT = 30;

// A hero's own posts of late, oldest first. Table talk is no deed.
function postsOf(campaignId: string, sheetId: string): string[] {
  return listRecentMessages(campaignId, RECENT)
    .filter((message) => message.authorType === "player" && message.characterId === sheetId && !message.content.startsWith("(ooc)"))
    .map((message) => message.content);
}

const english = (campaignId: string) => campaignLanguage(campaignId) === "english";

// Whether their newest post has them in the water or out of sight.
export function keepsToTheDark(campaignId: string, sheetId: string): boolean {
  return english(campaignId) && keepsDark(postsOf(campaignId, sheetId).at(-1) ?? "");
}

// Whether one of these heroes holds a magic light by their own posts.
export function magicLightAmong(campaignId: string, sheetIds: readonly string[]): boolean {
  return english(campaignId) && sheetIds.some((id) => magicLightHeld(postsOf(campaignId, id)));
}

// Whether a post still waiting on its reply lights anything at all, a lantern
// that hangs in the room among them.
export function lightJustPosted(campaignId: string): boolean {
  return english(campaignId) && unanswered(listRecentMessages(campaignId, RECENT)).some((message) => lightPosted(message.content));
}

// The lights the posts of this turn lit, by hero, and the minute they were lit
// at, until the next turn opens: use_item puts out a light that burns, and a
// storyteller who sends it for the same words means the light to burn.
const litFromPosts = new Map<string, { campaignId: string; at: number }>();

export function litByPost(sheetId: string, item: EquipmentItem | null): boolean {
  const lit = litFromPosts.get(sheetId);
  return Boolean(lit) && item?.litAt === lit?.at;
}

// "I light a torch" lights that hero's torch as the turn opens, before the
// state the storyteller reads is written. It waited on the storyteller's
// use_item, which told the torch and did not send the call: the checks by
// sight failed for the dark, and the server then lit another hero's torch.
export function lightFromPosts(campaign: Campaign, history: readonly CampaignMessage[]) {
  for (const [id, lit] of litFromPosts) {
    if (lit.campaignId === campaign.id) {
      litFromPosts.delete(id);
    }
  }
  const posts = unanswered(history).filter((message) => message.characterId);
  if (!posts.length || !english(campaign.id) || getActiveBattleMap(campaign.id)) {
    return;
  }
  const here = inScene(getParty(campaign.id).away, listSheets(campaign.id)).filter((sheet) => !sheet.deathSaves?.dead && sheet.currentHp > 0);
  const at = getClock(campaign.id).instant;
  for (const post of posts) {
    const wanted = lightLit(post.content, here, post.characterId ?? "");
    const sheet = wanted ? listSheets(campaign.id).find((entry) => entry.id === wanted.id && here.some((other) => other.id === entry.id)) : undefined;
    const tags = wanted ? LIGHT_TAGS[wanted.light] ?? [] : [];
    const item = sheet?.equipment.find((entry) => tags.some((tag) => hasItemTag(entry, tag)));
    const equipment = sheet && item ? lightIn(sheet.equipment, at, item) : null;
    if (sheet && item && equipment) {
      patchSheetAudited(campaign.id, sheet.id, { equipment }, { kind: "use_item", reason: `${item.name} lit`, delta: { item: item.name, lit: true } });
      litFromPosts.set(sheet.id, { campaignId: campaign.id, at });
    }
  }
}
