// A lore passage written in a language (issue #1609), held to the table:
//
//   - ":::language Elvish" ... ":::" opens to the players whose hero reads
//     Elvish. The rest are sent what it is written in and never the words, on
//     every road the lore takes to them.
//   - A fence left open hides to the end of the page, a secret too.
//   - Comprehend Languages opens it while it lasts; Tongues is for speech.
//   - The GM is told the words, who may read them, and nothing at all on a
//     page with no such passage.
//   - A language renamed keeps its passages.
import assert from "node:assert/strict";
import { call } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { castOnOwnTurn, wizard } from "./lib/enforce-spells.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-sealed-writing");
const { fencedLanguages, fenceSelection, labelFences, languageFence, loreParts, renameFencedLanguage } = await import("../src/lib/dm/lore-fences-logic.ts");
const { markFences, renderLoreForPrompt, sealedFence, stripSecretBlocks } = await import("../src/lib/dm/world-lore-logic.ts");
const { followsLanguage, readingKey, readsLanguage } = await import("../src/lib/language/understands-logic.ts");
const { getLoreEntry, insertLoreEntry } = await import("../src/lib/db/lore.ts");
const { handleShowHandout } = await import("../src/lib/dm/binder-tools.ts");
const { handleSearchLore } = await import("../src/lib/dm/lore-search.ts");
const { subscribe } = await import("../src/lib/events.ts");
const { loreItems } = await import("../src/lib/export/export-sections-logic.ts");
const { handoutCard } = await import("../src/lib/share/specs-logic.ts");
const { loreHandout } = await import("../src/lib/book/card-logic.ts");
const { lorePictureText } = await import("../src/lib/lore-picture-logic.ts");
const { versionSummary } = await import("../src/lib/workshop/version-summary.ts");
const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const { setCodexMark } = await import("../src/lib/db/codex.ts");
const { readCodexEntry } = await import("../src/lib/codex/codex.ts");
const { updateHomebrewCarried } = await import("../src/lib/db/homebrew-rename.ts");
const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
const { writeShelfArrivals } = await import("../src/lib/db/workshop-bundle-shelf.ts");

const WORDS = "Speak the name of the moon.";
const PAGE = `A door of grey stone.\n\n${languageFence("Elvish", `${WORDS}\n\nThen wait.\n:::secret\nIt is a trap.\n:::`)}\n\nMoss covers the rest.`;
const t = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]);

const world = castOnOwnTurn(await openWorld());
const lead = world.addHero({ name: "Lead", class: "fighter" });
const speaks = (languages) => ({ saves: [], skills: [], expertise: [], languages, tools: [], armor: [], weapons: [] });
const reader = world.addHero({ name: "Ilse", class: "rogue", proficiencies: speaks(["Common", "Elvish"]) });
const mage = world.addHero({ name: "Oke", ...wizard(5, { proficiencies: speaks(["Common"]), spellcasting: { prepared: ["Comprehend Languages", "Tongues"] } }) });
const loreRoute = await world.route("campaigns/[campaignId]/lore");
const door = insertLoreEntry({ campaignId: world.campaignId, category: "geography", title: "The Moon Door", body: PAGE, tags: [], visibility: "party" });

async function reads(userId, query = "") {
  world.signIn({ id: userId });
  const out = await call(loreRoute, "GET", undefined, { campaignId: world.campaignId }, `http://test/${query}`);
  assert.equal(out.status, 200, JSON.stringify(out.json));
  return out.json.entries.find((entry) => entry.id === door.id).body;
}

await test("Fences are read with one inside another, and one left open runs to the end.", () => {
  assert.deepEqual(loreParts(PAGE).map((part) => part.kind), ["text", "language", "text"]);
  assert.deepEqual(loreParts("a\r\n:::secret\r\nb"), [{ kind: "text", text: "a" }, { kind: "secret", text: "b" }]);
  assert.equal(stripSecretBlocks("Open.\n:::secret\nThe miller lit it."), "Open.", "an unclosed secret reached a player");
  assert.equal(stripSecretBlocks("Open.\n:::language Elvish\nMoon."), "Open.");
  assert.deepEqual(fencedLanguages(`${PAGE}\n:::language Dwarvish\nx\n:::\n:::secret\n:::language Orc\ny\n:::\n:::`), ["Elvish", "Dwarvish"]);
  assert.deepEqual(loreParts("No fences here."), [{ kind: "text", text: "No fences here." }]);
});

await test("A player whose hero reads the language is sent the words; another is sent only what it is written in.", async () => {
  const open = await reads(reader.userId);
  assert.ok(open.includes(WORDS) && open.includes(":::language Elvish"));
  assert.ok(!open.includes("trap"), "a secret inside the passage went with it");
  const shut = await reads(mage.userId);
  assert.ok(shut.includes(sealedFence("Elvish")) && shut.includes("Moss covers the rest."));
  assert.ok(!shut.includes("moon") && !shut.includes("Then wait"));
  assert.equal(await reads(lead.userId), PAGE, "whoever steers the story reads all of it");
  const asPlayer = await reads(lead.userId, "?as=player");
  assert.ok(asPlayer.includes(sealedFence("Elvish")) && !asPlayer.includes("moon"));
});

await test("Comprehend Languages opens the page to its caster, and the page is read again.", async () => {
  const before = readingKey(world.sheets(), mage.userId);
  const cast = await world.invoke("cast_buff", { characterId: mage.id, spell: "Comprehend Languages" });
  assert.ok(!cast.error, JSON.stringify(cast));
  assert.deepEqual(world.sheet(mage.id).conditions, ["comprehend languages"]);
  assert.ok((await reads(mage.userId)).includes(WORDS));
  assert.notEqual(readingKey(world.sheets(), mage.userId), before);
  world.patch(mage.id, { conditions: [] });
  assert.ok(!(await reads(mage.userId)).includes(WORDS));
  assert.equal(readingKey(world.sheets(), mage.userId), before);
});

await test("Reading and hearing are told apart, as the rules do.", async () => {
  const cast = await world.invoke("cast_buff", { characterId: mage.id, spell: "Tongues", targetIds: [mage.id] });
  assert.ok(!cast.error, JSON.stringify(cast));
  const tongues = world.sheet(mage.id);
  assert.deepEqual(tongues.conditions, ["tongues"]);
  assert.equal(followsLanguage(tongues, "Elvish"), true);
  assert.equal(readsLanguage(tongues, "Elvish"), false);
  world.patch(mage.id, { conditions: [] });
  const keeper = { features: [{ name: "Eyes of the Rune Keeper" }] };
  assert.deepEqual([readsLanguage(keeper, "Elvish"), followsLanguage(keeper, "Elvish")], [true, false]);
  const monk = { features: [{ name: "Tongue of the Sun and Moon" }] };
  assert.deepEqual([readsLanguage(monk, "Elvish"), followsLanguage(monk, "Elvish")], [false, true]);
  const speaker = { proficiencies: { languages: ["elvish"] } };
  assert.deepEqual([readsLanguage(speaker, "Elvish"), followsLanguage(speaker, "Elvish"), readsLanguage(speaker, "Elvish Court")], [true, true, false]);
  assert.equal(readsLanguage({ proficiencies: { languages: [""] } }, ""), false, "an unnamed language is read by nobody");
});

await test("No other road to a player carries the words.", () => {
  const here = upsertCurrentLocation({ campaignId: world.campaignId, name: "The Moon Door" });
  setCodexMark(world.campaignId, "place", here.id, { shown: true });
  const codex = (userId) => readCodexEntry(world.campaign(), { userId, steersStory: false, storyteller: false }, "place", here.id).lore.find((entry) => entry.id === door.id).body;
  assert.ok(codex(reader.userId).includes(WORDS));
  assert.ok(codex(mage.userId).includes(sealedFence("Elvish")) && !codex(mage.userId).includes("moon"));
  const sealed = loreItems(t, [door], false)[0].body;
  assert.ok(!sealed.includes("moon"), sealed);
  const shut = loreItems(t, [door], false, { sealed: sealedFence })[0].body;
  assert.ok(shut.includes("[Written in Elvish]\n") && !shut.includes("moon") && !shut.includes(":::"), shut);
  const open = loreItems(t, [door], false, { reads: () => true })[0].body;
  assert.ok(open.includes(`[Written in Elvish] ${WORDS}`) && !open.includes("trap"), open);
  const gm = loreItems(t, [door], true)[0].body;
  assert.ok(gm.includes(WORDS) && gm.includes("[Secret] It is a trap."), gm);
  assert.ok(!gm.includes(":::"), gm);
  const card = handoutCard({ t, title: "Door", body: PAGE });
  assert.ok(card.body.includes("[Written in Elvish]") && !card.body.includes("moon"), card.body);
  const printed = loreHandout(door).card.body;
  assert.ok(printed.includes(sealedFence("Elvish")) && !printed.includes("moon"), printed);
  assert.ok(!lorePictureText(PAGE).includes("moon"));
  assert.equal(labelFences("Plain.", t), "Plain.");
  assert.ok(!versionSummary("lore", { body: ":::language Elvish\nMoon.\n:::" }).includes(":::"));
});

await test("A link inside a passage is counted among the mentions only for who reads it.", async () => {
  const { backlinksFor } = await import("../src/lib/dm/lore-backlinks.ts");
  const heir = insertLoreEntry({ campaignId: world.campaignId, category: "other", title: "The Heir", body: "A name.", tags: [], visibility: "party" });
  const add = (title, body) => insertLoreEntry({ campaignId: world.campaignId, category: "other", title, body, tags: [], visibility: "party" });
  add("A sealed letter", languageFence("Elvish", "Bring me [[The Heir]]."));
  add("A miller's tale", "A mill.\n:::secret\nIt hides [[The Heir]].\n:::");
  add("A song", "Of [[The Heir]].");
  const seen = (userId, steersStory = false) => backlinksFor(world.campaignId, heir.id, { userId, steersStory }).map((mention) => mention.name).sort();
  assert.deepEqual(seen(mage.userId), ["A song"]);
  assert.deepEqual(seen(reader.userId), ["A sealed letter", "A song"]);
  assert.deepEqual(seen(lead.userId, true), ["A miller's tale", "A sealed letter", "A song"]);
});

await test("A page put on the table reaches each seat as it reads it, and the GM is told who does.", () => {
  const events = [];
  const stop = subscribe(world.campaignId, (chunk) => events.push(String(chunk)));
  const shown = handleShowHandout(world.campaign(), { actor: "ai" }, JSON.stringify({ lore: "The Moon Door" }));
  assert.equal(shown.note, "Its Elvish is read only by Ilse; the others see only what it is written in.");
  const plain = insertLoreEntry({ campaignId: world.campaignId, category: "other", title: "Toll notice", body: "Two coppers.", tags: [], visibility: "party" });
  assert.deepEqual(Object.keys(handleShowHandout(world.campaign(), { actor: "ai" }, JSON.stringify({ lore: plain.title }))), ["ok", "shown", "handoutId"]);
  // The same entry shown from its WorldForge page goes by its id too.
  const world2 = handleShowHandout(world.campaign(), { actor: "human_dm" }, JSON.stringify({ world: `lore:${door.id}` }));
  assert.equal(world2.ok, true, JSON.stringify(world2));
  stop?.();
  const sent = events.filter((chunk) => chunk.includes("handout_shown"));
  assert.equal(sent.length, 3);
  assert.ok(sent.every((chunk) => !chunk.includes("moon")), "the event every browser receives carries the words");
  assert.ok(sent[2].includes(`"loreId":"${door.id}"`), sent[2]);
});

await test("The GM reads the words and that not everybody can, in one paragraph a search cannot cut.", async () => {
  assert.equal(
    markFences(PAGE),
    `A door of grey stone.\n\n(Written in Elvish, only for those who read it: ${WORDS}\nThen wait.\n(SECRET, the party does not know: It is a trap.))\n\nMoss covers the rest.`,
  );
  assert.ok(renderLoreForPrompt([door], []).includes("(Written in Elvish, only for those who read it:"));
  assert.equal(markFences("A mill."), "A mill.");
  const found = await handleSearchLore(world.campaignId, JSON.stringify({ query: "Then wait moon" }));
  const hit = found.results.find((result) => result.ref.includes("The Moon Door"));
  assert.match(hit.text, /Written in Elvish.*Then wait/s);
});

await test("A language renamed in the workshop, or landed under another name, keeps its passages.", () => {
  assert.equal(renameFencedLanguage("a\r\n:::language Reed\r\nb\r\n:::", () => "Attic"), "a\r\n:::language Attic\r\nb\r\n:::");
  assert.equal(renameFencedLanguage("Reed is a language.", () => "Attic"), null);
  const body = (name) => `Carved: ${name}\n${languageFence(name, "Toll.")}`;
  const made = createHomebrew(world.owner.id, { kind: "language", name: "Reedspeech", data: { desc: "", speakers: "", sound: "" } });
  const stone = insertLoreEntry({ campaignId: world.campaignId, category: "other", title: "Toll stone", body: body("Reedspeech"), tags: [], visibility: "party" });
  assert.ok(updateHomebrewCarried(world.owner.id, made.id, { name: "Marshspeech" }));
  assert.deepEqual(fencedLanguages(getLoreEntry(stone.id).body), ["Marshspeech"]);

  const importer = world.addUser("importer");
  createHomebrew(importer.id, { kind: "language", name: "Marshspeech", data: { desc: "Another one.", speakers: "", sound: "" } });
  const landing = writeShelfArrivals(importer.id, world.campaignId, {
    manifest: { name: "The Ferry" },
    homebrew: [{ kind: "language", name: "Marshspeech", data: { desc: "The river's.", speakers: "", sound: "" } }],
    monsters: [],
  });
  assert.deepEqual(landing.refused, []);
  assert.deepEqual(fencedLanguages(getLoreEntry(stone.id).body), ["Marshspeech [The Ferry]"]);
});

await test("The editor fences the words selected, on lines of their own, and leaves the caret inside.", () => {
  const body = "A door. Speak, friend. Moss.";
  const made = fenceSelection(body, 8, 22, "Elvish");
  assert.equal(made.text, "A door.\n\n:::language Elvish\nSpeak, friend.\n:::\n\nMoss.");
  assert.equal(made.text.slice(made.from, made.to), "Speak, friend.");
  const empty = fenceSelection("", 0, 0, "Elvish");
  assert.equal(empty.text, ":::language Elvish\n\n:::");
  assert.equal(empty.from, ":::language Elvish\n".length);
  assert.deepEqual(loreParts(empty.text), [{ kind: "language", language: "Elvish", text: "" }]);
});

world.close();
finish();
