// The Star on GitHub link (StarOnGitHub.tsx) in Settings' About section, the
// About dialog and the foot of home. Starring is GitHub's own button in the
// player's browser: the link opens the repository in a new window (the
// desktop app and Android send those to the system browser), so whoever is
// signed in there stars in one click and anyone signed out is asked to sign
// in by GitHub. Nothing here asks GitHub anything or holds a GitHub login.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

register("./lib/register-jsx.mjs", import.meta.url);
const { StarOnGitHub, REPOSITORY_URL } = await import("../src/components/StarOnGitHub.tsx");

assert.equal(REPOSITORY_URL, "https://github.com/Lebbitheplow/open-game-master");

const html = renderToStaticMarkup(createElement(StarOnGitHub, { className: "extra" }));
assert.match(html, /^<a [^>]*href="https:\/\/github\.com\/Lebbitheplow\/open-game-master"/, "a plain link to the repository");
assert.match(html, /target="_blank"/, "a new window, which the apps open in the system browser");
assert.match(html, /rel="noopener noreferrer"/);
assert.match(html, /class="[^"]*\bextra\b/, "the caller's styling is kept");
assert.match(html, />Star on GitHub</);

const source = fs.readFileSync(new URL("../src/components/StarOnGitHub.tsx", import.meta.url), "utf8");
assert.doesNotMatch(source, /api\.github\.com|fetch\(|token/i, "no GitHub API call and no login");

for (const file of ["../src/app/settings/page.tsx", "../src/components/AboutDialog.tsx", "../src/app/home/HomeFooter.tsx"]) {
  assert.match(fs.readFileSync(new URL(file, import.meta.url), "utf8"), /<StarOnGitHub\b/, `${file} offers the star`);
}

for (const locale of ["fr", "es", "de"]) {
  const catalog = JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url), "utf8"));
  assert.ok(catalog.messages["Star on GitHub"], `${locale} names the star`);
}

console.log("test-star-on-github: the star links to the repository in the browser from all three places");
