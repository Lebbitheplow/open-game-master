import { campaignSeats, getCampaignById, latestSeq, setStoryArc } from "@/lib/db/campaigns";
import { tickedObjective } from "@/lib/dm/binder-tools";
import { getOpenChapter, listChapters } from "@/lib/db/chapters";
import { getActiveEncounter, getLatestEndedEncounter, slainFoeNames } from "@/lib/db/encounters";
import { getLocationByName, listLocations } from "@/lib/db/locations";
import { getNpcByName, listNpcs } from "@/lib/db/npcs";
import { listSheets } from "@/lib/db/sheets";
import { stems } from "@/lib/language/language";
import { textKey } from "@/lib/language/text-logic";
import { publishEphemeral } from "@/lib/events";
import { hasHumanDm, narratorIsAi } from "@/lib/dm/viewer";
import { requestDmMessage } from "@/lib/dm/model";
import { arcTextTimeoutMs } from "@/lib/model-client";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import { completeBeat, currentAct, sagaIndexOf, type ArcBeat, type StoryArc, type Waypoint } from "@/lib/dm/arc-logic";
import type { Campaign } from "@/lib/db/campaigns";
import {
  activeBeat,
  closeTickedBeats,
  lexicalMatch,
  beatGated,
  lastBeat,
  markReady,
  matchSignal,
  openActBeats,
  placeFitsStep,
  setWaypointDone,
  signalFromToolCall,
  taggedWaypoint,
  tickWaypoints,
  tickedOut,
  type WaypointSignal,
} from "@/lib/dm/waypoint-logic";
import { fightShown, parseClaims, peopleNamedIn, stepUnproven, type StepClaim, type StoryRecord } from "@/lib/dm/story-evidence-logic";
import { awaitingAnswer, passageLines as linesForSteps, peopleOnRecord, placesWithin, playersSpokeSince, playSince, storyPlaces, storyRecord } from "@/lib/dm/story-evidence";
import { mergedCallText } from "@/lib/dm/tool-merge-logic";
import { unnumbered } from "@/lib/dm/encounter-logic";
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
  return applyTicks(campaignId, campaign.storyArc, matched, () => fightAtHand(campaignId));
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

// Whether a call only wrote something down about a place the party is not
// in, or a person who is not with them: a tower described before anyone set
// out for it, a captain registered at a post three days off. The step waits
// for the party to get there. Read from the record; one with nothing on
// record is taken at the call's word, as before.
function elsewhere(campaignId: string, tool: string, signal: WaypointSignal): boolean {
  if (tool === "update_location") {
    const place = getLocationByName(campaignId, signal.names[0]);
    return Boolean(place && !place.visited && !place.isCurrent);
  }
  if (tool !== "set_npc") {
    return false;
  }
  const npc = getNpcByName(campaignId, signal.names[0]);
  if (!npc || npc.metAt || !npc.location) {
    return false;
  }
  const at = getLocationByName(campaignId, npc.location);
  return Boolean(at) && !storyPlaces(campaignId).some((place) => [...place.names, ...place.within].some((name) => textKey(name) === textKey(at!.name)));
}

// Whether a tagged call is about the thing its step names, and not only of
// its kind. A place has to be the step's own (waypoint-logic.ts
// placeFitsStep); a step that names somebody on record is that person's; a
// thing shares a word with its step. A fight, and a person nobody has on
// record, is the GM's word.
function tagFits(campaign: Campaign, step: Waypoint, signal: WaypointSignal, rawArguments: string): boolean {
  const language = campaign.gameSettings.tableLanguage;
  if (step.kind === "place") {
    const places = listLocations(campaign.id);
    return signal.names.some((name) => {
      const place = getLocationByName(campaign.id, name);
      const args = argsOf(rawArguments);
      const told = ["description", "layoutDescription"].map((key) => args[key]).filter((text) => typeof text === "string");
      return placeFitsStep(step.text, { names: [name, ...(place ? [place.name, ...place.aliases] : [])], within: place ? placesWithin(places, place) : [], told: [place?.layoutDescription ?? "", ...told].join(" ") }, language);
    });
  }
  if (step.kind === "npc") {
    const meant = peopleNamedIn(step.text, { people: peopleOnRecord(campaign.id), language });
    return !meant.length || signal.names.some((name) => meant.some((person) => person.names.some((known) => textKey(known) === textKey(name))) || lexicalMatch(step.text, name, language));
  }
  if (step.kind === "item") {
    const wanted = new Set(stems(step.text, language));
    return signal.names.some((name) => stems(name, language).some((stem) => wanted.has(stem)));
  }
  return true;
}

function argsOf(rawArguments: string): Record<string, unknown> {
  try {
    return (JSON.parse(rawArguments || "{}") ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}

// What a call is told when its `waypoint` tag named a step it is not about:
// which step that is, and that it waits. Null when the tag fits, or there is
// none. `mark`: the beats as they stood before the reply's calls.
export function tagNote(campaignId: string, mark: BeatMark, call: ToolCall): string | null {
  const campaign = getCampaignById(campaignId);
  const now = mark?.find(({ beat }) => beat.status === "active");
  const ran = mergedCallText(call.name, call.rawArguments);
  const tagged = now ? taggedWaypoint(now.beat, ran.name, ran.rawArguments) : null;
  const signal = tagged === null ? null : signalFromToolCall(ran.name, ran.rawArguments);
  const step = tagged === null ? null : now!.beat.waypoints![tagged];
  if (!campaign || !narratorIsAi(campaign.gameSettings.dmMode) || !signal || !step || tagFits(campaign, step, signal, ran.rawArguments)) {
    return null;
  }
  return `Step ${tagged! + 1} is "${step.text}", and ${signal.names.join(", ")} is not that, so the step stays open. Tag it on the call that gets there.`;
}

// The fight the calls of this reply are ending, or have just ended.
const fightAtHand = (campaignId: string) => (getActiveEncounter(campaignId) ?? getLatestEndedEncounter(campaignId))?.id ?? "";

// The steps a won fight ticks. It is the fight of one beat: the nearest whose
// steps its foes match, or the one the tag names. A deck crew put down for
// one beat is not the fight the beat after it asks for, and one fight had
// counted for both (full campaign of 2027-01-01). Inside that beat every step
// takes a foe of its own. Asked again once the fight is counted, it answers
// with what it ticked.
function fightSteps(campaign: Campaign, beats: readonly OpenBeat[], signal: WaypointSignal, tagged: { number: number; index: number } | null, fight: string): Array<{ number: number; index: number }> {
  const counted = (getCampaignById(campaign.id)?.storyArc?.beats ?? []).flatMap((beat, at) => (beat.waypoints ?? []).flatMap((step, index) => (fight && step.fight === fight ? [{ number: at + 1, index }] : [])));
  if (counted.length) {
    return counted;
  }
  const language = campaign.gameSettings.tableLanguage;
  // Three deck hands are one foe here, by whatever number each goes.
  const kind = (name: string) => textKey(unnumbered(name).base);
  for (const { beat, number } of tagged ? beats.filter((entry) => entry.number === tagged.number) : beats) {
    const spent = new Set<string>();
    const steps = matchSignal(beat, signal, language).filter((index) => {
      const own = signal.names.filter((name) => !spent.has(kind(name)) && lexicalMatch(beat.waypoints![index].text, name, language));
      own.forEach((name) => spent.add(kind(name)));
      return own.length > 0 || index === tagged?.index;
    });
    const all = tagged && !steps.includes(tagged.index) ? [tagged.index, ...steps] : steps;
    if (all.length) {
      return all.map((index) => ({ number, index }));
    }
  }
  return [];
}

// The open waypoints of `beats` the calls satisfy. A `waypoint` tag names a
// step of the [NOW] beat, the only checklist the DM is shown in full; a name
// ticks whichever beat of the act lists it.
function matchCalls(campaign: Campaign, beats: readonly OpenBeat[], calls: ToolCall[], extra: TickExtra): Ticks {
  const matched: Ticks = new Map();
  const noted: Array<{ number: number; index: number }> = [];
  const now = beats.find(({ beat }) => beat.status === "active");
  for (const call of calls) {
    if (extra.refused?.has(call)) {
      continue;
    }
    // Read under the names it ran by: a retired tool, an older argument name.
    const ran = mergedCallText(call.name, call.rawArguments);
    const tagged = now && extra.accepted?.has(call) ? taggedWaypoint(now.beat, ran.name, ran.rawArguments) : null;
    const signal = signalFromToolCall(ran.name, ran.rawArguments, {
      enemyNames: extra.enemyNames,
      objectiveText: ran.name === "tick_objective" ? objectiveText(campaign.id, ran.rawArguments) : undefined,
    });
    if (ran.name === "end_encounter") {
      const own = now && tagged !== null ? { number: now.number, index: tagged } : null;
      for (const { number, index } of fightSteps(campaign, beats, signal ?? { kind: "fight", names: [] }, own, fightAtHand(campaign.id))) {
        addTick(matched, number, index);
      }
      continue;
    }
    if (now && tagged !== null && (!signal || tagFits(campaign, now.beat.waypoints![tagged], signal, ran.rawArguments))) {
      addTick(matched, now.number, tagged);
    }
    if (signal && !elsewhere(campaign.id, ran.name, signal)) {
      // Writing somebody down is not meeting them. The [NOW] beat takes the
      // GM's word for it, since that is the scene being played; a beat ahead
      // waits until the party has dealt with them, for the judge to find the
      // talk in the play, or for something else of that beat to have happened
      // (below). An act's whole cast registered in one reply ticked the steps
      // of beats nobody had reached.
      const onlyNoted = ran.name === "set_npc" && !getNpcByName(campaign.id, signal.names[0])?.metAt;
      for (const { beat, number } of beats) {
        for (const index of matchSignal(beat, signal, campaign.gameSettings.tableLanguage)) {
          if (onlyNoted && beat.status !== "active") {
            noted.push({ number, index });
          } else {
            addTick(matched, number, index);
          }
        }
      }
    }
  }
  // A beat the party has got to, whichever call came first: its place reached,
  // its thing found. Who is written down there is who they found.
  const reached = new Set(beats.filter(({ beat, number }) => matched.has(number) || beat.waypoints?.some((step) => step.done)).map(({ number }) => number));
  for (const { number, index } of noted) {
    if (reached.has(number)) {
      addTick(matched, number, index);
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

// `fightOf`: the fight a fight step is ticked by, kept on the step.
function applyTicks(campaignId: string, arc: StoryArc, ticks: Ticks, fightOf: (beat: number, index: number) => string): string[] {
  let next = arc;
  const ticked: string[] = [];
  for (const [beatNumber, indexes] of ticks) {
    const after = [...indexes].reduce((now, index) => tickWaypoints(now, beatNumber, [index], fightOf(beatNumber, index)), next);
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
//
// Where the engine keeps the plan, a choice the newest reply put to the
// players holds every beat open until they have made it, and the saga's last
// beat waits for one post more than that: marked as told when its steps are
// all ticked (or the GM reported it, arc.ts handleCompleteBeat), it closes
// once the players have posted after it and no fight is running.
export function closeBeatsTickedOut(campaignId: string): number {
  const campaign = getCampaignById(campaignId);
  const arc = campaign?.storyArc;
  if (!campaign || !arc) {
    return 0;
  }
  const kept = narratorIsAi(campaign.gameSettings.dmMode) && !hasHumanDm(campaignSeats(campaign));
  if (kept && awaitingAnswer(campaign)) {
    return 0;
  }
  let settled = closeTickedBeats(arc, { lastToo: !kept });
  const number = kept ? lastBeat(settled.arc) : null;
  const last = number === null ? null : settled.arc.beats[number - 1];
  if (number !== null && last && (tickedOut(last) || (last.readyAt !== undefined && !beatGated(last)))) {
    if (last.readyAt === undefined) {
      settled = { ...settled, arc: markReady(settled.arc, number, latestSeq(campaignId)) };
    } else if (playersSpokeSince(campaignId, last.readyAt) && !getActiveEncounter(campaignId)) {
      settled = { arc: completeBeat(settled.arc, number)?.arc ?? settled.arc, closed: [...settled.closed, number] };
    }
  }
  if (settled.arc === arc) {
    return 0;
  }
  setStoryArc(campaignId, settled.arc);
  publishEphemeral(campaignId, "arc_updated", {});
  if (process.env.DM_DEBUG && settled.closed.length) {
    console.log(`[dm-debug] beats closed with every waypoint ticked: ${settled.closed.join(", ")}`);
  }
  return settled.closed.length;
}

// ---- the judge ----

const WAYPOINT_JUDGE_SYSTEM = `You are checking which steps of a D&D story have already happened. You are given the open steps of the act in play, numbered, each under the beat it belongs to; what the server's own record holds; what the act's finished chapters record; passages of the act's play picked for the steps; and the most recent play. Reply with ONLY a JSON array, one entry for each step that has clearly and fully happened at any time in this act: [{"step": 2, "quote": "the words of the play that show it"}]. Copy each quote word for word from one passage or line of the play, a sentence or two that tells of the thing happening; a step you cannot quote has not happened. A step counts whenever it happened and in whatever order: a thing the party found before the story reached its beat is found, and a step under a beat marked ahead is judged like any other. Working toward a step is not the step, and neither is planning it, asking about it, being offered it or seeing the place from afar. A choice counts once the players have made it, never when it is put to them. A step to defeat someone has also happened when the party settled them without a fight, so they no longer stand in the way (talked down, won over, driven off, outwitted). ${GUESS_IS_NOT_EVENT} Reply [] if none has.`;

// How much of each part the judge is handed. One act's open steps are a
// dozen at most where a model wrote the act (four a beat); a storyboard's act
// can hold a hundred beats, and the judge reads the nearest.
const JUDGE_STEPS = 16;
const JUDGE_RECENT = 8;
const JUDGE_RECENT_CHARS = 6_000;
const JUDGE_PASSAGES = { passageChars: 360, totalChars: 6_000 };
const JUDGE_CHAPTER_CHARS = 700;
const JUDGE_CHAPTERS_CHARS = 3_000;

type OpenStep = { waypoint: Waypoint; index: number; number: number; beat: ArcBeat };

// Where the act in play began in the transcript, and the chapters of it that
// have closed. Chapters are stamped with their act as they close
// (chapter-close.ts); a table whose chapters predate that reads the open
// chapter alone.
export function actRecord(campaignId: string, arc: StoryArc) {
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
    const met = listNpcs(campaign.id).filter((npc) => npc.metAt && [npc.name, ...npc.aliases].some((name) => named("npc", name))).map((npc) => npc.name);
    if (met.length) {
      lines.push(`The party has met: ${met.join(", ")}.`);
    }
    const stood = storyPlaces(campaign.id).filter((place) => [...place.names, ...place.within].some((name) => named("place", name)));
    if (stood.length) {
      lines.push(`The party has been to: ${stood.map((place) => (place.within[0] ? `${place.names[0]} (part of ${place.within[0]})` : place.names[0])).join(", ")}.`);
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
export function waypointJudgeRequest(campaign: Campaign, arc: StoryArc): { steps: OpenStep[]; user: string; record: StoryRecord } | null {
  const steps: OpenStep[] = openActBeats(arc)
    .flatMap(({ beat, number }) => (beat.waypoints ?? []).map((waypoint, index) => ({ waypoint, index, number, beat })))
    .filter((step) => !step.waypoint.done)
    .slice(0, JUDGE_STEPS);
  if (!steps.length) {
    return null;
  }
  const { from, closed } = actRecord(campaign.id, arc);
  const play = playSince(campaign.id, from);
  if (!play.length) {
    return null;
  }
  const recentMessages = play.slice(-JUDGE_RECENT);
  const recent = recentMessages
    .map((message) => `${message.who}: ${message.content}`)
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
  const passageLines = linesForSteps(
    steps.map((step) => step.waypoint.text),
    play.slice(0, -JUDGE_RECENT),
    campaign,
    { ...JUDGE_PASSAGES, perStep: steps.length > 8 ? 1 : 2 },
  );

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
  return { steps, user, record: storyRecord(campaign, play, since, arc) };
}

// The judge's claims, each with what is missing before it counts (null when
// nothing is). Read in the order of the plan, since what one step is proved
// by is not there for the next beat's: a fight is the fight of one beat, and
// one line of the play tells of one find. "A second survey page" and "the
// survey pages recovered from the hold" were both given the same slate (full
// campaign of 2027-01-01).
export function provenClaims(claims: readonly StepClaim[], steps: readonly OpenStep[], record: StoryRecord): Array<{ step: OpenStep; missing: string | null; fight: string }> {
  const spent = new Map(record.fights.flatMap((fight) => (fight.beat ? [[fight.id, fight.beat] as const] : [])));
  const finds = new Map<string, number>();
  return [...claims]
    .sort((a, b) => a.at - b.at)
    .map((claim) => {
      const step = steps[claim.at];
      const { kind, text } = step.waypoint;
      const free = record.fights.filter((fight) => (spent.get(fight.id) ?? step.number) === step.number);
      const missing = stepUnproven({ kind, text, beat: step.beat.text }, claim.quote, kind === "fight" ? { ...record, beaten: free.flatMap((fight) => fight.beaten) } : record);
      if (kind === "fight") {
        const fight = fightShown(text, claim.quote, record);
        if (fight && (spent.get(fight.id) ?? step.number) !== step.number) {
          return { step, missing: "counted for another beat", fight: "" };
        }
        if (fight && missing === null) {
          spent.set(fight.id, step.number);
        }
        return { step, missing, fight: missing === null ? (fight?.id ?? "") : "" };
      }
      const line = kind === "item" && missing === null ? textKey(claim.quote) : "";
      if (line && (finds.get(line) ?? step.number) !== step.number) {
        return { step, missing: "counted for another beat", fight: "" };
      }
      if (line) {
        finds.set(line, step.number);
      }
      return { step, missing, fight: "" };
    });
}

// The backstop: one small call that reads the act's record and ticks
// whichever open waypoints it shows, on [NOW] and on the beats ahead. A step
// it names ticks only when the server can check it (story-evidence-logic.ts):
// told in bare numbers, it credited a tower seen from the road and the inside
// of a building the party stood outside (full campaign of 2026-12-28).
// Returns the texts ticked. Any failure ticks nothing; the tools and the
// next cadence remain.
export async function judgeWaypoints(campaignId: string, options: { answering?: boolean } = {}): Promise<string[]> {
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
    // What it names is a claim until the record or its own quote proves it.
    const claims = provenClaims(parseClaims(raw, asked.steps.length), asked.steps, { ...asked.record, answering: options.answering });
    const picked = claims.filter((claim) => claim.missing === null);
    if (process.env.DM_DEBUG) {
      console.log(`[dm-debug] waypoint judge: ${raw.slice(0, 40)} -> ${claims.map(({ step, missing }) => `${step.number}.${step.index + 1}${missing ? ` (${missing})` : ""}`).join(", ") || "none"}`);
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
    const fights = new Map<string, string>();
    for (const { step, fight } of picked) {
      // By its words, not its place in a list that may have moved.
      if (arc.beats[step.number - 1]?.waypoints?.[step.index]?.text === step.waypoint.text) {
        addTick(ticks, step.number, step.index);
        fights.set(`${step.number}.${step.index}`, fight);
      }
    }
    return applyTicks(campaignId, arc, ticks, (number, index) => fights.get(`${number}.${index}`) ?? "");
  } catch {
    return [];
  }
}
