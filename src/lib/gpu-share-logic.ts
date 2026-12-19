// One machine for the storyteller and ComfyUI (issue 1403).
//
// The media queue paints one picture at a time, but nothing kept a picture
// apart from the storyteller. A map or a fight's portraits are queued from
// inside a turn, so ComfyUI started while the model was still writing, and a
// turn could start while a picture was half painted. On one graphics card
// too small for both (an 8 GB card in the report, and any card the
// storyteller was sized to fill) the driver then moves each model's memory
// out for the other's, over and over: the picture froze and the storyteller
// fell from 28 tokens a second to a quarter of one.
//
// What is decided here, with no network and no clock of its own:
// - whether the storyteller and ComfyUI are on one machine, from their
//   addresses;
// - whether that machine holds both in one dedicated card's memory, which is
//   where a turn stops a picture and ComfyUI is asked to let go of its
//   models once it is done.
// A turn never waits on a picture: the picture waits, or is painted again.

// How long the storyteller must have been quiet before a picture starts. A
// turn is several calls with the engine's own work between them, and a
// picture started in one of those gaps would be painting when the next call
// begins.
export const QUIET_MS = 1_500;
// The longest a picture waits for that quiet before it is painted anyway: a
// server whose tables keep the storyteller busy without pause still gets
// its pictures, late.
export const MAX_QUIET_WAIT_MS = 180_000;
// How many times one picture is stopped for a turn. After that it is painted
// through, so a table that acts faster than its card paints still sees it.
export const MAX_YIELDS = 2;
// The longest upkeep waits for a picture being painted, as it waits for a
// turn (src/lib/dm/inference-gate.ts): delayed, never starved.
export const MAX_UPKEEP_WAIT_MS = 90_000;

// The host of an address, lowercased and without an IPv6 literal's brackets;
// "" when it will not parse.
export function hostOfUrl(url: string): string {
  const raw = (url || "").trim();
  if (!raw) return "";
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return "";
  }
}

const LOOPBACK = /^(localhost|.+\.localhost|127(\.\d{1,3}){3}|::1|0\.0\.0\.0|::)$/;

// Whether two hosts are one machine: the same name, or both this server's
// own machine, by a loopback name or one of its own addresses (`own`), so
// "localhost" beside the machine's LAN address is still one machine. Two
// different names that happen to reach one machine (two containers on one
// card) cannot be told from here and count as apart.
export function sameMachine(a: string, b: string, own: readonly string[] = []): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const here = (host: string) => LOOPBACK.test(host) || own.includes(host);
  return here(a) && here(b);
}

// How the storyteller and ComfyUI stand to each other:
// - "apart": different machines, or no storyteller of the server's own (an
//   API, an agent program). Nothing waits.
// - "machine": one machine whose memory holds both (a unified pool, or a
//   ComfyUI that said nothing of its card). Pictures wait for the
//   storyteller, and that is all.
// - "card": one machine with a dedicated graphics card. The storyteller is
//   sized to fill a card (src/lib/model-registry/hardware.ts), so a picture
//   model beside it does not fit: a turn stops a picture, and ComfyUI lets
//   go of its models when the pictures are done.
export type CardSharing = "apart" | "machine" | "card";

export function cardSharing(input: {
  // Whether the storyteller is on ComfyUI's machine.
  beside: boolean;
  // ComfyUI's card: the memory it reports and whether that is the machine's
  // own pool. Null when ComfyUI did not say.
  card: { memoryGb: number; unified: boolean } | null;
}): CardSharing {
  if (!input.beside) return "apart";
  if (!input.card || input.card.unified || input.card.memoryGb <= 0) return "machine";
  return "card";
}

// What a picture about to be painted does about the storyteller beside it.
export type QuietCheck = { wait: true; ms: number } | { wait: false };

// `busy`: a storyteller call is in flight on ComfyUI's machine. `quietMs`:
// how long since the last one ended. `waitedMs`: how long this picture has
// waited already.
export function quietCheck(
  now: { busy: boolean; quietMs: number; waitedMs: number },
  limits: { quietMs?: number; maxWaitMs?: number; pollMs?: number } = {},
): QuietCheck {
  const quietFor = limits.quietMs ?? QUIET_MS;
  const maxWait = limits.maxWaitMs ?? MAX_QUIET_WAIT_MS;
  const poll = limits.pollMs ?? 250;
  if (now.waitedMs >= maxWait) return { wait: false };
  if (now.busy) return { wait: true, ms: poll };
  if (now.quietMs >= quietFor) return { wait: false };
  return { wait: true, ms: Math.max(1, Math.min(poll, quietFor - now.quietMs)) };
}
