"use client";

import { Check, Copy, KeyRound, Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { UserAvatar, ui } from "@/lib/ui";
import { copyText } from "@/lib/clipboard";
import { KebabMenu } from "@/components/KebabMenu";
import { PageSkeleton } from "@/components/PageSkeleton";
import { LoadFailed } from "@/app/campaigns/[campaignId]/PanelKit";
import { readLoad, useLoadStatus } from "@/lib/load-state";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { GameIcon } from "@/components/ui/GameIcon";
import { SectionHead } from "@/components/ui/SectionHead";
import { useT, useTp } from "@/lib/locale";

type AdminUser = {
  id: string;
  username: string;
  avatar: { url: string } | null;
  isAdmin: boolean;
  mustChangePassword: boolean;
  hasDiscord: boolean;
  hasPassword: boolean;
  campaignCount: number;
  createdAt: string;
  // Set while the user has a self-service deletion pending.
  deletionDueAt: string | null;
  // The host of a world one of the apps runs: only they may demote, reset
  // or delete their own account (the server refuses anyone else).
  isHost?: boolean;
};

// User management: promote/demote admins, reset passwords (temp password
// shown exactly once), delete accounts. All actions re-checked server-side.
export function AdminUsersPanel({ meId }: { meId: string }) {
  const t = useT();
  const tp = useTp();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [tempPassword, setTempPassword] = useState<{ username: string; password: string } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);

  // A read that fails is said, with a way to ask again (audit F9): the
  // panel drew its skeleton for good, and a failed refresh after an action
  // took the rows away with it.
  const { loadError, settle } = useLoadStatus();

  const refresh = useCallback(() => {
    void readLoad<{ users?: AdminUser[] }>(t, fetch("/api/admin/users"), t("Users")).then((outcome) => {
      settle(outcome);
      if (outcome.payload?.users) {
        setUsers(outcome.payload.users);
      }
    });
  }, [settle, t]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function act(userId: string, run: () => Promise<Response>) {
    setBusyId(userId);
    setError("");
    try {
      const response = await run();
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(data?.error || t("That didn't work."));
        return null;
      }
      return response;
    } finally {
      setBusyId(null);
    }
  }

  async function toggleAdmin(user: AdminUser) {
    const response = await act(user.id, () =>
      fetch(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isAdmin: !user.isAdmin }),
      }),
    );
    if (response) refresh();
  }

  async function resetPassword(user: AdminUser) {
    const response = await act(user.id, () =>
      fetch(`/api/admin/users/${user.id}/reset-password`, { method: "POST" }),
    );
    if (response) {
      const data = await response.json();
      setTempPassword({ username: user.username, password: data.tempPassword });
      setCopied(false);
      refresh();
    }
  }

  async function keepAccount(user: AdminUser) {
    const response = await act(user.id, () =>
      fetch(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepAccount: true }),
      }),
    );
    if (response) refresh();
  }

  async function deleteUser(user: AdminUser) {
    const sure = await appConfirm(t("Their account, campaigns they own, characters, pictures and private chats are erased right now, with no grace period. Messages they wrote in other people's campaigns stay in those transcripts without their name."), {
      title: t("Delete {name}?", { name: user.username }),
      actionLabel: t("Delete forever"),
      tone: "danger",
    });
    if (!sure) return;
    const response = await act(user.id, () =>
      fetch(`/api/admin/users/${user.id}`, { method: "DELETE" }),
    );
    if (response) refresh();
  }

  // Everything that can be done to one account, for the kebab and for the
  // right-click or long press alike. Reset password is also the row's button.
  function actionsFor(user: AdminUser): ContextMenuItem[] {
    const busy = busyId === user.id;
    // The host's account, seen by another admin: the world belongs to the
    // device that hosts it, so its admin, password and account stay theirs.
    const hostsWorld = Boolean(user.isHost) && user.id !== meId;
    return [
      {
        id: "admin",
        label: user.isAdmin ? t("Remove admin") : t("Make admin"),
        glyph: "tab-dm",
        disabled: busy || (hostsWorld && user.isAdmin),
        onSelect: () => void toggleAdmin(user),
      },
      {
        id: "reset",
        label: t("Reset password"),
        glyph: "ui-key",
        disabled: busy || user.id === meId || hostsWorld,
        onSelect: () => void resetPassword(user),
      },
      ...(user.deletionDueAt
        ? [{ id: "keep", label: t("Call off the scheduled deletion"), glyph: "ui-restore", disabled: busy, onSelect: () => void keepAccount(user) }]
        : []),
      {
        id: "delete",
        label: user.deletionDueAt ? t("Erase now instead of waiting") : t("Delete user"),
        glyph: "ui-delete",
        tone: "danger" as const,
        separated: true,
        // An admin cannot delete the account they are signed in with, nor
        // the host's.
        disabled: busy || user.id === meId || hostsWorld,
        onSelect: () => void deleteUser(user),
      },
    ];
  }

  if (!users) {
    return loadError ? <LoadFailed error={loadError} onRetry={refresh} /> : <PageSkeleton kind="flat" className="px-0 py-2" />;
  }

  return (
    <div className="space-y-4">
      {tempPassword ? (
        <div className="live-in panel ornate rounded-xl border-amber-500/40 p-4">
          <SectionHead title={t("Temporary password")} glyph="tab-admin" />
          <p className="text-sm text-stone-200">
            {t("Temporary password for {name}. It is shown only once; they must change it at next login.", { name: tempPassword.username })}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="rounded-lg border border-amber-500/30 bg-stone-950/80 px-3 py-1.5 font-code text-sm text-amber-100">
              {tempPassword.password}
            </code>
            <button
              type="button"
              className={ui.btnSmall}
              onClick={() => {
                // The password is shown once: a tick over an empty
                // clipboard would lose it when the admin dismisses this.
                void copyText(tempPassword.password).then(setCopied);
              }}
            >
              {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />} {copied ? t("Copied") : t("Copy")}
            </button>
            <button type="button" className={ui.btnSmall} onClick={() => setTempPassword(null)}>
              {t("Dismiss")}
            </button>
          </div>
        </div>
      ) : null}

      {error ? <p role="alert" className="motion-shake text-sm text-red-400">{error}</p> : null}
      {/* A refresh that failed: the rows are the last good ones. */}
      {loadError ? <LoadFailed error={loadError} onRetry={refresh} /> : null}

      <section className="panel texture-noise rounded-xl p-5">
        <SectionHead
          level="h2"
          title={t("Accounts")}
          glyph="tab-party"
          aside={<span className="count-pop tabular-nums">{users.length}</span>}
        />
        <ul className="stagger space-y-2">
          {users.map((user) => {
            const menu = actionsFor(user);
            return (
              <ContextMenu as="li" key={user.id} items={menu} label={user.username} className="plate-row">
                <span className="medallion">
                  <UserAvatar url={user.avatar?.url} userId={user.id} size="size-10" />
                </span>
                <div className="min-w-0 flex-1 basis-40">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm text-stone-100">
                    {user.username}
                    {user.id === meId ? <span className="text-xs text-stone-500">{t("(you)")}</span> : null}
                    {user.isHost ? (
                      <span className="plate-chip" title={t("This world belongs to the device that hosts it: only the host can change this account.")}>
                        {t("Host")}
                      </span>
                    ) : null}
                    {user.isAdmin ? (
                      <span className="plate-chip">
                        <GameIcon icon={{ kind: "glyph", key: "tab-admin" }} size="size-4" /> {t("Admin")}
                      </span>
                    ) : null}
                    {user.hasDiscord ? <span className="plate-chip" data-tone="indigo">Discord</span> : null}
                    {user.mustChangePassword ? <span className="plate-chip" data-tone="orange">{t("Reset pending")}</span> : null}
                    {user.deletionDueAt ? (
                      <span
                        title={t("Asked to delete their account; erased on {date}", { date: new Date(user.deletionDueAt).toLocaleString() })}
                        className="plate-chip"
                        data-tone="red"
                      >
                        {t("Deletion {date}", { date: new Date(user.deletionDueAt).toLocaleDateString() })}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-xs text-stone-500">
                    {tp("{count} campaign · joined {date}", "{count} campaigns · joined {date}", {
                      count: user.campaignCount,
                      date: new Date(user.createdAt).toLocaleDateString(),
                    })}
                  </p>
                </div>
                <div className="ml-auto flex items-center gap-1.5">
                  {user.id === meId || user.isHost ? null : (
                    <button
                      type="button"
                      title={t("Reset password")}
                      disabled={busyId === user.id}
                      onClick={() => resetPassword(user)}
                      className={ui.btnSmall}
                    >
                      {busyId === user.id ? <Loader2 className="size-3.5 animate-spin" /> : <KeyRound className="size-3.5" />} {t("Reset")}
                    </button>
                  )}
                  <KebabMenu items={menu} label={t("More actions for {name}", { name: user.username, context: "admin.users.actionsAria" })} heading={user.username} />
                </div>
              </ContextMenu>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
