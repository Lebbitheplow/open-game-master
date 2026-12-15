// The content pack's classes and feats in every copy of the module that
// reads the pack.
//
// The handle to the pack is shared on globalThis, but the server's bundle
// holds more than one copy of src/lib/content/db.ts and the registries it
// fills (the pages rendered on the server have their own). A copy that found
// the pack already open registered nothing, so the first page a server
// rendered after a change to its campaigns re-derived every sheet with no
// table for the pack's Mechanist: a Metallurgist lost every class feature,
// and the sheet its Juggernaut's Athletics (the app harness's 138
// creator-sheets, after 115 fight-bench-2 and 116 initiative-strip-phone
// opened the first server-rendered page of the run).
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

register("./lib/register-alias.mjs", import.meta.url);

const dir = mkdtempSync(path.join(os.tmpdir(), "odm-pack-copies-"));
const packPath = path.join(dir, "pack.sqlite");
process.env.CONTENT_DB_PATH = packPath;

const { openDatabase } = await import("../src/lib/db/driver.ts");
{
  const pack = openDatabase(packPath);
  pack.exec(`CREATE TABLE classes (slug TEXT, document_slug TEXT, data_json TEXT);
             CREATE TABLE feats (name TEXT, document_slug TEXT, data_json TEXT);`);
  const features = [
    { name: "Shard of Creation", desc: "You can create a shard of magic.", levels: [1] },
    { name: "Tinker Subclass", desc: "You choose a subclass.", levels: [3] },
    { name: "Juggernaut", desc: "Your armor makes you mighty.", levels: [11] },
  ];
  pack.prepare(`INSERT INTO classes VALUES (?, ?, ?)`).run("tinker", "test-pack", JSON.stringify({ name: "Tinker", features }));
  pack.close();
}

try {
  // Another copy of the module opened the pack first.
  globalThis.__odmContentDb = openDatabase(packPath, { readonly: true, fileMustExist: true });

  const { getContentDb } = await import("../src/lib/content/db.ts");
  const { packClassTable } = await import("../src/lib/classes/pack-class-registry.ts");
  const { populateFeatures } = await import("../src/lib/srd/features.ts");

  assert.equal(packClassTable("tinker"), null, "nothing is registered before this copy reads the pack");
  assert.ok(getContentDb(), "the shared handle is handed back");
  assert.ok(packClassTable("tinker"), "the pack's class is registered in the copy that found the pack open");

  const features = populateFeatures([], "tinker", "", "human", 11, []).map((feature) => feature.name);
  assert.ok(features.includes("Juggernaut"), `an 11th-level tinker holds Juggernaut (${features.join(", ")})`);
  assert.ok(features.includes("Shard of Creation"), "and its 1st-level feature");
  console.log("ok - a copy that found the pack open registers its classes and grants their features");
} finally {
  globalThis.__odmContentDb?.close();
  removeTempDir(dir);
}
