// The picker suggests only what the table can actually use. Its output
// goes through the same 120-character field for narration and the cast.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
const { GENRES } = await import("../src/lib/schemas/game-settings-options.ts");
const { TTS_VOICES, kokoroLanguage } = await import("../src/lib/tts-voices.ts");
const { initialMix, mixId, mixLabel, readMix, mixerChoices, recommendations, readFavourites } = await import("../src/lib/voice-mixer-logic.ts");
const list = { provider: "kokoro", defaultVoice: "af_heart", voices: TTS_VOICES };
const full = { ...list, voices: [...list.voices, ...["am_onyx", "af_river", "bf_lily", "bf_alice"].map((id) => ({ id, label: id }))] };
const formula = "af_nicole(60)+am_onyx(40)";
const horror = recommendations(full, "horror", "english");
assert.equal(horror.female, "af_nicole");
assert.equal(horror.male, "am_onyx");
assert.equal(mixId(horror.mix), formula);
assert.equal(mixLabel(horror.mix), "Nicole 60% · Onyx 40%");
assert.equal(mixId(recommendations(list, "horror", "english").mix), "af_nicole(60)+bm_george(40)");
for (const genre of GENRES) {
  for (const host of [list, full]) {
    const { female, male, mix } = recommendations(host, genre, "english");
    assert.match(female, /^[ab]f_/);
    assert.match(male, /^[ab]m_/);
    for (const id of [female, male, mix.first, mix.second]) {
      assert.ok(host.voices.some((v) => v.id === id), genre + " recommends a voice the server lacks");
    }
    assert.deepEqual(readMix(mixId(mix)), mix);
    assert.equal(recommendations(host, genre, "italian"), null);
  }
}
for (const provider of ["off", "openai"]) {
  assert.equal(recommendations({ ...full, provider }, "horror", "english"), null);
  assert.deepEqual(mixerChoices({ ...full, provider }), []);
}
const english = mixerChoices(full, "english");
assert.ok(english.every(({ id }) => kokoroLanguage(id) === "english"));
assert.deepEqual(mixerChoices(list, "french"), []);
assert.deepEqual(mixerChoices({ ...full, voices: [full.voices[0], full.voices[0]] }), []);
assert.equal(recommendations(full, "future_genre", "english"), null);
const partial = { ...full, voices: full.voices.filter((v) => v.id === "af_nicole") };
assert.deepEqual(recommendations(partial, "horror", "english"), { female: "af_nicole", male: "", mix: null });
assert.deepEqual(mixerChoices(list, "spanish").map((v) => v.id), ["ef_dora", "em_alex"]);
assert.equal(initialMix([], ""), null);
assert.equal(initialMix(english, "af_heart", horror.mix), horror.mix);
assert.equal(mixId(initialMix(english, "af_heart(1)+am_puck(99)", horror.mix)), "af_heart(1)+am_puck(99)");
const workshop = initialMix(mixerChoices(list), "if_sara");
assert.equal(workshop.second, "im_nicola");
assert.equal(mixId(workshop), "if_sara(50)+im_nicola(50)");
for (const custom of ["alloy", "af_nicole(3)+am_onyx(2)", "af_nicole(60)+am_onyx(41)", "af_heart(50)+af_heart(50)", "af_heart(50)+im_nicola(50)", formula + "+am_puck(1)"]) {
  assert.equal(readMix(custom), null);
}
const saved = { name: "Whisper", voice: formula };
assert.deepEqual(readFavourites(JSON.stringify([saved, null, {}, { name: "", voice: formula }, { name: "x", voice: "junk" }])), [saved]);
assert.deepEqual(readFavourites("{"), []);
console.log("Voice mixer and recommendations passed for all genres.");
