"use client";

import { Check, Copy, Download, ImageIcon, Loader2, Plus, Send, Share2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { GameIcon } from "@/components/ui/GameIcon";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { textKey } from "@/lib/language/text-logic";
import { ui } from "@/lib/ui";
import { CARD_SIZES, type CardShape, type CardSpec } from "@/lib/share/card-logic";
import { buildCaption, captionWords, cleanTitle, MAX_TAGS, MAX_TITLE, parseTags, shareFileName, SUGGESTED_TAGS } from "@/lib/share/caption-logic";
import { readFaces, renderCard, type CardSource } from "@/lib/share/card-render";
import { canCopyPicture, copyCaption, copyPicture, fileSharer, postToSocial, saveFile, sendToDiscord, type ShareFile, type SocialOutcome } from "@/lib/share/deliver";
import { mastodonHref, socialTargets, type SocialTarget } from "@/lib/share/social-logic";
import { SocialMark } from "@/components/share/SocialMark";
import { shellHost } from "@/lib/shell-host";
import { readStored, writeStored } from "@/lib/safe-storage";
import { useDiscordConnected } from "@/components/share/useDiscordConnected";

// What a Share button hands the dialog (docs/sharing.md): a card drawn from
// a spec, or a file made on demand (a character's PDF) with an optional
// card to show as its preview.
export type ShareSource =
  | {
      kind: "card";
      // What the share is of, in words: the caption's first line when the
      // player gives no title, and the file's name.
      label: string;
      spec: CardSpec;
      sources: Record<string, CardSource>;
      // The campaign whose Discord channel "Send to our Discord" posts to.
      campaignId?: string;
    }
  | {
      kind: "file";
      label: string;
      extension: "pdf";
      make: () => Promise<Blob>;
      campaignId?: string;
    };

type Status = { tone: "ok" | "error"; text: string } | null;

export function ShareDialog({ source, open: shown, onClose }: { source: ShareSource | null; open: boolean; onClose: () => void }) {
  const t = useT();
  const open = shown && Boolean(source);
  const [title, setTitle] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [shape, setShape] = useState<CardShape>("post");
  const [file, setFile] = useState<ShareFile | null>(null);
  const [making, setMaking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  // Mastodon has no one address: the player's own server, asked once and kept.
  const [mastodonAsk, setMastodonAsk] = useState(false);
  const [mastodonServer, setMastodonServer] = useState(() => readStored("odm.share.mastodon") ?? "");
  const displayProbe = useRef<HTMLSpanElement>(null);
  const serifProbe = useRef<HTMLSpanElement>(null);
  const uiProbe = useRef<HTMLSpanElement>(null);
  const discord = useDiscordConnected(open ? source?.campaignId : undefined);
  const sharer = useMemo(() => (open ? fileSharer() : null), [open]);
  const copyable = useMemo(() => open && canCopyPicture(), [open]);

  // The card is redrawn as the title and shape change, a beat after typing
  // stops; the file is made once.
  const typedTitle = cleanTitle(title);
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    const run = async () => {
      setMaking(true);
      try {
        if (source.kind === "card") {
          const faces = readFaces({ display: displayProbe.current, serif: serifProbe.current, ui: uiProbe.current });
          const card = await renderCard({ ...source.spec, title: typedTitle || undefined }, shape, source.sources, faces);
          if (!cancelled) setFile({ blob: card.blob, name: shareFileName(typedTitle || source.label, "png") });
        } else {
          const blob = await source.make();
          if (!cancelled) setFile({ blob, name: shareFileName(typedTitle || source.label, source.extension) });
        }
      } catch (error) {
        if (!cancelled) setStatus({ tone: "error", text: error instanceof Error ? error.message : t("The picture could not be made.") });
      } finally {
        if (!cancelled) setMaking(false);
      }
    };
    const timer = window.setTimeout(run, source.kind === "card" && typedTitle ? 300 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // The probes are refs; the file kind is made once per source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, shape, source?.kind === "card" ? typedTitle : null]);

  const preview = useMemo(() => (file && file.blob.type === "image/png" ? URL.createObjectURL(file.blob) : null), [file]);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const caption = buildCaption({ title, fallback: source?.label, tags });
  const named = file && typedTitle ? { ...file, name: shareFileName(typedTitle, source?.kind === "file" ? source.extension : "png") } : file;

  // The phone app's share sheet already lists every app on the phone, with
  // the picture attached, so its screens show that and not the tiles; a
  // composer link there would leave the picture behind.
  const tiles = useMemo(
    () => (open && shellHost()?.platform !== "android" && source ? socialTargets({ caption, words: captionWords({ title, fallback: source.label, tags }), title: typedTitle || source.label, kind: source.kind }) : []),
    [open, source, caption, title, tags, typedTitle],
  );
  const said = (target: SocialTarget, outcome: SocialOutcome): Status => {
    const name = named?.name ?? "";
    const isPicture = named?.blob.type === "image/png";
    switch (outcome) {
      case "copied":
        return target.withCaption
          ? { tone: "ok", text: target.id === "discord" ? t("Picture and caption copied. Paste them into a Discord channel.") : t("Picture and caption copied. Paste them into your {platform} post.", { platform: target.label }) }
          : { tone: "ok", text: t("Picture copied. Paste it into your {platform} post.", { platform: target.label }) };
      case "saved":
        return { tone: "ok", text: isPicture ? t("Picture saved as {name}. Attach it to your {platform} post.", { name, platform: target.label }) : t("File saved as {name}. Attach it to your {platform} message.", { name, platform: target.label }) };
      case "saved-and-caption":
        return { tone: "ok", text: t("Picture saved as {name} and caption copied. Attach the picture to your {platform} post and paste the caption.", { name, platform: target.label }) };
      case "saved-caption":
        return { tone: "ok", text: t("Picture saved and caption copied. {platform} posts from its phone app: open it, pick the picture and paste the caption.", { platform: target.label }) };
      case "shared":
        return { tone: "ok", text: target.withCaption ? t("Shared. The caption is copied too, to paste into your post.") : t("Shared.") };
      default:
        return null;
    }
  };
  const postTo = (target: SocialTarget, href?: string | null) => {
    if (!named) return;
    void act(target.id, async () => said(target, await postToSocial({ kind: target.kind, href: href ?? target.href, withCaption: target.withCaption }, named, caption, typedTitle || source?.label || "", sharer)));
  };
  const postToMastodon = () => {
    const target = tiles.find((tile) => tile.id === "mastodon");
    const href = mastodonHref(mastodonServer, caption);
    if (!target || !href) {
      setStatus({ tone: "error", text: t("Type your Mastodon server, like mastodon.social.") });
      return;
    }
    writeStored("odm.share.mastodon", mastodonServer.trim());
    setMastodonAsk(false);
    postTo(target, href);
  };

  const addTags = (raw: string) => {
    const next = parseTags([...tags, ...parseTags(raw)]);
    setTags(next);
    setTagDraft("");
  };
  const onTagKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === "," || event.key === " ") {
      if (tagDraft.trim()) {
        event.preventDefault();
        addTags(tagDraft);
      }
    } else if (event.key === "Backspace" && !tagDraft && tags.length) {
      setTags(tags.slice(0, -1));
    }
  };

  const act = async (id: string, run: () => Promise<Status>) => {
    setBusy(id);
    setStatus(null);
    try {
      setStatus(await run());
    } finally {
      setBusy(null);
    }
  };

  const shapeOptions = [
    { value: "post" as const, label: t("Post") },
    { value: "story" as const, label: t("Story", { context: "share.format.story" }) },
    { value: "wide" as const, label: t("Wide") },
  ];
  const ratio = CARD_SIZES[shape];
  const unsuggested = SUGGESTED_TAGS.map((tag) => `#${tag}`).filter((tag) => !tags.some((have) => textKey(have) === textKey(tag)));

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t("Share")}
      icon={<GameIcon icon={{ kind: "glyph", key: "system-share" }} size="size-6" />}
      width="w-[min(94vw,46rem)]"
    >
      {/* Probes for the app's own faces, read by the card renderer. */}
      <span aria-hidden className="pointer-events-none absolute h-0 w-0 overflow-hidden opacity-0">
        <span ref={displayProbe} className="font-display">a</span>
        <span ref={serifProbe} className="font-serif">a</span>
        <span ref={uiProbe} className="font-sans">a</span>
      </span>
      <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex flex-col items-center gap-2">
          {source?.kind === "card" ? (
            <div
              className="share-preview relative w-full max-w-[22rem] overflow-hidden rounded-lg border border-amber-500/25 bg-stone-900/60 shadow-elev-1"
              style={{ aspectRatio: `${ratio.width} / ${ratio.height}` }}
            >
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={preview} src={preview} alt={t("Preview of the picture to share")} className="share-preview-img h-full w-full object-contain" />
              ) : null}
              {making ? (
                <div className="absolute inset-0 grid place-items-center bg-stone-950/40" role="status" aria-label={t("Drawing the picture")}>
                  <Loader2 className="size-6 animate-spin text-amber-200" />
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex w-full items-center gap-3 rounded-lg border border-amber-500/25 bg-stone-900/60 p-4">
              <GameIcon icon={{ kind: "glyph", key: "tab-log" }} size="size-10" />
              <div className="min-w-0">
                <p className="truncate text-sm text-stone-100">{named?.name ?? shareFileName(source?.label ?? "", "pdf")}</p>
                <p className="text-xs text-stone-400">
                  {making ? t("Making the file…") : named ? t("{size} KB, ready to share", { size: Math.max(1, Math.round(named.blob.size / 1024)) }) : ""}
                </p>
              </div>
            </div>
          )}
          {source?.kind === "card" ? (
            <SegmentedControl options={shapeOptions} value={shape} onChange={setShape} size="sm" label={t("Picture shape")} optionClassName="min-h-10" />
          ) : null}
          {source?.kind === "card" ? (
            <p className="text-center text-xs text-stone-500">{t("Post for a feed, Story for a phone screen, Wide for a link preview.")}</p>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-stone-200">{t("Title")}</span>
            <input
              value={title}
              maxLength={MAX_TITLE}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={source?.label ?? ""}
              className={ui.input}
            />
            <span className="text-xs text-stone-500">
              {source?.kind === "card" ? t("Optional. Drawn on the picture and starts the post.") : t("Optional. Starts the post and names the file.")}
            </span>
          </label>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="share-tags" className="text-sm text-stone-200">
              {t("Tags")}
            </label>
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-stone-700/70 bg-stone-950/80 px-2 py-1.5 focus-within:border-amber-400/70">
              {tags.map((tag) => (
                <span key={tag} className="share-tag inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 py-0.5 pl-2.5 pr-1 text-xs text-amber-100">
                  {tag}
                  <button
                    type="button"
                    onClick={() => setTags(tags.filter((have) => have !== tag))}
                    aria-label={t("Remove tag {tag}", { tag })}
                    className="grid size-6 place-items-center rounded-full text-amber-200/70 hover:bg-amber-500/20 hover:text-amber-50"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))}
              <input
                id="share-tags"
                value={tagDraft}
                disabled={tags.length >= MAX_TAGS}
                onChange={(event) => setTagDraft(event.target.value)}
                onKeyDown={onTagKey}
                onBlur={() => tagDraft.trim() && addTags(tagDraft)}
                placeholder={tags.length ? "" : t("Type a tag, then Enter")}
                className="min-w-[8rem] flex-1 bg-transparent py-1 text-sm text-stone-100 outline-none placeholder:text-stone-500"
              />
            </div>
            {unsuggested.length && tags.length < MAX_TAGS ? (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Suggested tags")}>
                {unsuggested.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => addTags(tag)}
                    className="motion-press inline-flex min-h-8 items-center gap-1 rounded-full border border-stone-700 px-2.5 text-xs text-stone-400 hover:border-amber-500/40 hover:text-amber-100"
                  >
                    <Plus className="size-3" />
                    {tag}
                  </button>
                ))}
              </div>
            ) : null}
            <span className="text-xs text-stone-500">{t("Optional. Tags go in the post's text, not on the picture.")}</span>
          </div>

          <div className="flex flex-col gap-2">
            {sharer ? (
              <button
                type="button"
                disabled={!named || making || busy !== null}
                onClick={() =>
                  named &&
                  act("share", async () => ((await sharer(named, caption, typedTitle || source?.label || "")) ? { tone: "ok", text: t("Shared.") } : null))
                }
                className={ui.btnPrimary}
              >
                {busy === "share" ? <Loader2 className="size-4 animate-spin" /> : <Share2 className="size-4" />}
                {t("Share")}
              </button>
            ) : null}
            {tiles.length ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm text-stone-200">{t("Post to")}</span>
                <div className="stagger-up grid grid-cols-4 gap-1.5" role="group" aria-label={t("Post to")}>
                  {tiles.map((tile) => (
                    <button
                      key={tile.id}
                      type="button"
                      disabled={!named || making || busy !== null}
                      onClick={() => (tile.kind === "mastodon" ? setMastodonAsk((was) => !was) : postTo(tile))}
                      aria-label={t("Post to {platform}", { platform: tile.label })}
                      title={t("Post to {platform}", { platform: tile.label })}
                      className="share-social motion-press flex min-h-[4.25rem] flex-col items-center justify-center gap-1 rounded-lg border border-stone-700/70 bg-stone-900/50 px-1 py-2 text-[11px] text-stone-300 hover:border-amber-500/40 hover:text-amber-50 disabled:opacity-50"
                    >
                      <span className="grid size-8 place-items-center rounded-full" style={{ background: tile.brand }}>
                        {busy === tile.id ? <Loader2 className="size-4 animate-spin text-white" /> : <SocialMark id={tile.id} className="size-[18px]" />}
                      </span>
                      {tile.label}
                    </button>
                  ))}
                </div>
                {mastodonAsk ? (
                  <form
                    className="reveal flex gap-1.5"
                    onSubmit={(event) => {
                      event.preventDefault();
                      postToMastodon();
                    }}
                  >
                    <input
                      value={mastodonServer}
                      onChange={(event) => setMastodonServer(event.target.value)}
                      placeholder="mastodon.social"
                      aria-label={t("Your Mastodon server")}
                      className={cn(ui.input, "min-h-10")}
                    />
                    <button type="submit" className={cn(ui.btnSmall, "min-h-10 shrink-0")}>
                      {t("Post", { context: "share.publish" })}
                    </button>
                  </form>
                ) : null}
                <span className="text-xs text-stone-500">
                  {source?.kind === "card"
                    ? t("Opens the site with your caption written in, and puts the picture on your clipboard (or saves it) to paste into the post.")
                    : t("Opens the app with your caption written in, and saves the file to attach.")}
                </span>
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!named || making}
                onClick={() => {
                  if (!named) return;
                  saveFile(named);
                  setStatus({ tone: "ok", text: t("Saved as {name}.", { name: named.name }) });
                }}
                className={cn(ui.btnSecondary, !sharer && "col-span-2")}
              >
                <Download className="size-4" />
                {t("Save")}
              </button>
              {source?.kind === "card" && copyable ? (
                <button
                  type="button"
                  disabled={!named || making || busy !== null}
                  onClick={() =>
                    named &&
                    act("picture", async () =>
                      (await copyPicture(named.blob)) ? { tone: "ok", text: t("Picture copied.") } : { tone: "error", text: t("This device would not copy the picture. Save it instead.") },
                    )
                  }
                  className={ui.btnSecondary}
                >
                  <ImageIcon className="size-4" />
                  {t("Copy picture")}
                </button>
              ) : null}
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => act("caption", async () => ((await copyCaption(caption)) ? { tone: "ok", text: t("Caption copied.") } : { tone: "error", text: t("The caption could not be copied.") }))}
                className={cn(ui.btnSecondary, source?.kind === "card" && copyable ? "" : sharer ? "" : "col-span-2")}
              >
                <Copy className="size-4" />
                {t("Copy caption")}
              </button>
              {discord && source?.campaignId ? (
                <button
                  type="button"
                  disabled={!named || making || busy !== null}
                  onClick={() =>
                    named &&
                    source.campaignId &&
                    act("discord", async () => {
                      const error = await sendToDiscord(source.campaignId as string, named, caption);
                      return error ? { tone: "error", text: t(error) } : { tone: "ok", text: t("Posted to your Discord channel.") };
                    })
                  }
                  className={cn(ui.btnSecondary, "col-span-2")}
                >
                  {busy === "discord" ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                  {t("Send to our Discord")}
                </button>
              ) : null}
            </div>
            <p role="status" aria-live="polite" className={cn("min-h-5 text-sm", status?.tone === "error" ? "text-rose-300" : "text-emerald-300")}>
              {status ? (
                <span className="reveal inline-flex items-center gap-1.5">
                  {status.tone === "ok" ? <Check className="size-4" /> : null}
                  {status.text}
                </span>
              ) : null}
            </p>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
