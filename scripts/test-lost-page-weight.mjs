import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// The lost pages (not-found.tsx, error.tsx) are loaded with every route, so
// whatever they import is paid for by every page. They once took the wordmark
// from AccountMenu.tsx and brought its dialogs and the feat tables along, up
// to 90 KiB of gzip a page. scripts/check-bundle-budget.mjs says so too, but
// only after a full build, and not which import did it.
const src = path.resolve(import.meta.dirname, "../src");

function resolve(from, spec) {
  const base = spec.startsWith("@/") ? path.join(src, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : "";
  return base ? [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((file) => fs.existsSync(file) && fs.statSync(file).isFile()) : undefined;
}

// What a file loads up front: a type and a lazy import() cost nothing here.
function reach(entry) {
  const seen = new Set();
  const packages = new Set();
  const queue = [path.join(src, entry)];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    if (!/\.tsx?$/.test(file)) {
      continue;
    }
    for (const [, spec] of fs.readFileSync(file, "utf8").matchAll(/^(?:import|export)\s+(?!type\b)(?:[^"';]*?\bfrom\s+)?"([^"]+)";/gm)) {
      const next = resolve(file, spec);
      if (next) {
        queue.push(next);
      } else {
        packages.add(spec);
      }
    }
  }
  return { files: [...seen].map((file) => path.relative(src, file).replaceAll("\\", "/")), packages: [...packages] };
}

for (const entry of ["app/not-found.tsx", "app/error.tsx"]) {
  const { files, packages } = reach(entry);
  // error.tsx carries the screen, for a page that broke because a file could
  // not be fetched; not-found.tsx fetches it, or every page pays for it twice.
  assert.equal(files.includes("components/LostPage.tsx"), entry === "app/error.tsx", `${entry}: the screen itself`);
  const heavy = files.filter((file) => /^(components\/AccountMenu|lib\/(dm|srd|characters?)\/|app\/campaigns\/)/.test(file));
  assert.deepEqual(heavy, [], `${entry} ships with every page and must stay light`);
  assert.deepEqual(packages.filter((name) => name.startsWith("@radix-ui/")), [], `${entry} brings no widget library of its own`);
  console.log(`ok - ${entry} loads ${files.length} files, none of the app's own weight`);
}
