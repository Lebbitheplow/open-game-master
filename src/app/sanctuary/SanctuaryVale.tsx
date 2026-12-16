"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Star } from "lucide-react";
import { useLowEffects, useReducedMotion } from "@/lib/effects-mode";
import { useT } from "@/lib/locale";
import { clearSpot, depthScale, hashOf, placeResidents, spotIn, type Spot } from "@/lib/sanctuary/sanctuary-logic";
import { KIND_WORDS, type Resident } from "./resident";

export const VALE_ART = "/assets/ui/sanctuary-vale.webp";

// The time of day on the reader's own clock: the vale is golden in the
// afternoon, rosy at dawn, amber at dusk and moonlit at night, with
// fireflies out after dark. Nothing to set; it simply follows the hour.
export type ValeTime = "dawn" | "day" | "dusk" | "night";

export function valeTimeAt(hour: number): ValeTime {
  if (hour >= 5 && hour < 8) return "dawn";
  if (hour >= 8 && hour < 17) return "day";
  if (hour >= 17 && hour < 20) return "dusk";
  return "night";
}

export function useValeTime(): ValeTime {
  // Day until mounted: the server has no clock of the reader's.
  const [time, setTime] = useState<ValeTime>("day");
  useEffect(() => {
    const tick = () => setTime(valeTimeAt(new Date().getHours()));
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 5 * 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  return time;
}

// Fireflies after dark, drifting motes of pollen by day: a dozen of each,
// placed once from a fixed seed so they never jump between renders.
const AMBIENT = Array.from({ length: 12 }, (_, index) => ({
  x: 4 + (hashOf(`a${index}x`) % 92),
  y: 34 + (hashOf(`a${index}y`) % 58),
  delay: (hashOf(`a${index}d`) % 6000) / 1000,
  drift: 6 + (hashOf(`a${index}s`) % 6),
}));

// How long a resident takes to amble to its next spot, and how often one
// sets off. Most stand still at any moment, as animals at rest do.
const WALK_MS = 5200;
const WANDER_EVERY_MS = 6500;

export function SanctuaryVale({
  residents,
  onOpen,
  children,
}: {
  residents: Resident[];
  onOpen: (resident: Resident) => void;
  // Laid over the painting: the empty sanctuary's welcome.
  children?: React.ReactNode;
}) {
  const t = useT();
  const time = useValeTime();
  const still = useReducedMotion();
  const low = useLowEffects();
  const scroller = useRef<HTMLDivElement>(null);
  const start = useMemo(() => placeResidents(residents), [residents]);
  const [moved, setMoved] = useState<Record<string, { spot: Spot; walks: number; facesLeft: boolean; walking: boolean }>>({});

  // A narrow screen pans the painting: start in its middle, at the oak.
  useEffect(() => {
    const element = scroller.current;
    if (element && element.scrollWidth > element.clientWidth) {
      element.scrollLeft = (element.scrollWidth - element.clientWidth) / 2;
    }
  }, []);

  // Wandering: now and then one resident ambles to another spot in its own
  // corner. Off for a reader who asked for less motion, and on a device
  // that asked for lighter effects.
  useEffect(() => {
    if (still || low || !residents.length) return;
    const timer = setInterval(() => {
      const pick = residents[Math.floor(Math.random() * residents.length)];
      setMoved((current) => {
        const was = current[pick.id];
        const walks = (was?.walks ?? 0) + 1;
        const from = was?.spot ?? start.get(pick.id) ?? spotIn(pick.zone, pick.id);
        // Somewhere clear of the others where its corner has room.
        const others = residents.filter((other) => other.id !== pick.id).map((other) => current[other.id]?.spot ?? start.get(other.id) ?? spotIn(other.zone, other.id));
        const spot = clearSpot(pick.zone, `${pick.id}:walk:${walks}`, others);
        return { ...current, [pick.id]: { spot, walks, facesLeft: spot.x < from.x, walking: true } };
      });
      // The walking pose ends when the walk does.
      setTimeout(() => setMoved((current) => (current[pick.id] ? { ...current, [pick.id]: { ...current[pick.id], walking: false } } : current)), WALK_MS);
    }, WANDER_EVERY_MS);
    return () => clearInterval(timer);
  }, [residents, start, still, low]);

  return (
    <div className="sanc-vale" ref={scroller}>
      <div className="sanc-vale-scene" data-time={time}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={VALE_ART} alt="" className="sanc-vale-art" decoding="async" />
        <div className="sanc-vale-sky" aria-hidden="true" />
        <div className="sanc-vale-glow" aria-hidden="true" />
        {!still && !low ? (
          <div className="sanc-vale-ambient" aria-hidden="true">
            {AMBIENT.map((mote, index) => (
              <span
                key={index}
                className={time === "night" || time === "dusk" ? "sanc-firefly" : "sanc-mote"}
                style={{ left: `${mote.x}%`, top: `${mote.y}%`, animationDelay: `${mote.delay}s`, animationDuration: `${mote.drift}s` }}
              />
            ))}
          </div>
        ) : null}
        <ul className="sanc-vale-residents" aria-label={t("Residents in the vale")}>
          {residents.map((resident, index) => {
            const walk = moved[resident.id];
            const spot = walk?.spot ?? start.get(resident.id) ?? spotIn(resident.zone, resident.id);
            const walking = Boolean(walk?.walking);
            return (
              <li
                key={resident.id}
                className="sanc-resident"
                data-walking={walking ? "true" : undefined}
                data-face={walk?.facesLeft ? "left" : undefined}
                data-family={resident.family}
                style={
                  {
                    left: `${spot.x}%`,
                    top: `${spot.y}%`,
                    zIndex: Math.round(spot.y * 10),
                    "--depth": depthScale(spot.y),
                    "--breath-delay": `${(hashOf(resident.id) % 3000) / 1000}s`,
                    "--arrive-delay": `${300 + index * 90}ms`,
                  } as React.CSSProperties
                }
              >
                <button
                  type="button"
                  className="sanc-resident-button"
                  onClick={() => onOpen(resident)}
                  aria-label={t("Visit {name}, {kind}", { name: resident.name, kind: t(KIND_WORDS[resident.kind]) })}
                  data-no-motion
                >
                  <span className="sanc-resident-shadow" aria-hidden="true" />
                  <span className="sanc-resident-body">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={resident.portrait ?? resident.plate} alt="" className="sanc-resident-face" draggable={false} />
                  </span>
                  <span className="sanc-resident-name">
                    {resident.favorite ? <Star className="size-3 fill-amber-300 text-amber-300" aria-hidden="true" /> : null}
                    {resident.name}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {children}
      </div>
    </div>
  );
}
