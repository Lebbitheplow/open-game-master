"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { CampaignMessage } from "@/lib/db/messages";
import { JUMP_PAGE, JUMP_REACH, jumpWhere, mergeOlder, type JumpTarget } from "@/lib/chronicle-jump-logic";
import { readLoad } from "@/lib/load-state";
import { odmLocaleHeaders, useT } from "@/lib/locale";

// "Jump to message" on a pinned memory and "Jump to the story" on a line of
// the voice transcript both land in the chronicle (MessageList). The panels
// that offer them sit beside it, or on a phone in its place, so the jump
// lives with the table (SessionView): it brings in older lines when the
// target is further back than the snapshot's hundred, shows the chronicle,
// and hands MessageList a request it scrolls to and flashes. Anything it
// cannot show is said in plain words, never a press that does nothing.

export type ChronicleJumpRequest = JumpTarget & { key: number };

export type ChronicleJump = {
  jump: (target: JumpTarget) => Promise<void>;
  // A sentence the panel wants said where the jump's own are said.
  say: (text: string) => void;
};

const ChronicleJumpContext = createContext<ChronicleJump | null>(null);
export const ChronicleJumpProvider = ChronicleJumpContext.Provider;

// Null outside a table: the panels leave their jump out there.
export function useChronicleJump(): ChronicleJump | null {
  return useContext(ChronicleJumpContext);
}

export function useChronicleJumper({
  campaignId,
  messages,
  addOlder,
  show,
  say,
}: {
  campaignId: string;
  messages: CampaignMessage[];
  addOlder?: (messages: CampaignMessage[]) => void;
  // Brings the chronicle forward: the chat view on a phone, the story on a
  // stage that holds the board.
  show: () => void;
  say: (text: string) => void;
}): { value: ChronicleJump; request: ChronicleJumpRequest | null; missed: () => void } {
  const t = useT();
  // Read when the jump runs, not when it was made: a press after new lines
  // came in looks among them.
  const heldRef = useRef(messages);
  useEffect(() => {
    heldRef.current = messages;
  }, [messages]);
  const [request, setRequest] = useState<ChronicleJumpRequest | null>(null);

  const jump = useCallback(
    async (target: JumpTarget) => {
      let held = heldRef.current;
      let where = jumpWhere(held, target);
      const fetched: CampaignMessage[] = [];
      let before: number | null = held.length ? held[0].seq : null;
      while (where === "older") {
        if (fetched.length >= JUMP_REACH) {
          say(t("That moment is more than a thousand lines back, further than the table can show at once."));
          return;
        }
        const outcome = await readLoad<{ messages: CampaignMessage[]; olderBefore: number | null }>(
          t,
          fetch(`/api/campaigns/${campaignId}/messages?limit=${JUMP_PAGE}${before !== null ? `&before=${before}` : ""}`, { headers: odmLocaleHeaders() }),
          t("The earlier story"),
        );
        if (!outcome.payload) {
          say(outcome.error);
          return;
        }
        const page = outcome.payload.messages ?? [];
        fetched.push(...page);
        held = mergeOlder(held, page);
        where = jumpWhere(held, target);
        if (where === "older") {
          if (outcome.payload.olderBefore === null || !page.length) {
            // The start of the story: a moment before it lands on its first
            // line; a message that is not there is gone.
            where = target.messageId ? "missing" : "here";
          } else {
            before = outcome.payload.olderBefore;
          }
        }
      }
      if (where === "missing") {
        say(t("That message is no longer in the story. It was taken back or removed."));
        return;
      }
      if (fetched.length) {
        addOlder?.(fetched);
      }
      show();
      setRequest({ ...target, key: Date.now() });
    },
    [campaignId, addOlder, show, say, t],
  );
  // MessageList looked and found nothing to land on (the chronicle is not
  // drawn for this seat, or the line left as it arrived).
  const missed = useCallback(() => say(t("That part of the story could not be shown here.")), [say, t]);
  // Stable while the table's callbacks are, so the panels reading it do
  // not redraw with every line of the chronicle.
  const value = useMemo<ChronicleJump>(() => ({ jump, say }), [jump, say]);
  return { value, request, missed };
}
