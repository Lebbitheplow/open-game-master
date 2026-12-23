import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { mintSession } = await import("../../src/lib/auth.ts");

// A table read as one of its members, for the suites that prove a player is
// sent nothing they should not be (test-god-favour-private,
// test-hidden-factions): the campaign's own GET routes that need
// no more than the campaign's id, found on disk so a new one is read too.
const base = path.join(import.meta.dirname, "..", "..", "src", "app", "api", "campaigns", "[campaignId]");
export const routes = fs
  .readdirSync(base, { recursive: true })
  .map(String)
  .filter((file) => path.basename(file) === "route.ts" && !file.includes("["))
  .filter((file) => /export async function GET\b/.test(fs.readFileSync(path.join(base, file), "utf8")))
  .map((file) => path.dirname(file).split(path.sep).join("/"))
  // The stream never ends; it is read below, live and replayed.
  .filter((route) => route !== "events")
  .sort();
const handlers = new Map();
for (const route of routes) {
  handlers.set(route, (await import(pathToFileURL(path.join(base, route, "route.ts")).href)).GET);
}

export async function read(world, userId, route, query = "") {
  globalThis.__odmTestToken = mintSession(userId).token;
  const url = `http://localhost/api/campaigns/${world.campaignId}${route === "." ? "" : `/${route}`}${query}`;
  const request = new Request(url, { headers: { authorization: `Bearer ${globalThis.__odmTestToken}` } });
  Object.defineProperty(request, "nextUrl", { value: new URL(url) });
  const response = await handlers.get(route)(request, { params: Promise.resolve({ campaignId: world.campaignId }) });
  return { status: response.status, text: await response.text() };
}
