import { getCampaignById, setStoryArc } from "@/lib/db/campaigns";
import { tickedObjective } from "@/lib/dm/binder-tools";
import { listMessagesInSeqRange } from "@/lib/db/messages";
import { latestSeq } from "@/lib/db/campaigns";
import { getOpenChapter, listChapters } from "@/lib/db/chapters";
import { slainFoeNames } from "@/lib/db/encounters";
import { listLocations } from "@/lib/db/locations";
import { listNpcs } from "@/lib/db/npcs";
import { listSheets } from "@/lib/db/sheets";
import { publishEphemeral } from "@/lib/events";
import { narratorIsAi } from "@/lib/dm/viewer";
import { requestDmMessage } from "@/lib/dm/model";
import { arcTextTimeoutMs } from "@/lib/model-client";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import { currentAct, sagaIndexOf, type ArcBeat, type StoryArc, type Waypoint } from "@/lib/dm/arc-logic";
import type { Campaign } from "@/lib/db/campaigns";
import {
  activeBeat,
  closeTickedBeats,
  lexicalMatch,
  matchSignal,
  openActBeats,
  parseWaypointJudge,
  passagesForSteps,
  passagesOf,
  setWaypointDone,
  signalFromToolCall,
  taggedWaypoint,
  tickWaypoints,
  type RecordPassage,
} from "@/lib/dm/waypoint-logic";
import { mergedCallText } from "@/lib/dm/tool-merge-logic";
import { GUESS_IS_NOT_EVENT } from "@/lib/dm/fact-logic";

// Ticking the waypoints of the act in play (issue #31). Two sources, in order
// of trust: the DM's own tool calls, which name the place, person, item,
// objective or foe outright and cost no model call; and the judge, one
// small YES-list call on the chapter's cadence for whatever the tools did
// not catch (a narrative step, or an arrival the DM narrated without
// move_party). A tool call ticks a step when the DM tags it with the [NOW]
// step's number, or when the name it used matches the step's words. A name
// worded differently and untagged is left to the judge: no similarity score
// can tell "the drowned cathedral" from a different place that reads like
// it, and its scale changes with the embedding model.
//
// Both sources tick the steps of every beat of the act still to settle, not
// only [NOW] (waypoint-logic.ts, "the arc credits what happened"): a table
// that finds the journal two beats early has found it.

type ToolCall = { name: string; rawArguments: string };

// Which open waypoints, if any, the turn's tool calls satisfied. Returns
// the texts ticked, for the caller's debug line. `enemyNames` are the foes
// of the encounter as it stood BEFORE the calls ran, since end_encounter
// has no names of its own. `accepted` holds the calls the engine has run
// without an error: a step a call's tag names ticks only for one of those,
// so a refused move_party cannot claim an arrival. `refused` holds the calls
// the engine ran and turned down: they tick nothing by name either (a
// move_party refused for its scene once ticked the place it named, and the
// DM narrated an arrival the map never made).
export async function tickWaypointsFromCalls(
  campaignId: string,
  calls: ToolCall[],
  extra: { enemyNames?: string[]; accepted?: ReadonlySet<ToolCall>; refused?: ReadonlySet<ToolCall> } = {},
): Promise<string[]> {
  const campaign = getCampaignById(campaignId);
  if (!campaign?.storyArc || !narratorIsAi(campaign.gameSettings.dmMode) || !calls.length) {
    return [];
  }
  const beats = openActBeats(campaign.storyArc).filter(({ beat }) => beat.waypoints?.some((waypoint) => !waypoint.done));
  if (!beats.length) {
    return [];
  }
  const matched = matchCalls(campaign, beats, calls, extra);
  if (!matched.size) {
    return [];
  }
  return applyTicks(campaignId, campaign.storyArc, matched);
}

type TickExtra = { enemyNames?: string[]; accepted?: ReadonlySet<ToolCall>; refused?: ReadonlySet<ToolCall> };
type OpenBeat = { beat: ArcBeat; number: number };
// Step indexes by the number of the beat they are on.
type Ticks = Map<number, Set<number>>;

function addTick(ticks: Ticks, beatNumber: number, index: number) {
  const set = ticks.get(beatNumber) ?? new Set<number>();
  set.add(index);
  ticks.set(beatNumber, set);
}

// The open waypoints of `beats` the calls satisfy. A `waypoint` tag names a
// step of the [NOW] beat, the only checklist the DM is shown in full; a name
// ticks whichever beat of the act lists it.
function matchCalls(campaign: Campaign, beats: readonly OpenBeat[], calls: ToolCall[], extra: TickExtra): Ticks {
  const matched: Ticks = new Map();
  const now = beats.find(({ beat }) => beat.status === "active");
  for (const call of calls) {
    if (extra.refused?.has(call)) {
      continue;
    }
    // Read under the names it ran by: a retired tool, an older argument name.
    const ran = mergedCallText(call.name, call.rawArguments);
    const tagged = now && extra.accepted?.has(call) ? taggedWaypoint(now.beat, ran.name, ran.rawArguments) : null;
    if (now && tagged !== null) {
      addTick(matched, now.number, tagged);
    }
    const signal = signalFromToolCall(ran.name, ran.rawArguments, {
      enemyNames: extra.enemyNames,
      objectiveText: ran.name === "tick_objective" ? objectiveText(campaign.id, ran.rawArguments) : undefined,
    });
    if (signal) {
      for (const { beat, number } of beats) {
        for (const index of matchSignal(beat, signal, campaign.gameSettings.tableLanguage)) {
          addTick(matched, number, index);
        }
      }
    }
  }
  return matched;
}

// The beats of the act still to settle as they stood before a reply's calls
// ticked them, or null.
export type BeatMark = OpenBeat[] | null;

export function markActiveBeat(campaignId: string): BeatMark {
  const arc = getCampaignById(campaignId)?.storyArc;
  return arc ? openActBeats(arc) : null;
}

// A reply's waypoints tick before its beat is judged, from calls that have
// not run yet (issue #31: the arrival and the beat it lands in resolve in
// order). Once they have run, a step only a refused call (or a refused item
// of a call's list) named is open again: a grant_item refused for the Sun
// Blade had ticked "Recover the Sun Blade" with the blade nowhere on the
// sheet. A beat the same reply's complete_beat already closed keeps what
// the claim stood on. Returns the texts opened again.
export function settleEarlyTicks(campaignId: string, mark: BeatMark, calls: ToolCall[], extra: TickExtra): string[] {
  const campaign = getCampaignById(campaignId);
  if (!mark?.length || !campaign?.storyArc) {
    return [];
  }
  const stood = mark.filter(({ number }) => {
    const beat = campaign.storyArc?.beats[number - 1];
    return beat && (beat.status === "active" || beat.status === "pending");
  });
  if (!stood.length) {
    return [];
  }
  const done = matchCalls(campaign, stood, calls.filter((call) => extra.accepted?.has(call)), extra);
  let arc = campaign.storyArc;
  const opened: string[] = [];
  for (const { beat: before, number } of stood) {
    const now = campaign.storyArc.beats[number - 1];
    (now.waypoints ?? []).forEach((waypoint, index) => {
      if (waypoint.done && !before.waypoints?.[index]?.done && !done.get(number)?.has(index)) {
        arc = setWaypointDone(arc, number, index, false);
        opened.push(waypoint.text);
      }
    });
  }
  if (!opened.length) {
    return [];
  }
  setStoryArc(campaignId, arc);
  publishEphemeral(campaignId, "arc_updated", {});
  return opened;
}

function objectiveText(campaignId: string, rawArguments: string): string | undefined {
  try {
    const found = tickedObjective(campaignId, rawArguments);
    return found ? `${found.quest.title} ${found.objective.text}` : undefined;
  } catch {
    return undefined;
  }
}

function applyTicks(campaignId: string, arc: StoryArc, ticks: Ticks): string[] {
  let next = arc;
  const ticked: string[] = [];
  for (const [beatNumber, indexes] of ticks) {
    const after = tickWaypoints(next, beatNumber, [...indexes]);
    if (after === next) {
      continue;
    }
    for (const index of indexes) {
      const waypoint = arc.beats[beatNumber - 1].waypoints?.[index];
      if (waypoint && !waypoint.done) {
        ticked.push(waypoint.text);
      }
    }
    if (process.env.DM_DEBUG) {
      console.log(`[dm-debug] waypoints ticked on beat ${beatNumber}: ${[...indexes].map((index) => arc.beats[beatNumber - 1].waypoints?.[index]?.text ?? "").join(" | ")}`);
    }
    next = after;
  }
  if (next === arc) {
    return [];
  }
  setStoryArc(campaignId, next);
  // The lead's arc card refetches on this; players never see the arc.
  publishEphemeral(campaignId, "arc_updated", {});
  return ticked;
}

// Closes every beat of the act in play whose steps are all ticked
// (waypoint-logic.ts closeTickedBeats) and returns how many it closed, for
// the chapter's count. chapter-close.ts calls it at the end of every turn,
// once the reply's ticks have settled, so a beat no longer waits for a
// complete_beat the model sends about half the time.
export function closeBeatsTickedOut(campaignId: string): number {
  const arc = getCampaignById(campaignId)?.storyArc;
  if (!arc) {
    return 0;
  }
  const settled = closeTickedBeats(arc);
  if (!settled.closed.length) {
    return 0;
  }
  setStoryArc(campaignId, settled.arc);
  publishEphemeral(campaignId, "arc_updated", {});
  if (process.env.DM_DEBUG) {
    console.log(`[dm-debug] beats closed with every waypoint ticked: ${settled.closed.join(", ")}`);
  }
  return settled.closed.length;
}

// ---- the judge ----

const WAYPOINT_JUDGE_SYSTEM = `You are checking which steps of a D&D story have already happened. You are given the open steps of the act in play, numbered, each under the beat it belongs to; what the server's own record holds; what the act's finished chapters record; passages of the act's play picked for the steps; and the most recent play. Reply with ONLY a JSON array of the numbers of the steps that have clearly and fully happened at any time in this act, for example [2] or [1,3]. A step counts whenever it happened and in whatever order: a thing the party found before the story reached its beat is found, and a step under a beat marked ahead is judged like any other. Working toward a step is not the step. A step to defeat someone has also happened when the party settled them without a fight, so they no longer stand in the way (talked down, won over, driven off, outwitted). ${GUESS_IS_NOT_EVENT} Reply [] if none has.`;

// How much of each part the judge is handed. One act's open steps are a
// dozen at most where a model wrote the act (four a beat); a storyboard's act
// can hold a hundred beats, and the judge reads the nearest.
const JUDGE_STEPS = 16;
const JUDGE_RECENT = 8;
const JUDGE_RECENT_CHARS = 6_000;
const JUDGE_PASSAGE_CHARS = 360;
const JUDGE_PASSAGES_CHARS = 6_000;
const JUDGE_CHAPTER_CHARS = 700;
const JUDGE_CHAPTERS_CHARS = 3_000;

type OpenStep = { waypoint: Waypoint; index: number; number: number; beat: ArcBeat };

// Where the act in play began in the transcript, and the chapters of it that
// have closed. Chapters are stamped with their act as they close
// (chapter-close.ts); a table whose chapters predate that reads the open
// chapter alone.
function actRecord(campaignId: string, arc: StoryArc) {
  const act = currentAct(arc);
  const saga = sagaIndexOf(arc);
  const closed = listChapters(campaignId).filter((chapter) => chapter.status === "closed" && chapter.act === act && (chapter.saga ?? 1) === saga);
  const open = getOpenChapter(campaignId);
  const from = closed.length ? Math.min(...closed.map((chapter) => chapter.seqStart)) : (open?.seqStart ?? 0);
  return { from, closed };
}

// What the engine itself holds that a step names: a thing on a hero's sheet,
// a person the party has met, a place it has stood in, a foe killed in this
// act. Facts, not readings, so the judge need not find them in the prose.
function serverRecord(campaign: Campaign, steps: readonly OpenStep[], since: string): string[] {
  const language = campaign.gameSettings.tableLanguage;
  const named = (kind: Waypoint["kind"], name: string) => steps.some((step) => step.waypoint.kind === kind && lexicalMatch(step.waypoint.text, name, language));
  const lines: string[] = [];
  try {
    for (const sheet of listSheets(campaign.id)) {
      const held = sheet.equipment.map((item) => item.name).filter((name) => named("item", name));
      if (held.length) {
        lines.push(`${sheet.name} carries: ${[...new Set(held)].join(", ")}.`);
      }
    }
    const met = listNpcs(campaign.id).filter((npc) => npc.metAt && named("npc", npc.name)).map((npc) => npc.name);
    if (met.length) {
      lines.push(`The party has met: ${met.join(", ")}.`);
    }
    const stood = listLocations(campaign.id).filter((place) => place.visited && named("place", place.name)).map((place) => place.name);
    if (stood.length) {
      lines.push(`The party has been to: ${stood.join(", ")}.`);
    }
    const slain = [...new Set(slainFoeNames(campaign.id, since))].filter((name) => named("fight", name));
    if (slain.length) {
      lines.push(`Killed in a fight this act: ${slain.join(", ")}.`);
    }
  } catch (error) {
    console.error(`[arc] campaign ${campaign.id}: could not read the server's record for the waypoint judge`, error);
  }
  return lines;
}

// What the judge reads, as one user message. Exported for its suite
// (scripts/test-arc-keeps-up.mjs), which holds it to the run's own record.
export function waypointJudgeRequest(campaign: Campaign, arc: StoryArc): { steps: OpenStep[]; user: string } | null {
  const steps: OpenStep[] = openActBeats(arc)
    .flatMap(({ beat, number }) => (beat.waypoints ?? []).map((waypoint, index) => ({ waypoint, index, number, beat })))
    .filter((step) => !step.waypoint.done)
    .slice(0, JUDGE_STEPS);
  if (!steps.length) {
    return null;
  }
  const { from, closed } = actRecord(campaign.id, arc);
  const play = listMessagesInSeqRange(campaign.id, from, latestSeq(campaign.id)).filter((message) => message.authorType !== "system");
  if (!play.length) {
    return null;
  }
  const who = (message: (typeof play)[number]) => (message.authorType === "dm" ? "GM" : "Player");
  const recentMessages = play.slice(-JUDGE_RECENT);
  const recent = recentMessages
    .map((message) => `${who(message)}: ${message.content}`)
    .join("\n\n")
    .slice(-JUDGE_RECENT_CHARS);
  const listed: string[] = [];
  let shownBeat = 0;
  steps.forEach((step, at) => {
    if (step.number !== shownBeat) {
      shownBeat = step.number;
      listed.push(`Beat ${step.number} (${step.beat.status === "active" ? "now" : "ahead"}): ${step.beat.text}`);
    }
    listed.push(`${at + 1}. ${step.waypoint.text}`);
  });

  // The act before the recent play, read by the steps' own words.
  const earlier = play.slice(0, -JUDGE_RECENT).flatMap((message) => passagesOf({ seq: message.seq, who: who(message), content: message.content }, JUDGE_PASSAGE_CHARS));
  const picked = passagesForSteps(steps.map((step) => step.waypoint.text), earlier, campaign.gameSettings.tableLanguage, steps.length > 8 ? 1 : 2);
  const forSteps = new Map<RecordPassage, number[]>();
  picked.forEach((passages, at) => {
    for (const passage of passages) {
      forSteps.set(passage, [...(forSteps.get(passage) ?? []), at + 1]);
    }
  });
  const passageLines: string[] = [];
  let spent = 0;
  for (const [passage, numbers] of [...forSteps].sort((a, b) => a[0].seq - b[0].seq)) {
    const line = `(for step ${numbers.join(", ")}) ${passage.who}: ${passage.text}`;
    if (spent + line.length > JUDGE_PASSAGES_CHARS) {
      break;
    }
    passageLines.push(line);
    spent += line.length;
  }

  const chapterLines: string[] = [];
  let chapterChars = 0;
  for (const chapter of closed) {
    const line = `Chapter ${chapter.index}, "${chapter.title}": ${(chapter.summary || chapter.highlights.join(" ")).slice(0, JUDGE_CHAPTER_CHARS)}`;
    if (chapterChars + line.length > JUDGE_CHAPTERS_CHARS) {
      break;
    }
    chapterLines.push(line);
    chapterChars += line.length;
  }
  const since = closed[0]?.createdAt ?? getOpenChapter(campaign.id)?.createdAt ?? "";
  const held = serverRecord(campaign, steps, since);
  const user = [
    `Open steps:\n${listed.join("\n")}`,
    held.length ? `The server's own record:\n${held.join("\n")}` : "",
    chapterLines.length ? `What the act's finished chapters record:\n${chapterLines.join("\n")}` : "",
    passageLines.length ? `Passages of the act's play, picked for the steps:\n${passageLines.join("\n")}` : "",
    `Recent play:\n${recent}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return { steps, user };
}

// The backstop: one small call that reads the act's record and ticks
// whichever open waypoints it shows, on [NOW] and on the beats ahead.
// Returns the texts ticked. Any failure ticks nothing; the tools and the
// next cadence remain.
export async function judgeWaypoints(campaignId: string): Promise<string[]> {
  try {
    const campaign = getCampaignById(campaignId);
    if (!campaign?.storyArc || !activeBeat(campaign.storyArc)) {
      return [];
    }
    const asked = waypointJudgeRequest(campaign, campaign.storyArc);
    if (!asked) {
      return [];
    }
    const { message, error } = await requestDmMessage(
      campaign.settings,
      [
        { role: "system", content: WAYPOINT_JUDGE_SYSTEM },
        { role: "user", content: asked.user },
      ],
      { meta: { task: "waypoint_judge" }, timeoutMs: arcTextTimeoutMs() },
    );
    if (error) {
      return [];
    }
    const raw = stripReasoningArtifacts(typeof message?.content === "string" ? message.content : "");
    const picked = parseWaypointJudge(raw, asked.steps.length).map((at) => asked.steps[at]);
    if (process.env.DM_DEBUG) {
      console.log(`[dm-debug] waypoint judge: ${raw.slice(0, 40)} -> ${picked.map((step) => `${step.number}.${step.index + 1}`).join(",") || "none"}`);
    }
    if (!picked.length) {
      return [];
    }
    // The arc as stored now: the call was out for seconds, and a step ticked
    // or a beat closed meanwhile stays as it is (tickWaypoints ignores both).
    const arc = getCampaignById(campaignId)?.storyArc;
    if (!arc) {
      return [];
    }
    const ticks: Ticks = new Map();
    for (const step of picked) {
      // By its words, not its place in a list that may have moved.
      if (arc.beats[step.number - 1]?.waypoints?.[step.index]?.text === step.waypoint.text) {
        addTick(ticks, step.number, step.index);
      }
    }
    return applyTicks(campaignId, arc, ticks);
  } catch {
    return [];
  }
}
