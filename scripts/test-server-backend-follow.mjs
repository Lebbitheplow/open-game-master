// Campaigns follow the server's text and picture servers when the admin
// changes them (issue 1605, src/lib/server-backend-follow.ts). A campaign
// copies the server's settings when it is made, and nothing moved the copy:
// after a change of provider every existing campaign called the old address
// with no key, or sent the new provider the old one's model name. Real admin
// route, real model client, throwaway database; fetch is a stand-in.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-backend-follow-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
// A developer's own shell must not decide these answers.
for (const name of [
  "DEFAULT_TEXT_PROVIDER",
  "OPENAI_COMPAT_BASE_URL",
  "OPENAI_COMPAT_MODEL",
  "OPENAI_COMPAT_API_KEY",
  "OPENROUTER_API_KEY",
  "OPENROUTER_MODEL",
  "LOCAL_TEXT_MODEL",
  "UTILITY_TEXT_PROVIDER",
  "UTILITY_TEXT_MODEL",
  "UTILITY_TEXT_BASE_URL",
  "UTILITY_TEXT_API_KEY",
  "DEFAULT_IMAGE_BACKEND",
  "ODM_DEVICE_WORLD",
]) {
  delete process.env[name];
}
process.chdir(dir);

register("./lib/register-routes.mjs", import.meta.url);

const { createUser } = await import("../src/lib/db/users.ts");
const { mintSession } = await import("../src/lib/auth.ts");
const { createCampaign, getCampaignById, storedStorySettings, updateStorySettings } = await import("../src/lib/db/campaigns.ts");
const { cloneCampaign } = await import("../src/lib/db/campaign-clone.ts");
const { closeDatabaseForRestore, getDatabase } = await import("../src/lib/db/core.ts");
const { saveGlobalConfig } = await import("../src/lib/db/app-settings.ts");
const { requestCustomMessage } = await import("../src/lib/model-client.ts");
const { helperCost } = await import("../src/lib/dm/model.ts");
const { followServerBackends } = await import("../src/lib/server-backend-follow.ts");
const settingsRoute = await import("../src/app/api/admin/settings/route.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const admin = createUser("admin", "x", { isAdmin: true });
const player = createUser("player", "x");
globalThis.__odmTestToken = mintSession(admin.id).token;
const table = (user, title = "T") =>
  createCampaign(user.id, { title, description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" }).id;
const saveAdmin = async (body) => {
  const response = await settingsRoute.PATCH(
    new Request("http://t/api/admin/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  );
  assert.equal(response.status, 200);
};
const story = (id) => getCampaignById(id).settings;

// Where a turn, an Ask or a Suggest at this table really goes.
const realFetch = globalThis.fetch;
async function calls(id) {
  const settings = story(id);
  let sent = null;
  globalThis.fetch = async (url, init) => {
    sent = { url: String(url), model: JSON.parse(init?.body ?? "{}").model, key: init?.headers?.Authorization ?? "" };
    return Response.json({ choices: [{ message: { role: "assistant", content: "fine" } }] });
  };
  try {
    await requestCustomMessage(settings.customBaseUrl, settings.customModel, settings.customApiKey, [{ role: "user", content: "hi" }]);
  } finally {
    globalThis.fetch = realFetch;
  }
  return sent;
}

const OLD = { provider: "custom", customBaseUrl: "https://old.test/v1", customModel: "old-model", customApiKey: "sk-old" };
const NEW = { provider: "custom", customBaseUrl: "https://new.test/v1", customModel: "new-model", customApiKey: "sk-new" };
const ON_NEW = { url: "https://new.test/v1/chat/completions", model: "new-model", key: "Bearer sk-new" };
const reset = async (text = OLD) => {
  getDatabase().prepare("DELETE FROM campaigns").run();
  getDatabase().prepare("DELETE FROM app_settings WHERE key = 'campaigns_follow_backend'").run();
  saveGlobalConfig({ text: { localTextModel: "", utilityProvider: "", utilityModel: "", utilityBaseUrl: "", utilityApiKey: "", ...text } });
  followServerBackends();
};

try {
  await test("a new provider reaches every campaign that was on the server's, the admin's and the players'", async () => {
    await reset();
    const ids = [table(admin), table(player)];
    const cleared = table(admin);
    updateStorySettings(cleared, { customBaseUrl: "", customModel: "" });
    updateStorySettings(cleared, { proseSize: "large" });
    const dated = getCampaignById(ids[0]).updatedAt;
    await saveAdmin({ text: NEW });
    for (const id of [...ids, cleared]) {
      assert.deepEqual(await calls(id), ON_NEW);
    }
    assert.equal(getCampaignById(ids[0]).updatedAt, dated, "the campaign did not jump up its players' lists");
    // And the change after that one.
    await saveAdmin({ text: { ...NEW, customBaseUrl: "https://third.test/v1", customModel: "third" } });
    for (const id of [...ids, cleared]) {
      assert.equal((await calls(id)).url, "https://third.test/v1/chat/completions");
      assert.equal((await calls(id)).model, "third");
    }
  });

  await test("an address the admin typed for a campaign keeps its model and key", async () => {
    await reset();
    const own = table(admin);
    updateStorySettings(own, { customBaseUrl: "http://10.0.0.5:8080/v1", customModel: "mine", customApiKey: "sk-mine" });
    await saveAdmin({ text: NEW });
    assert.deepEqual(await calls(own), { url: "http://10.0.0.5:8080/v1/chat/completions", model: "mine", key: "Bearer sk-mine" });
  });

  await test("a model picked on the server stays while the server does, and goes with it", async () => {
    await reset();
    const picked = table(player);
    updateStorySettings(picked, { customModel: "picked" });
    const copied = table(player);
    await saveAdmin({ text: { customModel: "old-model-2" } });
    assert.equal((await calls(picked)).model, "picked");
    assert.equal((await calls(copied)).model, "old-model-2");
    await saveAdmin({ text: NEW });
    assert.deepEqual(await calls(picked), ON_NEW, "the old server's model name was sent to the new one");
  });

  await test("a key typed for the old address is not sent to the new one", async () => {
    await reset();
    const keyed = table(admin);
    updateStorySettings(keyed, { customApiKey: "sk-table" });
    await saveAdmin({ text: NEW });
    assert.deepEqual(await calls(keyed), ON_NEW);
  });

  await test("a server that changed provider before this rule heals its players' campaigns at the next start", async () => {
    await reset();
    const stuck = table(player);
    const repicked = table(player);
    getDatabase().prepare("DELETE FROM app_settings WHERE key = 'campaigns_follow_backend'").run();
    saveGlobalConfig({ text: NEW });
    updateStorySettings(repicked, { customModel: "new-model-pro" });
    assert.equal((await calls(stuck)).model, "old-model", "the fault as reported");
    followServerBackends();
    assert.deepEqual(await calls(stuck), ON_NEW);
    assert.equal((await calls(repicked)).model, "new-model-pro", "a model picked since the change is the lead's choice");
    assert.deepEqual(followServerBackends(), [], "nothing left to move");
  });

  await test("a server set up in the environment moves its campaigns at the next start", async () => {
    await reset({ provider: "", customBaseUrl: "", customModel: "", customApiKey: "" });
    process.env.OPENAI_COMPAT_BASE_URL = "https://old.test/v1";
    process.env.OPENAI_COMPAT_MODEL = "old-model";
    try {
      followServerBackends();
      const id = table(admin);
      process.env.OPENAI_COMPAT_BASE_URL = "https://new.test/v1";
      process.env.OPENAI_COMPAT_MODEL = "new-model";
      process.env.OPENAI_COMPAT_API_KEY = "sk-new";
      closeDatabaseForRestore();
      followServerBackends();
      assert.deepEqual(await calls(id), ON_NEW);
    } finally {
      for (const name of ["OPENAI_COMPAT_BASE_URL", "OPENAI_COMPAT_MODEL", "OPENAI_COMPAT_API_KEY"]) delete process.env[name];
    }
  });

  await test("Ollama to another server and back, and a new Ollama model", async () => {
    await reset({ ...OLD, provider: "local", localTextModel: "a:1b" });
    const id = table(player);
    const tagged = table(player);
    updateStorySettings(tagged, { localTextModel: "own:2b" });
    await saveAdmin({ text: { localTextModel: "b:1b" } });
    assert.equal(story(id).localTextModel, "b:1b");
    assert.equal(story(tagged).localTextModel, "own:2b");
    await saveAdmin({ text: NEW });
    assert.equal(story(id).textProvider, "custom");
    assert.deepEqual(await calls(id), ON_NEW);
    await saveAdmin({ text: { provider: "local" } });
    assert.equal(story(id).textProvider, "local");
  });

  await test("the agent program and 'no AI' move nobody, and the next real server still finds its campaigns", async () => {
    await reset();
    const id = table(admin);
    await saveAdmin({ text: { provider: "harness" } });
    assert.equal(story(id).textProvider, "custom");
    await saveAdmin({ text: { provider: "none", customBaseUrl: "", customModel: "" } });
    assert.equal(storedStorySettings(id).customBaseUrl, "https://old.test/v1");
    await saveAdmin({ text: NEW });
    assert.deepEqual(await calls(id), ON_NEW);
  });

  await test("a copied helper follows; one switched off stays off; one of the campaign's own stays", async () => {
    await reset({ ...OLD, utilityModel: "old-helper" });
    const copied = table(player);
    const off = table(player);
    updateStorySettings(off, { utilityModel: "" });
    const own = table(admin);
    updateStorySettings(own, { utilityModel: "mine", utilityBaseUrl: "http://10.0.0.5:8081/v1" });
    await saveAdmin({ text: { ...NEW, utilityModel: "new-helper" } });
    assert.equal(story(copied).utilityModel, "new-helper");
    assert.equal(story(off).utilityModel, "");
    assert.equal(story(own).utilityModel, "mine");
  });

  // The setup most servers start from: Ollama, and no address named.
  await test("from Ollama alone to a provider, the admin's own campaigns arrive there too", async () => {
    await reset({ provider: "local", localTextModel: "a:1b", customBaseUrl: "", customModel: "", customApiKey: "" });
    const ids = [table(admin), table(player)];
    await saveAdmin({ text: NEW });
    for (const id of ids) {
      assert.equal(story(id).textProvider, "custom");
      assert.deepEqual(await calls(id), ON_NEW);
    }
  });

  await test("a campaign on an address of its own is not moved to Ollama, nor its helper changed", async () => {
    await reset({ ...OLD, utilityModel: "old-helper" });
    const own = table(admin);
    updateStorySettings(own, { customBaseUrl: "http://10.0.0.5:8080/v1", customModel: "mine", customApiKey: "sk-mine" });
    const before = storedStorySettings(own);
    await saveAdmin({ text: { provider: "local", localTextModel: "a:1b", utilityModel: "new-helper" } });
    const after = storedStorySettings(own);
    for (const field of ["textProvider", "customBaseUrl", "customModel", "customApiKey", "utilityProvider", "utilityModel"]) {
      assert.equal(after[field], before[field], field);
    }
  });

  await test("Ollama, then the agent program, then a provider: the campaigns left on Ollama still move", async () => {
    await reset({ provider: "local", localTextModel: "a:1b", customBaseUrl: "", customModel: "", customApiKey: "" });
    const id = table(player);
    await saveAdmin({ text: { provider: "harness" } });
    assert.equal(story(id).textProvider, "local");
    await saveAdmin({ text: NEW });
    assert.equal(story(id).textProvider, "custom");
    assert.deepEqual(await calls(id), ON_NEW);
  });

  await test("correcting how the address is spelled moves nobody and drops no model or key", async () => {
    await reset({ ...OLD, customBaseUrl: "https://old.test" });
    const picked = table(player);
    updateStorySettings(picked, { customModel: "picked" });
    const keyed = table(admin);
    updateStorySettings(keyed, { customApiKey: "sk-table" });
    await saveAdmin({ text: { customBaseUrl: "https://old.test/v1/" } });
    assert.equal((await calls(picked)).model, "picked");
    assert.equal((await calls(keyed)).key, "Bearer sk-table");
  });

  await test("a key left from an address that was cleared never goes to the server's, cleared now or before the upgrade", async () => {
    await reset();
    const now = table(admin);
    updateStorySettings(now, { customBaseUrl: "http://10.0.0.5:8080/v1", customModel: "", customApiKey: "sk-mine" });
    updateStorySettings(now, { customBaseUrl: "" });
    assert.equal((await calls(now)).key, "Bearer sk-old");
    // 0.50.0 saved the blank beside the old key and model, and refused every call.
    const before = table(admin);
    const row = { ...storedStorySettings(before), customBaseUrl: "", customModel: "gone", customApiKey: "sk-mine" };
    getDatabase().prepare("UPDATE campaigns SET settings_json = ? WHERE id = ?").run(JSON.stringify(row), before);
    getDatabase().prepare("DELETE FROM app_settings WHERE key = 'campaigns_follow_backend'").run();
    followServerBackends();
    assert.deepEqual(await calls(before), { url: "https://old.test/v1/chat/completions", model: "old-model", key: "Bearer sk-old" });
    // A key typed for the server's own address after that is meant for it.
    updateStorySettings(before, { customApiKey: "sk-table" });
    followServerBackends();
    assert.equal((await calls(before)).key, "Bearer sk-table");
  });

  // The panel saves one field at a time, and this is what it tells an admin to
  // do with a campaign left on an old address.
  await test("clearing the Base URL alone puts a campaign on the server's, model and helper with it", async () => {
    await reset({ ...NEW, utilityModel: "new-helper" });
    const left = table(admin);
    updateStorySettings(left, { customBaseUrl: "https://old.test/v1", customModel: "old-model", customApiKey: "sk-mine", utilityModel: "old-helper" });
    updateStorySettings(left, { customBaseUrl: "" });
    assert.deepEqual(await calls(left), ON_NEW);
    assert.equal(story(left).utilityModel, "new-helper", "the helper was on that address too");
    // Said in the same save, or picked on the server's own address, it stands.
    const said = table(admin);
    updateStorySettings(said, { customBaseUrl: "https://old.test/v1" });
    updateStorySettings(said, { customBaseUrl: "", customModel: "new-model-pro" });
    assert.equal((await calls(said)).model, "new-model-pro");
    const picked = table(admin);
    updateStorySettings(picked, { customModel: "new-model-pro" });
    updateStorySettings(picked, { customBaseUrl: "" });
    assert.equal((await calls(picked)).model, "new-model-pro");
    // A helper on an address of its own has nothing to do with it.
    const beside = table(admin);
    updateStorySettings(beside, { customBaseUrl: "https://old.test/v1", utilityModel: "mine", utilityBaseUrl: "http://10.0.0.6/v1" });
    updateStorySettings(beside, { customBaseUrl: "" });
    assert.equal(story(beside).utilityModel, "mine");
  });

  await test("the first start after an upgrade leaves campaigns that work as they are", async () => {
    await reset({ ...OLD, utilityModel: "old-helper" });
    const ids = [table(admin), table(player), table(player), table(admin), table(admin), table(player)];
    updateStorySettings(ids[2], { customModel: "picked", utilityModel: "own-helper" });
    updateStorySettings(ids[3], { customBaseUrl: "http://10.0.0.5:8080/v1", customModel: "mine", customApiKey: "sk-mine", utilityBaseUrl: "http://10.0.0.6/v1", utilityApiKey: "sk-h" });
    updateStorySettings(ids[4], { customApiKey: "sk-table" });
    updateStorySettings(ids[5], { textProvider: "local", localTextModel: "own:2b" });
    getDatabase().prepare("DELETE FROM app_settings WHERE key = 'campaigns_follow_backend'").run();
    const before = ids.map((id) => storedStorySettings(id));
    assert.deepEqual(followServerBackends(), []);
    assert.deepEqual(ids.map((id) => storedStorySettings(id)), before);
  });

  await test("a helper picked on the server's helper address goes with it, and its key does not", async () => {
    await reset({ ...OLD, utilityModel: "old-helper", utilityBaseUrl: "https://helper.test/v1" });
    const ids = [table(admin), table(player)];
    updateStorySettings(ids[0], { utilityModel: "picked", utilityApiKey: "sk-h" });
    updateStorySettings(ids[1], { utilityModel: "picked" });
    const ownStory = table(player);
    await saveAdmin({ text: NEW });
    assert.equal(story(ids[1]).utilityModel, "picked", "the helper's server did not move");
    await saveAdmin({ text: { customModel: "new-model-2" } });
    assert.equal(story(ids[1]).utilityModel, "picked", "nor did it on the save after");
    await saveAdmin({ text: { utilityModel: "new-helper", utilityBaseUrl: "" } });
    for (const id of [...ids, ownStory]) {
      const { utilityModel, utilityBaseUrl, utilityApiKey } = story(id);
      assert.deepEqual([utilityModel, utilityBaseUrl, utilityApiKey], ["new-helper", "", ""]);
    }
  });

  await test("the picture server and its checkpoint follow the same way", async () => {
    await reset({ provider: "none", customBaseUrl: "", customModel: "" });
    saveGlobalConfig({ images: { comfyUrl: "http://10.0.0.8:8188", comfyCheckpoint: "a.safetensors" } });
    followServerBackends();
    const id = table(admin);
    const own = table(admin);
    updateStorySettings(own, { comfyUrl: "http://10.0.0.5:8188", comfyCheckpoint: "own.safetensors" });
    await saveAdmin({ images: { comfyUrl: "http://10.0.0.9:8188", comfyCheckpoint: "b.safetensors" } });
    assert.deepEqual([story(id).comfyUrl, story(id).comfyCheckpoint], ["http://10.0.0.9:8188", "b.safetensors"]);
    assert.deepEqual([story(own).comfyUrl, story(own).comfyCheckpoint], ["http://10.0.0.5:8188", "own.safetensors"]);
  });

  await test("a blank campaign stays blank when saved or copied, and still has its helpers", async () => {
    await reset();
    saveGlobalConfig({ images: { comfyCheckpoint: "a.safetensors" } });
    const id = table(admin, "Blank");
    updateStorySettings(id, { customBaseUrl: "", customModel: "", comfyCheckpoint: "" });
    updateStorySettings(id, { popScares: true });
    const copy = cloneCampaign(admin.id, id);
    assert.ok(copy.campaign, JSON.stringify(copy));
    for (const each of [id, copy.campaign.id]) {
      const stored = storedStorySettings(each);
      assert.deepEqual([stored.customBaseUrl, stored.customModel, stored.comfyCheckpoint], ["", "", ""]);
      assert.equal(story(each).customBaseUrl, "https://old.test/v1");
      assert.equal(story(each).comfyCheckpoint, "a.safetensors");
    }
    assert.equal(helperCost(id, story(id)), "paid", "a blank model is the server's, so there is a storyteller to help");
  });

  console.log(`server backend follow: ${passed} tests passed`);
} finally {
  globalThis.fetch = realFetch;
  closeDatabaseForRestore();
  process.chdir(os.tmpdir());
  removeTempDir(dir);
}
