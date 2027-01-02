// What the party carries, may pick up or may buy here, and the feats it has,
// as texts the GM can be handed whole when the table names one
// (named-rules-logic.ts says why). For the turn's prompt (turn-state.ts) and
// for Ask (ask.ts).
import { campaignLanguage, type Campaign } from "@/lib/db/campaigns";
import { listDroppedItems } from "@/lib/db/dropped-items";
import { getCurrentLocation } from "@/lib/db/locations";
import type { CampaignMessage } from "@/lib/db/messages";
import { listShopsAt } from "@/lib/db/shops";
import { featFactsFor } from "@/lib/characters/catalog";
import { entriesAt, isBookItem, itemText, type EntryOf, type TextItem } from "@/lib/dm/item-text";
import { FEAT_LINE_CHARS } from "@/lib/dm/feat-line";
import { computeIdf, lexicalScore, lexicalScores } from "@/lib/dm/fusion-logic";
import { ASK_ROOM, COMPACT_ROOM, readTexts, sourcesNamed, TURN_ROOM, type RuleSource, type RuleText } from "@/lib/dm/named-rules-logic";
import { splitPassages } from "@/lib/dm/passage";
import { normalizeParty } from "@/lib/dm/party-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { wearingIsExplicit } from "@/lib/srd/armor";
import { baseName, isWorkshopRow, rowName } from "@/lib/srd/item-row";
import { gearDefFor } from "@/lib/srd/magic-gear";
import { matchMagicItem } from "@/lib/srd/magic-items";

function itemSource(item: TextItem, entryOf: EntryOf): RuleSource {
  const row = rowName(item);
  const def = isWorkshopRow(item) ? null : (gearDefFor(item) ?? matchMagicItem(item));
  return {
    name: item.name,
    // Not a bare "Shield" for a "Shield +1": a name that is only a suit's or a
    // weapon's reads no text (item-text.ts), so it costs nothing to look.
    spellings: [row, baseName(item.name), ...(def ? [def.name] : [])],
    runs: Boolean(def && isBookItem(def)),
    read: () => itemText(item, entryOf),
  };
}

function itemSources(items: readonly TextItem[], entryOf: EntryOf): RuleSource[] {
  const held = new Map<string, TextItem>();
  for (const item of items) {
    // An unidentified thing answers to no name the party does not know.
    if (item.identified !== false && !held.has(textKey(item.name))) {
      held.set(textKey(item.name), item);
    }
  }
  return [...held.values()].map((item) => itemSource(item, entryOf));
}

// A feat whose rules the sheet's line had to cut (feat-line.ts).
function featSources(sheets: readonly CharacterSheet[], authors: string[]): RuleSource[] {
  return [...new Set(sheets.flatMap((sheet) => sheet.feats))].map((feat) => ({
    name: feat,
    spellings: [baseName(feat)],
    runs: false,
    read: () => {
      const text = featFactsFor(feat, authors)?.desc ?? "";
      return text.replace(/\s+/g, " ").trim().length > FEAT_LINE_CHARS ? text : null;
    },
  }));
}

// What lies within reach and is no hero's: the ground and the shelves.
function itemsHere(campaign: Campaign): TextItem[] {
  const here = getCurrentLocation(campaign.id);
  return [
    ...listDroppedItems(campaign.id).map((dropped) => dropped.item),
    ...(here ? listShopsAt(campaign.id, here.id, here.name).flatMap((shop) => shop.stock.map((line) => ({ name: line.itemName, srdName: line.srdName }))) : []),
  ];
}

function scorer(campaign: Campaign, said: string, sources: readonly RuleText[]): (passage: string) => number {
  const language = campaignLanguage(campaign.id);
  const idf = computeIdf(sources.flatMap((source) => splitPassages(source.text)), language);
  return (passage) => lexicalScore(said, passage, idf, language);
}

function textsOf(campaign: Campaign, named: readonly RuleSource[], said: string, room: typeof ASK_ROOM): RuleText[] {
  const whole = named.map((source) => ({ ...source, read: ((text) => () => text)(source.read()) }));
  const score = scorer(campaign, said, whole.map((source) => ({ name: source.name, text: source.read() ?? "" })));
  return readTexts(whole, room, score);
}

// The turn's block: the texts of what the players' newest lines name. Empty
// for nearly every turn, which names nothing or only what the server runs.
const PLAYER_LINES = 6;
const NAMED_MOST = 4;

export function namedRulesBlock(campaign: Campaign, sheets: readonly CharacterSheet[], history: readonly CampaignMessage[], options: { compact: boolean }): string {
  const said = history.slice(-PLAYER_LINES).filter((message) => message.authorType === "player").map((message) => message.content);
  if (!said.length) {
    return "";
  }
  const sources = [
    ...itemSources([...sheets.flatMap((sheet) => sheet.equipment), ...normalizeParty(campaign.party).inventory, ...itemsHere(campaign)], entriesAt(campaign.id)),
    ...featSources(sheets, spellAuthorsFor(campaign)),
  ];
  const named = sourcesNamed(sources, said).slice(0, NAMED_MOST);
  const texts = named.length ? textsOf(campaign, named, said.join("\n"), options.compact ? COMPACT_ROOM : TURN_ROOM) : [];
  return texts.length
    ? `The full text of what the table's last lines name (the sheet's line is a summary; the server applies only what that line says, and you rule the rest by this text; an item does nothing for someone who only carries it when its text says wearing or holding):\n${texts.map((entry) => `- ${entry.name}: ${entry.text}`).join("\n")}`
    : "";
}

// Ask's evidence: what the question, or the asker's questions before it, name,
// and with no name ("does my armor let me add more Dexterity?") the asker's own
// magic items whose text the question bears on. Only what the asker's own sheet
// and the party's shared pack hold: another hero's gear is not theirs to read.
const NEAREST_MOST = 3;

export function askedTexts(campaign: Campaign, sheet: CharacterSheet | null, asked: readonly string[]): RuleText[] {
  const question = asked.at(-1) ?? "";
  const entryOf = entriesAt(campaign.id);
  const worn = sheet?.equipment ?? [];
  // Said only by a sheet that marks what is on (armor.ts wearingIsExplicit).
  const state = (name: string) => (wearingIsExplicit(worn) ? (worn.some((item) => item.name === name && item.equipped) ? "worn or in hand" : "carried, not worn or in hand, so it changes nothing now") : "carried");
  const items = [
    ...itemSources(worn, entryOf).map((source) => ({ ...source, runs: false, held: state(source.name) })),
    ...itemSources(normalizeParty(campaign.party).inventory, entryOf).map((source) => ({ ...source, runs: false, held: "in the party's shared pack" })),
  ];
  const feats = featSources(sheet ? [sheet] : [], spellAuthorsFor(campaign));
  const named = sourcesNamed([...items, ...feats], asked);
  // Nearness only stands in for a name the question does not say.
  const others = (sourcesNamed([...items, ...feats], [question]).length ? [] : [...items, ...feats]).filter((source) => !named.includes(source)).map((source) => ({ source, text: source.read() })).filter((entry): entry is { source: RuleSource; text: string } => Boolean(entry.text));
  const scores = lexicalScores(question, others.map((entry) => `${entry.source.name} ${entry.text}`), campaignLanguage(campaign.id));
  const nearest = others
    .map((entry, index) => ({ ...entry, score: scores[index] }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, NEAREST_MOST)
    .map((entry) => entry.source);
  return textsOf(campaign, [...named, ...nearest], question, ASK_ROOM);
}
