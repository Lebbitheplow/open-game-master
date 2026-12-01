// What a standalone build may copy (next.config.ts, PR #184). The file
// tracer follows every path the server builds from process.cwd(), so a path
// into run-time state written as a fixed string (.env.server, the live
// database, uploads, generated pictures and narration, downloaded models)
// put that state into .next/standalone whenever the build ran in a checkout
// that held it. Each such path carries /*turbopackIgnore: true*/ where it is
// built; the only unmarked ones are files the server reads from the tree
// itself, which the build must carry. And the MIT notice travels with every
// standalone copy, the image's /app and the apps' payload alike.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

register("./lib/register-alias.mjs", import.meta.url);

let failed = 0;
async function test(name, run) {
  try {
    await run();
    console.log(`ok - ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`not ok - ${name}`);
    console.log(error);
  }
}

// Read from the tree at run time, so the trace has to carry them: the
// bundled world packs (the apps' payload keeps them from the trace), and
// package.json as a module resolution base (standalone always writes one).
const BUILD_INPUTS = [
  { file: "src/lib/worlds/index.ts", text: '"src", "lib", "worlds", "bundled"' },
  { file: "src/lib/image-variants.ts", text: '"package.json"' },
];

function sourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

// A path joined onto the working directory, or the secrets file named bare
// (a relative path resolves against the same directory).
const UNMARKED = /path\.(join|resolve)\(\s*process\.cwd\(\)|\(\s*["']\.env\.server["']/;

function unmarkedPaths() {
  const found = [];
  for (const full of sourceFiles(path.join(repo, "src"))) {
    const file = path.relative(repo, full).split(path.sep).join("/");
    fs.readFileSync(full, "utf8")
      .split(/\r?\n/)
      .forEach((line, index) => {
        if (UNMARKED.test(line)) found.push({ file, line: index + 1, source: line.trim() });
      });
  }
  return found;
}

await test("every run-time path built from process.cwd() is kept out of the trace", () => {
  const leaks = unmarkedPaths().filter(
    (hit) => !BUILD_INPUTS.some((input) => input.file === hit.file && hit.source.includes(input.text)),
  );
  assert.deepEqual(
    leaks.map((hit) => `${hit.file}:${hit.line}  ${hit.source}`),
    [],
    "mark run-time paths with /*turbopackIgnore: true*/, or list a file the server reads from the tree in BUILD_INPUTS",
  );
});

await test("the build inputs left unmarked are still there", () => {
  const hits = unmarkedPaths();
  for (const input of BUILD_INPUTS) {
    assert.ok(
      hits.some((hit) => hit.file === input.file && hit.source.includes(input.text)),
      `${input.file} no longer builds ${input.text}; drop it from BUILD_INPUTS`,
    );
  }
});

await test("a standalone build carries the LICENSE", async () => {
  process.env.DOCKER_BUILD = "1";
  const { default: config } = await import("../next.config.ts");
  assert.equal(config.output, "standalone");
  assert.ok(config.outputFileTracingIncludes["/*"].includes("LICENSE"));
  assert.ok(fs.existsSync(path.join(repo, "LICENSE")));
});

// LICENSE names this application alone. A small part of the code keeps an
// MIT notice of its own: it is in docs/LICENSES.md, which no build carries,
// so the licenses page is the copy that ships. MIT asks for it in every one.
await test("the licenses page carries the notice a part of the code keeps", () => {
  const license = fs.readFileSync(path.join(repo, "LICENSE"), "utf8");
  assert.ok(!license.includes("Jacob Ferrari"), "LICENSE names this application alone");
  const flat = (text) => text.replace(/^> ?/gm, "").replace(/\s+/g, " ");
  const page = flat(fs.readFileSync(path.join(repo, "src/app/licenses/page.tsx"), "utf8"));
  const docs = flat(fs.readFileSync(path.join(repo, "docs/LICENSES.md"), "utf8"));
  const notice = [
    "Copyright (c) 2026 Jacob Ferrari",
    "Permission is hereby granted, free of charge, to any person obtaining a copy",
    "The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.",
    'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND',
    "OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.",
  ];
  for (const line of notice) {
    assert.ok(page.includes(line), `src/app/licenses/page.tsx lost: ${line}`);
    assert.ok(docs.includes(line), `docs/LICENSES.md lost: ${line}`);
  }
});

// The WorldForge code is under the root LICENSE's own terms, and its
// copyright line names its author in full, as the author asked. The
// line ships on the licenses page for the same reason as the notice above.
await test("the licenses page carries the WorldForge code's copyright line", () => {
  const line = "Copyright (c) 2026 Albert Ng";
  const page = fs.readFileSync(path.join(repo, "src/app/licenses/page.tsx"), "utf8");
  const docs = fs.readFileSync(path.join(repo, "docs/LICENSES.md"), "utf8");
  assert.ok(page.includes(line), `src/app/licenses/page.tsx lost: ${line}`);
  assert.ok(docs.includes(line), `docs/LICENSES.md lost: ${line}`);
  assert.ok(!/copyright \(c\) \d{4} Smoebo/i.test(docs), "docs/LICENSES.md names the handle where the notice wants the full name");
});

// The config asks git what is being built each time a dev server or a build
// starts. Started from a process with no console (a background task), each
// call opened a console window on Windows, and one whose parent was stopped
// stayed open on "error 0x800700e8 when launching git describe".
await test("the build config starts no visible console on Windows", () => {
  const config = fs.readFileSync(path.join(repo, "next.config.ts"), "utf8").replace(/\r\n/g, "\n");
  const calls = [...config.matchAll(/\b(?:execFileSync|execSync|spawnSync|spawn|execFile|exec)\(([^\n]*)/g)];
  assert.ok(calls.length > 0, "next.config.ts no longer starts a process; drop this test");
  for (const [call] of calls) assert.ok(call.includes("windowsHide: true"), `starts a process without windowsHide: ${call}`);
});

if (failed) {
  process.exit(1);
}
console.log("\nbuild trace checks passed");
