// The sound library: the cue catalog's shape, and the rules for changing
// what the table is hearing.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { register } from "node:module";
import { withSearchTerms } from "./lib/ambience-search.mjs";
import { AMBIENCE_PROMPTS } from "./lib/ambience-prompts.mjs";

register("./lib/register-alias.mjs", import.meta.url);

const { AMBIENCE_CUES, BED_CUES, MUSIC_CUES, STING_CUES, bedUnderMusic, cueById, cueIds, cueOptions, sceneIds } =
  await import("../src/lib/ambience/catalog.ts");
const {
  EMPTY_AMBIENCE,
  SKY_BEDS,
  applyAuto,
  arrivalBed,
  combatGuess,
  describeAmbience,
  normalizeAmbience,
  sameAmbience,
  setCue,
  skyGuess,
  underSky,
} = await import("../src/lib/ambience/logic.ts");


let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

test("the pack schema stays off the sound catalog", () => {
  // Every workshop page loads it.
  const schema = readFileSync(new URL("../src/lib/worlds/types.ts", import.meta.url), "utf8");
  assert.doesNotMatch(schema, /from "@\/lib\/ambience\/catalog"/);
});

test("every cue is complete and uniquely named", () => {
  const ids = AMBIENCE_CUES.map((cue) => cue.id);
  assert.equal(new Set(ids).size, ids.length, "two cues share an id");
  assert.ok(BED_CUES.length >= 20, `only ${BED_CUES.length} beds`);
  assert.ok(MUSIC_CUES.length >= 8, `only ${MUSIC_CUES.length} music cues`);
  assert.ok(STING_CUES.length >= 8, `only ${STING_CUES.length} stings`);
  for (const cue of AMBIENCE_CUES) {
    assert.match(cue.id, /^[a-z][a-z_]*$/, `${cue.id} is not a usable tool enum value`);
    assert.ok(cue.label, `${cue.id} has no label`);
    assert.ok(cue.blurb, `${cue.id} has no blurb`);
    assert.ok(cue.gain > 0 && cue.gain <= 1, `${cue.id} has a nonsense gain`);
  }
});

test("the fetcher has archive queries and keywords for every cue", () => {
  for (const cue of AMBIENCE_CUES.map(withSearchTerms)) {
    assert.ok(cue.search.length > 0 && cue.search.every((term) => term.trim()), cue.id);
    assert.ok(cue.keywords.length > 0 && cue.keywords.every((term) => term.trim()), cue.id);
  }
});

test("archive searches keep the eldritch moan distinct from beast and dragon calls", () => {
  for (const [id, subject] of [
    ["roar", /eldritch|otherworldly|alien/i],
    ["beast_roar", /beast|animal/i],
    ["dragon_roar", /dragon/i],
  ]) {
    const { search, keywords } = withSearchTerms(cueById(id));
    assert.match(search[0], subject, id);
    assert.match(keywords.join(" "), subject, id);
  }
});

test("the old roar stays eldritch and the natural calls have distinct ids", () => {
  assert.match(cueById("roar").label, /eldritch/i);
  for (const id of ["beast_roar", "dragon_roar", "group_battle_cry", "evil_laugh"]) {
    assert.equal(cueById(id)?.layer, "sting");
  }
  assert.equal(underSky("harbour", "storm"), "storm");
  assert.equal(underSky("tavern_quiet", "storm"), "tavern_quiet");
});

test("the offline generator has a prompt for each room and mood, and no stings", () => {
  const loops = [...BED_CUES, ...MUSIC_CUES].map((cue) => cue.id);
  assert.deepEqual(Object.keys(AMBIENCE_PROMPTS).sort(), loops.sort());
  for (const id of loops) assert.ok(AMBIENCE_PROMPTS[id].trim(), id);
});

test("lookup respects the layer", () => {
  assert.equal(cueById("tavern")?.layer, "bed");
  assert.equal(cueById("battle")?.layer, "music");
  assert.equal(cueById("thunder")?.layer, "sting");
  assert.equal(cueById("no_such_cue"), null);
  assert.equal(cueById(""), null);
  assert.equal(cueIds("bed").length, BED_CUES.length);
  assert.deepEqual(
    cueOptions("music").map((option) => option.value),
    MUSIC_CUES.map((cue) => cue.id),
  );
});

test("a stored row that names nothing readable is silence", () => {
  assert.deepEqual(normalizeAmbience(null), EMPTY_AMBIENCE);
  assert.deepEqual(normalizeAmbience("tavern"), EMPTY_AMBIENCE);
  assert.deepEqual(normalizeAmbience({ bed: "gone_from_the_catalog" }), EMPTY_AMBIENCE);
  // A cue filed under the wrong layer is not a bed, whatever the row says.
  assert.equal(normalizeAmbience({ bed: "battle" }).bed, null);
  assert.equal(normalizeAmbience({ music: "tavern" }).music, null);
});

test("holding a silent layer is dropped on the way in", () => {
  // It would otherwise block every future inference for a layer that is not
  // even playing.
  const state = normalizeAmbience({ bed: null, music: "battle", held: ["bed", "music"] });
  assert.deepEqual(state.held, ["music"]);
});

test("naming a cue changes the layer and leaves the other alone", () => {
  const first = setCue(EMPTY_AMBIENCE, "bed", "tavern", { at: "t1" });
  assert.equal(first.changed, true);
  assert.equal(first.state.bed, "tavern");
  assert.equal(first.state.music, null);
  // The same cue again is not a change, so nothing is announced.
  const again = setCue(first.state, "bed", "tavern");
  assert.equal(again.changed, false);
  const silenced = setCue(first.state, "bed", null);
  assert.equal(silenced.changed, true);
  assert.equal(silenced.state.bed, null);
});

test("a guess never overwrites a held layer", () => {
  const held = setCue(EMPTY_AMBIENCE, "bed", "tavern", { hold: true }).state;
  assert.deepEqual(held.held, ["bed"]);
  const guessed = applyAuto(held, { bed: "cave" });
  assert.equal(guessed.changed, false);
  assert.equal(guessed.state.bed, "tavern");
  // A person naming another cue outright still gets their way.
  assert.equal(setCue(held, "bed", "cave").state.bed, "cave");
  // And naming one without hold releases the pin.
  assert.deepEqual(setCue(held, "bed", "cave").state.held, []);
});

test("a guess with no opinion about a layer leaves it alone", () => {
  const state = setCue(EMPTY_AMBIENCE, "music", "tension").state;
  // undefined is "no opinion"; null is "make it silent". They are not the
  // same, and confusing them would have combat music cut the room tone.
  assert.equal(applyAuto(state, { bed: "cave" }).state.music, "tension");
  assert.equal(applyAuto(state, { bed: "cave", music: null }).state.music, null);
});

test("silencing a layer never leaves it held", () => {
  const held = setCue(EMPTY_AMBIENCE, "music", "battle", { hold: true }).state;
  const off = setCue(held, "music", null, { hold: true });
  assert.equal(off.state.music, null);
  assert.deepEqual(off.state.held, []);
});

test("sameAmbience compares held sets, not their order", () => {
  const a = { bed: "cave", music: "battle", held: ["bed", "music"], updatedAt: "t1" };
  const b = { bed: "cave", music: "battle", held: ["music", "bed"], updatedAt: "t2" };
  assert.equal(sameAmbience(a, b), true);
  assert.equal(sameAmbience(a, { ...a, bed: "tavern" }), false);
  assert.equal(sameAmbience(a, { ...a, held: ["bed"] }), false);
});

test("the description reads like something a DM would say", () => {
  assert.equal(describeAmbience(EMPTY_AMBIENCE), "The room goes quiet.");
  assert.match(describeAmbience(setCue(EMPTY_AMBIENCE, "bed", "tavern").state), /tavern/);
  const both = applyAuto(EMPTY_AMBIENCE, { bed: "cave", music: "dread" }).state;
  assert.match(describeAmbience(both), /cave.*music/);
});

console.log(`ambience: ${passed} tests passed`);

// ---- the library on disk, the fetch gates, the pack and the player ----

const { carriesTune, nextTrackFile, parseManifest, parseTrackFile } = await import("../src/lib/ambience/library.ts");
const { buildPack, installPack, readPack } = await import("../src/lib/ambience/pack.ts");
const { AmbiencePlayer, CROSSFADE_MS, DUCK } = await import("../src/lib/ambience/player.ts");
const { acceptLicense, admit, durationOk, redistributable, relevant, spokenWord, verifiedRecording } = await import("./lib/ambience-gate.mjs");
const { packable } = await import("../src/lib/ambience/pack.ts");

test("a short edited clip must match its pin before it can bypass the download size check", () => {
  const url = "https://example.org/clip.opus";
  const pin = url + "#sha256=ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  assert.equal(verifiedRecording(url, Buffer.from("abc")), false);
  assert.equal(verifiedRecording(pin, Buffer.from("abc")), true);
  assert.throws(() => verifiedRecording(pin, Buffer.from("xyz")), /differs/);
});

test("a track file names its cue and its take", () => {
  assert.deepEqual(parseTrackFile("tavern.mp3"), { cueId: "tavern", variant: 1, extension: ".mp3" });
  assert.deepEqual(parseTrackFile("battle-3.ogg"), { cueId: "battle", variant: 3, extension: ".ogg" });
  assert.equal(parseTrackFile("manifest.json"), null);
  assert.equal(parseTrackFile("polka.mp3"), null, "a file for no cue belongs to nothing");
  assert.equal(parseTrackFile("../tavern.mp3"), null, "a path is not a track name");
  assert.equal(parseTrackFile("deep_forest-2.m4a").cueId, "deep_forest");
  assert.equal(parseTrackFile("scream_close.opus").cueId, "scream_close", "not a take of the scream");
});

// readLock tells a shipped file from an older one by its hash, so a pin's
// hash has to be its file's: a replaced recording needs its pin redone.
test("every shipped pin carries its file's hash", () => {
  const shipped = JSON.parse(readFileSync(new URL("../src/lib/ambience/sources.json", import.meta.url), "utf8"));
  for (const [file, pin] of Object.entries(shipped)) {
    const bytes = readFileSync(new URL(`../public/ambience/${file}`, import.meta.url));
    assert.equal(pin.sha256, createHash("sha256").update(bytes).digest("hex"), `${file}: pin hash`);
  }
});

// One recording can serve two cues that want different moments of it.
test("a pin can take a piece of its recording", async () => {
  const { cutArgs, cutOf, pieceKey } = await import("./lib/ambience-gate.mjs");
  const { default: shipped } = await import("../src/lib/ambience/sources.json", { with: { type: "json" } });
  const whole = shipped["scream.opus"];
  const piece = shipped["scream_close.opus"];
  assert.equal(piece.url, whole.url, "the close scream is cut from the scream's own recording");
  assert.equal(cutOf(whole), null);
  assert.deepEqual(cutOf(piece), { from: 0.8, seconds: 3.5 });
  assert.equal(pieceKey(whole), whole.url);
  assert.notEqual(pieceKey(piece), pieceKey(whole), "so the whole being here does not stop the piece being fetched");
  assert.match(piece.title, /\(excerpt\)$/, "and it is credited as part of the work");
  // A cut nobody could make is no cut, and the file is taken whole.
  assert.equal(cutOf({ url: "x", cut: { from: -1, seconds: 3 } }), null);
  assert.equal(cutOf({ url: "x", cut: { from: 0, seconds: 0 } }), null);
  const args = cutArgs({ from: 0.8, seconds: 3.5 });
  assert.deepEqual(args.seek, ["-ss", "0.8"]);
  assert.deepEqual(args.keep.slice(0, 2), ["-t", "3.5"]);
  assert.match(args.keep[3], /afade=t=out:st=2\.625:d=0\.875$/, "it fades out over its last quarter");
  assert.match(cutArgs({ from: 0, seconds: 60 }).keep[3], /afade=t=out:st=59:d=1$/, "a second at most");
  // The sting it was cut for is one the catalog has, and one that makes a
  // picture played with it a pop scare.
  assert.equal(cueById("scream_close")?.layer, "sting");
  assert.equal(cueById("scream_close")?.startle, true);
});

test("the next take takes the lowest free number", () => {
  assert.equal(nextTrackFile("tavern", ".mp3", []), "tavern.mp3");
  assert.equal(nextTrackFile("tavern", ".mp3", ["tavern.ogg"]), "tavern-2.mp3");
  assert.equal(nextTrackFile("tavern", ".mp3", ["tavern.ogg", "tavern-2.mp3", "tavern-4.mp3"]), "tavern-3.mp3");
  assert.equal(nextTrackFile("tavern", ".mp3", ["tavern-2.mp3"]), "tavern.mp3", "the plain name is free");
});

test("the manifest reads in both shapes and skips what is not on disk", () => {
  const onDisk = new Set(["tavern.mp3", "battle.mp3", "battle-2.mp3"]);
  const exists = (file) => onDisk.has(file);
  const old = parseManifest({ tracks: { tavern: { file: "tavern.mp3", title: "Old shape" } } }, exists);
  assert.equal(old.length, 1);
  assert.equal(old[0].url, "/ambience/tavern.mp3");
  assert.equal(old[0].title, "Old shape");
  const tracks = parseManifest(
    {
      tracks: {
        battle: [{ file: "battle.mp3" }, { file: "battle-2.mp3", title: "Second" }, { file: "battle-3.mp3" }],
        cave: [{ file: "cave.mp3" }],
        tavern: [{ file: "battle.mp3" }],
        polka: [{ file: "polka.mp3" }],
      },
    },
    exists,
  );
  assert.deepEqual(
    tracks.map((track) => [track.cueId, track.variant]),
    [["battle", 1], ["battle", 2]],
    "a missing file, a file named for another cue and an unknown cue are all left out",
  );
  assert.equal(tracks[1].title, "Second");
});

test("the gate refuses spoken word, the wrong length and the off-topic", () => {
  assert.ok(spokenWord("LibriVox - Beast in the cave lovecraft sc.ogg"));
  assert.ok(spokenWord("LL-Q1860 (eng)-Flame, not lame-sewer rat.wav"));
  assert.ok(spokenWord("Brussels Communes Audio Wikipedia - Forest.wav"));
  assert.ok(!spokenWord("Rain thunder steps.ogg"));
  assert.ok(relevant("cave ambience water drips", "Dripping cave.ogg"));
  assert.ok(!relevant("cave ambience water drips", "Lully; Minuet from the temple of peace.ogg"));
  assert.ok(durationOk("bed", 0), "an unknown length passes");
  assert.ok(durationOk("bed", 95));
  assert.ok(!durationOk("bed", 12));
  assert.ok(!durationOk("sting", 90), "ninety seconds of thunder is a storm, not a clap");
  assert.ok(durationOk("sting", 3));
  assert.ok(!durationOk("music", 30));
  const licensed = { title: "Cave drips.ogg", author: "x", license: "Public domain (CC0 or PD Mark)", seconds: 120 };
  assert.equal(admit(licensed, { layer: "bed", query: "cave ambience" }).ok, true);
  assert.equal(admit({ ...licensed, license: null }, { layer: "bed", query: "cave ambience" }).why, "licence");
  assert.equal(admit({ ...licensed, title: "Dark cave", categories: "Audio versions of Wikipedia articles" }, { layer: "bed", query: "cave ambience" }).why, "spoken word");
  assert.equal(
    admit({ ...licensed, title: "LibriVox - The cave.ogg" }, { layer: "bed", query: "cave ambience" }).why,
    "spoken word",
  );
  assert.match(admit({ ...licensed, seconds: 5 }, { layer: "bed", query: "cave ambience" }).why, /wrong length/);
});

test("the licence gate takes free licences and refuses the rest", () => {
  assert.ok(acceptLicense("CC0", ""));
  assert.ok(acceptLicense("", "https://creativecommons.org/publicdomain/mark/1.0/"));
  assert.match(acceptLicense("CC BY 4.0", ""), /^CC BY \(/, "attribution is fine: the app keeps the credit");
  assert.match(acceptLicense("CC-BY-SA 3.0", ""), /BY-SA/);
  assert.match(acceptLicense("OGA-BY 3.0", ""), /^OGA-BY/);
  assert.match(acceptLicense("CC0 CC-BY 3.0", ""), /^Public domain/, "the freest of several wins");
  assert.equal(acceptLicense("CC BY-NC 4.0", ""), null, "NC is refused");
  assert.equal(acceptLicense("CC BY-ND 4.0", ""), null, "ND is refused");
  assert.equal(acceptLicense("", ""), null, "a blank licence is refused");
  assert.equal(acceptLicense("CC BY 4.0", "", true), null, "--public-domain-only narrows it");
  assert.ok(acceptLicense("CC0", "", true));
});

test("what may travel in the pack", () => {
  assert.ok(redistributable("Public domain (CC0 or PD Mark)"));
  assert.ok(redistributable("CC BY 4.0 (attribution required)"));
  assert.ok(redistributable("OGA-BY (attribution required)"));
  assert.ok(!redistributable("Declared by the operator"));
  assert.ok(packable({ origin: "fetched", license: "CC BY 4.0 (attribution required)" }));
  assert.ok(packable({ origin: "pack", license: "Public domain (CC0 or PD Mark)" }));
  assert.ok(!packable({ origin: "local", license: "CC0" }), "the operator's own files stay home");
  assert.ok(!packable({ origin: "fetched", license: "Test material, not for release" }));
  assert.ok(!packable({ origin: "generated", license: "Generated locally" }), "takes from a model only when asked");
  assert.ok(packable({ origin: "generated", license: "Generated locally" }, { includeGenerated: true }));
  assert.ok(!packable(undefined));
});

test("spoken word is caught by category and by byline too", () => {
  assert.ok(spokenWord("Duffy's Tavern (film).ogg", "JohnAnkerBow", "Self-published work|Spoken English Wikipedia"));
  assert.ok(spokenWord("Remarks by President Reagan at Raleigh Tavern.mp3"));
  assert.ok(!spokenWord("Crowded Pub", "Bobjt", "CC0|Sound effects"));
  const tagged = { title: "Crowded Pub", author: "Bobjt", license: "Public domain (CC0 or PD Mark)", seconds: 0, tagged: true };
  assert.equal(admit(tagged, { layer: "bed", query: "tavern" }).ok, true, "a source that matched on its tags is not asked for the word");
  assert.equal(admit({ ...tagged, tagged: false }, { layer: "bed", query: "tavern" }).why, "off topic");
  const commons = { title: "Keep the Home Fires Burning.ogg", author: "x", license: "Public domain (CC0 or PD Mark)", seconds: 180 };
  assert.equal(admit({ ...commons, categories: "1914 songs|Ivor Novello" }, { layer: "bed", query: "keep" }).why, "music, not a sound");
  assert.equal(admit({ ...commons, title: "Sunshine Coast rower.ogg", categories: "People of Queensland" }, { layer: "bed", query: "coast" }).why, "not filed as a sound");
  assert.equal(admit({ ...commons, title: "Monplaisir - 07 - desert.ogg", categories: "Free Music Archive|Ambient music" }, { layer: "bed", query: "desert" }).why, "music, not a sound", "an album filed as ambient music is still music");
  assert.equal(admit({ ...commons, title: "Rain thunder steps.ogg", categories: "Audio files of thunder|Sounds of rain" }, { layer: "bed", query: "rain" }).ok, true);
  assert.equal(admit({ ...commons, title: "Plain Antvireo XC249644.mp3", categories: "Xeno-canto|Dysithamnus mentalis (audio)|Audio files of birds" }, { layer: "bed", query: "plain" }).why, "a single species, not a place");
  assert.equal(admit({ ...commons, title: "Rain.ogg", categories: "" }, { layer: "bed", query: "rain" }).why, "not filed as a sound", "an uncategorised upload is no evidence");
  assert.equal(admit({ ...commons, title: "Rain.ogg" }, { layer: "bed", query: "rain" }).ok, true, "a source with no categories is judged on the rest");
});

await (async () => {
  const entries = [
    { file: "battle.mp3", data: Buffer.from("one"), credit: { title: "Battle (take 1)", author: "Made here", license: "Generated", origin: "generated" } },
    { file: "battle-2.mp3", data: Buffer.from("two"), credit: { title: "Battle (take 2)", author: "Made here", license: "Generated", origin: "generated" } },
  ];
  const zip = await buildPack(entries);
  const back = await readPack(zip);
  assert.deepEqual(
    back.map((entry) => [entry.file, entry.data.toString(), entry.credit.title, entry.credit.origin]),
    [["battle.mp3", "one", "Battle (take 1)", "pack"], ["battle-2.mp3", "two", "Battle (take 2)", "pack"]],
  );
  await assert.rejects(buildPack([{ file: "../evil.mp3", data: Buffer.from("x"), credit: {} }]), /not a track file name/);
  // A pack with a stray file and one for a cue this catalog does not know
  // installs what it can.
  const JSZip = (await import("jszip")).default;
  const stray = new JSZip();
  stray.file("README.txt", "hello");
  stray.file("polka.mp3", "oompah");
  stray.file("cave.mp3", "drip");
  const entriesBack = await readPack(await stray.generateAsync({ type: "nodebuffer" }));
  assert.deepEqual(entriesBack.map((entry) => entry.file), ["cave.mp3"]);
  await assert.rejects(readPack(await new JSZip().file("README.txt", "x").generateAsync({ type: "nodebuffer" })), /no tracks/);
  passed += 1;
})();

// An app's server has no public/ambience at all (the payload leaves the
// library out); installing the pack must make it, write the tracks, credit
// them in the lock and leave a manifest the API can read.
await (async () => {
  const { mkdtempSync, existsSync, readFileSync, rmSync } = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const home = process.cwd();
  const dir = mkdtempSync(path.join(os.tmpdir(), "odm-pack-"));
  process.chdir(dir);
  try {
    const zip = await buildPack([
      { file: "cave.mp3", data: Buffer.from("drip"), credit: { title: "Drips", author: "Someone", license: "CC0", origin: "fetched" } },
    ]);
    const result = await installPack(zip);
    assert.deepEqual(result, { installed: 1, kept: 0, playable: 1 });
    assert.equal(readFileSync(path.join(dir, "public", "ambience", "cave.mp3"), "utf8"), "drip");
    const manifest = JSON.parse(readFileSync(path.join(dir, "public", "ambience", "manifest.json"), "utf8"));
    assert.equal(manifest.tracks.cave[0].title, "Drips");
    assert.ok(existsSync(path.join(dir, "data", "ambience-lock.json")), "the credit is locked");
    // A second install keeps what is there.
    assert.deepEqual(await installPack(zip), { installed: 0, kept: 1, playable: 1 });
  } finally {
    process.chdir(home);
    rmSync(dir, { recursive: true, force: true });
  }
  passed += 1;
})();

// A pretend <audio>: it plays when asked, reports a duration, and the test
// moves its clock.
function fakeAudioFactory({ refuse = false, duration = 100 } = {}) {
  const made = [];
  const released = [];
  const create = (url) => {
    const listeners = {};
    const audio = {
      src: url,
      loop: false,
      volume: 1,
      currentTime: 0,
      duration,
      paused: true,
      ended: false,
      preload: "",
      playCalls: 0,
      play() {
        audio.playCalls += 1;
        if (typeof refuse === "function" ? refuse() : refuse) {
          return Promise.reject(new Error("NotAllowedError"));
        }
        audio.paused = false;
        return Promise.resolve();
      },
      pause() {
        audio.paused = true;
      },
      addEventListener(type, listener) {
        (listeners[type] ??= []).push(listener);
      },
      removeEventListener(type, listener) {
        listeners[type] = (listeners[type] ?? []).filter((entry) => entry !== listener);
      },
      fire(type) {
        for (const listener of listeners[type] ?? []) listener();
      },
    };
    made.push(audio);
    return audio;
  };
  return { made, released, create, release: (audio) => released.push(audio) };
}

function makePlayer(options = {}) {
  let now = 0;
  const fake = fakeAudioFactory(options);
  const player = new AmbiencePlayer({ create: fake.create, release: fake.release, now: () => now });
  const advance = (ms) => {
    now += ms;
    player.tick();
  };
  return { player, fake, advance, clock: () => now };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a gale in snow falls back to wind on an older pack", () => {
  const { player, fake } = makePlayer();
  player.setTracks({ wind: ["wind.opus"] });
  player.setLevels({ master: 1, bed: 1, music: 1, muted: false, ducked: false });
  player.setUnlocked(true);
  player.setScene("snowstorm", null);
  assert.equal(fake.made[0]?.src, "wind.opus");
});

test("older packs retain their spell sounds until a specific take is available", () => {
  const { player, fake } = makePlayer();
  player.setUnlocked(true);
  player.setLevels({ master: 1, bed: 1, music: 1, muted: false, ducked: false });
  const tracks = { magic_cast: ["cast.opus"], spell_dark: ["dark.opus"] };
  player.setTracks(tracks);
  player.sting("spell_acid");
  player.sting("teleport");
  assert.deepEqual(fake.made.map((audio) => audio.src), ["dark.opus", "cast.opus"]);
  player.setTracks({ ...tracks, spell_acid: ["acid.opus"] });
  player.sting("spell_acid");
  assert.equal(fake.made.at(-1).src, "acid.opus");
});

// Every blow of a fight was the same recording: only a cue's first take ever
// played. The server's time picks, so phones round one table agree.
test("a sound with several takes varies, and every device picks the same one", () => {
  const heard = (at) => {
    const { player, fake } = makePlayer();
    player.setUnlocked(true);
    player.setLevels({ master: 1, bed: 1, music: 1, muted: false, ducked: false });
    player.setTracks({ hit_melee: ["a.opus", "b.opus", "c.opus"] });
    player.sting("hit_melee", at);
    return fake.made.at(-1).src;
  };
  assert.deepEqual([300, 301, 302, 303].map(heard), ["a.opus", "b.opus", "c.opus", "a.opus"]);
  assert.equal(heard(301), heard(301));
  assert.equal(heard(undefined), "a.opus");
  // The library as shipped: each blow a fight plays by itself has takes to vary.
  const shipped = Object.keys(JSON.parse(readFileSync(new URL("../src/lib/ambience/sources.json", import.meta.url), "utf8")));
  for (const id of ["hit_melee", "hit_ranged", "hit_crit", "swing_miss", "gunshot", "energy_shot", "spell_fire", "spell_cold", "spell_thunder", "magic_cast"]) {
    assert.ok(shipped.filter((file) => parseTrackFile(file)?.cueId === id).length >= 3, id);
  }
});

// A borrowed picture that borrows one itself left an empty tile.
test("every cue's tile in the Sound panel has a picture", () => {
  const missing = AMBIENCE_CUES.filter((cue) => !existsSync(new URL(`../public/assets/icons/glyph/cue-${(cue.glyph ?? cue.id).replaceAll("_", "-")}.webp`, import.meta.url)));
  assert.deepEqual(missing.map((cue) => cue.id), []);
});

test("a server with an older pack hears the arrow for a gun", () => {
  const { player, fake } = makePlayer();
  player.setUnlocked(true);
  player.setLevels({ master: 1, bed: 1, music: 1, muted: false, ducked: false });
  player.setTracks({ hit_ranged: ["arrow.opus"] });
  player.sting("gunshot", 5);
  assert.equal(fake.made.at(-1).src, "arrow.opus");
});

// The apps fetch a sound before they start it. A healing potion is two sounds
// close together, and the second took the first one's element while it loaded.
await (async () => {
  const landings = [];
  const made = [];
  const create = (src) => {
    const audio = { src, paused: true, ended: false, volume: 1, pause() {}, play: () => new Promise((resolve) => landings.push(() => resolve((audio.paused = false)))) };
    made.push(audio);
    return audio;
  };
  const player = new AmbiencePlayer({ create, release: () => {}, now: () => 0 });
  player.setUnlocked(true);
  player.setTracks({ drink: ["drink.opus"], heal: ["heal.opus"], coin: ["coin.opus"] });
  player.sting("drink");
  player.sting("heal");
  assert.deepEqual(made.map((audio) => audio.src), ["drink.opus", "heal.opus"]);
  // Heard out, each element is free again and no more are made.
  landings.forEach((land) => land());
  await flush();
  made.forEach((audio) => (audio.ended = true));
  player.sting("coin");
  assert.deepEqual(made.map((audio) => audio.src), ["coin.opus", "heal.opus"]);
  passed += 1;
})();

test("three sounds on top of a scare's scream do not cut it off", () => {
  const { player, fake } = makePlayer();
  player.setUnlocked(true);
  player.setTracks({ scream: ["scream.opus"], drink: ["drink.opus"], heal: ["heal.opus"], coin: ["coin.opus"] });
  player.prime("scream");
  for (const cue of ["scream", "drink", "heal", "coin"]) player.sting(cue);
  assert.deepEqual(fake.made.map((audio) => audio.src), ["scream.opus", "drink.opus", "heal.opus", "coin.opus"]);
});

// The neon city has a street in the rain and two pieces of music.
test("a shipped recording marked as music counts as a tune, and its neighbours do not", () => {
  assert.deepEqual(["neon_city.opus", "neon_city-2.opus", "neon_city-3.opus"].map((file) => carriesTune({ cueId: "neon_city", file })), [false, true, true]);
});

test("a library installed before the creature calls still answers a scare", () => {
  const { player, fake } = makePlayer();
  player.setUnlocked(true);
  player.setLevels({ master: 1, bed: 1, music: 1, muted: false, ducked: false });
  player.setTracks({ roar: ["roar.opus"], scream_close: ["close.opus"], scream: ["scream.opus"] });
  const older = { beast_roar: "roar", dragon_roar: "roar", monster_snarl: "roar", monster_screech: "roar", horror_sting: "close", banshee_wail: "scream" };
  for (const [cue, file] of Object.entries(older)) {
    assert.equal(cueById(cue)?.startle, true, `${cue} is offered to the scare reader`);
    player.sting(cue);
    fake.made.forEach((audio) => (audio.heard = [...(audio.heard ?? []), audio.src]));
    assert.ok(fake.made.some((audio) => audio.heard.includes(`${file}.opus`)), cue);
  }
});

await (async () => {
  const { player, fake, advance } = makePlayer();
  player.setTracks({ tavern: ["/ambience/tavern.mp3"], battle: ["/ambience/battle.mp3", "/ambience/battle-2.mp3"] });
  player.setLevels({ master: 1, bed: 1, music: 1, muted: false, ducked: false });
  player.setScene("tavern", null);
  assert.equal(fake.made.length, 0, "nothing plays before a gesture");
  player.setUnlocked(true);
  await flush();
  assert.equal(fake.made.length, 1);
  assert.equal(fake.made[0].src, "/ambience/tavern.mp3");
  assert.equal(fake.made[0].paused, false);
  assert.equal(fake.made[0].volume, 0, "a cue fades in from silence");
  advance(CROSSFADE_MS);
  assert.equal(fake.made[0].volume, cueById("tavern").gain, "landed on the listener's volume times the cue's trim");
  // A cue change crosses: the tavern fades out while the cave comes up.
  player.setTracks({ ...{ tavern: ["/ambience/tavern.mp3"], cave: ["/ambience/cave.mp3"] } });
  player.setScene("cave", null);
  await flush();
  assert.equal(fake.made.length, 2);
  advance(CROSSFADE_MS / 2);
  assert.ok(fake.made[0].volume > 0 && fake.made[0].volume < cueById("tavern").gain, "the old one is on its way down");
  assert.ok(fake.made[1].volume > 0, "the new one is on its way up");
  advance(CROSSFADE_MS);
  assert.equal(fake.made[0].paused, true, "gone once silent");
  assert.ok(fake.released.includes(fake.made[0]), "and let go of");
  assert.equal(player.snapshot().bed.cueId, "cave");
  player.dispose();
  passed += 1;
})();

await (async () => {
  const { player, fake, advance } = makePlayer({ duration: 60 });
  player.setTracks({ battle: ["/ambience/battle.mp3", "/ambience/battle-2.mp3"] });
  player.setLevels({ master: 1, bed: 1, music: 1, muted: false, ducked: false });
  player.setUnlocked(true);
  player.setScene(null, "battle");
  await flush();
  const first = fake.made[0];
  const firstUrl = first.src;
  const snapshot = player.snapshot().music;
  assert.equal(snapshot.takes, 2);
  assert.ok(snapshot.take === 1 || snapshot.take === 2);
  advance(CROSSFADE_MS);
  // Near the end of the take the next one starts under it.
  first.currentTime = 60 - CROSSFADE_MS / 1000 + 0.1;
  advance(50);
  assert.equal(fake.made.length, 2, "the next take started before this one ended");
  assert.notEqual(fake.made[1].src, firstUrl, "and it is the other take");
  advance(CROSSFADE_MS);
  assert.equal(first.paused, true);
  assert.equal(player.snapshot().music.take, fake.made[1].src.endsWith("-2.mp3") ? 2 : 1);
  // Skip goes on to the next one now.
  player.skip("music");
  await flush();
  assert.equal(fake.made.length, 3);
  assert.equal(fake.made[2].src, firstUrl, "two takes alternate");
  // A take that ended while the tab's timers were asleep still hands over.
  advance(CROSSFADE_MS);
  fake.made[2].fire("ended");
  await flush();
  assert.equal(fake.made.length, 4, "ended handed over without waiting for a tick");
  player.dispose();
  passed += 1;
})();

await (async () => {
  const { player, fake, advance } = makePlayer();
  player.setTracks({ tavern: ["/ambience/tavern.mp3"], calm: ["/ambience/calm.mp3"] });
  player.setLevels({ master: 0.5, bed: 1, music: 0.5, muted: false, ducked: false });
  player.setUnlocked(true);
  player.setScene("tavern", "calm");
  await flush();
  advance(CROSSFADE_MS);
  const [bed, music] = fake.made;
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  assert.ok(near(bed.volume, 0.5 * cueById("tavern").gain), "the room sits at master times its trim");
  assert.ok(near(music.volume, 0.5 * 0.5 * cueById("calm").gain), "the music is halved by its own level");
  player.setLevels({ ducked: true });
  assert.ok(near(bed.volume, 0.5 * cueById("tavern").gain * DUCK), "ducked under narration at once");
  player.setLevels({ ducked: false, muted: true });
  assert.equal(bed.volume, 0);
  assert.equal(music.volume, 0);
  player.setLevels({ muted: false, master: 1 });
  assert.ok(near(bed.volume, cueById("tavern").gain));
  player.dispose();
  assert.equal(bed.paused, true);
  assert.equal(music.paused, true);
  passed += 1;
})();

await (async () => {
  // The scene usually lands before the library does: the cue waits for its
  // files rather than being lost.
  const { player, fake } = makePlayer();
  player.setUnlocked(true);
  player.setScene("tavern", "battle");
  assert.equal(player.snapshot().bed.cueId, null, "nothing to play yet");
  player.setTracks({ tavern: ["/ambience/tavern.mp3"] });
  await flush();
  assert.equal(player.snapshot().bed.cueId, "tavern", "played once its file arrived");
  assert.equal(player.snapshot().music.cueId, null, "a cue with no file stays silent");
  assert.equal(fake.made.length, 1);
  player.setTracks({ tavern: ["/ambience/tavern.mp3", "/ambience/tavern-2.mp3"] });
  assert.equal(player.snapshot().bed.takes, 2, "a same-cue refresh updates the available take count");
  assert.equal(fake.made.length, 1, "a still-available current take keeps playing");
  player.setTracks({ tavern: ["/ambience/tavern-3.mp3", "/ambience/tavern-4.mp3"] });
  await flush();
  assert.equal(player.snapshot().bed.takes, 2);
  assert.equal(fake.made.length, 2, "a removed current file switches to an available take");
  assert.ok(
    ["/ambience/tavern-3.mp3", "/ambience/tavern-4.mp3"].includes(fake.made[1].src),
    "the refreshed file list supplies the new take",
  );
  player.setTracks({ tavern: ["/ambience/tavern.mp3"], battle: ["/ambience/battle.mp3"] });
  await flush();
  assert.equal(player.snapshot().music.cueId, "battle", "and comes in when the library grows");
  player.setTracks({});
  assert.equal(player.snapshot().bed.cueId, null, "a library that lost the file goes quiet");
  player.dispose();
  passed += 1;
})();

await (async () => {
  const { player, fake } = makePlayer({ refuse: true });
  player.setTracks({ tavern: ["/ambience/tavern.mp3"] });
  player.setUnlocked(true);
  player.setScene("tavern", null);
  await flush();
  assert.equal(player.snapshot().blocked, true, "a refused play is reported, not swallowed");
  assert.equal(player.snapshot().bed.cueId, "tavern", "and the cue is kept for the next try");
  player.setUnlocked(false);
  player.setUnlocked(true);
  await flush();
  assert.equal(fake.made.length, 2, "an unlock tries again");
  // A cue with no file here is silence, not an error; a sting needs a file
  // and an unlock.
  player.setScene("crypt", null);
  assert.equal(player.snapshot().bed.cueId, null);
  player.sting("thunder");
  assert.equal(fake.made.length, 2, "no file, no sting");
  player.dispose();
  passed += 1;
})();

await (async () => {
  let refuse = true;
  const { player, fake } = makePlayer({ refuse: () => refuse });
  player.setTracks({ tavern: ["/ambience/tavern.mp3"] });
  player.setUnlocked(true);
  player.setScene("tavern", null);
  await flush();
  assert.equal(player.snapshot().blocked, true);
  const voice = fake.made[0];
  refuse = false;
  player.setUnlocked(true);
  player.setUnlocked(true);
  await flush();
  assert.equal(voice.playCalls, 2, "later gestures retry the blocked voice once while a play is pending");
  assert.equal(fake.made.length, 1, "retry keeps the same take");
  assert.equal(player.snapshot().blocked, false);
  assert.equal(player.snapshot().bed.playing, true);
  player.dispose();
  passed += 1;
})();

// A sting primed ahead of its moment is fetched once and played from the
// element that fetched it.
await (async () => {
  const { player, fake } = makePlayer();
  player.setTracks({ scream_close: ["/ambience/scream_close.opus"], thunder: ["/ambience/thunder.ogg"] });
  player.setLevels({ master: 1, bed: 1, music: 1, muted: false, ducked: false });
  player.prime("roar");
  assert.equal(fake.made.length, 0, "no file, nothing to prime");
  player.prime("scream_close");
  player.prime("scream_close");
  assert.equal(fake.made.length, 1, "primed once, before any gesture");
  const primed = fake.made[0];
  assert.equal(primed.src, "/ambience/scream_close.opus");
  assert.equal(primed.preload, "auto");
  assert.equal(primed.playCalls, 0, "priming plays nothing");
  let handed = 0;
  let src = primed.src;
  Object.defineProperty(primed, "src", { get: () => src, set: (value) => { handed += 1; src = value; } });
  player.setUnlocked(true);
  player.sting("scream_close");
  await flush();
  assert.equal(fake.made.length, 1, "the sting plays from the primed element");
  assert.equal(primed.playCalls, 1);
  assert.equal(handed, 0, "and is not handed its file again, which would fetch it again");
  // Another sound takes a primed element that is idle; the scare's sting
  // then loads as it plays.
  primed.paused = true;
  player.prime("scream_close");
  player.sting("thunder");
  await flush();
  assert.equal(fake.made.length, 2, "another sound is made its own element while the pool has room");
  assert.equal(fake.made[1].src, "/ambience/thunder.ogg");
  assert.equal(primed.playCalls, 1, "and leaves the primed one waiting");
  player.sting("scream_close");
  await flush();
  assert.equal(fake.made.length, 2);
  assert.equal(primed.playCalls, 2, "which then plays its own sting");
  player.setLevels({ muted: true });
  player.prime("thunder");
  assert.equal(fake.made.length, 2, "a muted listener fetches nothing ahead");
  player.dispose();
  passed += 1;
})();

await (async () => {
  const { player, fake } = makePlayer();
  player.setTracks({ thunder: ["/ambience/thunder.ogg"] });
  player.setLevels({ master: 1, bed: 1, music: 1, muted: false, ducked: false });
  player.setUnlocked(true);
  for (let n = 0; n < 5; n += 1) player.sting("thunder");
  await flush();
  assert.equal(fake.made.length, 4, "stings share a pool of four elements");
  player.setLevels({ muted: true });
  assert.ok(fake.made.every((audio) => audio.volume === 0), "mute silences stings already playing");
  player.sting("thunder");
  assert.equal(fake.made.length, 4, "a muted listener hears no sting");
  player.setLevels({ muted: false, master: 0.25 });
  assert.ok(fake.made.every((audio) => audio.volume === 0.25 * cueById("thunder").gain), "active stings follow the master slider");
  player.setLevels({ master: 0 });
  assert.ok(fake.made.every((audio) => audio.volume === 0), "zero master volume silences active stings");
  player.dispose();
  assert.equal(fake.released.length, 4);
  passed += 1;
})();

// #929 and #1685: the music leads. A room whose recording is a tune of its
// own goes quiet under any of it, eased, never cut, and comes back after; an
// ordinary room drops under a fight and plays on under everything else.
test("a room with a tune is silent under any music, and a room tone only drops under a fight", () => {
  for (const tune of [true, false]) assert.equal(bedUnderMusic(tune, null), 1, "no music, nothing to sit under");
  assert.ok(cueById("battle").bedUnder < 1 && cueById("boss").bedUnder < 1);
  for (const music of MUSIC_CUES) {
    assert.equal(bedUnderMusic(true, music.id), 0, `two tunes at once under ${music.id}`);
    assert.equal(bedUnderMusic(false, music.id), music.bedUnder ?? 1);
  }
  assert.equal(bedUnderMusic(false, "calm"), 1, "rain under calm music is one song");
  assert.deepEqual(BED_CUES.filter((cue) => cue.tune).map((cue) => cue.id), ["cave", "arcane"], "the shipped rooms that are music");
});

test("a fight takes its own ground as the bed, and its end takes off only the fight's music", () => {
  const tavern = { ...EMPTY_AMBIENCE, bed: "tavern" };
  assert.deepEqual(combatGuess(tavern, { fighting: true, ground: "forest" }), { music: "battle", bed: "forest" });
  assert.deepEqual(combatGuess(tavern, { fighting: true, deadly: true }), { music: "boss" }, "no ground: the bed stays");
  assert.deepEqual(combatGuess(tavern, { fighting: true, ground: "storm-ish" }), { music: "battle" }, "a ground that is not a bed is ignored");
  const held = { ...tavern, held: ["bed"] };
  assert.equal(applyAuto(held, combatGuess(held, { fighting: true, ground: "forest" })).state.bed, "tavern", "a held bed stays held");
  const fighting = { ...tavern, music: "battle" };
  assert.deepEqual(combatGuess(fighting, { fighting: false }), { music: null });
  assert.deepEqual(combatGuess(fighting, { fighting: false, placeMusic: "calm" }), { music: "calm" }, "back to the place's own music");
  assert.deepEqual(combatGuess({ ...tavern, music: "dread" }, { fighting: false }), {}, "the GM's own music stays after the fight");
});

// #1192: the rain played on after the story said it had stopped. The sky
// put its bed on and a clear sky had no opinion, so nothing took it off.
test("a sky that stops making its sound hands the bed back to the place", () => {
  assert.deepEqual(skyGuess("forest", "rain", "forest"), { bed: "rain" }, "rain takes an outdoor bed");
  assert.deepEqual(skyGuess(null, "storm", null), { bed: "storm" }, "and silence");
  assert.deepEqual(skyGuess("cave", "storm", "cave"), {}, "a cave keeps its drip");
  assert.deepEqual(skyGuess("rain", null, "forest"), { bed: "forest" }, "the rain stops: the place's own bed");
  assert.deepEqual(skyGuess("storm", "rain", "forest"), { bed: "rain" }, "a storm easing to rain");
  assert.deepEqual(skyGuess("wind", null, null), { bed: null }, "no place bed: silence");
  assert.deepEqual(skyGuess("rain", null, "rain"), { bed: null }, "a place stored with the rain never replays it");
  assert.deepEqual(skyGuess("forest", null, "forest"), {}, "a clear sky over the wood changes nothing");
  const held = { ...EMPTY_AMBIENCE, bed: "rain", held: ["bed"] };
  assert.equal(applyAuto(held, skyGuess("rain", null, "forest")).state.bed, "rain", "held rain stays");
  for (const bed of SKY_BEDS) assert.equal(cueById(bed)?.layer, "bed", `${bed} is a bed`);
});

test("arriving takes the place's bed under the sky, and lets a stale sky go", () => {
  const none = { placeBed: null, leftBed: null, skyBed: null, toneBed: null };
  assert.equal(arrivalBed("tavern", { ...none, placeBed: "plains", skyBed: "rain" }), "rain", "rain on the plains");
  assert.equal(arrivalBed("rain", { ...none, placeBed: "tavern", skyBed: "rain" }), "tavern", "indoors from the rain");
  assert.equal(arrivalBed("forest", { ...none, placeBed: "plains" }), "plains");
  assert.equal(arrivalBed("tavern", { ...none, leftBed: "tavern", skyBed: "rain" }), "rain", "out of the tavern into the rain");
  assert.equal(arrivalBed("tavern", { ...none, leftBed: "tavern", toneBed: "crypt" }), "crypt", "#929: the table's tone");
  assert.equal(arrivalBed("tavern", { ...none, leftBed: "tavern" }), null, "#929: silence");
  assert.equal(arrivalBed("rain", { ...none }), null, "rain under a clear sky is let go");
  assert.equal(arrivalBed("rain", { ...none, skyBed: "rain" }), undefined, "still raining: it plays on");
  assert.equal(arrivalBed("forest", { ...none, skyBed: "rain" }), undefined, "a bed the GM chose stays");
  assert.equal(arrivalBed(null, { ...none }), undefined, "nothing playing stays so");
  assert.equal(arrivalBed("forest", { ...none, placeBed: "rain" }), undefined, "a place stored with the rain is no kind");
  assert.equal(underSky("forest", "storm"), "storm");
  assert.equal(underSky("crypt", "storm"), "crypt");
  assert.equal(underSky("forest", null), "forest");
});

await (async () => {
  const { player, fake, advance } = makePlayer();
  player.setTracks(
    { tavern: ["/ambience/tavern.mp3"], forest: ["/ambience/forest.mp3"], battle: ["/ambience/battle.mp3"] },
    {},
    new Set(["/ambience/tavern.mp3"]),
  );
  player.setLevels({ master: 1, bed: 1, music: 1, muted: false, ducked: false });
  player.setUnlocked(true);
  player.setScene("tavern", null);
  await flush();
  advance(CROSSFADE_MS);
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const [tavern] = fake.made;
  assert.ok(near(tavern.volume, cueById("tavern").gain));
  player.setScene("tavern", "battle");
  await flush();
  advance(CROSSFADE_MS / 2);
  assert.ok(tavern.volume > 0 && tavern.volume < cueById("tavern").gain, "the tavern eases down, not cut");
  advance(CROSSFADE_MS);
  assert.equal(tavern.volume, 0, "and is silent under the battle");
  const battle = fake.made[1];
  assert.ok(near(battle.volume, cueById("battle").gain));
  // The fight ends: the battle fades (it used to stop dead), the room returns.
  player.setScene("tavern", null);
  advance(CROSSFADE_MS / 2);
  assert.ok(battle.volume > 0 && battle.volume < cueById("battle").gain, "the battle fades out");
  assert.ok(tavern.volume > 0 && tavern.volume < cueById("tavern").gain, "the tavern fades back in");
  advance(CROSSFADE_MS);
  assert.ok(near(tavern.volume, cueById("tavern").gain));
  assert.ok(fake.released.includes(battle));
  // An ordinary bed stays under the fight at the music's level.
  player.setScene("forest", "battle");
  await flush();
  advance(CROSSFADE_MS * 2);
  const forest = fake.made.find((audio) => audio.src.endsWith("forest.mp3"));
  assert.ok(near(forest.volume, cueById("forest").gain * cueById("battle").bedUnder));
  player.dispose();
  passed += 1;
})();

// #1685: a table whose own Night is a song heard it under the shipped
// Tension. The room waits under any music, from the first moment, and which
// rooms do is known by the file, not the cue.
await (async () => {
  const { player, fake, advance } = makePlayer();
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const of = (name) => fake.made.findLast((audio) => audio.src.endsWith(`/${name}.mp3`));
  player.setTracks(
    {
      night: ["/ambience/night.mp3"],
      rain: ["/ambience/rain.mp3"],
      cave: ["/ambience/cave.mp3"],
      tension: ["/ambience/tension.mp3"],
    },
    {},
    new Set(["/ambience/night.mp3"]),
  );
  player.setLevels({ master: 1, bed: 1, music: 1, muted: false, ducked: false });
  player.setUnlocked(true);
  player.setScene("night", "tension");
  await flush();
  let loudest = 0;
  for (let step = 0; step < 40; step += 1) {
    advance(50);
    loudest = Math.max(loudest, of("night").volume);
  }
  assert.equal(loudest, 0, "the song never swells up before it gives way");
  assert.ok(near(of("tension").volume, cueById("tension").gain));
  assert.equal(of("night").paused, false, "it keeps its place, unheard");
  assert.equal(player.snapshot().bed.hushed, true, "and the panel can say why nothing is heard");
  assert.equal(player.snapshot().music.hushed, false);

  // The listener turns the music all the way down: the room is all there is.
  player.setLevels({ music: 0 });
  assert.equal(player.snapshot().bed.hushed, false);
  advance(CROSSFADE_MS);
  assert.ok(near(of("night").volume, cueById("night").gain), "no music heard, so the room is");
  player.setLevels({ music: 1 });
  advance(CROSSFADE_MS);
  assert.equal(of("night").volume, 0);

  // The music stops as the party leaves: the song left behind does not swell
  // on its way out.
  player.setScene("rain", null);
  await flush();
  const left = fake.made.find((audio) => audio.src.endsWith("night.mp3"));
  loudest = 0;
  for (let step = 0; step < 40; step += 1) {
    advance(50);
    loudest = Math.max(loudest, left.volume);
  }
  assert.equal(loudest, 0);
  assert.ok(near(of("rain").volume, cueById("rain").gain));

  // A room tone plays on under the same music, and the shipped cave, which is
  // a piece of music, does not, from a server too old to say so as well.
  player.setScene("rain", "tension");
  await flush();
  advance(CROSSFADE_MS);
  assert.ok(near(of("rain").volume, cueById("rain").gain), "rain under tension is one song");
  assert.equal(player.snapshot().bed.hushed, false);
  player.setScene("cave", "tension");
  await flush();
  advance(CROSSFADE_MS);
  assert.equal(of("cave").volume, 0);
  player.setScene("cave", null);
  advance(CROSSFADE_MS);
  assert.ok(near(of("cave").volume, cueById("cave").gain), "it comes back when the music ends");
  player.dispose();
  passed += 1;
})();

// A cue whose takes are the shipped room tone and a song the table added:
// each is treated as what it is as they take turns.
await (async () => {
  const { player, fake, advance } = makePlayer({ duration: 60 });
  player.setTracks({ night: ["/ambience/night.mp3", "/ambience/night-2.mp3"], calm: ["/ambience/calm.mp3"] }, {}, new Set(["/ambience/night-2.mp3"]));
  player.setLevels({ master: 1, bed: 1, music: 1, muted: false, ducked: false });
  player.setUnlocked(true);
  player.setScene("night", "calm");
  await flush();
  const heard = { "/ambience/night.mp3": cueById("night").gain, "/ambience/night-2.mp3": 0 };
  for (let turn = 0; turn < 3; turn += 1) {
    advance(CROSSFADE_MS);
    const now = fake.made.filter((audio) => audio.src.includes("night") && !audio.paused).at(-1);
    assert.ok(Math.abs(now.volume - heard[now.src]) < 1e-9, `${now.src} at ${now.volume}`);
    player.skip("bed");
    await flush();
  }
  player.dispose();
  passed += 1;
})();

await (async () => {
  // A voice fading out keeps its own level: the tavern going to a louder or
  // quieter cave falls from the tavern's trim, not the cave's.
  const { player, fake, advance } = makePlayer();
  player.setTracks({ tavern: ["/ambience/tavern.mp3"], forest: ["/ambience/forest.mp3"] });
  player.setLevels({ master: 1, bed: 1, music: 1, muted: false, ducked: false });
  player.setUnlocked(true);
  player.setScene("tavern", null);
  await flush();
  advance(CROSSFADE_MS);
  player.setScene("forest", null);
  await flush();
  advance(CROSSFADE_MS / 2);
  assert.ok(Math.abs(fake.made[0].volume - cueById("tavern").gain / 2) < 1e-9, "half way down from the tavern's own level");
  player.dispose();
  passed += 1;
})();

console.log(`ambience: ${passed} tests passed (library, gates, pack and player included)`);
