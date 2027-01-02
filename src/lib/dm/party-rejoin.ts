import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getCurrentLocation } from "@/lib/db/locations";
import type { CampaignMessage } from "@/lib/db/messages";
import { getParty } from "@/lib/db/party";
import { listSheets } from "@/lib/db/sheets";
import { minutesAway, minutesBehind, passTheWay, PLAYED_MINUTES } from "@/lib/dm/catch-up";
import { saidAloud } from "@/lib/dm/ooc-question";
import { fightingParty } from "@/lib/dm/party-budget";
import { comingTo, parseRejoin, rejoinPlan, rejoinReading, waitingElsewhere, type Rejoined, type RejoinGroup } from "@/lib/dm/party-rejoin-logic";
import { settledAway } from "@/lib/dm/party-split";
import { sceneLines, unanswered } from "@/lib/dm/party-split-logic";
import { askReader } from "@/lib/dm/reader-call";
import { handleLocationCall } from "@/lib/dm/turn-location";
import { stripReasoningArtifacts } from "@/lib/story-prompt";

// A split party put back together by the server, from the players' own words
// (the rules are in party-rejoin-logic.ts), before a turn reads anything: so
// the prompt, the place and the lines it answers are those of a party that
// stands together, and one reply answers what took two.

type RejoinReader = (messages: { role: "system" | "user"; content: string }[]) => Promise<string | null>;

// Asked where the parting read is (party-split.ts readParting): the table's
// outcome check on, the built-in storyteller, no fight, and words that are
// more than a line said aloud. A read that fails finds nothing.
async function readRejoin(campaign: Campaign, groups: readonly RejoinGroup[], lines: readonly CampaignMessage[], read: RejoinReader): Promise<Rejoined[]> {
  if (!campaign.gameSettings.narrationGuard || campaign.settings.textProvider === "harness" || !lines.some((line) => !saidAloud(line.content))) {
    return [];
  }
  const names = new Map(groups.flatMap((group) => group.members.map((member) => [member.id, member.name] as const)));
  const words = lines.map((line) => `[${names.get(line.characterId ?? "") ?? "Unknown"}] ${line.content.slice(0, 600)}`);
  const reply = await read(rejoinReading({ groups, words }));
  return reply === null ? [] : parseRejoin(reply, groups, lines.map((line) => line.content).join("\n"));
}

// True when it put anyone back with the others: the caller reads the table
// again. `history` is the transcript whole, not as one scene reads it.
export async function rejoinIfSaid(
  campaign: Campaign,
  history: readonly CampaignMessage[],
  read: RejoinReader = async (messages) => {
    const reply = await askReader(campaign.settings, messages, { task: "party_rejoin" });
    return reply === null ? null : stripReasoningArtifacts(reply);
  },
): Promise<boolean> {
  if (!getParty(campaign.id).away.length || getActiveEncounter(campaign.id)) {
    return false;
  }
  const sheets = listSheets(campaign.id);
  const away = settledAway(campaign, sheets);
  const here = getCurrentLocation(campaign.id)?.name ?? "";
  if (!away.length || !here) {
    return false;
  }
  const party = fightingParty(campaign, sheets).filter((sheet) => !sheet.summon);
  const gone = new Set(away.flatMap((group) => group.ids));
  const present = party.filter((sheet) => !gone.has(sheet.id));
  // With no model at all: their own waiting words name the place the scene
  // is at.
  const named = comingTo(away, history, here);
  const everyoneNamed = named.length === gone.size;
  // What waits on an answer, of both sides: the scene's own new lines, and
  // the lines of those elsewhere since the scene left them.
  const owed = [...unanswered(sceneLines(history, away, getParty(campaign.id).cut).lines), ...waitingElsewhere(away, history)].sort((a, b) => a.seq - b.seq);
  const groups: RejoinGroup[] = [
    { place: here, members: present.map((sheet) => ({ id: sheet.id, name: sheet.name })) },
    ...away.map((group) => ({ place: group.place, members: party.filter((sheet) => group.ids.includes(sheet.id)).map((sheet) => ({ id: sheet.id, name: sheet.name })) })),
  ].filter((group) => group.members.length);
  const found = everyoneNamed || !owed.length || groups.length < 2 ? [] : await readRejoin(campaign, groups, owed, read);
  // The table may have moved while the reader was out: read against it as it
  // stands now.
  const now = settledAway(campaign, listSheets(campaign.id));
  const stillGone = new Set(now.flatMap((group) => group.ids));
  const plan = rejoinPlan({ here: party.map((sheet) => sheet.id).filter((id) => !stillGone.has(id)), away: now, named, read: found });
  const at = getCurrentLocation(campaign.id);
  const place = at?.name ?? here;
  // Nobody is there before the way is gone (catch-up.ts). One with nights on
  // it is played: the scene cuts to those who set out, as to any who wait.
  const way = !at ? 0 : plan.join.length ? minutesBehind(campaign.id, at.id, plan.join) : plan.goTo ? minutesAway(campaign.id, at.id, plan.goTo) : 0;
  if (way > PLAYED_MINUTES) {
    return false;
  }
  if (plan.join.length) {
    passTheWay(campaign, way, place);
    return !("error" in handleLocationCall(campaign, "move_party", JSON.stringify({ name: place, characterIds: plan.join }), false, true));
  }
  if (plan.goTo) {
    passTheWay(campaign, way, plan.goTo);
    return !("error" in handleLocationCall(campaign, "move_party", JSON.stringify({ name: plan.goTo }), false, true));
  }
  return false;
}
