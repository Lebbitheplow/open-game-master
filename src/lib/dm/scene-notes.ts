import { campaignSeats, getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getCurrentLocation, listLocations } from "@/lib/db/locations";
import { listRecentMessages, type CampaignMessage } from "@/lib/db/messages";
import { listCastNpcs, type Npc } from "@/lib/db/npcs";
import { getSceneNotes, setSceneNotes } from "@/lib/db/scene-notes";
import { planSchemaFor } from "@/lib/dm/arc";
import { PLAN_SCHEMAS, type PlanSchema } from "@/lib/dm/arc-schemas";
import { requestUtilityMessage } from "@/lib/dm/model";
import { agencyFragment } from "@/lib/dm/npc-logic";
import { isNarration, isPrologue } from "@/lib/dm/ooc-question";
import { npcStateKeepsInView } from "@/lib/dm/npc-state-logic";
import {
  castInScene,
  momentAhead,
  momentBlock,
  momentNote,
  momentSystem,
  readMomentNote,
  readSceneNotes,
  sceneNotesBlock,
  sceneNotesOwed,
  sceneNotesRequest,
  SCENE_NOTES_SYSTEM,
  withSceneNotes,
  type SceneNotes,
  type ScenePerson,
} from "@/lib/dm/scene-notes-logic";
import { freshNamed } from "@/lib/dm/story-pitch";
import { withLanguage } from "@/lib/dm/table-language-logic";
import { hasHumanDm } from "@/lib/dm/viewer";
import { clipText, containsPhrase, textKey } from "@/lib/language/text-logic";
import { stripReasoningArtifacts } from "@/lib/story-prompt";

// The notes for the scene at hand and the story's next step, written between
// turns (scene-notes-logic.ts says why). Upkeep: it waits for the turns the
// tables are playing, a table that answers before it is done plays without,
// and nothing is said when it fails.

// Four notes of two sentences and two of one, with their JSON.
const NOTES_REPLY_TOKENS = 900;
const STORY_CHARS = 2_400;
const KNOWN_CHARS = 1000;
const RECENT_LINES = 6;

declare global {
  var __odmSceneNotesWriting: Set<string> | undefined;
}

const upAndAbout = (npc: Npc) => !npc.archived && npc.state.condition !== "dead" && npc.state.condition !== "unconscious";
const castView = (npc: Npc) => ({ npc, name: npc.name, location: npc.location, aliases: npc.aliases, inView: npcStateKeepsInView(npc.state) });

const recentText = (lines: readonly CampaignMessage[]) =>
  lines
    .filter((entry) => entry.authorType === "dm" || entry.authorType === "player")
    .slice(-RECENT_LINES)
    .map((entry) => clipText(entry.content.replace(/\[[a-z]+:[^\]]*\]/gi, "").trim(), 700))
    .filter(Boolean)
    .join("\n\n");

function sceneOf(campaign: Campaign, recent: string) {
  const arc = campaign.storyArc;
  const active = arc?.beats.find((beat) => beat.status === "active");
  const beat = active?.text ?? "";
  // What the beat asks for names who and where comes next, so their notes
  // are there when the party walks in.
  const ahead = [beat, ...(active?.waypoints ?? []).filter((point) => !point.done).map((point) => point.text)].join("\n");
  const here = getCurrentLocation(campaign.id)?.name ?? "";
  const everyone = listCastNpcs(campaign.id);
  const cast = everyone.filter(upAndAbout);
  const planned = (arc?.cast ?? []).filter((member) => member.status === "active");
  const about = (npc: Npc | null, member: (typeof planned)[number] | undefined): string =>
    [npc?.role, member?.role, npc?.trait, npc ? `${npc.attitude} to the party` : "", npc ? agencyFragment(npc.agency) : "", member?.agenda ? `secretly after: ${member.agenda}` : ""]
      .filter(Boolean)
      .join("; ");
  const plannedOf = (npc: Npc) => planned.find((member) => member.id === npc.arcCastId || textKey(member.name) === textKey(npc.name));
  const tracked = new Set(everyone.flatMap((npc) => [npc.name, ...npc.aliases].map(textKey)));
  const coming: ScenePerson[] = planned
    .filter((member) => !tracked.has(textKey(member.name)) && containsPhrase(ahead, member.name))
    .map((member) => ({ name: member.name, about: about(null, member) }));
  const { named, present } = castInScene(cast.map(castView), here, `${recent}\n${ahead}`);
  const noted = ({ npc }: { npc: Npc }): ScenePerson => ({ name: npc.name, about: about(npc, plannedOf(npc)) });
  // Whoever the story names before the bystanders of a busy place.
  const people = [...named.map(noted), ...coming, ...present.map(noted)];
  const places = [here, ...listLocations(campaign.id).map((place) => place.name).filter((name) => containsPhrase(ahead, name))].filter(Boolean);
  return { places, people, beat };
}

// After a turn, when the scene lacks a note. A campaign with no planned story
// has nothing for them to be drawn from, a person who runs the table makes
// their own, and a fight has its own work.
export async function prepareSceneNotes(campaignId: string): Promise<void> {
  const writing = (globalThis.__odmSceneNotesWriting ??= new Set());
  const campaign = getCampaignById(campaignId);
  if (!campaign?.storyArc || writing.has(campaignId) || hasHumanDm(campaignSeats(campaign)) || getActiveEncounter(campaignId)) {
    return;
  }
  const lines = listRecentMessages(campaignId, 20);
  // Before the opening is told, the scene it opens on.
  const recent = recentText(lines.filter((entry) => !isPrologue(entry))) || campaign.scene || "";
  const prologue = lines.find(isPrologue)?.content ?? "";
  const scene = sceneOf(campaign, recent);
  const notes = getSceneNotes(campaignId);
  const ask = sceneNotesOwed(notes, scene);
  const ahead = momentAhead(campaign.storyArc.beats, lines.some(isNarration));
  const moment = ahead && !momentNote(notes, ahead) ? ahead : null;
  const background = {
    story: clipText(campaign.dmOutline || [campaign.storyArc.premise, campaign.storyArc.antagonist].join("\n"), STORY_CHARS),
    known: [campaign.description ?? "", prologue].map((text) => clipText(text, KNOWN_CHARS)).filter(Boolean).join("\n\n"),
    beat: scene.beat,
    recent,
  };
  const write = async (system: string, jsonSchema: PlanSchema, request: string, read: (reply: string) => SceneNotes) => {
    const { message, error } = await requestUtilityMessage(
      campaign.settings,
      [
        { role: "system", content: withLanguage(system, campaign.gameSettings.tableLanguage) },
        { role: "user", content: request },
      ],
      { meta: { task: "scene_notes" }, thinking: false, maxOutputTokens: NOTES_REPLY_TOKENS, background: true, ...(planSchemaFor(campaign.settings) ? { jsonSchema } : {}) },
    );
    if (!error) {
      const reply = freshNamed(campaignId, stripReasoningArtifacts(String(message?.content ?? "")), request);
      setSceneNotes(campaignId, withSceneNotes(getSceneNotes(campaignId), read(reply)));
    }
  };
  writing.add(campaignId);
  try {
    if (ask) {
      await write(SCENE_NOTES_SYSTEM, PLAN_SCHEMAS.sceneNotes, sceneNotesRequest(ask, background), (reply) => readSceneNotes(reply, ask, scene.beat));
    }
    if (moment) {
      await write(momentSystem(moment.kind), PLAN_SCHEMAS.moment, sceneNotesRequest({ places: [], people: [] }, background), (reply) => readMomentNote(reply, moment));
    }
  } catch (failure) {
    console.warn("[scene-notes] could not write the scene's notes", failure);
  } finally {
    writing.delete(campaignId);
  }
}

// What the narrator is told of them on this turn, or "". `text`: the newest
// lines and the scene label. A person of the plan who is named there has notes
// before the record knows them.
export function sceneNotesFor(campaignId: string, history: readonly CampaignMessage[], text: string): string {
  const notes = getSceneNotes(campaignId);
  if (!notes.places.length && !notes.people.length && !notes.moments.length) {
    return "";
  }
  const moment = momentAhead(getCampaignById(campaignId)?.storyArc?.beats ?? [], history.some(isNarration));
  const here = getCurrentLocation(campaignId);
  const everyone = listCastNpcs(campaignId);
  const tracked = new Set(everyone.flatMap((npc) => [npc.name, ...npc.aliases].map(textKey)));
  const { named, present } = castInScene(everyone.filter(upAndAbout).map(castView), here?.name ?? "", text);
  const coming = notes.people.filter((note) => !tracked.has(textKey(note.name)) && containsPhrase(text, note.name));
  const block = sceneNotesBlock(notes, {
    place: here?.name ?? "",
    people: [...named, ...coming, ...present].map((person) => person.name),
    repliesHere: here ? history.filter((entry) => entry.authorType === "dm" && entry.locationId === here.id).length : 0,
  });
  return [block, moment ? momentBlock(momentNote(notes, moment)) : ""].filter(Boolean).join("\n\n");
}
