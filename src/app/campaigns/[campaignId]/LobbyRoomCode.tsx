"use client";

import { Copy, Link as LinkIcon, QrCode } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { copyText } from "@/lib/clipboard";
import { buildShareLinks } from "@/lib/share-link";
import {
  CopyTick,
  InviteQr,
  InviteShareDialog,
  RoomCodeHeldNotice,
  RoomCodeSigils,
  ShareOnlineRow,
} from "@/components/InviteShareDialog";
import { LobbyIcon } from "@/components/ui/LobbyIcon";
import { inviteReach } from "@/lib/shell-host";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";
import type { ShellShareState } from "@/lib/use-shell-share";

// The room code card: the QR on the card itself (scanning is the fastest way
// in, so it is not one click away), the code in sigil lettering, copy code,
// copy link, and the share dialog with the new-code act.
// Hidden by the lobby for solo campaigns, which have nobody to invite.
//
// On the world one of the apps hosts, the card leads with the tunnel's
// switch and shows only what leads here right now (inviteReach): nothing
// but the switch while the world is on this device alone, the QR and the
// link on its Wi-Fi, and the code once it is online. A code drawn over an
// offline world is one a friend types and is told no table answers to.
export function LobbyRoomCode({
  campaignId,
  campaignTitle,
  inviteCode,
  canRegenerate,
  share,
  codeRefused = false,
  className,
  style,
}: {
  campaignId: string;
  campaignTitle: string;
  inviteCode: string;
  // Only the lead may mint a new code (InviteShareDialog).
  canRegenerate: boolean;
  // The app's tunnel as the lobby watches it (useShellShare), inert outside
  // the apps and on a table someone else hosts.
  share: ShellShareState;
  // The app's table registry would not take this code (shell-host.ts).
  codeRefused?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [publicOrigin, setPublicOrigin] = useState("");
  const t = useT();
  // The tunnel's public address and the Wi-Fi address: their changes are
  // the moments the server's publicUrl may have changed too.
  const shareUrl = share.status?.url ?? "";
  const lanUrl = share.status?.lanUrl ?? "";
  const reach = share.pending ? "nowhere" : inviteReach(share.status);
  const showLink = reach !== "nowhere";
  const showCode = reach === "server" || reach === "anywhere";

  // Same reason as InviteShareDialog: a host sharing their world through a
  // tunnel plays on 127.0.0.1, an address guests cannot reach, so links
  // prefer the server's publicUrl, re-read whenever the tunnel comes or goes.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/providers")
      .then((response) => response.json())
      .then((data: { publicUrl?: string }) => {
        if (!cancelled && typeof data.publicUrl === "string") {
          setPublicOrigin(data.publicUrl);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [shareUrl, lanUrl]);

  // The copied link is the /j interstitial: it works whether the recipient
  // has the app or only a browser. The readable /join form stays on screen.
  const shareLinks = buildShareLinks({ publicOrigin, inviteCode });

  async function copyInvite() {
    if (await copyText(inviteCode)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  }

  async function copyLink() {
    if (await copyText(shareLinks.appUrl)) {
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 1500);
    }
  }

  return (
    <section
      className={cn(ui.card, "lobby-code ornate mb-6 p-4 shadow-glow-gold sm:p-5", className)}
      style={style}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/assets/ui/wax-seal-gold.webp" alt="" className="lobby-code-seal" />
      <div className="lobby-head mb-3 pr-12">
        <LobbyIcon glyph="tab-friends" />
        <h2 className="lobby-head-title">{t("Room code")}</h2>
        <span className="lobby-head-rule motion-rule" aria-hidden="true" />
      </div>
      {share.supported && share.status ? (
        <ShareOnlineRow status={share.status} onStart={share.start} onStop={share.stop} />
      ) : null}
      {showLink ? (
        <div
          className={cn(
            "flex flex-col items-center gap-4 min-[420px]:flex-row min-[420px]:items-start",
            share.supported && "mt-4",
          )}
        >
          <div className="flex flex-col items-center gap-1">
            <InviteQr url={shareLinks.appUrl} />
            <p className="eyebrow text-(length:--text-caps) text-stone-500">{t("Scan to join")}</p>
          </div>
          <div className="flex min-w-0 flex-1 flex-col items-center gap-3 min-[420px]:items-start">
            {showCode ? <RoomCodeSigils code={inviteCode} /> : null}
            <div className="flex flex-wrap items-center justify-center gap-2 min-[420px]:justify-start">
              {showCode ? (
                <button
                  type="button"
                  onClick={copyInvite}
                  data-copied={copied ? "" : undefined}
                  className={cn(ui.btnSmall, "lobby-copy")}
                >
                  {copied ? <CopyTick /> : <Copy className="size-4" />}
                  {copied ? t("Copied") : t("Code")}
                </button>
              ) : null}
              <button
                type="button"
                onClick={copyLink}
                data-copied={linkCopied ? "" : undefined}
                className={cn(ui.btnSmall, "lobby-copy")}
              >
                {linkCopied ? <CopyTick /> : <LinkIcon className="size-4" />}
                {linkCopied ? t("Copied") : t("Link")}
              </button>
              <button type="button" onClick={() => setSharing(true)} className={ui.btnSmall}>
                <QrCode className="size-4" /> {t("Share", { context: "action.share" })}
              </button>
            </div>
            <p className="break-all text-center font-code text-xs text-stone-500 min-[420px]:text-left">
              {shareLinks.joinUrl}
            </p>
          </div>
        </div>
      ) : null}
      {codeRefused ? (
        <RoomCodeHeldNotice onNewCode={canRegenerate ? () => setSharing(true) : undefined} className="mt-4" />
      ) : null}
      <p role="status" className="sr-only">
        {copied ? t("Room code copied.") : linkCopied ? t("Invite link copied.") : ""}
      </p>
      <InviteShareDialog
        open={sharing}
        onOpenChange={setSharing}
        campaignId={campaignId}
        campaignTitle={campaignTitle}
        inviteCode={inviteCode}
        canRegenerate={canRegenerate}
      />
    </section>
  );
}
