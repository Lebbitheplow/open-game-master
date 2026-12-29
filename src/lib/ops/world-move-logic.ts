import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";

// Moving a device world straight to another device with a code
// (src/lib/ops/world-move.ts). This file is the part with no database, disk
// or network: the code, what is derived from it, and the sealed frames.
//
// The code is the only thing the person carries, so everything comes out of
// it through scrypt:
//   - lookup: what the broker's registry knows the old device's address
//     under. It says nothing of the code itself.
//   - proof: what the new device shows the old one to be served.
//   - fileKey, detailsKey: what the world is sealed with. The bytes cross a
//     tunnel whose middle is not ours, and the packed world is a plain
//     database with the friends' sign-ins in it, so only the two devices
//     that know the code may read it.
// Twelve characters of 31 are 59 bits, each guess costing a scrypt run, and
// the code is good for one move.

export const MOVE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const MOVE_CODE_LENGTH = 12;
export const FRAME_BYTES = 1024 * 1024;
const TAG_BYTES = 16;
const NONCE_BYTES = 12;
const SALT = "open-game-master:world-move:1";

export type MoveKeys = { lookup: string; proof: string; fileKey: Buffer; detailsKey: Buffer };

// One of the two apps, as it introduces itself to the other during a move.
export type MoveDevice = { id: string; name: string };

export type MoveCounts = { campaigns: number; users: number; messages: number; files: number };

// What the old device says of the world before any of it is sent.
export type MoveDetails = {
  bytes: number;
  sha256: string;
  serverVersion: string;
  createdAt: string;
  owner: string;
  // When somebody last played in it, "" for a world nobody has yet.
  lastPlayed: string;
  counts: MoveCounts;
  // The old device's addresses on its own network, tried before the tunnel.
  lanOrigins: string[];
  // Per room code, the secret that claims it in the broker's registry. With
  // it the new device can point the same codes at itself, so a friend's
  // code and their app's saved table go on working.
  tableSecrets: Record<string, string>;
  // The old device, and a key the two apps may keep to move the world again
  // without a code (the client's src/shared/remembered-devices.ts).
  device: (MoveDevice & { key: string }) | null;
};

export function mintMoveCode(): string {
  let code = "";
  for (let i = 0; i < MOVE_CODE_LENGTH; i += 1) code += MOVE_ALPHABET[randomInt(MOVE_ALPHABET.length)];
  return code;
}

// A code as a person types it: any case, with or without the dashes.
export function parseMoveCode(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 60) return null;
  const code = raw.toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== MOVE_CODE_LENGTH) return null;
  return [...code].every((char) => MOVE_ALPHABET.includes(char)) ? code : null;
}

export function deriveMoveKeys(code: string): Promise<MoveKeys> {
  return new Promise((resolve, reject) => {
    // 32 MB and well under a second on a phone.
    scrypt(code, SALT, 32 * 3 + 12, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, out) => {
      if (error) return reject(error);
      let lookup = "";
      for (const byte of out.subarray(96, 108)) lookup += MOVE_ALPHABET[byte % MOVE_ALPHABET.length];
      resolve({
        fileKey: Buffer.from(out.subarray(0, 32)),
        detailsKey: Buffer.from(out.subarray(32, 64)),
        proof: Buffer.from(out.subarray(64, 96)).toString("base64url"),
        lookup,
      });
    });
  });
}

export function proofMatches(expected: string, given: string | null): boolean {
  if (!given) return false;
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(given).digest();
  return timingSafeEqual(a, b);
}

export function frameCount(bytes: number): number {
  return Math.ceil(bytes / FRAME_BYTES);
}

// How long frame `index` is once sealed.
export function sealedFrameBytes(index: number, bytes: number): number {
  return Math.min(FRAME_BYTES, bytes - index * FRAME_BYTES) + TAG_BYTES;
}

// How much is sent from frame `from` to the end.
export function sealedBytesFrom(from: number, bytes: number): number {
  return bytes - from * FRAME_BYTES + (frameCount(bytes) - from) * TAG_BYTES;
}

// What one packed world is sealed with: the code's key, bound to that file.
// Two devices that remember each other work the code out from an ask, and an
// ask answered again after a restart leads to the same code for a world packed
// anew: under the code's key alone the same nonces would seal two files.
export function frameKey(fileKey: Buffer, sha256: string): Buffer {
  return createHmac("sha256", fileKey).update(`frames of ${sha256}`).digest();
}

// The frame's number is its nonce: a key seals one file only, and a frame
// asked for again after a dropped connection is the same bytes again. Its
// number and the count are bound in, so frames cannot be moved about, left
// out or cut off at the end.
function frameParts(index: number, count: number): { nonce: Buffer; bound: Buffer } {
  const nonce = Buffer.alloc(NONCE_BYTES);
  nonce.writeBigUInt64BE(BigInt(index), 4);
  return { nonce, bound: Buffer.from(`frame ${index} of ${count}`) };
}

export function sealFrame(key: Buffer, index: number, count: number, plain: Buffer): Buffer {
  const { nonce, bound } = frameParts(index, count);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(bound);
  return Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

export function openFrame(key: Buffer, index: number, count: number, sealed: Buffer): Buffer {
  const { nonce, bound } = frameParts(index, count);
  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAAD(bound);
  decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
  return Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - TAG_BYTES)), decipher.final()]);
}

// `bound` says which way it goes, so neither side can be sent its own words.
function sealJson(key: Buffer, bound: string, value: unknown): string {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(bound));
  return Buffer.concat([nonce, cipher.update(JSON.stringify(value), "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64");
}

// Null when the bytes are not that, whatever is wrong.
function openJson(key: Buffer, bound: string, sealed: unknown): unknown {
  if (typeof sealed !== "string" || sealed.length > 1024 * 1024) return null;
  try {
    const bytes = Buffer.from(sealed, "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, NONCE_BYTES));
    decipher.setAAD(Buffer.from(bound));
    decipher.setAuthTag(bytes.subarray(bytes.length - TAG_BYTES));
    const plain = Buffer.concat([decipher.update(bytes.subarray(NONCE_BYTES, bytes.length - TAG_BYTES)), decipher.final()]);
    return JSON.parse(plain.toString("utf8"));
  } catch {
    return null;
  }
}

export function sealDetails(key: Buffer, details: MoveDetails): string {
  return sealJson(key, "details", details);
}

const count = (value: unknown) => (Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : 0);
const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

export function openDetails(key: Buffer, sealed: unknown): MoveDetails | null {
  const raw = openJson(key, "details", sealed) as Partial<MoveDetails> | null;
  if (!raw || !count(raw.bytes) || !/^[0-9a-f]{64}$/.test(text(raw.sha256, 64))) return null;
  return {
    bytes: count(raw.bytes),
    sha256: text(raw.sha256, 64),
    serverVersion: text(raw.serverVersion, 40),
    createdAt: text(raw.createdAt, 40),
    owner: text(raw.owner, 80),
    lastPlayed: text(raw.lastPlayed, 40),
    counts: {
      campaigns: count(raw.counts?.campaigns),
      users: count(raw.counts?.users),
      messages: count(raw.counts?.messages),
      files: count(raw.counts?.files),
    },
    lanOrigins: Array.isArray(raw.lanOrigins) ? raw.lanOrigins.filter(isLanOrigin).slice(0, 4) : [],
    tableSecrets: cleanTableSecrets(raw.tableSecrets),
    device: cleanKeyedDevice(raw.device),
  };
}

// The new device's name for itself, told with its "done".
export function sealDevice(key: Buffer, device: MoveDevice): string {
  return sealJson(key, "device", device);
}

export function openDevice(key: Buffer, sealed: unknown): MoveDevice | null {
  return cleanDevice(openJson(key, "device", sealed));
}

export function cleanDevice(raw: unknown): MoveDevice | null {
  const { id, name } = (raw ?? {}) as { id?: unknown; name?: unknown };
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(id) || typeof name !== "string") return null;
  const shown = name.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 40);
  return shown ? { id, name: shown } : null;
}

export function cleanKeyedDevice(raw: unknown): MoveDetails["device"] {
  const device = cleanDevice(raw);
  const key = (raw as { key?: unknown } | null)?.key;
  return device && typeof key === "string" && /^[A-Za-z0-9_-]{32,64}$/.test(key) ? { ...device, key } : null;
}

export function cleanTableSecrets(raw: unknown): Record<string, string> {
  const kept: Record<string, string> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return kept;
  for (const [code, secret] of Object.entries(raw)) {
    // The registry's own shapes (workers/tunnel-broker/src/broker.js).
    if (/^[A-HJ-NP-Z2-9]{4,12}$/.test(code) && typeof secret === "string" && /^[\x21-\x7e]{16,128}$/.test(secret)) kept[code] = secret;
  }
  return kept;
}

// A campaign as the new device has it, for the old one to compare: `last` is
// the newest thing played in it there, null when nothing has been.
export type CampaignMark = { id: string; last: string | null };

// What the old device's world makes of such a campaign: it is not in it, it
// has everything played there, or it lacks some of that.
export type CampaignStanding = "absent" | "held" | "lacking";

// `null` for an answer that leaves a campaign out: not knowing is never
// taken for "nothing is lost".
export function readStandings(raw: unknown, marks: readonly CampaignMark[]): CampaignStanding[] | null {
  if (!Array.isArray(raw) || raw.length !== marks.length) return null;
  return raw.every((entry) => entry === "absent" || entry === "held" || entry === "lacking") ? raw : null;
}

// http on a private IPv4 address: the only plain address a move is fetched
// from.
export function isLanOrigin(raw: unknown): raw is string {
  return (
    typeof raw === "string" &&
    /^http:\/\/(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}:\d{1,5}$/.test(raw)
  );
}

// Where the new device may fetch from: a tunnel, or this network.
export function isMoveOrigin(raw: unknown): raw is string {
  if (isLanOrigin(raw)) return true;
  if (typeof raw !== "string" || raw.length > 300) return false;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && url.origin === raw;
  } catch {
    return false;
  }
}
