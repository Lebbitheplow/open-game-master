"use client";

import { useEffect, useRef, useState } from "react";
import { Apple, Beef, Bone, Brush, Bug, Camera, Cookie, Droplet, Feather, Fish, Hand, Heart, Hexagon, Info, Sparkles, Star, Wheat } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { Tooltip } from "@/components/ui/Tooltip";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/effects-mode";
import { useT } from "@/lib/locale";
import { BOND_LEVELS, reactionLine, strokeTone, TREATS, welcomeLine, welcomesBack, type CareAction, type Tone } from "@/lib/sanctuary/sanctuary-logic";
import { ResidentMemories } from "./ResidentMemories";
import { ResidentKeeping } from "./ResidentKeeping";
import { sendPostcard } from "./postcard";
import { KIND_WORDS, nudge, type Resident, type ResidentDetail } from "./resident";

const TREAT_ICONS = { apple: Apple, bone: Bone, fish: Fish, wheat: Wheat, beef: Beef, bug: Bug, cookie: Cookie, droplet: Droplet, hexagon: Hexagon } as const;

type Fx = { id: number; kind: "heart" | "sparkle" | "star"; x: number; y: number; dx: number };

// What each touch scatters: hearts for affection, sparkles for a brushed
// coat, stars for a game, a little of both for a treat.
const FX_OF: Record<CareAction | "boop", Fx["kind"][]> = {
  pet: ["heart", "heart", "heart", "heart"],
  treat: ["sparkle", "heart", "sparkle"],
  groom: ["sparkle", "sparkle", "sparkle", "sparkle", "heart"],
  play: ["star", "star", "heart", "star"],
  boop: ["heart"],
};

let fxSeq = 0;

// One creature up close: the diorama of its corner of the vale with the
// creature breathing in it, the four things to do with it, its bond, and
// its memories. Every gesture has a button: a stroke across the creature is
// the same pat as the Pet button (WCAG 2.5.1), and what it does is read out
// in a polite live region for a screen reader.
export function ResidentStage({
  resident,
  ownerName,
  self,
  imagesReady,
  onClose,
  onChange,
  onReleased,
}: {
  resident: Resident;
  ownerName: string;
  self: boolean;
  imagesReady: boolean;
  onClose: () => void;
  onChange: (patch: Partial<Resident>) => void;
  onReleased: () => void;
}) {
  const t = useT();
  const still = useReducedMotion();
  const [detail, setDetail] = useState<ResidentDetail | null>(null);
  const [line, setLine] = useState<string>("");
  const [react, setReact] = useState<{ action: CareAction | "boop"; key: number } | null>(null);
  const [fx, setFx] = useState<Fx[]>([]);
  const [levelUp, setLevelUp] = useState<string | null>(null);
  const [visitNoted, setVisitNoted] = useState(false);
  const turns = useRef<Record<string, number>>({});
  const stage = useRef<HTMLDivElement>(null);
  const stroke = useRef<{ x: number; y: number; at: number; distance: number; sinceHeart: number } | null>(null);
  const name = resident.name;
  const TreatIcon = TREAT_ICONS[TREATS[resident.family].icon];

  // Its memories, and for its owner the welcome after a long time away.
  useEffect(() => {
    let live = true;
    fetch(`/api/sanctuary/${resident.id}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: ResidentDetail | null) => {
        if (!live || !payload) return;
        setDetail(payload);
        if (self && welcomesBack(payload.lastVisitAt, new Date())) {
          setLine(t(welcomeLine(resident.family), { name }));
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // The resident's id is the visit; a bond changing under it is not a new one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resident.id]);

  useEffect(() => {
    if (!levelUp) return;
    const timer = setTimeout(() => setLevelUp(null), 4200);
    return () => clearTimeout(timer);
  }, [levelUp]);

  function scatter(action: CareAction | "boop", at?: { x: number; y: number }) {
    const box = stage.current?.getBoundingClientRect();
    const originX = at?.x ?? (box ? box.width / 2 : 160);
    const originY = at?.y ?? (box ? box.height * 0.5 : 140);
    const added = FX_OF[action].map((kind, index) => ({
      id: (fxSeq += 1),
      kind,
      x: originX + (index - FX_OF[action].length / 2) * 18 + (Math.random() * 16 - 8),
      y: originY - Math.random() * 20,
      dx: Math.random() * 40 - 20,
    }));
    setFx((current) => [...current.slice(-24), ...added]);
    const ids = new Set(added.map((entry) => entry.id));
    setTimeout(() => setFx((current) => current.filter((entry) => !ids.has(entry.id))), 1500);
  }

  async function care(action: CareAction, tone?: Tone, at?: { x: number; y: number }) {
    const turn = (turns.current[action] ?? 0) + 1;
    turns.current[action] = turn;
    setReact({ action, key: turn * 10 + Math.random() });
    scatter(action, at);
    setLine(t(reactionLine(resident.family, action, { tone, turn }), { name }));
    nudge();
    const response = await fetch(`/api/sanctuary/${resident.id}/care`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }).catch(() => null);
    const payload = response?.ok ? await response.json().catch(() => null) : null;
    if (!payload) return;
    if (self && payload.bond) {
      onChange({ bond: payload.bond, careLeft: payload.careLeft });
      if (payload.levelUp) setLevelUp(payload.bond.name);
    } else if (!self && !visitNoted) {
      setVisitNoted(true);
    }
  }

  // A stroke drawn across the creature: hearts along the way, and on
  // letting go the pat its speed asked for. A tap is a boop.
  function onPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    stroke.current = { x: event.clientX, y: event.clientY, at: performance.now(), distance: 0, sinceHeart: 0 };
  }
  function onPointerMove(event: React.PointerEvent<HTMLElement>) {
    const box = stage.current?.getBoundingClientRect();
    if (box && stage.current) {
      // The creature leans toward the hand: the cheapest sign of a creature
      // that notices you.
      stage.current.style.setProperty("--lx", ((event.clientX - box.left) / box.width - 0.5).toFixed(3));
      stage.current.style.setProperty("--ly", ((event.clientY - box.top) / box.height - 0.5).toFixed(3));
    }
    const current = stroke.current;
    if (!current) return;
    const step = Math.hypot(event.clientX - current.x, event.clientY - current.y);
    current.distance += step;
    current.sinceHeart += step;
    current.x = event.clientX;
    current.y = event.clientY;
    if (current.sinceHeart > 55 && box) {
      current.sinceHeart = 0;
      const id = (fxSeq += 1);
      setFx((list) => [...list.slice(-24), { id, kind: "heart", x: event.clientX - box.left, y: event.clientY - box.top, dx: Math.random() * 20 - 10 }]);
      setTimeout(() => setFx((list) => list.filter((entry) => entry.id !== id)), 1500);
    }
  }
  function onPointerUp(event: React.PointerEvent<HTMLButtonElement>) {
    const current = stroke.current;
    stroke.current = null;
    if (!current) return;
    const box = stage.current?.getBoundingClientRect();
    const at = box ? { x: event.clientX - box.left, y: event.clientY - box.top } : undefined;
    const tone = strokeTone(current.distance, performance.now() - current.at);
    if (tone) {
      void care("pet", tone, at);
    } else if (current.distance < 12) {
      setReact({ action: "boop", key: Math.random() });
      scatter("boop", at);
      nudge();
    }
  }

  const bond = resident.bond;
  const hearts = BOND_LEVELS.length;

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      width="w-[min(96vw,46rem)]"
      title={name}
      icon={
        // eslint-disable-next-line @next/next/no-img-element
        <img src={resident.portrait ?? resident.plate} alt="" className="size-7 rounded-full object-cover ring-1 ring-amber-400/50" />
      }
    >
      <div className="sanc-stage-meta">
        <span>{t(KIND_WORDS[resident.kind])}</span>
        <span aria-hidden="true">·</span>
        <span>{t("{character}'s", { character: resident.characterName })}</span>
        {resident.campaignTitle ? (
          <>
            <span aria-hidden="true">·</span>
            <span className="truncate">{resident.campaignTitle}</span>
          </>
        ) : null}
        <span className={cn("sanc-chip", resident.adventuring && "sanc-chip-road")}>
          {resident.adventuring ? t("On the road with {character}", { character: resident.characterName }) : t("Resting in the sanctuary")}
        </span>
      </div>

      <div
        ref={stage}
        className="sanc-diorama"
        data-zone={resident.zone}
        onPointerMove={onPointerMove}
        onPointerLeave={() => {
          stage.current?.style.setProperty("--lx", "0");
          stage.current?.style.setProperty("--ly", "0");
        }}
      >
        <div className="sanc-diorama-art" aria-hidden="true" />
        <button
          type="button"
          className="sanc-creature"
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => (stroke.current = null)}
          onClick={(event) => {
            // A keyboard's Enter or Space (no pointer behind the click).
            if (event.detail === 0) void care("pet", "calm");
          }}
          aria-label={t("Pet {name}", { name })}
          data-no-motion
        >
          <span className="sanc-creature-shadow" aria-hidden="true" />
          {/* Keyed by the reaction, so the same touch twice plays twice; the
              button around it keeps its focus and its pointer. */}
          <span className="sanc-creature-body" data-react={react?.action} key={react?.key}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={resident.portrait ?? resident.plate} alt="" draggable={false} className="sanc-creature-face" />
          </span>
        </button>
        <div className="sanc-fx-layer" aria-hidden="true">
          {fx.map((entry) => (
            <span key={entry.id} className={cn("sanc-fx", `sanc-fx-${entry.kind}`)} style={{ left: entry.x, top: entry.y, "--dx": `${entry.dx}px` } as React.CSSProperties}>
              {entry.kind === "heart" ? <Heart className="size-full fill-current" /> : entry.kind === "star" ? <Star className="size-full fill-current" /> : <Sparkles className="size-full" />}
            </span>
          ))}
        </div>
        {levelUp ? (
          <div className="sanc-levelup" key={levelUp}>
            <Heart className="size-4 fill-current" aria-hidden="true" />
            {t("Your bond deepened: {level}", { level: t(levelUp) })}
          </div>
        ) : null}
        <p className="sanc-line" role="status" aria-live="polite" aria-atomic="true">
          {line ? <span key={line} className={still ? undefined : "sanc-line-in"}>{line}</span> : <span className="sanc-line-hint">{t("Stroke {name}, or choose something to do below.", { name })}</span>}
        </p>
      </div>

      <div className="sanc-actions" role="group" aria-label={t("Things to do with {name}", { name })}>
        <button type="button" className="sanc-action" onClick={() => void care("pet", "calm")} aria-label={t("Pet {name}", { name })}>
          <Hand className="size-6" aria-hidden="true" />
          <span className="sanc-action-label">{t("Pet")}</span>
        </button>
        <button type="button" className="sanc-action" onClick={() => void care("treat")} aria-label={t("Give {name} a treat", { name })}>
          <TreatIcon className="size-6" aria-hidden="true" />
          <span className="sanc-action-label">{t("Treat")}</span>
          <span className="sanc-action-sub">{t(TREATS[resident.family].label)}</span>
        </button>
        <button type="button" className="sanc-action" onClick={() => void care("groom")} aria-label={t("Groom {name}", { name })}>
          <Brush className="size-6" aria-hidden="true" />
          <span className="sanc-action-label">{t("Groom")}</span>
        </button>
        <button type="button" className="sanc-action" onClick={() => void care("play")} aria-label={t("Play with {name}", { name })}>
          <Feather className="size-6" aria-hidden="true" />
          <span className="sanc-action-label">{t("Play")}</span>
        </button>
      </div>

      <div className="sanc-bond">
        <div className="flex items-center gap-2">
          <span className="eyebrow text-[10px] text-stone-500">{t("Bond")}</span>
          <span className="gold-title font-display text-base">{t(bond.name)}</span>
          <Tooltip content={t("A bond grows with every adventure you share, and a little with care each day. It never fades.")}>
            <button type="button" className="sanc-info" aria-label={t("About the bond")}>
              <Info className="size-3.5" />
            </button>
          </Tooltip>
          <span className="sanc-hearts ml-auto" aria-hidden="true">
            {Array.from({ length: hearts }, (_, index) => (
              <Heart key={index} className={cn("size-3.5", index < bond.level ? "fill-rose-400 text-rose-400" : "text-stone-600")} />
            ))}
          </span>
        </div>
        <div
          className="sanc-bond-bar"
          role="progressbar"
          aria-label={t("Bond with {name}", { name })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(bond.progress * 100)}
          aria-valuetext={t(bond.name)}
        >
          <span style={{ width: `${Math.round(bond.progress * 100)}%` }} />
        </div>
        {self ? (
          <p className="sanc-bond-note">
            {(resident.careLeft ?? 0) > 0
              ? t("Care today still deepens your bond.")
              : t("{name} has had plenty of fuss today. Your bond grows again tomorrow, so play as much as you like.", { name })}
          </p>
        ) : visitNoted ? (
          <p className="sanc-bond-note">{t("{owner} will see that you stopped by.", { owner: ownerName })}</p>
        ) : null}
      </div>

      <div className="sanc-stage-tools">
        {self ? (
          <button
            type="button"
            className={cn("sanc-tool", resident.favorite && "sanc-tool-on")}
            aria-pressed={resident.favorite}
            onClick={() => {
              onChange({ favorite: !resident.favorite });
              void fetch(`/api/sanctuary/${resident.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ favorite: !resident.favorite }) });
            }}
          >
            <Star className={cn("size-4", resident.favorite && "fill-amber-300 text-amber-300")} aria-hidden="true" />
            {resident.favorite ? t("Favourite") : t("Make a favourite")}
          </button>
        ) : null}
        <button type="button" className="sanc-tool" onClick={() => void sendPostcard(resident, { t, ownerName, self })}>
          <Camera className="size-4" aria-hidden="true" />
          {t("Save a postcard")}
        </button>
      </div>

      <ResidentMemories resident={resident} detail={detail} self={self} />

      {self ? <ResidentKeeping resident={resident} imagesReady={imagesReady} onChange={onChange} onReleased={onReleased} /> : null}
    </Dialog>
  );
}
