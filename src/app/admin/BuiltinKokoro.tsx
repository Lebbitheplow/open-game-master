"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";
import type { kokoroStatus } from "@/lib/kokoro-install";

type Status = ReturnType<typeof kokoroStatus>;

export function BuiltinKokoro() {
  const t = useT();
  const [status, setStatus] = useState<Status | null>(null);
  const [failed, setFailed] = useState(false);
  const [request, setRequest] = useState<"GET" | "POST" | null>("GET");

  useEffect(() => {
    if (!request) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh(method: string) {
      try {
        const response = await fetch("/api/admin/kokoro", { method, cache: "no-store" });
        if (!response.ok) throw new Error();
        const next: Status = await response.json();
        if (!live) return;
        setFailed(false);
        setStatus(next);
        if (next.installing) {
          timer = setTimeout(() => void refresh("GET"), 1000);
          return;
        }
      } catch {
        if (live) setFailed(true);
      }
      if (live) setRequest(null);
    }
    void refresh(request);
    return () => { live = false; clearTimeout(timer); };
  }, [request]);

  const mb = (bytes: number) => Math.round(bytes / 1_000_000);
  return (
    <div className="mt-3 space-y-2 rounded-lg border border-stone-700/60 p-3 text-sm text-stone-300" data-builtin-kokoro>
      <p>{t("The host downloads the model, 28 English voices and the tools that read them, once. Players need no download. Save settings to use this engine.")}</p>
      {failed ? (
        <p role="alert" className="text-red-400">{t("Could not check the Kokoro download. Try again.")}</p>
      ) : status?.error ? (
        <p role="alert" className="text-red-400">{t(status.error)}</p>
      ) : null}
      <div role="status">
        {failed ? null : !status ? t("Checking the download…") : !status.supported
          ? t("This Android host cannot run built-in Kokoro. Choose a speech server instead.")
          : status.installed ? t("Kokoro is installed. Test narration to hear it.")
          : status.installing ? (
            <>
              <p>{t("Downloading Kokoro · {loaded} of {total} MB", { loaded: mb(status.loaded), total: mb(status.total) })}</p>
              <progress aria-label={t("Kokoro download")} className="w-full" max={status.total} value={status.loaded} />
            </>
          ) : null}
      </div>
      {failed || (status?.supported && !status.installed && !status.installing) ? (
        <button type="button" className={ui.btnSecondary} disabled={Boolean(request)} onClick={() => setRequest(failed ? "GET" : "POST")}>
          <Download aria-hidden="true" className="size-4" />
          {failed ? t("Check again") : status?.error ? t("Retry download") : t("Download Kokoro ({size} MB)", { size: mb(status!.total) })}
        </button>
      ) : null}
    </div>
  );
}
