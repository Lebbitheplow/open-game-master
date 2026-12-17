// The social platforms the share dialog offers, and how each takes a post
// (docs/sharing.md). Pure (scripts/test-share-card.mjs).
//
// A web "compose" link carries text, never a picture: no platform lets a
// page hand it an image through a URL. So a platform tile opens the
// platform's composer with the caption written in, and at the same press
// the picture goes on the clipboard (or, where the browser cannot copy a
// picture, is saved) for the player to paste or attach. Instagram and TikTok
// have no web composer at all: they take the picture through the phone's
// share sheet, or a saved file. The list follows Diskovarr's share targets.

import { CREDIT_WORDS, OGM_SITE } from "@/lib/share/caption-logic";

export type SocialId =
  | "x"
  | "facebook"
  | "reddit"
  | "bluesky"
  | "threads"
  | "instagram"
  | "tiktok"
  | "discord"
  | "whatsapp"
  | "telegram"
  | "mastodon"
  | "email";

// How a tile posts: open a composer at `href`; ask for the player's
// Mastodon server first; hand the file to the share sheet (or save it);
// or only put the picture on the clipboard (Discord, whose app is where
// people paste it).
export type SocialKind = "compose" | "mastodon" | "sheet" | "clipboard";

export type SocialTarget = {
  id: SocialId;
  label: string;
  // The brand's colour, behind its mark.
  brand: string;
  kind: SocialKind;
  href?: string;
  // Platforms that take a PDF as well as a picture.
  files: boolean;
  // The composer takes no text, so the caption (credit and link included)
  // rides on the clipboard with the picture.
  withCaption?: boolean;
};

const enc = encodeURIComponent;

// Everything the tiles need for one caption. `title` is the post's first line
// (the player's title or what the card is of), for the platforms whose
// composer has a title field of its own (Reddit, email's subject).
// `words` is the caption without its credit line: Telegram takes the link
// apart from the text, so it would otherwise show twice. Every post carries
// the credit: in the text a composer takes, or, where a composer takes no
// text (Facebook, Discord, Instagram, TikTok), on the clipboard beside the
// picture (`withCaption`).
export function socialTargets(input: { caption: string; words: string; title: string; kind: "card" | "file" }): SocialTarget[] {
  const { caption, title, words: withoutLink } = input;
  const all: SocialTarget[] = [
    { id: "x", label: "X", brand: "#000000", kind: "compose", files: false, href: `https://twitter.com/intent/tweet?text=${enc(caption)}` },
    { id: "facebook", label: "Facebook", brand: "#1877F2", kind: "compose", files: false, withCaption: true, href: `https://www.facebook.com/sharer/sharer.php?u=${enc(OGM_SITE)}` },
    { id: "reddit", label: "Reddit", brand: "#FF4500", kind: "compose", files: false, href: `https://www.reddit.com/submit?title=${enc(title)}&text=${enc(caption)}` },
    { id: "bluesky", label: "Bluesky", brand: "#0285FF", kind: "compose", files: false, href: `https://bsky.app/intent/compose?text=${enc(caption)}` },
    { id: "threads", label: "Threads", brand: "#000000", kind: "compose", files: false, href: `https://www.threads.net/intent/post?text=${enc(caption)}` },
    { id: "instagram", label: "Instagram", brand: "linear-gradient(45deg, #feda75, #fa7e1e, #d62976, #962fbf, #4f5bd5)", kind: "sheet", files: false, withCaption: true },
    { id: "tiktok", label: "TikTok", brand: "#000000", kind: "sheet", files: false, withCaption: true },
    { id: "discord", label: "Discord", brand: "#5865F2", kind: "clipboard", files: true, withCaption: true },
    { id: "whatsapp", label: "WhatsApp", brand: "#25D366", kind: "compose", files: true, href: `https://wa.me/?text=${enc(caption)}` },
    { id: "telegram", label: "Telegram", brand: "#229ED9", kind: "compose", files: true, href: `https://t.me/share/url?url=${enc(OGM_SITE)}&text=${enc(`${withoutLink}\n\n${CREDIT_WORDS}`.trim())}` },
    { id: "mastodon", label: "Mastodon", brand: "#6364FF", kind: "mastodon", files: false },
    { id: "email", label: "Email", brand: "#6B7280", kind: "compose", files: true, href: `mailto:?subject=${enc(title)}&body=${enc(caption)}` },
  ];
  return input.kind === "file" ? all.filter((target) => target.files) : all;
}

// A Mastodon server's share link, from what the player typed ("mastodon.social",
// "https://fosstodon.org/"), or null when it is not a server's address. The
// URL parser reads the host, so nothing but a host name is ever linked to.
export function mastodonHref(server: string, caption: string): string | null {
  const typed = server.trim();
  if (!typed) return null;
  let host = "";
  try {
    const url = new URL(typed.includes("://") ? typed : `https://${typed}`);
    host = url.protocol === "https:" || url.protocol === "http:" ? url.hostname : "";
  } catch {
    return null;
  }
  return host.includes(".") ? `https://${host}/share?text=${enc(caption)}` : null;
}
