// The three-step campaign creator (docs/campaign-creator-guided-setup-plan.md):
// every table switch is drawn once, every named group lives on the step that
// owns it, the server's limits keep what the person wanted, and the payload
// that leaves is normalized exactly as before the regrouping.
import assert from "node:assert/strict";
import fs from "node:fs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-campaign-creator-flow");

const { DEFAULT_DRAFT } = await import("../src/app/create-campaign/draft.ts");
const { tableSheet } = await import("../src/app/create-campaign/table-sheet.ts");
const { GROUP_STEP } = await import("../src/app/create-campaign/groups.ts");
const { offersCampaignBackendProbe, withCapabilities } = await import("../src/app/create-campaign/capabilities.ts");
const { campaignPayload } = await import("../src/app/create-campaign/payload.ts");
const summaries = await import("../src/app/create-campaign/summaries.ts");
const { translate } = await import("../src/lib/messages-logic.ts");
// The summaries speak for the screen; the tests read them in English, the dictionary's source.
const en = (key, vars) => translate("en", key, vars);

const read = (file) => fs.readFileSync(new URL(`../src/app/create-campaign/${file}`, import.meta.url), "utf8");
const essentials = read("EssentialsStep.tsx");
const experience = read("ExperienceStep.tsx");
const narrator = read("NarratorFields.tsx");

const allGates = { solo: false, aiNarrates: true, storyKnownMissing: false, storyUnreachable: false, ttsAvailable: true, mapsAvailable: true };

// The keys={[...]} lists the steps hand to SheetRows.
function drawnKeys(source) {
  return [...source.matchAll(/keys=\{\[([^\]]*)\]\}/g)].flatMap((match) => [...match[1].matchAll(/"(\w+)"/g)].map((key) => key[1]));
}

await test("every switch of the old table sheet is drawn exactly once", () => {
  const every = tableSheet({ ...DEFAULT_DRAFT, ambienceEnabled: true, relationships: "on" }, allGates).flatMap((group) => group.rows.map((row) => row.key));
  assert.equal(every.length, 18, "the table sheet's row count changed; update this test with it");
  // Characters per player is drawn as its three answers side by side
  // (MultiCharacterField), not as a cycling switch.
  const drawn = [
    ...drawnKeys(essentials),
    ...drawnKeys(experience),
    ...drawnKeys(narrator),
    ...(experience.includes("<MultiCharacterField ") ? ["multiCharacter"] : []),
  ];
  for (const key of every) {
    assert.equal(drawn.filter((entry) => entry === key).length, 1, `${key} is drawn ${drawn.filter((entry) => entry === key).length} times`);
  }
  assert.equal(drawn.length, every.length, `a step draws a key the sheet does not have: ${drawn.filter((key) => !every.includes(key))}`);
});

await test("characters per player offers all three answers at once", () => {
  assert.match(experience, /\{ value: "off", label: t\("One each"\) \}/);
  assert.match(experience, /\{ value: "one_active", label: t\("Several, one at a time"\) \}/);
  assert.match(experience, /\{ value: "all_active", label: t\("Several, all at once"\) \}/);
  assert.doesNotMatch(experience, /three-way switch/);
});

await test("a rolled title is in the genre's words and never the one already there", async () => {
  const { rollCampaignTitle } = await import("../src/app/create-campaign/titles.ts");
  let n = 0;
  const steps = () => ((n += 0.137) % 1);
  const first = rollCampaignTitle("cyberpunk", "", steps);
  assert.ok(first.length > 4 && first.length <= 80, first);
  assert.notEqual(rollCampaignTitle("cyberpunk", first, steps), first);
  assert.ok(rollCampaignTitle("unknown-genre", "", steps).length > 4, "an unknown genre falls back to fantasy words");
});

await test("every named group sits on the step that owns it, once", () => {
  const groupsIn = (source) => [...source.matchAll(/groupProps\(groups, "(\w+)"\)/g)].map((match) => match[1]);
  const onEssentials = groupsIn(essentials);
  const onExperience = groupsIn(experience);
  for (const [id, step] of Object.entries(GROUP_STEP)) {
    const where = step === "essentials" ? onEssentials : onExperience;
    assert.equal(where.filter((entry) => entry === id).length, 1, `${id} is not drawn once on ${step}`);
  }
  assert.equal(onEssentials.length + onExperience.length, Object.keys(GROUP_STEP).length);
});

await test("the server's limits keep what the person wanted, and change nothing on a capable server", () => {
  const draft = { ...DEFAULT_DRAFT, dmMode: "steered", ttsEnabled: true };
  const missing = withCapabilities(draft, { story: { configured: false, reachable: false }, images: { configured: true }, tts: { configured: false } });
  assert.equal(missing.draft.dmMode, "human");
  assert.equal(missing.draft.ttsEnabled, false);
  assert.deepEqual(missing.wanted, { dmMode: "steered", ttsEnabled: true });
  const silent = withCapabilities(draft, { story: { configured: true, reachable: false }, images: { configured: false }, tts: { configured: true } });
  assert.equal(silent.draft.dmMode, "human");
  assert.equal(silent.draft.mapsEnabled, true, "maps wait for pictures instead of switching off");
  const capable = withCapabilities(draft, { story: { configured: true, reachable: true }, images: { configured: true }, tts: { configured: true } });
  assert.equal(capable.draft, draft);
  assert.deepEqual(capable.wanted, {});
});

await test("the first step offers the existing backend probe to admins only while the storyteller is not answering", () => {
  const withStory = (story) => ({ story, images: { configured: true }, tts: { configured: false } });
  const down = withStory({ configured: true, reachable: false, backendProbe: true });
  assert.equal(offersCampaignBackendProbe(true, down), true);
  assert.equal(offersCampaignBackendProbe(false, down), false, "only an admin may run the test");
  const healthy = withStory({ configured: true, reachable: true, backendProbe: true });
  assert.equal(offersCampaignBackendProbe(true, healthy), false, "a healthy server adds nothing to the creator");
  assert.equal(offersCampaignBackendProbe(false, healthy), false);
  assert.equal(offersCampaignBackendProbe(true, withStory({ configured: true, reachable: false, backendProbe: false })), false, "agents do not use the HTTP probe");
  assert.equal(offersCampaignBackendProbe(true, withStory({ configured: true, reachable: false })), false, "old hosts have not advertised the probe here");
  assert.equal(offersCampaignBackendProbe(true, null), false);
  const identity = read("IdentityFields.tsx");
  assert.match(identity, /<BackendProbe which="story" baseUrl="" model="" onResult=\{setStoryProbePassed\} \/>/);
  assert.match(identity, /storyUnreachable && \(aiNarrates \|\| showBackendProbe\) && !storyProbePassed/, "falling back to a human GM still shows the outage");
});

await test("the payload is normalized as it always was", () => {
  const draft = {
    ...DEFAULT_DRAFT,
    title: "  The Ashen Crown ",
    customGenreText: " grim ",
    relationships: "off",
    romance: "on",
    ambienceEnabled: false,
    ambienceAuto: true,
    maxPlayers: 6,
  };
  const ai = campaignPayload(draft, { solo: false, aiNarrates: true });
  assert.equal(ai.title, "The Ashen Crown");
  assert.equal(ai.maxPlayers, 6);
  assert.equal(ai.gameSettings.customGenreText, "grim");
  assert.equal(ai.gameSettings.romance, "off", "romance without bonds");
  assert.equal(ai.gameSettings.ambienceAuto, false, "scene-following without ambience");
  assert.deepEqual(ai.gameSettings.voice, draft.voiceChat);
  assert.ok(!("voiceChat" in ai.gameSettings) && !("houseRules" in ai) && !("loreDrafts" in ai) && !("contentImport" in ai));
  const human = campaignPayload({ ...draft, dmMode: "human" }, { solo: false, aiNarrates: false });
  for (const key of ["aiStorySetup", "narrationGuard", "worldSimulation"]) {
    assert.equal(human.gameSettings[key], false, key);
  }
  assert.equal(human.gameSettings.companions, "off");
  // Solo comes from the entry point: a multiplayer campaign for one is still
  // a multiplayer campaign, and the solo door is one player whatever the count.
  assert.equal(campaignPayload({ ...draft, maxPlayers: 1 }, { solo: false, aiNarrates: true }).maxPlayers, 1);
  assert.equal(campaignPayload({ ...draft, maxPlayers: 6 }, { solo: true, aiNarrates: true }).maxPlayers, 1);
});

// Audit F3: a safety line over 60 characters, or a 13th line. The creator
// drew normalizeSafety(draft.safety) and posted the raw draft, which the
// schema refuses, so Create failed with "Invalid campaign settings." naming
// no field; the lobby's settings failed the same way.
await test("a safety line over the limit leaves as the creator shows it, and the list field caps what it keeps", async () => {
  const { LINE_LENGTH_MAX, LINE_MAX, normalizeSafety, safetyListFromText } = await import("../src/lib/dm/safety-logic.ts");
  const { gameSettingsSchema } = await import("../src/lib/schemas/game-settings.ts");
  const long = "graphic descriptions of animals being hurt or killed on the page";
  assert.ok(long.length > LINE_LENGTH_MAX);
  const thirteen = Array.from({ length: LINE_MAX + 1 }, (_, index) => `line ${index + 1}`);

  // The list field: what is typed is kept as the server would keep it.
  assert.deepEqual(safetyListFromText(`spiders,  ${long} ,, spiders`), ["spiders", long.slice(0, LINE_LENGTH_MAX)]);
  assert.equal(safetyListFromText(thirteen.join(", ")).length, LINE_MAX);
  assert.deepEqual(safetyListFromText("  "), []);
  const fields = fs.readFileSync(new URL("../src/components/SafetyToneFields.tsx", import.meta.url), "utf8");
  assert.match(fields, /onBlur=\{\(\) => onChange\(safetyListFromText\(text\)\)\}/, "the list field keeps its own split instead of the shared one");

  // The creator: a draft that holds the raw text (a saved default, an older
  // draft) still posts what the review shows.
  const draft = { ...DEFAULT_DRAFT, safety: { ...DEFAULT_DRAFT.safety, lines: [long], veils: thirteen } };
  const sent = campaignPayload(draft, { solo: false, aiNarrates: true }).gameSettings.safety;
  assert.deepEqual(sent, normalizeSafety(draft.safety));
  assert.equal(sent.lines[0].length, LINE_LENGTH_MAX);
  assert.equal(sent.veils.length, LINE_MAX);
  assert.equal(gameSettingsSchema.partial().safeParse({ safety: sent }).success, true, "the schema takes what the creator sends");
  assert.equal(gameSettingsSchema.partial().safeParse({ safety: draft.safety }).success, false, "the raw draft is what the schema refused");

  // The lobby's patch sends the same shape.
  const groups = fs.readFileSync(new URL("../src/app/campaigns/[campaignId]/GameSettingsGroups.tsx", import.meta.url), "utf8");
  assert.match(groups, /onSafety=\{\(safety\) => patch\(\{ safety: normalizeSafety\(safety\) \}\)\}/);
  // And the hint says the limit, from the same two numbers.
  assert.match(read("SafetyFields.tsx"), /count: LINE_MAX, length: LINE_LENGTH_MAX/);
});

await test("the closed groups and the review say what is set, from the draft", () => {
  const draft = { ...DEFAULT_DRAFT };
  assert.match(summaries.narrationSummary(en, draft, allGates, "Heart"), /^Heart at 1\.00× · the narrator reads the characters$/);
  assert.match(summaries.narrationSummary(en, { ...draft, ttsAutoCast: true }, allGates, "Heart"), /each speaker gets a voice/);
  assert.match(summaries.narrationSummary(en, { ...draft, ttsEnabled: false }, allGates, "Heart"), /^Off/);
  assert.match(summaries.narrationSummary(en, draft, { ...allGates, ttsAvailable: false }, "Heart"), /no speech service/);
  assert.equal(summaries.safetySummary(en, draft), "Standard · X-card on · no lines or veils · by the book");
  assert.equal(
    summaries.safetySummary(en, { ...draft, safety: { ...draft.safety, lines: ["a", "b"], veils: ["c"] }, gm: { strictness: "harsh", tone: ["grim"] } }),
    "Standard · X-card on · 2 lines, 1 veil · harsh · grim",
  );
  assert.equal(summaries.customRules(en, draft), null);
  assert.equal(summaries.customRules(en, { ...draft, houseRules: "x", variantRules: { ...draft.variantRules, flanking: true } }), "1 variant rule · house rules");
  // A new table counts its ammunition, which is no rule of the table's own;
  // supplied quivers are.
  assert.equal(summaries.customRules(en, { ...draft, variantRules: { ...draft.variantRules, ammunition: false } }), "1 variant rule");
  assert.equal(summaries.variantSummary(en, draft), "1 on · standard rests");
  assert.equal(summaries.variantSummary(en, { ...draft, variantRules: { ...draft.variantRules, ammunition: false } }), "None on · standard rests");
  assert.equal(summaries.playersSummary(en, draft, { ...allGates, solo: true }), "one character each · changes apply at once");
  assert.equal(summaries.voiceChatSummary(en, { ...draft, voiceChat: { ...draft.voiceChat, enabled: false } }), "Off");
  assert.match(summaries.prepSummary(en, { ...draft, contentImport: { ...draft.contentImport, sourceId: "w", select: ["npcs"] } }, "Harbor Prep"), /prep from Harbor Prep/);
});

finish();
