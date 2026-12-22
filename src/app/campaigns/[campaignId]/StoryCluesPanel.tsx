"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { SectionHead } from "@/components/ui/SectionHead";
import { cn } from "@/lib/cn";
import { readLoad, readWrite, useLoadStatus } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import type { CluePayload, RevelationView } from "@/lib/db/story-views";
import { THREE_CLUE_RULE, type Clue } from "@/lib/story/clues-logic";
import { ClueForm } from "./StoryClueForm";
import { KitButton, LoadFailed, PanelError, PanelLoading, panelRow, Tick } from "./PanelKit";

// Secrets and clues (src/lib/story/clues-logic.ts). In a workshop it is prep:
// each "Something hidden" card on the Storyboard with the clues that can
// teach it, held to the Three Clue Rule. In a campaign it is play as well:
// which clues the party has been given, and which secrets they have worked
// out, the same marks the storyteller makes with story_mark.

export function StoryCluesPanel({
  campaignId,
  refreshKey = 0,
  workshop = false,
  compact = false,
  onChanged,
}: {
  campaignId: string;
  refreshKey?: number;
  workshop?: boolean;
  compact?: boolean;
  // After a clue is written, changed or deleted: the Storyboard reads its
  // compile preview again, whose warnings count the clues.
  onChanged?: () => void;
}) {
  const t = useT();
  const [data, setData] = useState<CluePayload | null>(null);
  const { loadError, settle } = useLoadStatus();
  const [reload, setReload] = useState(0);
  const [adding, setAdding] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => setReload((current) => current + 1), []);

  useEffect(() => {
    let cancelled = false;
    void readLoad<CluePayload>(t, fetch(`/api/campaigns/${campaignId}/dm/clues`), t("The clues")).then((outcome) => {
      if (cancelled) return;
      settle(outcome);
      if (outcome.payload) setData(outcome.payload);
    });
    return () => {
      cancelled = true;
    };
  }, [campaignId, refreshKey, reload, settle, t]);

  async function send(url: string, init: RequestInit, failed: string) {
    setError("");
    const sent = await readWrite(t, fetch(url, { headers: { "Content-Type": "application/json" }, ...init }), failed);
    if (sent.error !== null) setError(sent.error);
    load();
    onChanged?.();
  }

  async function remove(clue: Clue) {
    if (!(await appConfirm(t("Delete the clue \"{text}\"?", { text: clue.text }), { actionLabel: t("Delete"), tone: "danger" }))) return;
    await send(`/api/campaigns/${campaignId}/dm/clues/${clue.id}`, { method: "DELETE" }, t("That clue could not be deleted."));
  }

  if (!data) {
    return loadError ? <LoadFailed error={loadError} onRetry={load} /> : <PanelLoading label={t("Reading the clues...")} rows={2} />;
  }
  const known = new Set(data.revelations.map((revelation) => revelation.id));
  const orphans = data.clues.filter((clue) => !known.has(clue.revelationId));
  const formFor = (key: string, props: { clue?: Clue; revelationId?: string }) => (
    <ClueForm
      key={key}
      campaignId={campaignId}
      revelations={data.revelations}
      targets={data.targets}
      {...props}
      onDone={(saved) => {
        setAdding(null);
        setEditing(null);
        if (saved) {
          load();
          onChanged?.();
        }
      }}
    />
  );
  const clueRow = (clue: Clue) =>
    editing === clue.id ? (
      <li key={clue.id}>{formFor(clue.id, { clue })}</li>
    ) : (
      <li key={clue.id} className="flex flex-wrap items-center gap-1.5 text-xs" data-clue-row={clue.id}>
        {workshop ? (
          <span className="size-1.5 shrink-0 rounded-full bg-amber-400/70" aria-hidden="true" />
        ) : (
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
        )}
        <span className={cn("min-w-[8rem] flex-1 leading-5", clue.deliveredAt ? "text-stone-500 line-through" : "text-stone-200")}>{clue.text}</span>
        {clue.target ? <span className="rounded-full border border-stone-700 px-2 py-0.5 text-[10px] text-stone-400">{t("With {name}", { name: clue.target.name || clue.target.kind })}</span> : null}
        <KitButton tone="icon" always onClick={() => setEditing(clue.id)} aria-label={t("Edit the clue \"{text}\"", { text: clue.text })} className="min-h-10 min-w-10 justify-center">
          <Pencil className="size-3.5" />
        </KitButton>
        <KitButton tone="iconDanger" always onClick={() => void remove(clue)} aria-label={t("Delete the clue \"{text}\"", { text: clue.text })} className="min-h-10 min-w-10 justify-center">
          <Trash2 className="size-3.5" />
        </KitButton>
      </li>
    );

  return (
    <div className="space-y-2" data-story-clues="">
      {compact ? null : <SectionHead title={t("Secrets and clues")} glyph="quest-hidden" />}
      <p className="text-[11px] leading-snug text-stone-500">
        {workshop
          ? t("Each \"Something hidden\" card, and each secret written in WorldForge, is a secret the party can learn. Give it clues that are not tied to a scene; the storyteller hands them out from wherever the party is. Anything the story waits on wants at least three, so one missed clue never stalls it.")
          : t("The secrets still to learn and the clues that teach them. Tick a clue when the party has it and a secret when they have worked it out; the storyteller marks them the same way.")}
      </p>
      {data.warnings.length ? (
        // The live region wraps the list: role="status" on the <ul> itself
        // takes away its list role, and its items are then orphaned.
        <div role="status">
          <ul className="stagger space-y-1" data-clue-warnings="">
            {data.warnings.map((warning) => (
              <li key={warning.id} className="flex items-start gap-1.5 text-[11px] leading-snug text-amber-300/90">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>{warning.message}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {error ? <PanelError className="text-[11px]">{error}</PanelError> : null}
      {!data.revelations.length && !orphans.length ? (
        <EmptyState
          size="sm"
          art="scrolls"
          title={workshop ? t("No secrets yet. Add a \"Something hidden\" card to the board, or a secret in WorldForge, then give it clues here.") : t("No prepared secrets at this table.")}
        />
      ) : null}
      <ul className="stagger space-y-1.5">
        {data.revelations.map((revelation) => (
          <RevelationRow
            key={revelation.id}
            revelation={revelation}
            workshop={workshop}
            clues={data.clues.filter((clue) => clue.revelationId === revelation.id)}
            renderClue={clueRow}
            adding={adding === revelation.id ? formFor(`add-${revelation.id}`, { revelationId: revelation.id }) : null}
            onAdd={() => setAdding(revelation.id)}
            onLearned={(learned) =>
              void send(
                `/api/campaigns/${campaignId}/dm/clues/learned`,
                { method: "POST", body: JSON.stringify({ revelationId: revelation.id, learned }) },
                t("That secret could not be marked."),
              )
            }
          />
        ))}
      </ul>
      {orphans.length ? (
        <div className="reveal space-y-1">
          <p className="text-[11px] font-semibold text-amber-300/90">{t("Clues that reveal nothing yet")}</p>
          <ul className="space-y-1">{orphans.map(clueRow)}</ul>
        </div>
      ) : null}
    </div>
  );
}

function RevelationRow({
  revelation,
  workshop,
  clues,
  renderClue,
  adding,
  onAdd,
  onLearned,
}: {
  revelation: RevelationView;
  workshop: boolean;
  clues: Clue[];
  renderClue: (clue: Clue) => React.ReactNode;
  adding: React.ReactNode;
  onAdd: () => void;
  onLearned: (learned: boolean) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(true);
  const ways = revelation.clues + revelation.scenes;
  const needed = revelation.neededBy.length > 0;
  const thin = needed && ways < THREE_CLUE_RULE;
  return (
    <li className={cn(panelRow, thin && "border-amber-400/40", revelation.learnedAt && "opacity-75")} data-revelation={revelation.id}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          className="flex min-h-10 min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          {open ? <ChevronDown className="size-3.5 shrink-0 text-stone-500" /> : <ChevronRight className="size-3.5 shrink-0 text-stone-500" />}
          <span className="text-sm font-medium leading-5 text-stone-100">{revelation.title}</span>
        </button>
        {/* Its words, whom it is about and who keeps it are edited in the
            world's own tool; only its clues are written here. */}
        {revelation.source === "world" ? (
          <span className="rounded-full border border-stone-700 px-2 py-0.5 text-[10px] text-stone-400" data-revelation-source="world">
            {t("WorldForge secret")}
          </span>
        ) : null}
        {workshop || !needed ? (
          <ClueMeter ways={ways} needed={needed} />
        ) : (
          <span key={revelation.delivered} className="count-pop text-[11px] tabular-nums text-stone-400">
            {t("{given} of {count} given", { given: revelation.delivered, count: revelation.clues })}
          </span>
        )}
        {workshop ? null : (
          <span className="flex items-center gap-1.5 text-[11px] text-stone-300">
            <Tick checked={Boolean(revelation.learnedAt)} label={t("The party has worked out: {title}", { title: revelation.title })} onChange={onLearned} />
            {t("Worked out")}
          </span>
        )}
      </div>
      {needed ? (
        <p className="text-[11px] text-stone-500">{t("The story waits on it: {list}", { list: revelation.neededBy.join(", ") })}</p>
      ) : null}
      {open ? (
        <div className="reveal mt-1.5 space-y-1.5">
          {clues.length ? <ul className="space-y-1">{clues.map(renderClue)}</ul> : <p className="text-[11px] text-stone-500">{t("No clue leads here yet.")}</p>}
          {adding ?? (
            <KitButton onClick={onAdd} className="min-h-10">
              <Plus className="size-3.5" /> {t("Add a clue")}
            </KitButton>
          )}
        </div>
      ) : null}
    </li>
  );
}

// Three pips, one per way in, filled as clues are written: the Three Clue
// Rule as something seen at a glance rather than counted.
function ClueMeter({ ways, needed }: { ways: number; needed: boolean }) {
  const t = useT();
  return (
    <span
      className="flex items-center gap-1"
      role="img"
      aria-label={needed ? t("{count} of {rule} ways in", { count: ways, rule: THREE_CLUE_RULE }) : t("{count} ways in", { count: ways })}
      data-clue-meter={ways}
    >
      {Array.from({ length: THREE_CLUE_RULE }, (_, index) => (
        <span
          key={index}
          className={cn(
            "size-2.5 rounded-full border transition-colors duration-300",
            index < ways ? "count-pop border-amber-300 bg-amber-400" : needed ? "border-amber-400/60" : "border-stone-600",
          )}
        />
      ))}
      {ways > THREE_CLUE_RULE ? <span className="text-[10px] text-stone-400">+{ways - THREE_CLUE_RULE}</span> : null}
    </span>
  );
}
