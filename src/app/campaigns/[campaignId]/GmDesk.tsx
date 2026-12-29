"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { TableTimer } from "@/lib/dm/table-timer-logic";
import type { TableCurtain } from "@/lib/dm/table-curtain-logic";

// What the GM's fight tracker needs from the table that the order panel was
// never handed: the party's sheets, the table's rules for the console forms,
// the timer, the standby screen and who stands on the board. The order panel
// opens in three places (the side panel, the board's order dialog, the
// encounter panel), and this saves threading the same five props through
// each. Only the seat that runs the fight is given one; anywhere else, and in
// a screen built without it, the panel is the plain order it always was.
export type GmDesk = {
  sheets: CharacterSheet[];
  variantRules: { supplies?: boolean; popScares?: boolean; levelUp?: boolean };
  tableTimer: TableTimer | null;
  curtain: TableCurtain | null;
  // The combatants standing on the board, by ref id: hiding is a board
  // token's flag (src/lib/dm/board.ts), so the eye shows only for them.
  onBoard: ReadonlySet<string>;
  genre?: string | null;
};

const GmDeskContext = createContext<GmDesk | null>(null);

export function GmDeskProvider({ value, children }: { value: GmDesk | null; children: ReactNode }) {
  return <GmDeskContext.Provider value={value}>{children}</GmDeskContext.Provider>;
}

export function useGmDesk(): GmDesk | null {
  return useContext(GmDeskContext);
}
