import { useSyncExternalStore } from "react";
import { readStored, writeStored } from "@/lib/safe-storage";

// How this device draws the lines people speak in the story: a card with the
// speaker's face and name, or the passage as the GM wrote it, quotation marks
// and all (issue 1612). The reader's own, like the reading font: nothing about
// the passage, its voices or what anyone else sees changes with it.

export type DialogueStyle = "cards" | "prose";

const KEY = "odm.dialogue";
const EVENT = "odm:dialogue";

export function readDialogueStyle(): DialogueStyle {
  return readStored(KEY) === "prose" ? "prose" : "cards";
}

export function writeDialogueStyle(style: DialogueStyle): void {
  writeStored(KEY, style === "cards" ? null : style);
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

export function useDialogueStyle(): DialogueStyle {
  return useSyncExternalStore(subscribe, readDialogueStyle, () => "cards");
}
