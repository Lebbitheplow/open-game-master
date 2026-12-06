import { spellFactsFor } from "@/lib/content";
import { contentName } from "@/lib/content/names";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import { textKey } from "@/lib/language/text-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { getDmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { listRecentMessages } from "@/lib/db/messages";
import { listSheets } from "@/lib/db/sheets";
import { subclassExtrasForTable } from "@/lib/db/subclass-extras";
import { ritualProblem, spellHeldProblem } from "@/lib/dm/cast-rules";
import { claimedBy } from "@/lib/dm/narration-slot";
import { isNarration } from "@/lib/dm/ooc-question";
import { companionCastIsOnlyAQuestion, mentionsSpellInQuestion, namedCapabilityQuestion } from "@/lib/dm/companion-question-logic";
import type { CampaignMessage } from "@/lib/db/messages";
import type { Campaign } from "@/lib/db/campaigns";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { SpellFacts } from "@/lib/srd/spell-facts";
import type { ToolError } from "@/lib/dm/tool-errors";

type Asked = Pick<CharacterSheet, "name" | "spellcasting">;

// Out of a fight, where a companion answers what it is asked at once; in a
// fight its turn is the AI's to play.
function outOfFight(campaignId: string): boolean {
  const encounter = getActiveEncounter(campaignId);
  return !(encounter && encounter.status === "active" && (encounter.kind ?? "fight") === "fight");
}

// The spell names on the companion's sheet, every list of every class: a
// question that names one asks about a spell.
function sheetSpells(sheet: Asked): string[] {
  const casting = sheet.spellcasting;
  if (!casting) {
    return [];
  }
  return [casting, ...(casting.casters ?? [])].flatMap((list) => [...(list.cantrips ?? []), ...list.known, ...list.prepared, ...(list.spellbook ?? [])]);
}

// Whether the players' words this turn answers only asked the companion
// what they can cast. A later player command belongs to the next narration,
// not the turn answering the question. Use the held place, with the turn's
// timestamp as a fallback for a resumed turn that lost its in-memory place.
function onlyAskedAbout(campaign: Campaign, turnId: string, sheet: Asked): boolean {
  const turn = getDmTurn(turnId);
  if (turn?.actor !== "ai" || turn.campaignId !== campaign.id) {
    return false;
  }
  const seq = claimedBy(campaign.id, turnId);
  const started = Date.parse(turn.createdAt);
  const messages = listRecentMessages(campaign.id, 50).filter((line) =>
    seq !== null ? line.seq < seq : Date.parse(line.createdAt) <= started,
  );
  const words = messages.slice(messages.findLastIndex(isNarration) + 1).filter((line) =>
    line.authorType === "player" && !line.content.startsWith("(ooc)"),
  );
  const english = (campaign.gameSettings.tableLanguage ?? "english") === "english";
  return companionCastIsOnlyAQuestion(words, sheet.name, english, sheetSpells(sheet));
}

// The answer is the companion's own line, said with their name beside it:
// an offer written as a bare quote reads as the Game Master's, and the
// players' "yes, do it" then has no one to go to (issue 1214).
function answerInTheirVoice(name: string): string {
  return `Have ${name} answer in their own voice, with ${name} named as the one speaking, explain which options their sheet allows, and wait for a request.`;
}

export function companionQuestionRefusal(campaign: Campaign, turnId: string, sheet: Asked): ToolError | null {
  return onlyAskedAbout(campaign, turnId, sheet)
    ? {
      error: `The party asked about capability, not for a cast. ${answerInTheirVoice(sheet.name)} No spell was cast and nothing was spent.`,
      // A choice only the players can make, as the other unasked refusals
      // are (player-word.ts): the game does not say no, the call was early.
      retry: true,
    }
    : null;
}

// The refusal of a player character's cast of a spell they cannot cast,
// when an AI companion in the party can: the call put the companion's offer
// in the wrong hands. Issue 1214: a companion offered Detect Magic, the
// player answered "Ja, mach mal", and the cast went to the player's fighter,
// whose "cannot cast spells" was then narrated as the fighter trying and
// failing. The rules refusal stays a refusal when the player's character
// is the one they meant; told who holds the spell, the GM can tell the two
// apart from the words. Out of a fight, where a companion answers an offer
// at once (a companion's fight turn is its own). Null when no companion
// holds it.
export function heldByCompanion(
  campaign: Campaign,
  turnId: string,
  caster: CharacterSheet,
  spell: string,
  facts: SpellFacts | null,
  refusal: ToolError,
): ToolError | null {
  const turn = getDmTurn(turnId);
  // Out of a fight the GM plays every companion, commanded in fights or not
  // (sheet.ts commandedBy).
  if (turn?.actor !== "ai" || turn.campaignId !== campaign.id || caster.isCompanion || !outOfFight(campaign.id)) {
    return null;
  }
  const holders = listSheets(campaign.id).filter((sheet) => {
    if (sheet.id === caster.id || !sheet.isCompanion || sheet.summon || sheet.deathSaves?.dead) {
      return false;
    }
    const extras = subclassExtrasForTable(campaign.id, sheet.userId);
    return !spellHeldProblem(sheet, spell, facts, { extras }) || Boolean(facts?.ritual && !spellHeldProblem(sheet, spell, facts, { ritual: true, extras }));
  });
  if (!holders.length) {
    return null;
  }
  const name = facts?.name ?? spell;
  const who = holders.map((sheet) => `${sheet.name} (characterId ${sheet.id})`).join(" and ");
  return {
    error: `${refusal.error} ${who} can cast ${name}. If the players' go-ahead answered a companion's offer of it, send the call again with that companion as the caster. Only if ${caster.name}'s player said ${caster.name} casts it themselves, tell them why ${caster.name} cannot. Nothing was spent.`,
    retry: true,
  };
}

// The refusal of a check for a companion the players only asked what they
// can cast, or null. Issue 1214: "Hey Mira, kannst du Detect Magic?" was
// answered with a Religion check for the cleric and the auras the spell
// would show, a cast in all but name. What a companion can do is on their
// sheet, and no roll answers it. Out of a fight, as the cast guard
// (cast-guard.ts): a companion's fight turn is the AI's to play.
export function companionCheckRefusal(campaign: Campaign, turnId: string, sheet: Pick<CharacterSheet, "isCompanion" | "summon"> & Asked): ToolError | null {
  if (!sheet.isCompanion || sheet.summon || !outOfFight(campaign.id) || !onlyAskedAbout(campaign, turnId, sheet)) {
    return null;
  }
  return {
    error: `The party only asked ${sheet.name} what they can cast, and a check answers no such question, so nothing was rolled. ${answerInTheirVoice(sheet.name)} Nothing was cast either: do not narrate what the spell would reveal.`,
    retry: true,
  };
}

// The model sees many sheets at once. Put the addressed companion's own
// verified spell options next to the question; another sheet is not proof.
export function companionCapabilityCue(campaign: Campaign, sheets: readonly CharacterSheet[], history: readonly CampaignMessage[]): string {
  const words = history.slice(history.findLastIndex(isNarration) + 1).filter((line) =>
    line.authorType === "player" && !line.content.startsWith("(ooc)"),
  );
  const language = campaign.gameSettings.tableLanguage ?? "english";
  const addressed = namedCapabilityQuestion(words, sheets, language === "english");
  if (!addressed) return "";
  const { target, question } = addressed;
  if (!target.isCompanion || target.summon || target.deathSaves?.dead) return "";
  const locale = localeOfTableLanguage(language);
  const names = new Map(sheets.flatMap(sheetSpells).map((name) => [textKey(name), name]));
  const matches = [...names.values()].filter((name) => mentionsSpellInQuestion(question, name) || mentionsSpellInQuestion(question, contentName("spells", name, locale)));
  const [spell] = matches;
  if (!spell || matches.length !== 1) return "";
  const facts = spellFactsFor(spell, spellAuthorsFor(campaign));
  if (!facts) return "";
  const extras = subclassExtrasForTable(campaign.id, target.userId);
  const standard = !spellHeldProblem(target, spell, facts, { extras });
  const ritual = !ritualProblem(target, spell, facts) && !spellHeldProblem(target, spell, facts, { extras, ritual: true });
  const voice = `Answer as ${target.name} in their own voice; do not cast or roll.`;
  if (!standard && !ritual) {
    return `[Companion capability] ${target.name} cannot cast ${facts.name} themselves, either normally or as a ritual. Answer no; do not say they can prepare or cast it here. This is about their personal spellcasting, not whether they know of the spell or could use a magic item. ${voice}`;
  }
  const option = standard ? (ritual ? "standard or ritual" : "standard only") : "ritual only";
  return `[Companion capability] ${target.name} and ${facts.name}: ${option}. This describes their own sheet and spells, not magic items or current slot or material availability. ${voice}`;
}
