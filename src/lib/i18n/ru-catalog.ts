import catalog from "./ru.json";
import names from "../content/names-ru.json";
import { installNameTables } from "./fr-tables.ts";
import { installCatalog } from "./translate.ts";

installNameTables("ru", names);
installCatalog("ru", catalog);
