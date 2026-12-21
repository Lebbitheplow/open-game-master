// Who spoke when, in a recording made with one microphone. A segmentation
// model listens to ten seconds at a time and says, every 17 ms, which of
// up to three voices in that window is talking. Each voice in each window
// gets a voice print; prints are grouped into people (cluster-logic.ts);
// then every window's voices are laid back on one timeline under the
// person they were grouped into. Windows overlap, so each moment is heard
// several times and the answers are averaged. Only the windows' small
// results are kept as the recording streams past, never the sound, so a
// six-hour session costs a few tens of megabytes. Pure, for the separator
// and the tests.

import { agglomerate, centroid, similarity, type ClusterOptions, type Vector } from "./cluster-logic.ts";

export const RATE = 16_000;
// The segmentation model's window and its frames (pyannote segmentation 3.0).
export const WINDOW = 160_000;
export const FRAME_SHIFT = 270;
const RECEPTIVE_FIELD = 991;
export const FRAMES = 589;
export const LOCAL_SPEAKERS = 3;
// Its seven outputs per frame: nobody, one of three, or two of three at once.
const POWERSET: number[][] = [[], [0], [1], [2], [0, 1], [0, 2], [1, 2]];
export const CLASSES = POWERSET.length;
// A voice's print is taken from its frames alone when it has half a second
// of them, and not at all from less than 0.3 s of sound.
export const MIN_ALONE_FRAMES = Math.round((0.5 * RATE) / FRAME_SHIFT);
export const MIN_PRINT_SAMPLES = Math.round(0.3 * RATE);
// How alike a new speaker and a known voice must be to offer the guess.
// Measured across sessions of the same four people (AMI ES2004, IS1009,
// TS3003, EN2002): the same person scored 0.76 or more nine times in ten,
// different people under 0.44 nine times in ten.
export const RECOGNISE_LIKENESS = 0.5;

export type SeparationTuning = {
  // How far each window moves on, in samples.
  step: number;
  // A voice needs this much speech in a window, alone, for its print to
  // shape the groups; less, and it is placed by the nearest group after.
  minPrintSeconds: number;
  // Shorter bursts than this are dropped from a speaker's turns, shorter
  // gaps than this are bridged.
  minTurnSeconds: number;
  minGapSeconds: number;
  // A person heard for less than this in the whole session is folded into
  // the nearest other: a cough or a passing voice, not a player. A short
  // recording asks less (2% of its length, at least two seconds), so a
  // half-minute take still has its people.
  minPersonSeconds: number;
  clustering: Partial<ClusterOptions>;
};

export const DEFAULT_TUNING: SeparationTuning = {
  step: 40_000,
  minPrintSeconds: 1,
  minTurnSeconds: 0.25,
  minGapSeconds: 0.4,
  minPersonSeconds: 12,
  clustering: {},
};

// Frame-by-frame speaker flags (frames x 3) from the model's scores
// (frames x 7, any monotone scale).
export function powersetToLabels(scores: ArrayLike<number>, frames = FRAMES): Uint8Array {
  const labels = new Uint8Array(frames * LOCAL_SPEAKERS);
  for (let f = 0; f < frames; f += 1) {
    let best = 0;
    for (let c = 1; c < CLASSES; c += 1) {
      if (scores[f * CLASSES + c] > scores[f * CLASSES + best]) best = c;
    }
    for (const speaker of POWERSET[best]) labels[f * LOCAL_SPEAKERS + speaker] = 1;
  }
  return labels;
}

// The window's samples that belong to one voice: its frames alone where it
// has enough of them, else every frame it speaks in. Returned as sample
// ranges [from, to) within the window, joined where they touch.
export function voiceRanges(labels: Uint8Array, speaker: number, minAloneFrames: number): { ranges: [number, number][]; aloneFrames: number } {
  const active: number[] = [];
  const alone: number[] = [];
  for (let f = 0; f < FRAMES; f += 1) {
    if (!labels[f * LOCAL_SPEAKERS + speaker]) continue;
    active.push(f);
    let others = 0;
    for (let k = 0; k < LOCAL_SPEAKERS; k += 1) if (k !== speaker) others += labels[f * LOCAL_SPEAKERS + k];
    if (!others) alone.push(f);
  }
  const frames = alone.length >= minAloneFrames ? alone : active;
  const ranges: [number, number][] = [];
  for (const f of frames) {
    const from = f * FRAME_SHIFT;
    const to = Math.min(WINDOW, from + FRAME_SHIFT);
    const last = ranges[ranges.length - 1];
    if (last && last[1] >= from) last[1] = to;
    else ranges.push([from, to]);
  }
  return { ranges, aloneFrames: alone.length };
}

export function gather(window: Float32Array, ranges: [number, number][]): Float32Array {
  const length = ranges.reduce((sum, [from, to]) => sum + to - from, 0);
  const out = new Float32Array(length);
  let at = 0;
  for (const [from, to] of ranges) {
    out.set(window.subarray(from, to), at);
    at += to - from;
  }
  return out;
}

// What is kept of each window: where it starts, its flags, and a print for
// each voice in it (null when the voice had too little speech).
export type WindowResult = {
  start: number;
  labels: Uint8Array;
  prints: (Vector | null)[];
  // How much of the print's speech was the voice alone, in seconds.
  weights: number[];
};

export type Turn = { start: number; end: number; speaker: number };

export type Separation = {
  // Speaker numbers run from 0 in the order each is first heard.
  turns: Turn[];
  // One voice print per speaker, and how many seconds of speech it holds.
  prints: Vector[];
  seconds: number[];
  // The speaker heard most in each frame (-1 for nobody), for placing lines.
  frameSpeaker: Int16Array;
};

function framesToTurns(active: Uint8Array, speaker: number, tuning: SeparationTuning): Turn[] {
  const frameSeconds = FRAME_SHIFT / RATE;
  const offset = RECEPTIVE_FIELD / 2 / RATE - frameSeconds / 2;
  const raw: [number, number][] = [];
  let from = -1;
  for (let f = 0; f <= active.length; f += 1) {
    const on = f < active.length && active[f];
    if (on && from < 0) from = f;
    if (!on && from >= 0) {
      raw.push([from, f]);
      from = -1;
    }
  }
  const bridged: [number, number][] = [];
  for (const run of raw) {
    const last = bridged[bridged.length - 1];
    if (last && (run[0] - last[1]) * frameSeconds < tuning.minGapSeconds) last[1] = run[1];
    else bridged.push([...run]);
  }
  return bridged
    .filter(([a, b]) => (b - a) * frameSeconds >= tuning.minTurnSeconds)
    .map(([a, b]) => ({ start: Math.max(0, a * frameSeconds + offset), end: b * frameSeconds + offset, speaker }));
}

// Lays every window's voices on one timeline under the people they were
// grouped into. `groupOf[w][k]` is window w's voice k's person (-1: none).
export function assemble(windows: WindowResult[], groupOf: number[][], people: number, totalSamples: number, tuning: SeparationTuning = DEFAULT_TUNING): { turns: Turn[]; frameSpeaker: Int16Array; seconds: number[] } {
  const total = Math.max(1, Math.ceil(totalSamples / FRAME_SHIFT));
  const cover = new Uint16Array(total);
  const voices = new Float32Array(total);
  const activity = Array.from({ length: people }, () => new Float32Array(total));
  windows.forEach((window, w) => {
    const first = Math.round(window.start / FRAME_SHIFT);
    for (let f = 0; f < FRAMES; f += 1) {
      const g = first + f;
      if (g >= total) break;
      cover[g] += 1;
      for (let k = 0; k < LOCAL_SPEAKERS; k += 1) {
        if (!window.labels[f * LOCAL_SPEAKERS + k]) continue;
        voices[g] += 1;
        const person = groupOf[w]?.[k] ?? -1;
        if (person >= 0) activity[person][g] += 1;
      }
    }
  });
  const active = Array.from({ length: people }, () => new Uint8Array(total));
  const frameSpeaker = new Int16Array(total).fill(-1);
  const order = Array.from({ length: people }, (_, i) => i);
  for (let g = 0; g < total; g += 1) {
    if (!cover[g]) continue;
    const count = Math.round(voices[g] / cover[g]);
    if (!count) continue;
    order.sort((a, b) => activity[b][g] - activity[a][g]);
    for (let i = 0; i < Math.min(count, people); i += 1) {
      if (activity[order[i]][g] > 0) active[order[i]][g] = 1;
    }
    if (activity[order[0]]?.[g] > 0) frameSpeaker[g] = order[0];
  }
  const turns = active.flatMap((flags, person) => framesToTurns(flags, person, tuning)).sort((a, b) => a.start - b.start || a.speaker - b.speaker);
  const seconds = new Array(people).fill(0);
  for (const turn of turns) seconds[turn.speaker] += turn.end - turn.start;
  return { turns, frameSpeaker, seconds };
}

// From every window's prints to people and their turns.
export function separate(windows: WindowResult[], totalSamples: number, tuning: SeparationTuning = DEFAULT_TUNING): Separation {
  const strong: { w: number; k: number; print: Vector; weight: number }[] = [];
  const weak: { w: number; k: number; print: Vector }[] = [];
  windows.forEach((window, w) => {
    window.prints.forEach((print, k) => {
      if (!print) return;
      if (window.weights[k] >= tuning.minPrintSeconds) strong.push({ w, k, print, weight: window.weights[k] });
      else weak.push({ w, k, print });
    });
  });
  const pool = strong.length ? strong : weak.map((entry) => ({ ...entry, weight: 1 }));
  const groups = agglomerate(pool.map((entry) => entry.print), { ...tuning.clustering, maxClusters: 0 });
  let people = groups.length ? Math.max(...groups) + 1 : 0;
  let centres = Array.from({ length: people }, (_, p) => {
    const members = pool.filter((_, i) => groups[i] === p);
    return centroid(members.map((m) => m.print), members.map((m) => m.weight));
  });
  const groupOf = windows.map((window) => window.prints.map(() => -1));
  pool.forEach((entry, i) => (groupOf[entry.w][entry.k] = groups[i]));
  const place = (print: Vector) => {
    let best = -1;
    let bestScore = -Infinity;
    centres.forEach((centre, p) => {
      let s = 0;
      for (let i = 0; i < centre.length; i += 1) s += centre[i] * print[i];
      if (s > bestScore) {
        bestScore = s;
        best = p;
      }
    });
    return best;
  };
  if (strong.length) for (const entry of weak) groupOf[entry.w][entry.k] = place(entry.print);
  let assembled = assemble(windows, groupOf, people, totalSamples, tuning);
  // Fold people heard too little into the nearest other, then, while more
  // people remain than were at the table, the one heard least into the
  // voice it is closest to; then lay out again. Folding the least heard
  // beat merging the two most alike on the AMI meetings (mean diarization
  // error 0.215 against 0.236, worst 0.244 against 0.331): the extra
  // groups are fragments of crosstalk, and two real people are rarely the
  // closest pair to blame.
  const seconds = [...assembled.seconds];
  const target = centres.map((_, p) => p);
  const root = (p: number): number => (target[p] === p ? p : root(target[p]));
  const live = () => target.map((_, p) => p).filter((p) => target[p] === p);
  const fold = (from: number, into: number) => {
    target[from] = into;
    centres[into] = centroid([centres[into], centres[from]], [Math.max(seconds[into], 0.1), Math.max(seconds[from], 0.1)]);
    seconds[into] += seconds[from];
  };
  const closest = (p: number, among: number[]) => {
    let best = -1;
    let bestScore = -Infinity;
    for (const q of among) {
      if (q === p) continue;
      const s = similarity(centres[p], centres[q]);
      if (s > bestScore) {
        bestScore = s;
        best = q;
      }
    }
    return { best, bestScore };
  };
  const minPerson = Math.min(tuning.minPersonSeconds, Math.max(2, (0.02 * totalSamples) / RATE));
  const small = live().filter((p) => seconds[p] < minPerson).sort((a, b) => seconds[a] - seconds[b]);
  for (const p of small) {
    const big = live().filter((q) => seconds[q] >= minPerson);
    if (!big.length) break;
    fold(p, closest(p, big).best);
  }
  const cap = tuning.clustering.maxClusters ?? 0;
  while (cap > 0 && live().length > cap) {
    const people = live();
    const least = people.reduce((a, b) => (seconds[a] <= seconds[b] ? a : b));
    fold(least, closest(least, people).best);
  }
  if (live().length < people) {
    const kept = live();
    const renumber = new Map(kept.map((p, i) => [p, i]));
    for (const row of groupOf) row.forEach((group, k) => (row[k] = group >= 0 ? renumber.get(root(group))! : -1));
    centres = kept.map((p) => centres[p]);
    people = kept.length;
    assembled = assemble(windows, groupOf, people, totalSamples, tuning);
  }
  // Number people in the order they are first heard.
  const firstHeard = new Array(people).fill(Infinity);
  for (const turn of assembled.turns) firstHeard[turn.speaker] = Math.min(firstHeard[turn.speaker], turn.start);
  const order = Array.from({ length: people }, (_, p) => p).sort((a, b) => firstHeard[a] - firstHeard[b]);
  const newNumber = new Map(order.map((p, i) => [p, i]));
  // Each person's print from all their windows' prints, weighted by speech.
  const members: { print: Vector; weight: number }[][] = Array.from({ length: people }, () => []);
  windows.forEach((window, w) =>
    window.prints.forEach((print, k) => {
      const group = groupOf[w][k];
      if (print && group >= 0) members[group].push({ print, weight: Math.max(0.1, window.weights[k]) });
    }),
  );
  const frameSpeaker = assembled.frameSpeaker.map((p) => (p >= 0 ? newNumber.get(p)! : -1));
  return {
    turns: assembled.turns.map((turn) => ({ ...turn, speaker: newNumber.get(turn.speaker)! })),
    prints: order.map((p) => (members[p].length ? centroid(members[p].map((m) => m.print), members[p].map((m) => m.weight)) : centres[p])),
    seconds: order.map((p) => assembled.seconds[p]),
    frameSpeaker: Int16Array.from(frameSpeaker),
  };
}

// Who said a stretch from `from` to `to` seconds: the person heard most in
// it, and how sure that is (their share of the voiced frames).
export function speakerOf(frameSpeaker: Int16Array, from: number, to: number): { speaker: number; share: number } {
  const counts = new Map<number, number>();
  const first = Math.max(0, Math.floor((from * RATE) / FRAME_SHIFT));
  const last = Math.min(frameSpeaker.length, Math.ceil((to * RATE) / FRAME_SHIFT));
  let voiced = 0;
  for (let f = first; f < last; f += 1) {
    const s = frameSpeaker[f];
    if (s < 0) continue;
    voiced += 1;
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  let speaker = -1;
  let most = 0;
  for (const [s, c] of counts) {
    if (c > most) {
      most = c;
      speaker = s;
    }
  }
  return { speaker, share: voiced ? most / voiced : 0 };
}

// Where a stretch the transcriber will hear should be cut because the
// talker changes: each piece is one person, at least `minPiece` seconds.
// Times in seconds from the recording's start; returns the cut points.
export function speakerCuts(frameSpeaker: Int16Array, from: number, to: number, minPiece = 1.2): number[] {
  const first = Math.max(0, Math.floor((from * RATE) / FRAME_SHIFT));
  const last = Math.min(frameSpeaker.length, Math.ceil((to * RATE) / FRAME_SHIFT));
  const minFrames = Math.round((minPiece * RATE) / FRAME_SHIFT);
  // Runs of one speaker, ignoring silence (it belongs to whoever spoke last).
  const runs: { speaker: number; start: number; end: number }[] = [];
  for (let f = first; f < last; f += 1) {
    const s = frameSpeaker[f];
    if (s < 0) continue;
    const run = runs[runs.length - 1];
    if (run && run.speaker === s) run.end = f + 1;
    else runs.push({ speaker: s, start: f, end: f + 1 });
  }
  // Short runs are absorbed by their neighbours (a "yeah" over someone).
  let merged = true;
  while (merged && runs.length > 1) {
    merged = false;
    let shortest = -1;
    for (let i = 0; i < runs.length; i += 1) {
      const length = runs[i].end - runs[i].start;
      if (length < minFrames && (shortest < 0 || length < runs[shortest].end - runs[shortest].start)) shortest = i;
    }
    if (shortest < 0) break;
    const run = runs[shortest];
    const before = runs[shortest - 1];
    const after = runs[shortest + 1];
    if (before && (!after || before.end - before.start >= after.end - after.start)) before.end = run.end;
    else if (after) after.start = run.start;
    runs.splice(shortest, 1);
    for (let i = runs.length - 1; i > 0; i -= 1) {
      if (runs[i].speaker === runs[i - 1].speaker) {
        runs[i - 1].end = runs[i].end;
        runs.splice(i, 1);
      }
    }
    merged = true;
  }
  // Each cut falls midway through the quiet between two talkers.
  return runs.slice(1).map((run, i) => (((runs[i].end + run.start) / 2) * FRAME_SHIFT + RECEPTIVE_FIELD / 2) / RATE);
}
