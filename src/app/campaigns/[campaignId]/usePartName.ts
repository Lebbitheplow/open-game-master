"use client";

import { useCallback } from "react";
import { useT } from "@/lib/locale";
import type { ViewPart } from "@/lib/battlemap/view-parts";

export function usePartName(): (part: ViewPart) => string {
  const t = useT();
  // A part whose name the players have not earned (view-parts.ts).
  return useCallback((part: ViewPart) => part.name || (part.mark === "way" ? t("the hidden way") : part.mark === "lever" ? t("the lever") : t("the mechanism")), [t]);
}
