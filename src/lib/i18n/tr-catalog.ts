import catalog from "./tr.json";
import names from "../content/names-tr.json";
import { installNameTables } from "./fr-tables.ts";
import { installCatalog } from "./translate.ts";

installNameTables("tr", names);
installCatalog("tr", catalog);
