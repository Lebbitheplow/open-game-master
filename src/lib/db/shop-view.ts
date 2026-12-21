import { getNpcById } from "@/lib/db/npcs";
import { askingPriceCp, dealFor, dealInWords, haggleDc, markupFor, type Shop } from "@/lib/dm/shop-logic";
import { perkPrice, shelfWithRanks, shopPerks } from "@/lib/dm/faction-standing";

// The prepared shelf is prep: the people at the counter see what is on the
// shelf now, not what the keeper restocks to. Prices are the viewer's own:
// a haggle they were at the counter for moves them, and only for them.
export function shopView(shop: Shop, prep = true, viewerId: string | null = null) {
  const markup = markupFor(shop, viewerId);
  const deal = dealFor(shop, viewerId);
  const perks = shopPerks(shop.campaignId, shop, viewerId);
  return {
    ...shop,
    preparedStock: prep ? shop.preparedStock : null,
    keeperName: shop.keeperNpcId ? getNpcById(shop.keeperNpcId)?.name ?? "" : "",
    keeperPortrait: shop.keeperNpcId ? getNpcById(shop.keeperNpcId)?.portraitUrl ?? "" : "",
    // The viewer's standing with the keeper's faction changes its prices,
    // and opens goods only a rank is sold (each marked with that rank). They
    // are kept apart from the shelf so the shop's own editor never saves
    // them as its stock.
    stock: shop.stock.map((line) => ({ ...line, askingCp: perkPrice(askingPriceCp(line.priceCp, markup), perks) })),
    rankStock: shelfWithRanks(shop, perks)
      .slice(shop.stock.length)
      .map((line) => ({ ...line, askingCp: perkPrice(askingPriceCp(line.priceCp, markup), perks) })),
    yourStanding: perks?.shift ? { shift: perks.shift, rank: perks.rankName, faction: perks.factionName } : null,
    yourMarkup: markup,
    yourHaggle: deal?.steps ?? null,
    // Where that haggle left the viewer's prices, in words: at an end of the
    // ladder a step had nowhere to go, and this says so.
    yourPrices: deal ? dealInWords(shop.markup, deal.steps) : null,
    haggleDc: haggleDc(shop.size),
  };
}
