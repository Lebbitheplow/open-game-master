"use client";

import { Check, Pencil, RotateCw, Square, Trash2, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { GameIcon } from "@/components/ui/GameIcon";
import { cn } from "@/lib/cn";
import { newsWords } from "@/lib/world/news-words";
import { useLocale, useT } from "@/lib/locale";
import { replaceAddress } from "@/lib/navigation";
import { sessionLength } from "@/lib/dm/session-recap-logic";
import { splitByLinks, type RecapLink } from "@/lib/dm/session-recap-links-logic";
import { textKey } from "@/lib/language/text-logic";
import { DiscordRecapPost } from "./DiscordRecapPost";
import { KitButton, panelField } from "./PanelKit";
import { OPEN_RECAP_EVENT, RECAPS_CHANGED_EVENT, markRecapRead, recapAction, sessionDate, type RecapView } from "./session-recaps-client";

// The reader for one session's recap, opened from the "Last session" card,
// Story > Sessions, the bell's link (?recap=N in the address) and the home
// tile. A player reads where the party left off, what their own character
// did, what the rest of the table got up to, then the session in short and
// in full; whoever steers the story also reads the GM's track and each
// player's own recap, and can edit, write again or delete.

export function SessionRecapHost({
  campaignId,
  steersStory,
  onOpenDiscordSettings,
}: {
  campaignId: string;
  steersStory: boolean;
  // Opens the campaign's settings at its Discord row (the recap's post box).
  onOpenDiscordSettings?: () => void;
}) {
  const query = useSearchParams();
  const asked = Number(query.get("recap"));
  const [open, setOpen] = useState<number | null>(null);
  const [seenAsked, setSeenAsked] = useState(0);
  // The address's ?recap=N (the bell's link, the home tile) opens it once.
  if (Number.isInteger(asked) && asked > 0 && asked !== seenAsked) {
    setSeenAsked(asked);
    setOpen(asked);
  }
  // Closed, the address loses it; the same link pressed again opens it again.
  if (!(asked > 0) && seenAsked !== 0) {
    setSeenAsked(0);
  }
  useEffect(() => {
    const onOpen = (event: Event) => setOpen((event as CustomEvent<{ number: number }>).detail.number);
    window.addEventListener(OPEN_RECAP_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_RECAP_EVENT, onOpen);
  }, []);
  const close = useCallback(() => {
    setOpen(null);
    if (typeof window !== "undefined" && new URL(window.location.href).searchParams.has("recap")) {
      const url = new URL(window.location.href);
      url.searchParams.delete("recap");
      replaceAddress(`${url.pathname}${url.search}${url.hash}`);
    }
  }, []);
  if (open === null) return null;
  const openDiscordSettings = onOpenDiscordSettings
    ? () => {
        close();
        onOpenDiscordSettings();
      }
    : undefined;
  return <SessionRecapReader key={open} campaignId={campaignId} number={open} steersStory={steersStory} onClose={close} onOpenDiscordSettings={openDiscordSettings} />;
}

function SessionRecapReader({
  campaignId,
  number,
  steersStory,
  onClose,
  onOpenDiscordSettings,
}: {
  campaignId: string;
  number: number;
  steersStory: boolean;
  onClose: () => void;
  onOpenDiscordSettings?: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [recap, setRecap] = useState<RecapView | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState<"party" | "mine" | null>(null);
  const [confirm, setConfirm] = useState<"regenerate" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/session-recaps/${number}`)
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (cancelled) return;
        if (!response.ok) {
          setError(typeof data.error === "string" ? data.error : t("The recap could not be loaded."));
          return;
        }
        setError("");
        setRecap(data.recap as RecapView);
      })
      .catch(() => !cancelled && setError(t("The recap could not be loaded. Check your connection.")));
    return () => {
      cancelled = true;
    };
  }, [campaignId, number, version, t]);

  // Read once it is open: the card, the tile's mark and the Sessions list's
  // "New" all clear.
  useEffect(() => {
    if (recap?.unread) {
      void markRecapRead(campaignId, number);
    }
  }, [recap?.unread, campaignId, number]);

  // A recap written again, or edited by the GM, is read again while open.
  useEffect(() => {
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{ campaignId: string; type: string; payload: { number?: number } }>).detail;
      if (detail.campaignId === campaignId && detail.payload.number === number && detail.type === "session_recap_updated") setVersion((current) => current + 1);
    };
    window.addEventListener(RECAPS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(RECAPS_CHANGED_EVENT, onChange);
  }, [campaignId, number]);

  async function act(action: "regenerate" | "cancel") {
    setBusy(true);
    const problem = await recapAction(campaignId, number, action);
    setBusy(false);
    setConfirm(null);
    setNotice(problem || (action === "regenerate" ? t("Writing the recap again. You can close this; it keeps going.") : t("Stopped.")));
    setVersion((current) => current + 1);
  }

  async function remove() {
    setBusy(true);
    const response = await fetch(`/api/campaigns/${campaignId}/session-recaps/${number}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (response?.ok) {
      onClose();
      return;
    }
    setNotice(t("The recap could not be deleted. Try again."));
  }

  async function save(body: unknown) {
    setBusy(true);
    const response = await fetch(`/api/campaigns/${campaignId}/session-recaps/${number}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    const data = await response?.json().catch(() => ({}));
    if (!response?.ok) {
      setNotice(typeof data?.error === "string" ? data.error : t("The change could not be saved. Try again."));
      return;
    }
    setRecap(data.recap as RecapView);
    setEditing(null);
    setNotice(t("Saved."));
  }

  const writing = recap?.status === "writing" || recap?.status === "queued";
  const date = recap ? sessionDate(recap.endedAt || recap.startedAt, locale) : "";
  const length = recap ? sessionLength(recap.startedAt, recap.endedAt) : "";
  const there = recap?.attendees.map((entry) => entry.characterName || entry.name).filter(Boolean) ?? [];
  const links = recap?.links ?? [];

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("Session {n}", { n: number })}
      icon={<GameIcon icon={{ kind: "glyph", key: "tab-journal" }} size="size-7" />}
      width="w-[min(94vw,40rem)]"
    >
      {error ? (
        <p role="alert" className="reveal text-sm text-stone-300">{error}</p>
      ) : !recap ? (
        <div className="space-y-2" aria-busy="true">
          <span className="skeleton-block block h-4 w-2/3 rounded" />
          <span className="skeleton-block block h-16 w-full rounded" />
          <span className="skeleton-block block h-24 w-full rounded" />
        </div>
      ) : (
        <div className="reveal space-y-4" data-session-recap={number}>
          <p className="text-xs text-stone-400">
            {[date, length, there.length ? t("There: {names}", { names: there.join(", ") }) : ""].filter(Boolean).join(" · ")}
          </p>
          {writing ? <RecapProgressLine progress={recap.progress} /> : null}
          {recap.status === "failed" && !recap.party ? <p className="text-sm text-stone-300">{recap.error || t("The recap could not be written.")}</p> : null}
          {notice ? (
            <p role="status" className="motion-pop text-xs text-amber-200/90">
              {notice}
            </p>
          ) : null}

          {editing === "party" && recap.party ? (
            <PartyEditor recap={recap} busy={busy} onCancel={() => setEditing(null)} onSave={(party) => void save({ party })} />
          ) : recap.party ? (
            <>
              {recap.party.leftOff ? (
                <section aria-labelledby="recap-left-off" className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] p-3">
                  <h3 id="recap-left-off" className="eyebrow mb-1 text-[10px] text-amber-300/90">{t("Where we left off")}</h3>
                  <p className="session-recap-text">
                    <Linked text={recap.party.leftOff} links={links} />
                  </p>
                </section>
              ) : null}
              {editing === "mine" && recap.mine ? (
                <MineEditor did={recap.mine.did} busy={busy} onCancel={() => setEditing(null)} onSave={(did) => void save({ mine: { did, rest: recap.mine?.rest ?? [] } })} />
              ) : recap.mine ? (
                <RecapSection
                  title={t("What you did")}
                  aside={
                    <KitButton tone="icon" always onClick={() => setEditing("mine")} aria-label={t("Edit what you did")} title={t("Edit what you did")}>
                      <Pencil className="size-3.5" />
                    </KitButton>
                  }
                >
                  <Bullets lines={recap.mine.did} links={links} />
                </RecapSection>
              ) : null}
              {recap.mine?.rest.length ? (
                <RecapSection title={t("The rest of the table")}>
                  <Bullets lines={recap.mine.rest} links={links} />
                </RecapSection>
              ) : null}
              {recap.party.inShort.length ? (
                <RecapSection title={t("In short")}>
                  <Bullets lines={recap.party.inShort} links={links} />
                </RecapSection>
              ) : null}
              {recap.party.story.length ? (
                <RecapSection title={t("The full story")}>
                  <div className="stagger space-y-2">
                    {recap.party.story.map((paragraph, index) => (
                      <p key={index} className="session-recap-text text-[0.92rem]">
                        <Linked text={paragraph} links={links} />
                      </p>
                    ))}
                  </div>
                </RecapSection>
              ) : null}
            </>
          ) : writing ? (
            <p className="text-sm text-stone-300">{t("The recap is being written. It appears here when it is ready, and everyone at the table hears about it.")}</p>
          ) : null}

          {recap.gm ? <GmTrack gm={recap.gm} /> : null}
          {recap.seats?.length ? (
            <details className="rounded-lg border border-stone-700/60 p-2.5">
              <summary className="pk-tap cursor-pointer text-sm text-stone-300">{t("Each player's own recap")}</summary>
              <div className="mt-2 space-y-3">
                {recap.seats.map((seat) => (
                  <div key={seat.userId}>
                    <p className="text-xs font-semibold text-stone-200">{seat.characterName}{seat.name ? ` (${seat.name})` : ""}</p>
                    <Bullets lines={seat.did} links={[]} />
                  </div>
                ))}
              </div>
            </details>
          ) : null}

          <p className="text-[11px] text-stone-500">
            {recap.source === "record" ? t("Written from the record: no storyteller model was available.") : ""}
            {recap.editedAt ? ` ${t("Edited by the GM.")}` : ""}
          </p>

          {steersStory && recap.party && editing === null && !writing ? (
            <DiscordRecapPost campaignId={campaignId} number={number} onOpenSettings={onOpenDiscordSettings} />
          ) : null}

          {steersStory && recap.party && editing === null ? (
            <div className="flex flex-wrap gap-1.5 border-t border-stone-800 pt-3">
              <KitButton onClick={() => setEditing("party")} disabled={busy || writing}>
                <Pencil className="size-3.5" /> {t("Edit the recap")}
              </KitButton>
              <KitButton onClick={() => setConfirm("regenerate")} disabled={busy || writing}>
                <RotateCw className="size-3.5" /> {t("Write it again")}
              </KitButton>
              <KitButton tone="danger" onClick={() => setConfirm("delete")} disabled={busy}>
                <Trash2 className="size-3.5" /> {t("Delete")}
              </KitButton>
            </div>
          ) : null}
          {steersStory && writing ? (
            <KitButton onClick={() => void act("cancel")} disabled={busy}>
              <Square className="size-3.5" /> {t("Stop writing")}
            </KitButton>
          ) : null}
          {confirm ? (
            <div role="alertdialog" aria-label={confirm === "delete" ? t("Delete this recap?") : t("Write this recap again?")} className="reveal rounded-lg border border-stone-600/60 bg-stone-900/80 p-3">
              <p className="text-sm text-stone-200">
                {confirm === "delete"
                  ? t("Delete the recap of session {n}? The story itself stays, and you can write the recap again from the Sessions list.", { n: number })
                  : t("Write the recap of session {n} again? It replaces the text, including any edits. Each player's notes stay as they are.", { n: number })}
              </p>
              <div className="mt-2 flex gap-1.5">
                <KitButton tone={confirm === "delete" ? "danger" : "primary"} busy={busy} disabled={busy} onClick={() => void (confirm === "delete" ? remove() : act("regenerate"))}>
                  {confirm === "delete" ? t("Delete") : t("Write it again")}
                </KitButton>
                <KitButton onClick={() => setConfirm(null)}>{t("Cancel")}</KitButton>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}

export function RecapProgressLine({ progress }: { progress: RecapView["progress"] }) {
  const t = useT();
  const share = progress && progress.total > 0 ? Math.min(1, progress.done / progress.total) : 0;
  return (
    <div role="status" className="reveal space-y-1">
      <p className="text-xs text-stone-300">
        {progress?.step ? t("Writing the recap: {step}", { step: t(progress.step) }) : t("The recap is waiting its turn to be written.")}
        {progress && progress.total > 1 ? ` (${t("{done} of {total}", { done: Math.min(progress.done, progress.total), total: progress.total })})` : ""}
      </p>
      <div className="h-1.5 overflow-hidden rounded-full bg-stone-800" aria-hidden="true">
        <div className="recap-progress-fill h-full rounded-full bg-gradient-to-r from-amber-500/70 to-amber-300" style={{ width: `${Math.max(6, Math.round(share * 100))}%` }} />
      </div>
    </div>
  );
}

function RecapSection({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="eyebrow text-[10px] text-amber-300/80">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Bullets({ lines, links }: { lines: string[]; links: RecapLink[] }) {
  return (
    <ul className="stagger space-y-1 text-sm leading-6 text-stone-200">
      {lines.map((line, index) => (
        <li key={index} className="flex gap-2">
          <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-amber-400/70" />
          <span>
            <Linked text={line} links={links} />
          </span>
        </li>
      ))}
    </ul>
  );
}

// The people and places the reader's table knows, drawn as names. Pressing
// one opens a card under the passage (inside the dialog on any width, where
// a floating card ran off a phone's edge) with what the party knows of them.
function Linked({ text, links }: { text: string; links: RecapLink[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const t = useT();
  if (!links.length) return <>{text}</>;
  const byName = new Map(links.map((link) => [textKey(link.name), link]));
  const shown = open ? byName.get(textKey(open)) : undefined;
  return (
    <>
      {splitByLinks(text, links.map((link) => link.name)).map((part, index) => {
        const link = part.link ? byName.get(textKey(part.link)) : undefined;
        if (!link) return <Fragment key={index}>{part.text}</Fragment>;
        const on = open !== null && textKey(open) === textKey(link.name);
        return (
          <button
            key={index}
            type="button"
            aria-expanded={on}
            onClick={() => setOpen(on ? null : link.name)}
            className="recap-name rounded-sm text-amber-100 underline decoration-amber-400/50 decoration-dotted underline-offset-4 hover:decoration-amber-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            {part.text}
          </button>
        );
      })}
      {shown ? (
        <span role="note" className="reveal mt-1.5 block rounded-lg border border-stone-600/60 bg-stone-900/70 p-2.5 text-left font-sans text-xs leading-5 text-stone-200">
          <span className="eyebrow block text-(length:--text-caps) text-amber-300/80">{shown.kind === "person" ? t("Person") : t("Place")}</span>
          <span className="block font-semibold text-stone-100">{shown.name}</span>
          {shown.facts.length ? (
            <span className="mt-1 block space-y-0.5">
              {shown.facts.map((fact, at) => (
                <span key={at} className="block">{newsWords(t, fact)}</span>
              ))}
            </span>
          ) : (
            <span className="mt-1 block text-stone-400">{t("Nothing on file about them yet.")}</span>
          )}
        </span>
      ) : null}
    </>
  );
}

function GmTrack({ gm }: { gm: NonNullable<RecapView["gm"]> }) {
  const t = useT();
  const empty = !gm.secrets.length && !gm.arcs.length && !gm.quests.length;
  return (
    <section className="rounded-lg border border-ember-500/40 bg-ember-500/[0.06] p-3" aria-labelledby="recap-gm">
      <h3 id="recap-gm" className="eyebrow mb-1 text-[10px] text-ember-300">{t("For the GM only")}</h3>
      {empty ? (
        <p className="text-xs text-stone-400">{t("No secrets came up this session, and no world arc moved.")}</p>
      ) : (
        <div className="space-y-2 text-sm text-stone-200">
          {gm.secrets.length ? <GmList title={t("What the party does not know")} lines={gm.secrets} /> : null}
          {gm.arcs.length ? <GmList title={t("Where the world's arcs stand")} lines={gm.arcs} /> : null}
          {gm.quests.length ? <GmList title={t("Secret quests")} lines={gm.quests} /> : null}
        </div>
      )}
    </section>
  );
}

function GmList({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div>
      <p className="text-xs text-stone-400">{title}</p>
      <ul className="list-disc space-y-0.5 pl-5">
        {lines.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

function PartyEditor({ recap, busy, onCancel, onSave }: { recap: RecapView; busy: boolean; onCancel: () => void; onSave: (party: { leftOff: string; inShort: string[]; story: string[] }) => void }) {
  const t = useT();
  const [leftOff, setLeftOff] = useState(recap.party?.leftOff ?? "");
  const [inShort, setInShort] = useState((recap.party?.inShort ?? []).join("\n"));
  const [story, setStory] = useState((recap.party?.story ?? []).join("\n\n"));
  return (
    <div className="reveal space-y-3">
      <EditField id="edit-left-off" label={t("Where we left off")} value={leftOff} onChange={setLeftOff} rows={3} />
      <EditField id="edit-in-short" label={t("In short")} hint={t("One line each.")} value={inShort} onChange={setInShort} rows={6} />
      <EditField id="edit-story" label={t("The full story")} hint={t("A blank line between scenes.")} value={story} onChange={setStory} rows={10} />
      <EditButtons
        busy={busy}
        onCancel={onCancel}
        onSave={() =>
          onSave({
            leftOff: leftOff.trim(),
            inShort: inShort.split("\n").map((line) => line.trim()).filter(Boolean),
            story: story.split(/\n\s*\n/).map((line) => line.trim()).filter(Boolean),
          })
        }
      />
    </div>
  );
}

function MineEditor({ did, busy, onCancel, onSave }: { did: string[]; busy: boolean; onCancel: () => void; onSave: (did: string[]) => void }) {
  const t = useT();
  const [text, setText] = useState(did.join("\n"));
  return (
    <div className="reveal space-y-2">
      <EditField id="edit-mine" label={t("What you did")} hint={t("One line each. Only you and the GM read this.")} value={text} onChange={setText} rows={6} />
      <EditButtons busy={busy} onCancel={onCancel} onSave={() => onSave(text.split("\n").map((line) => line.trim()).filter(Boolean))} />
    </div>
  );
}

function EditField({ id, label, hint, value, onChange, rows }: { id: string; label: string; hint?: string; value: string; onChange: (value: string) => void; rows: number }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-semibold text-stone-300">
        {label}
        {hint ? <span className="ml-1 font-normal text-stone-500">{hint}</span> : null}
      </label>
      <textarea id={id} value={value} onChange={(event) => onChange(event.target.value)} rows={rows} className={cn(panelField, "text-sm leading-6")} />
    </div>
  );
}

function EditButtons({ busy, onCancel, onSave }: { busy: boolean; onCancel: () => void; onSave: () => void }) {
  const t = useT();
  return (
    <div className="flex gap-1.5">
      <KitButton tone="primary" busy={busy} disabled={busy} onClick={onSave}>
        {busy ? null : <Check className="size-3.5" />} {t("Save", { context: "table.notes.save" })}
      </KitButton>
      <KitButton onClick={onCancel}>
        <X className="size-3.5" /> {t("Cancel")}
      </KitButton>
    </div>
  );
}
