// The terms, the privacy policy and the licenses page bind the maintainer and
// whoever runs the server, and all but the English are translations. A reader
// of any other language is told, above the first paragraph, that only the
// English version is authoritative; an English reader sees no notice. The
// real pages are rendered, in every language with a catalog.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test, vi } from "vitest";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const shown = vi.hoisted(() => ({ locale: "en" }));
vi.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));
vi.mock("@/lib/locale", async () => {
  const { translate } = await import("../src/lib/i18n/translate.ts");
  return {
    useT: () => Object.assign((key, vars) => translate(shown.locale, key, vars), { locale: shown.locale }),
    useLocale: () => shown.locale,
  };
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-legal-notice-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");

const { installCatalog } = await import("../src/lib/i18n/translate.ts");
const NOTICE = "This is a machine translation, provided to make this page easier to read. Only the original English version is authoritative.";
const LANGUAGES = ["fr", "es", "de", "zh", "tr", "ru"];
const catalogs = Object.fromEntries(
  LANGUAGES.map((code) => [code, JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${code}.json`, import.meta.url), "utf8"))]),
);
for (const code of LANGUAGES) installCatalog(code, catalogs[code]);

test("a translated legal page says the English is the version that counts", async () => {
  try {
    for (const name of ["terms", "privacy", "licenses"]) {
      const { default: Page } = await import(`../src/app/${name}/page.tsx`);
      const render = (locale) => {
        shown.locale = locale;
        return renderToStaticMarkup(React.createElement(Page));
      };
      assert.doesNotMatch(render("en"), /role="note"/, `${name}: an English reader needs no notice`);
      for (const code of LANGUAGES) {
        const said = catalogs[code].messages[NOTICE];
        assert.ok(said && said !== NOTICE, `${code}.json lacks the notice`);
        const body = render(code).split("</header>")[1];
        assert.equal(body.split('role="note"').length, 2, `${name}: ${code} reads the notice once`);
        assert.ok(body.includes(said), `${name}: the notice is in ${code}`);
        assert.ok(body.indexOf('role="note"') < body.indexOf("<section"), `${name}: the notice stands above the first section in ${code}`);
      }
    }
  } finally {
    removeTempDir(dir);
  }
// Loading the three real pages takes most of the default five seconds, and more on a busy machine.
}, 60_000);
