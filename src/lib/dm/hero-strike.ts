// A hero who strikes first, read off the lines a turn answers and off the
// sheets (first-strike-logic.ts says what counts as a strike, and why it is
// read at all). Used twice in a turn (turn.ts): before the story, for the one
// line that tells the narrator whom a bare "I lunge" can only mean and what a
// hero does not carry, and after it, when the strike opened nothing.
import { cardAlone } from "@/lib/dm/typed-words-logic";
import { carriedWeapons } from "@/lib/battlemap/hand";
import type { Campaign } from "@/lib/db/campaigns";
import type { CampaignMessage } from "@/lib/db/messages";
import { listNpcs } from "@/lib/db/npcs";
import { collectExchanges, struckByCall, type GuardMessage } from "@/lib/dm/engine-boundary";
import { declaredStrike, gearNotCarried, mayStrike, ruledOut, strikeNote, type Strike } from "@/lib/dm/first-strike-logic";
import { isOocAnswer } from "@/lib/dm/ooc-question";
import { playerLinesSinceDm } from "@/lib/dm/player-lines";
import { lastNarration } from "@/lib/dm/player-word";
import { readWords } from "@/lib/dm/player-word-read";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

export type HeroStrike = { characterId: string; name: string; strike: Strike };

type Struck = { sheet: CharacterSheet; line: CampaignMessage };

// The typed lines the turn answers, each with its hero. A card has its own
// door and its own correction (intent-logic.ts), and a line posted after the
// turn began is the next turn's.
function typedLines(campaign: Campaign, sheetsById: ReadonlyMap<string, CharacterSheet>, began: string): Struck[] {
  return playerLinesSinceDm(campaign.id).flatMap((line) => {
    const sheet = line.characterId ? sheetsById.get(line.characterId) : undefined;
    return sheet && !cardAlone(line.intent) && !isOocAnswer(line.content) && Date.parse(line.createdAt) <= Date.parse(began) ? [{ sheet, line }] : [];
  });
}

function englishStrikes(campaign: Campaign, sheetsById: ReadonlyMap<string, CharacterSheet>, began: string): Array<Struck & { strike: Strike }> {
  const lines = typedLines(campaign, sheetsById, began);
  if (!lines.length || campaign.gameSettings.tableLanguage !== "english") {
    return [];
  }
  const passage = lastNarration(campaign.id)?.content ?? "";
  const friends = [...sheetsById.values()].map((sheet) => sheet.name);
  const party = new Set(friends.map(textKey));
  const people = listNpcs(campaign.id).map((npc) => npc.name).filter((name) => !party.has(textKey(name)));
  return lines.flatMap(({ sheet, line }) => {
    const strike = declaredStrike(line.content, { passage, name: sheet.name, friends, people });
    return strike ? [{ sheet, line, strike }] : [];
  });
}

// Everything of a sheet that could answer to a thing a line names: items, what
// each weapon is under its own name, spells, features and a pet's own attacks.
function carriedNames(sheet: CharacterSheet): string[] {
  return [
    ...sheet.equipment.map((item) => item.name),
    ...carriedWeapons(sheet).map((weapon) => weapon.srd.name),
    ...(sheet.spellcasting ? [...sheet.spellcasting.cantrips, ...sheet.spellcasting.known, ...sheet.spellcasting.prepared] : []),
    ...sheet.features.map((feature) => feature.name),
  ];
}

// The line said before the story is asked for, or "".
export function strikeNoteFor(campaign: Campaign, sheetsById: ReadonlyMap<string, CharacterSheet>, began: string): string {
  return strikeNote(
    englishStrikes(campaign, sheetsById, began).map(({ sheet, line, strike }) => ({
      name: sheet.name,
      strike,
      missing: gearNotCarried(line.content, carriedNames(sheet)),
      carries: carriedWeapons(sheet).slice(0, 3).map((weapon) => weapon.name),
    })),
  );
}

// Whether a strike a player declared was left with nothing: no blow, no roll
// and no fight, and no ruling against one. A start_encounter refused by the
// rules is a ruling; one sent back as a mistake to put right is not, and is the
// commonest way a fight is lost (an unknown creature, then no second call).
export function strikeUnanswered(conversation: readonly GuardMessage[], rolls: number, narration: string): boolean {
  const ruled = collectExchanges(conversation).some((exchange) => exchange.name === "start_encounter" && exchange.result !== null && "refused" in exchange.result);
  return rolls === 0 && !ruled && !struckByCall(conversation) && !ruledOut(narration);
}

// The first strike among the lines the turn answers, or null. At a table in
// another language the words are read by the utility model, once and only when
// one of them is a word of attacking (player-word-read.ts keeps the reading,
// under the same words the fight's own gates read).
export async function strikeDeclared(campaign: Campaign, sheetsById: ReadonlyMap<string, CharacterSheet>, began: string): Promise<HeroStrike | null> {
  const [english] = englishStrikes(campaign, sheetsById, began);
  if (english) {
    return { characterId: english.sheet.id, name: english.sheet.name, strike: english.strike };
  }
  const byHero = new Map<string, { sheet: CharacterSheet; said: string[] }>();
  for (const { sheet, line } of typedLines(campaign, sheetsById, began)) {
    byHero.set(sheet.id, { sheet, said: [...(byHero.get(sheet.id)?.said ?? []), line.content] });
  }
  for (const { sheet, said } of byHero.values()) {
    const text = said.join("\n\n");
    if (mayStrike(text, campaign.gameSettings.tableLanguage) && (await readWords(campaign, text))?.strikes) {
      return { characterId: sheet.id, name: sheet.name, strike: { quote: text.slice(0, 200), target: null } };
    }
  }
  return null;
}
