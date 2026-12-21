"use client";

import { useCallback, useState } from "react";
import { RotateCw } from "lucide-react";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { useLocale, useT } from "@/lib/locale";
import { localeTag } from "@/lib/messages-logic";
import type { ClaimKind } from "@/lib/workshop/editing-claims-logic";
import { useEditingHold } from "@/app/workshop/coauthors/useEditingHold";
import { EditingNotice } from "@/app/workshop/coauthors/EditingNotice";
import { SaveConflict } from "@/app/workshop/coauthors/SaveConflict";

// Turn-taking for one record of a shared workshop's other systems (a
// storyboard beat, a fight, a roll table, a lore entry, a cast member, a
// faction, a shop, a map): the hold the Homebrew and Bestiary editors take
// (useEditingHold.ts), the `base` their saves send, and the refusal of a
// save over someone else's newer one, laid beside the form
// (src/lib/workshop/record-guard.ts on the server). In a workshop nobody
// shares it asks nothing, sends nothing and shows nothing.

type RecordConflict = { savedBy: string; savedAt: string; theirs: Record<string, unknown> };

export function useSharedRecord(kind: ClaimKind, recordId: string | null | undefined, open: boolean) {
  const hold = useEditingHold(kind, recordId, open);
  const [conflict, setConflict] = useState<RecordConflict | null>(null);
  const { base, rebase } = hold;

  // What a save sends beside its own fields: the save the form stands on,
  // or, for "Keep mine", the other author's save it knowingly replaces.
  const baseFields = useCallback(
    (over?: string): { base?: string } => (base === undefined && over === undefined ? {} : { base: over ?? base }),
    [base],
  );

  // A refused save, read: true when it was someone else's newer save (now
  // laid beside the form), false for any other answer. `reread`: the panel
  // reads the record again at once (a map, held whole), so it stands on their
  // save from now and the notice only says what happened.
  const clashed = useCallback(async (response: Response | null, reread = false): Promise<boolean> => {
    if (response?.status !== 409) return false;
    const body = (await response.clone().json().catch(() => null)) as { conflict?: { savedBy?: string; savedAt?: string; record?: Record<string, unknown> } } | null;
    const found = body?.conflict;
    if (!found?.savedAt || !found.record) return false;
    setConflict({ savedBy: found.savedBy ?? "", savedAt: found.savedAt, theirs: found.record });
    if (reread) rebase(found.savedAt);
    return true;
  }, [rebase]);

  // The clash is settled either way: the form now stands on their save.
  const settled = useCallback(() => {
    if (conflict) rebase(conflict.savedAt);
    setConflict(null);
  }, [conflict, rebase]);

  return { hold, conflict, baseFields, clashed, settled, locked: hold.locked };
}

export type SharedRecord = ReturnType<typeof useSharedRecord>;

// What every row carries that is not the author's to compare.
const BOOKKEEPING = new Set(["id", "campaignId", "createdAt", "updatedAt"]);

// A record's name and the rest of its fields, as the comparison lists them.
function asCompared(record: Record<string, unknown>, nameKey = "name"): { name: string; data: Record<string, unknown> } {
  const name = record[nameKey];
  const data = Object.fromEntries(Object.entries(record).filter(([key]) => key !== nameKey && !BOOKKEEPING.has(key)));
  return { name: typeof name === "string" ? name : "", data };
}

// The notice and the comparison, above the record's form. `mine` is the form
// as it stands, and `project` turns their saved record into the same shape
// (the panel's own draft-from-record), so the two compare field by field; "Keep theirs" hands their record to the panel to load into
// the form, "Keep mine" asks the panel to save the form over theirs.
export function SharedRecordNotices({
  shared,
  mine,
  nameKey,
  project = (record) => record,
  busy,
  onKeepTheirs,
  onKeepMine,
}: {
  shared: SharedRecord;
  mine: Record<string, unknown>;
  nameKey?: string;
  project?: (record: Record<string, unknown>) => Record<string, unknown>;
  busy?: boolean;
  onKeepTheirs: (theirs: Record<string, unknown>) => void;
  onKeepMine: (base: string) => void;
}) {
  const { hold, conflict, settled } = shared;
  return (
    <>
      <EditingNotice state={hold.state} holder={hold.holder} onRead={hold.readOnly} onTake={() => void hold.takeOver()} />
      {conflict ? (
        <SaveConflict
          savedBy={conflict.savedBy}
          savedAt={conflict.savedAt}
          theirs={asCompared(project(conflict.theirs), nameKey)}
          mine={asCompared(mine, nameKey)}
          busy={busy}
          versioned={false}
          onKeepTheirs={() => {
            onKeepTheirs(conflict.theirs);
            settled();
          }}
          onKeepMine={() => {
            const at = conflict.savedAt;
            settled();
            onKeepMine(at);
          }}
        />
      ) : null}
    </>
  );
}

// The same for a map, held whole: whose turn it is, and, after an edit was
// refused because someone else saved the map after it was opened, what
// happened. The panel has already read the map again (`clashed(response,
// true)`), so there is nothing to choose: the notice says their version is
// on screen and the refused change is to be made again.
export function SharedMapNotices({ shared }: { shared: SharedRecord }) {
  const t = useT();
  const locale = useLocale();
  const { hold, conflict, settled } = shared;
  const when = conflict ? new Intl.DateTimeFormat(localeTag(locale), { timeStyle: "short" }).format(new Date(conflict.savedAt)) : "";
  return (
    <>
      <EditingNotice state={hold.state} holder={hold.holder} onRead={hold.readOnly} onTake={() => void hold.takeOver()} />
      {conflict ? (
        <div role="alert" data-testid="map-save-conflict" className="reveal flex flex-col gap-2 rounded-lg border border-amber-700/50 bg-amber-950/30 p-3 text-sm text-amber-100">
          <p className="flex items-start gap-2">
            <RotateCw className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              {t("{name} saved this map at {time}, after you opened it. Your last change was not saved, so nothing of theirs was written over. The map now shows their version: make your change again on it.", { name: conflict.savedBy, time: when })}
            </span>
          </p>
          <div>
            <KitButton tone="secondary" onClick={settled} className="min-h-10" data-testid="map-conflict-ok">
              {t("Carry on")}
            </KitButton>
          </div>
        </div>
      ) : null}
    </>
  );
}
