"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";
import type { CharacterLoadFailure } from "./edit/load-character";

// Why a character page could not open, and a way to try again. A dropped
// connection or a server fault is not a missing character: read as one, the
// player was told their hero was gone and had nothing to do but leave.
export function CharacterLoadProblem({ error, onRetry, backLabel }: { error: CharacterLoadFailure | null; onRetry: () => void; backLabel: string }) {
  const t = useT();
  return (
    <div className={cn(ui.card, "ornate texture-noise flex flex-col items-center gap-3 px-6 py-8 text-center")}>
      <p role="alert" className="font-serif text-sm text-stone-300">
        {error === "network" ? t("Could not reach the server. Check your connection and try again.")
          : error === "signed-out" ? t("Your session has ended. Sign in, then try again.")
            : error === "not-found" ? t("Character not found or you do not have access to it.")
              : t("The server could not load this character. Try again.")}
      </p>
      <button type="button" className={ui.btnSecondary} onClick={onRetry}>
        {t("Try again")}
      </button>
      <Link href="/characters" className={ui.btnSecondary}>
        {backLabel}
      </Link>
    </div>
  );
}
