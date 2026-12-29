// What a quest pays (arc run 2026-12-28, #55). A lamp-warden promised a sum on
// signing and a sum on return, and nothing on record held it: at the end he
// paid 150 gold "as promised", 200 more a turn later, both into one hero's
// purse, and the other three got nothing. The model made the sum up each time.
//
// The promise now stands on the quest: how much, for each hero or for all of
// them together, and who promised it. What has been paid is counted beside it,
// so a sum is paid once, and pay for a job the party took is the party's.
// This is the counting; src/lib/dm/quest-reward.ts moves the coin.
//
// Pure, so scripts/test-enforce-quest-pay.mjs loads it directly.

import { stems } from "../language/language.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { DENOMINATION_COPPER, formatPrice } from "../srd/currency.ts";

export type QuestReward = {
  // Copper, for each hero with `each`, for all of them together without. 0
  // when coin was paid for the quest and no promise was ever written down.
  copper: number;
  each: boolean;
  // Who promised it, as the story names them; "" when nobody was named.
  from: string;
  // Copper paid so far, by character id. PAID_BEFORE stands for everyone in a
  // campaign copied with its quests, whose heroes have new ids.
  paid: Record<string, number>;
  // The last turn that paid any of it, and the day it was on the table's
  // clock: a turn is counted once, and a day's pay is not paid twice.
  last?: { turnId: string; day: number };
};

export const PAID_BEFORE = "*";
const REWARD_FROM_MAX = 80;
// A promise past this is a slip of the pen (a hoard rolled for level 17 and up
// holds less).
const REWARD_COPPER_MAX = 100_000_000;

const COIN = /(\d[\d,.]*)\s*(pp|gp|ep|sp|cp|platinum|gold|silver|copper)(?![\p{L}\p{N}])/giu;
const CODE: Record<string, keyof typeof DENOMINATION_COPPER> = { platinum: "pp", gold: "gp", silver: "sp", copper: "cp" };
// "Each" as the tool asks for it, and as a table's own language may write it.
const EACH = /(?<![\p{L}\p{N}])(?:each|apiece|a head|per head|per hero|per person|every one|jeder|jedem|jede|pro kopf|chacun|chacune|par tête|cada uno|cada una|por cabeza|ciascuno|a testa|cada um|cada uma|kişi başı|каждому|всем по)(?![\p{L}\p{N}])/iu;
const FROM = /(?:^|\s)from\s+([^,;.()]+)/iu;

// A promise as the storyteller or a person writes it: "100 gp each from
// Lamp-Warden Voss", "200 gp", "50 gp now and 50 gp at the tower, each". Null
// when it names no coin.
export function readReward(text: string): Pick<QuestReward, "copper" | "each" | "from"> | null {
  let copper = 0;
  for (const [, amount, coin] of text.matchAll(COIN)) {
    const code = CODE[coin.toLowerCase()] ?? (coin.toLowerCase() as keyof typeof DENOMINATION_COPPER);
    const count = Number(amount.replace(/[.,](?=\d{3}(?!\d))/g, "").replace(/[.,]$/, "").replace(",", "."));
    copper += Number.isFinite(count) ? Math.round(count * DENOMINATION_COPPER[code]) : 0;
  }
  if (copper <= 0 || copper > REWARD_COPPER_MAX) {
    return null;
  }
  const from = (FROM.exec(text)?.[1] ?? "").replace(EACH, "").trim().slice(0, REWARD_FROM_MAX);
  return { copper, each: EACH.test(text), from };
}

export function normalizeReward(raw: unknown): QuestReward | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const whole = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.min(Math.trunc(value), REWARD_COPPER_MAX) : 0);
  const paid = Object.fromEntries(
    Object.entries(record.paid && typeof record.paid === "object" ? (record.paid as Record<string, unknown>) : {})
      .map(([id, copper]) => [id, whole(copper)] as const)
      .filter(([, copper]) => copper > 0),
  );
  const copper = whole(record.copper);
  if (!copper && !Object.keys(paid).length) {
    return null;
  }
  const last = record.last as { turnId?: unknown; day?: unknown } | undefined;
  return {
    copper,
    each: record.each === true,
    from: typeof record.from === "string" ? record.from.slice(0, REWARD_FROM_MAX) : "",
    paid,
    ...(last && typeof last.turnId === "string" && typeof last.day === "number" ? { last: { turnId: last.turnId, day: last.day } } : {}),
  };
}

// A new promise over what the quest holds: what was paid stays counted.
export function promisedAgain(held: QuestReward | null, promise: Pick<QuestReward, "copper" | "each" | "from">): QuestReward {
  return { ...promise, from: promise.from || held?.from || "", paid: held?.paid ?? {}, ...(held?.last ? { last: held.last } : {}) };
}

export function paidTo(reward: QuestReward, heroId: string): number {
  return reward.paid[heroId] ?? reward.paid[PAID_BEFORE] ?? 0;
}

export function withPaid(reward: QuestReward, payments: ReadonlyMap<string, number>, last?: QuestReward["last"]): QuestReward {
  const paid = { ...reward.paid };
  for (const [id, copper] of payments) {
    paid[id] = Math.max(0, paidTo(reward, id) + copper);
  }
  return { ...reward, paid, ...(last ? { last } : {}) };
}

// What each hero is still owed. A sum for all of them is owed in even shares,
// the odd copper to the first; one paid more than their share ahead lowers
// what the others are still to be paid, never what they were paid.
export function rewardDue(reward: QuestReward, heroIds: readonly string[]): Map<string, number> {
  if (!reward.copper || !heroIds.length) {
    return new Map();
  }
  if (reward.each) {
    return new Map(heroIds.map((id) => [id, Math.max(0, reward.copper - paidTo(reward, id))] as const).filter(([, copper]) => copper > 0));
  }
  let left = Math.max(0, reward.copper - heroIds.reduce((sum, id) => sum + paidTo(reward, id), 0));
  const share = Math.floor(reward.copper / heroIds.length);
  const odd = reward.copper - share * heroIds.length;
  const due = new Map<string, number>();
  heroIds.forEach((id, at) => {
    const owed = Math.min(left, Math.max(0, share + (at === 0 ? odd : 0) - paidTo(reward, id)));
    if (owed > 0) {
      due.set(id, owed);
      left -= owed;
    }
  });
  return due;
}

// Coin paid to some of the party for a job the whole party took, shared out:
// what leaves and what reaches each purse so that all hold the same of it.
export function evenShares(payments: ReadonlyMap<string, number>, heroIds: readonly string[]): Map<string, number> {
  const total = heroIds.reduce((sum, id) => sum + (payments.get(id) ?? 0), 0);
  const share = Math.floor(total / heroIds.length);
  const odd = total - share * heroIds.length;
  // The odd copper stays with someone who was paid.
  const holder = heroIds.find((id) => (payments.get(id) ?? 0) > 0);
  const moves = heroIds.map((id) => [id, share + (id === holder ? odd : 0) - (payments.get(id) ?? 0)] as const);
  return new Map(moves.filter(([, copper]) => copper !== 0));
}

// The promise in the words a prompt or a tool answer uses.
export function rewardText(reward: Pick<QuestReward, "copper" | "each" | "from">): string {
  return `${formatPrice(reward.copper)}${reward.each ? " each" : " to share"}${reward.from ? ` from ${reward.from}` : ""}`;
}

type Named = { title: string; objectives: ReadonlyArray<{ text: string }>; reward?: QuestReward | null };

// How surely the reason given for a coin names a quest as what it pays for.
// By its title, whole ("the Veydra contract's promised pay"), or by a word of
// its title or its giver and two more of its own ("the Dusk-Road contract's
// pay, handed over at the lamp-warden's table"). 0 when it does not: loot,
// a sale and a wager name no quest.
export function paysFor(reason: string, quest: Named, language: TableLanguage): number {
  // "Lamp-warden" and "Dusk-Road" are the words they are made of here: one
  // reason writes the hyphen, the next does not.
  const wordsOf = (text: string) => stems(text.replace(/(?<=\p{L})[-\u2010\u2011](?=\p{L})/gu, " "), language);
  const why = new Set(wordsOf(reason));
  const title = [...new Set(wordsOf(quest.title))];
  if (!why.size || !title.length) {
    return 0;
  }
  const inTitle = title.filter((stem) => why.has(stem)).length;
  const giver = wordsOf(quest.reward?.from ?? "").filter((stem) => why.has(stem)).length;
  const all = new Set([...title, ...wordsOf(`${quest.reward?.from ?? ""} ${quest.objectives.map((objective) => objective.text).join(" ")}`)]);
  const shared = [...all].filter((stem) => why.has(stem)).length;
  if (inTitle === title.length) {
    return 10 + shared;
  }
  return inTitle + giver > 0 && shared >= 3 ? shared : 0;
}
