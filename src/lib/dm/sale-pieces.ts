// A sale sent in pieces (arc run 2026-12-28, #53).
//
// "I sell my disguise kit and my little bag of sand, haggling as I go" was
// answered with remove_item twice and modify_gold +10: the goods left the
// pack, ten gold arrived, and nobody had said a price, made an offer or
// rolled the haggle. A sale is one call, purchase with action sell, and what
// it pays is the server's to say (trade-value.ts). So goods and coin moved
// apart for one character, where the calls or the player's own words speak of
// selling, are held, and the answer names the price and the call.
//
// Goods handed over for coin that is no sale stay as they were: a relic
// returned for its reward, a toll paid back, a theft with a purse left behind.

import type { Campaign } from "@/lib/db/campaigns";
import { getSheetById } from "@/lib/db/sheets";
import type { ItemCall } from "@/lib/dm/item-claims-logic";
import type { ToolError } from "@/lib/dm/tool-errors";
import { keepsFullValue, listPriceCp, saleValueCp } from "@/lib/dm/trade-value";
import { textKey } from "@/lib/language/text-logic";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";
import { coinMove, formatPrice } from "@/lib/srd/currency";
import { lineNamed } from "@/lib/srd/item-row";

// The words of selling, in a call's reason (which most models write in
// English whatever the table speaks) and in the player's own line.
const SELLING: Partial<Record<TableLanguage, RegExp>> = {
  english: /\b(?:sell|sells|selling|sold|sale|haggl\w*|barter\w*|pawn(?:s|ed|ing)?)\b/iu,
  german: /\b(?:verkauf\w*|feilsch\w*)\b/iu,
  french: /\b(?:vend(?:s|re|ons|ez|ent|u|ue|us|ues)?|marchand\w*)\b/iu,
  spanish: /\b(?:vend(?:o|er|e|es|emos|en|ido|ida)|regate\w*)\b/iu,
  italian: /\b(?:vend(?:o|ere|e|iamo|ono|uto|uta)|contratt\w*)\b/iu,
  portuguese: /\b(?:vend(?:o|er|e|emos|em|ido|ida)|regate\w*|pechinch\w*)\b/iu,
  dutch: /\b(?:verkoop\w*|verkocht\w*|afding\w*)\b/iu,
};

export function speaksOfSelling(text: string, language: TableLanguage): boolean {
  return [SELLING.english, SELLING[language]].some((words) => words?.test(text));
}

type Sent = Pick<ItemCall, "name" | "args">;

const who = (call: Sent) => textKey(String(call.args.characterId ?? ""));

function paysIn(call: Sent): boolean {
  if (call.name !== "modify_gold") {
    return false;
  }
  const move = coinMove(call.args.delta, call.args.coins);
  return "copper" in move && move.copper > 0;
}

// The answers of the calls held, by their place in the reply. `done`: what
// the turn's earlier replies ran, for a sale whose goods went first.
export function salesInPieces(campaign: Campaign, calls: readonly Sent[], done: readonly ItemCall[], said: (characterId: string) => string): Map<number, ToolError> {
  const held = new Map<number, ToolError>();
  const language = campaign.gameSettings.tableLanguage;
  for (const character of new Set(calls.filter(paysIn).map(who))) {
    const own = calls.flatMap((call, at) => (who(call) === character ? [{ call, at }] : []));
    const coins = own.filter(({ call }) => paysIn(call));
    const goods = own.filter(({ call }) => call.name === "remove_item");
    const gone = done.filter((call) => call.name === "remove_item" && who(call) === character && call.result && !("error" in call.result));
    if (!goods.length && !gone.length) {
      continue;
    }
    const pieces = [...coins.map(({ call }) => call), ...goods.map(({ call }) => call), ...gone];
    const sheet = getSheetById(String(coins[0].call.args.characterId ?? ""));
    if (!pieces.some((call) => speaksOfSelling(String(call.args.reason ?? ""), language)) && !(sheet && speaksOfSelling(said(sheet.id), language))) {
      continue;
    }
    if (!goods.length) {
      // The goods are gone already, so there is nothing left to sell: their
      // price is what the coin may be.
      continue;
    }
    const prices = goods.map(({ call }) => {
      const name = String(call.args.item ?? "").trim();
      const line = sheet?.equipment[lineNamed(sheet.equipment, name)];
      const list = line ? listPriceCp(line) : null;
      return list === null || !line
        ? `${name}: no list prices it, so send price with what the buyer offers for one`
        : `${line.name}: ${formatPrice(saleValueCp(line, list))} (${keepsFullValue(line) ? "full value" : "half its list price"})`;
    });
    const answer: ToolError = {
      error: `Nothing changed hands: this is a sale, and purchase makes it in one call, the goods and the coin together. What a buyer offers: ${prices.join("; ")}. Send purchase with action sell and items, never remove_item and modify_gold. A seller who haggles rolls first (haggle at a shop, social_check with anyone else), and the buyer's price is told before it is paid.`,
      retry: true,
    };
    [...coins, ...goods].forEach(({ at }) => held.set(at, answer));
  }
  return held;
}
