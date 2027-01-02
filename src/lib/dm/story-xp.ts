// The story's experience, where it meets the database: the AI's own awards
// held to their size and to "a fight is paid once", and the milestone an
// act's end pays. The rules are src/lib/dm/story-xp-logic.ts.
import { campaignSeats, getCampaignById } from "@/lib/db/campaigns";
import { listChapters } from "@/lib/db/chapters";
import { listPaidFoeNames } from "@/lib/db/encounters";
import { listAuditSince } from "@/lib/db/sheet-audit";
import { listSheets } from "@/lib/db/sheets";
import type { GateContext, GateOutcome } from "@/lib/dm/ai-gate";
import { applyDmMutation } from "@/lib/dm/mutations";
import { resolveSheetRef } from "@/lib/dm/rolls";
import { hasHumanDm } from "@/lib/dm/viewer";
import { actMilestoneLine, actMilestoneXp, earnsExperience, FIGHT_SHARE, foeNamedIn, isStoryAward, levelAfterAct, levelFacts, sizedAwardNote, sizeStoryAward } from "@/lib/dm/story-xp-logic";
import type { ToolError } from "@/lib/dm/tool-errors";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { levelForXp, XP_THRESHOLDS } from "@/lib/srd";

// A fight's share is looked for this far back at least, the window the
// fight-words check has always used (ai-gate.ts).
const FIGHT_WINDOW_MS = 10 * 60 * 1000;
// The most one award_xp call takes (mutations.ts); a milestone above it is
// paid in parts.
const AWARD_STEP = 20000;

// Whom an award names, the dead left out.
function namedHeroes(ctx: GateContext, args: Record<string, unknown>): CharacterSheet[] {
  const sheets = [...ctx.sheetsById.values()];
  return (Array.isArray(args.characterIds) ? args.characterIds : [])
    .flatMap((id) => resolveSheetRef(String(id), sheets, ctx.sheetsById) ?? [])
    .filter((sheet) => earnsExperience(sheet) && !sheet.deathSaves?.dead);
}

// The experience these heroes were paid in this chapter and the one before.
function awardsOnRecord(ctx: GateContext, heroes: readonly CharacterSheet[]) {
  const ids = new Set(heroes.map((sheet) => sheet.id));
  const chapters = listChapters(ctx.campaign.id);
  const open = chapters[chapters.length - 1];
  const floor = new Date(Date.now() - FIGHT_WINDOW_MS).toISOString();
  const earlier = chapters[chapters.length - 2]?.createdAt ?? open?.createdAt ?? floor;
  const since = earlier < floor ? earlier : floor;
  const record = listAuditSince(ctx.campaign.id, since).filter((entry) => entry.kind === "award_xp" && !entry.revertedAt && ids.has(entry.characterId));
  return { record, open, since };
}

// The refusal of an award whose reason names a foe of a fight the server paid
// these heroes for, or null. With gold or an item beside it the call has
// something left to send; without, it is over (ai-gate.ts fightXpTwice).
export function foePaidAlready(ctx: GateContext, name: string, args: Record<string, unknown>): ToolError | null {
  const heroes = namedHeroes(ctx, args);
  if (!(Number(args[name === "award_xp" ? "amount" : "xp"] ?? 0) > 0) || !heroes.length) {
    return null;
  }
  const { record, since } = awardsOnRecord(ctx, heroes);
  const share = record.filter((entry) => FIGHT_SHARE.test(entry.reason)).at(-1);
  const foe = share ? foeNamedIn(String(args.reason ?? ""), listPaidFoeNames(ctx.campaign.id, since)) : null;
  if (!share || !foe) {
    return null;
  }
  const spoils =
    name === "party_award" && (Number(args.gold) || (typeof args.item === "string" && args.item.trim()))
      ? " Nothing in this call was handed out: send party_award again without xp to give its gold and its item."
      : "";
  const error = `The fight with ${foe} was already paid by the server as it ended (${Number(share.delta.amount ?? 0)} XP each, "${share.reason}"). Do not award it again: narrate it. Award XP only for something other than the fight (a quest, a deed), with a reason that names that and not the foe.${spoils}`;
  return spoils ? { error, retry: true } : { error, refused: "rules" };
}

// The AI's party_award or award_xp, after the fight-words check has passed
// it: refused when its reason names a foe of a fight the server paid in this
// chapter or the one before, paid at the level's ceiling when it asks for
// more, and refused as a limit when the chapter's story experience is spent.
// A person's award from the console never comes here (ai-gate.ts).
export function storyAwardGate(ctx: GateContext, name: string, args: Record<string, unknown>, rawArguments: string): GateOutcome {
  const field = name === "award_xp" ? "amount" : "xp";
  const asked = Number(args[field] ?? 0);
  const heroes = namedHeroes(ctx, args);
  if (!(asked > 0) || !heroes.length) {
    return { args: rawArguments };
  }
  // A fight is paid once, however the award for it is worded or timed.
  const paidFight = foePaidAlready(ctx, name, args);
  if (paidFight) {
    return { result: paidFight };
  }
  const { record, open, since } = awardsOnRecord(ctx, heroes);

  // A deed is sized by the heroes' level.
  const chapterStart = open?.createdAt ?? since;
  const paid = new Map<string, number>();
  for (const entry of record) {
    if (entry.createdAt >= chapterStart && isStoryAward(entry.reason)) {
      paid.set(entry.characterId, (paid.get(entry.characterId) ?? 0) + Number(entry.delta.amount ?? 0));
    }
  }
  const sized = sizeStoryAward(asked, heroes.map((sheet) => ({ name: sheet.name, level: sheet.level, paid: paid.get(sheet.id) ?? 0 })));
  if (!sized.held) {
    return { args: rawArguments };
  }
  const note = sizedAwardNote(asked, sized);
  const spoils = name === "party_award" && (Number(args.gold) || (typeof args.item === "string" && args.item.trim()));
  if (sized.xp <= 0 && !spoils) {
    return { result: { error: note, refused: "limit" } };
  }
  // The award goes on at its size, and the answer says so (`sized`, read by
  // the handler): no round is spent sending it again.
  const rest = Object.fromEntries(Object.entries(args).filter(([key]) => key !== field));
  return { args: JSON.stringify({ ...rest, ...(sized.xp > 0 ? { [field]: sized.xp } : {}), sized: note }) };
}

// How many acts the campaign has finished, the one just ended included:
// its number in its saga, and the acts of the sagas before it as the
// chapters were stamped with them.
function actsEnded(campaignId: string, act: number, sagaIndex: number): number {
  if (sagaIndex <= 1) {
    return act;
  }
  const before = new Set<string>();
  for (const chapter of listChapters(campaignId)) {
    if (chapter.act !== null && chapter.saga !== null && chapter.saga < sagaIndex) {
      before.add(`${chapter.saga}:${chapter.act}`);
    }
  }
  return act + before.size;
}

// The highest hero's level once the act being closed has been paid: what a
// main quest's next part is sized by (arc.ts questForChain). It is planned at
// the same close, before the milestone lands.
export function partyLevelAfterAct(campaignId: string, act: number, sagaIndex: number): number {
  const campaign = getCampaignById(campaignId);
  const pace = { startingLevel: campaign?.startingLevel ?? 1, actsEnded: actsEnded(campaignId, act, sagaIndex) };
  return Math.max(1, ...listSheets(campaignId).filter((sheet) => earnsExperience(sheet) && !sheet.isCompanion).map((sheet) => levelAfterAct(sheet, pace, levelForXp)));
}

// The milestone an act's end pays (story-xp-logic.ts actMilestoneXp), and the
// line the table reads for it, or null when nobody was owed anything. At a
// table a person runs the Game Master awards experience themselves, as with
// the chapter milestone (chapter-close.ts). Paying twice pays nothing: the
// award is only what is missing.
export function awardActMilestone(campaignId: string, act: number, sagaIndex: number): string | null {
  const campaign = getCampaignById(campaignId);
  if (!campaign || hasHumanDm(campaignSeats(campaign))) {
    return null;
  }
  const pace = { startingLevel: campaign.startingLevel, actsEnded: actsEnded(campaignId, act, sagaIndex) };
  const sheets = listSheets(campaignId).filter((sheet) => earnsExperience(sheet) && !sheet.deathSaves?.dead);
  const sheetsById = new Map(sheets.map((sheet) => [sheet.id, sheet]));
  // One call for each amount, as the chapter milestone is paid.
  const byAmount = new Map<number, string[]>();
  for (const sheet of sheets) {
    const amount = actMilestoneXp(sheet, pace, XP_THRESHOLDS, levelForXp);
    if (amount > 0) {
      byAmount.set(amount, [...(byAmount.get(amount) ?? []), sheet.id]);
    }
  }
  const levelled: string[] = [];
  for (const [amount, characterIds] of byAmount) {
    for (let left = amount; left > 0; left -= AWARD_STEP) {
      const result = applyDmMutation(
        campaign,
        "",
        "award_xp",
        JSON.stringify({ characterIds, amount: Math.min(left, AWARD_STEP), reason: `act ${act} milestone` }),
        sheets,
        sheetsById,
      ).result;
      if (Array.isArray(result.levelUpAvailable)) {
        levelled.push(...result.levelUpAvailable.map(String));
      }
    }
  }
  const reached = listSheets(campaignId).filter((sheet) => levelled.includes(sheet.name));
  return actMilestoneLine(reached.map((sheet) => ({ name: sheet.name, level: levelForXp(sheet.xp) }))) || null;
}

// The party's levels for an answer outside the story (story-xp-logic.ts).
export function partyLevelFacts(campaignId: string): string {
  const heroes = listSheets(campaignId).filter((sheet) => earnsExperience(sheet) && !sheet.isCompanion && !sheet.deathSaves?.dead);
  return levelFacts(heroes, XP_THRESHOLDS, levelForXp);
}
