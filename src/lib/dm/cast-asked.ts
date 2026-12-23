// Whether the caster's player asked for a spell the story cast with nothing
// behind it, and who they aimed it at: the rim of slotless-cast-logic.ts.
//
// Their words are read first by the spell's names (its English one and the
// table language's), at no cost. That was English alone, so at a Russian
// table "применяя заклинание Лечение ран" asked for nothing: the model was
// never sent to the spell's tool, the server never cast it, and the healing
// was told with the slot unspent (issue 1568). A name no table of names holds
// (Spanish, Italian), one said in the player's own way, and who "him" is, no
// list settles; for those the utility model reads the words, once, and only
// when a cast already stands unpaid.
import { createHash } from "node:crypto";
import { spellFactsFor } from "@/lib/content";
import { contentName } from "@/lib/content/names";
import type { Campaign } from "@/lib/db/campaigns";
import { castAskedMessages, parseCastAsked, type CastAsked } from "@/lib/dm/cast-asked-logic";
import { onlyAsksOrListens } from "@/lib/dm/player-word-logic";
import { askReader } from "@/lib/dm/reader-call";
import { castCarded, castDeclared, type PlayerLine } from "@/lib/dm/slotless-cast-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";
import { foreignLanguageOf } from "@/lib/story-translation-logic";

// What a spell is called at this table: its English name first, the names the
// books also print it under, and the table language's.
export function spellNamesAt(campaign: Campaign, spell: string, language: TableLanguage = campaign.gameSettings.tableLanguage): string[] {
  const facts = spellFactsFor(spell, spellAuthorsFor(campaign));
  const local = contentName("spells", facts?.name ?? spell, localeOfTableLanguage(language));
  return [...new Set([spell, ...(facts ? [facts.name, ...facts.aliases] : []), local])];
}

// Readings kept, a bounded handful: the turn asks twice of the same words
// (once to send the model to the tool, once to cast it itself).
const readings = new Map<string, CastAsked>();
const READINGS_KEPT = 64;

// The utility model's reading of the words, or null when there is nothing to
// read or the call failed: then nobody asked, as before.
export async function readCastAsked(campaign: Campaign, cast: { caster: string; spell: string }, lines: readonly PlayerLine[], others: readonly string[]): Promise<CastAsked | null> {
  const { tableLanguage } = campaign.gameSettings;
  const said = lines.map((line) => line.content.trim()).filter((line) => line && !onlyAsksOrListens(line, (foreignLanguageOf(line, tableLanguage) ?? tableLanguage) === "english"));
  if (!said.length) {
    return null;
  }
  const messages = castAskedMessages({ ...cast, names: spellNamesAt(campaign, cast.spell), others, said: said.join("\n") });
  const { utilityProvider, utilityModel, textProvider, customModel, localTextModel } = campaign.settings;
  const key = createHash("sha1").update(JSON.stringify([campaign.id, utilityProvider, utilityModel, textProvider, customModel, localTextModel, messages])).digest("hex");
  const kept = readings.get(key);
  if (kept) {
    return kept;
  }
  const reply = await askReader(campaign.settings, messages, { task: "cast_asked" }, (text) => parseCastAsked(text) !== null);
  const reading = reply === null ? null : parseCastAsked(reply);
  if (!reading) {
    console.error("[cast-asked] the reader gave no answer; the spell counts as not asked for");
    return null;
  }
  if (readings.size >= READINGS_KEPT) {
    readings.delete(readings.keys().next().value as string);
  }
  readings.set(key, reading);
  return reading;
}

// Whether the player asked for the cast this turn. Each line is read in the
// language it is written in, which is not always the table's: a table left on
// English whose player writes "Lanzo Bendición" was the reported fault over
// again, and "Ich wirke Bless nicht" there had it cast. A line in English is
// decided by the names alone, as it was.
export async function castAsked(campaign: Campaign, cast: { caster: string; spell: string }, lines: readonly PlayerLine[], others: readonly string[]): Promise<boolean> {
  const { tableLanguage } = campaign.gameSettings;
  const spoken = lines.map((line) => ({ line, language: foreignLanguageOf(line.content, tableLanguage) ?? tableLanguage }));
  // Words in a script no list here knows are the reader's alone, but for a card.
  if (spoken.some(({ line, language }) => (language === "other" ? castCarded(cast.spell, [line]) : castDeclared(spellNamesAt(campaign, cast.spell, language), [line], language)))) {
    return true;
  }
  return spoken.some(({ language }) => language !== "english") && Boolean((await readCastAsked(campaign, cast, lines, others))?.casts);
}
