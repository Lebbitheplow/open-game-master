// Every Copy button goes through copyText (audit F4). navigator.clipboard
// exists only on https and localhost, and a table on a plain-http LAN
// address is a supported way to host: a button that called it directly did
// nothing there (or showed its tick over an empty clipboard), while the
// buttons that use src/lib/clipboard.ts fall back to the hidden-textarea copy
// and worked.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src/", import.meta.url));
const direct = [];
for (const entry of fs.readdirSync(src, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !/\.tsx?$/.test(entry.name)) continue;
  const file = path.join(entry.parentPath, entry.name);
  const relative = path.relative(src, file).split(path.sep).join("/");
  if (relative === "lib/clipboard.ts") continue;
  const text = fs.readFileSync(file, "utf8");
  // A comment may name the API; a call or a read of it may not.
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  if (/navigator\s*\.\s*clipboard|\bclipboard\s*\??\.\s*writeText/.test(code)) direct.push(`src/${relative}`);
}
assert.deepEqual(direct, [], "these files write to navigator.clipboard themselves: call copyText from @/lib/clipboard, which also works on a plain-http address");

// The buttons that draw a tick draw it only when the copy landed.
for (const file of ["components/CopyLine.tsx", "app/admin/AdminUsersPanel.tsx", "components/AboutDialog.tsx"]) {
  const text = fs.readFileSync(path.join(src, file), "utf8");
  assert.match(text, /copyText\(/, `${file} copies through copyText`);
  assert.doesNotMatch(text, /copyText\([^;]*\);\s*setCopied\(true\)/, `${file} shows its tick whether or not the copy landed`);
}

console.log("clipboard-sites: ok");
