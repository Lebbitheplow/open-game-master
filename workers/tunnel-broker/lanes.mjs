// Prints who has been calling the broker: per UTC day, the requests each
// signing key made and the ones that came unsigned (src/broker.js keeps the
// tally, src/signature.js explains the keys). With UNSIGNED in wrangler.toml
// set to "refuse", the unsigned count is who is being turned away: people
// still on a release from before signing, and builds that are not the
// project's.
//
// Run: OGM_BROKER_KEY=<id>.<secret> node lanes.mjs [broker address]
// The key must be one that signs anything (no @route), as the apps' is.
import { SIGNATURE_HEADER, signatureFor } from "./src/signature.js";

const base = (process.argv[2] || "https://broker.opengamemaster.com").replace(/\/+$/, "");
const signature = await signatureFor(process.env.OGM_BROKER_KEY, "GET", `${base}/lanes`);
if (!signature) {
  console.error("Set OGM_BROKER_KEY to one of the broker's CLIENT_KEYS entries (<id>.<secret>).");
  process.exit(1);
}
const response = await fetch(`${base}/lanes`, { headers: { [SIGNATURE_HEADER]: signature } });
if (!response.ok) {
  console.error(`The broker answered ${response.status}: the key is not in its CLIENT_KEYS, or is limited to one route.`);
  process.exit(1);
}
const { unsigned, days } = await response.json();
console.log(`Unsigned callers: ${unsigned === "refuse" ? "refused" : "allowed"}\n`);
for (const day of Object.keys(days).sort()) {
  const counts = days[day];
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const share = total ? Math.round(((counts.unsigned || 0) / total) * 100) : 0;
  const lanes = Object.entries(counts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([lane, count]) => `${lane} ${count}`)
    .join(", ");
  console.log(`${day}  ${String(share).padStart(3)}% unsigned  (${lanes})`);
}
