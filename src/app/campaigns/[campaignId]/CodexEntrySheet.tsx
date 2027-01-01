"use client";

import { ChevronDown, ChevronRight, Eye, EyeOff, Lock, Orbit, Pencil, Pin, PinOff, Undo2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { cn } from "@/lib/cn";
import { readLoad, readWrite } from "@/lib/load-state";
import { SayLine } from "@/components/SayLine";
import { newsWords } from "@/lib/world/news-words";
import { useT } from "@/lib/locale";
import type { CodexDetail, CodexLink } from "@/lib/codex/codex";
import type { CodexKind } from "@/lib/codex/codex-logic";
import type { LoreLinkTarget } from "@/lib/dm/world-lore-logic";
import { LoreBody } from "@/app/workshop/lore/LoreFields";
import { ROMANCE_KEY, TIER_KEY, TIER_STYLES } from "./BondsPanel";
import { useSpanWords, type RenameDone } from "./codex-words";
import { CodexRenameDialog } from "./CodexRenameDialog";
import { CodexPaint } from "./CodexPaint";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { KitButton, LoadFailed, PanelError, PanelLoading } from "./PanelKit";

// One codex entry, opened from the list: a sheet from the bottom on a phone,
// a dialog at a desk. Everything in it is what this seat may know; the
// story's seats also read what only they know, under a lock, and act on the
// entry from its foot.

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="reveal space-y-1.5">
      <h3 className="section-head-title text-[11px] uppercase tracking-[0.12em] text-amber-300/90">{title}</h3>
      {children}
    </section>
  );
}

function LinkChips({ links, onOpen }: { links: CodexLink[]; onOpen: (link: CodexLink) => void }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {links.map((link) => (
        <li key={`${link.kind}:${link.id}`}>
          <button
            type="button"
            onClick={() => onOpen(link)}
            className="motion-press min-h-10 rounded-full border border-amber-500/30 bg-stone-950/40 px-3 text-xs text-amber-100 hover:border-amber-400/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40"
          >
            {link.name}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function CodexEntrySheet({
  campaignId,
  steersStory,
  picturesOn = false,
  open,
  onOpen,
  refreshKey,
  onChanged,
  onRenamed,
  onOpenWorld,
}: {
  campaignId: string;
  steersStory: boolean;
  // The story's seat, where the table has a World tab: opens this person's
  // or place's World page (its article, links, hidden truth and notes).
  onOpenWorld?: (ref: string) => void;
  picturesOn?: boolean;
  open: { kind: CodexKind; id: string } | null;
  onOpen: (next: { kind: CodexKind; id: string } | null) => void;
  refreshKey: string;
  onChanged: () => void;
  onRenamed: (rename: RenameDone) => void;
}) {
  const t = useT();
  const words = useSpanWords();
  const capabilities = useCapabilities();
  // An older host paints a person from the GM's article and their trade.
  const paintable = picturesOn && steersStory && hostOffers(capabilities, "codexPictures");
  const [entry, setEntry] = useState<CodexDetail | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState("");
  const [actionError, setActionError] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [openLore, setOpenLore] = useState<string | null>(null);
  const kind = open?.kind;
  const id = open?.id;

  useEffect(() => {
    if (!kind || !id) {
      return;
    }
    let cancelled = false;
    readLoad<{ entry?: CodexDetail }>(t, fetch(`/api/campaigns/${campaignId}/codex/${kind}/${id}`), t("This entry")).then((outcome) => {
      if (cancelled) return;
      setError(outcome.error ?? "");
      setEntry(outcome.payload?.entry ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [campaignId, kind, id, reload, refreshKey, t]);

  const shown = entry && entry.id === id && entry.kind === kind ? entry : null;

  async function mark(patch: { pinned?: boolean; hidden?: boolean; shown?: true }) {
    if (!shown) return;
    setBusy(patch.pinned !== undefined ? "pin" : "hide");
    setActionError("");
    const sent = await readWrite(
      t,
      fetch(`/api/campaigns/${campaignId}/codex/${shown.kind}/${shown.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      }),
      t("That did not go through."),
    );
    setBusy("");
    if (sent.error !== null) {
      setActionError(sent.error);
      return;
    }
    setReload((current) => current + 1);
    onChanged();
  }

  async function undoLast() {
    const last = shown?.gm?.lastRename;
    if (!last) return;
    setBusy("undo");
    setActionError("");
    const sent = await readWrite(t, fetch(`/api/campaigns/${campaignId}/codex/rename/${last.id}`, { method: "DELETE" }), t("The rename could not be undone."));
    setBusy("");
    if (sent.error !== null) {
      setActionError(sent.error);
      return;
    }
    setReload((current) => current + 1);
    onChanged();
  }

  const openLink = (link: CodexLink) => {
    setOpenLore(null);
    onOpen({ kind: link.kind, id: link.id });
  };
  // A [[link]] in the lore opens the person or place of that name here.
  const targets: LoreLinkTarget[] = shown
    ? [...shown.places, ...shown.people, ...(shown.partOf ? [shown.partOf] : [])].map((link) => ({ kind: link.kind === "person" ? "npc" : "place", id: link.id, name: link.name }))
    : [];
  const followLore = (target: LoreLinkTarget) => openLink({ kind: target.kind === "npc" ? "person" : "place", id: target.id, name: target.name });

  const seen = shown?.seen ?? null;
  const placeOf = (placeId: string | null) => (placeId ? shown?.places.find((place) => place.id === placeId)?.name : undefined) ?? "";

  return (
    <Sheet open={Boolean(open)} onOpenChange={(next) => (next ? null : onOpen(null))} title={shown?.name ?? t("Codex entry")}>
      <div className="space-y-3 overflow-y-auto pb-2">
        {error ? (
          <LoadFailed error={error} onRetry={() => setReload((current) => current + 1)} />
        ) : !shown ? (
          <PanelLoading label={t("Opening the entry...")} rows={2} />
        ) : (
          <div key={`${shown.kind}:${shown.id}`} className="motion-tab space-y-3">
            <div className="reveal flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={shown.picture}
                alt={shown.kind === "person" ? t("Portrait of {name}", { name: shown.name }) : t("Picture of {name}", { name: shown.name })}
                className={cn("shrink-0 border border-amber-500/30 object-cover", shown.kind === "person" ? "size-20 rounded-full" : "h-20 w-32 rounded-lg")}
              />
              <div className="min-w-0 space-y-1">
                <SayLine say={shown.say} />
                <p className="text-xs text-stone-400">
                  {shown.kind === "person" ? t("Person") : t("Place")}
                  {shown.subtitle ? ` · ${shown.kind === "place" ? t("Part of {place}", { place: shown.subtitle }) : shown.subtitle}` : ""}
                </p>
                <div className="flex flex-wrap gap-1">
                  {shown.pinned ? <Badge icon={<Pin className="size-3" aria-hidden="true" />}>{t("Pinned")}</Badge> : null}
                  {shown.hidden ? <Badge icon={<EyeOff className="size-3" aria-hidden="true" />}>{t("Hidden from players")}</Badge> : null}
                  {shown.unknown ? <Badge>{shown.kind === "person" ? t("Not met yet") : t("Not reached yet")}</Badge> : null}
                </div>
              </div>
            </div>

            {seen ? (
              <Section title={t("Seen")}>
                <ul className="space-y-0.5 text-xs leading-5 text-stone-300">
                  {seen.first.number !== null ? (
                    <li>
                      {placeOf(seen.first.placeId)
                        ? t("First seen: {when}, {place}", { when: words.span(shown.unit, seen.first.number), place: placeOf(seen.first.placeId) })
                        : t("First seen: {when}", { when: words.span(shown.unit, seen.first.number) })}
                    </li>
                  ) : null}
                  {seen.last.number !== null ? (
                    <li>
                      {shown.lastPlace
                        ? t("Last seen: {when}, {place}", { when: words.span(shown.unit, seen.last.number), place: shown.lastPlace })
                        : t("Last seen: {when}", { when: words.span(shown.unit, seen.last.number) })}
                    </li>
                  ) : null}
                  {seen.count ? (
                    <li className="text-stone-400">
                      {t("Turned up in {spans}: {list}", {
                        spans: words.spans(shown.unit, seen.count),
                        list: seen.numbers.join(", "),
                      })}
                    </li>
                  ) : null}
                </ul>
              </Section>
            ) : null}

            {/* The living world's "Lately" line (another branch) lands here. */}
            {shown.lately ? (
              <Section title={t("Lately")}>
                <p className="text-xs leading-5 text-stone-300">{shown.lately}</p>
              </Section>
            ) : null}

            <Section title={steersStory ? t("What is known") : t("What the party knows")}>
              {shown.facts.length ? (
                <ul className="stagger space-y-1">
                  {shown.facts.map((fact) => (
                    <li key={fact.id} className="flex items-start gap-1.5 text-xs leading-5 text-stone-300">
                      {fact.secret ? <Lock className="mt-1 size-3 shrink-0 text-amber-400" aria-label={t("Secret: only you know this")} /> : <span className="mt-2 size-1 shrink-0 rounded-full bg-amber-400/70" aria-hidden="true" />}
                      <span>{newsWords(t, fact.text)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-stone-500">{t("Nothing written down yet. What the story records about them shows here.")}</p>
              )}
            </Section>

            {shown.bonds.length ? (
              <Section title={t("Bonds")}>
                <ul className="flex flex-wrap gap-1.5">
                  {shown.bonds.map((bond) => (
                    <li key={bond.characterName} className={cn("rounded-full border px-2 py-1 text-[11px]", TIER_STYLES[bond.tier])}>
                      {t("{name}: {tier}", { name: bond.characterName, tier: t(TIER_KEY[bond.tier]) })}
                      {bond.romance !== "none" ? ` · ${t(ROMANCE_KEY[bond.romance])}` : ""}
                      {bond.status !== "active" ? ` · ${bond.status === "parted" ? t("parted") : t("ended")}` : ""}
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            {shown.partOf ? (
              <Section title={t("Part of")}>
                <LinkChips links={[shown.partOf]} onOpen={openLink} />
              </Section>
            ) : null}
            {shown.places.length ? (
              <Section title={shown.kind === "person" ? t("Seen at") : t("Places within it")}>
                <LinkChips links={shown.places} onOpen={openLink} />
              </Section>
            ) : null}
            {shown.people.length ? (
              <Section title={t("Met here")}>
                <LinkChips links={shown.people} onOpen={openLink} />
              </Section>
            ) : null}

            {shown.lore.length ? (
              <Section title={t("In the lore")}>
                <ul className="space-y-1.5">
                  {shown.lore.map((lore) => (
                    <li key={lore.id} className="panel rounded-lg p-2">
                      <button
                        type="button"
                        aria-expanded={openLore === lore.id}
                        onClick={() => setOpenLore((current) => (current === lore.id ? null : lore.id))}
                        className="pk-tap flex min-h-10 w-full items-center gap-1.5 text-left text-sm text-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40"
                      >
                        {openLore === lore.id ? <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" /> : <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />}
                        {lore.title}
                      </button>
                      {openLore === lore.id ? (
                        <div className="reveal mt-1.5">
                          <LoreBody entry={lore} targets={targets} onLink={followLore} dmView={steersStory} />
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            {shown.gm ? (
              <Section title={t("Only you see this")}>
                <dl className="space-y-0.5 text-xs leading-5 text-stone-300">
                  {shown.aliases?.length ? <Row term={t("Also known as")}>{shown.aliases.join(", ")}</Row> : null}
                  {shown.gm.trait ? <Row term={t("Notes")}>{shown.gm.trait}</Row> : null}
                  {shown.gm.whereabouts ? <Row term={t("Whereabouts")}>{shown.gm.whereabouts}</Row> : null}
                </dl>
                {shown.gm.lastRename ? (
                  <p className="flex flex-wrap items-center gap-2 text-xs text-stone-400">
                    {t("Renamed from {from} ({count} changes).", { from: shown.gm.lastRename.from, count: shown.gm.lastRename.total })}
                    <KitButton onClick={() => void undoLast()} disabled={busy !== ""} busy={busy === "undo"}>
                      {busy === "undo" ? null : <Undo2 className="size-3.5" aria-hidden="true" />} {t("Undo the rename")}
                    </KitButton>
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <KitButton className="min-h-10" onClick={() => void mark({ pinned: !shown.pinned })} disabled={busy !== ""} busy={busy === "pin"} title={t("Pinned entries lead everyone's codex")}>
                    {busy === "pin" ? null : shown.pinned ? <PinOff className="size-3.5" aria-hidden="true" /> : <Pin className="size-3.5" aria-hidden="true" />}
                    {shown.pinned ? t("Unpin") : t("Pin to the top")}
                  </KitButton>
                  {shown.hidden || shown.unknown ? (
                    <KitButton
                      className="min-h-10"
                      onClick={() => void mark(shown.hidden ? { hidden: false } : { shown: true })}
                      disabled={busy !== ""}
                      busy={busy === "hide"}
                      title={
                        shown.hidden
                          ? t("Put this entry back in the players' codex")
                          : shown.kind === "person"
                            ? t("The table learns their name, as if the story had said it")
                            : t("Show this place in the players' codex before the party reaches it")
                      }
                    >
                      {busy === "hide" ? null : <Eye className="size-3.5" aria-hidden="true" />} {t("Show to players")}
                    </KitButton>
                  ) : (
                    <KitButton className="min-h-10" onClick={() => void mark({ hidden: true })} disabled={busy !== ""} busy={busy === "hide"} title={t("Keep a passer-by out of the players' codex")}>
                      {busy === "hide" ? null : <EyeOff className="size-3.5" aria-hidden="true" />} {t("Hide from players")}
                    </KitButton>
                  )}
                  <KitButton className="min-h-10" onClick={() => setRenaming(true)} disabled={busy !== ""}>
                    <Pencil className="size-3.5" aria-hidden="true" /> {t("Rename everywhere")}
                  </KitButton>
                  {onOpenWorld ? (
                    <KitButton
                      className="min-h-10"
                      onClick={() => onOpenWorld(`${shown.kind === "person" ? "npc" : "location"}:${shown.id}`)}
                      disabled={busy !== ""}
                      title={t("Open their page in the World tab: the article, links, hidden truth and your notes")}
                      data-testid="codex-open-world"
                    >
                      <Orbit className="size-3.5" aria-hidden="true" /> {t("Open in World")}
                    </KitButton>
                  ) : null}
                </div>
                {actionError ? <PanelError>{actionError}</PanelError> : null}
                {paintable && !shown.gm.ownPicture ? (
                  <CodexPaint
                    campaignId={campaignId}
                    entry={{ kind: shown.kind, id: shown.id, name: shown.name }}
                    onPictureChanged={() => {
                      setReload((current) => current + 1);
                      onChanged();
                    }}
                  />
                ) : null}
              </Section>
            ) : null}
          </div>
        )}
      </div>
      {renaming && shown ? (
        <CodexRenameDialog
          campaignId={campaignId}
          kind={shown.kind}
          id={shown.id}
          name={shown.name}
          onClose={() => setRenaming(false)}
          onDone={(rename) => {
            setRenaming(false);
            onOpen(null);
            onRenamed(rename);
          }}
        />
      ) : null}
    </Sheet>
  );
}

function Badge({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-stone-700 px-1.5 py-0.5 text-[10px] text-stone-300">
      {icon}
      {children}
    </span>
  );
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex gap-1.5">
      <dt className="shrink-0 text-stone-500">{term}:</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}
