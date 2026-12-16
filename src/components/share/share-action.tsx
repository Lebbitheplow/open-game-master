"use client";

import { Share2 } from "lucide-react";
import type { MessageAction } from "@/app/campaigns/[campaignId]/MessageActions";

type T = (key: string, vars?: Record<string, string | number>) => string;

// The Share row a message offers, in its icons, its kebab and its context
// menu alike (MessageActions.tsx).
export function shareAction(t: T, onSelect: () => void): MessageAction {
  return {
    id: "share",
    name: t("Share"),
    label: t("Share this as a picture"),
    hint: t("Share: make a picture of this (or your selected text) to post or send"),
    glyph: "system-share",
    icon: <Share2 className="size-3.5" />,
    onSelect,
  };
}

// The text selected inside `root`, when the reader picked some of a passage
// to share rather than all of it.
export function selectedTextIn(root: HTMLElement | null): string {
  const selection = typeof window === "undefined" ? null : window.getSelection();
  if (!root || !selection || selection.isCollapsed || !selection.rangeCount) return "";
  const range = selection.getRangeAt(0);
  return root.contains(range.commonAncestorContainer) ? selection.toString().trim() : "";
}
