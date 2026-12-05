"use client";

import { useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { leaveRefusal } from "@/lib/leave-table-logic";
import { useT, useTp } from "@/lib/locale";
import { navigateTo } from "@/lib/navigation";
import { ui } from "@/lib/ui";

// The seats the rules of leaving read (src/lib/leave-table-logic.ts).
export type LeaveSeats = Parameters<typeof leaveRefusal>[0]["seats"];

// Who is going: the player, and the characters that go with them.
export type LeaveTarget = { userId: string; username: string; heroes: string[] };

// The one question before a player leaves a running table for good, or is
// removed from it (issue 997). It says what happens to the character and to
// what it carries before anything is done, since neither can be asked
// afterwards: the character goes back to its player as it is, with its pack.
// A seat that cannot go yet (the player who started the table, the person in
// the GM's seat) is told why instead of being asked.
export function LeaveTableDialog({
  campaignId,
  seats,
  meUserId,
  target,
  onClose,
}: {
  campaignId: string;
  seats: LeaveSeats;
  meUserId: string;
  target: LeaveTarget;
  onClose: () => void;
}) {
  const t = useT();
  const tp = useTp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const self = target.userId === meUserId;
  const refusal = leaveRefusal({ seats, askedBy: meUserId, target: target.userId, targetIsMember: true });
  const heroes = target.heroes.join(", ");
  const count = target.heroes.length;

  async function go() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/members/${self ? "me" : target.userId}`, { method: "DELETE" });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setError(data.error || t("That did not go through. Try again."));
        return;
      }
      if (self) {
        // The table is closed to this seat from here on: back to the home
        // screen, where the character waits in their own list.
        navigateTo("/");
        return;
      }
      onClose();
    } catch {
      setError(t("Could not reach the server.", { context: "table.unreachable" }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) {
          onClose();
        }
      }}
      title={self ? t("Leave this table?") : t("Remove {name} from the table?", { name: target.username })}
      width="w-[min(92vw,28rem)]"
    >
      <div data-leave-table={self ? "self" : "remove"} className="space-y-3 text-sm leading-relaxed text-stone-300">
        {refusal ? (
          <p data-leave-refused="">{t(refusal.key, refusal.vars)}</p>
        ) : self ? (
          <>
            <p>
              {count
                ? tp(
                    "You leave this table for good. {heroes} stays yours, as it is now, in your own characters, and the party plays on without it.",
                    "You leave this table for good. {heroes} stay yours, as they are now, in your own characters, and the party plays on without them.",
                    { count, heroes },
                  )
                : t("You leave this table for good, and the party plays on without you.")}
            </p>
            {count ? (
              <p data-leave-items="">
                {t("Your character keeps everything it carries. If the party needs something from its pack, hand it to another player before you go.")}
              </p>
            ) : null}
            <p>{t("You can come back later with the table's invite code.")}</p>
          </>
        ) : (
          <>
            <p>
              {count
                ? tp(
                    "{name} leaves this table for good. {heroes} goes with them, kept as it is now, and the party plays on without it.",
                    "{name} leaves this table for good. {heroes} go with them, kept as they are now, and the party plays on without them.",
                    { count, name: target.username, heroes },
                  )
                : t("{name} leaves this table for good.", { name: target.username })}
            </p>
            {count ? (
              <p data-leave-items="">
                {t("Their character keeps everything it carries. If the party needs something from its pack, you can still move it afterwards: open Adjust on the character in the Gone list.")}
              </p>
            ) : null}
            <p>{t("The invite code will not let {name} back in until you allow it, from the Gone list.", { name: target.username })}</p>
          </>
        )}
        {error ? (
          <p role="alert" className="text-sm text-red-300">
            {error}
          </p>
        ) : null}
      </div>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onClose} disabled={busy} className={`${ui.btnSmall} min-h-[40px]`}>
          {refusal ? t("Close") : t("Cancel")}
        </button>
        {refusal ? null : (
          <button
            type="button"
            onClick={() => void go()}
            disabled={busy}
            data-leave-confirm=""
            className="min-h-[40px] rounded-md border border-red-800/70 bg-red-950/50 px-3 py-1.5 text-sm text-red-200 hover:bg-red-950/80 disabled:opacity-50"
          >
            {self ? t("Leave the table") : t("Remove from the table")}
          </button>
        )}
      </div>
    </Dialog>
  );
}
