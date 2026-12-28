import type { Campaign } from "@/lib/db/campaigns";
import { getClock } from "@/lib/db/clock";
import { insertFact, setFactKnownBy, setFactStatus, updateFactText } from "@/lib/db/facts";
import { tableAuthors } from "@/lib/db/homebrew";
import { getCurrentLocation, getLocationByName } from "@/lib/db/locations";
import { listNpcs } from "@/lib/db/npcs";
import { deleteRegionalMark, insertRegionalMark, listRegionalMarks, updateRegionalMark } from "@/lib/db/regional-marks";
import { resolveMonster } from "@/lib/bestiary";
import { rollExpression } from "@/lib/dice";
import { MINUTES_PER_DAY } from "@/lib/dm/calendar";
import { publishEphemeral } from "@/lib/events";
import { textKey } from "@/lib/language/text-logic";
import { planRegionalMarks, regionalFactText, standsIn, type RegionalHolder, type RegionalMark } from "@/lib/dm/regional-marks-logic";

// The settling of a table's regional effects (regional-marks-logic.ts), run
// as each turn gathers its state: the facts each living Cast creature's
// block marks its home with, their fading after its death on the in-world
// clock, and the party's seeing them when it stands in the region. Returns
// the ids of the facts the prompt leaves out: every regional fact of a
// region the party is not in.

const PARENT_DEPTH = 6;

// The Cast creatures whose blocks carry regional effects and who live at a
// place. Only those with a stat block and a place are read, so a table with
// none resolves nothing.
function holdersOf(campaign: Campaign): RegionalHolder[] {
  const authors = tableAuthors(campaign.id);
  return listNpcs(campaign.id).flatMap((npc) => {
    if (!npc.statBlock.trim() || !npc.location.trim() || npc.archived) {
      return [];
    }
    const block = resolveMonster(npc.statBlock, campaign.gameSettings, { userIds: authors });
    const regional = block?.stats.regional;
    return regional?.effects.length
      ? [{ npcId: npc.id, name: npc.name, place: npc.location.trim(), dead: npc.state.condition === "dead", regional }]
      : [];
  });
}

function parentOf(campaignId: string) {
  return (name: string) => getLocationByName(campaignId, name)?.parentName ?? null;
}

// The place the party stands at, then each bigger place it is part of.
function hereChain(campaignId: string): string[] {
  const current = getCurrentLocation(campaignId);
  if (!current) {
    return [];
  }
  const chain = [current.name];
  const parent = parentOf(campaignId);
  for (let depth = 0; depth < PARENT_DEPTH; depth += 1) {
    const next = parent(chain[chain.length - 1]);
    if (!next || chain.some((name) => textKey(name) === textKey(next))) {
      break;
    }
    chain.push(next);
  }
  return chain;
}

export function settleRegionalMarks(campaign: Campaign): Set<string> {
  const marks = listRegionalMarks(campaign.id);
  const holders = holdersOf(campaign);
  if (!marks.length && !holders.length) {
    return new Set();
  }
  const now = getClock(campaign.id).instant;
  const plan = planRegionalMarks(holders, marks, now);
  let changed = false;
  const live: RegionalMark[] = marks.filter((mark) => !plan.close.includes(mark));
  for (const mark of plan.close) {
    for (const id of mark.factIds) {
      setFactStatus(id, "retired");
    }
    deleteRegionalMark(mark.id);
    changed = true;
  }
  for (const holder of plan.open) {
    // Pinned: a chapter's fact extraction supersedes a place's facts by
    // subject, except pinned ones, and these are the server's to retire. The
    // GM can still unpin, edit or retire one, and a retired one stays so.
    const factIds = holder.regional.effects.map(
      (effect) =>
        insertFact({ campaignId: campaign.id, category: "location", subject: holder.place, fact: regionalFactText(effect, false), knownBy: "dm", pinned: true, source: "simulation" }).id,
    );
    live.push(insertRegionalMark(campaign.id, { npcId: holder.npcId, place: holder.place, effects: holder.regional.effects, factIds, fadesAt: null, seen: false }));
    changed = true;
  }
  for (const { mark, fadeDays } of plan.fade) {
    // The fading the block gives ("over the course of 1d10 days"), rolled
    // once where nobody sees it, as the world's own dice are.
    const days = fadeDays === "0" ? 0 : Math.max(0, rollExpression(fadeDays).total);
    if (days === 0) {
      for (const id of mark.factIds) {
        setFactStatus(id, "retired");
      }
      deleteRegionalMark(mark.id);
      live.splice(live.indexOf(mark), 1);
    } else {
      updateRegionalMark(mark.id, { fadesAt: now + days * MINUTES_PER_DAY });
      mark.factIds.forEach((id, index) => updateFactText(id, { fact: regionalFactText(mark.effects[index] ?? "", true) }));
      mark.fadesAt = now + days * MINUTES_PER_DAY;
    }
    changed = true;
  }
  for (const mark of plan.revive) {
    updateRegionalMark(mark.id, { fadesAt: null });
    mark.factIds.forEach((id, index) => updateFactText(id, { fact: regionalFactText(mark.effects[index] ?? "", false) }));
    mark.fadesAt = null;
    changed = true;
  }
  // The party in the region sees what is there: its facts become theirs.
  const here = hereChain(campaign.id);
  const parent = parentOf(campaign.id);
  const away = new Set<string>();
  for (const mark of live) {
    if (!standsIn(mark.place, here, parent)) {
      mark.factIds.forEach((id) => away.add(id));
      continue;
    }
    if (!mark.seen) {
      mark.factIds.forEach((id) => setFactKnownBy(id, "party"));
      updateRegionalMark(mark.id, { seen: true });
      changed = true;
    }
  }
  if (changed) {
    publishEphemeral(campaign.id, "facts_updated", {});
  }
  return away;
}

// The same answer with nothing settled: the facts of the marks as they
// stand, in a region the party is not in. For the prompt sent ahead of a
// turn (src/lib/dm/turn-state.ts nextTurnPrefix), which reads the table and
// changes nothing: the turn's own opening settles them.
export function regionalFactsAway(campaign: Campaign): Set<string> {
  const marks = listRegionalMarks(campaign.id);
  if (!marks.length) {
    return new Set();
  }
  const here = hereChain(campaign.id);
  const parent = parentOf(campaign.id);
  return new Set(marks.filter((mark) => !standsIn(mark.place, here, parent)).flatMap((mark) => mark.factIds));
}
