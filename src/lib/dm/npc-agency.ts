import { campaignLanguage, getCampaignById } from "@/lib/db/campaigns";
import { listSheets } from "@/lib/db/sheets";
import { listChapters } from "@/lib/db/chapters";
import { getCurrentLocation, listLocations } from "@/lib/db/locations";
import { getNpcById, listNpcs, patchNpcAgency, setNpcArchived, setNpcPlace, type Npc } from "@/lib/db/npcs";
import { listFactions } from "@/lib/db/factions";
import { sideChangeFact, sideChanges, type SideChange } from "@/lib/dm/npc-allegiance-logic";
import { listRelationships } from "@/lib/db/relationships";
import { shouldArchive } from "@/lib/dm/npc-archive-logic";
import { recordExtractedFacts } from "@/lib/db/facts";
import { publishEphemeral } from "@/lib/events";
import { rollExpression } from "@/lib/dice";
import {
  advanceSessionGoal,
  shiftRelation,
  tickPressure,
} from "@/lib/dm/npc-logic";
import { stageRecords } from "@/lib/dm/stage";
import { storyWords } from "@/lib/dm/story-settled";
import { outOfTheWorld } from "@/lib/world/people-now";
import { detectGoalCollisions, goalIsStorys, goalOnStage, rivalryNote, rivalrySettled } from "@/lib/dm/npc-goal-logic";
import { avengingRound } from "@/lib/dm/companion-revenge";
import { agendaRounds } from "@/lib/dm/companion-agenda";
import { isAvengeGoal } from "@/lib/dm/departure-logic";
import type { FactCandidate } from "@/lib/dm/fact-logic";
import { asSentence, textKey } from "@/lib/language/text-logic";

// The background goal engine: once per chapter close, every tracked NPC's
// life moves on without a single model call. Pressure counters notice who
// the chapter featured and who it ignored, session goals advance on real
// dice, finished goals and goal collisions become DM-only world facts the
// next prompts surface as rumors. Timeskips (long rests, travel) reuse the
// same pass via extra rounds.

export function advanceNpcAgency(
  campaignId: string,
  chapterTranscript: string,
  options: { rounds?: number; tickPressureCounters?: boolean } = {},
) {
  const rounds = Math.max(1, Math.min(5, options.rounds ?? 1));
  const npcs = listNpcs(campaignId);
  if (!npcs.length) {
    return;
  }
  const transcript = textKey(chapterTranscript);
  // Standing and romance live on the relationships table; the old per-NPC
  // bonds column is superseded and no longer written, so the archive guard
  // reads the table (issue 501's side finding: a romanced NPC was rostered
  // out because the guard only asked bonds_json).
  const standing = new Map<string, { relationship: boolean; romance: boolean }>();
  for (const relationship of listRelationships(campaignId)) {
    if (relationship.status === "ended") {
      continue;
    }
    const key = textKey(relationship.subjectName);
    const entry = standing.get(key) ?? { relationship: false, romance: false };
    entry.relationship ||= relationship.approval !== 0;
    entry.romance ||= relationship.romance !== "none";
    standing.set(key, entry);
  }
  const facts: FactCandidate[] = [];
  const holders: Array<{ npc: Npc; goalText: string }> = [];
  // What the story is called and who it is against, and what it says more
  // widely: a goal that is the story's own is not won off screen while a
  // beat is still open, and a word of the story is nobody's prize
  // (src/lib/dm/npc-goal-logic.ts goalIsStorys, detectGoalCollisions).
  const language = campaignLanguage(campaignId);
  const campaign = getCampaignById(campaignId);
  const story = campaign?.storyArc ?? null;
  const threads = (story?.worldArcs ?? []).filter((thread) => thread.status !== "resolved");
  const { core: storyCore, wider: storyWider } = storyWords(campaign, threads);
  const storyOpen = Boolean(story?.beats.some((beat) => beat.status !== "done" && beat.status !== "skipped"));
  // Whose life goes on out of the party's sight (people-now.ts): not the
  // dead, the captive or those travelling with the party, nor whoever is where
  // the party stands. The run's news had all of them winning what they wanted
  // elsewhere (arc run 2026-12-28, #11).
  const stage = stageRecords(campaignId);
  const sheetIds = new Set(listSheets(campaignId).map((sheet) => sheet.id));
  const here = textKey(getCurrentLocation(campaignId)?.name ?? "");
  const offStage = (npc: Npc) => !outOfTheWorld(npc, sheetIds) && !(here && textKey(npc.location) === here);
  // On stage in the chapter this pass closes, or in the one a rest or a road
  // falls in: what they are after was the scene's to settle.
  const chapters = listChapters(campaignId);
  const since = chapters.at(options.tickPressureCounters === false ? -1 : -2)?.createdAt ?? chapters.at(-1)?.createdAt ?? "";

  for (const npc of npcs) {
    let goals = npc.agency.goals;
    const pressure =
      options.tickPressureCounters === false
        ? npc.agency.pressure
        : tickPressure(npc.agency.pressure, transcript.includes(textKey(npc.name)));

    // The story's own question is settled at the table: such a goal climbs
    // to one step short and waits there. Not a departed companion's revenge,
    // whose last round is their return.
    // Nor one they have just talked over with the party (npc-goal-logic.ts
    // goalOnStage): the scene said what came of it.
    const played = stage.get(npc.id);
    const session = goals.session && !isAvengeGoal(npc.name, goals.session.text) ? goals.session.text : "";
    const waitsOnStory =
      Boolean(session) &&
      ((storyOpen && goalIsStorys(session, language, storyCore, storyWider)) ||
        Boolean(played && (played.at >= since || goalOnStage(session, language, played.passages, [npc.name, ...npc.aliases]))));
    for (let round = 0; round < rounds && goals.session && offStage(npc); round += 1) {
      const rolled = advanceSessionGoal(
        goals.session,
        npc.agency.personality,
        rollExpression("1d20").total,
      );
      const result = waitsOnStory && rolled.completed ? { ...rolled, completed: false, goal: { ...rolled.goal, progress: Math.max(0, rolled.goal.target - 1) } } : rolled;
      // A companion who left to gather help against the party (issue 503):
      // each round leaves a rumour, and the last one cues their return.
      facts.push(...avengingRound(campaignId, npc, { completed: result.completed, goal: result.goal }));
      if (result.completed) {
        facts.push({
          category: "npc",
          subject: npc.name,
          fact: `Off-screen, ${npc.name} achieved what they were working toward: ${asSentence(goals.session.text)}`,
        });
        goals = { ...goals, session: undefined };
      } else {
        goals = { ...goals, session: result.goal };
      }
    }

    patchNpcAgency(npc.id, { pressure, goals });
    // A companion's hidden employer's order comes on the same dice (issue
    // 503 Phase 8, src/lib/dm/companion-agenda.ts).
    agendaRounds(campaignId, npc, rounds);
    // Roster hygiene, decided from the counters just ticked. Protections
    // live in npc-archive-logic.ts; an NPC with standing, a romance or an
    // unfinished goal is never rostered out mid-thread.
    const held = standing.get(textKey(npc.name));
    const decision = shouldArchive({
      id: npc.id,
      name: npc.name,
      aliases: npc.aliases,
      ignored: pressure.ignored,
      engaged: pressure.engaged,
      archived: npc.archived,
      hasBond: npc.agency.bonds.length > 0 || Boolean(held?.relationship),
      hasRelationship: npc.agency.relations.length > 0,
      hasRomance: Boolean(held?.romance),
      hasPendingGoal: Boolean(goals.session),
    });
    if (decision.archive) {
      setNpcArchived(npc.id, true);
    }
    // Companions who left to bring down the party share an enemy, not a
    // prize: two of them on that goal are no rivals, whatever words it has.
    if (goals.session && offStage(npc) && !isAvengeGoal(npc.name, goals.session.text)) {
      holders.push({ npc, goalText: goals.session.text });
    }
  }

  // Two NPCs chasing the same prize contest it with opposed dice; the loser
  // resents the winner and the outcome surfaces as a rumor-ready fact.
  const pool = npcs.flatMap((npc) => {
    const { scene, session, ambition } = npc.agency.goals;
    return [scene, session?.text, ambition].filter((goal): goal is string => Boolean(goal));
  });
  // Where the story stands, so two NPCs at one ford are not rivals over it.
  const places = [
    ...listLocations(campaignId).flatMap((location) => [location.name, location.parentName ?? ""]),
    ...npcs.map((npc) => npc.location),
  ].filter(Boolean);
  // The people of the cast and the heroes, and the story itself: no word of
  // theirs is a prize.
  const backdrop = [
    ...npcs.flatMap((npc) => [npc.name, ...npc.aliases]),
    ...listSheets(campaignId).map((sheet) => sheet.name),
    ...(story?.cast ?? []).map((entry) => entry.name),
    ...storyCore,
    ...storyWider,
  ];
  const collisions = detectGoalCollisions(
    holders.map((holder) => ({ name: holder.npc.name, goalText: holder.goalText })),
    language,
    pool,
    places,
    backdrop,
  )
    // One outcome per rivalry: a pair that has one for this stake is done.
    .filter((collision) => {
      const a = holders.find((holder) => holder.npc.name === collision.a);
      const b = holders.find((holder) => holder.npc.name === collision.b);
      return Boolean(a && b) && !rivalrySettled(a!.npc.agency.relations, b!.npc.name, collision.over, language) && !rivalrySettled(b!.npc.agency.relations, a!.npc.name, collision.over, language);
    })
    .slice(0, 2);
  for (const collision of collisions) {
    const a = holders.find((holder) => holder.npc.name === collision.a);
    const b = holders.find((holder) => holder.npc.name === collision.b);
    if (!a || !b) {
      continue;
    }
    const rollA = rollExpression("1d20").total + (a.npc.agency.personality?.drive ?? 0);
    const rollB = rollExpression("1d20").total + (b.npc.agency.personality?.drive ?? 0);
    if (rollA === rollB) {
      continue;
    }
    const [winner, loser] = rollA > rollB ? [a.npc, b.npc] : [b.npc, a.npc];
    facts.push({
      category: "npc",
      subject: loser.name,
      fact: `Off-screen, ${winner.name} outmaneuvered ${loser.name} in their rivalry over "${collision.over}"; ${loser.name} lost ground and resents it.`,
    });
    patchNpcAgency(loser.id, {
      relations: shiftRelation(loser.agency.relations, winner.name, -1, rivalryNote("lost", collision.over)),
    });
    patchNpcAgency(winner.id, {
      relations: shiftRelation(winner.agency.relations, loser.name, -1, rivalryNote("won", collision.over)),
    });
  }

  // People change sides (the living world): their faction fell, they bear a
  // grudge against one of its own, or what they want fits another faction
  // better. On dice, at most one a pass (src/lib/dm/npc-allegiance-logic.ts).
  for (const change of changeSides(campaignId, language, offStage)) {
    facts.push({ category: "npc", subject: change.npcName, fact: sideChangeFact(change) });
  }

  // Every one of these is news the party may hear when it reaches a town
  // (src/lib/world/news.ts), and the GM's secret until then.
  if (facts.length) {
    const inserted = recordExtractedFacts(campaignId, facts, "simulation", {
      knownBy: "dm",
      news: true,
    });
    if (inserted.length) {
      publishEphemeral(campaignId, "facts_updated", {});
    }
  }
}

// Reads every NPC again (the goal pass above has just written their goals and
// grudges), rolls, and applies the side changes: the NPC's faction, and their
// feelings about the comrades they left (soured) and the ones they joined
// (warmed). A lasting companion's row is the party's, not the world's, and
// never changes sides here.
function changeSides(campaignId: string, language: ReturnType<typeof campaignLanguage>, offStage: (npc: Npc) => boolean): SideChange[] {
  const factions = listFactions(campaignId);
  if (!factions.length) {
    return [];
  }
  const cast = listNpcs(campaignId).filter((npc) => !npc.archived && !npc.companionSheetId);
  const free = cast.filter(offStage);
  const changes = sideChanges(
    free.map((npc) => ({
      id: npc.id,
      name: npc.name,
      factionId: npc.factionId,
      goals: [npc.agency.goals.session?.text, npc.agency.goals.ambition].filter((goal): goal is string => Boolean(goal)),
      relations: npc.agency.relations,
      boldness: npc.agency.personality?.boldness ?? 0,
      drive: npc.agency.personality?.drive ?? 0,
    })),
    factions.map((faction) => ({ id: faction.id, name: faction.name, goal: faction.goal, blurb: faction.blurb, tags: faction.tags, power: faction.power })),
    language,
    () => rollExpression("1d20").total,
  );
  for (const change of changes) {
    setNpcPlace(change.npcId, { factionId: change.toId });
    let relations = getNpcById(change.npcId)?.agency.relations ?? [];
    for (const other of cast) {
      if (other.id === change.npcId) continue;
      if (change.fromId && other.factionId === change.fromId) {
        relations = shiftRelation(relations, other.name, -1, `left ${change.fromName}`);
        patchNpcAgency(other.id, { relations: shiftRelation(other.agency.relations, change.npcName, -1, "turncoat") });
      } else if (change.toId && other.factionId === change.toId) {
        relations = shiftRelation(relations, other.name, 1, `joined ${change.toName}`);
      }
    }
    patchNpcAgency(change.npcId, { relations });
  }
  return changes;
}
