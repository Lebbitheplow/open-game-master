import { createHash } from "node:crypto";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getCurrentLocation } from "@/lib/db/locations";
import { listRecentMessages } from "@/lib/db/messages";
import { getParty } from "@/lib/db/party";
import { listSheets } from "@/lib/db/sheets";
import { answersPlacement, foeNames, foesOf, isInBuilding, placementQuestion, readPlacement, saysWhoIsApart, withPlacement, type Placeable, type Placement } from "@/lib/dm/fight-placement-logic";
import { utilityOnAgentProgram } from "@/lib/dm/model";
import { fightingParty } from "@/lib/dm/party-budget";
import { npcsBesideParty } from "@/lib/dm/party-npcs-fight";
import { sceneSheets } from "@/lib/dm/party-split";
import { sceneLines } from "@/lib/dm/party-split-logic";
import { RUN_PREPARED_ENCOUNTER } from "@/lib/dm/prepared-encounter-tool";
import { askReader } from "@/lib/dm/reader-call";
import { textKey } from "@/lib/language/text-logic";
import { stripReasoningArtifacts } from "@/lib/story-prompt";

// The rim of fight-placement-logic.ts: who may be placed, the words that place
// them, and the one call that reads those words as the AI's fight opens.

// Whether the app places people at this table, or its narrator does. The app,
// wherever the per-turn readers run (party-split.ts readParting): the table's
// outcome check on and the built-in storyteller. A connected agent program has
// the room for the fields and would be started once more for the question, so
// it is offered them and names people itself; so is a table that has turned
// the readers off. The tools offered (turn-tools.ts) and the rules sent
// (prompt.ts) follow this one answer, so nobody is ever asked by neither.
// Optional all the way down, as prompt-rules.ts tracksAmmunition is: test
// doubles build partial campaigns.
export function appPlacesFighters(campaign: Campaign): boolean {
  return campaign.gameSettings?.narrationGuard === true && Boolean(campaign.settings) && campaign.settings.textProvider !== "harness" && !utilityOnAgentProgram(campaign.settings);
}

const OPENS_A_FIGHT = new Set(["start_encounter", RUN_PREPARED_ENCOUNTER]);

// Enough posts to fill the question's room at the shortest a table writes.
const POSTS_READ = 40;

// What the narrator has written in the reply this call came with: a door that
// slams as the fight breaks out is in no message yet.
function toldInThisReply(turn: Pick<DmTurn, "conversation">): string {
  const since = turn.conversation.slice(turn.conversation.findLastIndex((message) => message.role === "user") + 1);
  return since.flatMap((message) => (message.role === "assistant" && typeof message.content === "string" ? [message.content.trim()] : [])).filter(Boolean).join("\n");
}

// The party's fighters and the people beside them. Not somebody the split
// party left elsewhere, whom the record already keeps out of the fight, nor a
// creature a spell made, which is where its maker is.
function whoCouldBeApart(campaign: Campaign, args: Record<string, unknown>): Placeable[] {
  const foes = foeNames(args);
  const heroes = fightingParty(campaign, sceneSheets(campaign.id, listSheets(campaign.id))).filter((sheet) => !sheet.summon);
  const beside = npcsBesideParty(campaign, foesOf(args));
  const people: Placeable[] = [
    ...heroes.map((sheet) => ({ id: sheet.id, name: sheet.name, hero: true })),
    ...beside.map((npc) => ({ id: npc.id, name: npc.name, aliases: npc.aliases, hero: false })),
  ];
  return people.filter((person) => ![person.name, ...(person.aliases ?? [])].some((name) => foes.has(textKey(name))));
}

function storyLines(campaign: Campaign, turn: Pick<DmTurn, "conversation">): string[] {
  const party = getParty(campaign.id);
  const names = new Map(listSheets(campaign.id).map((sheet) => [sheet.id, sheet.name]));
  const { lines } = sceneLines(listRecentMessages(campaign.id, POSTS_READ), party.away, party.cut);
  const posted = lines
    .filter((line) => (line.authorType === "dm" || (line.authorType === "player" && !line.content.startsWith("(ooc)"))) && line.content.trim())
    .map((line) => `[${line.authorType === "dm" ? "GM" : (names.get(line.characterId ?? "") ?? "Player")}] ${line.content.trim()}`);
  const now = toldInThisReply(turn);
  return now ? [...posted, `[GM] ${now}`] : posted;
}

// Readings kept, a bounded handful: a call refused for its roster (too deadly,
// no such monster) is sent again with other enemies, and nobody has moved.
const readings = new Map<string, Placement>();
const READINGS_KEPT = 64;

export type PlacementReader = (messages: { role: "system" | "user"; content: string }[]) => Promise<string | null>;

// The arguments of the AI's call that opens a fight, with whoever the story
// has elsewhere named in them; any other call, and one with nothing to add,
// as it came. A read that fails leaves everyone at the fight, so it never
// stops play.
export async function placeFighters(
  campaign: Campaign,
  turn: Pick<DmTurn, "actor" | "conversation" | "id"> | null,
  name: string,
  rawArguments: string,
  read: PlacementReader = async (messages) => {
    const reply = await askReader(campaign.settings, messages, { task: "fight_placement", turnId: turn?.id }, (text) => answersPlacement(stripReasoningArtifacts(text)));
    return reply === null ? null : stripReasoningArtifacts(reply);
  },
): Promise<string> {
  if (!OPENS_A_FIGHT.has(name) || turn?.actor !== "ai" || !appPlacesFighters(campaign) || getActiveEncounter(campaign.id)) {
    return rawArguments;
  }
  let args: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(rawArguments || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return rawArguments;
    }
    args = parsed as Record<string, unknown>;
  } catch {
    // The handler says what is wrong with the arguments.
    return rawArguments;
  }
  const people = saysWhoIsApart(args) ? [] : whoCouldBeApart(campaign, args);
  const story = people.length > 1 && people.some((person) => person.hero) ? storyLines(campaign, turn) : [];
  if (!story.length) {
    return rawArguments;
  }
  const here = getCurrentLocation(campaign.id);
  const scene = { people, place: here?.name ?? "", layout: here?.layoutDescription ?? "", foes: foesOf(args), building: isInBuilding(args), story };
  const { utilityProvider, utilityModel, textProvider, customModel, localTextModel } = campaign.settings;
  const key = createHash("sha1")
    .update(JSON.stringify([campaign.id, utilityProvider, utilityModel, textProvider, customModel, localTextModel, people.map((person) => person.id), scene.place, scene.building, story]))
    .digest("hex");
  let placement = readings.get(key) ?? null;
  if (!placement) {
    const reply = await read(placementQuestion(scene));
    placement = reply === null ? null : readPlacement(reply, scene);
    if (!placement) {
      console.error("[fight-placement] the reader gave no answer; everyone counts as at the fight");
      return rawArguments;
    }
    if (readings.size >= READINGS_KEPT) {
      readings.delete(readings.keys().next().value as string);
    }
    readings.set(key, placement);
  }
  const { door, cutOff, outside } = placement;
  return door.length || cutOff.length || outside.length ? JSON.stringify(withPlacement(args, placement)) : rawArguments;
}
