// Audit F9: Admin > Server settings and Admin > Users drew their loading
// skeleton for good when the first read failed (a 502 while the server
// restarted, a dropped connection): the request had no catch and the panel
// no error state, so nothing said what happened and nothing could be
// pressed. Both now read the answer to its end (readLoad, whose own suite is
// test-load-state) and draw the refusal with Try again, as the sibling
// admin sections do.
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (file) => fs.readFileSync(new URL(`../src/app/admin/${file}`, import.meta.url), "utf8");

for (const [file, route, skeleton] of [
  ["AdminSettingsPanel.tsx", "/api/admin/settings", /if \(!config \|\| !env\) \{/],
  ["AdminUsersPanel.tsx", "/api/admin/users", /if \(!users\) \{/],
]) {
  const source = read(file);
  assert.ok(source.includes(`readLoad<`) && source.includes(`fetch("${route}")`), `${file} reads its first load through readLoad`);
  assert.match(source, /const \{ loadError, settle \} = useLoadStatus\(\);/, `${file} keeps the load's refusal`);
  assert.match(source, /settle\(outcome\);/, `${file} settles every load`);
  // The skeleton is for a load still on its way, never for one that failed.
  const gate = source.slice(source.search(skeleton));
  assert.match(gate.slice(0, 400), /loadError \? \(?\s*<LoadFailed error=\{loadError\} onRetry=/, `${file} draws the refusal with Try again in the skeleton's place`);
  assert.doesNotMatch(source, new RegExp(`fetch\\("${route.replace(/\//g, "\\/")}"\\)\\s*\\.then\\(\\(response\\) => \\(response\\.ok \\? response\\.json\\(\\) : null\\)\\)`), `${file} reads a failed load as no data`);
}

// A refresh of the users after an action that fails keeps the rows on screen.
assert.doesNotMatch(read("AdminUsersPanel.tsx"), /setUsers\(data\?\.users \?\? null\)/, "a failed refresh empties the list back to the skeleton");

console.log("admin-load-errors: ok");
