"use client";

import { ArrowRight, Check, X } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { Select } from "@/components/ui/Select";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { LINK_LABELS, VERACITIES, veracityLabel, newId, type Veracity, type WorldDoc, type WorldLink } from "@/lib/worldforge/model";
import type { WorldEntity } from "@/lib/db/world-forge";
import { EntityAvatar, EntityPicker, typeOf } from "./world-ui";
import { playFieldOf } from "@/lib/worldforge/play-fields";
import { isRulerTie } from "@/lib/world/ruler-logic";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { tieKind } from "@/lib/worldforge/group-ties";
import { cultureShape } from "@/lib/worldforge/culture-ties";
import { isLawTie, lawOfWords } from "@/lib/world/outlaw-logic";
import { isStandingTie, stanceOfWords } from "@/lib/world/standing-logic";
import { isHomelandTie } from "@/lib/world/subject-logic";
import { PAST_NOTE_MAX, PAST_WORDS_MAX, PAST_YEAR_MAX, isPast, liveWords, pastWords } from "@/lib/worldforge/formerly";

// One link, made or edited. The other end is picked from the world's
// entries, the words from WorldForge's own set (the family and chain words
// build the family tree and the chart) or the DM's own, and the link can be
// a hidden truth or a false belief, one way, and carry a rank. At a table it
// can also be marked as one the party has learned, which is what the web of
// what the party knows draws (src/lib/worldforge/party-web.ts); a workshop
// has no party, so the mark is not offered there.
//
// A link can also be one that has ended (src/lib/worldforge/formerly.ts):
// its words are then kept opened by "formerly", with the years it held and a
// short note. The editor shows the tie's own words and one box for "ended",
// so the author never types the opening.

const VERACITY_KEYS: Record<Veracity, string> = { known: "Known", hidden: "Hidden truth", believed: "False belief" };
const CUSTOM = "__custom";

export function LinkEditor({
  doc,
  entities,
  from,
  link,
  atTable = false,
  onSave,
  onCancel,
}: {
  doc: WorldDoc;
  entities: WorldEntity[];
  from: WorldEntity;
  link: WorldLink | null;
  atTable?: boolean;
  onSave: (link: WorldLink) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [to, setTo] = useState(link?.to ?? "");
  const known = (LINK_LABELS as readonly string[]).includes(liveWords(link?.label ?? "member of"));
  const [words, setLabel] = useState(liveWords(link?.label ?? "allied with"));
  const [ended, setEnded] = useState(isPast(link?.label ?? ""));
  const [since, setSince] = useState(link?.past?.since ?? "");
  const [until, setUntil] = useState(link?.past?.until ?? "");
  const [note, setNote] = useState(link?.past?.note ?? "");
  const [custom, setCustom] = useState(!known);
  const [veracity, setVeracity] = useState<Veracity>(link?.veracity ?? "known");
  const [oneway, setOneway] = useState(link?.oneway ?? false);
  const [rank, setRank] = useState(link?.rank ?? "");
  const [partyKnows, setPartyKnows] = useState(link?.partyKnows === true);
  const [first, setFirst] = useState(link?.first === true);
  // An older host drops the mark unread, so the box would tick to nothing.
  const capabilities = useCapabilities();
  const offersMark = atTable && hostOffers(capabilities, "partyWeb");
  // An older host keeps the words and drops the years and the note unread,
  // so the box waits for a host that keeps them. A link already past stays
  // editable as one wherever it is opened.
  const offersPast = hostOffers(capabilities, "pastTies") || isPast(link?.label ?? "");
  const past = ended && offersPast;
  // The link's words as they are kept: every reader below is asked with
  // them, so a tie that has ended is offered nothing a live one is.
  const label = past ? pastWords(words, link?.label) : words;
  const target = entities.find((entity) => entity.ref === to) ?? null;
  // The column of play this tie speaks to, live or ended: ending the link
  // does not move it (play-fields.ts), so the editor says so either way.
  const playField = target ? playFieldOf(words, target.shelf, from.shelf) : null;
  const ready = Boolean(target && words.trim());
  // Which of the groups a group serves comes first matters only once it
  // serves two (src/lib/worldforge/group-ties.ts): with one, that one is.
  // A false belief is no tie, so it is never first.
  const servesGroup = target !== null && tieKind({ from: from.ref, to: target.ref, label, veracity }) === "serves";
  const servesOthers = doc.links.some((other) => other.id !== link?.id && other.from === from.ref && other.to !== to && tieKind(other) === "serves");
  const offersFirst = servesGroup && servesOthers && hostOffers(capabilities, "groupTies");
  // Someone's cultures (src/lib/worldforge/culture-ties.ts): the tie is to
  // an entry filed as a culture, from a Cast member or a group that is no
  // god. Which comes first matters only once there are two.
  const cultureWords = target !== null && cultureShape({ from: from.ref, to: target.ref, label, veracity: "known" });
  const isCulture = (entity: WorldEntity | undefined) => entity?.shelf === "lore" && entity.table.category === "culture";
  const cultureTie = cultureWords && veracity !== "believed" && isCulture(target ?? undefined) && !from.table.god;
  const otherCultures = doc.links.some(
    (other) => other.id !== link?.id && other.from === from.ref && other.to !== to && cultureShape(other) && isCulture(entities.find((entity) => entity.ref === other.to)),
  );
  const offersFirstCulture = cultureTie && otherCultures && hostOffers(capabilities, "cultureTies");
  const homelandWords = target !== null && isHomelandTie(label, from.shelf, target.shelf);
  // How two groups stand, and where a group is outlawed (the factions
  // design, step 3). An older host reads these as plain words, so the notes
  // wait for one that acts on them.
  const offersStandings = hostOffers(capabilities, "groupStandings");
  const standingWords = offersStandings && target !== null && isStandingTie(label, from.shelf, target.shelf);
  const lawWords = offersStandings && target !== null && isLawTie(label, from.shelf, target.shelf);

  // The years and the note, each only when written, and only on a tie that
  // has ended (model.ts readLink keeps them the same way).
  const pastOf = (): { past?: NonNullable<WorldLink["past"]> } => {
    const kept = { ...(since.trim() ? { since: since.trim() } : {}), ...(until.trim() ? { until: until.trim() } : {}), ...(note.trim() ? { note: note.trim() } : {}) };
    return past && Object.keys(kept).length ? { past: kept } : {};
  };

  return (
    <div className="panel motion-pop rounded-lg p-3" data-tour="world-link-editor">
      <div className="mb-2 flex items-center gap-2 text-sm text-stone-300">
        <span className="truncate font-medium text-amber-100">{from.name}</span>
        <ArrowRight className="size-3.5 shrink-0 text-stone-500" />
        {target ? (
          // pk-tap: 40 px for a finger (AGENTS.md). It also sets a button's
          // type to the panels' 12 px, so the name states its own size.
          <button type="button" onClick={() => setTo("")} className="pk-tap flex min-w-0 items-center gap-1.5 rounded-md px-1 hover:bg-stone-800/70 motion-press" title={t("Pick someone else")}>
            <EntityAvatar entity={target} type={typeOf(doc, target)} size="size-5" />
            <span className="truncate text-sm text-amber-100">{target.name}</span>
          </button>
        ) : (
          <span className="text-stone-500">{t("who or what?")}</span>
        )}
      </div>
      {!target ? (
        // eslint-disable-next-line jsx-a11y/no-autofocus -- choosing the other end is the first step of the link the author just started
        <EntityPicker doc={doc} entities={entities} exclude={[from.ref]} label={t("the other end")} autoFocus onPick={(entity) => setTo(entity.ref)} />
      ) : (
        <div className="grid gap-2 @lg:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className="eyebrow text-[10px] text-stone-500">{t("Words")}</span>
            <Select
              label={t("The link's words")}
              size="sm"
              value={custom ? CUSTOM : words}
              onChange={(value) => {
                if (value === CUSTOM) {
                  setCustom(true);
                  setLabel("");
                } else {
                  setCustom(false);
                  setLabel(value);
                }
              }}
              options={[
                ...LINK_LABELS.map((words) => ({ value: words as string, label: words })),
                { value: CUSTOM, label: t("Other words..."), hint: t("Write your own") },
              ]}
            />
            {custom ? (
              // eslint-disable-next-line jsx-a11y/no-autofocus -- the box appears because the author just chose to write their own words
              <input className={cn(ui.input, "pk-tap text-xs motion-pop")} maxLength={past ? PAST_WORDS_MAX : 60} placeholder={t("sworn to")} aria-label={t("Your own words")} value={words} onChange={(event) => setLabel(event.target.value)} autoFocus />
            ) : null}
          </div>
          <div className="flex flex-col gap-1">
            <span className="eyebrow text-[10px] text-stone-500">{t("Who knows it")}</span>
            <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("Who knows it")}>
              {VERACITIES.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={veracity === value}
                  title={veracityLabel(t, value)}
                  onClick={() => setVeracity(value)}
                  className={cn(ui.btnSmall, "px-2 py-1 text-xs pointer-coarse:min-h-10 pointer-coarse:min-w-10", veracity === value && "border-amber-500/60 bg-amber-400/10 text-amber-100")}
                >
                  {t(VERACITY_KEYS[value])}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-stone-500">{veracityLabel(t, veracity)}</p>
          </div>
          {words === "member of" ? (
            <label className="flex flex-col gap-1 motion-pop">
              <span className="eyebrow text-[10px] text-stone-500">{t("Rank or title")}</span>
              <input className={cn(ui.input, "pk-tap text-xs")} maxLength={60} placeholder={t("Second Warden")} value={rank} onChange={(event) => setRank(event.target.value)} />
            </label>
          ) : null}
          {/* What the link does, which changes with its words and with who
              knows it: read out as it changes, since the keyboard stays on the
              picker above. */}
          <div className="contents" aria-live="polite" data-testid="world-link-notes">
            {from.shelf === "npc" && playField ? (
              <p className="text-[11px] text-stone-500 @lg:col-span-2" data-testid="world-link-play-note">
                {past
                  ? t("Play keeps its own {field} for {name}. Ending this link leaves it as it is: change it in the Cast.", { field: playField, name: from.name })
                  : t("Play keeps its own {field} for {name}. This link changes it only when you choose it under In play on this entry.", { field: playField, name: from.name })}
              </p>
            ) : null}
            {from.shelf === "location" && playField ? (
              <p className="text-[11px] text-stone-500 @lg:col-span-2" data-testid="world-link-play-note">
                {past
                  ? t("The region map keeps its own Part of for {name}. Ending this link leaves it as it is: change it on the region map.", { name: from.name })
                  : t("The region map keeps its own Part of for {name}. This link sets it when you choose it under In play on this entry.", { name: from.name })}
              </p>
            ) : null}
            {cultureWords ? (
              <p className="text-[11px] text-stone-500 @lg:col-span-2" data-testid="world-link-culture-note">
                {from.table.god
                  ? t("A god has no culture of its own: this link stays a plain fact.")
                  : !isCulture(target)
                    ? t("Only an entry filed under Culture is a culture: this link stays a plain fact.")
                    : veracity === "believed"
                      ? t("A false belief names no culture: it is what the world thinks, not how they were raised.")
                      : from.shelf === "faction"
                        ? t("One of this group's cultures. A fight of theirs is fought their first culture's way where neither they nor a group they serve says how they fight.")
                        : t("One of {name}'s cultures: how they were raised. It carries no duty, so enemies can share one.", { name: from.name })}
              </p>
            ) : null}
            {homelandWords ? (
              <p className="text-[11px] text-stone-500 @lg:col-span-2" data-testid="world-link-homeland-note">
                {veracity === "believed"
                  ? t("A false belief names no homeland: {name} stays a subject of whoever rules where they truly are from or live.", { name: from.name })
                  : t("{name} is a subject of whoever rules this place, wherever they live now. With no homeland named, of whoever rules where they live.", { name: from.name })}
              </p>
            ) : null}
            {isRulerTie(label, from.shelf, target.shelf) ? (
              <p className="text-[11px] text-stone-500 @lg:col-span-2" data-testid="world-link-ruler-note">
                {veracity === "believed"
                  ? t("A false belief names no ruler: the law of this place stays whoever truly rules it.")
                  : t("The ruler is the law in this place and in the places that are part of it, unless one of them names its own ruler.")}
              </p>
            ) : null}
            {standingWords ? (
              <p className="text-[11px] text-stone-500 @lg:col-span-2" data-testid="world-link-standing-note">
                {veracity === "believed"
                  ? t("A false belief makes no ally and no enemy: it is what the world thinks, not how they stand.")
                  : stanceOfWords(label) === "ally"
                    ? t("The game reads this: {name} counts them an ally, and they count {name} one unless this is one way. It replaces an older tie between the two, and ends if one of them besieges, takes or razes the other's place in play.", { name: from.name })
                    : t("The game reads this: {name} counts them an enemy, and they count {name} one unless this is one way. A group is outlawed where the ruler openly counts it an enemy. It replaces an older tie between the two.", { name: from.name })}
                {veracity === "hidden" ? <span className="block">{t("As a hidden truth the game still goes by it, but it outlaws nobody and players are not shown it. It can stand beside a known tie.")}</span> : null}
              </p>
            ) : null}
            {lawWords ? (
              <p className="text-[11px] text-stone-500 @lg:col-span-2" data-testid="world-link-law-note">
                {veracity === "believed"
                  ? t("A false belief is no law: it changes nothing about where they are outlawed.")
                  : lawOfWords(label) === "outlawed"
                    ? t("{name} is outlawed in this place and the places that are part of it, whatever the ruler thinks of them. A part with a different ruler keeps its own law.", { name: from.name })
                    : t("{name} is welcome in this place and the places that are part of it, even where the ruler counts them an enemy. A part with a different ruler keeps its own law.", { name: from.name })}
                {veracity === "hidden" ? <span className="block">{t("As a hidden truth it is a secret: the storyteller is told, players are not.")}</span> : null}
              </p>
            ) : null}
          </div>
          <label className="flex min-h-10 items-center gap-2 text-xs text-stone-400">
            <input type="checkbox" checked={oneway} onChange={(event) => setOneway(event.target.checked)} className="accent-amber-400" />
            {t("One way: how {name} sees it, not returned", { name: from.name })}
          </label>
          {offersFirst ? (
            <label className="flex min-h-10 items-center gap-2 text-xs text-stone-400 @lg:col-span-2" data-testid="world-link-first">
              <input type="checkbox" checked={first} onChange={(event) => setFirst(event.target.checked)} className="accent-amber-400" />
              <span>
                {t("{name} serves this one first", { name: from.name })}
                <span className="block text-[11px] text-stone-500">{t("It sits under this one in the Factions tree, and fights their way where it has no way of its own.")}</span>
              </span>
            </label>
          ) : null}
          {offersFirstCulture ? (
            <label className="flex min-h-10 items-center gap-2 text-xs text-stone-400 @lg:col-span-2" data-testid="world-link-first-culture">
              <input type="checkbox" checked={first} onChange={(event) => setFirst(event.target.checked)} className="accent-amber-400" />
              <span>
                {t("This is {name}'s first culture", { name: from.name })}
                <span className="block text-[11px] text-stone-500">{t("It is named first, and it is the one read where one culture must answer.")}</span>
              </span>
            </label>
          ) : null}
          {offersPast ? (
            <div className="flex flex-col gap-1.5 @lg:col-span-2" data-testid="world-link-past">
              <label className="flex min-h-10 items-center gap-2 text-xs text-stone-400">
                <input type="checkbox" checked={ended} onChange={(event) => setEnded(event.target.checked)} className="accent-amber-400" data-testid="world-link-past-box" />
                <span>
                  {t("This has ended")}
                  <span className="block text-[11px] text-stone-500">
                    {past && words.trim()
                      ? t("It reads \"{words}\". The game acts on nothing that has ended: it is kept as history.", { words: label })
                      : t("Kept as history, with \"formerly\" before its words. The game acts on nothing that has ended.")}
                  </span>
                </span>
              </label>
              {past ? (
                <div className="grid gap-2 motion-pop @lg:grid-cols-[1fr_1fr_2fr]">
                  <label className="flex flex-col gap-1">
                    <span className="eyebrow text-[10px] text-stone-500">{t("From the year")}</span>
                    <input className={cn(ui.input, "min-h-10 text-xs")} maxLength={PAST_YEAR_MAX} placeholder="1203" value={since} onChange={(event) => setSince(event.target.value)} data-testid="world-link-past-since" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="eyebrow text-[10px] text-stone-500">{t("Until the year")}</span>
                    <input className={cn(ui.input, "min-h-10 text-xs")} maxLength={PAST_YEAR_MAX} placeholder="1210" value={until} onChange={(event) => setUntil(event.target.value)} data-testid="world-link-past-until" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="eyebrow text-[10px] text-stone-500">{t("A short note")}</span>
                    <input className={cn(ui.input, "min-h-10 text-xs")} maxLength={PAST_NOTE_MAX} placeholder={t("Left after the purge")} value={note} onChange={(event) => setNote(event.target.value)} data-testid="world-link-past-note" />
                  </label>
                </div>
              ) : null}
            </div>
          ) : null}
          {offersMark ? (
            <label className="flex min-h-10 items-center gap-2 text-xs text-stone-400" data-testid="world-link-party-knows">
              <input type="checkbox" checked={partyKnows} onChange={(event) => setPartyKnows(event.target.checked)} className="accent-amber-400" />
              {t("The party knows this link")}
            </label>
          ) : null}
        </div>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <KitButton tone="small" onClick={onCancel}>
          <X className="size-3.5" /> {t("Cancel")}
        </KitButton>
        <KitButton
          tone="primary"
          disabled={!ready}
          onClick={() => ready && onSave({ id: link?.id ?? newId("l"), from: from.ref, to, label: label.trim(), veracity, oneway, rank: words === "member of" ? rank.trim() : "", ...(partyKnows ? { partyKnows: true as const } : {}), ...(first && (servesGroup || cultureTie) ? { first: true as const } : {}), ...pastOf() })}
        >
          <Check className="size-3.5" /> {link ? t("Save link") : t("Add link")}
        </KitButton>
      </div>
    </div>
  );
}
