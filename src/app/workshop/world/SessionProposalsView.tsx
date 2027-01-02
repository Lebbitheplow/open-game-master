"use client";

import { Check, Quote, RefreshCw, ScrollText, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { Select } from "@/components/ui/Select";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { KitButton, PanelError } from "@/app/campaigns/[campaignId]/PanelKit";
import { LINK_LABELS } from "@/lib/worldforge/model";
import type { Proposal } from "@/lib/worldforge/session-proposals-logic";
import type { WorldApi, WorldState } from "./useWorld";
import { useLocale, useT } from "@/lib/locale";
import { localeTag } from "@/lib/messages-logic";

// From play: what each session that ended proposed for this campaign's
// world (src/lib/dm/session-proposals.ts). Nothing is written until the GM
// ticks a proposal, edits it in place if they like, and applies it; each one
// quotes the line of the session it came from. A session can be read again
// by hand, any session that ended. With no text model the list is the
// names the session said that the world does not have yet.

type SessionRow = { number: number; endedAt: number; status: "unread" | "running" | "ready" | "failed"; open: number };
type Run = { sessionNumber: number; status: "running" | "ready" | "failed"; source: string; proposals: Proposal[]; error: string };
type Edit = { keep: boolean; name?: string; typeId?: string; summary?: string; label?: string; text?: string; direction?: "up" | "down" };

const POLL_MS = 2_500;

export function SessionProposalsView({ campaignId, api, world, onOpen }: { campaignId: string; api: WorldApi; world: WorldState; onOpen: (ref: string) => void }) {
  const t = useT();
  const locale = useLocale();
  const url = `/api/campaigns/${campaignId}/world/proposals`;
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [said, setSaid] = useState("");
  const [reads, setReads] = useState(0);

  const read = useCallback(
    (session: number | null) =>
      fetch(session ? `${url}?session=${session}` : url)
        .then((response) => (response.ok ? (response.json() as Promise<{ sessions: SessionRow[]; run?: Run }>) : null))
        .catch(() => null),
    [url],
  );

  // Which session is shown: the one chosen, or the newest.
  const shown = chosen ?? sessions?.[0]?.number ?? null;
  useEffect(() => {
    let live = true;
    void read(shown).then((body) => {
      if (!live) return;
      if (!body) {
        setError(t("The sessions could not be read. Try again."));
        return;
      }
      setSessions(body.sessions);
      setRun(body.run ?? null);
    });
    return () => {
      live = false;
    };
  }, [read, shown, reads, t]);

  // A session being read is asked about again until its list is ready.
  const running = run?.status === "running" || sessions?.find((row) => row.number === shown)?.status === "running";
  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(() => setReads((current) => current + 1), POLL_MS);
    return () => window.clearTimeout(timer);
  }, [running, reads]);

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    setSaid("");
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const payload = (await response?.json().catch(() => null)) as { error?: string; run?: Run; applied?: string[]; failed?: Array<{ id: string; why: string }> } | null;
    setBusy(false);
    if (!response?.ok) {
      setError(payload?.error ?? t("Could not reach the server. Nothing changed; try again."));
      return null;
    }
    return payload;
  }

  async function readAgain() {
    if (!shown) return;
    if (await post({ action: "run", session: shown })) {
      setRun((current) => (current ? { ...current, status: "running" } : { sessionNumber: shown, status: "running", source: "", proposals: [], error: "" }));
      setReads((current) => current + 1);
    }
  }

  const open = (run?.proposals ?? []).filter((proposal) => proposal.status === "open");
  const editOf = (proposal: Proposal): Edit => edits[proposal.id] ?? { keep: true };
  const setEdit = (id: string, patch: Partial<Edit>) => setEdits((current) => ({ ...current, [id]: { ...(current[id] ?? { keep: true }), ...patch } }));
  const ticked = open.filter((proposal) => editOf(proposal).keep);

  async function apply() {
    if (!shown || !ticked.length) return;
    const items = ticked.map((proposal) => {
      const edit = editOf(proposal);
      return { id: proposal.id, name: edit.name, typeId: edit.typeId, summary: edit.summary, label: edit.label, text: edit.text, direction: edit.direction };
    });
    const payload = await post({ action: "apply", session: shown, items });
    if (!payload) return;
    if (payload.run) setRun(payload.run);
    // What was left unticked stays unticked: only the applied rows leave.
    const applied = new Set(payload.applied ?? []);
    setEdits((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !applied.has(id))));
    const failed = payload.failed ?? [];
    setSaid(
      failed.length
        ? t("Applied {count}. Not applied: {list}.", { count: payload.applied?.length ?? 0, list: failed.map((row) => `${nameOf(row.id)} (${row.why})`).join("; ") })
        : t("Applied {count} to the world.", { count: payload.applied?.length ?? 0 }),
    );
    api.refresh();
    setReads((current) => current + 1);
  }

  async function setAside(ids: string[]) {
    if (!shown || !ids.length) return;
    const payload = await post({ action: "dismiss", session: shown, ids });
    if (payload?.run) setRun(payload.run);
    setReads((current) => current + 1);
  }

  const nameOf = (id: string) => {
    const proposal = run?.proposals.find((entry) => entry.id === id);
    if (!proposal) return id;
    return proposal.kind === "new" ? proposal.name : proposal.kind === "link" ? `${proposal.fromName} ${proposal.label} ${proposal.toName}` : proposal.kind === "note" ? proposal.name : proposal.kind === "secret" ? proposal.title : proposal.faction;
  };
  const when = new Intl.DateTimeFormat(localeTag(locale), { dateStyle: "medium" });

  if (sessions && !sessions.length) {
    return (
      <p className="text-sm text-stone-400" data-testid="proposals-none">
        {t("When a session ends, the storyteller's helper reads it and proposes what the world should learn: people met, places visited, things found, secrets revealed. Nothing here yet: no session has ended.")}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3" data-testid="session-proposals">
      <p className="text-sm text-stone-400">
        {t("What each session added to the world, proposed after it ended. Tick what is true, change the words if you like, and apply. Nothing is written until you do.")}
      </p>
      {sessions ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("Sessions")}>
          {sessions.slice(0, 12).map((row) => (
            <button
              key={row.number}
              type="button"
              aria-pressed={row.number === shown}
              onClick={() => {
                setChosen(row.number);
                setEdits({});
                setSaid("");
              }}
              className="pk-chip min-h-10 px-3 text-xs motion-press aria-pressed:border-amber-400/70 aria-pressed:bg-amber-400/15 aria-pressed:text-amber-100"
              data-testid="proposal-session"
            >
              {t("Session {number}", { number: row.number })}
              {row.endedAt ? <span className="text-stone-500"> · {when.format(new Date(row.endedAt))}</span> : null}
              {row.open ? <span key={row.open} className="motion-pop ml-1 rounded-full bg-amber-600/80 px-1.5 text-[10px] text-white">{row.open}</span> : null}
            </button>
          ))}
          <KitButton tone="small" disabled={busy || running || !shown} onClick={() => void readAgain()} className="min-h-10" data-testid="proposals-read">
            <RefreshCw className={cn("size-3.5", running && "animate-spin")} aria-hidden="true" /> {run ? t("Read this session again") : t("Read this session")}
          </KitButton>
        </div>
      ) : (
        <p className="text-xs text-stone-500" role="status">{t("Reading the sessions…")}</p>
      )}

      {error ? <PanelError>{error}</PanelError> : null}
      <span className="sr-only" aria-live="polite">{said}</span>
      {said ? <p className="motion-pop rounded-lg border border-emerald-700/40 bg-emerald-900/15 px-3 py-2 text-xs text-stone-200" role="status" data-testid="proposals-report">{said}</p> : null}

      {running ? (
        <p className="live-in flex items-center gap-2 text-sm text-stone-400" role="status" data-testid="proposals-running">
          <ScrollText className="size-4 animate-pulse" aria-hidden="true" /> {t("Reading session {number}. This runs on its own; the list appears here when it is done.", { number: shown ?? "" })}
        </p>
      ) : run?.status === "failed" ? (
        <PanelError>{run.error || t("The session could not be read. Try again.")}</PanelError>
      ) : run?.status === "ready" ? (
        <>
          {run.source === "names" ? (
            <p className="rounded-lg border border-sky-700/40 bg-sky-950/30 px-3 py-2 text-xs text-sky-100" data-testid="proposals-names">
              {t("No text model answered, so these are the names the session said that the world does not have yet. Pick a type for the ones worth an entry; the rest can be set aside.")}
            </p>
          ) : run.source.includes("partly") ? (
            <p className="text-xs text-amber-300">{t("A long session: only its first part could be read this time.")}</p>
          ) : null}
          {open.length ? (
            <ul className="stagger flex flex-col gap-2" aria-label={t("Proposals")}>
              {open.map((proposal) => (
                <ProposalRow
                  key={proposal.id}
                  proposal={proposal}
                  edit={editOf(proposal)}
                  world={world}
                  onEdit={(patch) => setEdit(proposal.id, patch)}
                  onSetAside={() => void setAside([proposal.id])}
                  onOpen={onOpen}
                  busy={busy}
                />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-stone-400" data-testid="proposals-empty">
              {run.proposals.length ? t("Everything from this session has been applied or set aside.") : t("This session added nothing the world does not already hold.")}
            </p>
          )}
          {open.length ? (
            <div className="flex flex-wrap justify-end gap-2">
              <KitButton tone="small" disabled={busy || ticked.length === open.length} onClick={() => void setAside(open.filter((proposal) => !editOf(proposal).keep).map((proposal) => proposal.id))} className="min-h-10">
                {t("Set aside the unticked")}
              </KitButton>
              <KitButton tone="primary" busy={busy} disabled={busy || !ticked.length} onClick={() => void apply()} className="min-h-10" data-testid="proposals-apply">
                {busy ? null : <Check className="size-3.5" aria-hidden="true" />} {t("Apply {count} ticked", { count: ticked.length })}
              </KitButton>
            </div>
          ) : null}
        </>
      ) : sessions ? (
        <p className="text-sm text-stone-400">{t("This session has not been read yet. Read it to see what it proposes.")}</p>
      ) : null}
    </div>
  );
}

function ProposalRow({
  proposal,
  edit,
  world,
  onEdit,
  onSetAside,
  onOpen,
  busy,
}: {
  proposal: Proposal;
  edit: Edit;
  world: WorldState;
  onEdit: (patch: Partial<Edit>) => void;
  onSetAside: () => void;
  onOpen: (ref: string) => void;
  busy: boolean;
}) {
  const t = useT();
  const kindLabel = {
    new: t("New entry"),
    link: t("Relationship"),
    note: t("Learned about"),
    secret: t("Secret revealed"),
    standing: t("Standing"),
  }[proposal.kind];
  const title =
    proposal.kind === "new"
      ? edit.name ?? proposal.name
      : proposal.kind === "link"
        ? `${proposal.fromName} ${edit.label ?? proposal.label} ${proposal.toName}`
        : proposal.kind === "note"
          ? proposal.name
          : proposal.kind === "secret"
            ? proposal.title
            : proposal.faction;
  return (
    <li className={cn("panel motion-pop flex flex-col gap-2 rounded-lg p-2.5", !edit.keep && "opacity-60")} data-testid="proposal-row" data-kind={proposal.kind}>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-10 items-center gap-2">
          <input type="checkbox" className="size-4 accent-amber-400" checked={edit.keep} onChange={(event) => onEdit({ keep: event.target.checked })} aria-label={t("Keep: {title}", { title })} />
          <span className="eyebrow text-[10px] text-amber-400/80">{kindLabel}</span>
        </label>
        {proposal.kind === "new" ? (
          <>
            <input className={cn(ui.input, "pk-tap w-48 py-1 text-sm")} aria-label={t("Name")} maxLength={80} value={edit.name ?? proposal.name} onChange={(event) => onEdit({ name: event.target.value })} />
            <div className="w-44">
              <Select label={t("Type")} size="sm" value={edit.typeId ?? proposal.typeId} onChange={(typeId) => onEdit({ typeId })} options={world.doc.types.map((type) => ({ value: type.id, label: type.name }))} />
            </div>
          </>
        ) : proposal.kind === "link" ? (
          <span className="flex flex-wrap items-center gap-2 text-sm text-stone-200">
            {proposal.fromName}
            <span className="w-36">
              <Select label={t("Relationship")} size="sm" value={edit.label ?? proposal.label} onChange={(label) => onEdit({ label })} options={LINK_LABELS.map((label) => ({ value: label, label }))} />
            </span>
            {proposal.toName}
          </span>
        ) : proposal.kind === "note" ? (
          <button type="button" onClick={() => onOpen(proposal.ref)} className="pk-chip min-h-10 text-xs text-stone-200">{proposal.name}</button>
        ) : proposal.kind === "secret" ? (
          <span className="text-sm text-stone-200">{t("The party learned: {title}", { title: proposal.title })}</span>
        ) : (
          <span className="flex flex-wrap items-center gap-2 text-sm text-stone-200">
            {proposal.faction}
            <SegmentedControl
              size="sm"
              label={t("Standing with {faction}", { faction: proposal.faction })}
              value={edit.direction ?? proposal.direction}
              onChange={(direction) => onEdit({ direction })}
              options={[
                { value: "up", label: t("Rose one step") },
                { value: "down", label: t("Fell one step") },
              ]}
            />
          </span>
        )}
        <KitButton tone="icon" always disabled={busy} onClick={onSetAside} aria-label={t("Set aside: {title}", { title })} className="ml-auto size-10">
          <X className="size-4" />
        </KitButton>
      </div>
      {proposal.kind === "new" ? (
        <textarea className={cn(ui.input, "min-h-12 text-xs")} aria-label={t("{name}, what the world says of it", { name: edit.name ?? proposal.name })} maxLength={600} placeholder={t("A line or two in the world's own voice (optional)")} value={edit.summary ?? proposal.summary} onChange={(event) => onEdit({ summary: event.target.value })} />
      ) : proposal.kind === "note" ? (
        <textarea className={cn(ui.input, "min-h-12 text-xs")} aria-label={t("What the world learned about {name}", { name: proposal.name })} maxLength={400} value={edit.text ?? proposal.text} onChange={(event) => onEdit({ text: event.target.value })} />
      ) : null}
      <blockquote className="flex items-start gap-1.5 border-l-2 border-stone-700 pl-2 text-xs italic text-stone-400" data-testid="proposal-quote">
        <Quote className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
        <span>
          <span className="not-italic text-stone-500">{proposal.quote.who}: </span>
          {proposal.quote.text}
        </span>
      </blockquote>
    </li>
  );
}
