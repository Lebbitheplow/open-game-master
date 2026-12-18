"use client";

import { forgetBrowserTableFeats } from "@/lib/srd/feat-effects";
import { forgetBrowserSpecies } from "@/lib/srd/race-id";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { AppWindow, BookOpen, CircleHelp, Info, Lightbulb, LogOut, Palette, SlidersHorizontal, UserRound } from "lucide-react";
import { useHints, writeHints } from "@/lib/hints-pref";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { AboutDialog } from "@/components/AboutDialog";
import { HelpDialog } from "@/components/HelpDialog";
import { setThemePanelOpen } from "@/lib/theme-mode";
import { Tooltip } from "@/components/ui/Tooltip";
import { headerButtonClass } from "@/app/campaigns/[campaignId]/headerButton";
import { GameIcon } from "@/components/ui/GameIcon";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { readWrite } from "@/lib/load-state";
import { appNotice } from "@/components/ui/ConfirmDialog";
import { shellHost, type ShellHost } from "@/lib/shell-host";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// window.odmShell is set once before any page script runs and never changes.
const subscribeNever = () => () => {};

// The book tile and wordmark at the top of a page. In a browser it leads
// to this server's home; inside the desktop or Android app it leads to the
// app's own home screen, because that is what the same mark does on every
// screen of the app, and a mark that does one thing here and nothing there
// is the first thing a newcomer trips over.
export function AppBrand({
  children,
  className,
}: {
  // The tile and wordmark, laid out by the caller.
  children: ReactNode;
  className?: string;
}) {
  const shell = useSyncExternalStore<ShellHost | null>(subscribeNever, shellHost, () => null);
  const t = useT();
  const classes = cn(
    "flex min-w-0 items-center gap-2.5 rounded-md text-left outline-none transition-colors hover:text-amber-200 focus-visible:text-amber-200",
    className,
  );
  if (shell) {
    return (
      <Tooltip content={t("Back to the app's home screen")} side="bottom">
        <button type="button" onClick={() => shell.showServers()} aria-label={t("App home")} className={classes}>
          {children}
        </button>
      </Tooltip>
    );
  }
  return (
    <Link href="/" className={classes}>
      {children}
    </Link>
  );
}

// Inside the desktop or Android app, the one visible way back to the app's
// own home screen (its servers, device world and settings) from any page:
// the account menu offers the same door, but a door behind an avatar is
// not a door a newcomer finds. Renders nothing in a plain browser.
export function AppHomeButton({ className }: { className?: string }) {
  const shell = useSyncExternalStore<ShellHost | null>(subscribeNever, shellHost, () => null);
  const t = useT();
  if (!shell) return null;
  return (
    <Tooltip content={t("Back to the app's home screen")} side="bottom">
      <button
        type="button"
        onClick={() => shell.showServers()}
        aria-label={t("App home")}
        className={headerButtonClass(false, className)}
      >
        <AppWindow className="size-4" />
      </button>
    </Tooltip>
  );
}

// The one account menu, extracted from the home page so every top-level page
// offers the same doors. Only the fields the menu draws from, so any page's
// own user shape (SessionUser, a settings Me) can be passed as-is.
export type AccountMenuUser = {
  username: string;
  avatar?: { url: string } | null;
  isAdmin?: boolean;
  // Present while the account is scheduled for deletion (AppHeader's banner).
  deletionDueAt?: string | null;
};

const itemClass =
  "flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm text-stone-300 outline-none data-[highlighted]:bg-stone-800 data-[highlighted]:text-amber-100";

export function AccountMenu({
  user,
  onLogout,
  onHelp,
}: {
  user: AccountMenuUser;
  // The home page swaps back to the login screen in place; every other page
  // just leaves. Omitting the prop gets the redirect.
  onLogout?: () => void;
  // A page with its own Help (the table, whose dialog also offers the
  // tours) opens that instead of the menu's plain copy.
  onHelp?: () => void;
}) {
  const [helpOpen, setHelpOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const pathname = usePathname();
  // Inside the desktop or Android app the menu grows a door back to the
  // app's server list. The host object is a client-only global, so it is
  // read as an external store with a null server snapshot: server and
  // client markup agree, and the entry appears right after hydration.
  const shell = useSyncExternalStore<ShellHost | null>(subscribeNever, shellHost, () => null);
  const router = useRouter();
  const t = useT();
  const capabilities = useCapabilities();
  const hints = useHints();

  async function logout() {
    // A server that did not log the session out still holds it (audit F8):
    // going on to the signed-out screen told a player on a shared computer
    // they had left when the next visitor would find them signed in.
    const outcome = await readWrite(t, fetch("/api/auth/logout", { method: "POST" }), t("You were not logged out."));
    if (outcome.error !== null) {
      await appNotice(outcome.error);
      return;
    }
    // The next account's tables and library are its own.
    forgetBrowserTableFeats();
    forgetBrowserSpecies();
    if (onLogout) {
      onLogout();
    } else {
      router.push("/");
    }
  }

  return (
    <>
      <DropdownMenu.Root>
        <Tooltip content={t("Account and app menu")} side="bottom">
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              aria-label={t("Account")}
              className="tap-reach rounded-full outline-none transition-shadow duration-150 hover:shadow-glow-gold focus-visible:shadow-glow-gold"
            >
              {user.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={user.avatar.url}
                  alt=""
                  className="size-9 rounded-full border border-amber-500/40 object-cover"
                />
              ) : (
                <span className="flex size-9 items-center justify-center rounded-full border border-stone-600/70 bg-stone-900">
                  <UserRound className="size-4 text-stone-400" />
                </span>
              )}
            </button>
          </DropdownMenu.Trigger>
        </Tooltip>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            collisionPadding={12}
            className="panel z-[60] min-w-56 p-1.5"
          >
            {/* Who is signed in, above what they can do. */}
            <div className="mb-1 flex items-center gap-2.5 border-b border-amber-400/15 px-2 pb-2 pt-1">
              {user.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={user.avatar.url} alt="" className="size-10 rounded-full border border-amber-500/50 object-cover shadow-glow-gold" />
              ) : (
                <span className="flex size-10 items-center justify-center rounded-full border border-amber-500/30 bg-stone-900">
                  <UserRound className="size-5 text-amber-200/70" />
                </span>
              )}
              <span className="min-w-0">
                <span className="gold-title block truncate font-display text-sm tracking-wide">{user.username}</span>
                <span className="eyebrow block text-[9px] text-stone-500">{user.isAdmin ? t("Keeper of this server") : t("Adventurer")}</span>
              </span>
            </div>
            {pathname !== "/" ? (
              <DropdownMenu.Item asChild>
                <Link href="/" className={itemClass}>
                  <GameIcon icon={{ kind: "glyph", key: "tab-campaigns" }} size="size-6" /> {t("All campaigns")}
                </Link>
              </DropdownMenu.Item>
            ) : null}
            <DropdownMenu.Item asChild>
              <Link href="/characters" className={itemClass}>
                <GameIcon icon={{ kind: "glyph", key: "tab-characters" }} size="size-6" /> {t("Characters")}
              </Link>
            </DropdownMenu.Item>
            {hostOffers(capabilities, "sanctuary") ? (
              <DropdownMenu.Item asChild>
                <Link href="/sanctuary" className={itemClass}>
                  <GameIcon icon={{ kind: "glyph", key: "skill-nature" }} size="size-6" /> {t("Sanctuary")}
                </Link>
              </DropdownMenu.Item>
            ) : null}
            <DropdownMenu.Item asChild>
              <Link href="/rulebook" className={itemClass}>
                <GameIcon icon={{ kind: "glyph", key: "system-rules" }} size="size-6" /> {t("Rulebook")}
              </Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item asChild>
              <Link href="/friends" className={itemClass}>
                <GameIcon icon={{ kind: "glyph", key: "tab-friends" }} size="size-6" /> {t("Friends")}
              </Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item
              className={itemClass}
              onSelect={() => setThemePanelOpen(true)}
            >
              <Palette className="size-4" /> {t("Appearance")}
            </DropdownMenu.Item>
            {/* Hints at the table (issue 1410): the Suggest buttons in the Hand
                and beside the message box. Here because this menu is on every
                page, the table included, so the switch is two presses away
                wherever a hint would show. The menu stays open on a press, so
                the knob is seen to move. Only on a host that has hints. */}
            {hostOffers(capabilities, "playerSuggest") ? (
              <DropdownMenu.CheckboxItem
                checked={hints}
                onCheckedChange={(on) => writeHints(on === true)}
                onSelect={(event) => event.preventDefault()}
                className={itemClass}
                data-hints-switch=""
              >
                <Lightbulb className="size-4 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block">{t("Hints")}</span>
                  <span className="menu-hint block text-[11px] leading-tight text-stone-400">{t("A Suggest button on your turn and by the message box")}</span>
                </span>
                {/* Drawn, not pressed: the row is the control, and says its
                    state itself (menuitemcheckbox). */}
                <span className="kit-switch shrink-0" data-menu-switch="" aria-hidden="true">
                  <span className="kit-switch-knob" />
                </span>
              </DropdownMenu.CheckboxItem>
            ) : null}
            <DropdownMenu.Item asChild>
              <Link href="/settings" className={itemClass}>
                <GameIcon icon={{ kind: "glyph", key: "tab-settings" }} size="size-6" /> {t("Settings", { context: "menu.settings" })}
              </Link>
            </DropdownMenu.Item>
            {user.isAdmin ? (
              <DropdownMenu.Item asChild>
                <Link href="/admin" className={itemClass}>
                  <GameIcon icon={{ kind: "glyph", key: "tab-admin" }} size="size-6" /> {t("Admin panel", { context: "menu.adminPanel" })}
                </Link>
              </DropdownMenu.Item>
            ) : null}
            <DropdownMenu.Item
              onSelect={() => (onHelp ? onHelp() : setHelpOpen(true))}
              className={itemClass}
            >
              <CircleHelp className="size-4" /> {t("Help", { context: "menu.help" })}
            </DropdownMenu.Item>
            {/* What this server is running, and whether a newer release is
                out (issue 102). */}
            <DropdownMenu.Item onSelect={() => setAboutOpen(true)} className={itemClass}>
              {/* Inside the app there are two versions: the app's own is in
                  its settings, this one is the server's. */}
              <Info className="size-4" /> {shell ? t("About this server") : t("About", { context: "menu.about" })}
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="my-1 h-px bg-stone-800" />
            {shell ? (
              <DropdownMenu.Item onSelect={() => shell.showServers()} className={itemClass}>
                <AppWindow className="size-4" /> {t("App home")}
              </DropdownMenu.Item>
            ) : null}
            {/* The app's own settings (microphone, playback, dice, updates,
                sharing the device world) and its guide: the app has no
                bar of its own over these pages, so its doors live here. */}
            {shell?.openSettings ? (
              <DropdownMenu.Item onSelect={() => shell.openSettings?.()} className={itemClass}>
                <SlidersHorizontal className="size-4" /> {t("App settings")}
              </DropdownMenu.Item>
            ) : null}
            {shell?.openHelp ? (
              <DropdownMenu.Item onSelect={() => shell.openHelp?.()} className={itemClass}>
                <BookOpen className="size-4" /> {t("App guide")}
              </DropdownMenu.Item>
            ) : null}
            {/* Inside the app there is no account to sign out of: the app
                owns sign-in (and can renew the session on its own), so a
                logout here would only strand the player. "App home" is the
                way back. */}
            {shell ? null : (
              <DropdownMenu.Item onSelect={logout} className={itemClass}>
                <LogOut className="size-4" /> {t("Log out")}
              </DropdownMenu.Item>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {onHelp ? null : <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} />}
      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} isAdmin={Boolean(user.isAdmin)} />
    </>
  );
}
