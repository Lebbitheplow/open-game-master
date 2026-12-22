// Browsing whatever registry an operator names: the optional fields an index
// may carry (tags, licence, size, description, updated) read forgivingly so
// an old index or one odd field never empties the list, and the filter that
// finds by words, tags, kind and origin (src/lib/worlds/types.ts,
// src/lib/worlds/plugin-filter.ts). No registry is built in, and none is
// named here.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { registryIndexSchema } = await import("../src/lib/worlds/types.ts");
const { filterPlugins, isFiltering, licenceLabel, NO_PLUGIN_FILTER, showsKind, sizeLabel, tagsOf } = await import("../src/lib/worlds/plugin-filter.ts");
const { pickRegistryUrl } = await import("../src/lib/worlds/install.ts");

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

const pack = (id, extra = {}) => ({
  id,
  name: id.replace(/_/g, " "),
  blurb: "A place to play.",
  inspiredBy: "An original world.",
  franchise: "Own",
  baseGenre: "high_fantasy",
  downloadUrl: `https://packs.invalid/${id}.json`,
  ...extra,
});

test("an index written before the new fields still lists every entry", () => {
  const index = registryIndexSchema.parse({ packs: [pack("old_world")], bundles: [{ id: "old_town", name: "Old Town", blurb: "Ready to run.", downloadUrl: "https://packs.invalid/old_town.json" }] });
  assert.deepEqual(index.packs[0].tags, []);
  assert.equal(index.packs[0].licence, "");
  assert.equal(index.packs[0].size, undefined);
  assert.equal(index.bundles[0].description, "");
});

test("the new fields are read, tidied, and forgiven when odd", () => {
  const index = registryIndexSchema.parse({
    packs: [
      pack("tagged_world", { tags: ["Horror", " horror ", "Coastal Towns", 7, ""], license: "CC-BY-4.0", size: 20480, description: "Longer words.", updated: "2026-12-01" }),
      pack("odd_world", { tags: "not a list", licence: 5, size: -3, description: { no: true } }),
    ],
  });
  const [tagged, odd] = index.packs;
  assert.deepEqual(tagged.tags, ["horror", "coastal towns"]);
  assert.equal(tagged.licence, "CC-BY-4.0", "the American spelling reads as licence");
  assert.equal(tagged.size, 20480);
  assert.equal(tagged.updated, "2026-12-01");
  assert.deepEqual(odd.tags, []);
  assert.equal(odd.licence, "");
  assert.equal(odd.size, undefined);
  assert.equal(odd.description, "");
});

const list = [
  { ...pack("salt_coast"), tags: ["coastal", "horror"], licence: "cc-by-4.0", rightsHolder: "" },
  { ...pack("old_kingdom"), tags: ["political"], licence: "own", rightsHolder: "" },
  { ...pack("fan_skies"), tags: ["horror"], licence: "", rightsHolder: "Somebody Inc." },
];

test("search finds by tag and licence as well as by name", () => {
  const ids = (filter) => filterPlugins(list, { ...NO_PLUGIN_FILTER, ...filter }).map((item) => item.id);
  assert.deepEqual(ids({ query: "coastal" }), ["salt_coast"]);
  assert.deepEqual(ids({ query: "cc-by-4.0" }), ["salt_coast"]);
  assert.deepEqual(ids({ tags: ["horror"] }), ["salt_coast", "fan_skies"]);
  assert.deepEqual(ids({ tags: ["horror", "coastal"] }), ["salt_coast"], "every chosen tag must be on the entry");
  assert.deepEqual(ids({ tags: ["horror"], origin: "original" }), ["salt_coast"]);
  assert.deepEqual(ids({ origin: "fan" }), ["fan_skies"]);
});

test("the kind filter shows world packs, prepared worlds, or both", () => {
  assert.ok(showsKind(NO_PLUGIN_FILTER, "pack") && showsKind(NO_PLUGIN_FILTER, "world"));
  assert.ok(!showsKind({ ...NO_PLUGIN_FILTER, kind: "pack" }, "world"));
  assert.ok(isFiltering({ ...NO_PLUGIN_FILTER, kind: "world" }));
  assert.ok(isFiltering({ ...NO_PLUGIN_FILTER, tags: ["horror"] }));
  assert.ok(!isFiltering(NO_PLUGIN_FILTER));
});

test("the tags offered are the most used first", () => {
  assert.deepEqual(tagsOf(list), ["horror", "coastal", "political"]);
  assert.deepEqual(tagsOf(list, 1), ["horror"]);
});

test("a licence and a size read as people say them", () => {
  assert.equal(licenceLabel("cc-by-4.0"), "CC-BY-4.0");
  assert.equal(licenceLabel("OGL-1.0a"), "OGL 1.0a");
  assert.equal(licenceLabel("Some custom terms"), "Some custom terms");
  assert.equal(licenceLabel(""), "");
  assert.equal(sizeLabel(undefined), "");
  assert.equal(sizeLabel(900), "900 B");
  assert.equal(sizeLabel(20480), "20 KB");
  assert.equal(sizeLabel(3 * 1024 * 1024), "3.0 MB");
});

test("still no registry unless the operator names one", () => {
  assert.equal(pickRegistryUrl("", ""), "");
  assert.equal(pickRegistryUrl("", undefined), "");
});

console.log(`test-registry-discovery: ${passed} passed`);
