// The README's badges, drawn here and kept on the `badges` branch by the
// Badge stats workflow, so the README shows them as plain SVG files from
// raw.githubusercontent.com.
//
// Why not shields.io: GitHub shows a README image through its camo proxy,
// which gives up after about four seconds. When shields.io is slow, every
// badge it draws on request comes back as a broken image (December 2026:
// Docker pulls, server downloads and the release badge all read 504 through
// camo while the counts themselves were fine). The counts had already moved
// here: shields' own github/downloads badge paged through every release on
// each request and timed out on 70-odd server and 80-odd app releases, and
// its Docker badge counted only the image's name from before the rename.
// Here each count is summed once, with every page and both image names, and
// the badge is drawn with shields' own renderer (badge-maker) and the same
// logos (simple-icons), so it looks as it did.
//
//   node scripts/badge-stats.mjs <out dir>
//
// GITHUB_TOKEN raises the API limit. BADGE_TOOLS names a node_modules folder
// holding badge-maker and simple-icons (the workflow installs them there, to
// keep them out of the server's own dependencies); without it only the counts
// are written.
//
// A source that cannot be read keeps the count already in <out dir> (the
// .json beside each badge), so one failed request never blanks a badge.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const OWNER = "Lebbitheplow";
const SERVER_REPO = "open-game-master";
const APP_REPO = "open-game-master-client";
const IMAGES = ["lebbi/open-game-master", "lebbi/open-dungeon-master"];

const GOLD = "#d4ab3a";
const EMBER = "#e0703a";
const NIGHT = "#151229";

const out = path.resolve(process.argv[2] || "badges");
mkdirSync(out, { recursive: true });

const headers = { Accept: "application/vnd.github+json", "User-Agent": "open-game-master-badge-stats" };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

async function json(url, init) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
}

// Every asset of every release, drafts and prereleases included, since a
// beta's downloads are downloads too.
async function releaseDownloads(repo) {
  let total = 0;
  for (let page = 1; ; page += 1) {
    const releases = await json(`https://api.github.com/repos/${OWNER}/${repo}/releases?per_page=100&page=${page}`, { headers });
    for (const release of releases) {
      for (const asset of release.assets ?? []) total += Number(asset.download_count) || 0;
    }
    if (releases.length < 100) return total;
  }
}

async function dockerPulls() {
  let total = 0;
  for (const image of IMAGES) {
    const repo = await json(`https://hub.docker.com/v2/repositories/${image}/`, { headers: { "User-Agent": headers["User-Agent"] } });
    total += Number(repo.pull_count) || 0;
  }
  return total;
}

// The release marked Latest, which is the newest stable one; betas are
// prereleases and never are.
async function latestRelease(repo) {
  const release = await json(`https://api.github.com/repos/${OWNER}/${repo}/releases/latest`, { headers });
  return String(release.tag_name);
}

async function stars() {
  const repo = await json(`https://api.github.com/repos/${OWNER}/${SERVER_REPO}`, { headers });
  return metric(Number(repo.stargazers_count) || 0);
}

// shields' own short form: 776, 9.6k, 1.2M.
export function metric(count) {
  if (count < 1_000) return String(count);
  const [divisor, suffix] = count < 1_000_000 ? [1_000, "k"] : [1_000_000, "M"];
  const short = count / divisor;
  return `${short < 10 ? short.toFixed(1).replace(/\.0$/, "") : Math.round(short)}${suffix}`;
}

// Each badge the READMEs show, in their order. `read` gives the message of a
// badge that counts something; the rest say the same thing every time.
const badges = [
  { name: "docker-pulls", label: "docker pulls", logo: "siDocker", read: async () => metric(await dockerPulls()) },
  { name: "app-downloads", label: "app downloads", logo: "siGithub", read: async () => metric(await releaseDownloads(APP_REPO)) },
  { name: "server-downloads", label: "server downloads", logo: "siGithub", read: async () => metric(await releaseDownloads(SERVER_REPO)) },
  { name: "release", label: "release", read: () => latestRelease(SERVER_REPO) },
  { name: "stars", label: "stars", logo: "siGithub", read: stars },
  { name: "discord", label: "chat", message: "Discord", logo: "siDiscord", color: EMBER },
  { name: "license", label: "license", message: "MIT" },
  { name: "node", label: "node", message: "22+" },
  { name: "ruleset", label: "ruleset", message: "5e SRD 5.1" },
  { name: "runs", label: "runs", message: "fully on-device" },
  { name: "ai", label: "AI", message: "local · API · CLI agent" },
  { name: "prs", label: "PRs", message: "welcome", color: EMBER },
  // The apps' README (open-game-master-client), which also shows license
  // and prs from above.
  { name: "client-platforms", label: "platforms", message: "Windows | macOS | Linux | Android" },
  { name: "client-server", label: "server", message: "built in" },
  { name: "client-release", label: "release", read: () => latestRelease(APP_REPO) },
  { name: "client-codebase", label: "main codebase", message: "open-game-master", logo: "siGithub" },
];

function previous(name) {
  try {
    return JSON.parse(readFileSync(path.join(out, `${name}.json`), "utf8")).message;
  } catch {
    return null;
  }
}

// badge-maker and simple-icons from BADGE_TOOLS, or null to write counts only.
function renderer() {
  if (!process.env.BADGE_TOOLS) return null;
  const require = createRequire(path.join(path.resolve(process.env.BADGE_TOOLS), "badge-tools.cjs"));
  return { makeBadge: require("badge-maker").makeBadge, icons: require("simple-icons") };
}

const draw = renderer();
let failed = 0;
for (const badge of badges) {
  let message = badge.message ?? null;
  if (badge.read) {
    try {
      message = await badge.read();
      console.log(`${badge.name}: ${message}`);
    } catch (error) {
      failed += 1;
      message = previous(badge.name);
      console.warn(`${badge.name}: kept ${message ?? "nothing yet"} (${error.message})`);
    }
  }
  // No count ever read: leave the badge as it is until a run reads one.
  if (message === null) continue;
  const color = badge.color ?? GOLD;
  // The shields.io endpoint form, kept for anyone who embeds it and as the
  // count a failed read falls back on.
  const endpoint = { schemaVersion: 1, label: badge.label, message, color: color.slice(1), labelColor: NIGHT.slice(1), style: "flat-square", ...(badge.logo ? { namedLogo: badge.logo.slice(2).toLowerCase(), logoColor: color.slice(1) } : {}) };
  writeFileSync(path.join(out, `${badge.name}.json`), `${JSON.stringify(endpoint, null, 2)}\n`);
  if (!draw) continue;
  const icon = badge.logo ? draw.icons[badge.logo] : null;
  const logo = icon ? `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="${icon.path}"/></svg>`).toString("base64")}` : undefined;
  writeFileSync(path.join(out, `${badge.name}.svg`), draw.makeBadge({ label: badge.label, message, color, labelColor: NIGHT, style: "flat-square", ...(logo ? { logoBase64: logo } : {}) }));
}
if (!draw) console.warn("BADGE_TOOLS is not set: counts written, no badge drawn.");
process.exitCode = failed === badges.filter((badge) => badge.read).length ? 1 : 0;
