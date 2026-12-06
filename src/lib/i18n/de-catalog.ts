// The German catalog and core names for a server process: imported by the server's own
// modules (instrumentation.ts at start, the root layout, request-locale.ts),
// never by a client component, so the JSON stays out of the pages' bundles
// (translate.ts). Importing it installs it.
//
// de.json is a machine translation of the English strings, made with the
// official German SRD 5.1's game terms and not yet read through by a German
// speaker. A line that reads wrong is corrected in de.json, by its English
// key; a line it does not carry reads English.
import deCatalog from "./de.json";
import { DE_NAMES_BY_TABLE } from "../content/names-de.ts";
import { installNameTables } from "./fr-tables.ts";
import { installCatalog } from "./translate.ts";

installCatalog("de", deCatalog);
installNameTables("de", DE_NAMES_BY_TABLE);
