"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { SectionHead } from "@/components/ui/SectionHead";
import { LoreBody } from "@/app/workshop/lore/LoreFields";
import type { PlayerWorld } from "@/lib/worldforge/player-view-logic";
import { SayLine } from "@/components/SayLine";
import { useT, useTp } from "@/lib/locale";
import { placeStateLabel } from "@/app/campaigns/[campaignId]/PlaceStateChip";

// "View as a player" in WorldForge: the world as an ordinary player of this
// table receives it, built on the server from the players' own projections
// (src/lib/worldforge/player-view-logic.ts). Read only. Each section says
// how much it leaves out, never what.
export function PlayerWorldView({ campaignId, refreshKey }: { campaignId: string; refreshKey: number }) {
  const t = useT();
  const tp = useTp();
  const [world, setWorld] = useState<PlayerWorld | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let stopped = false;
    fetch(`/api/campaigns/${campaignId}/world/player-view`)
      .then(async (response) => {
        const payload = (await response.json().catch(() => ({}))) as PlayerWorld & { error?: string };
        if (stopped) return;
        if (!response.ok || !payload.lore) {
          setError(payload.error ?? t("The players' view could not be read."));
          return;
        }
        setError("");
        setWorld(payload);
      })
      .catch(() => !stopped && setError(t("Could not reach the server. Try again.")));
    return () => {
      stopped = true;
    };
  }, [campaignId, refreshKey, t]);

  if (error) return <p role="alert" className="text-xs text-red-400">{error}</p>;
  if (!world) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-stone-500">
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {t("Reading the world as a player...")}
      </p>
    );
  }
  const left = (count: number, words: string) => (count ? <p className="text-[11px] text-stone-500">{words}</p> : null);
  return (
    <div className="reveal space-y-4 rounded-lg border border-sky-800/50 bg-sky-950/10 p-3" data-testid="player-world">
      <p className="text-xs text-sky-200">
        {t("This is what a player of this table can read. Hidden truths, your notes, author-only fields, links the world does not know and drafts never reach them, so they are not here.")}
      </p>

      <Section title={t("Lore they can read")} glyph="system-lore" count={world.lore.entries.length}>
        {world.lore.entries.length ? (
          <ul className="stagger space-y-1">
            {world.lore.entries.map((entry) => (
              <li key={entry.id} className="panel rounded-lg">
                <button
                  type="button"
                  aria-expanded={open === entry.id}
                  onClick={() => setOpen((current) => (current === entry.id ? null : entry.id))}
                  className="flex min-h-10 w-full items-center px-2.5 py-1.5 text-left text-sm text-stone-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  {entry.title}
                </button>
                {open === entry.id ? (
                  <div className="reveal space-y-1 border-t border-stone-800 px-2.5 py-2">
                    <SayLine say={entry.say} />
                    <LoreBody entry={entry} targets={[]} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <Empty text={t("No lore is open to the players yet.")} />
        )}
        {left(world.lore.heldBack, tp("{n} entry is yours alone.", "{n} entries are yours alone.", { count: world.lore.heldBack, n: world.lore.heldBack }))}
        {left(world.lore.forSome, tp("{n} entry is written for named players only.", "{n} entries are written for named players only.", { count: world.lore.forSome, n: world.lore.forSome }))}
      </Section>

      <Section title={t("Secrets the party has learned")} glyph="tab-notes" count={world.secrets.length}>
        {world.secrets.length ? (
          <ul className="stagger space-y-1">
            {world.secrets.map((secret) => (
              <li key={secret.id} className="panel rounded-lg px-2.5 py-1.5 text-sm text-stone-100">
                {secret.title}
                {secret.readIn ? <span className="block text-[11px] text-stone-400">{t("Told in: {title}", { title: secret.readIn })}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <Empty text={t("The party has learned none of the world's secrets yet.")} />
        )}
        {left(world.toldSecrets, tp("{n} secret is known to some characters only.", "{n} secrets are known to some characters only.", { count: world.toldSecrets, n: world.toldSecrets }))}
        {left(world.openSecrets, tp("{n} secret is still hidden from them.", "{n} secrets are still hidden from them.", { count: world.openSecrets, n: world.openSecrets }))}
      </Section>

      <Section title={t("Places on their map")} glyph="system-region" count={world.places.length}>
        <Names names={world.places.map((place) => ({ id: place.id, name: place.name, note: [place.here ? t("the party is here") : place.visited ? t("visited") : "", place.state ? placeStateLabel(t, place.state) : ""].filter(Boolean).join(" · ") }))} empty={t("No places on their map yet.")} />
        {left(world.hiddenPlaces, tp("{n} place is hidden until the party gets there.", "{n} places are hidden until the party gets there.", { count: world.hiddenPlaces, n: world.hiddenPlaces }))}
      </Section>

      <Section title={t("People they have met or heard of")} glyph="system-cast" count={world.people.length}>
        <Names names={world.people.map((person) => ({ id: person.id, name: person.name, note: "" }))} empty={t("The party has not met anyone yet.")} />
        {left(world.unknownPeople, tp("{n} person is still unknown to them.", "{n} people are still unknown to them.", { count: world.unknownPeople, n: world.unknownPeople }))}
      </Section>

      <Section title={t("Factions")} glyph="tab-party" count={world.factions.length}>
        <Names names={world.factions.map((faction) => ({ id: faction.id, name: faction.name, note: faction.blurb.length > 60 ? `${faction.blurb.slice(0, 57).trimEnd()}...` : faction.blurb }))} empty={t("No factions yet.")} />
        {left(world.hiddenFactions ?? 0, tp("{n} of them the party has not heard of yet.", "{n} of them the party has not heard of yet.", { count: world.hiddenFactions ?? 0, n: world.hiddenFactions ?? 0 }))}
      </Section>

      <Section title={t("Maps shown to them")} glyph="tab-map" count={world.atlas.maps.length}>
        {world.atlas.maps.length ? (
          <ul className="stagger space-y-2">
            {world.atlas.maps.map((map) => (
              <li key={map.id} className="panel rounded-lg p-2">
                <p className="text-sm text-stone-100">{map.name}</p>
                {map.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={map.image} alt={map.name} className="mt-1 max-h-48 w-full rounded-md border border-stone-800 object-cover" />
                ) : null}
                <p className="mt-1 text-[11px] text-stone-400">
                  {map.pins.length
                    ? t("Pins they see: {names}", { names: map.pins.map((pin) => pin.label || t("an unnamed pin")).join(", ") })
                    : t("No pins they can see.")}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <Empty text={t("No Atlas map has been shown to the party.")} />
        )}
        {left(world.unshownMaps, tp("{n} map is yours alone.", "{n} maps are yours alone.", { count: world.unshownMaps, n: world.unshownMaps }))}
      </Section>
    </div>
  );
}

function Section({ title, glyph, count, children }: { title: string; glyph: string; count: number; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-1.5">
      <SectionHead title={title} glyph={glyph} level="h4" aside={count} className="mb-0" />
      {children}
    </section>
  );
}

function Names({ names, empty }: { names: Array<{ id: string; name: string; note: string }>; empty: string }) {
  if (!names.length) return <Empty text={empty} />;
  return (
    <ul className="stagger flex flex-wrap gap-1.5">
      {names.map((entry) => (
        <li key={entry.id} className="rounded-full border border-stone-700 bg-stone-900/60 px-2.5 py-1 text-xs text-stone-200">
          {entry.name}
          {entry.note ? <span className="ml-1 text-stone-500">· {entry.note}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="text-xs italic text-stone-500">{text}</p>;
}
