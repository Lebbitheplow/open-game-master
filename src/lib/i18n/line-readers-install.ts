// Importing this installs the readers of the engine's notes (line-readers.ts
// says why they are not imported where they are used). The server's modules
// import it beside the catalogs; a browser fetches it with the first catalog
// (catalog-loader.ts). No component imports it.
import { castRefusalLine } from "@/lib/battlemap/cast-refusal-words";
import { translateZoneNote } from "@/lib/battlemap/zone-note-words";
import { auditLine } from "@/lib/i18n/audit-lines";
import { chronicleLine } from "@/lib/i18n/chronicle-lines";
import { fightClauses, fightLine } from "@/lib/i18n/fight-lines";
import { installLineReaders } from "@/lib/i18n/line-readers";
import { returnedLine } from "@/lib/i18n/returned-lines";
import { companionSpeechLine, rollNameLine, rollNoteLine } from "@/lib/i18n/roll-note-lines";
import { pactLine, storyClauses, storyLine } from "@/lib/i18n/story-lines";
import { tableLanded, tableNoteClauses, tableNoteLine } from "@/lib/i18n/table-note-lines";
import { turnNoteClauses, turnNoteLine } from "@/lib/i18n/turn-note-lines";
import { worldFactLine } from "@/lib/i18n/world-fact-lines";

installLineReaders({
  castRefusalLine, fightLine, fightClauses, storyLine, storyClauses, pactLine, returnedLine, translateZoneNote,
  // A person's record last: its "{names} falls." would take the end of a
  // sentence the others know whole.
  noteLine: (t, raw, rest) => turnNoteLine(t, raw) ?? tableNoteLine(t, raw, rest) ?? rollNoteLine(t, raw),
  noteClauses: (t, raw) => tableNoteClauses(t, turnNoteClauses(t, raw)),
  landedWords: tableLanded,
  auditReasonWords: auditLine,
  chronicleWords: chronicleLine,
  factWords: worldFactLine,
  rollNameWords: rollNameLine,
  companionSpeechWords: companionSpeechLine,
});
