import catalog from "./ru.json";
import { RU_NAMES_BY_TABLE as names } from "../content/names-ru.ts";
import resources from "../srd/class-resources-ru.json";
import display from "./ru-display.json";
import printedAbilities from "./printed-abilities-ru.json";
import printedSourceRepairs from "./printed-source-repairs-ru.json";
import creatureDescriptions from "./published-creature-descriptions-ru.json";
import spellMaterials from "./spell-material-sources-ru.json";
import classSourceRepairs from "./published-class-source-repairs-ru.json";
import { installCatalog } from "./translate.ts";
import { installRuTables, type PrintedSourceRepair, type PrintedAbilityTranslations } from "./ru-tables.ts";

installRuTables({ names, translated: {}, resources, display, printedAbilities: printedAbilities as PrintedAbilityTranslations, printedSourceRepairs: printedSourceRepairs as PrintedSourceRepair[], creatureDescriptions, spellMaterials, classSourceRepairs });
installCatalog("ru", catalog);
