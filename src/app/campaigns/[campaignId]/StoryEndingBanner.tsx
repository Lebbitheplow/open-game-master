"use client";

import { useState } from "react";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { SessionBanner, bannerButtonClass } from "@/app/campaigns/[campaignId]/SessionBanner";
import { useT } from "@/lib/locale";
import type { EndingAnswer, StoryEnding } from "@/lib/dm/story-ending-logic";

// Sends the lead's answer (POST /api/campaigns/[id]/arc/ending). Ending is
// for good, so it asks first, in the words the settings' End the campaign
// uses. Returns an error in plain words, or "" when the answer was taken (or
// the lead thought better of ending).
export async function answerStoryEnding(
  campaignId: string,
  answer: EndingAnswer,
  title: string,
  t: (key: string, vars?: Record<string, string | number>) => string,
): Promise<string> {
  if (answer === "end") {
    const ok = await appConfirm(
      t("End \"{title}\" for everyone? Every character brought in from a library takes its level, XP, gold, gear and spells home, and the story stays here to read, but nobody can play on and the room code stops working. This cannot be undone.", { title }),
      { title: t("End the campaign"), actionLabel: t("End the campaign"), tone: "danger" },
    );
    if (!ok) {
      return "";
    }
  }
  try {
    const response = await fetch(`/api/campaigns/${campaignId}/arc/ending`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answer }),
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      return data.error || t("Could not save your answer.");
    }
    return "";
  } catch {
    return t("Could not reach the server.", { context: "table.errors.unreachable" });
  }
}

// The story has reached its end (src/lib/dm/story-ending.ts): the party
// lead is asked once, above the composer where the lead's other prompts sit,
// whether it stops here or goes on. Nothing is covered and nothing waits on
// the answer: the table plays its homecoming underneath, "Not now" puts the
// question away, and the choice stays in the Story panel.
export function StoryEndingBanner({
  campaignId,
  title,
  ending,
}: {
  campaignId: string;
  // The campaign's title, for the confirm that ends it.
  title: string;
  ending: StoryEnding | null;
}) {
  const t = useT();
  const [busy, setBusy] = useState<EndingAnswer | null>(null);
  const [error, setError] = useState("");
  // Put away the moment it is answered: the event that confirms it follows.
  const [answered, setAnswered] = useState<number | null>(null);
  if (!ending || answered === ending.sagaIndex) {
    return null;
  }
  async function answer(choice: EndingAnswer) {
    if (busy || !ending) {
      return;
    }
    setBusy(choice);
    setError("");
    const problem = await answerStoryEnding(campaignId, choice, title, t);
    setBusy(null);
    if (problem) {
      setError(problem);
    } else if (choice !== "end") {
      setAnswered(ending.sagaIndex);
    }
  }
  return (
    <SessionBanner
      glyph="tab-log"
      title={t("The story has reached its end")}
      className="story-ending-banner"
      actions={
        <>
          <button type="button" disabled={busy !== null} onClick={() => void answer("continue")} className={bannerButtonClass(true)} data-story-ending="continue">
            {t("Keep playing")}
          </button>
          <button type="button" disabled={busy !== null} onClick={() => void answer("end")} className={bannerButtonClass()} data-story-ending="end">
            {t("End the story here")}
          </button>
          <button type="button" disabled={busy !== null} onClick={() => void answer("later")} className={bannerButtonClass()} data-story-ending="later">
            {t("Not now", { context: "table.storyEnding.later" })}
          </button>
        </>
      }
    >
      <span role="status" className="block text-sm text-stone-300">
        {t("\"{saga}\" is finished. Keep playing and a new story is written for this party, or end the campaign here. There is no hurry: play the way home first if you like.", { saga: ending.saga })}
      </span>
      {error ? <span className="live-in mt-1 block text-xs text-red-300">{error}</span> : null}
    </SessionBanner>
  );
}
