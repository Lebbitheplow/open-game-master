// The one wording of the warning that the embedding model cannot read a
// table's language, shared by the banner above the composer and in the lobby,
// the line under Table language and the admin page's line, so the fix reads
// the same wherever it is met. The model it names is the one docs/install.md
// recommends for a table in another language.

import type { EmbeddingLanguageCheck } from "./embedding-language-logic.ts";
import { TABLE_LANGUAGE_NAMES, type TableLanguage } from "./schemas/game-settings-options.ts";

type Translator = (key: string, vars?: Record<string, string | number>) => string;
const passthrough: Translator = (key, vars) =>
  vars ? key.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`)) : key;

// `languages`: those the warning is about, for naming the campaigns concerned.
export type EmbeddingWarning = { title: string; body: string; languages: TableLanguage[]; kind: "unavailable" | "english_only" };

// "Italian", "Italian or French", "Italian, French or German".
function anyOf(languages: readonly TableLanguage[], t: Translator): string {
  const names = languages.map((language) => t(TABLE_LANGUAGE_NAMES[language].english));
  return [names.slice(0, -1).join(", "), names.slice(-1).join("")].filter(Boolean).join(` ${t("or")} `);
}

// One warning for every language checked (one under a picker, each campaign's
// on the admin page); null when the model reads them all.
export function embeddingWarning(checks: readonly EmbeddingLanguageCheck[], t: Translator = passthrough, localDesktop = false): EmbeddingWarning | null {
  // A model that did not load reads no language at all.
  if (checks.some((check) => check.verdict === "unavailable")) {
    return {
      kind: "unavailable",
      title: t("The GM's memory is not running"),
      body: localDesktop ? t("The app could not load its memory model. The GM can only find earlier scenes, lore and facts by keyword. Check your internet connection and restart the app so it can try again. If this keeps happening, use Report a problem.") : t(
        "This server's embedding model did not load, so the GM finds earlier scenes, lore and facts only by their exact words. The server log says why: make sure the server can download its embedding model (or run npm run fetch-model), then restart it.",
      ),
      languages: checks.map((check) => check.language),
    };
  }
  const unread = checks.filter((check) => check.language !== "english" && check.verdict === "english_only").map((check) => check.language);
  if (unread.length === 0) {
    return null;
  }
  const names = anyOf(unread, t);
  return {
    kind: "english_only",
    title: t("The GM's memory cannot read {languages}", { languages: names }),
    body: localDesktop ? t("The app's memory model only understands English. At a table playing in {languages}, the GM may miss earlier scenes, lore and facts when you describe them in other words. In your local world, open Admin > Settings > Language and select a server language other than English to use the multilingual memory model. Or play in English.", { languages: names }) : t(
      "This server's embedding model reads only English, so at a table playing in {languages} the GM misses earlier scenes, lore and facts the players describe in other words. An admin can set the server's language under Admin > Settings > Language: any language but English switches to a model that reads them all. An EMBEDDING_MODEL in .env.server wins over the language: set it to Xenova/multilingual-e5-small (with EMBEDDING_DTYPE=q8) or remove it, then restart. Or play in English.",
      { languages: names },
    ),
    languages: unread,
  };
}
