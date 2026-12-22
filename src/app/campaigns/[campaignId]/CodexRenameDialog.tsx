"use client";

import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { readWrite } from "@/lib/load-state";
import { useT, useTp } from "@/lib/locale";
import type { CodexKind } from "@/lib/codex/codex-logic";
import { MAX_RENAME, type RenameGroup, type RenameGroupPreview } from "@/lib/codex/rename-logic";
import type { RenamePreview } from "@/lib/codex/rename";
import type { RenameDone } from "./codex-words";
import { KitButton, PanelError, Tick } from "./PanelKit";

// Rename everywhere, in two steps: the new name, then every change it would
// make, grouped by where it lands, counted and sampled, before anything is
// written. A group can be left out (the story text as the table read it, say);
// the name itself always changes. Undo is offered once it is done.

const GROUP_WORDS: Record<RenameGroup, [string, string]> = {
  entries: ["Names, bonds and the story plan", "The entry itself, the people and places that mention it, bonds, factions and the GM's plan."],
  world: ["WorldForge", "What the world's own pages say: articles, hidden truths and notes, secrets, dated events, stubs and the names on the atlas."],
  lore: ["Lore", "Titles and text of the world's lore entries."],
  notes: ["Notes", "Party notes and your own. Another player's private notes stay as they wrote them."],
  facts: ["Facts", "The facts the story has recorded."],
  quests: ["Quests", "Quest titles and objectives."],
  chapters: ["Chapters", "Chapter titles, summaries and highlights."],
  recaps: ["Recaps", "Each session's recap: the party's, every player's own, and your track."],
  story: ["The story text", "What the GM and the system wrote. What players wrote stays as they wrote it."],
};

export function CodexRenameDialog({
  campaignId,
  kind,
  id,
  name,
  onClose,
  onDone,
}: {
  campaignId: string;
  kind: CodexKind;
  id: string;
  name: string;
  onClose: () => void;
  onDone: (rename: RenameDone) => void;
}) {
  const t = useT();
  const tp = useTp();
  const [to, setTo] = useState(name);
  const [preview, setPreview] = useState<RenamePreview | null>(null);
  const [skip, setSkip] = useState<Set<RenameGroup>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function post<T>(apply: boolean) {
    setBusy(true);
    setError("");
    const sent = await readWrite<T>(
      t,
      fetch(`/api/campaigns/${campaignId}/codex/rename`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, id, to, apply, skip: [...skip], worldGroup: true }),
      }),
      apply ? t("The rename could not be written, and nothing was changed.") : t("The changes could not be listed."),
    );
    setBusy(false);
    if (sent.error !== null) {
      setError(sent.error);
      return null;
    }
    return sent.payload;
  }

  async function showChanges() {
    if (!to.trim() || to.trim() === name) return;
    const payload = await post<{ preview?: RenamePreview }>(false);
    if (payload?.preview) {
      setSkip(new Set());
      setPreview(payload.preview);
    }
  }

  async function apply() {
    const payload = await post<{ done?: { rename: RenameDone } }>(true);
    if (payload?.done) {
      onDone(payload.done.rename);
    }
  }

  const chosen = preview ? preview.groups.filter((group) => !skip.has(group.group)) : [];
  const total = chosen.reduce((sum, group) => sum + group.count, 0);

  return (
    <Sheet open onOpenChange={(next) => (next ? null : onClose())} title={t("Rename {name} everywhere", { name })}>
      {!preview ? (
        <form
          className="reveal space-y-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            void showChanges();
          }}
        >
          <label className="block space-y-1">
            <span className="text-xs text-stone-300">{t("New name")}</span>
            <input
              value={to}
              maxLength={MAX_RENAME}
              onChange={(event) => setTo(event.target.value)}
              // eslint-disable-next-line jsx-a11y/no-autofocus -- the dialog opens because the GM asked to rename
              autoFocus
              className={cn(ui.input, "h-10 text-sm")}
            />
          </label>
          <p className="text-xs leading-5 text-stone-400">
            {t("You see every change before anything is written. The old name stays one they answer to, so the storyteller and the search still find them by it.")}
          </p>
          {error ? <PanelError>{error}</PanelError> : null}
          <div className="flex justify-end gap-1.5">
            <KitButton className="min-h-10" onClick={onClose}>
              {t("Cancel")}
            </KitButton>
            <KitButton tone="primary" type="submit" className="min-h-10" disabled={busy || !to.trim() || to.trim() === name} busy={busy}>
              {busy ? null : <ArrowRight className="size-3.5" aria-hidden="true" />} {t("See what changes")}
            </KitButton>
          </div>
        </form>
      ) : (
        <div className="reveal space-y-2.5">
          <p className="text-sm text-stone-200">
            <span className="text-stone-400 line-through decoration-red-400/60">{preview.from}</span>
            <ArrowRight className="mx-1.5 inline size-3.5 text-amber-400" aria-hidden="true" />
            <span className="font-display text-amber-100">{preview.to}</span>
          </p>
          <ul className="stagger space-y-1.5" aria-label={t("What changes, by where")}>
            {preview.groups.map((group) => (
              <GroupRow
                key={group.group}
                group={group}
                on={!skip.has(group.group)}
                onToggle={(on) =>
                  setSkip((current) => {
                    const next = new Set(current);
                    if (on) next.delete(group.group);
                    else next.add(group.group);
                    return next;
                  })
                }
              />
            ))}
          </ul>
          {error ? <PanelError>{error}</PanelError> : null}
          {/* Held at the foot of the sheet, so a long preview on a phone
              never hides the button that applies it. */}
          <div className="sticky bottom-0 -mx-1 flex items-center justify-end gap-1.5 bg-stone-950/95 px-1 py-2 backdrop-blur-sm">
            <KitButton className="min-h-10" onClick={() => setPreview(null)} disabled={busy}>
              <ArrowLeft className="size-3.5" aria-hidden="true" /> {t("Back")}
            </KitButton>
            <KitButton tone="primary" className="min-h-10" onClick={() => void apply()} disabled={busy} busy={busy}>
              {busy ? null : <Check className="size-3.5" aria-hidden="true" />}
              {tp("Rename ({count} change)", "Rename ({count} changes)", { count: total })}
            </KitButton>
          </div>
        </div>
      )}
    </Sheet>
  );
}

function GroupRow({ group, on, onToggle }: { group: RenameGroupPreview; on: boolean; onToggle: (on: boolean) => void }) {
  const t = useT();
  const tp = useTp();
  const [label, hint] = GROUP_WORDS[group.group];
  // The entry's own name always changes; the other groups can stay as written.
  const fixed = group.group === "entries";
  return (
    <li className={cn("panel space-y-1.5 rounded-lg p-2.5", !on && "opacity-60")}>
      <div className="flex items-start gap-2">
        {fixed ? null : <Tick checked={on} onChange={onToggle} label={t("Change {what}", { what: t(label) })} className="mt-0.5" />}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm text-amber-100">
            <span>{t(label)}</span>
            <span className="text-xs text-stone-400">
              {tp("{count} change", "{count} changes", { count: group.count })}
              {" · "}
              {tp("{count} record", "{count} records", { count: group.records })}
            </span>
          </p>
          <p className="text-[11px] leading-4 text-stone-500">{t(hint)}</p>
        </div>
      </div>
      {on && group.samples.length ? (
        <ul className="space-y-1 pl-1">
          {group.samples.map((sample, index) => (
            <li key={index} className="rounded-md border border-stone-800 bg-stone-950/40 p-1.5 text-[11px] leading-4">
              {sample.label ? <p className="mb-0.5 text-stone-500">{sample.label}</p> : null}
              <p className="text-stone-500 line-through decoration-red-400/50">{sample.before}</p>
              <p className="text-stone-200">{sample.after}</p>
            </li>
          ))}
          {group.records > group.samples.length ? (
            <li className="text-[11px] text-stone-500">
              {tp("and {count} more record", "and {count} more records", { count: group.records - group.samples.length })}
            </li>
          ) : null}
        </ul>
      ) : null}
    </li>
  );
}
