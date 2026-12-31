// The tables behind line-readers.ts, in one module so that they load as one
// chunk with a language's catalog. Importing it installs them; no client
// component does (line-readers.ts is what a component imports).
import { auditLine } from "@/lib/i18n/audit-lines";
import { chronicleLine } from "@/lib/i18n/chronicle-lines";
import { installLineReaders } from "@/lib/i18n/line-readers";
import { companionSpeechLine, rollNameLine, rollNoteLine } from "@/lib/i18n/roll-note-lines";
import { tableLanded, tableNoteClauses, tableNoteLine } from "@/lib/i18n/table-note-lines";
import { turnNoteClauses, turnNoteLine } from "@/lib/i18n/turn-note-lines";
import { worldFactLine } from "@/lib/i18n/world-fact-lines";

installLineReaders({
  // A person's record last: its "{names} falls." would take the end of a
  // sentence the others know whole.
  note: (t, raw, rest) => turnNoteLine(t, raw) ?? tableNoteLine(t, raw, rest) ?? rollNoteLine(t, raw),
  clauses: (t, raw) => tableNoteClauses(t, turnNoteClauses(t, raw)),
  landed: tableLanded,
  audit: auditLine,
  chronicle: chronicleLine,
  fact: worldFactLine,
  rollName: rollNameLine,
  speech: companionSpeechLine,
});
