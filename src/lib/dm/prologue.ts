import { allocateSeq, getCampaignById } from "@/lib/db/campaigns";
import { eventsForPrompt } from "@/lib/db/character-events";
import { getClock } from "@/lib/db/clock";
import { getCurrentLocation } from "@/lib/db/locations";
import { insertCampaignMessage, listRecentMessages } from "@/lib/db/messages";
import { listSheets } from "@/lib/db/sheets";
import { heroLine } from "@/lib/dm/arc-story-logic";
import { breakDown, dayPart, seasonOf } from "@/lib/dm/calendar";
import { requestDmMessage } from "@/lib/dm/model";
import { isNarration, PROLOGUE_GLYPH } from "@/lib/dm/ooc-question";
import { partyStoryOf } from "@/lib/dm/party-story";
import { prologueRequest, prologueSystem, readPrologue, type PrologueFacts } from "@/lib/dm/prologue-logic";
import { lineViolations } from "@/lib/dm/safety-lines-logic";
import { normalizeSafety, renderSafetyBlock } from "@/lib/dm/safety-logic";
import { freshNamed } from "@/lib/dm/story-pitch";
import { withLanguage } from "@/lib/dm/table-language-logic";
import { stripToolText } from "@/lib/dm/tool-text";
import { publishWithSeq } from "@/lib/events";
import { settingHere } from "@/lib/realms/realm-here";
import { backgroundWords, callingWords, raceWords } from "@/lib/sheet-words";
import { extractStoryText, stripReasoningArtifacts } from "@/lib/story-prompt";
import { enqueueNarrationAudio } from "@/lib/tts";
import { packFor, presetFor } from "@/lib/worlds/preset";

// Long enough for the prologue in any table language after the thinking a
// model does unasked, and far short of a reply that runs away.
const REPLY_TOKENS = 4_000;

// What the players may know before the first scene. Nothing of the secret
// outline, the plan, a world pack's hooks or a player's hopes for the story is
// read here, so none of it can be told.
function prologueFacts(campaignId: string, premise: string): PrologueFacts | null {
  const campaign = getCampaignById(campaignId);
  const sheets = listSheets(campaignId);
  if (!campaign || !sheets.length) {
    return null;
  }
  const preset = presetFor(settingHere(campaign));
  const pack = packFor(settingHere(campaign));
  const deeds = eventsForPrompt(campaignId, sheets, 2);
  const clock = getClock(campaignId);
  const date = breakDown(clock.calendar, clock.instant);
  const place = getCurrentLocation(campaignId);
  // The table's own premise, and beside it the one the setup pass wrote from
  // it: the seat of a campaign described in one line.
  const description = campaign.description?.trim() ?? "";
  return {
    world: [
      campaign.theme ? `As the table describes it: ${campaign.theme}` : "",
      pack ? `${pack.name}. ${pack.blurb}` : "",
      campaign.gameSettings.genre === "custom" ? campaign.gameSettings.customGenreText : `${preset.name}. ${preset.dmFlavor}`,
    ],
    premise: [description, premise && !description.includes(premise.slice(0, 200)) ? premise : ""].filter(Boolean).join("\n"),
    scene: campaign.scene ?? "",
    place: place ? [place.name, place.parentName].filter(Boolean).join(", ") : "",
    when: `${dayPart(date.hour)}, ${seasonOf(clock.calendar, date.month)}`,
    heroes: sheets.map((sheet) => ({
      who: heroLine({ name: sheet.name, gender: sheet.gender ?? "" }),
      calling: [`level ${sheet.level} ${raceWords(sheet)} ${callingWords(sheet)}`, backgroundWords(sheet) ? `background ${backgroundWords(sheet)}` : ""].filter(Boolean).join(", "),
      companion: sheet.isCompanion,
      appearance: sheet.appearance ?? "",
      manner: [sheet.persona?.trait ?? "", sheet.isCompanion ? sheet.personality : ""].filter(Boolean).join(" "),
      backstory: sheet.backstory ?? "",
      deeds: deeds.get(sheet.id) ?? [],
    })),
    together: partyStoryOf(campaign).backstory,
  };
}

// Told once, after the story's seed is set (setup.ts) and before its plan is
// made (arc.ts), which takes minutes the table has nothing else to read in.
// `seed`: what setup.ts wrote; a table with a premise of its own never sees
// the one in it.
// A prologue that could not be had is left out: the opening scene then
// introduces everything itself, as its cue says (campaign-types.ts).
export async function tellPrologue(campaignId: string, seed: { premise: string } = { premise: "" }): Promise<void> {
  const campaign = getCampaignById(campaignId);
  if (!campaign || listRecentMessages(campaignId, 20).some(isNarration)) {
    return;
  }
  const facts = prologueFacts(campaignId, seed.premise);
  if (!facts) {
    return;
  }
  const { tableLanguage, ttsEnabled } = campaign.gameSettings;
  const safety = normalizeSafety(campaign.gameSettings.safety);
  const request = prologueRequest(facts);
  const { message, error } = await requestDmMessage(
    campaign.settings,
    [
      {
        role: "system",
        content: withLanguage(
          `${prologueSystem(facts.heroes.length, facts.heroes.filter((hero) => !hero.companion).length)}\n\n${renderSafetyBlock(safety)}`,
          tableLanguage,
        ),
      },
      { role: "user", content: request },
    ],
    { toolChoice: "none", thinking: false, maxOutputTokens: REPLY_TOKENS, meta: { task: "prologue" } },
  );
  if (error) {
    console.warn(`[prologue] campaign ${campaignId}: the prologue was not told; the model call failed (${error.status})`);
    return;
  }
  const told = readPrologue(stripToolText(stripReasoningArtifacts(extractStoryText(message?.content))));
  const content = told && freshNamed(campaignId, told, request);
  if (!content || lineViolations(content, safety.lines, tableLanguage).length) {
    console.warn(`[prologue] campaign ${campaignId}: the prologue was not told; ${content ? "it crossed a line the table drew" : "the reply held none"}`);
    return;
  }
  const seq = allocateSeq(campaignId);
  const passage = insertCampaignMessage({ campaignId, seq, authorType: "dm", glyph: PROLOGUE_GLYPH, content, speech: [] });
  publishWithSeq(campaignId, seq, "message_added", { message: passage });
  if (ttsEnabled) {
    void enqueueNarrationAudio(campaignId, passage.id, passage.content, passage.speech, campaign.gameSettings);
  }
}
