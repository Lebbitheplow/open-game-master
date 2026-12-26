"use client";

import { useEffect } from "react";
import { LostPage } from "@/components/LostPage";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";

// A page that broke while it was drawn. The table and everything on the
// server stand as they were, so the page can be drawn again.
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useT();
  useEffect(() => {
    // For the browser's console, which a problem report quotes.
    console.error(error);
  }, [error]);
  return (
    <LostPage
      art="scrolls"
      title={t("Something went wrong.")}
      hint={t("Nothing you saved is lost.")}
      action={
        <button type="button" onClick={() => retry()} className={ui.btnPrimary}>
          {t("Try again")}
        </button>
      }
    />
  );
}
