import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getClock } from "@/lib/db/clock";
import { MINUTES_PER_DAY } from "@/lib/dm/calendar";
import { getQuest, listQuests, updateQuest } from "@/lib/db/quests";
import { listOpenItemProposals, resolveItemProposal, type ItemProposal } from "@/lib/db/item-proposals";
import { listAuditForTurn, listRecentAudit } from "@/lib/db/sheet-audit";
import { listSheets } from "@/lib/db/sheets";
import { tableNote } from "@/lib/dm/between-io";
import { tableT } from "@/lib/dm/lend-character";
import type { Quest } from "@/lib/dm/quest-logic";
import { evenShares, paidTo, promisedAgain, rewardDue, rewardText, withPaid, type QuestReward } from "@/lib/dm/quest-reward-logic";
import { paysFor } from "@/lib/dm/quest-pay-reason-logic";
import { publicItemProposal } from "@/lib/dm/proposal-view";
import { giveFromServer } from "@/lib/dm/server-gift";
import { resolveSheetRef } from "@/lib/dm/rolls";
import type { ToolError } from "@/lib/dm/tool-errors";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import { stems } from "@/lib/language/language";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { coinMove, COPPER_PER_GOLD, formatPrice, purseCopper } from "@/lib/srd/currency";

// The coin half of a quest's pay (quest-reward-logic.ts says why). Three
// doors, and one count behind them:
//   - the GM pays a quest by hand with modify_gold or party_award: a sum past
//     the promise, or a second one for the same quest on the same day, is
//     answered with what was paid instead (questPayRefusal);
//   - the turn ends: what it paid is counted on the quest, pay that reached
//     some of the party is made the party's, and a finished quest whose giver
//     is there, or that names none, pays what it still owes (settleQuestPay);
//   - a person at the head of the table presses Pay on the quest.

// The day of the campaign's clock, counted from its first.
const today = (campaignId: string) => Math.floor(getClock(campaignId).instant / MINUTES_PER_DAY);

// Whoever a quest's pay is shared among: the players' characters, the dead
// aside. A companion serves for wages of their own.
export function payees(campaignId: string): CharacterSheet[] {
  return listSheets(campaignId).filter((sheet) => !sheet.summon && !sheet.isCompanion && !sheet.deathSaves?.dead);
}

// The quest a coin's reason says it pays for, the surest first; of two alike
// the one still open.
function questPaidBy(campaign: Campaign, reason: string): Quest | null {
  const scored = listQuests(campaign.id)
    .map((quest) => ({ quest, score: paysFor(reason, quest, campaign.gameSettings.tableLanguage) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || Number(b.quest.status === "active") - Number(a.quest.status === "active"));
  return scored[0]?.quest ?? null;
}

// Coin the storyteller put in front of a player this turn and they have not
// answered yet, where the table approves what reaches it.
function coinOffered(campaign: Campaign, turnId: string): Array<{ offer: ItemProposal; characterId: string; copper: number; reason: string }> {
  return listOpenItemProposals(campaign.id)
    .filter((offer) => offer.turnId === turnId && offer.toolName === "modify_gold")
    .map((offer) => {
      const args = JSON.parse(offer.argsJson) as { delta?: unknown; coins?: unknown };
      const move = coinMove(args.delta, args.coins);
      return { offer, characterId: offer.characterId, copper: "copper" in move ? move.copper : 0, reason: offer.reason };
    });
}

// What the storyteller has paid heroes for each quest this turn, by quest and
// by hero, an offer still on the table included: uncounted, the server offered
// the same pay beside it. A turn already counted on its quest is not counted
// again.
function paymentsOf(campaign: Campaign, turnId: string): Map<string, Map<string, number>> {
  const heroes = new Set(payees(campaign.id).map((sheet) => sheet.id));
  const byQuest = new Map<string, Map<string, number>>();
  const handed = listAuditForTurn(campaign.id, turnId)
    .filter((entry) => entry.kind === "modify_gold" && !entry.revertedAt)
    .map((entry) => ({ characterId: entry.characterId, copper: Number(entry.delta.copper ?? 0), reason: entry.reason }));
  for (const entry of [...handed, ...coinOffered(campaign, turnId)]) {
    const { copper } = entry;
    const quest = copper > 0 && heroes.has(entry.characterId) ? questPaidBy(campaign, entry.reason) : null;
    if (quest && quest.reward?.last?.turnId !== turnId) {
      const payments = byQuest.get(quest.id) ?? new Map<string, number>();
      payments.set(entry.characterId, (payments.get(entry.characterId) ?? 0) + copper);
      byQuest.set(quest.id, payments);
    }
  }
  return byQuest;
}

// A quest as its log shows it: with what it still owes the party, in copper.
export function questForView(quest: Quest): Quest & { owed?: number } {
  if (!quest.reward?.copper) {
    return quest;
  }
  const due = rewardDue(quest.reward, payees(quest.campaignId).map((sheet) => sheet.id));
  return { ...quest, owed: [...due.values()].reduce((sum, copper) => sum + copper, 0) };
}

const namesOf = (sheets: readonly CharacterSheet[]) => sheets.map((sheet) => sheet.name).join(", ");

// A payment of the storyteller's that the quest does not owe, or null to let
// it through. `additional` on modify_gold is the way past it, as for the same
// find paid twice (ai-gate.ts samePurseTwice).
export function questPayRefusal(campaign: Campaign, turn: Pick<DmTurn, "id">, name: string, args: Record<string, unknown>, sheetsById: ReadonlyMap<string, CharacterSheet>): ToolError | null {
  const reason = typeof args.reason === "string" ? args.reason : "";
  if (!reason.trim() || args.additional === true) {
    return null;
  }
  const refs = name === "party_award" ? (Array.isArray(args.characterIds) ? args.characterIds : []) : [args.characterId];
  const heroes = refs.flatMap((ref) => resolveSheetRef(String(ref ?? ""), [...sheetsById.values()], new Map(sheetsById)) ?? []);
  const move = name === "party_award" ? { copper: Math.trunc(Number(args.gold) || 0) * COPPER_PER_GOLD } : coinMove(args.delta, args.coins);
  const copper = "copper" in move ? move.copper : 0;
  if (!heroes.length || copper <= 0) {
    return null;
  }
  const quest = questPaidBy(campaign, reason);
  if (!quest?.reward) {
    return null;
  }
  // What this very turn has handed over counts too.
  const reward = withPaid(quest.reward, paymentsOf(campaign, turn.id).get(quest.id) ?? new Map());
  const party = payees(campaign.id);
  const ids = party.map((sheet) => sheet.id);
  const paid = ids.reduce((sum, id) => sum + paidTo(reward, id), 0);
  const another = "Only if this is another sum, from someone else or for something else, send it with modify_gold and additional true.";
  if (!reward.copper) {
    // Paid with no promise on record: once a day, whatever it is called.
    if (!paid || !reward.last || reward.last.turnId === turn.id || reward.last.day !== today(campaign.id)) {
      return null;
    }
    return { error: `"${quest.title}" was already paid today: ${formatPrice(paid)} in all, shared by the party. The purses hold it, and telling it again pays nothing: nothing changed. ${another}`, refused: "rules" };
  }
  const due = rewardDue(reward, ids);
  const owed = [...due.values()].reduce((sum, each) => sum + each, 0);
  if (!owed) {
    return { error: `"${quest.title}" promised ${rewardText(reward)}, and all of it is paid. The purses hold it: nothing changed. ${another}`, refused: "rules" };
  }
  // One hero handed what is owed to all of them is let through and shared
  // when the turn ends; more than all of it is a slip.
  if (copper <= owed) {
    return null;
  }
  const each = [...new Set(due.values())];
  return {
    error: `"${quest.title}" promised ${rewardText(reward)}${paid ? `, of which ${formatPrice(paid)} is paid` : ""}: ${formatPrice(owed)} is still owed${each.length === 1 ? `, ${formatPrice(each[0])} to each of ${namesOf(party.filter((sheet) => due.has(sheet.id)))}` : ""}. Nothing changed. Send that amount, or less if only part of it is handed over now. ${another}`,
    retry: true,
  };
}

// A promise the chapter's check found in the story, written on its quest. Coin
// already handed over for it (the half on signing, before anyone had written
// the quest down) is counted from the sheets' own history.
export function promiseReward(campaign: Campaign, questId: string, promise: Pick<QuestReward, "copper" | "each" | "from">): void {
  const quest = getQuest(questId);
  if (!quest) {
    return;
  }
  updateQuest(quest.id, { reward: promisedAgain(quest.reward, promise) });
  if (quest.reward) {
    return;
  }
  const heroes = new Set(payees(campaign.id).map((sheet) => sheet.id));
  const ahead = new Map<string, number>();
  for (const entry of listRecentAudit(campaign.id, HISTORY_READ)) {
    const copper = Number(entry.delta.copper ?? 0);
    if (entry.kind === "modify_gold" && copper > 0 && !entry.revertedAt && heroes.has(entry.characterId) && questPaidBy(campaign, entry.reason)?.id === quest.id) {
      ahead.set(entry.characterId, (ahead.get(entry.characterId) ?? 0) + copper);
    }
  }
  if (ahead.size) {
    updateQuest(quest.id, { reward: withPaid(promisedAgain(null, promise), ahead) });
  }
}

const HISTORY_READ = 200;

function save(quest: Quest, reward: QuestReward) {
  updateQuest(quest.id, { reward });
  publishEphemeral(quest.campaignId, "quests_updated", { at: Date.now() });
}

// Moves coin to (or, shared out, from) each purse. What a purse refused, or
// what an offer holds until its player answers, is not counted as paid by a
// refusal and is by an offer: the offer is the pay, in the player's hand.
function move(campaign: Campaign, shares: ReadonlyMap<string, number>, reason: string, turnId: string | null): Map<string, number> {
  const moved = new Map<string, number>();
  // Out before in, so a share is in hand before it is passed on.
  for (const [id, copper] of [...shares].sort((a, b) => a[1] - b[1])) {
    const sheet = payees(campaign.id).find((entry) => entry.id === id);
    if (!sheet) {
      continue;
    }
    const amount = `${copper < 0 ? "-" : "+"}${formatPrice(Math.abs(copper))}`;
    const outcome = giveFromServer(campaign, sheet, { toolName: "modify_gold", args: { coins: amount }, summary: `${amount} for ${sheet.name}`, reason }, { turnId });
    if (typeof outcome === "string") {
      moved.set(id, copper);
    } else {
      console.warn(`[quests] ${sheet.name}'s share of a quest's pay did not reach the purse: ${outcome.error}`);
    }
  }
  return moved;
}

// Everything a quest still owes, paid to every hero, with a line at the
// table. Returns what each got, empty when nothing was owed.
export function payQuestReward(campaign: Campaign, questId: string, turnId: string | null = null): Map<string, number> {
  const quest = getQuest(questId);
  if (!quest?.reward) {
    return new Map();
  }
  const due = rewardDue(quest.reward, payees(campaign.id).map((sheet) => sheet.id));
  if (!due.size) {
    close(quest);
    return due;
  }
  // A quest the GM keeps to themselves pays only by their own hand, and what
  // the players read of it, on their sheets or at the table, is the coin.
  const secret = quest.visibility === "dm";
  const paid = move(campaign, due, secret ? "Gained in the story" : `Paid for ${quest.title}`, turnId);
  save(quest, withPaid(quest.reward, paid, { turnId: turnId ?? "", day: today(campaign.id) }));
  close(getQuest(questId));
  if (!secret) {
    tell(campaign, quest, paid);
  }
  return paid;
}

// A finished quest that owes nobody at the table is closed, whoever sits down
// at it later. With nobody there to be owed, it waits.
function close(quest: Quest | null) {
  const ids = quest ? payees(quest.campaignId).map((sheet) => sheet.id) : [];
  if (quest?.status === "done" && quest.reward?.copper && !quest.reward.settled && ids.length && !rewardDue(quest.reward, ids).size) {
    updateQuest(quest.id, { reward: { ...quest.reward, settled: true } });
  }
}

function tell(campaign: Campaign, quest: Quest, paid: ReadonlyMap<string, number>) {
  if (!paid.size) {
    return;
  }
  const t = tableT(campaign);
  const locale = localeOfTableLanguage(campaign.gameSettings.tableLanguage);
  const names = new Map(payees(campaign.id).map((sheet) => [sheet.id, sheet.name]));
  const shares = [...paid].map(([id, copper]) => `${names.get(id) ?? ""} ${formatPrice(copper, " ", locale)}`).join(", ");
  tableNote(campaign, quest.reward?.from ? t("{giver} pays for {title}: {shares}.", { giver: quest.reward.from, title: quest.title, shares }) : t("Paid for {title}: {shares}.", { title: quest.title, shares }), "cue-coin");
}

// Whether the one who promised the pay had a part in this turn: they spoke in
// it, by a word of their name that is no other's ("Lamp-Warden Voss" for
// "Lamp-Warden Aldric Voss"), or nobody is named to have promised it.
function giverHere(campaign: Campaign, reward: QuestReward, speakers: readonly string[]): boolean {
  if (!reward.from) {
    return true;
  }
  const language = campaign.gameSettings.tableLanguage;
  const last = stems(reward.from, language).at(-1);
  return Boolean(last) && speakers.some((name) => stems(name, language).includes(last!));
}

// Takes back the offer that put the whole party's pay before one player, so
// every one of them can be offered their share. Returns what it held, 0 when
// the coin is already in the purse.
function withdrawOffer(campaign: Campaign, turnId: string, questId: string, heroId: string): number {
  let copper = 0;
  for (const held of coinOffered(campaign, turnId)) {
    if (held.characterId !== heroId || held.copper <= 0 || questPaidBy(campaign, held.reason)?.id !== questId) {
      continue;
    }
    const resolved = resolveItemProposal(held.offer.id, "cancelled", "shared by the party");
    if (resolved) {
      publishPersisted(campaign.id, "item_proposal_resolved", { proposal: publicItemProposal(resolved) });
      copper += held.copper;
    }
  }
  return copper;
}

// The end of a turn of the storyteller's: the pay it handed over is counted
// on its quest and shared, and what a finished quest owes is paid when the
// one who owes it is there. `speakers`: whoever spoke in the narration.
export function settleQuestPay(campaign: Campaign, turn: Pick<DmTurn, "id">, speakers: readonly string[]): void {
  const party = payees(campaign.id);
  const ids = party.map((sheet) => sheet.id);
  const day = today(campaign.id);
  for (const [questId, payments] of paymentsOf(campaign, turn.id)) {
    const quest = getQuest(questId);
    if (!quest) {
      continue;
    }
    const last = { turnId: turn.id, day };
    let reward = withPaid(quest.reward ?? { copper: 0, each: false, from: "", paid: {} }, payments, last);
    // Sharing it out names the quest at the table, so a secret one is only
    // counted.
    const missed = quest.visibility === "party" ? party.filter((sheet) => !payments.has(sheet.id)) : [];
    if (missed.length && payments.size === 1) {
      // One purse was handed what the whole party earned. A sum promised to
      // each reaches the others too, from whoever paid; any other is shared.
      const [[holder, copper]] = [...payments];
      const toEach = Boolean(reward.copper) && reward.each && copper <= reward.copper;
      const back = toEach ? 0 : withdrawOffer(campaign, turn.id, quest.id, holder);
      // What they have spent of it since is gone; the rest is shared.
      const inHand = back || Math.min(copper, purseCopper(party.find((sheet) => sheet.id === holder)!));
      const shares = toEach ? new Map([...rewardDue(reward, ids)].map(([id, owed]) => [id, Math.min(owed, copper)] as const).filter(([id]) => id !== holder)) : evenShares(new Map([[holder, inHand]]), ids);
      if (back) {
        // Nothing left the holder's purse: their share is offered like the rest.
        shares.set(holder, back + (shares.get(holder) ?? 0));
        reward = withPaid(reward, new Map([[holder, -back]]));
      }
      const moved = move(campaign, shares, `The party's pay for ${quest.title}, shared`, turn.id);
      reward = withPaid(reward, moved, last);
      const t = tableT(campaign);
      const locale = localeOfTableLanguage(campaign.gameSettings.tableLanguage);
      const got = [...moved].filter(([, share]) => share > 0).map(([id, share]) => `${party.find((sheet) => sheet.id === id)?.name ?? ""} ${formatPrice(share, " ", locale)}`);
      if (got.length) {
        tableNote(campaign, t("The pay for {title} is the party's: {shares}.", { title: quest.title, shares: got.join(", ") }), "cue-coin");
      }
    }
    save(quest, reward);
  }
  for (const quest of listQuests(campaign.id)) {
    if (quest.status === "done" && quest.visibility === "party" && quest.reward?.copper && giverHere(campaign, quest.reward, speakers)) {
      payQuestReward(campaign, quest.id, turn.id);
    } else {
      close(quest);
    }
  }
}

// The promise a set_quest call or a person's form writes on a quest, for the
// answer to it: nothing to say when the quest pays nothing.
export function rewardNote(quest: Quest): string | null {
  if (!quest.reward?.copper) {
    return null;
  }
  return quest.status === "done"
    ? `It pays ${rewardText(quest.reward)}: ${quest.reward.from ? `the server pays every hero what is still owed when ${quest.reward.from} is there` : "the server pays every hero what is still owed when this turn ends"}, so do not pay it by hand.`
    : null;
}
