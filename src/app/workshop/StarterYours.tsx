"use client";

import { BookmarkPlus, Check, Loader2, Pencil, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { STARTER_NAME_MAX, type SavedStarter, type SavedStarterKind } from "@/lib/workshop/starters/saved-logic";

// The GM's own starters, beside the ready-made ones (StarterPicker.tsx):
// Save as a starter, which asks only for a name, and the "Yours" rows, each
// renamed or deleted where it is listed. Nothing here is a setting: a saved
// starter is a thing the GM made, kept on their account.

async function send(url: string, init: RequestInit): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  try {
    const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return response.ok ? { ok: true, data } : { ok: false, error: typeof data.error === "string" ? data.error : "" };
  } catch {
    return { ok: false, error: "" };
  }
}

export function SaveAsStarter({
  kind,
  name,
  build,
  onSaved,
}: {
  kind: SavedStarterKind;
  name: string;
  build: () => Record<string, unknown> | null;
  onSaved: () => void;
}) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const body = build();
  // The name box takes the keyboard as it opens, so Enter saves at once.
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (asking) nameRef.current?.focus();
  }, [asking]);

  async function save() {
    const fields = build();
    if (!fields || !title.trim()) return;
    setBusy(true);
    setError("");
    const outcome = await send("/api/starters", { method: "POST", body: JSON.stringify({ kind, name: title.trim(), starter: fields }) });
    setBusy(false);
    if (!outcome.ok) {
      setError(outcome.error || t("Could not save that.", { context: "tables.error.save" }));
      return;
    }
    setSaved(title.trim());
    setAsking(false);
    onSaved();
  }

  if (!asking) {
    return (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <button
          type="button"
          disabled={!body}
          title={body ? undefined : t("Fill in the form first, then keep it as a starter of your own.")}
          onClick={() => {
            setAsking(true);
            setSaved("");
            setTitle(name.trim().slice(0, STARTER_NAME_MAX));
          }}
          className={cn(ui.btnSmall, "min-h-10 gap-1.5 px-3 text-xs")}
          data-testid="save-as-starter"
        >
          <BookmarkPlus className="size-3.5" aria-hidden="true" />
          {t("Save as a starter")}
        </button>
        {saved ? (
          <span role="status" key={saved} className="live-in text-xs text-emerald-300">
            {t("Saved under Yours as {name}.", { name: saved })}
          </span>
        ) : null}
      </span>
    );
  }

  return (
    <span className="reveal flex basis-full flex-wrap items-center gap-1.5" role="group" aria-label={t("Save as a starter")}>
      <input
        ref={nameRef}
        value={title}
        maxLength={STARTER_NAME_MAX}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") void save();
          if (event.key === "Escape") setAsking(false);
        }}
        aria-label={t("Name for your starter")}
        placeholder={t("Name for your starter")}
        className={cn(ui.input, "min-w-40 flex-1")}
        data-testid="starter-name"
      />
      <button type="button" disabled={busy || !title.trim()} aria-busy={busy} onClick={() => void save()} className={cn(ui.btnPrimary, "min-h-10 px-3 text-xs")} data-testid="starter-save">
        {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
        {t("Save starter")}
      </button>
      <button type="button" onClick={() => setAsking(false)} className={cn(ui.btnSmall, "min-h-10 px-3 text-xs")}>
        {t("Cancel")}
      </button>
      {error ? <span role="alert" className="motion-shake basis-full text-xs text-red-400">{error}</span> : null}
    </span>
  );
}

export function YoursRow({
  saved,
  line,
  onPick,
  onChanged,
}: {
  saved: SavedStarter;
  line: string;
  onPick: () => void;
  // The row as renamed, or null once it is deleted.
  onChanged: (next: SavedStarter | null) => void;
}) {
  const t = useT();
  const [mode, setMode] = useState<"" | "rename" | "delete">("");
  const [title, setTitle] = useState(saved.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const renameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (mode === "rename") renameRef.current?.focus();
  }, [mode]);

  async function rename() {
    if (!title.trim() || title.trim() === saved.name) {
      setMode("");
      return;
    }
    setBusy(true);
    const outcome = await send(`/api/starters/${saved.id}`, { method: "PATCH", body: JSON.stringify({ name: title.trim() }) });
    setBusy(false);
    if (!outcome.ok) {
      setError(outcome.error || t("Could not rename that."));
      return;
    }
    setError("");
    setMode("");
    onChanged(outcome.data.starter as SavedStarter);
  }

  async function remove() {
    setBusy(true);
    const outcome = await send(`/api/starters/${saved.id}`, { method: "DELETE" });
    setBusy(false);
    if (!outcome.ok) {
      setError(outcome.error || t("Could not delete that."));
      return;
    }
    onChanged(null);
  }

  const icon = cn(ui.btnSmall, "size-10 shrink-0 justify-center p-0");
  return (
    <li className="flex flex-wrap items-stretch gap-1 rounded-md border border-amber-500/25 bg-amber-500/5" data-testid="starter-yours-row">
      {mode === "rename" ? (
        <span className="reveal flex min-w-0 flex-1 items-center gap-1 p-1">
          <input
            ref={renameRef}
            value={title}
            maxLength={STARTER_NAME_MAX}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void rename();
              if (event.key === "Escape") setMode("");
            }}
            aria-label={t("New name for {name}", { name: saved.name })}
            className={cn(ui.input, "min-w-0 flex-1")}
          />
          <button type="button" onClick={() => void rename()} disabled={busy} aria-label={t("Keep the new name")} className={icon}>
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Check className="size-3.5" aria-hidden="true" />}
          </button>
          <button type="button" onClick={() => setMode("")} aria-label={t("Cancel")} className={icon}>
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </span>
      ) : (
        <button
          type="button"
          onClick={onPick}
          className="motion-press flex min-h-11 min-w-0 flex-1 flex-col px-2.5 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          <span className="truncate text-sm text-amber-50">{saved.name}</span>
          <span className="line-clamp-2 text-[11px] leading-snug text-stone-400">{line}</span>
        </button>
      )}
      {mode === "" ? (
        <span className="flex shrink-0 items-center gap-0.5 pr-1">
          <button type="button" onClick={() => { setTitle(saved.name); setMode("rename"); }} aria-label={t("Rename {name}", { name: saved.name })} className={icon}>
            <Pencil className="size-3.5" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => setMode("delete")} aria-label={t("Delete {name}", { name: saved.name })} className={icon}>
            <Trash2 className="size-3.5" aria-hidden="true" />
          </button>
        </span>
      ) : mode === "delete" ? (
        <span className="reveal flex shrink-0 items-center gap-1 pr-1" role="group" aria-label={t("Delete {name}?", { name: saved.name })}>
          <button type="button" onClick={() => void remove()} disabled={busy} className={cn(ui.btnSmall, "min-h-10 px-2 text-xs text-red-300")}>
            {t("Delete it")}
          </button>
          <button type="button" onClick={() => setMode("")} className={cn(ui.btnSmall, "min-h-10 px-2 text-xs")}>
            {t("Keep it")}
          </button>
        </span>
      ) : null}
      {error ? <span role="alert" className="motion-shake basis-full px-2 pb-1 text-xs text-red-400">{error}</span> : null}
    </li>
  );
}
