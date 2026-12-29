import fs from "node:fs";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { compareVersions } from "@/lib/build-info";
import { getDatabase, nowIso } from "@/lib/db/core";
import { listRunningAiTurns } from "@/lib/db/dm-turns";
import { setMovePause } from "@/lib/maintenance";
import {
  WorldArchiveError,
  beginJob,
  commitWorldImport,
  currentWorldJob,
  discardWorldTransfer,
  freeBytes,
  ownerOf,
  runCheck,
  runExport,
  worldTransferDir,
  type WorldJob,
} from "@/lib/ops/world-archive";
import {
  FRAME_BYTES,
  cleanDevice,
  cleanKeyedDevice,
  cleanTableSecrets,
  deriveMoveKeys,
  frameCount,
  frameKey,
  isLanOrigin,
  isMoveOrigin,
  mintMoveCode,
  openDetails,
  openDevice,
  openFrame,
  parseMoveCode,
  proofMatches,
  readStandings,
  sealDetails,
  sealDevice,
  sealFrame,
  sealedBytesFrom,
  sealedFrameBytes,
  type CampaignMark,
  type CampaignStanding,
  type MoveDetails,
  type MoveDevice,
  type MoveKeys,
} from "@/lib/ops/world-move-logic";
import { currentBuild } from "@/lib/update-check";

// Moving a device world straight to the player's other device, with a code
// instead of a file. The two servers talk to each other; the apps around
// them only carry the code and open the way (a tunnel, the Wi-Fi).
//
//   - The old device (offerWorldMove) puts play on hold, packs the world as
//     an export with the friends' sign-ins left in, and serves it sealed
//     under /api/world-move to whoever knows the code. Nothing is given up
//     until the new device says the world is in place there.
//   - The new device (findWorldMove, takeWorldMove) reads what the world
//     holds, and after the person's yes fetches it frame by frame, picking
//     up where a dropped connection left it. The archive then goes through
//     the same check and swap as an imported file.
//
// Both halves live in memory: closing either app before the end calls the
// move off, and the old device still has its world.

// How long a code waits for the other device, and how long the other device
// may go quiet, before the old one takes its world back.
export const MOVE_WAIT_MS = 10 * 60_000;
// How long a turn being told may take to finish before the world is packed.
// One still running after it is picked up on the new device, as after any
// restart (src/lib/dm/restart-recovery.ts).
const TURN_WAIT_MS = 60_000;
const WRONG_PROOFS_PER_MINUTE = 30;

export type MoveState = "packing" | "ready" | "sending" | "sent" | "moved" | "expired" | "unsure" | "failed";

export type MoveView = {
  state: MoveState;
  phase: string;
  code: string;
  lookup: string;
  bytes: number;
  sentBytes: number;
  expiresAt: string;
  error: string;
  // The device that took the world, once it has said so.
  device: MoveDevice | null;
};

type Offer = {
  state: MoveState;
  job: WorldJob;
  code: string;
  keys: MoveKeys;
  tableSecrets: Record<string, string>;
  lanOrigins: string[];
  // This device, as the other one is told of it.
  self: MoveDetails["device"];
  // The other one, by its own word.
  taker: MoveDevice | null;
  file: string;
  details: MoveDetails | null;
  sent: number;
  // The one device the world is being sent to, once one has asked for it.
  receiver: string;
  heardAt: number;
  error: string;
  timer: ReturnType<typeof setInterval>;
};

type Receive = {
  code: string;
  keys: MoveKeys;
  origins: string[];
  details: MoveDetails;
  name: string;
  stop: AbortController;
};

declare global {
  var __odmMoveOffer: Offer | undefined;
  var __odmMoveReceive: Receive | undefined;
  var __odmMoveReceiver: string | undefined;
  var __odmMoveWrong: { from: number; count: number } | undefined;
}

// ---------- what has been played ----------

// Play is what people and the storyteller said. A system line can be the
// world's own housekeeping, as when it starts again.
const PLAYED = `author_type IN ('player', 'dm')`;

type PlayedCampaign = CampaignMark & { title: string; at: string };

function playedCampaigns(): PlayedCampaign[] {
  return getDatabase()
    .prepare(
      `SELECT c.id, c.title, m.id AS last, COALESCE(m.created_at, '') AS at
       FROM campaigns c LEFT JOIN campaign_messages m
         ON m.campaign_id = c.id
         AND m.seq = (SELECT MAX(seq) FROM campaign_messages WHERE campaign_id = c.id AND ${PLAYED})
       ORDER BY at DESC, c.id`,
    )
    .all() as PlayedCampaign[];
}

// The old device's answer about the new one's campaigns. Two copies of one
// world can both have been played, so the later date settles nothing: what
// counts is whether the last thing played there is in the world here.
export function compareCampaigns(marks: readonly CampaignMark[]): CampaignStanding[] {
  const db = getDatabase();
  const known = db.prepare(`SELECT 1 FROM campaigns WHERE id = ?`);
  const holds = db.prepare(`SELECT 1 FROM campaign_messages WHERE campaign_id = ? AND id = ?`);
  return marks.map(({ id, last }) => {
    if (!known.get(id)) return "absent";
    return last === null || holds.get(id, last) ? "held" : "lacking";
  });
}

// ---------- the old device ----------

function waiting(offer: Offer): boolean {
  return offer.state === "ready" || offer.state === "sending" || offer.state === "sent";
}

// Takes the world back when nobody came for it. A world sent whole to a
// device that then went quiet may be in place there, so play stays on hold
// until the person says which it is.
function settle(offer: Offer, now = Date.now()): void {
  if (!waiting(offer) || now - offer.heardAt < MOVE_WAIT_MS) return;
  if (offer.state === "sent") {
    offer.state = "unsure";
    dropArchive(offer);
    return;
  }
  offer.state = "expired";
  release(offer);
}

function dropArchive(offer: Offer): void {
  clearInterval(offer.timer);
  if (offer.file) fs.rmSync(offer.file, { force: true });
}

function release(offer: Offer): void {
  dropArchive(offer);
  setMovePause(false);
}

export function currentMove(): MoveView | null {
  const offer = globalThis.__odmMoveOffer;
  if (!offer) return null;
  settle(offer);
  const bytes = offer.details?.bytes ?? 0;
  return {
    state: offer.state,
    phase: offer.state === "packing" ? offer.job.phase : "",
    code: offer.code,
    lookup: offer.keys.lookup,
    bytes,
    sentBytes: Math.min(bytes, offer.sent * FRAME_BYTES),
    expiresAt: waiting(offer) ? new Date(offer.heardAt + MOVE_WAIT_MS).toISOString() : "",
    error: offer.error,
    device: offer.taker,
  };
}

async function turnsFinished(job: WorldJob): Promise<void> {
  const deadline = Date.now() + TURN_WAIT_MS;
  while (listRunningAiTurns().length > 0 && Date.now() < deadline) {
    job.phase = "Waiting for the story to finish its turn";
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

async function pack(offer: Offer): Promise<void> {
  await turnsFinished(offer.job);
  const packed = await runExport(offer.job, { friendsSignedIn: true });
  // Under a name of its own, so an export or an import started meanwhile
  // does not clear it away.
  const file = path.join(worldTransferDir(), `move-${randomBytes(8).toString("hex")}.tar.gz`);
  await fs.promises.rename(path.join(worldTransferDir(), packed.name), file);
  if (globalThis.__odmMoveOffer !== offer) {
    fs.rmSync(file, { force: true });
    return;
  }
  offer.file = file;
  offer.details = {
    bytes: packed.bytes,
    sha256: packed.sha256,
    serverVersion: currentBuild().version,
    createdAt: nowIso(),
    owner: ownerOf(getDatabase())?.username ?? "",
    lastPlayed: playedCampaigns()[0]?.at ?? "",
    counts: packed.counts,
    lanOrigins: offer.lanOrigins,
    tableSecrets: offer.tableSecrets,
    device: offer.self,
  };
  offer.heardAt = Date.now();
  offer.state = "ready";
}

// `code` is given when the two apps agreed on one between themselves, as
// devices that remember each other do; otherwise one is made up to be read
// off the screen.
export async function offerWorldMove(input: {
  tableSecrets: unknown;
  lanOrigins: unknown;
  code?: unknown;
  device?: unknown;
}): Promise<MoveView> {
  const before = globalThis.__odmMoveOffer;
  if (before && (before.state === "packing" || waiting(before))) {
    throw new WorldArchiveError("This world is already being moved.", 409);
  }
  const code = input.code === undefined ? mintMoveCode() : parseMoveCode(input.code);
  if (!code) throw new WorldArchiveError(NOT_A_CODE);
  const keys = await deriveMoveKeys(code);
  const job = beginJob("export");
  setMovePause(true);
  const offer: Offer = {
    state: "packing",
    job,
    code,
    keys,
    tableSecrets: cleanTableSecrets(input.tableSecrets),
    lanOrigins: Array.isArray(input.lanOrigins) ? input.lanOrigins.filter(isLanOrigin).slice(0, 4) : [],
    self: cleanKeyedDevice(input.device),
    taker: null,
    file: "",
    details: null,
    sent: 0,
    receiver: "",
    heardAt: Date.now(),
    error: "",
    timer: setInterval(() => settle(offer), 15_000),
  };
  offer.timer.unref();
  globalThis.__odmMoveOffer = offer;
  pack(offer)
    .catch((error) => {
      offer.error = error instanceof Error ? error.message : "The world could not be packed.";
      offer.state = "failed";
      if (globalThis.__odmMoveOffer === offer) release(offer);
      console.error("[world-move] packing failed", error);
    })
    .finally(() => {
      job.done = true;
    });
  return currentMove()!;
}

// Called off, or answered "no, it did not arrive": the world plays on here.
// Also what "use it here anyway" asks after a move.
export function withdrawWorldMove(): void {
  const offer = globalThis.__odmMoveOffer;
  globalThis.__odmMoveOffer = undefined;
  if (offer) release(offer);
  else setMovePause(false);
}

// The new device has the world, by its own word or the person's.
export function confirmWorldMoved(): void {
  const offer = globalThis.__odmMoveOffer;
  if (!offer || (offer.state !== "sent" && offer.state !== "unsure" && offer.state !== "moved")) {
    throw new WorldArchiveError("The world has not been sent.", 409);
  }
  dropArchive(offer);
  offer.state = "moved";
}

export type Served = { ok: true; offer: Offer; details: MoveDetails } | { ok: false; status: number; error: string };

const NOT_A_CODE = "That is not a move code. It is 12 letters and numbers.";
const GONE = "This code is not good any more. Make a new one on the other device.";

// The offer a request from the other device is about. A wrong proof and no
// offer read the same; wrong ones are also slowed down, while the right one
// always gets through, so nobody can lock the real device out.
export function servedMove(proof: string | null, receiver: string | null): Served {
  const offer = globalThis.__odmMoveOffer;
  if (offer) settle(offer);
  if (!offer || !offer.details || !proofMatches(offer.keys.proof, proof)) {
    const now = Date.now();
    const wrong = globalThis.__odmMoveWrong;
    if (!wrong || now - wrong.from > 60_000) globalThis.__odmMoveWrong = { from: now, count: 1 };
    else if ((wrong.count += 1) > WRONG_PROOFS_PER_MINUTE) return { ok: false, status: 429, error: "Too many tries. Wait a minute." };
    return { ok: false, status: 404, error: GONE };
  }
  if (!waiting(offer) && offer.state !== "moved" && offer.state !== "unsure") return { ok: false, status: 404, error: GONE };
  if (!receiver || (offer.receiver && offer.receiver !== receiver)) {
    return { ok: false, status: 409, error: "Another device is already using this code. Make a new one on the device that has the world." };
  }
  offer.heardAt = Date.now();
  return { ok: true, offer, details: offer.details };
}

export function moveHello(served: Extract<Served, { ok: true }>): { sealed: string } {
  return { sealed: sealDetails(served.offer.keys.detailsKey, served.details) };
}

// The packed world from frame `from` on, sealed as it is read.
export async function moveStream(
  served: Extract<Served, { ok: true }>,
  receiver: string,
  from: number,
): Promise<{ body: ReadableStream<Uint8Array>; length: number }> {
  const { offer, details } = served;
  const frames = frameCount(details.bytes);
  if (!waiting(offer)) throw new WorldArchiveError(GONE, 404);
  if (!Number.isSafeInteger(from) || from < 0 || from >= frames) throw new WorldArchiveError("No such part of the world.", 400);
  // Taken before anything is waited for: two devices asking in the same
  // moment both passed the check in servedMove.
  offer.receiver = receiver;
  const handle = await fs.promises.open(offer.file, "r");
  if (offer.state === "ready") offer.state = "sending";
  const key = frameKey(offer.keys.fileKey, details.sha256);
  let index = from;
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          if (!waiting(offer)) throw new Error("The move was called off.");
          const plain = Buffer.alloc(sealedFrameBytes(index, details.bytes) - 16);
          let filled = 0;
          while (filled < plain.length) {
            const { bytesRead } = await handle.read(plain, filled, plain.length - filled, index * FRAME_BYTES + filled);
            if (!bytesRead) throw new Error("The packed world ended early.");
            filled += bytesRead;
          }
          controller.enqueue(sealFrame(key, index, frames, plain));
          index += 1;
          offer.sent = Math.max(offer.sent, index);
          offer.heardAt = Date.now();
          if (index === frames) {
            if (offer.state === "sending") offer.state = "sent";
            await handle.close();
            controller.close();
          }
        } catch (error) {
          await handle.close().catch(() => undefined);
          controller.error(error);
        }
      },
      async cancel() {
        await handle.close().catch(() => undefined);
      },
    },
    { highWaterMark: 0 },
  );
  return { body, length: sealedBytesFrom(from, details.bytes) };
}

// The other device's last word: the world is in place there ("done"), or the
// person decided against it ("release") and the code is good again.
export function moveAnswered(served: Extract<Served, { ok: true }>, action: "done" | "release", device?: string): void {
  const { offer } = served;
  if (action === "done") {
    confirmWorldMoved();
    offer.taker = openDevice(offer.keys.detailsKey, device) ?? offer.taker;
    return;
  }
  if (!waiting(offer)) return;
  offer.receiver = "";
  offer.sent = 0;
  offer.state = "ready";
}

// ---------- the new device ----------

const UNREACHABLE = "Could not reach the other device. Keep its app open on the code, check that both devices are online, then try again.";
const HELLO_TIMEOUT_MS = 10_000;
const LAN_TIMEOUT_MS = 2_500;
const STALL_MS = 30_000;
const FAILURES_ALLOWED = 8;

// This process, to the old device: the one that asked first keeps the code.
function receiverId(): string {
  return (globalThis.__odmMoveReceiver ??= randomBytes(16).toString("hex"));
}

function moveHeaders(keys: MoveKeys): Record<string, string> {
  return { "x-move-proof": keys.proof, "x-move-receiver": receiverId() };
}

class MoveRefused extends WorldArchiveError {}

async function refusalOf(response: Response): Promise<MoveRefused> {
  const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
  return new MoveRefused(typeof body?.error === "string" ? body.error.slice(0, 300) : GONE, response.status);
}

async function hello(origin: string, keys: MoveKeys, timeoutMs: number): Promise<MoveDetails> {
  const response = await fetch(`${origin}/api/world-move`, {
    headers: moveHeaders(keys),
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if ([404, 409, 429].includes(response.status)) throw await refusalOf(response);
  if (!response.ok) throw new Error(`answered ${response.status}`);
  const details = openDetails(keys.detailsKey, ((await response.json()) as { sealed?: unknown })?.sealed);
  if (!details) throw new Error("answered with something else");
  return details;
}

export async function moveLookup(rawCode: unknown): Promise<string> {
  const code = parseMoveCode(rawCode);
  if (!code) throw new WorldArchiveError(NOT_A_CODE);
  return (await deriveMoveKeys(code)).lookup;
}

export type FoundMove = Pick<MoveDetails, "bytes" | "serverVersion" | "createdAt" | "owner" | "lastPlayed" | "counts"> & {
  name: string;
  nearby: boolean;
  // What this device's own world holds now, which the move replaces: all its
  // campaigns, those that are nowhere else (onlyHere), and those the coming
  // world has too but without what was last played here (ahead).
  replaces: { campaigns: number; onlyHere: number; ahead: { title: string; lastPlayed: string }[] };
};

const COMPARED_AT_ONCE = 200;

async function askStandings(origins: readonly string[], keys: MoveKeys, marks: readonly CampaignMark[]): Promise<CampaignStanding[]> {
  const standings: CampaignStanding[] = [];
  for (let from = 0; from < marks.length; from += COMPARED_AT_ONCE) {
    const part = marks.slice(from, from + COMPARED_AT_ONCE);
    let answer: CampaignStanding[] | null = null;
    for (const origin of origins) {
      const response = await fetch(`${origin}/api/world-move`, {
        method: "POST",
        headers: { ...moveHeaders(keys), "content-type": "application/json" },
        body: JSON.stringify({ action: "compare", campaigns: part }),
        redirect: "error",
        signal: AbortSignal.timeout(HELLO_TIMEOUT_MS),
      }).catch(() => null);
      if (!response?.ok) continue;
      const body = (await response.json().catch(() => null)) as { standings?: unknown } | null;
      answer = readStandings(body?.standings, part);
      if (answer) break;
    }
    // Never guessed: the person decides on it what is replaced.
    if (!answer) throw new WorldArchiveError(UNREACHABLE, 502);
    standings.push(...answer);
  }
  return standings;
}

async function whatItReplaces(origins: readonly string[], keys: MoveKeys): Promise<FoundMove["replaces"]> {
  const ours = playedCampaigns();
  const standings = await askStandings(origins, keys, ours.map(({ id, last }) => ({ id, last })));
  return {
    campaigns: ours.length,
    onlyHere: standings.filter((standing) => standing === "absent").length,
    ahead: ours.filter((_, index) => standings[index] === "lacking").map(({ title, at }) => ({ title, lastPlayed: at })),
  };
}

// Asks the old device what its world holds. `origins` are where the app was
// told it may be: the code's address in the registry, or those in the QR.
export async function findWorldMove(input: { code: unknown; origins: unknown }): Promise<FoundMove> {
  const code = parseMoveCode(input.code);
  if (!code) throw new WorldArchiveError(NOT_A_CODE);
  if (globalThis.__odmMoveOffer && ["packing", "ready", "sending", "sent"].includes(currentMove()?.state ?? "")) {
    throw new WorldArchiveError("This device is sending its own world. Cancel that first.", 409);
  }
  const keys = await deriveMoveKeys(code);
  const given = (Array.isArray(input.origins) ? input.origins : []).filter(isMoveOrigin).slice(0, 6);
  // This network first: faster, and it costs nobody any data.
  const tried = [...new Set(given)].sort((a, b) => Number(isLanOrigin(b)) - Number(isLanOrigin(a)));
  let details: MoveDetails | null = null;
  let refused: MoveRefused | null = null;
  const reached: string[] = [];
  for (const origin of tried) {
    try {
      details = await hello(origin, keys, isLanOrigin(origin) ? LAN_TIMEOUT_MS : HELLO_TIMEOUT_MS);
      reached.push(origin);
      break;
    } catch (error) {
      if (error instanceof MoveRefused) refused = error;
    }
  }
  if (!details) {
    throw refused ?? new WorldArchiveError(UNREACHABLE, 502);
  }
  // The registry only knows the tunnel; the old device says where it is on
  // its own network, which may be this one too.
  if (!isLanOrigin(reached[0])) {
    for (const origin of details.lanOrigins) {
      if (await hello(origin, keys, LAN_TIMEOUT_MS).then(() => true, () => false)) {
        reached.unshift(origin);
        break;
      }
    }
  }
  const origins = [...new Set([...reached, ...tried.filter((origin) => origin.startsWith("https:"))])];
  const ours = currentBuild().version;
  if (details.serverVersion && ours && compareVersions(details.serverVersion, ours) > 0) {
    throw new WorldArchiveError(`The other device has a newer Open Game Master (${details.serverVersion}). Update the app here, then try again.`, 409);
  }
  const need = details.bytes * 3 + 64 * 1024 * 1024;
  await fs.promises.mkdir(worldTransferDir(), { recursive: true });
  if ((await freeBytes(worldTransferDir())) < need) {
    throw new WorldArchiveError(`This world needs about ${Math.ceil(need / 1024 ** 2)} MB free on this device.`, 507);
  }
  const replaces = await whatItReplaces(origins, keys);
  const name = `import-${randomBytes(8).toString("hex")}.tar.gz`;
  globalThis.__odmMoveReceive?.stop.abort();
  globalThis.__odmMoveReceive = { code, keys, origins, details, name, stop: new AbortController() };
  return {
    name,
    nearby: isLanOrigin(origins[0]),
    bytes: details.bytes,
    serverVersion: details.serverVersion,
    createdAt: details.createdAt,
    owner: details.owner,
    lastPlayed: details.lastPlayed,
    counts: details.counts,
    replaces,
  };
}

// Whole sealed frames from `from` on, as the connection brings them.
async function* fetchFrames(receive: Receive, origin: string, from: number): AsyncGenerator<Buffer> {
  const { keys, details, stop } = receive;
  const quiet = new AbortController();
  let timer = setTimeout(() => quiet.abort(), STALL_MS);
  try {
    const response = await fetch(`${origin}/api/world-move/file?from=${from}`, {
      headers: moveHeaders(keys),
      redirect: "error",
      signal: AbortSignal.any([stop.signal, quiet.signal]),
    });
    if ([404, 409, 429].includes(response.status)) throw await refusalOf(response);
    if (!response.ok || !response.body) throw new Error(`answered ${response.status}`);
    const frames = frameCount(details.bytes);
    let index = from;
    let parts: Buffer[] = [];
    let held = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      clearTimeout(timer);
      timer = setTimeout(() => quiet.abort(), STALL_MS);
      parts.push(Buffer.from(chunk));
      held += chunk.length;
      while (index < frames && held >= sealedFrameBytes(index, details.bytes)) {
        const all = Buffer.concat(parts, held);
        const size = sealedFrameBytes(index, details.bytes);
        yield all.subarray(0, size);
        parts = [all.subarray(size)];
        held -= size;
        index += 1;
      }
      // Nothing more is owed, whatever else the line goes on sending.
      if (index >= frames) return;
    }
  } finally {
    clearTimeout(timer);
    quiet.abort();
  }
}

async function download(receive: Receive, job: WorldJob): Promise<void> {
  const { details, keys, origins, stop } = receive;
  const frames = frameCount(details.bytes);
  const key = frameKey(keys.fileKey, details.sha256);
  const hash = createHash("sha256");
  const handle = await fs.promises.open(path.join(worldTransferDir(), receive.name), "w");
  let next = 0;
  let failures = 0;
  try {
    while (next < frames) {
      try {
        for await (const sealed of fetchFrames(receive, origins[failures % origins.length], next)) {
          const plain = openFrame(key, next, frames, sealed);
          // No other try helps a disk that takes no more, and the other
          // device is not what was lost.
          await handle.writeFile(plain).catch((error: NodeJS.ErrnoException) => {
            throw new WorldArchiveError(error.code === "ENOSPC" ? "This device ran out of space for the world. Free some, then try again." : "The world could not be saved on this device.", 507);
          });
          hash.update(plain);
          next += 1;
          failures = 0;
          job.phase = `Downloading: ${Math.floor((next / frames) * 100)}%`;
        }
        if (next < frames) throw new Error("the connection ended early");
      } catch (error) {
        if (stop.signal.aborted) throw new WorldArchiveError("The move was called off.", 409);
        if (error instanceof WorldArchiveError && error.status !== 429) throw error;
        failures += 1;
        if (failures > FAILURES_ALLOWED) {
          throw new WorldArchiveError("Lost the other device. Keep both apps open and on screen, then try again with the same code.", 502);
        }
        await new Promise((resolve) => setTimeout(resolve, Math.min(250 * 2 ** failures, 15_000)));
      }
    }
  } finally {
    await handle.close();
  }
  if (hash.digest("hex") !== details.sha256) throw new WorldArchiveError("The world arrived damaged. Try again.");
}

// Fetches the world found under `name` and checks it as an import is; the
// commit then swaps it in.
export function takeWorldMove(name: string): WorldJob {
  const receive = globalThis.__odmMoveReceive;
  if (!receive || receive.name !== name) throw new WorldArchiveError("Enter the code again.", 409);
  const job = beginJob("receive");
  download(receive, job)
    .then(async () => {
      job.preview = await runCheck(job, name);
      if (receive.stop.signal.aborted) throw new WorldArchiveError("The move was called off.", 409);
      job.phase = "Ready";
    })
    .catch((error) => {
      job.preview = null;
      job.error = error instanceof Error ? error.message : "The world could not be fetched.";
      fs.rmSync(path.join(worldTransferDir(), name), { force: true });
      if (!(error instanceof WorldArchiveError)) console.error("[world-move] receiving failed", error);
    })
    .finally(() => {
      job.done = true;
    });
  return job;
}

async function tell(receive: Receive, action: "done" | "release", tries: number, device: MoveDevice | null = null): Promise<boolean> {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const response = await fetch(`${receive.origins[attempt % receive.origins.length]}/api/world-move`, {
      method: "POST",
      headers: { ...moveHeaders(receive.keys), "content-type": "application/json" },
      body: JSON.stringify({ action, ...(device ? { device: sealDevice(receive.keys.detailsKey, device) } : {}) }),
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    }).catch(() => null);
    if (response?.ok) return true;
  }
  return false;
}

export type CommittedMove = {
  owner: string;
  // For the app to keep, so the friends' room codes lead here from now on.
  tableSecrets: Record<string, string>;
  // Whether the old device heard, and has closed its copy.
  told: boolean;
  // The old device, for the app to remember if the person wants it to.
  device: MoveDetails["device"];
};

// Swaps the fetched world in, then tells the old device it may let go. In
// that order: until the world is in place here, the old copy is the only
// one there is.
export async function commitWorldMove(name: string, ownerPassword: string, self?: unknown): Promise<CommittedMove> {
  const receive = globalThis.__odmMoveReceive;
  if (!receive || receive.name !== name) throw new WorldArchiveError("Enter the code again.", 409);
  const { owner } = await commitWorldImport(name, ownerPassword);
  globalThis.__odmMoveReceive = undefined;
  const { tableSecrets, device } = receive.details;
  return { owner, tableSecrets, device, told: await tell(receive, "done", 4, cleanDevice(self)) };
}

// The person decided against it, or a try failed: whatever is under way
// stops, and the code can be used again.
export async function leaveWorldMove(): Promise<void> {
  const receive = globalThis.__odmMoveReceive;
  if (!receive) return;
  globalThis.__odmMoveReceive = undefined;
  receive.stop.abort();
  const deadline = Date.now() + 30_000;
  while (currentWorldJob() && !currentWorldJob()!.done && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await discardWorldTransfer().catch(() => undefined);
  await tell(receive, "release", 1);
}
