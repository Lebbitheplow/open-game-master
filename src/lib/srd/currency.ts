import { translateContext, type Locale } from "../i18n/translate.ts";
// Money, in more than one denomination.
//
// ODM stored a single integer `gold` per sheet, which cannot say "340
// silver": every price, every hoard and every haggle was rounded to whole
// gold pieces, and a table that deals in coppers had nowhere to put them.
//
// The plan offered two shapes and preferred the cheap one: store copper and
// present denominations, rather than a five-field cp/sp/ep/gp/pp record that
// every consumer would have to learn. That is what this is, with one
// concession to the twenty-odd modules that already read `sheet.gold`: the
// stored pair is (gold, copper), where `gold` keeps meaning whole gold pieces
// and `copper` is the 0 to 99 remainder under it. The true purse is
// `gold * 100 + copper`, every existing reader of `gold` keeps working
// unchanged, and nothing a table notices is lost.
//
// Pure by design: it imports only text-logic, so scripts/test-currency.mjs
// can load it and the client can format a purse without a request.

import { writtenWholeNumber } from "../language/text-logic.ts";
// Pure still (no request), but the unread-coins words are the dictionaries',
// so the translate comes along for the enT default.
import { translate } from "../messages-logic.ts";

export const DENOMINATIONS = ["cp", "sp", "ep", "gp", "pp"] as const;
export type Denomination = (typeof DENOMINATIONS)[number];

// PHB p.143. Electrum is in the table because the SRD prints it and hoards
// roll it; nothing generates it by default.
export const DENOMINATION_COPPER: Record<Denomination, number> = {
  cp: 1,
  sp: 10,
  ep: 50,
  gp: 100,
  pp: 1000,
};

// What a sheet stores. `gold` is the whole gold pieces and stays the field
// every other module already reads; `copper` is the remainder beneath it and
// is always 0 to 99 once normalized.
export type Purse = { gold: number; copper: number };

export const COPPER_PER_GOLD = DENOMINATION_COPPER.gp;

// A purse's true value, which is the number every calculation should use.
// A sheet saved before copper was kept has no copper at all (a library
// character's stored JSON is read as it was written), and NaN would show
// its 50 gp as "0 gp".
export function purseCopper(purse: Purse): number {
  return Math.round(Number(purse.gold) || 0) * COPPER_PER_GOLD + Math.round(Number(purse.copper) || 0);
}

// How many coins the purse is, for the load they weigh (50 to the pound,
// whatever the metal): the gold pieces, and the remainder under a gold piece
// in the fewest silver and copper. Counting only the gold left a pouch of
// silver weightless.
export function purseCoins(purse: Purse): number {
  const remainder = purseCopper(purse) % COPPER_PER_GOLD;
  return Math.max(0, Math.round(Number(purse.gold) || 0)) + Math.floor(remainder / DENOMINATION_COPPER.sp) + (remainder % DENOMINATION_COPPER.sp);
}

// The inverse. Negative totals clamp to empty rather than producing a debt:
// nothing in ODM models owing money, and a negative purse would render as
// nonsense in every place a purse is shown.
export function fromCopper(total: number): Purse {
  const value = Math.max(0, Math.round(total));
  return { gold: Math.floor(value / COPPER_PER_GOLD), copper: value % COPPER_PER_GOLD };
}

// Coins as a person would count them out, largest first, skipping empties.
// Deliberately does not produce electrum: nobody says "two electrum and a
// copper" when they mean 41 silver, and the SRD only prints ep as a coin a
// hoard can contain, not as change anyone makes.
export function breakdown(total: number): Array<{ denomination: Denomination; count: number }> {
  let left = Math.max(0, Math.round(total));
  const rows: Array<{ denomination: Denomination; count: number }> = [];
  for (const denomination of ["pp", "gp", "sp", "cp"] as const) {
    const each = DENOMINATION_COPPER[denomination];
    const count = Math.floor(left / each);
    if (count > 0) {
      rows.push({ denomination, count });
      left -= count * each;
    }
  }
  return rows;
}

// "3 gp 4 sp 2 cp". An empty purse reads "0 gp" rather than empty, because a
// blank where a number belongs reads as a bug.
export function coinLabel(coin: Denomination, locale: Locale = "en"): string {
  if (locale === "fr") return ({ cp: "pc", sp: "pa", ep: "pe", gp: "po", pp: "pp" })[coin];
  return translateContext(locale, coin, "currency.code");
}

export function formatCopper(total: number, locale: Locale = "en"): string {
  const rows = breakdown(total);
  if (!rows.length) {
    return `0 ${translateContext(locale, "gp", "currency.code")}`;
  }
  return rows.map((row) => `${row.count} ${translateContext(locale, row.denomination, "currency.code")}`).join(" ");
}

// A price as a price list writes it, in gold, with silver and copper only
// for what is left under a gold piece: "55 gp", "1 gp 5 sp", "2 sp 2 cp".
// Platinum belongs to the coins in a purse (formatCopper), not to prices:
// "5 pp 5 gp" for a 55 gp item made every Market tile a sum.
// `space` goes between a coin's number and its code: a narrow cell passes a
// no-break space, so it breaks between coins and never inside one.
export function formatPrice(total: number, space = " ", locale: Locale = "en"): string {
  const value = Math.max(0, Math.round(total));
  const gp = coinLabel("gp", locale);
  const sp = coinLabel("sp", locale);
  const cp = coinLabel("cp", locale);
  const parts = [
    [Math.floor(value / COPPER_PER_GOLD), gp],
    [Math.floor((value % COPPER_PER_GOLD) / DENOMINATION_COPPER.sp), sp],
    [value % DENOMINATION_COPPER.sp, cp],
  ] as const;
  const written = parts.filter(([count]) => count > 0).map(([count, code]) => `${count}${space}${code}`);
  return written.length ? written.join(" ") : `0${space}${gp}`;
}

// A price as the content pack or an author wrote it, put in the notation
// every other price takes (formatPrice). The pack prints a part of a gold
// piece as a decimal ("0.05 gp", "0.4 gp") and its newer rows a bare gold
// figure ("0.01"), so the builder's gear list said "0.05 gp" beside a
// receipt that said "5 cp" for the same candle. A whole amount already in
// the codes keeps its own marks ("2,000 gp"), and text that is no amount
// ("varies") is passed through.
export function priceText(text: string): string {
  const written = String(text ?? "").trim();
  const copper = packCostCopper(written);
  return copper !== null && /\.|^[\d,]+$/.test(written) ? formatPrice(copper) : written;
}

export function formatPurse(purse: Purse, locale: Locale = "en"): string {
  return formatCopper(purseCopper(purse), locale);
}

// Amounts in the coins' codes, the SRD's notation, which formatCopper
// writes: "12gp", "2 pp 5 sp", "17" (a bare number is gold). The codes are
// the same at every table, so no language's coin words are read: anything
// but numbers and codes ("340 silver", "50 mo", "5 arrows") is null, never a
// guess that would silently charge for it, and so is a text with no number
// at all, so a caller can tell "nothing was said" from "nothing was worth
// anything". `amountOf` reads each number.
function coinsOf(text: string, amountOf: (written: string) => number | null): number | null {
  const parts = String(text ?? "")
    .toLowerCase()
    .match(/\d(?:[\d.,'’\u00a0\u202f ]*\d)?|[^\s\d.,'’-]+/gu) ?? [];
  let total = 0;
  for (let index = 0; index < parts.length; index += 1) {
    const amount = amountOf(parts[index]);
    if (amount === null) {
      return null;
    }
    const denomination = DENOMINATIONS.find((code) => code === parts[index + 1]);
    if (denomination) {
      index += 1;
    }
    total += amount * DENOMINATION_COPPER[denomination ?? "gp"];
  }
  return parts.length ? Math.round(total) : null;
}

// An amount someone wrote (the model's coins, a price typed in the market):
// whole numbers of each coin, a thousands mark read only before a group of
// three digits (src/lib/language/text-logic.ts writtenWholeNumber), so
// "1,5 gp" is refused rather than read as 1.5 or 15 gold.
export function parseCoins(text: string): number | null {
  return coinsOf(text, (written) => {
    const amount = writtenWholeNumber(written);
    return typeof amount === "number" ? amount : null;
  });
}

// The content pack's own cost notation, which is English and fixed: "."
// is a decimal point and "," a thousands mark ("0.05 gp", "2,000 gp").
export function packCostCopper(text: string): number | null {
  return coinsOf(text, (written) => {
    const amount = Number(written.replace(/,/g, ""));
    return Number.isFinite(amount) ? amount : null;
  });
}

// The shape of a translator, as the pure sentence builders take it.
type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

// Why a coin amount cannot be read, for the refusal that asks for it again:
// the mark a number was written with, else the codes. The words are the
// dictionaries' (coins.unread.*); the showing surface passes its translator.
export function unreadCoins(t: T, text: string): string {
  const number = (String(text ?? "").match(/\d(?:[\d.,'’\u00a0\u202f ]*\d)?/gu) ?? []).map(writtenWholeNumber).find((amount) => typeof amount !== "number");
  return number
    ? t("Coins come in whole numbers: {written}. Write a part of a coin in smaller coins, like \"1 gp 5 sp\"", { written: number.unread })
    : t("\"{text}\" is not an amount in the coins' codes: write it with pp, gp, ep, sp and cp, like \"3 gp 4 sp\"", { text });
}

// What a coin change moves, in copper, from the two ways it can be said: a
// whole-gold delta, or coins in the codes. Coins win over the delta's size.
// Their direction is their own written sign, else the delta's sign, and with
// neither it is asked for again: "5 sp" with a zero delta used to pay the
// character five silver when the fiction had them hand it over. The other
// problems are the engine's own words (the model reads them), but an
// unparseable amount reuses unreadCoins, so it takes the translator last
// with the English default.
export type CoinMove = { copper: number } | { problem: string };

export function coinMove(delta: unknown, coins: unknown, t: T = enT): CoinMove {
  const whole = Number(delta ?? 0) || 0;
  const written = String(coins ?? "").trim();
  if (!written) {
    return whole
      ? { copper: whole * COPPER_PER_GOLD }
      : { problem: 'needs a nonzero delta, or signed coins like "-5 sp"' };
  }
  const amount = written.replace(/^[-\u2212+]\s*/u, "");
  const copper = parseCoins(amount);
  if (copper === null) {
    return { problem: unreadCoins(t, amount) };
  }
  const sign = amount === written ? Math.sign(whole) : written.startsWith("+") ? 1 : -1;
  return sign
    ? { copper: sign * copper }
    : { problem: `"${written}" does not say gain or spend: write "-${written}" to spend it or "+${written}" to gain it` };
}

// The coin a reason counts a whole-gold amount in, when that coin is not
// gold, in English, German, French or Spanish: for 3, "Kara findet 3
// Kupfermünzen" is "cp". A whole-gold delta sent with such a reason moved
// gold: Qwen found three copper and paid three gold (play-test 2026-12-18).
// Only the amount's own number, written in digits before an amount of that
// coin, is read: the coin's code ("3 sp"), the metal with its coin word
// ("3 copper pieces", "3 Silberstücke", "3 pièces d'argent", "3 monedas de
// plata"), or the metal alone where the reason stops ("pays 3 silver.").
// A metal named any other way is a thing or a price, and the gold stands:
// "Bought a silver dagger", "Silberschwert gekauft", "de l'argent" (which
// is French for money), and "10 silver pieces" sent as the 1 gp they are
// worth, which a hint of "+1 sp" would have made one silver. Null when the
// words name gold too. A miss moves the delta as before.
// Whole words by Unicode letters, so a code ("cp") is not read inside a word.
const EDGE = "\\p{L}\\p{N}_";
const coinWords = (body: string) => new RegExp(`(?<![${EDGE}.,])(?:${body})`, "iu");
const whole = (body: string) => `(?:${body})(?![${EDGE}])`;
const coinAmount = (code: string, english: string, german: string, french: string, spanish: string) =>
  [
    whole(code),
    whole(`${english}\\s+(?:coins?|pieces?)`),
    whole(`${german}(?:münzen?|stücke?n?|linge?n?)`),
    whole(`pi[eè]ces?\\s+(?:de\\s+|d['’])${french}`),
    whole(`(?:monedas?|piezas?)\\s+de\\s+${spanish}`),
    `(?:${english}|${german})(?=\\s*(?:$|[.,;:!?)\\]]))`,
  ].join("|");
const OTHER_COINS: Array<[Denomination, string]> = [
  ["cp", coinAmount("cp", "copper", "kupfer", "cuivre", "cobre")],
  ["sp", coinAmount("sp", "silver", "silber", "argent", "plata")],
  ["ep", coinAmount("ep", "electrum", "elektrum", "[ée]lectrum", "electro")],
  ["pp", coinAmount("pp", "platinum", "platin", "platine", "platino")],
];
const GOLD_WORDS = `(?:${whole("gold\\p{L}*|gp|gm|po|mo|oro|d['’]or|\\p{L}*gold\\p{L}*")})`;

export function otherCoinCounted(reason: unknown, count: number): Denomination | null {
  const text = String(reason ?? "");
  if (!Number.isInteger(count) || count < 1 || coinWords(GOLD_WORDS).test(text)) {
    return null;
  }
  for (const [code, amount] of OTHER_COINS) {
    // One word may stand between the number and its coin ("3 alte Kupfermünzen").
    if (coinWords(`${count}\\s*(?:\\p{L}+\\s+)?(?:${amount})`).test(text)) {
      return code;
    }
  }
  return null;
}

export type PurseChange = {
  purse: Purse;
  // What actually moved, in copper. Smaller than the request when the purse
  // ran out, which is how a caller reports "they could only pay 3 gp of it".
  applied: number;
  short: number;
};

// Spending or earning, in copper. A purse never goes below empty; the caller
// is told how much was short rather than being handed a negative balance to
// discover later.
export function addCopper(purse: Purse, deltaCopper: number): PurseChange {
  const before = purseCopper(purse);
  const delta = Math.round(deltaCopper);
  const after = Math.max(0, before + delta);
  return {
    purse: fromCopper(after),
    applied: after - before,
    short: delta < 0 ? Math.max(0, -(before + delta)) : 0,
  };
}

// Splitting a hoard N ways. The remainder goes to the first share rather than
// being lost, which is the same rule party_award already uses for gold and
// the one a table actually follows when the coins do not divide.
export function splitCopper(total: number, shares: number): number[] {
  const count = Math.max(1, Math.floor(shares));
  const value = Math.max(0, Math.round(total));
  const each = Math.floor(value / count);
  const remainder = value - each * count;
  return Array.from({ length: count }, (_, index) => (index === 0 ? each + remainder : each));
}
