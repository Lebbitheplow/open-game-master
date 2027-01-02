"use client";

import { BookOpenText, Check, Eye, EyeOff, Lock, Megaphone, Pencil, Plus, Trash2, UserRound, Users, X } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { newId, type Secret } from "@/lib/worldforge/model";
import type { WorldEntity } from "@/lib/db/world-forge";
import type { WorldApi, WorldState } from "./useWorld";
import { EntityAvatar, EntityPicker, typeOf } from "./world-ui";
import { SecretClues, useSecretClues } from "./SecretClues";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { secretReach, secretToldTo } from "@/lib/worldforge/secret-reach";

// Secrets, after WorldForge's knowledge tracker, turned to the table: what
// the secret is, whom it is about, who in the world keeps it, and whether
// the party has learned it. The AI DM is told the ones the party has not,
// with their keepers, so a keeper can let one slip; marking it learned takes
// it out of that list.
//
// At a table (the World tab, audit WF-10) a secret can also be told on
// purpose: "Reveal to the party" turns words the story authority writes
// into a lore entry every player reads, marks the secret learned, and keeps
// the record of when and where (world/secrets/[secretId]/reveal). The
// secret's own notes and keepers stay here.
//
// It can also be told to some of the party's characters only: the same
// form, with the characters picked. Whoever plays them reads the entry, the
// party as a whole still does not know, and the card then offers the rest:
// one more character, or everybody, which opens that same entry to the
// table. Who was told is read through src/lib/worldforge/secret-reach.ts.
//
// A secret is also what the Secrets and clues panel calls a revelation: its
// clues are written under it here (SecretClues.tsx) and "the party knows"
// is the same answer in both places.

// One of the party's own characters, whom a secret can be told to.
export type SecretHero = { id: string; name: string };

const blank = (): Secret => ({ id: "", title: "", subject: "", notes: "", knownBy: [], partyKnows: false });

export function SecretsView({
  campaignId,
  api,
  world,
  onOpen,
  atTable = false,
  canShowHandouts = false,
  heroes = [],
}: {
  campaignId: string;
  api: WorldApi;
  world: WorldState;
  onOpen: (ref: string) => void;
  // The campaign's World tab, where a secret can be revealed to the party.
  atTable?: boolean;
  // The DM seat, who may also put the revealed entry on every screen.
  canShowHandouts?: boolean;
  // The party's own characters, at a table.
  heroes?: SecretHero[];
}) {
  const { doc, entities } = world;
  const t = useT();
  const [editing, setEditing] = useState<Secret | null>(null);
  const [revealing, setRevealing] = useState<string | null>(null);
  const [told, setTold] = useState("");
  const byRef = useMemo(() => new Map(entities.map((entity) => [entity.ref, entity])), [entities]);
  // The clues that lead to each secret, on a host that keeps clues.
  const capabilities = useCapabilities();
  const clues = useSecretClues(campaignId, hostOffers(capabilities, "storyPrep"));
  // An older host would tell the whole party, so unlike other controls the
  // picker is not offered while the host has yet to say it can.
  const tellsSome = capabilities !== null && hostOffers(capabilities, "secretToldTo");
  const open = doc.secrets.filter((secret) => secretReach(secret) !== "party");
  const learned = doc.secrets.filter((secret) => secretReach(secret) === "party");
  const heroName = (id: string) => heroes.find((hero) => hero.id === id)?.name ?? "";

  async function save(secret: Secret) {
    const id = secret.id || newId("sec");
    await api.patch({ secrets: [...doc.secrets.filter((entry) => entry.id !== id), { ...secret, id }] });
    setEditing(null);
  }

  const person = (ref: string) => {
    const entity = byRef.get(ref);
    return entity ? (
      <button key={ref} type="button" onClick={() => onOpen(ref)} className="pk-chip motion-press text-[11px] pointer-coarse:min-h-10">
        <EntityAvatar entity={entity} type={typeOf(doc, entity)} size="size-4" /> {entity.name}
      </button>
    ) : null;
  };

  const card = (secret: Secret) =>
    editing?.id === secret.id ? (
      <li key={secret.id}>
        <SecretForm secret={editing} world={world} onSave={save} onCancel={() => setEditing(null)} />
      </li>
    ) : (
      <li key={`${secret.id}-${secret.partyKnows}`} className={cn("panel wf-flip rounded-lg p-3", secret.partyKnows && "opacity-75")}>
        <div className="flex flex-wrap items-start gap-2">
          <Lock className={cn("mt-0.5 size-4 shrink-0", secret.partyKnows ? "text-stone-500" : "text-red-400")} />
          {/* A floor under the title's width: in a narrow column (the
              table's World tab) the buttons go to the next line instead of
              squeezing it to a word a line. */}
          <div className="min-w-0 flex-1 basis-[12rem]">
            <p className="text-sm text-stone-100">{secret.title}</p>
            {secret.subject && byRef.get(secret.subject) ? <p className="text-[11px] text-stone-500">{t("About {name}", { name: byRef.get(secret.subject)!.name })}</p> : null}
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={secret.partyKnows}
            onClick={() => save({ ...secret, partyKnows: !secret.partyKnows })}
            className={cn(ui.btnSmall, "px-2 py-1 text-xs pointer-coarse:min-h-10 pointer-coarse:min-w-10", secret.partyKnows && "border-emerald-600/50 text-emerald-200")}
            title={secret.partyKnows ? t("The party has learned it") : t("The party does not know it yet")}
          >
            {secret.partyKnows ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
            {secret.partyKnows ? t("The party knows") : t("The party does not know")}
          </button>
          {atTable && !secret.revealedAs ? (
            <KitButton tone="small" onClick={() => { setTold(""); setRevealing(revealing === secret.id ? null : secret.id); }} aria-expanded={revealing === secret.id} data-testid="secret-reveal" title={t("Tell the party: write what they learn, and it goes into the lore every player reads")}>
              <Megaphone className="size-3.5" /> {t("Reveal to the party")}
            </KitButton>
          ) : null}
          {/* The only doors to changing or removing a secret, so on show
              for a mouse too, not faded in on hover (issue 1365). */}
          <KitButton tone="icon" always aria-label={t("Edit {name}", { name: secret.title })} title={t("Edit {name}", { name: secret.title })} onClick={() => setEditing(secret)} data-testid="secret-edit">
            <Pencil className="size-3.5" />
          </KitButton>
          <KitButton tone="iconDanger" always aria-label={t("Delete {name}", { name: secret.title })} title={t("Delete {name}", { name: secret.title })} onClick={() => api.patch({ secrets: doc.secrets.filter((entry) => entry.id !== secret.id) })} data-testid="secret-delete">
            <Trash2 className="size-3.5" />
          </KitButton>
        </div>
        {secret.notes ? <p className="mt-1.5 whitespace-pre-wrap text-sm text-stone-300">{secret.notes}</p> : null}
        {secret.knownBy.length ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            <span className="text-[11px] text-stone-500">{t("Kept by")}</span>
            {secret.knownBy.map(person)}
          </div>
        ) : null}
        {secret.revealedAt ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] text-emerald-300/90" data-testid="secret-revealed">
            <span>
              {secretReach(secret) === "some"
                ? t("Told to {names} only, {date}", { names: secretToldTo(secret).map(heroName).filter(Boolean).join(", ") || t("a character who has left"), date: new Date(secret.revealedAt).toLocaleDateString() })
                : t("Told to the party {date}", { date: new Date(secret.revealedAt).toLocaleDateString() })}
            </span>
            {secret.revealedAs && byRef.get(secret.revealedAs) ? (
              <button type="button" onClick={() => onOpen(secret.revealedAs!)} className="pk-chip motion-press text-[11px] pointer-coarse:min-h-10" title={t("The lore entry the players read")}>
                <BookOpenText className="size-3" /> {byRef.get(secret.revealedAs)!.name}
              </button>
            ) : (
              <span className="text-stone-500">{t("(its lore entry is gone)")}</span>
            )}
          </div>
        ) : null}
        {atTable && secretReach(secret) === "some" && secret.revealedAs?.startsWith("lore:") && byRef.get(secret.revealedAs) ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1" data-testid="secret-tell-more">
            <KitButton
              tone="small"
              busy={api.saving}
              disabled={api.saving}
              data-testid="secret-tell-rest"
              title={t("The same lore entry opens to every player, and the secret is the party's")}
              onClick={async () => {
                const entry = await api.tell(secret.id, "party");
                if (entry) setTold(t("The party can read \"{title}\" in their lore now{onScreens}.", { title: entry.title, onScreens: "" }));
              }}
            >
              <Users className="size-3.5" /> {t("Tell the rest of the party")}
            </KitButton>
            {heroes
              .filter((hero) => !secretToldTo(secret).includes(hero.id))
              .map((hero) => (
                <button
                  key={hero.id}
                  type="button"
                  disabled={api.saving}
                  className="pk-chip motion-press text-[11px] pointer-coarse:min-h-10"
                  data-testid="secret-tell-one"
                  title={t("Tell {name} too", { name: hero.name })}
                  onClick={async () => {
                    const entry = await api.tell(secret.id, [hero.id]);
                    if (entry) setTold(t("Only {names} can read \"{title}\" in their lore now.", { names: [...secretToldTo(secret).map(heroName).filter(Boolean), hero.name].join(", "), title: entry.title }));
                  }}
                >
                  <Plus className="size-3" /> {hero.name}
                </button>
              ))}
          </div>
        ) : null}
        {revealing === secret.id ? (
          <RevealForm
            secret={secret}
            canShowHandouts={canShowHandouts}
            // What the party knows already is told to nobody in private.
            heroes={tellsSome && !secret.partyKnows ? heroes : []}
            busy={api.saving}
            onCancel={() => setRevealing(null)}
            onReveal={async (words) => {
              const entry = await api.reveal(secret.id, words);
              if (!entry) return;
              setRevealing(null);
              setTold(
                words.characters.length
                  ? t("Only {names} can read \"{title}\" in their lore now.", { names: words.characters.map(heroName).filter(Boolean).join(", "), title: entry.title })
                  : t("The party can read \"{title}\" in their lore now{onScreens}.", { title: entry.title, onScreens: words.show ? t(", and it is on every screen") : "" }),
              );
            }}
          />
        ) : null}
        {clues.data ? <SecretClues campaignId={campaignId} secretId={secret.id} data={clues.data} atTable={atTable} onChanged={clues.reload} /> : null}
      </li>
    );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 basis-[14rem] text-sm text-stone-400">
          {t("{count} secrets the party does not know, {learned} learned. The AI GM is told the ones not yet learned, and who keeps each.", { count: open.length, learned: learned.length })}
          {clues.data ? ` ${t("Give a secret clues here; the Secrets and clues panel lists the same ones.")}` : ""}
        </p>
        <KitButton tone="primary" onClick={() => setEditing(blank())} data-tour="world-new-secret">
          <Plus className="size-3.5" /> {t("New secret")}
        </KitButton>
      </div>
      {told ? (
        <p className="motion-pop rounded-lg border border-emerald-700/40 bg-emerald-900/15 px-3 py-2 text-xs text-stone-200" role="status" data-testid="secret-told">
          {told}
        </p>
      ) : null}
      {editing && !editing.id ? <SecretForm secret={editing} world={world} onSave={save} onCancel={() => setEditing(null)} /> : null}
      <ul className="flex flex-col gap-2">{open.map(card)}</ul>
      {learned.length ? (
        <>
          <h3 className="eyebrow mt-2 text-[10px] text-stone-500">{t("Learned by the party")}</h3>
          <ul className="flex flex-col gap-2">{learned.map(card)}</ul>
        </>
      ) : null}
      {doc.secrets.length === 0 && !editing ? <p className="text-sm text-stone-500">{t("No secrets yet. Every world has some.")}</p> : null}
    </div>
  );
}

function SecretForm({ secret, world, onSave, onCancel }: { secret: Secret; world: WorldState; onSave: (secret: Secret) => void; onCancel: () => void }) {
  const t = useT();
  const { doc, entities } = world;
  const [draft, setDraft] = useState(secret);
  const [picking, setPicking] = useState<"subject" | "keepers" | null>(null);
  const subject = entities.find((entity) => entity.ref === draft.subject);
  const chip = (entity: WorldEntity, onRemove: () => void) => (
    <button key={entity.ref} type="button" onClick={onRemove} className="pk-chip motion-pop text-[11px] pointer-coarse:min-h-10" aria-label={t("Take {name} off", { name: entity.name })}>
      <EntityAvatar entity={entity} type={typeOf(doc, entity)} size="size-4" /> {entity.name} <X className="size-3" />
    </button>
  );
  return (
    <form className="panel motion-pop flex flex-col gap-2 rounded-lg p-3" onSubmit={(event) => { event.preventDefault(); if (draft.title.trim()) onSave(draft); }}>
      {/* eslint-disable-next-line jsx-a11y/no-autofocus -- the form opens because the author just asked to add or edit a secret */}
      <input className={cn(ui.input, "pk-tap")} placeholder={t("The warden sold the codes")} aria-label={t("The secret")} maxLength={120} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} autoFocus />
      <textarea className={cn(ui.input, "min-h-16")} placeholder={t("What it means, and how it might come out")} aria-label={t("More about it")} maxLength={4_000} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} />
      <div className="flex flex-wrap items-center gap-1">
        <span className="eyebrow w-16 text-[10px] text-stone-500">{t("About", { context: "workshop.world.secrets.aboutLabel" })}</span>
        {subject ? chip(subject, () => setDraft({ ...draft, subject: "" })) : null}
        <KitButton tone="link" onClick={() => setPicking(picking === "subject" ? null : "subject")}>{subject ? t("Change", { context: "workshop.world.atlasCard.change" }) : t("Pick an entry")}</KitButton>
      </div>
      {picking === "subject" ? <EntityPicker doc={doc} entities={entities} chosen={[draft.subject]} label={t("whom it is about")} onPick={(entity) => { setDraft({ ...draft, subject: entity.ref }); setPicking(null); }} /> : null}
      <div className="flex flex-wrap items-center gap-1">
        <span className="eyebrow w-16 text-[10px] text-stone-500">{t("Kept by")}</span>
        {draft.knownBy.map((ref) => {
          const entity = entities.find((entry) => entry.ref === ref);
          return entity ? chip(entity, () => setDraft({ ...draft, knownBy: draft.knownBy.filter((entry) => entry !== ref) })) : null;
        })}
        <KitButton tone="link" onClick={() => setPicking(picking === "keepers" ? null : "keepers")}><Plus className="size-3.5" /> {t("Add")}</KitButton>
      </div>
      {picking === "keepers" ? (
        <EntityPicker doc={doc} entities={entities} chosen={draft.knownBy} label={t("who keeps it")} onPick={(entity) => setDraft({ ...draft, knownBy: draft.knownBy.includes(entity.ref) ? draft.knownBy.filter((entry) => entry !== entity.ref) : [...draft.knownBy, entity.ref] })} />
      ) : null}
      <div className="flex justify-end gap-1.5">
        <KitButton tone="small" onClick={onCancel}><X className="size-3.5" /> {t("Cancel")}</KitButton>
        <KitButton tone="primary" type="submit" disabled={!draft.title.trim()}><Check className="size-3.5" /> {t("Save secret")}</KitButton>
      </div>
    </form>
  );
}

// A chip of the "Who learns it" row that is picked: a tick and a lit face, so
// the choice reads without leaning on the border's colour alone.
const PICKED = "border-amber-400 bg-amber-500/25 text-amber-50";

// What the party is told: the players' own words for it, which can differ
// from the notes kept here (those may say how it is meant to come out).
// Nothing is sent until Reveal is pressed.
function RevealForm({
  secret,
  canShowHandouts,
  heroes,
  busy,
  onCancel,
  onReveal,
}: {
  secret: Secret;
  canShowHandouts: boolean;
  heroes: SecretHero[];
  busy: boolean;
  onCancel: () => void;
  // `characters`: the ones told, or none for the whole party.
  onReveal: (words: { title: string; body: string; show: boolean; characters: string[] }) => void;
}) {
  const t = useT();
  const [title, setTitle] = useState(secret.title);
  const [body, setBody] = useState(secret.notes || secret.title);
  const [show, setShow] = useState(false);
  const [only, setOnly] = useState<string[]>([]);
  const ready = Boolean(title.trim() && body.trim());
  const names = heroes.filter((hero) => only.includes(hero.id)).map((hero) => hero.name).join(", ");
  return (
    <form
      className="motion-pop mt-2 flex flex-col gap-2 rounded-lg border border-amber-600/40 bg-amber-950/20 p-2.5"
      data-testid="secret-reveal-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !busy) onReveal({ title: title.trim(), body: body.trim(), show: show && !only.length, characters: only });
      }}
    >
      {heroes.length ? (
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t("Who learns it")} data-testid="secret-reveal-who">
          <span className="text-[11px] text-stone-400">{t("Who learns it")}</span>
          <button type="button" aria-pressed={!only.length} onClick={() => setOnly([])} className={cn("pk-chip motion-press min-h-10 px-3 text-xs", !only.length ? PICKED : "text-stone-400")}>
            {!only.length ? <Check className="size-3" /> : <Users className="size-3" />} {t("The whole party")}
          </button>
          {heroes.map((hero) => {
            const on = only.includes(hero.id);
            return (
              <button key={hero.id} type="button" aria-pressed={on} onClick={() => setOnly(on ? only.filter((id) => id !== hero.id) : [...only, hero.id])} className={cn("pk-chip motion-press min-h-10 px-3 text-xs", on ? PICKED : "text-stone-400")}>
                {on ? <Check className="size-3" /> : <UserRound className="size-3" />} {hero.name}
              </button>
            );
          })}
        </div>
      ) : null}
      <p className="text-xs text-amber-100/90">
        {only.length
          ? t("Only whoever plays {names} will read this in their lore, and the GM keeps it out of what the whole table reads. You can tell the rest later.", { names })
          : t("Every player will read this in their lore. Write it as they learn it; the notes above stay yours.")}
      </p>
      {/* eslint-disable-next-line jsx-a11y/no-autofocus -- the form opens because the author just asked to reveal this secret */}
      <input className={cn(ui.input, "pk-tap")} aria-label={t("What the party learns, as a title")} maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} autoFocus />
      <textarea className={cn(ui.input, "min-h-20")} aria-label={t("What the party reads")} maxLength={4_000} value={body} onChange={(event) => setBody(event.target.value)} />
      {/* A handout is for every screen; a secret for some is read in their lore. */}
      {canShowHandouts && !only.length ? (
        <label className="flex items-center gap-2 text-xs text-stone-300 pointer-coarse:min-h-10">
          <input type="checkbox" checked={show} onChange={(event) => setShow(event.target.checked)} />
          {t("Show it on every screen now, as a handout")}
        </label>
      ) : null}
      <div className="flex justify-end gap-1.5">
        <KitButton tone="small" onClick={onCancel}>
          <X className="size-3.5" /> {t("Cancel")}
        </KitButton>
        <KitButton tone="primary" type="submit" busy={busy} disabled={!ready || busy} data-testid="secret-reveal-confirm">
          <Megaphone className="size-3.5" /> {only.length ? t("Tell {names}", { names }) : t("Reveal to the party")}
        </KitButton>
      </div>
    </form>
  );
}
