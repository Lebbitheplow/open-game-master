"use client";
import type { Locale } from "../../lib/i18n/translate.ts";

import { Check, Link2, Loader2, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/cn";
import { UserAvatar, ui } from "@/lib/ui";
import { localeTag } from "@/lib/messages-logic";
import { useLocale, useT, useTp } from "@/lib/locale";
import { DiceLookSummary } from "@/components/DiceLookEditor";
import { PageLoading, PageNotice, PageSection, PageShell } from "@/components/PageShell";
import { ScrollStrip } from "@/components/ui/ScrollStrip";
import { GameIcon } from "@/components/ui/GameIcon";
import { ImageLightbox } from "@/components/ui/ImageLightbox";
import { DeleteAccountDialog } from "@/app/settings/DeleteAccountDialog";
import { AvatarCropDialog } from "@/app/settings/AvatarCropDialog";
import { AppearanceSection } from "@/app/settings/AppearanceSection";
import { LanguageSection } from "@/app/settings/LanguageSection";
import { DictationShortcutSection } from "@/app/settings/DictationShortcutSection";
import { BlockedPlayersSection } from "@/app/settings/BlockedPlayersSection";
import { ConnectedAgentsSection } from "@/app/settings/ConnectedAgentsSection";
import { ChangePasswordForm } from "@/app/ChangePasswordForm";
import { currentPathname, currentQuery, replaceAddress } from "@/lib/navigation";
import { shellHost, type ShellHost } from "@/lib/shell-host";
import { MeLoadProblem } from "@/components/MeLoadProblem";
import { StarOnGitHub } from "@/components/StarOnGitHub";
import { useMe } from "@/lib/use-me";
import { prefersReducedMotion } from "@/lib/effects-mode";

// window.odmShell is set once before any page script runs and never changes.
const subscribeNever = () => () => {};

// Where a signed-out page sends the player. In a browser, the front door's
// login form. Inside the desktop or Android app the app owns sign-in, and
// the server's form there signs in for the page alone (the app keeps
// nothing it does, and a Discord account has no password to type), so the
// way back is the app's home, where the world asks for a sign-in the app
// keeps. The account menu draws no Log out in the app for the same reason.
function SignedOutDoor({ shell, children }: { shell: ShellHost | null; children: string }) {
  if (shell) {
    return (
      <button
        type="button"
        onClick={() => shell.showServers()}
        className="inline-flex min-h-10 items-center rounded-md text-amber-200 outline-none hover:text-amber-400 focus-visible:ring-2 focus-visible:ring-amber-300/70"
      >
        App home
      </button>
    );
  }
  return (
    <Link href="/" className="text-amber-200 hover:text-amber-400">
      {children}
    </Link>
  );
}

type Me = {
  id: string;
  username: string;
  avatar: { url: string } | null;
  isAdmin?: boolean;
  discordLinked?: boolean;
  discordAvailable?: boolean;
  hasPassword?: boolean;
  deletionDueAt?: string | null;
};

function dueDate(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(localeTag(locale as Locale), {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

// Account settings: profile picture, password, Discord link, deletion, and
// the About card naming the server.
export default function SettingsPage() {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  const { me, loading, error: meError, setMe, retry: retryMe } = useMe<Me>();
  const shell = useSyncExternalStore<ShellHost | null>(subscribeNever, shellHost, () => null);
  const [cropping, setCropping] = useState(false);
  const [saving, setSaving] = useState(false);
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  // Set once the server has accepted the request: this session is over, so
  // the page turns into the farewell note instead of re-fetching anything.
  const [scheduled, setScheduled] = useState<{ dueAt: string; purged: boolean } | null>(null);
  const [keeping, setKeeping] = useState(false);
  // Server identity for the About section, from the same public endpoint
  // the login form and client apps read. graceDays feeds the deletion copy.
  const [about, setAbout] = useState<{
    serverName: string;
    version: string;
    graceDays: number;
  } | null>(null);
  // A world one of the apps hosts: nobody there chose a password. The app
  // made one up for the host and for each guest and renews their session
  // with it, so changing it only locks the app out of its own seat, and
  // the current password the form asks for is one nobody was ever shown.
  const [deviceWorld, setDeviceWorld] = useState(false);
  // Seeded from the Discord link redirect (?linked=1 / ?error=...). The raw
  // outcome is kept, not the words, so the note follows a language switch.
  const [discordNotice] = useState<"linked" | "taken" | null>(() => {
    if (typeof window === "undefined") return null;
    const query = currentQuery();
    if (query.get("linked") === "1") return "linked";
    if (query.get("error") === "discord_taken") return "taken";
    return null;
  });

  useEffect(() => {
    fetch("/api/auth/providers")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        setDeviceWorld(data?.deviceWorld === true);
        if (data?.serverName && data?.version) {
          setAbout({
            serverName: data.serverName,
            version: data.version,
            graceDays:
              typeof data.accountDeletionGraceDays === "number" ? data.accountDeletionGraceDays : 14,
          });
        }
      })
      .catch(() => undefined);
    const query = currentQuery();
    if (query.get("linked") || query.get("error")) {
      replaceAddress(currentPathname());
    }
  }, []);

  async function setAvatar(avatar: { url: string } | null) {
    setSaving(true);
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatar }),
      });
      if (response.ok && me) {
        setMe({ ...me, avatar });
      }
    } finally {
      setSaving(false);
    }
  }

  async function deleteAccount() {
    if (!me) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const response = await fetch("/api/profile", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(askPassword ? { password: deleteConfirm } : {}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setDeleteError(data.error || t("Could not delete your account."));
        setDeleting(false);
        return;
      }
      setConfirmingDelete(false);
      setScheduled({ dueAt: data.dueAt, purged: data.purged === true });
    } catch {
      setDeleteError(t("Could not delete your account."));
      setDeleting(false);
    }
  }

  async function keepAccount() {
    setKeeping(true);
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepAccount: true }),
      });
      if (response.ok) {
        setMe((current) => (current ? { ...current, deletionDueAt: null } : current));
      }
    } finally {
      setKeeping(false);
    }
  }

  function flashPasswordSaved() {
    setPasswordChanged(true);
    setTimeout(() => setPasswordChanged(false), 2500);
  }

  // The confirm button unlocks on the right password, or on typing DELETE for
  // Discord-only accounts that have no password and in a world one of the
  // apps hosts, whose password nobody was shown (the session is the proof).
  const askPassword = Boolean(me?.hasPassword) && !deviceWorld;
  const deleteReady = askPassword ? deleteConfirm.length > 0 : deleteConfirm === "DELETE";
  const graceDays = about?.graceDays ?? 14;
  const graceCopy =
    graceDays === 0
      ? t("Your account, the campaigns you created, your characters and your pictures are erased immediately.")
      : tp("Your account is signed out everywhere and erased after {count} day, together with the campaigns you created, your characters and your pictures. Signing in before then lets you keep it.", "Your account is signed out everywhere and erased after {count} days, together with the campaigns you created, your characters and your pictures. Signing in before then lets you keep it.", { count: graceDays });

  if (loading) {
    return <PageLoading width="narrow" />;
  }

  if (scheduled) {
    return (
      <PageNotice width="narrow">
        {scheduled.purged
          ? t("Your account and everything it owned have been deleted. ")
          : t("Your account is scheduled for deletion on {date}. You have been signed out everywhere. To keep it, sign in again before then and choose \"Keep my account\". ", { date: dueDate(scheduled.dueAt, locale) })}
        <SignedOutDoor shell={shell}>{t("Back to the front door")}</SignedOutDoor>
      </PageNotice>
    );
  }

  // Not "Log in to manage your account": nothing said the session ended.
  if (meError) {
    return (
      <PageNotice width="narrow" user={null}>
        <MeLoadProblem error={meError} onRetry={retryMe} />
      </PageNotice>
    );
  }

  if (!me) {
    return (
      <PageNotice width="narrow">
        {shell ? t("Your session at this server ended. Sign in again from ") : null}
        <SignedOutDoor shell={shell}>{t("Log in", { context: "settings.deletion.logInFirst" })}</SignedOutDoor>
        {shell ? "." : ` ${t("to manage your account.")}`}
      </PageNotice>
    );
  }

  return (
    <PageShell
      user={me}
      width="narrow"
      glyph="tab-settings"
      title={t("Account settings")}
      blurb={t("Signed in as {name}", { name: me.username, context: "settings.signedInAs" })}
      actions={
        me.isAdmin ? (
          <Link href="/admin" className={ui.btnSecondary}>
            <GameIcon icon={{ kind: "glyph", key: "tab-admin" }} size="size-6" /> {t("Admin panel", { context: "settings.adminPanel" })}
          </Link>
        ) : null
      }
    >
      {/* The page's parts, one tap away, with who each one belongs to: an
          account setting follows you to any device, a device one stays here. */}
      <ScrollStrip as="nav" aria-label={t("Account settings")} className="contents-rail panel">
        {[
          { id: "settings-profile", label: t("Profile"), glyph: "tab-characters" },
          { id: "settings-dice", label: t("Dice"), glyph: "die-d20" },
          ...(deviceWorld ? [] : [{ id: "settings-signin", label: t("Sign-in"), glyph: "tab-admin" }]),
          { id: "settings-appearance", label: t("Appearance"), glyph: "tab-settings" },
          { id: "settings-language", label: t("Language"), glyph: "system-lore" },
          { id: "settings-dictation", label: t("Dictation"), glyph: "ui-speech" },
          { id: "settings-blocked", label: t("Blocked"), glyph: "ui-lock" },
          { id: "settings-agents", label: t("Agents"), glyph: "ui-agent" },
          { id: "settings-account", label: t("Account"), glyph: "quest-failed" },
        ].map((stop) => (
          <button
            key={stop.id}
            type="button"
            onClick={() => {
              const calm = prefersReducedMotion();
              document.getElementById(stop.id)?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
            }}
            className="motion-press"
          >
            <GameIcon icon={{ kind: "glyph", key: stop.glyph }} size="size-7" /> {stop.label}
          </button>
        ))}
      </ScrollStrip>

      <PageSection id="settings-profile" heading={t("Profile picture")} glyph="tab-characters">
        {/* Wraps under the picture on a phone at a large Text size, where
            the button beside it ran off the screen. */}
        <div className="flex flex-wrap items-center gap-5">
          <span className="medallion">
            {me.avatar ? (
              <ImageLightbox
                src={me.avatar.url}
                alt={t("Your avatar")}
                caption={t("Your avatar")}
                className="size-24 rounded-full object-cover"
              />
            ) : (
              // Nobody chose a picture: the sigil this account hashes to, the
              // same one the lobby and the table already show for them.
              <UserAvatar userId={me.id} size="size-24" />
            )}
          </span>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setCropping(true)}
              disabled={saving}
              className={ui.btnPrimary}
            >
              {me.avatar ? t("Change picture") : t("Add picture")}
            </button>
            {me.avatar ? (
              <button
                type="button"
                onClick={() => setAvatar(null)}
                disabled={saving}
                className={cn(ui.btnSmall, "text-xs hover:border-red-500/50 hover:text-red-400")}
              >
                <Trash2 className="size-3.5" /> {t("Remove", { context: "action.remove" })}
              </button>
            ) : null}
          </div>
        </div>
        <p className="mt-3 text-xs text-stone-500">
          {t("Shown next to your name in lobbies and at the table. Character portraits are set on each character.")}
        </p>
      </PageSection>

      <PageSection
        id="settings-dice"
        heading={t("Your dice")}
        glyph="die-d20"
        intro={t("The virtual dice that tumble across every table you sit at. Follows your account on this server, on every device.")}
      >
        <DiceLookSummary />
      </PageSection>

      {deviceWorld ? null : (
      <PageSection id="settings-signin" heading={me.hasPassword === false ? t("Set a password") : t("Password")} glyph="tab-admin">
        {me.hasPassword === false ? (
          <>
            <p className="mb-3 text-sm text-stone-400">
              {t("You sign in with Discord. Set a password to also log in with your username, for example in the desktop and mobile apps.")}
            </p>
            {/* lockCurrent hides the current-password field; the server
                skips verification for accounts that have none. */}
            <ChangePasswordForm
              currentPassword=""
              lockCurrent
              submitLabel={t("Set password")}
              onChanged={() => {
                setMe((current) => (current ? { ...current, hasPassword: true } : current));
                flashPasswordSaved();
              }}
            />
          </>
        ) : (
          <ChangePasswordForm onChanged={flashPasswordSaved} />
        )}
        {passwordChanged ? (
          <p className="reveal mt-2 inline-flex items-center gap-1 text-sm text-emerald-400">
            <Check className="size-4" /> {t("Password saved. Other devices were signed out.")}
          </p>
        ) : null}
      </PageSection>
      )}

      {me.discordAvailable || me.discordLinked ? (
        <PageSection heading={t("Discord")} glyph="system-share">
          {me.discordLinked ? (
            <p className="reveal text-sm text-stone-400">
              <Check className="mr-1 inline size-4 text-emerald-400" />
              {t("Linked. You can sign in with Discord.")}
            </p>
          ) : (
            <a href="/api/auth/discord/start?link=1" className={ui.btnSmall}>
              <Link2 className="size-3.5" /> {t("Link Discord account")}
            </a>
          )}
          {discordNotice ? <p className="live-in mt-2 text-sm text-amber-300">{t(discordNotice === "linked" ? "Discord account linked." : "That Discord account is already linked to another user.")}</p> : null}
        </PageSection>
      ) : null}

      <div id="settings-appearance" className="scroll-mt-16">
        <AppearanceSection />
      </div>
      <div id="settings-language" className="scroll-mt-16">
        <LanguageSection />
      </div>
      <div id="settings-dictation" className="scroll-mt-16">
        <DictationShortcutSection />
      </div>
      <div id="settings-blocked" className="scroll-mt-16">
        <BlockedPlayersSection />
      </div>
      <div id="settings-agents" className="scroll-mt-16">
        <ConnectedAgentsSection />
      </div>
      <span id="settings-account" className="block scroll-mt-16" aria-hidden="true" />

      {me.deletionDueAt ? (
        <PageSection
          heading={t("Deletion scheduled")}
          glyph="quest-failed"
          ribbon={t("Pending")}
          ribbonTone="ember"
          tone="danger"
          intro={t("This account will be permanently deleted on {date}. Until then everything still works, and you can call it off.", { date: dueDate(me.deletionDueAt, locale) })}
        >
          <button
            type="button"
            onClick={keepAccount}
            disabled={keeping}
            className={ui.btnPrimary}
          >
            {keeping ? <Loader2 className="size-4 animate-spin" /> : <Undo2 className="size-4" />}
            {t("Keep my account")}
          </button>
        </PageSection>
      ) : (
        <PageSection
          heading={t("Delete account")}
          glyph="quest-failed"
          ribbon={t("Irreversible")}
          ribbonTone="ember"
          tone="danger"
          intro={graceCopy}
        >
          <button
            type="button"
            onClick={() => {
              setDeleteConfirm("");
              setDeleteError("");
              setConfirmingDelete(true);
            }}
            className={cn(ui.btnSmall, "hover:border-red-500/50 hover:text-red-400")}
          >
            <Trash2 className="size-3.5" /> {t("Delete account")}
          </button>
        </PageSection>
      )}

      <PageSection heading={t("About", { context: "settings.about.title" })} glyph="system-lore">
        {about ? (
          <p className="reveal text-sm text-stone-300">
            {about.serverName} <span className="text-stone-500">v{about.version}</span>
          </p>
        ) : (
          <p className="text-sm text-stone-500">Open Game Master</p>
        )}
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
          <Link href="/rulebook" className={ui.btnSmall}>
            {t("Rulebook")}
          </Link>
          <Link href="/reference" className={ui.btnSmall}>
            {t("Rules reference")}
          </Link>
          <Link href="/terms" className={ui.btnSmall}>
            {t("Terms of service")}
          </Link>
          <Link href="/privacy" className={ui.btnSmall}>
            {t("Privacy policy")}
          </Link>
          <Link href="/licenses" className={ui.btnSmall}>
            {t("Licenses and attribution", { context: "settings.about.licenses" })}
          </Link>
          <StarOnGitHub className={ui.btnSmall} />
        </div>
      </PageSection>

      {cropping ? (
        <AvatarCropDialog
          title={t("Profile picture")}
          onUploaded={(image) => setAvatar({ url: image.url })}
          onClose={() => setCropping(false)}
        />
      ) : null}

      {confirmingDelete ? (
        <DeleteAccountDialog
          hasPassword={askPassword}
          graceCopy={graceCopy}
          graceDays={graceDays}
          value={deleteConfirm}
          onValue={setDeleteConfirm}
          error={deleteError}
          deleting={deleting}
          ready={deleteReady}
          onConfirm={deleteAccount}
          onClose={() => setConfirmingDelete(false)}
        />
      ) : null}
    </PageShell>
  );
}
