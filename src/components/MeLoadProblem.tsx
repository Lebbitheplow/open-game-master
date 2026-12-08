"use client";

import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";
import type { MeLoadFailure } from "@/lib/load-me";

// The line a page shows when it could not learn who is signed in, with a way
// to ask again (audit F1). It stands where the page would otherwise have
// drawn its signed-out door or its "Admins only." notice, neither of which
// is known to be true. Phrasing content only, so it sits inside PageNotice's
// paragraph as well as in a card of its own.
export function MeLoadProblem({ error, onRetry }: { error: MeLoadFailure; onRetry: () => void }) {
  const t = useT();
  return (
    <>
      <span role="alert" className="block">
        {error === "network"
          ? t("Could not reach the server. Check your connection and try again.")
          : t("The server did not answer as it should. It may be restarting. Try again in a moment.")}
      </span>
      <button type="button" className={`${ui.btnSecondary} mt-3`} onClick={onRetry}>
        {t("Try again")}
      </button>
    </>
  );
}
