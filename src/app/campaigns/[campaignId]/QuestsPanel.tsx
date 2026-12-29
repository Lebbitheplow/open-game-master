"use client";

import { AttachedClocks, useStoryClocks } from "./AttachedClocks";
import { readLoad, useLoadStatus } from "@/lib/load-state";
import { EmptyState } from "@/components/EmptyState";
import { Check, EyeOff, Plus, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { GameIcon } from "@/components/ui/GameIcon";
import { SectionHead } from "@/components/ui/SectionHead";
import { Select } from "@/components/ui/Select";
import type { Quest as StoredQuest, QuestStatus } from "@/lib/dm/quest-logic";
import { GlyphChip, KitButton, LoadFailed, panelField, PanelLoading, panelRow, Tick, TickMark } from "./PanelKit";
import { DictateField } from "@/components/DictateField";
import { appendDictation } from "@/lib/dictation";
import { useLocale, useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { formatPrice } from "@/lib/srd/currency";

// The quest log (docs/vtt-parity-implementation-plan.md 5.7): what the
// arc compiled and what the DM wrote, with objectives the DM ticks by
// hand. Players read the party's; the DM's own rows are marked.

// As the route sends it: with what it still owes the party, in copper.
type Quest = StoredQuest & { owed?: number };

// The statuses' words by value; the keys live with the quest log group.
const STATUS_KEYS: Record<QuestStatus, string> = {
  active: "Active",
  done: "Done",
  failed: "Failed",
  hidden: "Hidden",
};
const STATUS_GLYPH: Record<QuestStatus, string> = { active: "quest-active", done: "quest-done", failed: "quest-failed", hidden: "quest-hidden" };
const statusOptionsOf = (t: (key: string, vars?: Record<string, string | number>) => string) =>
  (Object.keys(STATUS_KEYS) as QuestStatus[]).map((status) => ({
    value: status,
    label: t(STATUS_KEYS[status]),
    icon: { kind: "glyph" as const, key: STATUS_GLYPH[status] },
  }));

export function QuestsPanel({ campaignId, steersStory, refreshKey, storyVersion = 0 }: { campaignId: string; steersStory: boolean; refreshKey: number; storyVersion?: number }) {
  const t = useT();
  // Each quest's progress clocks, for whoever steers the story.
  const [clockReads, setClockReads] = useState(0);
  const clocks = useStoryClocks(campaignId, storyVersion + clockReads, steersStory);
  const [quests, setQuests] = useState<Quest[] | null>(null);
  // A refused or failed read is shown in the server's words with a way to
  // ask again, never as "nothing here yet" (issue 140).
  const { loaded, loadError, settle } = useLoadStatus();

  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [lines, setLines] = useState("");
  const [pay, setPay] = useState("");
  const [addError, setAddError] = useState("");
  const offersPay = hostOffers(useCapabilities(), "questPay");
  const [busy, setBusy] = useState(false);

  const [reload, setReload] = useState(0);
  const load = useCallback(() => setReload((current) => current + 1), []);

  useEffect(() => {
    let cancelled = false;
    readLoad<{ quests?: Quest[] }>(t, fetch(`/api/campaigns/${campaignId}/quests`), t("The quest log")).then((outcome) => {
      if (cancelled) {
        return;
      }
      settle(outcome);
      if (outcome.payload) {
        setQuests(outcome.payload.quests ?? []);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [ campaignId, refreshKey, reload, settle, t ]);
  async function patch(questId: string, body: Record<string, unknown>) {
    const response = await fetch(`/api/campaigns/${campaignId}/quests/${questId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as { quest?: Quest };
    if (data.quest) {
      const next = data.quest;
      setQuests((current) => (current ?? []).map((quest) => (quest.id === next.id ? next : quest)));
    }
  }

  async function add() {
    if (!title.trim()) {
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/quests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, objectives: lines.split("\n").map((line) => line.trim()).filter(Boolean), ...(pay.trim() ? { reward: pay } : {}) }),
      });
      if (response.ok) {
        setPay("");
        setAddError("");
        setTitle("");
        setLines("");
        setAdding(false);
        load();
      } else {
        setAddError(((await response.json().catch(() => ({}))) as { error?: string }).error ?? t("The quest was not saved."));
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove(quest: Quest) {
    if (!(await appConfirm(t("Take \"{title}\" off the log?", { title: quest.title }), { actionLabel: t("Take it off"), tone: "danger" }))) {
      return;
    }
    await fetch(`/api/campaigns/${campaignId}/quests/${quest.id}`, { method: "DELETE" });
    setQuests((current) => (current ?? []).filter((entry) => entry.id !== quest.id));
  }

  if (quests === null && loadError) {

    return <LoadFailed error={loadError} onRetry={() => setReload((current) => current + 1)} />;

  }

  if (quests === null) {
    return <PanelLoading label={t("Opening the log...")} />;
  }
  const active = quests.filter((quest) => quest.status === "active");
  const settled = quests.filter((quest) => quest.status !== "active");
  return (
    <div className="space-y-2">
      <SectionHead
        title={t("Quest log")}
        glyph="tab-quests"
        aside={
          steersStory && !adding ? (
            <KitButton onClick={() => setAdding(true)}>
              <Plus className="size-3.5" /> {t("Write one")}
            </KitButton>
          ) : quests.length ? (
            <span className="text-[11px] text-stone-500">{t("{count} active", { count: active.length })}</span>
          ) : null
        }
      />
      {adding ? (
        <div className="panel reveal space-y-1.5 rounded-lg p-2.5">
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={120}
            placeholder={t("Find the miller's daughter")}
            aria-label={t("Quest title")}
            className={panelField}
          />
          <DictateField label={t("Objectives")} onTranscript={(text) => setLines((current) => appendDictation(current.trim() ? `${current.trimEnd()}\n` : "", text))}>
            <textarea
              value={lines}
              onChange={(event) => setLines(event.target.value)}
              rows={3}
              placeholder={t("Objectives, one per line:\nAsk at the mill\nSearch the weir")}
              aria-label={t("Objectives, one per line")}
              className={cn(panelField, "leading-5")}
            />
          </DictateField>
          {offersPay ? (
            <label className="block text-xs text-stone-400">
              {t("Promised pay (optional)")}
              <input
                value={pay}
                onChange={(event) => {
                  setPay(event.target.value);
                  setAddError("");
                }}
                maxLength={200}
                placeholder={t("50 gp each from Mira")}
                className={cn(panelField, "mt-1")}
              />
            </label>
          ) : null}
          {addError ? <p role="alert" className="text-xs text-rose-300">{addError}</p> : null}
          <div className="flex gap-1.5">
            <KitButton tone="primary" disabled={busy || !title.trim()} busy={busy} onClick={() => void add()}>
              {busy ? null : <Check className="size-3.5" />} {t("Add")}
            </KitButton>
            <KitButton onClick={() => setAdding(false)}>
              <X className="size-3.5" /> {t("Cancel")}
            </KitButton>
          </div>
        </div>
      ) : null}
      {!quests.length ? (
        loadError ? (
          <LoadFailed error={loadError} onRetry={() => setReload((current) => current + 1)} />
        ) : loaded ? (
          <EmptyState size="sm" art="scrolls" title={t("Nothing on the log yet.")} />
        ) : null
      ) : null}
      <ul className="stagger space-y-1.5">
        {[...active, ...settled].map((quest) => (
          <QuestRow
            key={quest.id}
            quest={quest}
            steersStory={steersStory}
            offersPay={offersPay}
            onPatch={(body) => void patch(quest.id, body)}
            onRemove={() => void remove(quest)}
            clocks={
              clocks ? (
                <AttachedClocks
                  campaignId={campaignId}
                  clocks={clocks}
                  filter={{ kind: "quest", id: quest.id }}
                  name={quest.title}
                  refreshKey={storyVersion}
                  onChanged={() => setClockReads((current) => current + 1)}
                />
              ) : null
            }
          />
        ))}
      </ul>
    </div>
  );
}

// Exported for scripts/test-quests-panel.mjs, which reads the row's markup.
export function QuestRow({
  quest,
  steersStory,
  offersPay = false,
  onPatch,
  onRemove,
  clocks = null,
}: {
  quest: Quest;
  steersStory: boolean;
  // Whether the host pays a quest out (SERVER_FEATURES questPay).
  offersPay?: boolean;
  onPatch: (body: Record<string, unknown>) => void;
  onRemove: () => void;
  // The quest's progress clocks (AttachedClocks), for whoever steers.
  clocks?: React.ReactNode;
}) {
  const t = useT();
  const done = quest.objectives.filter((objective) => objective.done).length;
  // The same doors as the row's own controls, for a right-click or a long press.
  const items: ContextMenuItem[] = steersStory
    ? [
        ...(Object.keys(STATUS_KEYS) as QuestStatus[]).map((status) => ({
          id: status,
          label: t("Mark {status}", { status: t(STATUS_KEYS[status]) }),
          glyph: STATUS_GLYPH[status],
          disabled: quest.status === status,
          onSelect: () => onPatch({ status }),
        })),
        ...((quest.source === "dm" || !quest.sourceRef)
          ? [{ id: "remove", label: t("Take it off the log"), glyph: "ui-delete", tone: "danger" as const, separated: true, onSelect: onRemove }]
          : []),
      ]
    : [];
  return (
    <ContextMenu as="li" items={items} label={quest.title} className={cn(panelRow, quest.status !== "active" && "opacity-70")}>
      <div className="flex flex-wrap items-center gap-1.5">
        <GameIcon icon={{ kind: "glyph", key: STATUS_GLYPH[quest.status] }} size="size-6" className="shrink-0" />
        {quest.visibility === "dm" ? <EyeOff className="size-3.5 shrink-0 text-violet-300" aria-label={t("GM only")} /> : null}
        <span className="min-w-[9rem] flex-1 text-sm font-medium leading-5 text-stone-100">{quest.title}</span>
        {quest.objectives.length ? (
          <span key={done} className="count-pop text-[11px] tabular-nums text-stone-400">
            {done}/{quest.objectives.length}
          </span>
        ) : null}
        {steersStory ? (
          <Select<QuestStatus>
            value={quest.status}
            onChange={(status) => onPatch({ status })}
            options={statusOptionsOf(t)}
            label={t("Status")}
            size="sm"
            align="end"
            className="pk-w-26"
          />
        ) : (
          <GlyphChip glyph={STATUS_GLYPH[quest.status]}>{t(STATUS_KEYS[quest.status])}</GlyphChip>
        )}
        {steersStory && (quest.source === "dm" || !quest.sourceRef) ? (
          <KitButton tone="iconDanger" always onClick={onRemove} aria-label={t("Take it off the log")}>
            <Trash2 className="size-3.5" />
          </KitButton>
        ) : null}
      </div>
      {quest.objectives.length ? (
        <ul className="reveal mt-1.5 space-y-1">
          {quest.objectives.map((objective) => (
            <li key={objective.id} className="flex items-center gap-2 text-xs">
              {/* A done quest reads with every step done (db/quests.ts
                  mapQuest), so its ticks are marks, not switches: one
                  unticked there read ticked again at once. Marked Active
                  again, it shows the steps it had reached, to tick as before. */}
              {steersStory && quest.status !== "done" ? (
                <Tick
                  checked={objective.done}
                  label={t("Done: {text}", { text: objective.text })}
                  onChange={(checked) =>
                    onPatch({
                      objectives: quest.objectives.map((entry) => (entry.id === objective.id ? { ...entry, done: checked } : entry)),
                    })
                  }
                />
              ) : (
                <TickMark checked={objective.done} />
              )}
              <span className={cn(objective.done ? "text-stone-500 line-through" : "text-stone-300")}>{objective.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {quest.reward?.copper ? <QuestPay quest={quest} reward={quest.reward} onPay={steersStory && offersPay && quest.status === "done" ? () => onPatch({ pay: true }) : null} /> : null}
      {quest.source === "arc" && quest.sourceRef ? <p className="reveal mt-1 text-[11px] text-stone-500">{t("From the story")}</p> : null}
      {clocks}
    </ContextMenu>
  );
}

// What the quest pays and how much of it has reached the party's purses. Whoever
// steers the story pays a finished one from here; at a table the storyteller
// runs, it pays by itself when the one who owes it is met.
function QuestPay({ quest, reward, onPay }: { quest: Quest; reward: NonNullable<Quest["reward"]>; onPay: (() => void) | null }) {
  const t = useT();
  const locale = useLocale();
  const amount = formatPrice(reward.copper, " ", locale);
  const paid = Object.values(reward.paid).reduce((sum, copper) => sum + copper, 0);
  const settled = quest.owed === 0;
  const line = reward.each
    ? reward.from
      ? t("Pays {amount} each, from {giver}", { amount, giver: reward.from })
      : t("Pays {amount} each", { amount })
    : reward.from
      ? t("Pays {amount} to share, from {giver}", { amount, giver: reward.from })
      : t("Pays {amount} to share", { amount });
  return (
    <div className="reveal mt-1.5 flex flex-wrap items-center gap-2 text-xs text-stone-300">
      <GameIcon icon={{ kind: "glyph", key: "coin-purse" }} size="size-5" className="shrink-0" />
      <span className="min-w-0 flex-1">{line}</span>
      {settled ? (
        <span key="paid" className="count-pop text-emerald-300">{t("Paid", { context: "quest pay" })}</span>
      ) : (
        <>
          {paid > 0 ? <span key={paid} className="count-pop text-stone-400">{t("{amount} paid so far", { amount: formatPrice(paid, " ", locale) })}</span> : null}
          {onPay ? <KitButton onClick={onPay} aria-label={t("Pay the party for {title}", { title: quest.title })}>{t("Pay the party")}</KitButton> : null}
        </>
      )}
    </div>
  );
}
