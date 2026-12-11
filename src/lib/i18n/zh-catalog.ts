// The Simplified Chinese catalog for a server process: imported by the
// server's own modules (instrumentation.ts at start, the root layout,
// request-locale.ts), never by a client component, so the JSON stays out of
// the pages' bundles (translate.ts). Importing it installs it.
//
// zh.json began as a contributor's translation (discussion #1307) and was
// then corrected by a machine pass against a glossary of the game's Chinese
// terms; nobody who speaks Chinese has read it through since. A line that
// reads wrong is corrected in zh.json, by its English key; a line it does
// not carry reads English.
import zhCatalog from "./zh.json";
import zhNames from "../content/names-zh.json";
import { installNameTables } from "./fr-tables.ts";
import { installCatalog } from "./translate.ts";

installNameTables("zh", zhNames);
installCatalog("zh", zhCatalog);
