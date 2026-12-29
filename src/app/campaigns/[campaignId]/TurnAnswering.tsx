"use client";

import { createContext, useContext } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import { ownLineWaiting } from "@/lib/dm/own-line-waits-logic";

// The hero whose own move the GM is still answering, on their own turn
// (src/lib/dm/own-line-waits-logic.ts): the End turn controls wait for that
// reply and say so. The server holds the same rule on the route, so a screen
// that does not know it is refused in the same words.
//
// Read from what the screen already holds, the messages and the GM's status,
// so it is true the moment the card lands and stops the moment the narration
// does, with nothing more for the server to send.
const TurnAnsweringContext = createContext<string | null>(null);

export const TurnAnsweringProvider = TurnAnsweringContext.Provider;

type Line = Parameters<typeof ownLineWaiting>[0][number];

// The acting hero's id while a GM reply is on its way for a line of theirs,
// or null. `dmStatus` is "idle" when nothing is being answered: then End turn
// is open, as on the server (a failed reply must not lock the player in).
export function answeringCharacter(messages: readonly Line[], dmStatus: string, encounter: PublicEncounter | null | undefined): string | null {
  const acting = encounter?.orderReady ? encounter.acting?.id : null;
  if (!acting || dmStatus === "idle") {
    return null;
  }
  return ownLineWaiting(messages, acting) ? acting : null;
}

// Whether this hero's End turn waits on the GM's reply.
export function useTurnAnswering(characterId: string | null | undefined): boolean {
  const answering = useContext(TurnAnsweringContext);
  return Boolean(characterId && answering === characterId);
}

// Whether the turn under way waits, whoever's it is: the floor banner shows
// its End turn only to the player whose turn it is.
export function useAnyTurnAnswering(): boolean {
  return useContext(TurnAnsweringContext) !== null;
}

type T = (key: string, vars?: Record<string, string | number>) => string;

// The words each End turn control shows while it waits.
export function turnAnsweringLine(t: T): string {
  return t("The GM is still answering your last move. You can end your turn once that is told.");
}

// Said politely to a screen reader, and faded in as the turn's other notes.
export function TurnAnsweringNote({ className }: { className?: string }) {
  const t = useT();
  return (
    <span role="status" aria-live="polite" className={cn("block animate-fade-up text-xs text-amber-200", className)}>
      {turnAnsweringLine(t)}
    </span>
  );
}
