// Audit F6: what a page remembers of its host, kept per host and forgettable.
// The narrator voice list was fetched once per page and never forgotten: a
// failed answer stored the shipped Kokoro list for good, the Admin speech
// settings could change the backend without the pickers hearing of it, and
// in the apps (one page, many hosts) host A's list and host A's capabilities
// were shown at host B.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

// The page's host, as src/lib/navigation.ts pageOrigin() reads it: the app's
// shell names the host it talks to.
const shell = { hostOrigin: "http://host-a.test", showServers() {} };
globalThis.window = { odmShell: shell, location: { origin: "http://app.local" } };

const { forgetTtsVoices, heldTtsVoices, loadTtsVoices, SHIPPED_VOICES } = await import("../src/lib/tts-voice-list.ts");
const { pageOrigin } = await import("../src/lib/navigation.ts");
assert.equal(pageOrigin(), "http://host-a.test", "the test's stand-in for the app's host is read");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const original = globalThis.fetch;
const asked = [];
// What each host's speech backend lists; a function answers as it likes.
const hosts = {
  "http://host-a.test": { voices: [{ id: "alloy", label: "Alloy" }], provider: "openai", defaultVoice: "alloy" },
  "http://host-b.test": { voices: [{ id: "bm_george", label: "George" }], provider: "kokoro", defaultVoice: "bm_george" },
};
globalThis.fetch = async (url) => {
  const host = shell.hostOrigin;
  asked.push(`${host}${url}`);
  const answer = hosts[host];
  if (typeof answer === "function") return answer(url);
  return Response.json(String(url).startsWith("/api/tts/voices") ? answer : {});
};

try {
  await test("the voice list is asked once per host and kept for that host", async () => {
    const a = await loadTtsVoices();
    assert.equal(a.provider, "openai");
    assert.deepEqual(await loadTtsVoices(), a);
    assert.equal(asked.length, 1, "a second picker on the same page does not ask again");
    assert.deepEqual(heldTtsVoices(), a);

    shell.hostOrigin = "http://host-b.test";
    assert.equal(heldTtsVoices(), null, "host A's list is not host B's");
    const b = await loadTtsVoices();
    assert.deepEqual(b.voices, [{ id: "bm_george", label: "George" }], "the app entered another host: its own list");
    assert.equal(asked.length, 2);
    shell.hostOrigin = "http://host-a.test";
    assert.deepEqual(await loadTtsVoices(), a);
    assert.equal(asked.length, 2, "back at host A its list is still held");
  });

  await test("a failed answer is not kept: the next picker asks again", async () => {
    shell.hostOrigin = "http://host-c.test";
    hosts["http://host-c.test"] = () => new Response("Bad gateway", { status: 502 });
    assert.deepEqual(await loadTtsVoices(), SHIPPED_VOICES, "until the server answers, the shipped list");
    assert.equal(heldTtsVoices(), null, "the shipped list was stored as this host's for good");
    hosts["http://host-c.test"] = () => {
      throw new TypeError("Failed to fetch");
    };
    assert.deepEqual(await loadTtsVoices(), SHIPPED_VOICES);
    assert.equal(heldTtsVoices(), null);
    hosts["http://host-c.test"] = { voices: [{ id: "nova", label: "Nova" }], provider: "openai", defaultVoice: "nova" };
    assert.equal((await loadTtsVoices()).defaultVoice, "nova", "the server's list once it answers");
  });

  await test("saving the Admin speech settings forgets the list", async () => {
    shell.hostOrigin = "http://host-a.test";
    const before = asked.length;
    hosts["http://host-a.test"] = { voices: [{ id: "af_heart", label: "Heart" }], provider: "kokoro", defaultVoice: "af_heart" };
    assert.equal((await loadTtsVoices()).provider, "openai", "held until forgotten");
    forgetTtsVoices();
    assert.equal((await loadTtsVoices()).provider, "kokoro");
    assert.equal(asked.length, before + 1);
    const panel = fs.readFileSync(new URL("../src/app/admin/AdminSettingsPanel.tsx", import.meta.url), "utf8");
    assert.match(panel, /forgetTtsVoices\(\)/, "the admin panel's save does not forget the voice list");
    const picker = fs.readFileSync(new URL("../src/components/VoicePicker.tsx", import.meta.url), "utf8");
    assert.doesNotMatch(picker, /^let cached/m, "the pickers keep a list of their own again");
  });

  await test("host A's capabilities are not host B's, even inside the 30 seconds", async () => {
    const caps = (model) => ({ story: { configured: true, reachable: true, model }, utility: { configured: true }, images: { configured: true, reachable: true, backend: "comfy" }, tts: { configured: true, reachable: true }, stt: { configured: false }, voice: { enabled: false, mode: "mesh" } });
    hosts["http://host-a.test"] = () => Response.json(caps("model-a"));
    hosts["http://host-b.test"] = () => Response.json(caps("model-b"));
    const { loadCapabilities } = await import("../src/lib/use-capabilities.ts");
    shell.hostOrigin = "http://host-a.test";
    assert.equal((await loadCapabilities()).story.model, "model-a");
    const before = asked.length;
    assert.equal((await loadCapabilities()).story.model, "model-a");
    assert.equal(asked.length, before, "the same host inside 30 seconds is not asked again");
    shell.hostOrigin = "http://host-b.test";
    assert.equal((await loadCapabilities()).story.model, "model-b", "the app entered host B and was shown host A's answer");
    // A host that cannot be asked yet is unknown, not the last host's answer.
    shell.hostOrigin = "http://host-d.test";
    hosts["http://host-d.test"] = () => new Response("Bad gateway", { status: 502 });
    assert.equal(await loadCapabilities(), null);
  });
} finally {
  globalThis.fetch = original;
}

console.log(`test-host-caches: ${passed} passed`);
