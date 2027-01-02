import { withLanguage } from "@/lib/dm/table-language-logic";
import {
  getCampaignById,
  setCampaignScene,
  setDmOutline,
} from "@/lib/db/campaigns";
import { getDatabase, nowIso } from "@/lib/db/core";
import { listSheets } from "@/lib/db/sheets";
import { presetFor, packWorldHints } from "@/lib/worlds/preset";
// The realm the party is in may carry its own world pack and look (issue 1352).
import { settingHere } from "@/lib/realms/realm-here";
import { nameRegisterHint } from "@/lib/genres";
import { publishPersisted } from "@/lib/events";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import { requestDmMessage } from "@/lib/dm/model";
import { kinOfHeroes } from "@/lib/dm/hero-facts";
import { kinLine } from "@/lib/dm/hero-kin-logic";
import { partyStoryOf, partyStorySetupLines } from "@/lib/dm/party-story";
import { backgroundWords, callingWords, raceWords } from "@/lib/sheet-words";
import { heroLine } from "@/lib/dm/arc-story-logic";
import { freshNamed, pitchStory } from "@/lib/dm/story-pitch";
import { defaultClock } from "@/lib/dm/calendar";
import { getClock, setClockInstant } from "@/lib/db/clock";
import { fileUnderPlace, getCurrentLocation, upsertCurrentLocation } from "@/lib/db/locations";
import { placeArrival } from "@/lib/db/overworld-arrival";
import { OPENING_FIELDS_RULE, OPENING_FIELDS_SHAPE, openingInstant, openingSeason, openingSpot, openingTime } from "@/lib/dm/opening-logic";

// Where the table's own premise starts the party, the opening scene this pass
// writes starts them there (issue 1319). The pass was handed the premise as
// notes and told nothing of where it puts the party, yet its scene replaces
// the campaign's current scene, which the opening narration reads beside the
// premise: a scene at the workshop's bench for a premise that starts the
// party before its door sets the two against each other. Last, so it
// outranks the prepared arc's "where its first beat begins".
const OPENING_PLACE_RULE =
  " When the table's premise notes say where the party begins, openingScene puts them at exactly that spot (before a door stays before it), with nothing done there yet that the players have not chosen.";

// Pre-session story setup: one model call that invents a premise, opening
// scene, and a SECRET outline the DM steers by. Runs on the campaign's DM
// queue right before the kickoff narration. Returns the premise it wrote, ""
// when it wrote none: a table with a premise of its own keeps that one, and
// the prologue draws on both (prologue.ts).
export async function runStorySetup(campaignId: string): Promise<string> {
  const campaign = getCampaignById(campaignId);
  if (!campaign || !campaign.gameSettings.aiStorySetup || campaign.dmOutline) {
    return "";
  }
  const preset = presetFor(settingHere(campaign));
  const sheets = listSheets(campaignId);
  const party = sheets
    // With their pronouns and their backstory: given neither, the seed of a
    // full campaign made a woman of the colleague a hero's backstory calls
    // "he", and every plan after it kept her (2026-12-26).
    .map((sheet) => `- ${heroLine({ name: sheet.name, gender: sheet.gender ?? "" })}: level ${sheet.level} ${raceWords(sheet)} ${callingWords(sheet)}, background ${backgroundWords(sheet) || "unknown"}${sheet.backstory ? `; backstory, to be kept as written: ${sheet.backstory.replace(/\s+/g, " ").trim().slice(0, 400)}` : ""}${sheet.hopes ? `; their player hopes the story holds: ${sheet.hopes}` : ""}`)
    .join("\n");

  const worldHints = [
    campaign.theme ? `World/theme set by the table: ${campaign.theme}` : "",
    campaign.description ? `Table's own premise notes: ${campaign.description}` : "",
    // Why the party is together, when the table said: the premise invented
    // here should fit it. Read only; both stay the table's to write.
    ...partyStorySetupLines(partyStoryOf(campaign)),
    // And whose kin its people are (hero-kin-logic.ts).
    kinLine(kinOfHeroes(campaignId)),
    campaign.gameSettings.genre === "custom"
      ? campaign.gameSettings.customGenreText
      : `Genre: ${preset.name}. ${preset.dmFlavor} ${nameRegisterHint(preset.nameHints)}`,
    // A selected world pack brings its own factions, places and hooks, which
    // is exactly the raw material this pass is trying to invent.
    packWorldHints(settingHere(campaign)),
  ]
    .filter(Boolean)
    .join("\n");

  // A story arc the table brought in before the start (a Workshop
  // Storyboard's, issue 249) is the plan: the seed opens it rather than
  // inventing another one beside it.
  const prepared = campaign.storyArc
    ? [
        "The table prepared this story arc before the adventure; build on it, do not replace it.",
        campaign.storyArc.premise ? `Its premise: ${campaign.storyArc.premise}` : "",
        `Its beats, in order:\n${campaign.storyArc.beats.map((beat, index) => `${index + 1}. ${beat.text}`).join("\n")}`,
      ]
        .filter(Boolean)
        .join("\n")
    : "";
  const partyLine = `Difficulty: ${campaign.difficulty}. Party:\n${party}`;
  // With no arc brought in, the story is chosen first, in prose, from what
  // the server drew for it (story-pitch.ts). Asked for the premise, the
  // villain, the twists and the finale in one JSON reply, a local model wrote
  // the same campaign for every table.
  const pitch = prepared ? null : await pitchStory(campaignId, `${partyLine}\n\n${worldHints}`);
  const told = pitch
    ? `The story this campaign tells, already settled. Players never see it:\n${pitch}`
    : prepared;
  const { message, error } = await requestDmMessage(
    campaign.settings,
    [
      {
        role: "system",
        content: withLanguage(
          `You design the seed of a D&D 5e campaign. Reply with ONLY a JSON object, no code fences, shaped exactly: {"premise": string, "openingScene": string, "secretOutline": string, ${OPENING_FIELDS_SHAPE}}. premise: 2-3 sentences the players will read. openingScene: one sentence naming where the story opens. secretOutline: 6-10 numbered beats for the GM only, with a central antagonist, two twists, and a finale; players never see this.${OPENING_FIELDS_RULE}${
            prepared
              ? " The table has prepared a story arc: the premise restates it, the opening scene is where its first beat begins, and the secret outline follows its beats in their order, adding detail rather than a different plot."
              : ""
          }${
            pitch
              ? " The story is settled and you are given it: the secret outline tells it in order with its people, their reasons, its turn and its price, changing none of them, and the premise and opening scene say only what everybody believes at the start: what looks wrong and what the heroes are there to do about it. Who or what is behind it, how it is done, and any person the heroes have yet to find stay out of both."
              : ""
          }${
            // The table's own start stands (issue 1318): an outline that
            // opened somewhere else led the arc planner, which keeps to it,
            // away from the job the table wrote. OPENING_PLACE_RULE last, as
            // issue 1319 placed it.
            campaign.description
              ? " When the table's premise notes say where the story starts or name the party's first job, keep both as written: the opening scene is that place, and the secret outline's first beat is that job." + OPENING_PLACE_RULE
              : ""
          }`,
          campaign.gameSettings.tableLanguage,
        ),
      },
      {
        role: "user",
        content: `${partyLine}\n\n${worldHints}${told ? `\n\n${told}` : ""}`,
      },
    ],
    { meta: { task: "story_setup" } },
  );

  if (error) {
    if (process.env.DM_DEBUG) {
      const payload = await error
        .clone()
        .json()
        .catch(() => null);
      console.log("[dm-debug] story setup: model call failed:", JSON.stringify(payload));
    }
    return "";
  }
  // Raw content, not extractStoryText: that helper reinterprets JSON-shaped
  // replies as the solo story schema and would swallow our setup JSON.
  const text = freshNamed(
    campaignId,
    stripReasoningArtifacts(typeof message?.content === "string" ? message.content : "").trim(),
    `${partyLine}\n\n${worldHints}\n\n${told}`,
  );
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  let premise = "";
  let openingScene = "";
  let secretOutline = "";
  let opening: Record<string, unknown> = {};
  try {
    const jsonStart = cleaned.indexOf("{");
    const jsonEnd = cleaned.lastIndexOf("}");
    const parsed = JSON.parse(cleaned.slice(jsonStart, jsonEnd + 1)) as Record<string, unknown>;
    premise = String(parsed.premise ?? "").trim();
    openingScene = String(parsed.openingScene ?? "").trim();
    secretOutline = String(parsed.secretOutline ?? "").trim();
    opening = parsed;
  } catch {
    // Model ignored the shape; use the whole text as the secret outline.
    secretOutline = cleaned.slice(0, 6_000);
  }

  if (!secretOutline && !premise && !pitch) {
    return "";
  }
  if (premise && !campaign.description) {
    getDatabase()
      .prepare(`UPDATE campaigns SET description = ?, updated_at = ? WHERE id = ?`)
      .run(premise.slice(0, 500), nowIso(), campaignId);
  }
  if (openingScene) {
    setCampaignScene(campaignId, openingScene);
    openStoryAt(campaignId, opening);
  }
  // The story whole, then its beats: the arc planner and Ask the GM read the
  // outline, and ten beats keep none of what made the story worth choosing.
  setDmOutline(campaignId, [pitch, secretOutline].filter(Boolean).join("\n\n"));
  const updated = getCampaignById(campaignId);
  publishPersisted(campaignId, "campaign_updated", {
    description: updated?.description ?? premise,
    scene: openingScene,
  });
  return premise;
}

// The clock and the map, as the opening scene has them
// (src/lib/dm/opening-logic.ts). Only a clock nobody has set (a table that
// set its own date keeps it) and a map with nobody on it yet. The scene's
// sentence stays the campaign's current scene: the place is filed beside it,
// not through move_party, which would replace the sentence with the name.
export function openStoryAt(campaignId: string, opening: Record<string, unknown>): void {
  const season = openingSeason(opening.season);
  const time = openingTime(opening.timeOfDay);
  const clock = getClock(campaignId);
  if ((season || time) && clock.instant === defaultClock().instant) {
    const instant = openingInstant(clock.calendar, clock.instant, { season, time });
    if (instant !== clock.instant) {
      publishPersisted(campaignId, "clock_changed", { clock: setClockInstant(campaignId, instant) });
    }
  }
  const spot = openingSpot(opening.startPlace, opening.startTown);
  if (spot && !getCurrentLocation(campaignId)) {
    let location = upsertCurrentLocation({ campaignId, name: spot.place });
    const newIds = [location.id];
    // The spot is stored with its town above it, as move_party's partOf
    // files a place: the town is made unvisited, since the party stands in
    // one of its parts.
    const filed = spot.town ? fileUnderPlace(campaignId, location.id, spot.town) : null;
    if (filed && !("error" in filed)) {
      location = filed.location;
      if (filed.created) {
        newIds.push(filed.parent.id);
        publishPersisted(campaignId, "location_updated", { location: filed.parent });
      }
    }
    placeArrival(campaignId, { locationId: location.id, fromId: null, newIds });
    publishPersisted(campaignId, "location_updated", { location });
  }
}
