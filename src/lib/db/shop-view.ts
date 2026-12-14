import { getNpcById } from "@/lib/db/npcs";
import { askingPriceCp, dealFor, dealInWords, haggleDc, markupFor, type Shop } from "@/lib/dm/shop-logic";

// The prepared shelf is prep: the people at the counter see what is on the
// shelf now, not what the keeper restocks to. Prices are the viewer's own:
// a haggle they were at the counter for moves them, and only for them.
export function shopView(shop: Shop, prep = true, viewerId: string | null = null) {
  const markup = markupFor(shop, viewerId);
  const deal = dealFor(shop, viewerId);
  return {
    ...shop,
    preparedStock: prep ? shop.preparedStock : null,
    keeperName: shop.keeperNpcId ? getNpcById(shop.keeperNpcId)?.name ?? "" : "",
    keeperPortrait: shop.keeperNpcId ? getNpcById(shop.keeperNpcId)?.portraitUrl ?? "" : "",
    stock: shop.stock.map((line) => ({ ...line, askingCp: askingPriceCp(line.priceCp, markup) })),
    yourMarkup: markup,
    yourHaggle: deal?.steps ?? null,
    // Where that haggle left the viewer's prices, in words: at an end of the
    // ladder a step had nowhere to go, and this says so.
    yourPrices: deal ? dealInWords(shop.markup, deal.steps) : null,
    haggleDc: haggleDc(shop.size),
  };
}
