"use client";

import { Check, Copy, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { GameIcon } from "@/components/ui/GameIcon";
import { StarOnGitHub } from "@/components/StarOnGitHub";
import type { BuildInfo, UpdateStatus } from "@/lib/build-info";
import { copyText } from "@/lib/clipboard";
import { cn } from "@/lib/cn";
import { interpolate } from "@/lib/i18n/translate";
import { shellHost } from "@/lib/shell-host";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";
import { localeTag, type Locale } from "@/lib/messages-logic";

// About this server (issue 102): the release it runs, the exact build behind
// that number, and whether a newer release is out. It exists so "is the fix
// in what I am running?" can be answered from the browser, and so a problem
// can be reported with the build it happened on: the Copy button puts that
// on the clipboard in the shape an issue wants. The link to the issues is
// the admin's alone: a player tells whoever runs the server, who can check
// its setup before anything reaches GitHub (issue #459's follow-up).

type About = {
  serverName: string;
  build: BuildInfo;
  update: UpdateStatus;
  repositoryUrl: string;
  canRecheck: boolean;
};

function day(iso: string, locale: Locale): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(locale === "zh" ? localeTag(locale) : undefined, { year: "numeric", month: "long", day: "numeric" });
}

function moment(iso: string, locale: Locale): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(locale === "zh" ? localeTag(locale) : undefined, { dateStyle: "medium", timeStyle: "short" });
}

// The build in a sentence: what the label's metadata means, for someone who
// does not read git.
function buildLine(build: BuildInfo, t: typeof interpolate): string {
  if (!build.known) {
    return t("This build did not record which commit it was made from.");
  }
  const tag = build.tag;
  let where: string;
  if (build.release) {
    where = t("The {tag} release, exactly as published.", { tag });
  } else if (tag.replace(/^v/, "") !== build.version) {
    where = t("A development build, not a published release.");
  } else if (build.ahead > 0) {
    where = build.ahead === 1
      ? t("1 change newer than the {tag} release.", { tag })
      : t("{count} changes newer than the {tag} release.", { count: build.ahead, tag });
  } else {
    where = t("Based on the {tag} release.", { tag });
  }
  return build.dirty ? t("{where} Built with local changes that are in no commit.", { where }) : where;
}

function reportText(about: About): string {
  const { build, update } = about;
  const inApp = shellHost() ? "yes" : "no";
  return [
    `Open Game Master ${build.label}`,
    `Commit: ${build.commit || "unknown"}${build.dirty ? " (with uncommitted changes)" : ""}`,
    `Built: ${build.builtAt || "unknown"}`,
    `Latest release: ${"latest" in update ? update.latest.version : update.state === "off" ? "not checked" : "could not check"}`,
    ...("channel" in update ? [`Update channel: ${update.channel}`] : []),
    `Inside the desktop or Android app: ${inApp}`,
    `Browser: ${navigator.userAgent}`,
  ].join("\n");
}

// Null when the server could not be asked. `fresh` has it look for a newer
// release again now (an admin's button) instead of using its kept answer.
async function ask(fresh: boolean): Promise<About | null> {
  try {
    const response = await fetch(`/api/about${fresh ? "?fresh=1" : ""}`, { cache: "no-store" });
    return response.ok ? ((await response.json()) as About) : null;
  } catch {
    return null;
  }
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-t border-stone-800/70 py-2 first:border-t-0">
      <dt className="eyebrow shrink-0 text-[10px] text-stone-500">{label}</dt>
      <dd className="min-w-0 break-words text-right text-sm text-stone-200">{children}</dd>
    </div>
  );
}

function UpdateLine({ update, build }: { update: UpdateStatus; build: BuildInfo }) {
  const reader = useT();
  const t = reader.locale === "zh" ? reader : interpolate;
  if (update.state === "off") {
    return (
      <p className="text-sm text-stone-400">
        {update.reason === "device_world"
          ? t("This world runs inside the app, so it is updated by updating the app (App settings).")
          : t("This server does not look for new releases (ODM_UPDATE_CHECK is off).")}
      </p>
    );
  }
  if (update.state === "unknown") {
    return <p className="text-sm text-stone-400">{t("Could not reach GitHub to look for a newer release.")}</p>;
  }
  const { latest } = update;
  const released = day(latest.publishedAt, reader.locale);
  // On the stable channel the newest release is always a stable one; on the
  // beta channel it may be either.
  const kind = update.channel === "stable" ? t("stable release") : latest.prerelease ? t("beta") : t("release");
  if (update.state === "available") {
    const version = { kind: latest.prerelease ? reader("Beta") : reader("Version"), latest: latest.version, current: build.version };
    return (
      <div className="live-in rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5">
        <p className="text-sm text-amber-100">
          {released
            ? t("{kind} {latest} is out ({date}). This server runs {current}.", { ...version, date: released })
            : t("{kind} {latest} is out. This server runs {current}.", version)}
        </p>
        <a href={latest.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-amber-300 underline-offset-2 hover:underline">
          {t("What is new in {version}", { version: latest.version })} <ExternalLink className="size-3" />
        </a>
        <p className="mt-1 text-xs text-stone-400">{t("Updating is done by whoever runs this server.")}</p>
      </div>
    );
  }
  return (
    <p className="flex items-center gap-1.5 text-sm text-stone-200">
      <Check className="size-4 shrink-0 text-emerald-500" />
      {update.state === "ahead"
        ? t("Newer than the latest {kind} ({version}).", { kind, version: latest.version })
        : t("Up to date: {version} is the latest {kind}.", { kind, version: latest.version })}
    </p>
  );
}

export function AboutDialog({ open, onOpenChange, isAdmin = false }: { open: boolean; onOpenChange: (open: boolean) => void; isAdmin?: boolean }) {
  // Version and channel labels already follow the reader in every language.
  // The rest of this dialog has a complete translation only in Chinese.
  const reader = useT();
  const t = reader.locale === "zh" ? reader : interpolate;
  const [about, setAbout] = useState<About | null>(null);
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);

  // Asked each time the dialog opens: it is opened to learn what is running
  // now, and a server may have been updated since the page was loaded.
  useEffect(() => {
    if (!open) {
      return;
    }
    let live = true;
    void ask(false).then((answer) => {
      if (live) {
        setAbout(answer ?? null);
        setFailed(answer === null);
      }
    });
    return () => {
      live = false;
    };
  }, [open]);

  async function copy() {
    if (!about) return;
    // Refused everywhere (no clipboard, no fallback): the details stay on screen.
    if (await copyText(reportText(about))) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  }

  const build = about?.build;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("About")}
      icon={<GameIcon icon={{ kind: "glyph", key: "system-rules" }} size="size-6" />}
      width="w-[min(92vw,30rem)]"
    >
      {!about || !build ? (
        <p className="flex items-center gap-2 text-sm text-stone-400" role="status">
          {failed ? t("Could not ask this server what it is running.") : <><Loader2 className="size-4 animate-spin" /> {t("Asking the server...")}</>}
        </p>
      ) : (
        <div className="reveal space-y-4">
          <div>
            <p className="gold-title font-display text-xl tracking-wide">Open Game Master</p>
            <p className="mt-0.5 text-sm text-stone-300">
              {reader("Version")} <span className="font-code text-amber-100">{build.version}</span>
              {about.serverName && about.serverName !== "Open Game Master" ? <span className="text-stone-500">{t(" on {server}", { server: about.serverName })}</span> : null}
            </p>
          </div>

          <UpdateLine update={about.update} build={build} />

          <dl className="rounded-lg border border-stone-700/60 bg-stone-900/40 px-3">
            <Row label={t("Build")}>
              <span className="font-code text-[13px]">{build.label}</span>
            </Row>
            {build.shortCommit ? (
              <Row label={t("Commit")}>
                <a
                  href={`${about.repositoryUrl}/commit/${build.commit}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-code text-[13px] text-amber-200 underline-offset-2 hover:underline"
                >
                  {build.shortCommit} <ExternalLink className="size-3" />
                </a>
              </Row>
            ) : null}
            {build.builtAt ? <Row label={t("Built")}>{moment(build.builtAt, reader.locale)}</Row> : null}
            {"channel" in about.update ? <Row label={reader("Update channel")}>{about.update.channel === "beta" ? reader("Beta (nightly builds)") : reader("Stable", { context: "about.stableChannel" })}</Row> : null}
            {"checkedAt" in about.update ? <Row label={t("Checked for updates")}>{moment(about.update.checkedAt, reader.locale)}</Row> : null}
          </dl>
          <p className={cn("text-xs leading-relaxed", build.dirty ? "text-amber-300/90" : "text-stone-500")}>{buildLine(build, t)}</p>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void copy()} className={cn(ui.btnSmall, "gap-1.5")}>
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              {copied ? t("Copied") : isAdmin ? t("Copy details for a bug report") : t("Copy these details")}
            </button>
            {about.canRecheck && about.update.state !== "off" ? (
              <button
                type="button"
                disabled={checking}
                onClick={async () => {
                  setChecking(true);
                  const answer = await ask(true);
                  if (answer) {
                    setAbout(answer);
                  }
                  setChecking(false);
                }}
                className={cn(ui.btnSmall, "gap-1.5")}
              >
                <RefreshCw className={cn("size-3.5", checking && "animate-spin")} /> {t("Check again")}
              </button>
            ) : null}
          </div>
          {shellHost() ? (
            <p className="text-xs text-stone-500">{t("This is the server you are connected to. The app's own version is in App settings.")}</p>
          ) : null}
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <a href={`${about.repositoryUrl}/releases`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-stone-400 underline-offset-2 hover:text-amber-200 hover:underline">
              {t("Release notes")} <ExternalLink className="size-3" />
            </a>
            <StarOnGitHub className="text-stone-400 underline-offset-2 hover:text-amber-200 hover:underline" />
            {isAdmin ? (
              <a href={`${about.repositoryUrl}/issues`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-stone-400 underline-offset-2 hover:text-amber-200 hover:underline">
                {t("Report a problem")} <ExternalLink className="size-3" />
              </a>
            ) : (
              <span className="text-stone-500">{t("Something not working? Tell whoever runs this server.")}</span>
            )}
          </p>
        </div>
      )}
    </Dialog>
  );
}
