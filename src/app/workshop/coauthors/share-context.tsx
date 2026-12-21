"use client";

import { createContext, useContext } from "react";

// Whether the workshop on screen is shared, for the editors deep inside its
// tools: they ask for turns, say who last saved an entry and read the
// owner's shelf only then (src/lib/db/workshop-coauthors.ts). Absent at a
// play table and in the library, where nothing here applies.
export type WorkshopShare = {
  workshopId: string;
  access: "owner" | "coauthor";
  // Someone besides the owner writes in it.
  shared: boolean;
};

const ShareContext = createContext<WorkshopShare | null>(null);

export const WorkshopShareProvider = ShareContext.Provider;

export function useWorkshopShare(): WorkshopShare | null {
  return useContext(ShareContext);
}

// The query a shelf request from inside a workshop carries, so a co-author
// reads and writes the owner's Homebrew; "" anywhere else.
export function shelfQuery(workshopId: string | undefined, joiner: "?" | "&" = "?"): string {
  return workshopId ? `${joiner}workshop=${encodeURIComponent(workshopId)}` : "";
}

// Who holds which entry open, as the workshop's event stream tells it
// (useWorkshopVersions.ts forwards editing_changed here), for every hold
// hook on the page.
export type EditingChange = { kind: string; recordId: string; holder: { userId: string; name: string; since: number } | null };

const listeners = new Set<(change: EditingChange) => void>();

export function onEditingChange(listener: (change: EditingChange) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitEditingChange(change: EditingChange): void {
  for (const listener of listeners) listener(change);
}
