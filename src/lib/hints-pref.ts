"use client";

import { useSyncExternalStore } from "react";
import { readStored, writeStored } from "@/lib/safe-storage";

// Whether this device offers hints at the table (issue 1410): the Suggest
// button in the Hand on a player's turn, and the one beside the message box
// out of a fight. On unless the player switches it off in the account menu
// (src/components/AccountMenu.tsx), which is on every page, the table
// included. Kept per device, like the turn chime and the motion choice: a
// shared tablet at the table and a player's own phone can differ.
const KEY = "odm:hints";
const EVENT = "odm-hints-pref";

export function readHints(): boolean {
  if (typeof window === "undefined") {
    return true;
  }
  return readStored(KEY) !== "off";
}

export function writeHints(on: boolean) {
  // On is the default, so it stores nothing.
  writeStored(KEY, on ? null : "off");
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(listener: () => void) {
  window.addEventListener(EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

export function useHints(): boolean {
  return useSyncExternalStore(subscribe, readHints, () => true);
}
