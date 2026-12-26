// The table-language directive: what tells every model call that writes for
// people which language the table plays in, and which words must stay the
// engine's own. Pure and alias-free so scripts/test-table-language.mjs can
// load it directly.
//
// One wording for every prose call: what stays English (anything the engine
// looks up by name) is the same everywhere, and a second wording would
// drift. It names no section of the DM's prompt, since most prose calls are
// not the DM turn, and no rule for image prompts, which every image job
// rewrites into English (src/lib/image-english.ts). English tables get no
// directive, so their prompts are unchanged.

import { TABLE_LANGUAGE_NAMES, type TableLanguage } from "../schemas/game-settings-options.ts";
import { tableReadsMetres } from "../i18n/distance.ts";

// What the directive opens with, by which the turn's own copies of it are told
// from the notes the table's play put in the conversation.
const LANGUAGE_OPENING = "TABLE LANGUAGE: ";

export function languageDirective(language: TableLanguage): string {
  if (language === "english") {
    return "";
  }
  const name = TABLE_LANGUAGE_NAMES[language].english;
  return `${LANGUAGE_OPENING}The players read ${name}. Write everything they will read in ${name}: narration, dialogue, and any new text you put in a tool argument or a reply field (a name you invent, a summary, a reason, a note). Never translate what the game matches exactly: names it already knows (characters, spells, items, conditions, creatures, skills), copied as the game writes them, or by their English rules name if it has not listed them yet; and every listed value and JSON key, written exactly as listed. If unsure whether the game matches a name, use English. In narration, call things by their ${name} names.${tableReadsMetres(language) ? ` ${METRES}` : ""}`;
}

// A table whose rulebook counts in metres hears them (issue 1493): the
// translated SRDs' 1.5 m to each 5 ft. The engine, the map and every tool
// keep feet, so the model converts only what it says to the table.
const METRES = "Say distances in metres, as this language's rulebook does: 1.5 m for every 5 feet (30 ft is 9 m, 60 ft is 18 m). Every tool argument, GAME STATE and the map stay in feet: send feet to the tools, and turn what they tell you into metres only in what you write for the table.";

// A prose call's system prompt with the directive appended: unchanged for an
// English table.
export function withLanguage(system: string, language: TableLanguage): string {
  const directive = languageDirective(language);
  return directive ? `${system}\n\n${directive}` : system;
}

// What a turn's next call ends on, or nothing when it already does. The first
// call has the directive whole; it stays in the conversation, so the calls
// after it are only reminded: whole each time, it put about 230 tokens on the
// prompt for every tool a turn called, and none of a turn's own messages can
// be dropped to make room on a small window.
export function languageNoteFor(conversation: readonly { role?: string; content?: unknown }[], language: TableLanguage): string {
  const directive = languageDirective(language);
  const last = conversation.at(-1);
  if (!directive || (last && isLanguageNote(last))) {
    return "";
  }
  return conversation.some((message) => isLanguageNote(message) && message.content === directive)
    ? `${LANGUAGE_OPENING}Everything the players will read is in ${TABLE_LANGUAGE_NAMES[language].english}, as said above.`
    : directive;
}

// The directive, or the reminder of it, as a message of a turn's conversation
// (turn.ts): each call of the turn has one last.
export function isLanguageNote(message: { role?: string; content?: unknown }): boolean {
  return message.role === "user" && typeof message.content === "string" && message.content.startsWith(LANGUAGE_OPENING);
}
