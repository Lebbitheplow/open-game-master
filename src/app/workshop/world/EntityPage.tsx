"use client";

import { ArrowLeft, Brush, Contact, ExternalLink, Eye, EyeOff, Globe2, Lock, Pencil, Plus, ScrollText, Theater, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { normalizeReach, reachLabel } from "@/lib/dm/faction-logic";
import { cn } from "@/lib/cn";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { DEED_WORDS } from "@/lib/dm/faction-ranks-logic";
import type { DeedKind } from "@/lib/dm/companion-values-logic";
import { RULE_FIELD_ID, SHELF_LABELS, isLoreDeity, type WorldLink } from "@/lib/worldforge/model";
import { mentionSegments } from "@/lib/worldforge/text";
import { accountOf, olderText } from "@/lib/worldforge/account";
import { absoluteYear, fieldLines, formatLifespan, formatYear, lifespan, lifespanIssue, sortEvents } from "@/lib/worldforge/time";
import { folderPath } from "@/lib/worldforge/tree";
import { entryLinks } from "@/lib/worldforge/web";
import type { WorldEntity } from "@/lib/db/world-forge";
import type { WorldApi, WorldState } from "./useWorld";
import { ImportKept } from "./ImportKept";
import { GodFromLore } from "./GodFromLore";
import { EntityEditor } from "./EntityEditor";
import { BoundRecords } from "./BoundRecords";
import { PlaceBattleMaps, type OpenPrep } from "./PlaceBattleMaps";
import { PlayFields } from "./PlayFields";
import { UsualCompany } from "./UsualCompany";
import { PlaceStanding } from "./PlaceStanding";
import type { CodexAsk } from "./table-place";
import type { OpenSystem } from "./WorldForgePanel";
import { LinkEditor } from "./LinkEditor";
import { EntityAvatar, SHELF_SYSTEMS, TypeChip, typeOf } from "./world-ui";
import { PaintPanel, usePaintJobs } from "./PaintJobs";
import { useT } from "@/lib/locale";
import { SayLine } from "@/components/SayLine";
import { useWorkshopShare } from "@/app/workshop/coauthors/share-context";
import { useEditingHold } from "@/app/workshop/coauthors/useEditingHold";
import { EditingNotice, LastEdited } from "@/app/workshop/coauthors/EditingNotice";
import { readWrite } from "@/lib/load-state";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { linksWith } from "@/lib/worldforge/group-ties";
import { standingSaved } from "@/lib/world/standing-logic";
import { pastYears } from "@/lib/worldforge/formerly";
import { worldHandoutOf } from "@/lib/book/card-logic";
import { HandoutDialog } from "@/app/workshop/print/HandoutDialog";
import { ProvenanceLine } from "@/app/workshop/ProvenanceLine";
import { taggedProvenance } from "@/lib/provenance/provenance-logic";
import { PlaceRealmDialog } from "@/app/campaigns/[campaignId]/PlaceRealmDialog";
import { realmLabel } from "@/app/campaigns/[campaignId]/realmWords";
import { REALM_KINDS, type RealmKind } from "@/lib/realms/realm-logic";
import type { RealmEntry } from "@/lib/realms/realm-screen-logic";

// One entry, read: its picture and names, what the table plays with, its
// article with every other entry it names linked, its type's fields, its
// links both ways, the events it was part of and the secrets about it, and
// the hidden truth only the DM sees. Edit and the link editor open in place.

const TABLE_WORDS: Record<string, string> = {
  attitude: "Attitude",
  statBlock: "Fights as",
  role: "Role",
  home: "Lives at",
  faction: "Faction",
  visited: "Visited",
  here: "Party is here",
  connections: "Roads to",
  // The region map's "Part of", and the places filed under this one there.
  partOf: "Part of",
  parts: "Places within it",
  // Who rules the place (src/lib/world/ruler.ts), and where that is said
  // when it is not this place's own "ruled by" link: a bigger place it is
  // part of, or the kingdom painted under it on the region map.
  ruledBy: "Ruled by",
  ruledWithin: "Ruler named on",
  ruledOnMap: "Ruler named on the map for",
  // Where a Cast member is from, and whose subject they are (src/lib/world/
  // subject-logic.ts): worked out from who rules their homeland or, with
  // none named, the place they live in.
  homeland: "Homeland",
  subjectOf: "Subject of",
  subjectByHomeland: "As ruler of their homeland",
  subjectByHome: "As ruler of where they live",
  subjectSecret: "The world does not know whose subject",
  // How a group stands with the others and where it is outlawed (src/lib/
  // world/standing-logic.ts): what its ties say, and what the table works
  // out where nobody wrote one: a war, how their people feel, a ruler's
  // enmity.
  allies: "Allies",
  enemies: "Enemies",
  secretAllies: "Secret allies",
  secretEnemies: "Secret enemies",
  outlawedIn: "Outlawed in",
  outlawedUnder: "Outlawed wherever these rule",
  welcomeIn: "Welcome in",
  secretlyOutlawedIn: "Secretly outlawed in",
  secretlyWelcomeIn: "Secretly welcome in",
  power: "Power",
  goal: "Goal",
  // A god the characters can worship, and the ranks a faction or a god
  // keeps: both are edited in Factions.
  god: "A god",
  ranks: "Ranks",
  honours: "Holds dear",
  abhors: "Abhors",
  // A place the GM keeps off the players' map until they reach it.
  hidden: "Hidden until reached",
  // A faction or a god no player reads of yet, marked in Factions.
  unheard: "The party has not heard of it",
  category: "Lore shelf",
  visibility: "Read by",
  pinned: "Pinned: included in every GM turn",
};

// Facts whose label says it all: "A god", not "A god yes".
const LABEL_ALONE = new Set(["god", "hidden", "unheard", "subjectSecret"]);
// Said by another fact or by the link itself (its lock), so not listed.
const UNLISTED = new Set(["homelandSecret"]);

function tableValue(key: string, value: string | number | boolean, t: (k: string) => string): string {
  if (typeof value === "boolean") return value ? (LABEL_ALONE.has(key) ? " " : t("yes")) : "";
  if (key === "reach") return reachLabel(t, normalizeReach(value));
  if (key === "visibility") return value === "dm" ? t("the GM only") : t("the party");
  if (key === "honours" || key === "abhors") return String(value).split(", ").map((deed) => t(DEED_WORDS[deed as DeedKind] ?? deed)).join(", ");
  return String(value);
}

export function EntityPage({
  api,
  world,
  entity,
  onFocus,
  onBack,
  onOpenSystem,
  onOpenPrep,
  canWrite,
  canPaint,
  campaignId,
  canShowHandouts = false,
  atTable = false,
  livingKey = 0,
  onOpenCodex,
}: {
  campaignId: string;
  // The play table's World tab: a place also shows what has happened to it
  // there, and a person or place opens in the Codex.
  atTable?: boolean;
  livingKey?: number;
  onOpenCodex?: (ask: CodexAsk) => void;
  // At a table, for whoever may show handouts: the Handout also puts the
  // entry in front of the players, through the same show_handout the Lore
  // panel's Show this now calls. The server builds the players' words from
  // the entry itself, the way the Handout's preview does, so nothing the
  // page holds of the GM's crosses to them.
  canShowHandouts?: boolean;
  api: WorldApi;
  world: WorldState;
  entity: WorldEntity;
  onFocus: (ref: string) => void;
  onBack: () => void;
  // Absent at the play table (WikiView).
  onOpenSystem?: OpenSystem;
  // A place's battle map or encounter, opened in the workshop's tool or in a
  // sheet at the table (PlaceBattleMaps).
  onOpenPrep?: OpenPrep;
  canWrite: boolean;
  canPaint: boolean;
}) {
  const { doc, entities } = world;
  const t = useT();
  const [editing, setEditing] = useState(false);
  // In a shared workshop: one author edits an entry at a time
  // (useEditingHold.ts), and the page says who saved it last.
  const share = useWorkshopShare();
  const hold = useEditingHold("world", entity.ref, editing);
  const lastEdit = share?.shared ? world.edits?.[entity.ref] : undefined;
  const drafted = taggedProvenance(entity.tags);
  // Paint's jobs for this entry, kept on the server (PaintJobs.tsx): a
  // picture on its way, waiting for a decision or failed is still there
  // after a reload.
  const paint = usePaintJobs(campaignId, entity.ref, entity.portrait, api.refresh);
  const [linking, setLinking] = useState<WorldLink | "new" | null>(null);
  const [handout, setHandout] = useState(false);
  const [shown, setShown] = useState<{ ok: boolean; text: string } | null>(null);
  const showsWorldHandouts = hostOffers(useCapabilities(), "worldHandouts");
  // A place says which realm it lies in and offers to move it (issue 1536),
  // only where there is a second realm, and only on a host that says which
  // realm a place is in.
  const offersGod = hostOffers(useCapabilities(), "godFromLore");
  // A new tie between two groups ends the older one (the factions design,
  // step 3), on a host that reads them as ties.
  const endsOlderTie = hostOffers(useCapabilities(), "groupStandings");
  const offersPlaceMove = hostOffers(useCapabilities(), "placeRealmMove");
  const [movingRealm, setMovingRealm] = useState(false);
  const realms = useMemo<RealmEntry[]>(
    () => api.realms.map((realm) => ({ id: realm.id, name: realm.name, kind: (REALM_KINDS as readonly string[]).includes(realm.kind) ? (realm.kind as RealmKind) : "realm", parentId: realm.parentId ?? "" })),
    [api.realms],
  );
  const placeRealm = entity.shelf === "location" && offersPlaceMove && realms.length > 1 && typeof entity.realmId === "string" ? entity.realmId : null;
  async function showNow() {
    setShown(null);
    const sent = await readWrite(t,
      fetch(`/api/campaigns/${campaignId}/dm/invoke`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "show_handout", args: { world: entity.ref } }),
      }),
      t("That handout could not be shown."),
    );
    setShown(
      sent.error === null
        ? { ok: true, text: t("{name} is on every player's screen.", { name: entity.name }) }
        : { ok: false, text: sent.unanswered ? `${sent.error} ${t("The party may have it already; look at the table before showing it again.")}` : sent.error },
    );
  }
  const type = typeOf(doc, entity);
  const byRef = useMemo(() => new Map(entities.map((entry) => [entry.ref, entry])), [entities]);
  const named = useMemo(() => entities.map((entry) => ({ ref: entry.ref, name: entry.name, aliases: entry.aliases })), [entities]);
  const { rows: linkRows, told } = useMemo(() => entryLinks(entity.ref, doc.links, (ref) => byRef.has(ref)), [byRef, doc.links, entity.ref]);
  const events = sortEvents(doc.events.filter((event) => event.refs.includes(entity.ref)), doc.calendars);
  const secrets = doc.secrets.filter((secret) => secret.subject === entity.ref || secret.knownBy.includes(entity.ref));
  const span = lifespan(type, entity.entry, doc.calendars);
  const lifeLine = formatLifespan(type, entity.entry, doc.calendars);
  // One account, and each other text under its own name
  // (src/lib/worldforge/account.ts): a place's arrival text beside its
  // article, a lore entry's older article waiting for the author's choice.
  const article = accountOf(entity);
  const arrival = entity.shelf === "location" && entity.entry.article && entity.text ? entity.text : "";
  const older = olderText(entity);
  const folders = folderPath(doc.folders, entity.entry.folderId);
  const home = SHELF_SYSTEMS[entity.shelf];
  // Its type already says it is a god.
  const facts = Object.entries(entity.table).filter(([key, value]) => tableValue("", value, t) !== "" && !(key === "god" && type.god) && !UNLISTED.has(key));

  async function saveLinks(links: WorldLink[]) {
    await api.patch({ links });
    setLinking(null);
  }

  async function remove() {
    const ok = await appConfirm(t("{name} is {where}: deleting it here deletes it there too, with every link to it.", { name: entity.name, where: entity.shelf === "lore" ? t("a lore entry") : t("in {shelf}", { shelf: SHELF_LABELS[entity.shelf] }) }), {
      title: t("Remove the folder {name}?", { name: entity.name }),
      actionLabel: t("Delete"),
      tone: "danger",
    });
    if (ok && (await api.remove(entity.ref))) onBack();
  }

  if (editing) {
    return (
      <div className="flex flex-col gap-3">
      <EditingNotice state={hold.state} holder={hold.holder} onRead={hold.readOnly} onTake={() => void hold.takeOver()} />
      <fieldset disabled={hold.locked} className="contents">
      <EntityEditor
        campaignId={campaignId}
        doc={doc}
        entity={entity}
        saving={api.saving}
        error={api.error}
        onDraft={canWrite ? async (hint) => {
          const payload = await api.ai("draft", { ref: entity.ref, hint });
          return typeof payload?.text === "string" ? payload.text : null;
        } : null}
        onCancel={() => {
          api.clearError();
          setEditing(false);
        }}
        onSave={async (input, opened) => {
          const outcome = await api.update(entity.ref, input, opened);
          if (outcome && !("conflicts" in outcome)) setEditing(false);
          return outcome;
        }}
      />
      </fieldset>
      </div>
    );
  }

  // A tie that has ended, beside its other end: the years it held and its
  // note. The row's own words already say "formerly".
  const pastOf = (link: WorldLink) =>
    [
      pastYears(link.past, {
        span: (since, until) => t("{since} to {until}", { since, until }),
        since: (year) => t("from {year}", { year }),
        until: (year) => t("until {year}", { year }),
      }),
      link.past?.note ?? "",
    ].filter(Boolean).join("; ");
  const chip = (link: WorldLink, other: WorldEntity, reverse: boolean) => (
    <span key={`${link.id}-${reverse}`} className="motion-pop group inline-flex items-center gap-1 rounded-lg border border-stone-700/70 bg-stone-900/60 py-0.5 pl-0.5 pr-1.5 text-xs">
      <button type="button" onClick={() => onFocus(other.ref)} className="pk-tap inline-flex min-w-0 flex-wrap items-center gap-x-1.5 text-left text-stone-200 hover:text-amber-100 motion-press">
        <EntityAvatar entity={other} type={typeOf(doc, other)} size="size-5" />
        {other.name}
        {link.rank ? <span className="text-stone-500">({link.rank})</span> : null}
        {link.first ? <span className="text-stone-500" data-testid="world-link-first-mark">({t("first")})</span> : null}
        {pastOf(link) ? <span className="text-stone-500" data-testid="world-link-past-mark" title={link.past?.note}>({pastOf(link)})</span> : null}
      </button>
      {link.veracity === "hidden" ? <Lock className="size-3 text-red-400" aria-label={t("Hidden truth")} /> : null}
      {link.veracity === "believed" ? <Theater className="size-3 text-violet-300" aria-label={t("False belief")} /> : null}
      {atTable && link.partyKnows ? <Eye className="size-3 text-sky-300" aria-label={t("The party knows")} /> : null}
      {link.oneway ? <span className="text-[10px] text-stone-500" title={t("One way: how {name} sees it, not returned", { name: "" })}>{t("one way")}</span> : null}
      {!reverse ? (
        <>
          <button type="button" aria-label={t("Edit the link to {name}", { name: other.name })} onClick={() => setLinking(link)} className="pk-tap reveal-on-hover inline-flex items-center justify-center text-stone-500 hover:text-amber-200 motion-nudge">
            <Pencil className="size-3" />
          </button>
          <button type="button" aria-label={t("Remove the link to {name}", { name: other.name })} onClick={() => saveLinks(doc.links.filter((entry) => entry.id !== link.id))} className="pk-tap reveal-on-hover inline-flex items-center justify-center text-stone-500 hover:text-red-300 motion-nudge">
            <X className="size-3" />
          </button>
        </>
      ) : null}
    </span>
  );

  // This entry's link words, each with its own links and the mirrored ones
  // added from the other end (src/lib/worldforge/web.ts entryLinks). Those
  // are edited from the end that holds them, so their chips have no pencil.
  const ownRows = linkRows.map(({ label, links }) => (
    <div key={label} className="flex flex-wrap items-center gap-1.5">
      <span className="w-28 shrink-0 text-xs text-stone-500">{label}</span>
      {links.map(({ link, other, theirs }) => chip(link, byRef.get(other)!, theirs))}
    </div>
  ));
  // The other ends' links with no mirror read as sentences ending on this
  // entry: "Mira Fenn, mentor of Ivo Brannock".
  const toldRows = () => {
    const groups = new Map<string, WorldLink[]>();
    for (const link of told) groups.set(link.label, [...(groups.get(link.label) ?? []), link]);
    return [...groups.entries()].map(([label, group]) => (
      <div key={label} className="flex flex-wrap items-center gap-1.5">
        {group.map((link) => chip(link, byRef.get(link.from)!, true))}
        <span className="text-xs text-stone-500">{label} {entity.name}</span>
      </div>
    ));
  };

  return (
    <article className="flex flex-col gap-4 animate-fade-up" data-tour="world-entry">
      <header className="flex flex-wrap items-start gap-3">
        <button type="button" onClick={onBack} className="tap-reach @2xl:hidden" aria-label={t("Back to the list")}>
          <ArrowLeft className="size-5 text-stone-400" />
        </button>
        <span key={entity.portrait} className="motion-pop">
          <EntityAvatar entity={entity} type={type} size="size-12 @lg:size-16" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="gold-title font-display text-xl tracking-wide">{entity.name}</h3>
            <TypeChip type={type} />
            {entity.entry.canon !== "canon" ? <span className="rounded-md border border-stone-600 px-1.5 py-0.5 text-[10px] uppercase tracking-[0.12em] text-stone-400">{entity.entry.canon}</span> : null}
          </div>
          <SayLine say={entity.entry.say} />
          {entity.aliases.length ? <p className="text-xs text-stone-400">{t("Also called {list}", { list: entity.aliases.join(", ") })}</p> : null}
          {folders.length ? <p className="text-[11px] text-stone-500">{folders.map((folder) => folder.name).join(" / ")}</p> : null}
          {lifeLine ? <p className="text-xs text-stone-400">{lifeLine}</p> : null}
          {lastEdit ? <LastEdited name={lastEdit.username} at={lastEdit.at} /> : null}
          {/* A model's draft (the GM's own AI client, a session's proposals)
              says so in the line every entry's origin takes: a WorldForge
              entry keeps it as its ai-draft tag. */}
          {drafted ? <ProvenanceLine provenance={drafted} className="mt-1" /> : null}
        </div>
        <div className="flex basis-full flex-wrap gap-1.5 @lg:basis-auto">
          <KitButton tone="small" onClick={() => setEditing(true)} data-tour="world-edit">
            <Pencil className="size-3.5" /> {t("Edit")}
          </KitButton>
          {canPaint ? (
            <KitButton
              tone="small"
              busy={paint.running !== null || paint.busy === "paint"}
              disabled={paint.running !== null || paint.busy !== null}
              title={t("Paint a picture for this entry: a portrait, a vista, a sigil or an illustration by its type. It waits beside the current picture until you keep it.")}
              onClick={paint.start}
            >
              {paint.running || paint.busy === "paint" ? null : <Brush className="size-3.5" />} {paint.running?.state === "queued" ? t("Queued") : paint.running ? t("Painting") : t("Paint")}
            </KitButton>
          ) : null}
          {onOpenSystem ? (
            <KitButton tone="small" onClick={() => onOpenSystem(home.system, { id: entity.id, from: entity.ref })} title={t("Open {name}'s own tool", { name: entity.name })}>
              <ExternalLink className="size-3.5" /> {home.label}
            </KitButton>
          ) : null}
          {onOpenCodex && (entity.shelf === "npc" || entity.shelf === "location") ? (
            <KitButton
              tone="small"
              className="min-h-10 @2xl:min-h-0"
              onClick={() => onOpenCodex({ kind: entity.shelf === "npc" ? "person" : "place", id: entity.id })}
              title={t("Open {name} in the Codex: what the table has seen and knows of them", { name: entity.name })}
              data-testid="world-open-codex"
            >
              <Contact className="size-3.5" /> {t("Codex")}
            </KitButton>
          ) : null}
          <KitButton tone="small" onClick={() => setHandout(true)} title={t("Print or save what the players may read of {name}", { name: entity.name })} data-testid="world-handout">
            <ScrollText className="size-3.5" /> {t("Handout")}
          </KitButton>
          <KitButton tone="iconDanger" always aria-label={t("Delete {name}", { name: entity.name })} onClick={remove}>
            <Trash2 className="size-4" />
          </KitButton>
        </div>
      </header>

      {handout ? (
        <HandoutDialog
          open
          onOpenChange={setHandout}
          // Only what the players read: never the hidden truth, the notes,
          // the secrets or the links (card-logic.ts worldHandout).
          verdict={worldHandoutOf(doc, entity, type.name)}
          onShow={
            canShowHandouts && showsWorldHandouts
              ? () => {
                  setHandout(false);
                  void showNow();
                }
              : undefined
          }
        />
      ) : null}
      {shown ? (
        <p role={shown.ok ? "status" : "alert"} className={cn("motion-pop text-xs", shown.ok ? "text-emerald-300" : "text-amber-300")} data-testid="world-handout-shown">
          {shown.text}
        </p>
      ) : null}

      <PaintPanel entity={entity} paint={paint} canPaint={canPaint} />

      <ImportKept key={entity.ref} kept={entity.kept ?? []} onChoose={(key, choice) => api.settleKept(entity.ref, key, choice)} />

      {atTable && entity.shelf === "location" ? <PlaceStanding campaignId={campaignId} placeId={entity.id} names={[entity.name, ...entity.aliases]} refreshKey={livingKey} /> : null}

      {facts.length ? (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("At the table")}>
          {facts.map(([key, value]) => (
            <span key={key} className="pk-chip motion-pop text-[11px]">
              <span className="text-stone-500">{key === "reach" ? t("Reach", { context: "faction.reach" }) : t(TABLE_WORDS[key] ?? key)}</span> {tableValue(key, value, t)}
            </span>
          ))}
        </div>
      ) : null}

      {offersGod && isLoreDeity(type) ? (
        <GodFromLore
          key={entity.ref}
          campaignId={campaignId}
          entity={entity}
          onMade={(ref) => {
            api.refresh();
            onFocus(ref);
          }}
        />
      ) : null}
      {placeRealm !== null ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm" data-testid="world-place-realm">
          <span className="text-stone-500">{t("Realm", { context: "workshop.world.place.realm" })}</span>
          <span key={placeRealm} className="motion-pop text-stone-100" data-testid="world-place-realm-name">
            {realmLabel(t, realms.find((realm) => realm.id === placeRealm))}
          </span>
          <KitButton tone="small" onClick={() => setMovingRealm(true)} aria-label={t("Move {name} to another realm", { name: entity.name })} title={t("Put {name} on another realm's Region map, with everything inside it", { name: entity.name })}>
            <Globe2 className="size-3.5" /> {t("Move to another realm")}
          </KitButton>
        </div>
      ) : null}
      {placeRealm !== null && movingRealm ? (
        <PlaceRealmDialog
          campaignId={campaignId}
          place={{ id: entity.id, name: entity.name, realmId: placeRealm }}
          realms={realms}
          open
          // The workshop has no table stream: the entry is read again.
          onMoved={api.refresh}
          onOpenChange={(open) => {
            if (!open) setMovingRealm(false);
          }}
        />
      ) : null}

      {entity.tagline && !article.startsWith(entity.tagline.replace(/\.\.\.$/, "")) ? <p className="text-sm italic text-stone-300">{entity.tagline}</p> : null}
      {article ? (
        <p className="whitespace-pre-wrap text-sm leading-6 text-stone-200">
          {mentionSegments(article, named, entity.ref).map((segment, index) =>
            segment.ref ? (
              <button key={index} type="button" onClick={() => onFocus(segment.ref!)} className="text-amber-200 underline decoration-amber-500/40 underline-offset-2 hover:text-amber-100">
                {segment.text}
              </button>
            ) : (
              <span key={index}>{segment.text}</span>
            ),
          )}
        </p>
      ) : (
        <p className="text-sm text-stone-500">{t("Nothing written yet.")}</p>
      )}
      {arrival ? (
        <div className="flex flex-col gap-1" data-testid="world-arrival">
          <span className="eyebrow text-[10px] text-stone-500">{t("On arrival")}</span>
          <p className="whitespace-pre-wrap text-sm leading-6 text-stone-300">{arrival}</p>
        </div>
      ) : null}
      {older ? (
        <p className="text-xs text-amber-300" data-testid="world-older-text">
          {t("An older text from an import is kept beside this entry, because the two say different things. Players never see it. Open Edit to choose between them.")}
        </p>
      ) : null}
      <BoundRecords
        campaignId={campaignId}
        entity={entity}
        api={api}
        loreOnly={entity.shelf === "lore" && type.loreCategory === "magic" && !entity.bound.some((record) => record.kind === "item" && record.found)}
        onOpenSystem={onOpenSystem}
      />
      <UsualCompany campaignId={campaignId} entity={entity} api={api} />
      {entity.shelf === "location" && onOpenPrep ? <PlaceBattleMaps campaignId={campaignId} entity={entity} api={api} onOpenPrep={onOpenPrep} /> : null}

      {fieldLines(type, entity.entry, doc.calendars, true).length ? (
        <dl className="grid gap-x-4 gap-y-1 text-sm @lg:grid-cols-2">
          {fieldLines(type, entity.entry, doc.calendars, true).map(({ def, text }) => (
            <div key={def.id} className={cn("flex gap-2", def.authorOnly && "text-red-300")}>
              <dt className="text-stone-500">{def.name}</dt>
              <dd>{text}</dd>
              {def.authorOnly ? <EyeOff className="size-3.5 self-center" aria-label={t("Author only")} /> : null}
            </div>
          ))}
        </dl>
      ) : null}
      {entity.shelf === "location" && !entity.table.ruledBy && typeof entity.entry.fields[RULE_FIELD_ID] === "string" && type.fields.some((def) => def.id === RULE_FIELD_ID) ? (
        <p className="text-[11px] text-stone-500" data-testid="world-ruler-hint">
          {t("\"{field}\" is your own words. For the game to know who rules here, link this place to a faction with \"ruled by\".", { field: type.fields.find((def) => def.id === RULE_FIELD_ID)?.name ?? "" })}
        </p>
      ) : null}

      <section className="flex flex-col gap-1.5" aria-label={t("Links")}>
        <div className="flex items-center justify-between">
          <h4 className="eyebrow text-[10px] text-amber-400/80">{t("Links")}</h4>
          {linking === null ? (
            <KitButton tone="link" onClick={() => setLinking("new")} data-tour="world-add-link">
              <Plus className="size-3.5" /> {t("Add a link")}
            </KitButton>
          ) : null}
        </div>
        {linking !== null ? (
          <LinkEditor
            doc={doc}
            entities={entities}
            from={entity}
            link={linking === "new" ? null : linking}
            atTable={atTable}
            onCancel={() => setLinking(null)}
            onSave={(link) => saveLinks(endsOlderTie ? standingSaved(linksWith(doc.links, link), link) : linksWith(doc.links, link))}
          />
        ) : null}
        {linkRows.length ? ownRows : linking === null && !told.length ? <p className="text-xs text-stone-500">{t("No links yet.")}</p> : null}
        {told.length ? <div className={cn("flex flex-col gap-1.5", linkRows.length && "mt-1 border-t border-stone-800/80 pt-2")}>{toldRows()}</div> : null}
      </section>
      <PlayFields campaignId={campaignId} entity={entity} onChanged={api.refresh} />

      {events.length ? (
        <section className="flex flex-col gap-1" aria-label={t("Events")}>
          <h4 className="eyebrow text-[10px] text-amber-400/80">{t("On the timeline")}</h4>
          {events.map((event) => {
            const when = formatYear(event.when, doc.calendars).primary;
            const issue = lifespanIssue(span, absoluteYear(event.when, doc.calendars));
            return (
              <p key={event.id} className="text-sm text-stone-300">
                <span className="text-stone-500">{when || t("Undated")}</span> {event.title}
                {issue ? <span className="ml-2 text-xs text-ember-400">({issue})</span> : null}
              </p>
            );
          })}
        </section>
      ) : null}

      {secrets.length ? (
        <section className="flex flex-col gap-1" aria-label={t("Secrets")}>
          <h4 className="eyebrow text-[10px] text-amber-400/80">{t("Secrets")}</h4>
          {secrets.map((secret) => (
            <p key={secret.id} className="text-sm text-stone-300">
              <Lock className="mr-1 inline size-3.5 text-red-400" />
              {secret.title}
              <span className="ml-2 text-xs text-stone-500">{secret.subject === entity.ref ? t("about them") : t("they know it")}{secret.partyKnows ? t(", the party knows") : ""}</span>
            </p>
          ))}
        </section>
      ) : null}

      {entity.entry.hiddenTruth ? (
        <section className="rounded-lg border border-red-900/60 bg-red-950/30 p-3" aria-label={t("Hidden truth")}>
          <h4 className="eyebrow mb-1 flex items-center gap-1 text-[10px] text-red-300">
            <Lock className="size-3" /> {t("Hidden truth, kept from players")}
          </h4>
          <p className="whitespace-pre-wrap text-sm text-red-100/90">{entity.entry.hiddenTruth}</p>
        </section>
      ) : null}
      {entity.entry.notes ? (
        <section className="rounded-lg border border-stone-700/70 bg-stone-900/40 p-3" aria-label={t("Author's notes")}>
          <h4 className="eyebrow mb-1 text-[10px] text-stone-400">{t("Author's notes")}</h4>
          <p className="whitespace-pre-wrap text-sm text-stone-300">{entity.entry.notes}</p>
        </section>
      ) : null}
    </article>
  );
}
