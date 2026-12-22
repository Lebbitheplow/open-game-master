"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { cn } from "@/lib/cn";
import { readWrite } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import type { CluePayload } from "@/lib/db/story-views";
import type { Clue } from "@/lib/story/clues-logic";
import { ClueForm } from "@/app/campaigns/[campaignId]/StoryClueForm";
import { KitButton, PanelError, Tick } from "@/app/campaigns/[campaignId]/PanelKit";

// A WorldForge secret's clues, on the secret itself. A secret here and a
// "Something hidden" card on the Storyboard are the same idea, so the
// Secrets and clues panel lists both (src/lib/db/story-clues.ts
// listRevelations) and a secret is never typed a second time to give it
// clues: they are written here, under it, and are the same rows that panel
// shows and the storyteller reads with read_card "clues".

// The clues and what they may be found with, read once for the whole list.
// A host from before clues, or a seat the clues are not open to, gets
// nothing, and the secrets read as they always have.
export function useSecretClues(campaignId: string, offered: boolean) {
  const [data, setData] = useState<CluePayload | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!offered) return;
    let cancelled = false;
    void fetch(`/api/campaigns/${campaignId}/dm/clues`)
      .then((response) => (response.ok ? (response.json() as Promise<CluePayload>) : null))
      .then((payload) => {
        if (!cancelled && payload) setData(payload);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [campaignId, offered, tick]);
  const reload = useCallback(() => setTick((current) => current + 1), []);
  return { data: offered ? data : null, reload };
}

export function SecretClues({
  campaignId,
  secretId,
  data,
  atTable,
  onChanged,
}: {
  campaignId: string;
  secretId: string;
  data: CluePayload;
  // At a table a clue is ticked when the party has it; a workshop is prep.
  atTable: boolean;
  onChanged: () => void;
}) {
  const t = useT();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const clues = data.clues.filter((clue) => clue.revelationId === secretId);

  async function send(url: string, init: RequestInit, failed: string) {
    setError("");
    const sent = await readWrite(t, fetch(url, { headers: { "Content-Type": "application/json" }, ...init }), failed);
    if (sent.error !== null) setError(sent.error);
    onChanged();
  }

  async function remove(clue: Clue) {
    if (!(await appConfirm(t("Delete the clue \"{text}\"?", { text: clue.text }), { actionLabel: t("Delete"), tone: "danger" }))) return;
    await send(`/api/campaigns/${campaignId}/dm/clues/${clue.id}`, { method: "DELETE" }, t("That clue could not be deleted."));
  }

  const form = (key: string, clue?: Clue) => (
    <ClueForm
      key={key}
      campaignId={campaignId}
      revelations={data.revelations}
      targets={data.targets}
      clue={clue}
      revelationId={secretId}
      onDone={(saved) => {
        setAdding(false);
        setEditing(null);
        if (saved) onChanged();
      }}
    />
  );

  return (
    <div className="mt-2 space-y-1.5 border-t border-stone-800/70 pt-2" data-secret-clues={secretId}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="eyebrow text-[10px] text-stone-500">{t("Clues")}</span>
        <span key={clues.length} className="count-pop text-[11px] tabular-nums text-stone-400" data-secret-clue-count={clues.length}>
          {clues.length || t("No clue leads here yet.")}
        </span>
      </div>
      {error ? <PanelError className="text-[11px]">{error}</PanelError> : null}
      {clues.length ? (
        <ul className="stagger space-y-1">
          {clues.map((clue) =>
            editing === clue.id ? (
              <li key={clue.id}>{form(clue.id, clue)}</li>
            ) : (
              <li key={clue.id} className="flex flex-wrap items-center gap-1.5 text-xs" data-clue-row={clue.id}>
                {atTable ? (
                  <Tick
                    checked={Boolean(clue.deliveredAt)}
                    label={t("Given to the party: {text}", { text: clue.text })}
                    onChange={(checked) =>
                      void send(
                        `/api/campaigns/${campaignId}/dm/clues/${clue.id}`,
                        { method: "PATCH", body: JSON.stringify({ delivered: checked }) },
                        t("That clue could not be marked."),
                      )
                    }
                  />
                ) : (
                  <span className="size-1.5 shrink-0 rounded-full bg-amber-400/70" aria-hidden="true" />
                )}
                <span className={cn("min-w-[8rem] flex-1 leading-5", clue.deliveredAt ? "text-stone-500 line-through" : "text-stone-200")}>{clue.text}</span>
                {clue.target ? (
                  <span className="rounded-full border border-stone-700 px-2 py-0.5 text-[10px] text-stone-400">{t("With {name}", { name: clue.target.name || clue.target.kind })}</span>
                ) : null}
                <KitButton tone="icon" always onClick={() => setEditing(clue.id)} aria-label={t("Edit the clue \"{text}\"", { text: clue.text })} className="min-h-10 min-w-10 justify-center">
                  <Pencil className="size-3.5" />
                </KitButton>
                <KitButton tone="iconDanger" always onClick={() => void remove(clue)} aria-label={t("Delete the clue \"{text}\"", { text: clue.text })} className="min-h-10 min-w-10 justify-center">
                  <Trash2 className="size-3.5" />
                </KitButton>
              </li>
            ),
          )}
        </ul>
      ) : null}
      {adding ? (
        form(`add-${secretId}`)
      ) : (
        <KitButton onClick={() => setAdding(true)} className="min-h-10" data-testid="secret-add-clue">
          <Plus className="size-3.5" /> {t("Add a clue")}
        </KitButton>
      )}
    </div>
  );
}
