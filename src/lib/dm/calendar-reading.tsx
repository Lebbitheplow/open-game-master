"use client";
import { createContext, useContext, type ReactNode } from "react";
import type { CalendarDefinition } from "./calendar";
const CalendarReading = createContext<CalendarDefinition | null>(null);
export function CalendarReadingProvider({ calendar, children }: { calendar?: CalendarDefinition; children: ReactNode }) {
  return <CalendarReading.Provider value={calendar ?? null}>{children}</CalendarReading.Provider>;
}
export const useCalendarReading = () => useContext(CalendarReading);
