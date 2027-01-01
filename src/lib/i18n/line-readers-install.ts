// Importing this installs the readers of the engine's notes (line-readers.ts
// says why they are not imported where they are used). The server's modules
// import it beside the catalogs; a browser fetches it with the first catalog
// (catalog-loader.ts). No component imports it.
import { castRefusalLine } from "@/lib/battlemap/cast-refusal-words";
import { translateZoneNote } from "@/lib/battlemap/zone-note-words";
import { fightClauses, fightLine } from "@/lib/i18n/fight-lines";
import { installLineReaders } from "@/lib/i18n/line-readers";
import { returnedLine } from "@/lib/i18n/returned-lines";
import { pactLine, storyClauses, storyLine } from "@/lib/i18n/story-lines";

installLineReaders({ castRefusalLine, fightLine, fightClauses, storyLine, storyClauses, pactLine, returnedLine, translateZoneNote });
