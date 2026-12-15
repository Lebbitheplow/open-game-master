// A workshop species' own faces (issue 1375): up to three looks, uploaded or
// painted, kept on the species and shown wherever a hero of it is drawn
// without a portrait of their own: the builder's species cards, every token,
// rail and list through the face route, the home tiles. They are for
// everyone at a table with the species' author, travel in workshop bundles,
// character files and a PDF import's shelf, and a PDF's own art of a people
// becomes that species' face.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-species-pictures-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.chdir(dir);
register("./lib/register-routes.mjs", import.meta.url);

const logic = await import("../src/lib/homebrew/species-pictures-logic.ts");
const { characterPlaceholder } = await import("../src/lib/placeholders.ts");
const { normalizeHomebrewData } = await import("../src/lib/homebrew/gear.ts");
const { homebrewLimitProblems } = await import("../src/lib/homebrew/limits.ts");
const { lineageArt } = await import("../src/app/characters/builder/lineage.ts");
const { packRaceOptions } = await import("../src/lib/content/race-options.ts");
const { characterPortraitPrompt, speciesPortraitPrompt } = await import("../src/lib/portrait-prompt.ts");
const { libraryLook, speciesSubject } = await import("../src/lib/portrait.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, joinByInviteCode } = await import("../src/lib/db/campaigns.ts");
const { createHomebrew, getHomebrew, listHomebrew, setSpeciesPicture } = await import("../src/lib/db/homebrew.ts");
const { mintSession } = await import("../src/lib/auth.ts");
const { mayReadMedia, recordMediaFile } = await import("../src/lib/media-access.ts");
const { speciesFace } = await import("../src/lib/db/species-faces.ts");
const { landSpeciesPictures, travellingEntryData } = await import("../src/lib/db/species-picture-travel.ts");
const { sameRules, writeShelfArrivals } = await import("../src/lib/db/workshop-bundle-shelf.ts");
const { readChunkReply, mergeFindings } = await import("../src/lib/pdf-import/ai-logic.ts");
const { draftToBundle, speciesPortraits, takenRecords } = await import("../src/lib/pdf-import/bundle-logic.ts");
const { reviewView } = await import("../src/lib/pdf-import/view.ts");
const { approachArgs } = await import("../src/lib/dm/pact-logic.ts");
const { imageVariantsSettled } = await import("../src/lib/image-variants.ts");
const faceRoute = await import("../src/app/api/homebrew/[id]/face/route.ts");
const picturesRoute = await import("../src/app/api/homebrew/[id]/pictures/route.ts");
const entryRoute = await import("../src/app/api/homebrew/[id]/route.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

// A real one-pixel PNG, so a picture can be read, carried and written again.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
fs.mkdirSync(path.join(dir, "public", "uploads"), { recursive: true });
function storedPicture(userId) {
  const url = `/uploads/${randomUUID()}.png`;
  fs.writeFileSync(path.join(dir, "public", url), PNG);
  recordMediaFile(url, { userId });
  return url;
}
const as = (user) => {
  globalThis.__odmTestToken = mintSession(user.id).token;
};
const params = (id) => ({ params: Promise.resolve({ id }) });

const settings = { description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" };
const gm = createUser("gm", "x");
const player = createUser("player", "x");
const stranger = createUser("stranger", "x");
const table = createCampaign(gm.id, { title: "Vhaldra", ...settings });
joinByInviteCode(player.id, table.inviteCode);

const species = createHomebrew(gm.id, {
  kind: "race",
  name: "Vhal'Thir",
  data: { desc: "Elves who walked back out of the grave.", traits: "", size: "Medium", speed: { walk: 30 }, parentRace: "high-elf", appearance: "Ash-grey skin, hollow silver eyes" },
});
const feminine = storedPicture(gm.id);
const neutral = storedPicture(gm.id);
setSpeciesPicture(gm.id, species.id, "feminine", feminine);
setSpeciesPicture(gm.id, species.id, "neutral", neutral);

await test("a species keeps only pictures this server stored, one per look, and its painter's words", () => {
  const kept = normalizeHomebrewData("race", { desc: "", pictures: { neutral: "/uploads/a.png", masculine: "https://elsewhere.example/x.png", feminine: "/generated/x.png", extra: "/uploads/b.png" }, appearance: "  Grey skin  " }, "Vhal'Thir");
  assert.ok(!("error" in kept));
  assert.deepEqual(kept.data.pictures, { neutral: "/uploads/a.png" });
  assert.equal(kept.data.appearance, "Grey skin");
  const none = normalizeHomebrewData("race", { desc: "", pictures: { neutral: "javascript:alert(1)" } }, "Plain");
  assert.equal("pictures" in none.data, false, "no picture at all leaves no empty set behind");
  assert.match(homebrewLimitProblems("race", { appearance: "x".repeat(401) })[0]?.text ?? "", /400 at most/);
});

await test("a hero wears their own look, else the neutral one, else whichever the author gave", () => {
  const all = { feminine: "/uploads/f.png", masculine: "/uploads/m.png", neutral: "/uploads/n.png" };
  assert.equal(logic.speciesPictureFor(all, "Female"), "/uploads/f.png");
  assert.equal(logic.speciesPictureFor(all, "Male"), "/uploads/m.png");
  assert.equal(logic.speciesPictureFor(all, "Nonbinary"), "/uploads/n.png");
  assert.equal(logic.speciesPictureFor({ masculine: "/uploads/m.png", neutral: "/uploads/n.png" }, "Female"), "/uploads/n.png");
  assert.equal(logic.speciesPictureFor({ masculine: "/uploads/m.png" }, "Female"), "/uploads/m.png", "one picture serves every hero");
  assert.equal(logic.speciesPictureFor({}, "Female"), null);
});

await test("every face of a workshop species' hero goes through its face route; any other race keeps its plate", () => {
  assert.equal(logic.homebrewSpeciesId(`homebrew:${species.id}`), species.id);
  assert.equal(logic.homebrewSpeciesId("hill_dwarf"), null);
  const url = characterPlaceholder({ race: `homebrew:${species.id}`, class: "wizard", gender: "Female", genre: "high_fantasy" });
  assert.equal(url, `/api/homebrew/${species.id}/face?look=feminine&class=wizard&genre=high_fantasy`);
  assert.match(characterPlaceholder({ race: "hill_dwarf", gender: "Female" }), /^\/assets\/placeholders\//);
});

await test("the builder's species card shows the species' own face, and a species without one keeps the plate", () => {
  const pictures = { feminine: "/uploads/f.png", neutral: "/uploads/n.png" };
  assert.equal(lineageArt(`homebrew:${species.id}`, "Vhal'Thir elf", "Female", pictures), "/uploads/f.png");
  assert.equal(lineageArt(`homebrew:${species.id}`, "Vhal'Thir elf", "Male", pictures), "/uploads/n.png");
  assert.match(lineageArt(`homebrew:${species.id}`, "Vhal'Thir elf", "Female"), /character-race\/elf-feminine\.webp$/, "no faces: the name's family plate, as before");
  const [option] = packRaceOptions([{ slug: `homebrew:${species.id}`, name: "Vhal'Thir", documentSlug: "homebrew", document: "Homebrew", data: { ...getHomebrew(gm.id, species.id).data } }]);
  assert.deepEqual(option.pictures, { feminine, neutral }, "the builder's option carries the species' faces");
});

await test("a species' faces are for everyone at a table with its author, and no one else", () => {
  assert.equal(mayReadMedia({ id: gm.id }, feminine), true);
  assert.equal(mayReadMedia({ id: player.id }, feminine), true, "a player building with the GM's species");
  assert.equal(mayReadMedia({ id: stranger.id }, feminine), false);
});

await test("the face route answers with the species' picture for the look, or the plate the hero would draw", async () => {
  as(player);
  const own = await faceRoute.GET(new Request(`http://x/api/homebrew/${species.id}/face?look=feminine&class=wizard`), params(species.id));
  assert.equal(own.status, 302);
  assert.equal(own.headers.get("location"), `${feminine}?w=256&v=2`);
  const other = await faceRoute.GET(new Request(`http://x/api/homebrew/${species.id}/face?look=masculine`), params(species.id));
  assert.equal(other.headers.get("location"), `${neutral}?w=256&v=2`, "no masculine face: the neutral one");
  as(stranger);
  const refused = await faceRoute.GET(new Request(`http://x/api/homebrew/${species.id}/face?look=feminine&class=wizard`), params(species.id));
  assert.equal(refused.status, 302, "never a 404: a face that cannot be shown is a plate");
  assert.equal(refused.headers.get("location"), "/assets/placeholders/character-class/wizard-feminine.webp");
  const gone = await faceRoute.GET(new Request(`http://x/api/homebrew/${randomUUID()}/face?look=neutral`), params(randomUUID()));
  assert.match(gone.headers.get("location"), /^\/assets\/placeholders\//);
  const bad = await faceRoute.GET(new Request(`http://x/api/homebrew/${species.id}/face?look=sideways`), params(species.id));
  assert.equal(bad.status, 400);
});

await test("a home tile reads the face itself, for the members of the campaign it is drawn for", () => {
  assert.equal(speciesFace({ campaignId: table.id }, species.id, { gender: "Female" }), `${feminine}?w=256&v=2`);
  const elsewhere = createCampaign(stranger.id, { title: "Elsewhere", ...settings });
  assert.match(speciesFace({ campaignId: elsewhere.id }, species.id, { gender: "Female" }), /^\/assets\/placeholders\//);
});

await test("a face is set and taken away by its own route; only the author's own uploads are taken", async () => {
  as(gm);
  const fresh = storedPicture(gm.id);
  const set = await picturesRoute.PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({ look: "masculine", url: fresh }) }), params(species.id));
  assert.equal(set.status, 200);
  assert.equal(getHomebrew(gm.id, species.id).data.pictures.masculine, fresh);
  const theirs = storedPicture(stranger.id);
  const lent = await picturesRoute.PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({ look: "masculine", url: theirs }) }), params(species.id));
  assert.equal(lent.status, 400, "another account's picture is not lent to a species");
  const cleared = await picturesRoute.PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({ look: "masculine", url: null }) }), params(species.id));
  assert.equal(cleared.status, 200);
  assert.equal(getHomebrew(gm.id, species.id).data.pictures.masculine, undefined);
  as(player);
  const notTheirs = await picturesRoute.PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({ look: "masculine", url: null }) }), params(species.id));
  assert.equal(notTheirs.status, 404, "only the author sets a species' faces");
});

await test("a save from the editor keeps the stored faces, so a painting that landed mid-edit stays", async () => {
  as(gm);
  const saved = await entryRoute.PATCH(
    new Request("http://x", { method: "PATCH", body: JSON.stringify({ data: { desc: "Elves who walked back out of the grave.", size: "Medium", speed: { walk: 35 }, parentRace: "high-elf", appearance: "Ash-grey skin, hollow silver eyes", pictures: {} } }) }),
    params(species.id),
  );
  assert.equal(saved.status, 200);
  const entry = getHomebrew(gm.id, species.id);
  assert.equal(entry.data.speed.walk, 35, "the save's own fields land");
  assert.deepEqual(entry.data.pictures, { feminine, neutral }, "the faces stay as stored");
});

await test("painting needs an image model; without one the route says so", async () => {
  as(gm);
  const answer = await picturesRoute.POST(new Request("http://x", { method: "POST", body: JSON.stringify({ look: "neutral" }) }), params(species.id));
  assert.equal(answer.status, 409);
  const listed = await picturesRoute.GET(new Request("http://x"), params(species.id));
  const body = await listed.json();
  assert.deepEqual(body.pictures, { feminine, neutral });
  assert.deepEqual(body.painting, { feminine: null, masculine: null, neutral: null });
});

await test("a species' face is painted from its people, its size and its looks, head and shoulders", () => {
  const subject = speciesSubject(getHomebrew(gm.id, species.id), "feminine");
  assert.equal(subject.kin, "high elf");
  const prompt = speciesPortraitPrompt(subject);
  assert.match(prompt, /head and shoulders/);
  assert.match(prompt, /Female Vhal'Thir, a kind of high elf/);
  assert.match(prompt, /Ash-grey skin, hollow silver eyes/);
  const small = speciesPortraitPrompt({ look: "neutral", name: "Burrowkin", kin: "", size: "Small", appearance: "" });
  assert.match(small, /Androgynous Burrowkin\. small of stature/);
  const described = speciesSubject({ name: "Mossfolk", data: { desc: "Green and slow, with bark for skin." } }, "neutral");
  assert.equal(described.appearance, "Green and slow, with bark for skin.", "no looks written: the description is read");
});

await test("a hero built at the GM's table on the GM's species is painted as one of that people", () => {
  const sheet = { race: `homebrew:${species.id}`, class: "wizard", background: "sage", gender: "Female", appearance: "A scar across one eye", backstory: "" };
  const character = { id: randomUUID(), userId: player.id, name: "Ilsa", sheet };
  const atTable = libraryLook(character, table.id);
  assert.equal(atTable.race, "Vhal'Thir", "the GM's species by name, not a blank");
  assert.equal(atTable.speciesLooks, "Ash-grey skin, hollow silver eyes");
  assert.match(characterPortraitPrompt(atTable), /A scar across one eye\. Ash-grey skin, hollow silver eyes/);
  assert.equal(libraryLook(character).race, "", "with no table the player's own shelf has no such species");
});

await test("a species' faces travel inline, land as the importer's own files, and an identical species is reused", () => {
  const budget = { remaining: 10_000_000, skipped: 0 };
  const data = travellingEntryData("race", getHomebrew(gm.id, species.id).data, budget);
  assert.match(data.pictures.feminine, /^data:image\/png;base64,/);
  assert.equal(budget.skipped, 0);
  const tight = { remaining: 10, skipped: 0 };
  assert.equal(travellingEntryData("race", getHomebrew(gm.id, species.id).data, tight).pictures, undefined, "over the budget the faces stay behind");
  assert.equal(tight.skipped, 2);
  assert.equal(travellingEntryData("item", { desc: "", pictures: "x" }, budget).pictures, "x", "only a species' faces are touched");

  const importer = createUser("importer", "x");
  const landed = landSpeciesPictures({ id: importer.id }, [{ kind: "race", name: "Vhal'Thir", data }]);
  const faces = landed.homebrew[0].data.pictures;
  assert.ok(faces.feminine.startsWith("/uploads/") && faces.feminine !== feminine, "written as a new upload");
  assert.ok(fs.existsSync(path.join(dir, "public", faces.feminine)));
  assert.equal(faces.neutral, faces.feminine, "the same picture twice is written once");
  writeShelfArrivals(importer.id, "", { manifest: { name: "Vhaldra" }, homebrew: landed.homebrew, monsters: [] });
  const [arrived] = listHomebrew(importer.id, "race");
  assert.deepEqual(Object.keys(arrived.data.pictures).sort(), ["feminine", "neutral"]);
  assert.equal(mayReadMedia({ id: importer.id }, arrived.data.pictures.neutral), true);
  assert.ok(sameRules("race", { name: "Vhal'Thir", data: { ...arrived.data, pictures: { neutral: "/uploads/other.png" } } }, arrived), "faces are not rules");
  writeShelfArrivals(importer.id, "", { manifest: { name: "Vhaldra" }, homebrew: landed.homebrew, monsters: [] });
  assert.equal(listHomebrew(importer.id, "race").length, 1, "the same species arriving again is the importer's own");
});

await test("a recruiter of a workshop species keeps their whole race on a pact's card", () => {
  const race = `homebrew:${species.id}`;
  assert.equal(approachArgs(JSON.stringify({ pactId: "p1", look: { race, gender: "Male", class: "fighter" } })).look.race, race);
});

// ---- the PDF importer ----

const chunk = { index: 0, title: "Peoples of Vhaldra", path: ["Peoples of Vhaldra"], pages: [12, 13], text: "The Vhal'Thir..." };
const reply = JSON.stringify({
  species: [
    {
      name: "Vhal'Thir",
      size: "Medium",
      speed: 30,
      abilityIncreases: { dex: 2, wisdom: 1, luck: 4 },
      languages: ["Common", "Elvish"],
      traits: [{ name: "Grave Sight", description: "You see in darkness within 60 feet." }, { name: "", description: "dropped" }],
      appearance: "Ash-grey skin, hollow silver eyes.",
      description: "Elves who walked back out of the grave.",
    },
    { name: "A ghoul", traits: [{ name: "Hunger", description: "x" }] },
    { name: "Nameless traits", traits: [] },
  ],
});
const art = (key, page, name, picture) => ({ key, kind: "art", name, pages: [page], source: "", check: [], include: true, from: "book", data: { picture } });
const draftWith = (records) => ({ title: "Vhaldra", premise: "", party: null, records, sections: [] });

await test("the importer reads a people's size, speed, increases, languages, traits and looks", () => {
  const found = readChunkReply(reply);
  assert.equal(found.species.length, 1, "a ghoul is no people a hero can be; a people with no traits and no words is nothing to keep");
  const [people] = found.species;
  assert.equal(people.name, "Vhal'Thir");
  assert.deepEqual(people.asi, { dex: 2, wis: 1 });
  assert.deepEqual(people.traits, [{ name: "Grave Sight", description: "You see in darkness within 60 feet." }]);
  assert.equal(readChunkReply(JSON.stringify({ npcs: [] })).species.length, 0);
});

await test("a people's own picture becomes its face: captioned with its name, or the only one on its page", () => {
  const draft = mergeFindings(draftWith([art("art:12", 12, "Vhal'Thir", "pic-face"), art("art:30", 30, "A map", "pic-map")]), [{ chunk, found: readChunkReply(reply) }]);
  const record = draft.records.find((entry) => entry.kind === "species");
  assert.ok(record, "the species is a record of its own");
  assert.equal(speciesPortraits(takenRecords(draft)).get(record.key)?.data.picture, "pic-face");
  const review = reviewView(draft).records.find((entry) => entry.kind === "species");
  assert.equal(review.picture, "pic-face", "the review shows the face it will wear");
  assert.match(review.summary, /Medium, 30 ft · Grave Sight/);

  const bundle = draftToBundle(draft, "vhaldra.pdf", (id) => (id ? `data:image/png;base64,${PNG.toString("base64")}` : ""));
  const entry = bundle.homebrew.find((brew) => brew.kind === "race");
  assert.equal(entry.name, "Vhal'Thir");
  assert.match(entry.data.pictures.neutral, /^data:image\/png;base64,/);
  assert.equal(entry.data.traits, "**Grave Sight.** You see in darkness within 60 feet.");
  assert.deepEqual(entry.data.speed, { walk: 30 });
  assert.equal(entry.data.appearance, "Ash-grey skin, hollow silver eyes.");
  assert.equal(bundle.lore.filter((lore) => lore.tags.includes("illustration")).length, 1, "the face is not a loose handout as well; the map still is");

  const unnamed = mergeFindings(draftWith([art("art:12", 12, "Illustration, page 12", "pic-alone")]), [{ chunk, found: readChunkReply(reply) }]);
  const alone = unnamed.records.find((entry) => entry.kind === "species");
  assert.equal(speciesPortraits(takenRecords(unnamed)).get(alone.key)?.data.picture, "pic-alone", "the one picture on its page");

  const person = { key: "npc:ilsa", kind: "npc", name: "Ilsa", pages: [12], source: "", check: [], include: true, from: "book", data: {} };
  const shared = mergeFindings(draftWith([art("art:12", 12, "Illustration, page 12", "pic-shared"), person]), [{ chunk, found: readChunkReply(reply) }]);
  const crowded = shared.records.find((entry) => entry.kind === "species");
  assert.equal(speciesPortraits(takenRecords(shared)).has(crowded.key), false, "an uncaptioned picture beside a person is theirs to claim");

  const srd = mergeFindings(draftWith([]), [{ chunk, found: readChunkReply(reply) }]);
  srd.records.find((entry) => entry.kind === "species").data.srd = "Hill Dwarf";
  assert.equal(draftToBundle(srd, "x.pdf", () => "").homebrew.some((brew) => brew.kind === "race"), false, "a people the SRD already has makes nothing new");
});

await imageVariantsSettled();
console.log(`species pictures: ${passed} passed`);
removeTempDir(dir);
