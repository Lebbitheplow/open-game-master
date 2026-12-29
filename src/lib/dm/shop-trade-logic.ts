// What a shop's own name says it sells (arc run 2026-12-28, #54).
//
// A shop is stocked by its kind, and there are five of those: a glasswright's
// stall had to be opened as "curiosities", and its shelf came out as an
// Animated Abacus, a Bag of Cheese and a Clamor Bell, with no jar on it for
// the hero who had come to buy one. A name that says a trade stocks that
// trade: a glasswright has bottles, lamps and mirrors, a chandler candles and
// rope. Read in the shop's English name, which is what the pack's goods are
// named in; a name that says no trade is stocked by its kind as before.
//
// Pure: names in, the goods' pattern out.

import type { ShopKind } from "./shop-logic.ts";

type Trade = {
  // The words of a name that say it.
  named: RegExp;
  // The goods it sells, by the pack's names.
  sells: RegExp;
  kinds: ReadonlyArray<"weapon" | "armor" | "gear">;
  // What it makes that no list prices, by the words a buyer would use: sold
  // over the same counter at the price the story agrees.
  makes?: RegExp;
};

const TRADES: readonly Trade[] = [
  { named: /\b(?:glass\w*|lens\w*|bottl\w*)\b/i, sells: /\b(?:glass|bottle|vial|flask|lamp|lantern|mirror|jug|spyglass|hourglass)\b/i, kinds: ["gear"], makes: /\b(?:jars?|bottles?|vials?|flasks?|lens(?:es)?|panes?|beakers?|globes?|goblets?|decanters?|beads?|mirrors?|glass(?:es)?)\b/i },
  { named: /\b(?:chandler\w*|candle\w*|lamp-?(?:wright|maker|seller)\w*)\b/i, sells: /\b(?:candle|lamp|lantern|oil|torch|tinderbox|soap|rope|sealing wax|incense)\b/i, kinds: ["gear"], makes: /\b(?:candles?|tapers?|lamps?|wicks?|soaps?)\b/i },
  { named: /\b(?:book\w*|scribe\w*|scriven\w*|stationer\w*|scroll\w*|map-?(?:maker|seller)\w*|cartograph\w*|printer\w*|ink\w*)\b/i, sells: /\b(?:book|ink|paper|parchment|sealing wax|case, map|spellbook|calligrapher|cartographer|chalk)\b/i, kinds: ["gear"], makes: /\b(?:books?|maps?|charts?|journals?|ledgers?|almanacs?|quills?|folios?)\b/i },
  { named: /\b(?:tailor\w*|cloth\w*|drap\w*|weav\w*|seamstress\w*|silk\w*|hatter\w*|cobbler\w*|haberdash\w*)\b/i, sells: /\b(?:clothes|robes|vestments|blanket|silk|sack|pouch|weaver|cobbler|string)\b/i, kinds: ["gear"], makes: /\b(?:cloaks?|hats?|gloves?|scarf|scarves|boots?|shoes?|dress(?:es)?|coats?|shirts?|ribbons?|cloth|hoods?)\b/i },
  { named: /\b(?:fletcher\w*|bowyer\w*|archer\w*)\b/i, sells: /\b(?:bow|longbow|shortbow|crossbow|arrows?|bolts?|quiver|sling|blowgun)\b/i, kinds: ["weapon", "gear"] },
  { named: /\b(?:stables?|liver(?:y|ies)|horse\w*|saddler\w*|ostler\w*)\b/i, sells: /\b(?:horse|pony|donkey|mule|warhorse|saddle|saddlebags|bit and bridle|feed)\b/i, kinds: ["gear"] },
  { named: /\b(?:tanner\w*|leather\w*)\b/i, sells: /\b(?:leather|hide|backpack|pouch|quiver|waterskin|saddle|saddlebags|leatherworker)\b/i, kinds: ["gear", "armor"], makes: /\b(?:belts?|straps?|gloves?|boots?|satchels?|sheaths?|scabbards?)\b/i },
  { named: /\b(?:luthier\w*|instrument\w*|music\w*)\b/i, sells: /\b(?:bagpipes|drum|dulcimer|flute|lute|lyre|horn|shawm|viol)\b/i, kinds: ["gear"], makes: /\b(?:strings?|reeds?|bows?|pipes?|whistles?|bells?|harps?|fiddles?)\b/i },
  { named: /\b(?:jewel\w*|goldsmith\w*|silversmith\w*|gems?|gem(?:stone|cutter|smith|setter)\w*)\b/i, sells: /\b(?:signet ring|holy symbol|emblem|amulet|reliquary|jeweler|magnifying glass|mirror|scale, merchant)\b/i, kinds: ["gear"], makes: /\b(?:rings?|necklaces?|brooch(?:es)?|earrings?|bracelets?|lockets?|chains?|pendants?|gems?|clasps?)\b/i },
  { named: /\b(?:potter\w*|crockery)\b/i, sells: /\b(?:jug|flask|pot|lamp|potter)\b/i, kinds: ["gear"], makes: /\b(?:jars?|urns?|bowls?|cups?|plates?|pots?|pitchers?|amphorae?|tiles?)\b/i },
  { named: /\b(?:baker\w*|butcher\w*|grocer\w*|victual\w*|fishmonger\w*|greengrocer\w*)\b/i, sells: /\b(?:rations|waterskin|feed|mess kit|sack|basket|barrel|ale|bread|cheese|meat|wine)\b/i, kinds: ["gear"], makes: /\b(?:bread|loa(?:f|ves)|pies?|cakes?|cheese|meat|fish|apples?|sausages?|honey|spices?|salt|pastr(?:y|ies))\b/i },
];

// A name that says the kind of shop itself: a general store is one whoever
// keeps it, and "The Glass Owl Curiosities" sells wonders, not lamps.
const SAYS_ITS_KIND = /\b(?:general|sundr\w*|curio\w*|oddit\w*|wonders?|antiqu\w*|relics?|emporium)\b/i;

export function tradeOf(name: string, kind: ShopKind): Pick<Trade, "sells" | "kinds" | "makes"> | null {
  // A smith and an apothecary already are a trade.
  return (kind === "curiosities" || kind === "general") && !SAYS_ITS_KIND.test(name) ? (TRADES.find((trade) => trade.named.test(name)) ?? null) : null;
}

// Whether a thing no list prices is one this shop makes: a jar at a
// glasswright's. It is sold there at the price the story agrees rather than
// refused as "not on the shelf".
export function madeHere(name: string, kind: ShopKind, item: string): boolean {
  return Boolean(tradeOf(name, kind)?.makes?.test(item));
}
