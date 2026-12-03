// Issue 1186: the character builder is a view of the campaign page
// (?view=character), so the page and the table's voice call stay up while a
// player builds. The address a door writes and the view the page reads are
// one pair (src/app/campaigns/[campaignId]/character-view-logic.ts); the old
// route forwards with its mode; every door into the builder opens the view
// in place; and the call is held by the campaign page, not by the panels
// that draw it. scripts/browser/scenarios/157-voice-builder.mjs drives the
// same in a browser against a live mesh call.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import { suite } from "./lib/enforce-harness.mjs";

register("./lib/register-alias.mjs", import.meta.url);

const { test, finish } = suite("test-character-view");
const { characterViewHref, characterViewFrom, forwardedCharacterHref } = await import(
  "../src/app/campaigns/[campaignId]/character-view-logic.ts"
);
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const query = (search) => new URLSearchParams(search);

await test("each door writes the view it opens", () => {
  assert.equal(characterViewHref("c1"), "/campaigns/c1?view=character");
  assert.equal(characterViewHref("c1", { mode: "edit" }), "/campaigns/c1?view=character&mode=edit");
  assert.equal(characterViewHref("c1", { mode: "replace" }), "/campaigns/c1?view=character&mode=replace");
  assert.equal(characterViewHref("c1", { start: "new" }), "/campaigns/c1?view=character&start=new");
  for (const href of [characterViewHref("c1"), characterViewHref("c1", { mode: "edit" }), characterViewHref("c1", { mode: "replace", start: "new" })]) {
    const url = new URL(href, "http://table.test");
    assert.equal(url.pathname, "/campaigns/c1", `${href} stays on the campaign page`);
    assert.ok(characterViewFrom(url.searchParams), `${href} reads back as the builder`);
  }
});

await test("the page reads the flow and the start from the address", () => {
  assert.equal(characterViewFrom(query("")), null);
  assert.equal(characterViewFrom(query("view=prep")), null);
  assert.deepEqual(characterViewFrom(query("view=character")), { flow: "join", startNew: false });
  assert.deepEqual(characterViewFrom(query("view=character&mode=edit")), { flow: "edit", startNew: false });
  assert.deepEqual(characterViewFrom(query("view=character&mode=replace&start=new")), { flow: "replace", startNew: true });
  // Anything else is a join, the safe door: it seats nobody by itself.
  assert.deepEqual(characterViewFrom(query("view=character&mode=delete&start=old")), { flow: "join", startNew: false });
});

await test("the old builder address forwards with its mode and start, and nothing else", () => {
  assert.equal(forwardedCharacterHref("c1", query("mode=replace")), "/campaigns/c1?view=character&mode=replace");
  assert.equal(forwardedCharacterHref("c1", query("start=new&from=/elsewhere")), "/campaigns/c1?view=character&start=new");
  assert.equal(forwardedCharacterHref("c 1", query("")), "/campaigns/c%201?view=character");
  const route = read("src/app/campaigns/[campaignId]/character/page.tsx");
  assert.match(route, /router\.replace\(to\)/);
  assert.doesNotMatch(route, /CharacterBuilder|CharacterScreen/, "the old route draws a builder of its own again");
});

await test("every door into the builder opens the view in place", () => {
  const doors = {
    "src/app/campaigns/[campaignId]/LobbyActions.tsx": 4,
    "src/app/campaigns/[campaignId]/HeroRoutes.tsx": 1,
  };
  for (const [file, count] of Object.entries(doors)) {
    const source = read(file);
    assert.doesNotMatch(source, /\/character[?`"]/, `${file} links to the builder's old route, which leaves the page and hangs up the call`);
    assert.equal((source.match(/<CharacterViewLink /g) ?? []).length, count, `${file}'s doors`);
  }
  const link = read("src/app/campaigns/[campaignId]/CharacterViewLink.tsx");
  assert.match(link, /pushView\(href\)/, "a door changes the view without a navigation");
  const use = read("src/app/characters/[characterId]/UseInCampaignDialog.tsx");
  assert.match(use, /characterViewHref\(campaign\.id, \{ mode: "replace" \}\)/);
});

await test("the campaign page holds the call; the panels only draw it", () => {
  const page = read("src/app/campaigns/[campaignId]/page.tsx");
  const provider = page.indexOf("<VoiceCallProvider");
  assert.ok(provider >= 0, "the campaign page holds the call");
  for (const screen of ["<CharacterScreen", "<Lobby state", "<SessionView"]) {
    assert.ok(page.indexOf(screen) >= 0 && page.indexOf(screen) < page.lastIndexOf("</VoiceCallProvider>"), `${screen} is under the call`);
  }
  // Only the provider opens a call: a panel that opened its own would hang up
  // whenever its screen went away.
  for (const file of ["VoicePanel.tsx", "VoiceDock.tsx", "Lobby.tsx", "SessionView.tsx", "SessionHeader.tsx", "CharacterScreen.tsx"]) {
    assert.doesNotMatch(read(`src/app/campaigns/[campaignId]/${file}`), /useVoiceRoom\(/, `${file} opens a call of its own`);
  }
  assert.match(read("src/app/campaigns/[campaignId]/VoiceCall.tsx"), /useVoiceRoom\(/);
  // The builder carries the call's button.
  assert.match(read("src/app/campaigns/[campaignId]/CharacterScreen.tsx"), /<VoiceDock \/>/);
});

finish();
