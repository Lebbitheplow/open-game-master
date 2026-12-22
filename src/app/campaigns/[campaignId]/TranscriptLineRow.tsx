"use client";

import { BookOpen, Check, LocateFixed, Pencil, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Select } from "@/components/ui/Select";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { cn } from "@/lib/cn";
import { readLoad, readWrite } from "@/lib/load-state";
import { useLocale, useT } from "@/lib/locale";
import { KitButton, PanelError, panelField } from "./PanelKit";
import { useChronicleJump } from "./chronicle-jump";
import { storyJumpSeq } from "@/lib/chronicle-jump-logic";

// One line of the voice transcript: when it was said, who said it, what.
// Under it, on request, the story told around that moment; for the GM, an
// editor that fixes a misheard word or the wrong speaker; for the GM and
// whoever said it, a way to remove it.

export type ShownLine = {
  id: string;
  speaker: string;
  text: string;
  startedAt: string;
  clockLabel: string;
  session: number;
  edited: boolean;
  removable: boolean;
};

type StoryLine = { seq: number; kind: "dm" | "player"; speaker: string; text: string };

const OTHER = "\u0000other";

export function clockOf(iso: string, locale: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
}

function StoryMoment({ campaignId, lineId }: { campaignId: string; lineId: string }) {
  const t = useT();
  const [story, setStory] = useState<{ before: StoryLine[]; after: StoryLine[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    void readLoad<{ before: StoryLine[]; after: StoryLine[] }>(t, fetch(`/api/campaigns/${campaignId}/transcript/story?line=${encodeURIComponent(lineId)}`), t("The story at this moment")).then((outcome) => {
      if (cancelled) return;
      if (outcome.payload) setStory(outcome.payload);
      else setError(outcome.error);
    });
    return () => {
      cancelled = true;
    };
  }, [campaignId, lineId, t]);
  if (error) return <PanelError className="mt-2">{error}</PanelError>;
  if (!story) return <p className="mt-2 text-xs text-stone-500">{t("Reading the story around this line...")}</p>;
  if (!story.before.length && !story.after.length) {
    return <p className="reveal mt-2 text-xs text-stone-500">{t("The story had not begun when this was said.")}</p>;
  }
  const row = (line: StoryLine) => (
    <li key={line.seq} className="text-xs leading-relaxed text-stone-400">
      <span className={cn("mr-1.5 font-semibold", line.kind === "dm" ? "text-amber-300/90" : "text-sky-300/90")}>{line.speaker || t("Game Master")}</span>
      {line.text}
    </li>
  );
  return (
    <div role="group" className="reveal mt-2 rounded-md border border-stone-700/60 bg-stone-950/50 p-2" aria-label={t("The story at this moment")}>
      <ol className="space-y-1.5">
        {story.before.map(row)}
        <li aria-hidden="true" className="flex items-center gap-2 py-0.5 text-[10px] uppercase tracking-wider text-violet-300/80">
          <span className="h-px flex-1 bg-violet-400/30" />
          {t("Said here")}
          <span className="h-px flex-1 bg-violet-400/30" />
        </li>
        {story.after.map(row)}
      </ol>
    </div>
  );
}

function LineEditor({
  campaignId,
  line,
  choices,
  onDone,
}: {
  campaignId: string;
  line: ShownLine;
  choices: string[];
  onDone: () => void;
}) {
  const t = useT();
  const known = choices.includes(line.speaker);
  const [speaker, setSpeaker] = useState(known ? line.speaker : OTHER);
  const [typed, setTyped] = useState(known ? "" : line.speaker);
  const [text, setText] = useState(line.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => textRef.current?.focus(), []);
  const name = speaker === OTHER ? typed.trim() : speaker;

  async function save() {
    if (!name || !text.trim()) {
      setError(!name ? t("Say who said it.") : t("A line needs words. Remove it instead."));
      return;
    }
    setBusy(true);
    const outcome = await readWrite(
      t,
      fetch(`/api/campaigns/${campaignId}/transcript/${line.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ speaker: name, text }),
      }),
      t("The line was not saved."),
    );
    setBusy(false);
    if (outcome.error !== null) {
      setError(outcome.error);
      return;
    }
    onDone();
  }

  return (
    <div className="reveal mt-2 space-y-2">
      <label className="block text-xs text-stone-400">
        <span className="mb-1 block">{t("Who said it")}</span>
        <Select<string>
          label={t("Who said it")}
          size="sm"
          value={speaker}
          onChange={setSpeaker}
          options={[...choices.map((choice) => ({ value: choice, label: choice })), { value: OTHER, label: t("Someone else...") }]}
          className="w-full"
        />
      </label>
      {speaker === OTHER ? (
        <input aria-label={t("Their name")} placeholder={t("Their name")} value={typed} maxLength={80} onChange={(event) => setTyped(event.target.value)} className={panelField} />
      ) : null}
      <label className="block text-xs text-stone-400">
        <span className="mb-1 block">{t("What was said")}</span>
        <textarea
          ref={textRef}
          value={text}
          maxLength={1200}
          rows={3}
          onChange={(event) => setText(event.target.value)}
          // Escape puts it back; Ctrl or Cmd with Enter saves, as in the chat.
          onKeyDown={(event) => {
            if (event.key === "Escape") onDone();
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void save();
          }} className={cn(panelField, "resize-y leading-relaxed")} />
      </label>
      {error ? <PanelError>{error}</PanelError> : null}
      <div className="flex flex-wrap gap-2">
        <KitButton onClick={() => void save()} disabled={busy} busy={busy}>
          {busy ? null : <Check className="size-3.5" />} {t("Save")}
        </KitButton>
        <KitButton tone="small" onClick={onDone} disabled={busy}>
          <X className="size-3.5" /> {t("Cancel")}
        </KitButton>
      </div>
    </div>
  );
}

export function TranscriptLineRow({
  campaignId,
  line,
  canEdit,
  choices,
  showSession,
  highlighted,
  onOpenSession,
}: {
  campaignId: string;
  line: ShownLine;
  canEdit: boolean;
  choices: string[];
  // In a search across sessions: each line says which session it is from,
  // and pressing it opens that session at the line.
  showSession?: boolean;
  highlighted?: boolean;
  onOpenSession?: (session: number, lineId: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [story, setStory] = useState(false);
  const [editing, setEditing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");
  const rowRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    if (highlighted) rowRef.current?.scrollIntoView({ block: "center" });
  }, [highlighted]);
  // Into the chronicle itself, at the line told at or before this moment
  // (chronicle-jump.tsx), where "the story at this moment" only shows a few
  // lines of it here. Only at a table, where there is a chronicle to go to.
  const chronicle = useChronicleJump();
  const [jumping, setJumping] = useState(false);
  async function jumpToStory() {
    if (!chronicle || jumping) return;
    setJumping(true);
    const outcome = await readLoad<{ before: StoryLine[]; after: StoryLine[] }>(
      t,
      fetch(`/api/campaigns/${campaignId}/transcript/story?line=${encodeURIComponent(line.id)}`),
      t("The story at this moment"),
    );
    if (!outcome.payload) {
      setJumping(false);
      chronicle.say(outcome.error);
      return;
    }
    const seq = storyJumpSeq(outcome.payload);
    if (seq === null) {
      setJumping(false);
      chronicle.say(t("The story had not begun when this was said."));
      return;
    }
    await chronicle.jump({ seq });
    setJumping(false);
  }

  async function remove() {
    if (!(await appConfirm(t("Remove this line from the transcript? It cannot be brought back."), { title: t("Remove line"), actionLabel: t("Remove"), tone: "danger" }))) {
      return;
    }
    setLeaving(true);
    const outcome = await readWrite(t, fetch(`/api/campaigns/${campaignId}/transcript/${line.id}`, { method: "DELETE" }), t("The line was not removed."));
    if (outcome.error !== null) {
      setLeaving(false);
      setError(outcome.error);
    }
    // On success the transcript reads itself again and the row is gone.
  }

  const time = clockOf(line.startedAt, locale);
  return (
    <li ref={rowRef} data-line-id={line.id} className={cn("group rounded-lg px-2 py-1.5", leaving && "reveal-leave", highlighted && "flash-changed bg-violet-400/10")}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2 text-[11px] text-stone-500">
            {showSession ? (
              <button type="button" onClick={() => onOpenSession?.(line.session, line.id)} className="pk-link font-semibold text-amber-300/80">
                {t("Session {n}", { n: line.session })}
              </button>
            ) : null}
            {time ? <time dateTime={line.startedAt} className="tabular-nums" title={line.clockLabel || undefined}>{time}</time> : null}
            <span className="font-semibold text-violet-200">{line.speaker}</span>
            {line.edited ? <span className="italic">{t("corrected")}</span> : null}
          </p>
          {editing ? null : <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-stone-200">{line.text}</p>}
        </div>
        <div className="flex shrink-0 items-center">
          <KitButton tone="icon" always aria-expanded={story} aria-label={story ? t("Hide the story at this moment") : t("Show the story at this moment")} title={t("The story at this moment")} onClick={() => setStory((open) => !open)}>
            <BookOpen className="size-4" />
          </KitButton>
          {chronicle ? (
            <KitButton tone="icon" always aria-label={t("Jump to the story at this moment")} title={t("Jump to the story at this moment")} onClick={() => void jumpToStory()} disabled={jumping} busy={jumping}>
              {jumping ? null : <LocateFixed className="size-4" />}
            </KitButton>
          ) : null}
          {canEdit && !editing ? (
            <KitButton tone="icon" always aria-label={t("Correct this line")} title={t("Correct this line")} onClick={() => setEditing(true)}>
              <Pencil className="size-4" />
            </KitButton>
          ) : null}
          {line.removable ? (
            <KitButton tone="iconDanger" always aria-label={t("Remove this line")} title={t("Remove this line")} onClick={() => void remove()} disabled={leaving}>
              <Trash2 className="size-4" />
            </KitButton>
          ) : null}
        </div>
      </div>
      {editing ? <LineEditor campaignId={campaignId} line={line} choices={choices} onDone={() => setEditing(false)} /> : null}
      {story ? <StoryMoment campaignId={campaignId} lineId={line.id} /> : null}
      {error ? <PanelError className="mt-1">{error}</PanelError> : null}
    </li>
  );
}
