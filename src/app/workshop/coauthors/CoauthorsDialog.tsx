"use client";

import { Crown, LogOut, UserMinus, UserPlus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";

// Who writes in a workshop, and the owner's invites
// (src/app/api/workshops/[workshopId]/coauthors). The owner picks a friend,
// or types the name someone signs in with, and can take anyone off again.
// A co-author sees who else writes here and can leave. Co-authors edit
// every tool; only the owner deletes the workshop or chooses who writes.

type Coauthor = { userId: string; username: string; status: "invited" | "active" };
type Listing = { me: string; owner: { userId: string; username: string }; coauthors: Coauthor[]; canManage: boolean };
type Friend = { userId: string; username: string };

export function CoauthorsDialog({
  workshopId,
  title,
  open,
  onOpenChange,
  onChanged,
}: {
  workshopId: string;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: (activeCount: number) => void;
}) {
  const t = useT();
  const router = useRouter();
  const [listing, setListing] = useState<Listing | null>(null);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [said, setSaid] = useState("");

  const read = useCallback(
    () =>
      fetch(`/api/workshops/${workshopId}/coauthors`)
        .then((response) => (response.ok ? (response.json() as Promise<Listing>) : null))
        .catch(() => null),
    [workshopId],
  );
  const take = useCallback(
    (body: Listing | null) => {
      if (body) {
        setListing(body);
        onChanged(body.coauthors.filter((row) => row.status === "active").length);
      } else setError(t("Who writes here could not be read. Try again."));
    },
    [onChanged, t],
  );
  const load = useCallback(async () => take(await read()), [read, take]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void read().then((body) => {
      if (live) take(body);
    });
    void fetch("/api/friends")
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { friends?: Friend[] } | null) => setFriends(body?.friends ?? []))
      .catch(() => setFriends([]));
    return () => {
      live = false;
    };
  }, [open, read, take]);

  async function invite(body: { userId: string } | { username: string }, who: string) {
    setBusy(true);
    setError("");
    setSaid("");
    try {
      const response = await fetch(`/api/workshops/${workshopId}/coauthors`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => null);
      const payload = (await response?.json().catch(() => ({}))) as Listing & { error?: string };
      if (!response?.ok) {
        setError(payload?.error ?? t("Could not reach the server. Nobody was invited; try again."));
        return;
      }
      setListing(payload);
      setName("");
      setSaid(t("{name} is invited. They choose to accept from their own workshop list.", { name: who }));
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: Coauthor, self: boolean) {
    const ok = await appConfirm(
      self
        ? t("Leave \"{title}\"? It leaves your workshop list, and only the owner can invite you back.", { title })
        : row.status === "invited"
          ? t("Withdraw the invite to {name}?", { name: row.username })
          : t("Take {name} off \"{title}\"? They stop seeing it at once. What they wrote stays.", { name: row.username, title }),
      { title: self ? t("Leave this workshop?") : t("Remove a co-author?"), actionLabel: self ? t("Leave") : t("Remove"), tone: "danger" },
    );
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/workshops/${workshopId}/coauthors/${row.userId}`, { method: "DELETE" }).catch(() => null);
      if (!response?.ok) {
        const payload = (await response?.json().catch(() => ({}))) as { error?: string };
        setError(payload?.error ?? t("Could not reach the server. Nothing changed; try again."));
        return;
      }
      if (self) {
        onOpenChange(false);
        router.push("/workshop");
        return;
      }
      setSaid(t("{name} no longer writes here.", { name: row.username }));
      await load();
    } finally {
      setBusy(false);
    }
  }

  const listed = new Set(listing?.coauthors.map((row) => row.userId) ?? []);
  const pickable = friends.filter((friend) => !listed.has(friend.userId) && friend.userId !== listing?.owner.userId);
  const me = listing && !listing.canManage ? listing.coauthors.find((row) => row.userId === listing.me) : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("Co-authors")} icon={<Users className="size-5" aria-hidden="true" />}>
      <div className="flex flex-col gap-4 text-sm" data-testid="coauthors-dialog">
        <p className="text-stone-400">
          {t("Co-authors edit every tool in this workshop, one person per entry at a time, and every save says who made it. Only the owner deletes the workshop or chooses who writes here.")}
        </p>
        <span className="sr-only" aria-live="polite">{said}</span>
        {said ? <p className="live-in text-emerald-300" role="status">{said}</p> : null}
        {error ? <p className="live-in text-red-400" role="alert">{error}</p> : null}

        {listing ? (
          <ul className="stagger flex flex-col divide-y divide-stone-800/70" aria-label={t("Who writes here")}>
            <li className="flex min-h-11 items-center gap-2 py-1.5">
              <Crown className="size-4 text-amber-300" aria-hidden="true" />
              <span className="flex-1 text-stone-200">{listing.owner.username}</span>
              <span className="text-xs text-stone-500">{t("Owner")}</span>
            </li>
            {listing.coauthors.map((row) => {
              return (
                <li key={row.userId} className="motion-pop flex min-h-11 items-center gap-2 py-1.5" data-testid="coauthor-row">
                  <Users className="size-4 text-stone-500" aria-hidden="true" />
                  <span className="flex-1 text-stone-200">{row.username}</span>
                  <span className="text-xs text-stone-500">{row.status === "invited" ? t("Invited, waiting for an answer") : t("Co-author")}</span>
                  {listing.canManage ? (
                    <KitButton
                      tone="iconDanger"
                      always
                      disabled={busy}
                      onClick={() => void remove(row, false)}
                      aria-label={row.status === "invited" ? t("Withdraw the invite to {name}", { name: row.username }) : t("Remove {name}", { name: row.username })}
                      className="size-10"
                    >
                      <UserMinus className="size-4" />
                    </KitButton>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-stone-500" role="status">{t("Reading who writes here…")}</p>
        )}

        {listing?.canManage ? (
          <section className="flex flex-col gap-2" aria-label={t("Invite a co-author")}>
            <h3 className="text-xs uppercase tracking-[0.12em] text-stone-400">{t("Invite a co-author")}</h3>
            {pickable.length ? (
              <div className="flex flex-wrap gap-2" role="group" aria-label={t("Your friends")}>
                {pickable.map((friend) => (
                  <KitButton key={friend.userId} tone="small" disabled={busy} onClick={() => void invite({ userId: friend.userId }, friend.username)} className="min-h-10" data-testid="invite-friend">
                    <UserPlus className="size-3.5" aria-hidden="true" /> {friend.username}
                  </KitButton>
                ))}
              </div>
            ) : null}
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const wanted = name.trim();
                if (wanted) void invite({ username: wanted }, wanted);
              }}
            >
              <label className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-xs text-stone-400">{pickable.length ? t("Or someone else on this server, by the name they sign in with") : t("The name they sign in with on this server")}</span>
                <input
                  value={name}
                  maxLength={64}
                  onChange={(event) => setName(event.target.value)}
                  className={cn(ui.input, "min-h-10")}
                  autoComplete="off"
                  data-testid="invite-name"
                />
              </label>
              <KitButton tone="primary" type="submit" disabled={busy || !name.trim()} busy={busy} className="min-h-10" data-testid="invite-send">
                {t("Invite")}
              </KitButton>
            </form>
          </section>
        ) : me ? (
          <KitButton tone="danger" disabled={busy} onClick={() => void remove(me, true)} className="min-h-10 w-fit" data-testid="leave-workshop">
            <LogOut className="size-4" aria-hidden="true" /> {t("Leave this workshop")}
          </KitButton>
        ) : null}
      </div>
    </Dialog>
  );
}
