"use client";

// Handing a finished card or file to the world, wherever the page runs: the
// phone app's share sheet (with the caption), the browser's own where it can
// share files, a saved file, the picture on the clipboard, the caption on
// the clipboard, and the campaign's Discord channel (docs/sharing.md).

import { copyText } from "@/lib/clipboard";
import { downloadBlob } from "@/lib/download";
import { shellHost } from "@/lib/shell-host";

export type ShareFile = { blob: Blob; name: string };

async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const step = 0x8000;
  for (let at = 0; at < bytes.length; at += step) {
    binary += String.fromCharCode(...bytes.subarray(at, at + step));
  }
  return btoa(binary);
}

// The way this page can hand a file and its caption to another app, or null
// when it has none (a desktop browser on Linux, the desktop app): the dialog
// then offers Save and the copy buttons alone.
export type FileSharer = (file: ShareFile, caption: string, title: string) => Promise<boolean>;

export function fileSharer(): FileSharer | null {
  const host = shellHost();
  if (host?.shareFile) {
    const share = host.shareFile;
    return async (file, caption, title) =>
      share.call(host, { name: file.name, mime: file.blob.type, base64: await base64Of(file.blob), text: caption, title });
  }
  if (typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof navigator.canShare !== "function") {
    return null;
  }
  // canShare with a real file: Chrome on Linux has share() but takes no files.
  const probe = new File([new Uint8Array([137, 80, 78, 71])], "probe.png", { type: "image/png" });
  if (!navigator.canShare({ files: [probe] })) return null;
  return async (file, caption, title) => {
    const shared = new File([file.blob], file.name, { type: file.blob.type });
    if (!navigator.canShare({ files: [shared] })) return false;
    try {
      await navigator.share({ files: [shared], text: caption, title });
      return true;
    } catch {
      // Backing out of the sheet rejects; nothing to tell.
      return false;
    }
  };
}

export function saveFile(file: ShareFile): void {
  downloadBlob(file.name, file.blob);
}

// Whether this page can put a picture on the clipboard (a secure page in a
// browser that has ClipboardItem).
export function canCopyPicture(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof ClipboardItem !== "undefined" &&
    typeof navigator.clipboard?.write === "function"
  );
}

// The picture on the clipboard, and with it the caption as text when given,
// so a composer that takes no text of its own (Facebook, Discord) still gets
// the credit line pasted in. A browser that takes one kind per copy gets the
// picture alone.
export async function copyPicture(blob: Blob, caption?: string): Promise<boolean> {
  if (!canCopyPicture() || blob.type !== "image/png") return false;
  try {
    const kinds: Record<string, Blob> = { "image/png": blob };
    if (caption) kinds["text/plain"] = new Blob([caption], { type: "text/plain" });
    await navigator.clipboard.write([new ClipboardItem(kinds)]);
    return true;
  } catch {
    if (!caption) return false;
    return copyPicture(blob);
  }
}

export function copyCaption(caption: string): Promise<boolean> {
  return copyText(caption);
}

// Posts the file to the campaign's Discord channel through the server, which
// holds the channel's address (src/app/api/campaigns/[campaignId]/discord).
// Null on success, otherwise the reason in plain words.
export async function sendToDiscord(campaignId: string, file: ShareFile, caption: string): Promise<string | null> {
  const form = new FormData();
  form.set("file", file.blob, file.name);
  form.set("caption", caption);
  try {
    const response = await fetch(`/api/campaigns/${campaignId}/discord/share`, { method: "POST", body: form });
    if (response.ok) return null;
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    return body?.error ?? "Discord did not take the post.";
  } catch {
    return "The server could not be reached.";
  }
}

// What a platform tile did, for the dialog to say what comes next.
export type SocialOutcome = "copied" | "saved" | "saved-and-caption" | "saved-caption" | "shared" | "cancelled";

function openOutside(href: string): void {
  if (href.startsWith("mailto:")) {
    // A mail link opens the mail app; a new window for it would be left blank.
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.click();
    return;
  }
  window.open(href, "_blank", "noopener,noreferrer");
}

// One press on a platform tile (src/lib/share/social-logic.ts). The clipboard
// write starts before the composer opens, while this page still has focus,
// and the window opens in the same press, so neither is blocked.
export async function postToSocial(
  target: { kind: "compose" | "mastodon" | "sheet" | "clipboard"; href?: string | null; withCaption?: boolean },
  file: ShareFile,
  caption: string,
  title: string,
  sharer: FileSharer | null,
): Promise<SocialOutcome> {
  const picture = file.blob.type === "image/png";
  if (target.kind === "sheet") {
    // Instagram and TikTok drop the text a share sheet hands them, so the
    // caption (credit and link) waits on the clipboard to paste.
    if (sharer) {
      await copyCaption(caption);
      return (await sharer(file, caption, title)) ? "shared" : "cancelled";
    }
    saveFile(file);
    await copyCaption(caption);
    return "saved-caption";
  }
  const copying = picture && canCopyPicture() ? copyPicture(file.blob, target.withCaption ? caption : undefined) : null;
  if (target.href) openOutside(target.href);
  if (copying && (await copying)) return "copied";
  saveFile(file);
  if (target.withCaption) {
    await copyCaption(caption);
    return "saved-and-caption";
  }
  return "saved";
}
