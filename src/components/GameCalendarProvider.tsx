"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { CalendarDefinition } from "@/lib/dm/calendar";

const GameCalendarContext = createContext<CalendarDefinition | null>(null);

export function GameCalendarProvider({ calendar, children }: { calendar: CalendarDefinition; children: ReactNode }) {
  return <GameCalendarContext.Provider value={calendar}>{children}</GameCalendarContext.Provider>;
}

export function useGameCalendar() {
  return useContext(GameCalendarContext);
}
