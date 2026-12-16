"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Heart, Loader2, Star } from "lucide-react";
import { PageLoading, PageNotice, PageSection, PageShell } from "@/components/PageShell";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { BOND_LEVELS } from "@/lib/sanctuary/sanctuary-logic";
import { ResidentStage } from "./ResidentStage";
import { SanctuaryVale } from "./SanctuaryVale";
import { FILTER_AT, KIND_GROUPS, KIND_WORDS, type KindGroup, type Resident, type SanctuaryData } from "./resident";

// The sanctuary: where the familiars, animal companions, drakes, pets and
// mounts a player's characters gathered at every table live between
// adventures. A painted vale they wander, a list of everyone, and each
// creature up close to pet, feed, brush and play with, with the memories of
// the story it shared. `?friend=<userId>` visits a friend's.
export default function SanctuaryPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Sanctuary />
    </Suspense>
  );
}

function Sanctuary() {
  const t = useT();
  const friend = useSearchParams().get("friend") ?? "";
  const [data, setData] = useState<SanctuaryData | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "signed-out" | "missing">("loading");
  const [openId, setOpenId] = useState<string | null>(null);
  const [group, setGroup] = useState<KindGroup>("all");

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/sanctuary${friend ? `?friend=${encodeURIComponent(friend)}` : ""}`);
      if (response.status === 401) {
        setState("signed-out");
        return;
      }
      if (!response.ok) {
        setState("missing");
        return;
      }
      setData(await response.json());
      setState("ready");
    } catch {
      // Offline: the next look tries again.
    }
  }, [friend]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  // A portrait on the easel: look again until it is hung.
  const painting = data?.residents.some((resident) => resident.painting) ?? false;
  useEffect(() => {
    if (!painting) return;
    const timer = setInterval(() => void load(), 6000);
    return () => clearInterval(timer);
  }, [painting, load]);

  const residents = useMemo(() => data?.residents ?? [], [data]);
  const groups = useMemo(
    () => KIND_GROUPS.filter((entry) => entry.kinds === null || residents.some((resident) => (entry.kinds as readonly string[]).includes(resident.kind))),
    [residents],
  );
  const shown = useMemo(() => {
    const chosen = KIND_GROUPS.find((entry) => entry.id === group);
    return chosen?.kinds ? residents.filter((resident) => (chosen.kinds as readonly string[]).includes(resident.kind)) : residents;
  }, [residents, group]);
  const open = residents.find((resident) => resident.id === openId) ?? null;

  const update = useCallback((id: string, patch: Partial<Resident>) => {
    setData((current) => (current ? { ...current, residents: current.residents.map((resident) => (resident.id === id ? { ...resident, ...patch } : resident)) } : current));
  }, []);

  if (state === "signed-out") {
    return (
      <PageNotice>
        <Link href="/" className="text-amber-200 hover:text-amber-400">
          {t("Log in", { context: "sanctuary.login.link" })}
        </Link>
        {t(" to visit your sanctuary.")}
      </PageNotice>
    );
  }
  if (state === "missing") {
    return <PageNotice>{t("This sanctuary is only open to its keeper's friends.")}</PageNotice>;
  }
  if (state === "loading" || !data) {
    return <PageLoading />;
  }

  const self = data.owner.self;
  const ownerName = data.owner.username;

  return (
    <PageShell
      glyph="skill-nature"
      className="max-w-5xl"
      title={self ? t("Sanctuary") : t("{name}'s sanctuary", { name: ownerName })}
      blurb={self ? t("Where your familiars, companions and mounts rest between adventures.") : t("You are visiting. Say hello to their creatures.")}
      actions={
        !self ? (
          <Link href="/sanctuary" className="sanc-tool">
            {t("Your sanctuary")}
          </Link>
        ) : residents.length ? (
          <span className="sanc-count">
            <Heart className="size-3.5 fill-rose-400 text-rose-400" aria-hidden="true" />
            <span className="sr-only">{t("Residents")}</span>
            <span className="count-pop tabular-nums">{residents.length}</span>
          </span>
        ) : undefined
      }
    >
      <section className="sanc-vale-card" aria-label={t("The vale")}>
        <SanctuaryVale residents={residents} onOpen={(resident) => setOpenId(resident.id)}>
          {residents.length === 0 ? (
            <div className="sanc-empty">
              <p className="font-display text-lg text-amber-100">{self ? t("No one lives here yet.") : t("{name}'s sanctuary is quiet for now.", { name: ownerName })}</p>
              {self ? (
                <p className="mt-1 max-w-md text-sm text-stone-300">
                  {t("When one of your characters gains a familiar, an animal companion, a drake or a mount at the table, it comes here to rest between adventures.")}
                </p>
              ) : null}
            </div>
          ) : null}
        </SanctuaryVale>
      </section>

      {residents.length ? (
        <PageSection
          heading={t("Residents")}
          glyph="skill-animal-handling"
          actions={
            residents.length >= FILTER_AT && groups.length > 2 ? (
              <div className="sanc-filter" role="group" aria-label={t("Show")} data-pill-group>
                {groups.map((entry) => (
                  <button key={entry.id} type="button" className="sanc-filter-pill" aria-pressed={group === entry.id} data-on={group === entry.id ? "" : undefined} onClick={() => setGroup(entry.id)}>
                    {t(entry.label)}
                  </button>
                ))}
              </div>
            ) : undefined
          }
        >
          <ul className="sanc-roster stagger">
            {shown.map((resident) => (
              <li key={resident.id}>
                <button type="button" className="sanc-card" onClick={() => setOpenId(resident.id)}>
                  <span className="sanc-card-face">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={resident.portrait ?? resident.plate} alt="" loading="lazy" decoding="async" />
                    {resident.painting ? (
                      <span className="sanc-card-easel" title={t("Painting…")}>
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      </span>
                    ) : null}
                  </span>
                  <span className="min-w-0 flex-1 text-left">
                    <span className="flex items-center gap-1 truncate font-display text-[15px] text-amber-100">
                      {resident.favorite ? <Star className="size-3.5 shrink-0 fill-amber-300 text-amber-300" aria-label={t("Favourite")} /> : null}
                      <span className="truncate">{resident.name}</span>
                    </span>
                    <span className="block truncate text-xs text-stone-400">
                      {t(KIND_WORDS[resident.kind])} · {t("{character}'s", { character: resident.characterName })}
                    </span>
                    <span className="mt-1 flex items-center gap-1.5 text-[11px] text-stone-400">
                      <span className="flex" aria-hidden="true">
                        {BOND_LEVELS.map((_, index) => (
                          <Heart key={index} className={cn("size-2.5", index < resident.bond.level ? "fill-rose-400 text-rose-400" : "text-stone-600")} />
                        ))}
                      </span>
                      <span>{t(resident.bond.name)}</span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </PageSection>
      ) : null}

      {open ? (
        <ResidentStage
          key={open.id}
          resident={open}
          ownerName={ownerName}
          self={self}
          imagesReady={data.imagesReady}
          onClose={() => setOpenId(null)}
          onChange={(patch) => update(open.id, patch)}
          onReleased={() => {
            setOpenId(null);
            setData((current) => (current ? { ...current, residents: current.residents.filter((resident) => resident.id !== open.id) } : current));
          }}
        />
      ) : null}
    </PageShell>
  );
}
