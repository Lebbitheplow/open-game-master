"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageLoading, PageNotice } from "@/components/PageShell";
import { MeLoadProblem } from "@/components/MeLoadProblem";
import { loadMe, type MeLoadFailure } from "@/lib/load-me";
import { useT } from "@/lib/locale";
import type { EnvDefaults, MaskedConfig } from "@/app/admin/AdminSettingsFields";
import { SetupWizard, type SetupInfo } from "@/app/setup/SetupWizard";

type Me = { id: string; username: string; isAdmin: boolean; avatar?: { url: string } | null };

// The guided setup (docs: README "Quick start"). A fresh server's first
// account lands here; an admin can come back from the admin panel any time.
// Every API it calls re-checks the admin flag server-side.
export default function SetupPage() {
  const t = useT();
  const [me, setMe] = useState<Me | null>(null);
  const [meError, setMeError] = useState<MeLoadFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [config, setConfig] = useState<MaskedConfig | null>(null);
  const [env, setEnv] = useState<EnvDefaults | null>(null);
  const [info, setInfo] = useState<SetupInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    (async () => {
      const answer = await loadMe<Me>();
      if (!live) return;
      const user = "error" in answer ? null : answer.user;
      setMeError("error" in answer ? answer.error : null);
      setMe(user);
      if (user?.isAdmin) {
        const [settings, setup] = await Promise.all([
          fetch("/api/admin/settings").then((response) => (response.ok ? response.json() : null)).catch(() => null),
          fetch("/api/admin/setup").then((response) => (response.ok ? response.json() : null)).catch(() => null),
        ]);
        if (!live) return;
        if (settings?.config) setConfig(settings.config as MaskedConfig);
        if (settings?.envDefaults) setEnv(settings.envDefaults as EnvDefaults);
        if (setup) setInfo(setup as SetupInfo);
      }
      setLoading(false);
    })();
    return () => {
      live = false;
    };
  }, [attempt]);

  if (loading) {
    return <PageLoading />;
  }

  // Not "Only the server's admins": nothing said this account is not one.
  if (meError) {
    return (
      <PageNotice user={null}>
        <MeLoadProblem
          error={meError}
          onRetry={() => {
            setLoading(true);
            setAttempt((count) => count + 1);
          }}
        />
      </PageNotice>
    );
  }

  if (!me?.isAdmin) {
    return (
      <PageNotice user={me}>
        {t("Only the server's admins can set it up.")}{" "}
        <Link href="/" className="text-amber-200 hover:text-amber-400">
          {t("Back to campaigns")}
        </Link>
      </PageNotice>
    );
  }

  // A world one of the apps hosts is set up on the app's Story AI screen.
  if (info?.deviceWorld) {
    return (
      <PageNotice user={me}>
        {t("This world runs inside the app, which sets up its storyteller on its Story AI screen.")}{" "}
        <Link href="/admin" className="text-amber-200 hover:text-amber-400">
          {t("Open the admin panel")}
        </Link>
      </PageNotice>
    );
  }

  if (!config || !env || !info) {
    return (
      <PageNotice user={me}>
        {t("The setup could not load this server's settings.")}{" "}
        <Link href="/admin" className="text-amber-200 hover:text-amber-400">
          {t("Open the admin panel")}
        </Link>
      </PageNotice>
    );
  }

  return (
    <main className="su-page bg-starfield">
      <div className="su-shell panel ornate texture-noise shadow-elev-2">
        <SetupWizard config={config} env={env} info={info} />
      </div>
    </main>
  );
}
