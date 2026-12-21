"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CLAIM_BEAT_MS, type ClaimKind } from "@/lib/workshop/editing-claims-logic";
import { onEditingChange, useWorkshopShare } from "@/app/workshop/coauthors/share-context";

// An editor's turn on one entry of a shared workshop
// (src/lib/workshop/editing-claims-logic.ts). Opening the editor asks for
// the entry. When someone else holds it the editor waits on the author's
// choice: read it (the form shows, read-only) or take it over. While held,
// the editor beats; if another author takes it, the stream says so at once
// and the form turns read-only, the unsaved words still on screen. Closing
// the editor lets it go, a page closing by beacon. A workshop nobody shares
// asks nothing: `state` is "solo" and the editor works as it always has.

export type HoldState = "solo" | "asking" | "mine" | "held" | "reading";

type Holder = { userId: string; name: string; since: number };
type Hold = { key: string; state: Exclude<HoldState, "solo">; holder: Holder | null };
// `saved`: when the record was last saved and by whom, as the editor opened
// it (only an "open" answers it; an older server never does).
type Answer = { mine?: boolean; holder?: Holder | null; saved?: { name: string; at: string } | null } | null;

export function useEditingHold(kind: ClaimKind, recordId: string | null | undefined, open: boolean) {
  const share = useWorkshopShare();
  const active = Boolean(share?.shared && open && recordId);
  const url = share ? `/api/workshops/${share.workshopId}/editing` : "";
  const key = active ? `${kind}:${recordId}` : "";
  const [stored, setStored] = useState<Hold>({ key: "", state: "asking", holder: null });
  // The save the editor opened on (`base`, sent back with a save so one over
  // a newer save by someone else is refused: src/lib/workshop/record-guard.ts),
  // and the save it was moved to after a refused one was settled.
  const [opened, setOpened] = useState<{ key: string; at: string | undefined }>({ key: "", at: undefined });
  // A hold read for another entry, or none yet, is this one's "asking".
  const hold: Hold = stored.key === key ? stored : { key, state: "asking", holder: null };
  const state: HoldState = active ? hold.state : "solo";
  const stateRef = useRef<HoldState>(state);
  // Our own account, as the server named it when it gave us the hold.
  const myId = useRef("");
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const send = useCallback(
    async (action: "open" | "beat" | "close" | "take"): Promise<Answer> => {
      if (!url || !recordId) return null;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, recordId, action }),
      }).catch(() => null);
      if (!response?.ok) return null;
      return (await response.json().catch(() => null)) as Answer;
    },
    [url, kind, recordId],
  );

  const settle = useCallback(
    (answer: Answer, otherwise: Hold["state"]) => {
      // A server that cannot be asked leaves the editor as it always was.
      if (!answer) return setStored({ key, state: "mine", holder: null });
      if (answer.mine && answer.holder) myId.current = answer.holder.userId;
      setStored({ key, state: answer.mine ? "mine" : otherwise, holder: answer.holder ?? null });
    },
    [key],
  );

  // Open: ask for it; close: let it go.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void send("open").then((answer) => {
      if (cancelled) return;
      settle(answer, "held");
      setOpened({ key, at: answer && "saved" in answer ? (answer.saved?.at ?? "") : undefined });
    });
    const close = () => {
      if (stateRef.current !== "mine" || !url) return;
      navigator.sendBeacon?.(url, new Blob([JSON.stringify({ kind, recordId, action: "close" })], { type: "application/json" }));
    };
    window.addEventListener("pagehide", close);
    return () => {
      cancelled = true;
      window.removeEventListener("pagehide", close);
      if (stateRef.current === "mine") void send("close");
    };
  }, [active, send, settle, kind, recordId, url, key]);

  // Beat while held. A beat answered with another holder turns the form
  // read-only: the stream's word was missed, or the hold lapsed.
  useEffect(() => {
    if (state !== "mine") return;
    const timer = window.setInterval(() => {
      void send("beat").then((answer) => {
        if (answer && !answer.mine) settle(answer, "reading");
      });
    }, CLAIM_BEAT_MS);
    return () => window.clearInterval(timer);
  }, [state, send, settle]);

  // The stream: someone took it, or let it go. Our own hold echoes back
  // with our own id and moves nothing.
  useEffect(() => {
    if (!active) return;
    return onEditingChange((change) => {
      if (`${change.kind}:${change.recordId}` !== key) return;
      const current = stateRef.current;
      if (current === "mine") {
        if (change.holder && change.holder.userId !== myId.current) setStored({ key, state: "reading", holder: change.holder });
        return;
      }
      if (current === "held" || current === "reading") setStored({ key, state: current, holder: change.holder });
    });
  }, [active, key]);

  const takeOver = useCallback(async () => {
    const answer = await send("take");
    if (answer?.mine) settle(answer, "mine");
  }, [send, settle]);

  const holder = hold.holder;
  const readOnly = useCallback(() => setStored({ key, state: "reading", holder }), [key, holder]);
  // After a refused save: the other save is now the one this form stands on.
  const rebase = useCallback((at: string) => setOpened({ key, at }), [key]);
  const base = active && opened.key === key ? opened.at : undefined;

  return { state, holder, takeOver, readOnly, base, rebase, locked: state === "held" || state === "reading" || state === "asking" };
}
