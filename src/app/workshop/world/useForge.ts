"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FORGE_LIST_FULL, FORGE_PARTS, NO_LIST, addToList, forgeParts, foundSoFar, newThings, partsLeft, type ForgeList } from "@/lib/worldforge/forge-reading";
import type { ForgePreview } from "@/lib/worldforge/forge";
import type { WorldApi } from "./useWorld";
import type { Talk } from "./ForgeInterview";

// The forge's reading, kept by the panel and not by the forge's own view: a
// long text takes a local model many minutes, and the author may look at the
// wiki meanwhile and come back to a longer list
// (src/lib/worldforge/forge-reading.ts has how a text is read in parts).

// How far a text has been read. It holds only for the text it was read
// from: change a word and the forge starts at its beginning again.
type Place = { text: string; at: number };

export function useForge(api: WorldApi, reads: boolean) {
  const [text, setText] = useState("");
  const [hint, setHint] = useState("");
  const [list, setList] = useState<ForgeList | null>(null);
  // Which way in the list on screen was forged from, so keeping its rows
  // clears that one and not whichever is showing by then.
  const [forgedFrom, setForgedFrom] = useState<"notes" | "interview">("notes");
  const [place, setPlace] = useState<Place | null>(null);
  const [reading, setReading] = useState<{ part: number; parts: number } | null>(null);
  const [stopping, setStopping] = useState(false);
  const [nothing, setNothing] = useState(false);
  const halt = useRef(false);

  // Leaving the panel ends the reading after the part it is on.
  useEffect(() => {
    halt.current = false;
    return () => {
      halt.current = true;
    };
  }, []);

  const parts = useMemo(() => (reads ? forgeParts(text) : text.trim() ? [text] : []), [reads, text]);
  const at = place?.text === text ? place.at : 0;
  // Parts still to read of a text whose first ones are in the list.
  const left = at > 0 ? parts.length - at : 0;
  const full = list !== null && newThings(list) >= FORGE_LIST_FULL;

  async function forge(talk?: Talk) {
    if (reading) return;
    const onward = !talk && left > 0;
    let current = (onward && list) || NO_LIST;
    let next = onward ? at : 0;
    const end = talk ? 1 : Math.min(parts.length, next + FORGE_PARTS);
    halt.current = false;
    setStopping(false);
    setNothing(false);
    if (!onward) {
      setList(null);
      setPlace(null);
    }
    setForgedFrom(talk ? "interview" : "notes");
    while (next < end && !halt.current && newThings(current) < FORGE_LIST_FULL) {
      setReading({ part: next + 1, parts: talk ? 1 : parts.length });
      const from = Math.max(-1, ...current.rows.map((row) => Number(row.key.slice("new:".length)))) + 1;
      const ask = reads ? { reading: { found: foundSoFar(current), from } } : {};
      const payload = talk ? await api.ai("forge_interview", { topic: talk.topic, turns: talk.turns, ...ask }) : await api.ai("forge", { text: parts[next], hint, ...ask });
      const preview = payload?.preview as ForgePreview | undefined;
      // The panel says why (api.error); the part is where the next press
      // starts.
      if (!preview) break;
      current = addToList(current, preview);
      next += 1;
      if (current.rows.length || current.links.length || current.notes.length) setList(current);
      if (!talk) setPlace({ text, at: next });
    }
    setReading(null);
    setStopping(false);
    if (next >= (talk ? 1 : parts.length) && !current.rows.length && !current.links.length && !current.notes.length) setNothing(true);
  }

  function stop() {
    halt.current = true;
    setStopping(true);
  }

  // The list was kept: what was read is done with, and what was not stays.
  function done() {
    setList(null);
    setPlace(null);
    if (forgedFrom === "notes") setText((now) => (place?.text === now ? partsLeft(parts, place.at) : now));
  }

  // The list was thrown away: the text is whole again, for another try.
  function drop() {
    setList(null);
    setPlace(null);
  }

  return { text, setText, hint, setHint, list, setList, forgedFrom, parts, left, full, reading, stopping, nothing, forge, stop, done, drop };
}

export type ForgeApi = ReturnType<typeof useForge>;
