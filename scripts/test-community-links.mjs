// The project's Discord and GitHub on the title screen (CommunityLinks.tsx):
// two icons in its header, which a narrow window leaves out, and the invite
// in words at its foot beside Star on GitHub, which every width shows.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

register("./lib/register-jsx.mjs", import.meta.url);
const { CommunityIcons, JoinDiscord, DISCORD_URL } = await import("../src/components/CommunityLinks.tsx");
const read = (file) => fs.readFileSync(new URL(file, import.meta.url), "utf8");

assert.ok(read("../.github/ISSUE_TEMPLATE/config.yml").includes(DISCORD_URL), "the invite the issue forms carry");

const icons = renderToStaticMarkup(createElement(CommunityIcons));
const anchors = icons.match(/<a [^>]*>/g) ?? [];
assert.equal(anchors.length, 2);
for (const [anchor, href, name] of [
  [anchors[0], DISCORD_URL, "Join us on Discord"],
  [anchors[1], "https://github.com/Lebbitheplow/open-game-master", "Open Game Master on GitHub"],
]) {
  assert.ok(anchor.includes(`href="${href}"`), `${name} goes to ${href}`);
  assert.ok(anchor.includes(`aria-label="${name}"`), "an icon alone is named for a screen reader");
  assert.match(anchor, /target="_blank"/, "a new window, which the apps open in the system browser");
  assert.match(anchor, /rel="noopener noreferrer"/);
}

const words = renderToStaticMarkup(createElement(JoinDiscord, { className: "extra" }));
assert.ok(words.includes(`href="${DISCORD_URL}"`));
assert.match(words, /class="[^"]*\bextra\b/, "the caller's styling is kept");
assert.match(words, />Join us on Discord</);

assert.match(read("../src/app/home/Dashboard.tsx"), /<CommunityIcons \/>/, "the header has the icons");
const footer = read("../src/app/home/HomeFooter.tsx");
assert.match(footer, /<JoinDiscord\b/, "the footer has the invite");
assert.match(footer, /<StarOnGitHub\b/, "the footer has the repository");

for (const locale of ["fr", "es", "de", "zh", "tr", "ru"]) {
  const { messages } = JSON.parse(read(`../src/lib/i18n/${locale}.json`));
  for (const key of ["Join us on Discord", "Open Game Master on GitHub"]) assert.ok(messages[key], `${locale} has "${key}"`);
}

console.log("test-community-links: the title screen links the project's Discord and GitHub");
