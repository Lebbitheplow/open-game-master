import { readFile } from "node:fs/promises";
import path from "node:path";
import { getGlobalConfig } from "@/lib/app-config";
import { campaignSeats, capsFor, getCampaignById, listMembers, type Campaign } from "@/lib/db/campaigns";
import { getDiscordLink, getRecapPost, listQueuedRecapPosts, markWebhookGone, recordDiscordPost, saveRecapPost, webhookId, type RecapPost } from "@/lib/db/discord";
import { listMessagesInSeqRange } from "@/lib/db/messages";
import { notifyUsers } from "@/lib/db/notifications";
import { postToDiscord, type DiscordFile } from "@/lib/discord/discord";
import { MAX_ATTACHMENT_BYTES } from "@/lib/discord/discord-logic";
import { nextRetryMs, recapLink, recapPostAction, sessionRecapPayload, type RecapPostAction, type RecapPostState } from "@/lib/discord/recap-post-logic";
import { getSessionRecap, onSessionRecapReady } from "@/lib/dm/session-recap";
import { hasHumanDm } from "@/lib/dm/viewer";
import { publishEphemeral } from "@/lib/events";
import { safeNetworkInterfaces } from "@/lib/network-interfaces";
import { livePublicUrl } from "@/lib/server-address";
import { serverEnv } from "@/lib/server-env";
import { isGeneratedImagePath } from "@/lib/uploads";
import { readUploadedImage } from "@/lib/uploads-store";
import { isPlaytest, isWorkshop } from "@/lib/workshop/kind";

// A session's recap in the campaign's Discord channel (docs/sharing.md).
// It posts the recap the session recaps already wrote (src/lib/dm/session-recap.ts),
// the party's, which every seat may read: never the GM's track, never one
// player's own, and no model call of its own.
//
// When a recap is ready: a table the AI runs posts it at once. A table a
// person runs waits for them ("review"): they read it, fix what they like,
// and post it from the recap ("Nothing reaches your players until you send
// it"). Either may post again, which updates the message already in the
// channel when the recap has changed since. A post Discord turns away for a
// while (429, a 5xx, no answer) is tried again a few times, across a
// restart; a webhook Discord no longer knows is never tried again on its
// own, and whoever runs the story hears it in the bell and the settings.

declare global {
  var __odmDiscordRecapPosts: { listening: boolean; jobs: Set<Promise<unknown>>; timers: Map<string, ReturnType<typeof setTimeout>> } | undefined;
}

function state() {
  return (globalThis.__odmDiscordRecapPosts ??= { listening: false, jobs: new Set(), timers: new Map() });
}

function track<T>(job: Promise<T>): Promise<T> {
  const jobs = state().jobs;
  jobs.add(job);
  void job.finally(() => jobs.delete(job)).catch(() => undefined);
  return job;
}

// Listens for finished recaps and re-arms the posts a restart left waiting.
// Called at boot (src/instrumentation.ts) and by the routes that end a
// session or post one, so it holds in a test run or a dev server's fresh
// module as well. Idempotent.
export function ensureDiscordRecapPosts(): void {
  const current = state();
  if (current.listening) return;
  current.listening = true;
  onSessionRecapReady(({ campaignId, number, quiet }) => {
    // Decided a moment later, not inside the call that wrote the recap: a
    // session with nothing to read is written up within endSession itself,
    // before the route that ended it has marked "do not post this one".
    if (!quiet) void track(Promise.resolve().then(() => recapReady(campaignId, number)));
  });
  for (const post of listQueuedRecapPosts()) {
    arm(post.campaignId, post.number, post.retryAt ? Date.parse(post.retryAt) - Date.now() : 0);
  }
}

// For tests and shutdown: resolves once no post is being sent. A post
// waiting on a timer is not waited for.
export async function discordRecapPostsSettled(): Promise<void> {
  while (state().jobs.size) {
    await Promise.allSettled([...state().jobs]);
  }
}

// "Do not post this one": a session ended with the box unticked.
export function skipRecapPost(campaignId: string, number: number): void {
  saveRecapPost(campaignId, number, { state: "skipped" });
}

function personRuns(campaign: Campaign): boolean {
  return hasHumanDm(campaignSeats(campaign));
}

function recapReady(campaignId: string, number: number): void {
  const campaign = getCampaignById(campaignId);
  const link = getDiscordLink(campaignId);
  if (!campaign || !link || link.gone || isWorkshop(campaign) || isPlaytest(campaign)) return;
  // Once a session has a post (or was waved off), a recap written again
  // leaves it be: the GM updates the post from the recap if they want to.
  if (getRecapPost(campaignId, number)) return;
  if (personRuns(campaign)) {
    saveRecapPost(campaignId, number, { state: "review" });
    announce(campaignId, number);
    return;
  }
  saveRecapPost(campaignId, number, { state: "queued", attempts: 0 });
  void track(send(campaignId, number, { manual: false }));
}

function arm(campaignId: string, number: number, delayMs: number): void {
  const key = `${campaignId}:${number}`;
  const timers = state().timers;
  const old = timers.get(key);
  if (old) clearTimeout(old);
  const timer = setTimeout(() => {
    timers.delete(key);
    void track(send(campaignId, number, { manual: false }));
  }, Math.max(0, delayMs));
  timer.unref?.();
  timers.set(key, timer);
}

function disarm(campaignId: string, number: number): void {
  const key = `${campaignId}:${number}`;
  const timer = state().timers.get(key);
  if (timer) clearTimeout(timer);
  state().timers.delete(key);
}

function announce(campaignId: string, number: number): void {
  publishEphemeral(campaignId, "session_recap_discord", { number });
}

// The address the channel's readers can open the recap at, or "": the saved
// public URL while it can be true, then APP_PUBLIC_URL, and only when it is
// reachable from outside this network (recapLink).
function publicBase(): string {
  return livePublicUrl(getGlobalConfig().publicUrl, safeNetworkInterfaces()) || (serverEnv("APP_PUBLIC_URL") ?? "").trim();
}

// Who runs the story at this table: the people told when the channel's
// webhook is gone.
function storySteerers(campaign: Campaign): string[] {
  return listMembers(campaign.id)
    .map((member) => member.userId)
    .filter((userId) => capsFor(campaign, userId).steersStory);
}

// Discord said the webhook is gone: the settings say so (the link is
// marked), and whoever runs the story hears it once in the bell.
export function webhookGone(campaign: Campaign, webhookUrl: string, number: number | null): void {
  if (!markWebhookGone(campaign.id, webhookUrl)) return;
  notifyUsers(storySteerers(campaign), {
    campaignId: campaign.id,
    kind: "discord_webhook_gone",
    body: `${campaign.title}: Discord says the channel's webhook no longer exists, so nothing more is posted there. Paste a new one in the campaign's settings, under Discord.`,
    href: number ? `/campaigns/${campaign.id}?recap=${number}` : `/campaigns/${campaign.id}`,
  });
}

export type SendOutcome =
  | { ok: true; mode: "posted" | "updated" }
  | { ok: false; error: string; retryAt: string | null };

// Sends (or updates) one session's post. `manual` is a person pressing the
// button: it is tried whatever the count of earlier tries.
export async function send(campaignId: string, number: number, { manual }: { manual: boolean }): Promise<SendOutcome> {
  disarm(campaignId, number);
  const campaign = getCampaignById(campaignId);
  const link = getDiscordLink(campaignId);
  const recap = getSessionRecap(campaignId, number);
  const before = getRecapPost(campaignId, number);
  const fail = (error: string, retryAt: string | null = null, attempts = before?.attempts ?? 0): SendOutcome => {
    saveRecapPost(campaignId, number, { state: retryAt ? "queued" : "failed", error, retryAt, attempts });
    announce(campaignId, number);
    return { ok: false, error, retryAt };
  };
  if (!campaign || !link) return fail("This campaign has no Discord channel. Paste its webhook in the campaign's settings, under Discord.");
  if (link.gone) return fail("Discord says the channel's webhook no longer exists. Paste a new one in the campaign's settings, under Discord.");
  if (!recap?.party) return fail("This session has no recap to post yet.");
  if (!manual && before?.state !== "queued") return { ok: false, error: "", retryAt: null };

  const files = await sessionPicture(campaignId, recap.fromSeq, recap.toSeq);
  const payload = sessionRecapPayload({
    campaignTitle: campaign.title,
    number,
    leftOff: recap.party.leftOff,
    inShort: recap.party.inShort,
    link: recapLink(publicBase(), campaignId, number),
    pictureName: files[0]?.name ?? "",
    endedAt: recap.endedAt,
  });
  const id = webhookId(link.webhookUrl);
  // The message already in the channel, through the same webhook, is edited
  // rather than posted twice: also after an update that failed, which left
  // the post "failed" but the message where it was.
  const editable = before?.messageId && before.webhookId === id ? before.messageId : "";
  let result = await postToDiscord(link.webhookUrl, payload, files, editable ? { messageId: editable } : {});
  let mode: "posted" | "updated" = editable ? "updated" : "posted";
  // Deleted in the channel: posted afresh.
  if (!result.ok && result.unknownMessage) {
    result = await postToDiscord(link.webhookUrl, payload, files);
    mode = "posted";
  }
  const at = new Date().toISOString();
  recordDiscordPost(campaignId, link.webhookUrl, { at, ok: result.ok, kind: "recap", ...(result.ok ? {} : { error: result.error }) });
  if (result.ok) {
    saveRecapPost(campaignId, number, {
      state: "posted",
      messageId: result.messageId,
      webhookId: id,
      postedAt: at,
      recapAt: recap.updatedAt,
      attempts: 0,
      retryAt: null,
      error: "",
    });
    announce(campaignId, number);
    return { ok: true, mode };
  }
  if (result.gone) {
    webhookGone(campaign, link.webhookUrl, number);
    return fail(result.error);
  }
  const attempts = manual ? 1 : (before?.attempts ?? 0) + 1;
  const wait = result.retryable ? nextRetryMs(attempts, result.retryAfterMs) : null;
  if (wait === null) return fail(result.error, null, attempts);
  const retryAt = new Date(Date.now() + wait).toISOString();
  arm(campaignId, number, wait);
  return fail(result.error, retryAt, attempts);
}

// What the GM's recap shows about its Discord post.
export type RecapPostView = {
  connected: boolean;
  gone: boolean;
  channel: string;
  // A person runs this table: recaps wait for them to post.
  reviewFirst: boolean;
  state: RecapPostState | null;
  postedAt: string | null;
  retryAt: string | null;
  error: string;
  changedSincePost: boolean;
  action: RecapPostAction;
};

export function recapPostView(campaign: Campaign, number: number): RecapPostView {
  const link = getDiscordLink(campaign.id);
  const post: RecapPost | null = getRecapPost(campaign.id, number);
  const recap = getSessionRecap(campaign.id, number);
  const changedSincePost = Boolean(post?.state === "posted" && recap && post.recapAt && recap.updatedAt > post.recapAt);
  const connected = Boolean(link);
  const gone = Boolean(link?.gone);
  return {
    connected,
    gone,
    channel: link?.name ?? "",
    reviewFirst: personRuns(campaign),
    state: post?.state ?? null,
    postedAt: post?.postedAt ?? null,
    retryAt: post?.state === "queued" ? post.retryAt : null,
    error: post?.state === "failed" || post?.state === "queued" ? post.error : "",
    changedSincePost,
    action: recapPostAction({ connected, gone, hasRecap: Boolean(recap?.party), state: post?.state ?? null, changedSincePost }),
  };
}

const PICTURE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

// The session's last painted scene, the one nearest where the party left
// off, as one file to attach; none when the session painted nothing. A
// painted scene is read through its 1024-wide copy when there is one:
// Discord shows it no larger, and the post stays small.
async function sessionPicture(campaignId: string, fromSeq: number, toSeq: number): Promise<DiscordFile[]> {
  const urls = listMessagesInSeqRange(campaignId, fromSeq, toSeq)
    .map((message) => message.generatedImage?.url)
    .filter((url): url is string => typeof url === "string" && url !== "");
  for (const url of urls.reverse()) {
    const file = await pictureFile(url);
    if (file && file.bytes.byteLength <= MAX_ATTACHMENT_BYTES) return [file];
  }
  return [];
}

async function pictureFile(url: string): Promise<DiscordFile | null> {
  if (isGeneratedImagePath(url)) {
    // The guard above is the traversal check: the name is letters, digits,
    // dashes and underscores with one extension, so it joins safely.
    const name = url.slice("/generated/".length);
    const stem = name.replace(/\.[^.]+$/, "");
    const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "generated");
    for (const candidate of [`${stem}.w1024.webp`, name]) {
      const extension = candidate.split(".").pop() ?? "";
      try {
        const bytes = await readFile(path.join(/*turbopackIgnore: true*/ dir, candidate));
        return { name: `scene.${extension === "jpeg" ? "jpg" : extension}`, bytes, mime: PICTURE_TYPES[extension] ?? "image/png" };
      } catch {
        // No such copy: try the next.
      }
    }
    return null;
  }
  const upload = await readUploadedImage(url);
  if (!upload) return null;
  const extension = upload.type === "image/jpeg" ? "jpg" : upload.type.slice("image/".length);
  return { name: `scene.${extension}`, bytes: upload.bytes, mime: upload.type };
}
