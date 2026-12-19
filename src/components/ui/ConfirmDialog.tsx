"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";

// The app's own confirm and notice (docs/vtt-parity-implementation-plan.md
// section 10.5). window.confirm and window.alert are drawn by the browser,
// look nothing like the table, and the desktop shell does not implement
// every one of them. These ask the same question in the app's dialog,
// from anywhere: `await appConfirm("Delete it?")` resolves true when the
// person chose the action. One ConfirmHost is mounted in the root layout;
// when none is mounted (a screen compiled into the apps without the
// layout) the calls fall back to the browser's own, so nothing is blocked.

type Request =
  | {
      kind: "confirm";
      id: number;
      message: string;
      title?: string;
      actionLabel?: string;
      tone: "danger" | "plain";
      check?: ConfirmCheck;
      resolve: (ok: boolean, checked: boolean) => void;
    }
  | { kind: "notice"; id: number; message: string; title?: string; resolve: () => void };

let nextId = 0;

const listeners = new Set<() => void>();
let queue: Request[] = [];
let hosts = 0;

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function push(request: Request) {
  queue = [...queue, request];
  emit();
}

function shift() {
  queue = queue.slice(1);
  emit();
}

export type ConfirmOptions = {
  title?: string;
  actionLabel?: string;
  // Danger paints the action ember; plain keeps it gold.
  tone?: "danger" | "plain";
};

// One yes-or-no that rides along with the question, answered in the same
// press: "Post a recap to our Discord" under End the session. Its label is
// already translated, as the title is.
export type ConfirmCheck = { label: string; checked: boolean };

export function appConfirm(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  return appConfirmWithCheck(message, options).then((answer) => answer.ok);
}

// appConfirm with a checkbox. Where no host is mounted the browser's own
// confirm cannot draw one, so the box keeps its default.
export function appConfirmWithCheck(
  message: string,
  options: ConfirmOptions & { check?: ConfirmCheck } = {},
): Promise<{ ok: boolean; checked: boolean }> {
  const fallback = options.check?.checked ?? false;
  if (hosts === 0) {
    const ok = typeof window !== "undefined" ? window.confirm(message) : false;
    return Promise.resolve({ ok, checked: fallback });
  }
  return new Promise((resolve) => {
    nextId += 1;
    push({
      kind: "confirm",
      id: nextId,
      message,
      title: options.title,
      actionLabel: options.actionLabel,
      tone: options.tone ?? "danger",
      check: options.check,
      resolve: (ok, checked) => resolve({ ok, checked }),
    });
  });
}

export function appNotice(message: string, title?: string): Promise<void> {
  if (hosts === 0) {
    if (typeof window !== "undefined") {
      window.alert(message);
    }
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    nextId += 1;
    push({ kind: "notice", id: nextId, message, title, resolve });
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function ConfirmHost() {
  // The host resolves the fallback words in the reader's language: the
  // callers' own titles and actions arrive already translated.
  const t = useT();
  const current = useSyncExternalStore(subscribe, () => queue[0] ?? null, () => null);
  useEffect(() => {
    hosts += 1;
    return () => {
      hosts -= 1;
    };
  }, []);
  if (!current) {
    return null;
  }
  const close = (ok: boolean, checked = false) => {
    if (current.kind === "confirm") {
      current.resolve(ok, checked);
    } else {
      current.resolve();
    }
    shift();
  };
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) {
          close(false);
        }
      }}
      title={current.title ?? (current.kind === "confirm" ? t("Are you sure?") : t("A word"))}
      width="w-[min(92vw,26rem)]"
    >
      {/* Keyed by the request, so a checkbox starts from its own default each time. */}
      <ConfirmBody key={current.id} request={current} close={close} />
    </Dialog>
  );
}

function ConfirmBody({ request, close }: { request: Request; close: (ok: boolean, checked?: boolean) => void }) {
  const t = useT();
  const [checked, setChecked] = useState(request.kind === "confirm" ? (request.check?.checked ?? false) : false);
  return (
    <>
      <p className="text-sm leading-relaxed text-stone-300">{request.message}</p>
      {request.kind === "confirm" && request.check ? (
        // The whole row is the target, 40px tall, so a thumb finds it on a phone.
        <label className="mt-3 flex min-h-10 cursor-pointer items-center gap-2.5 text-sm text-stone-200">
          <input
            type="checkbox"
            checked={checked}
            onChange={(event) => setChecked(event.target.checked)}
            className="size-4 accent-amber-400"
          />
          {request.check.label}
        </label>
      ) : null}
      {/* Every answer is a finger-sized target (40px), as AGENTS.md asks of a control on a phone. */}
      <div className="mt-5 flex justify-end gap-2">
        {request.kind === "confirm" ? (
          <>
            <button type="button" onClick={() => close(false)} className={`${ui.btnSmall} min-h-10`}>
              {t("Cancel")}
            </button>
            <button
              type="button"
              // eslint-disable-next-line jsx-a11y/no-autofocus -- the dialog just opened, so the focus starts on its answer, as the browser's own confirm does
              autoFocus
              onClick={() => close(true, checked)}
              className={
                request.tone === "danger"
                  ? "min-h-10 rounded-md border border-red-800/70 bg-red-950/50 px-3 py-1.5 text-sm text-red-200 hover:bg-red-950/80"
                  : `${ui.btnPrimary} min-h-10`
              }
            >
              {request.actionLabel ?? t("Yes")}
            </button>
          </>
        ) : (
          // eslint-disable-next-line jsx-a11y/no-autofocus -- the notice just opened, so the focus starts on its one button, as the browser's own alert does
          <button type="button" autoFocus onClick={() => close(true)} className={`${ui.btnPrimary} min-h-10`}>
            {t("OK")}
          </button>
        )}
      </div>
    </>
  );
}
