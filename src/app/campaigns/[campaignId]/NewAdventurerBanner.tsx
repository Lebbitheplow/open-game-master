"use client";

import { useT } from "@/lib/locale";
import { JOIN_NOTE_PREFIX } from "@/lib/campaign-types";
import { systemDisplayText } from "@/lib/i18n/system-display-logic";
import { X } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { SessionBanner, bannerButtonClass } from "@/app/campaigns/[campaignId]/SessionBanner";
import { LocalizedText, useDisplayT } from "@/components/ui/LocalizedText";


// Lead-only banner after a mid-game joiner creates their character: write
// the introduction as a Direct, or let the DM improvise one now.
export function NewAdventurerBanner({
  campaignId,
  text,
  onWriteIntro,
  onDismiss,
}: {
  campaignId: string;
  text: string;
  onWriteIntro: () => void;
  onDismiss: () => void;
}) {
  const t = useT();
  const _displayRu = useDisplayT();
  const [sending, setSending] = useState(false);

  async function letDmIntroduce() {
    if (sending) {
      return;
    }
    setSending(true);
    try {
      await fetch(`/api/campaigns/${campaignId}/lead-note`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: "Introduce the newly joined character into the scene now.",
        }),
      });
      onDismiss();
    } finally {
      setSending(false);
    }
  }

  return (
    <SessionBanner
      glyph="system-party"
      title={_displayRu("A new adventurer")}
      actions={
        <>
          <button type="button" onClick={onWriteIntro} className={bannerButtonClass(true)}><LocalizedText>{"Write intro"}</LocalizedText></button>
          <button
            type="button"
            onClick={letDmIntroduce}
            disabled={sending}
            className={bannerButtonClass()}
          ><LocalizedText>{"Let the GM do it"}</LocalizedText></button>
          <button
            type="button"
            onClick={onDismiss}
            title={_displayRu("Dismiss")}
            aria-label={_displayRu("Dismiss")}
            className={cn(ui.iconAction, "opacity-100")}
          >
            <X className="size-4" />
          </button>
        </>
      }
    >
      <span className="block break-words">{systemDisplayText(JOIN_NOTE_PREFIX + text, t.locale)}</span>
    </SessionBanner>
  );
}
