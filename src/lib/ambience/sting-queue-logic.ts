// The one-shot sounds a seat has been sent and has still to play.
//
// There was one slot for them, so of two that arrived together only the last
// was heard: a potion is drunk and heals in the same instant, and the drink
// was lost. They queue instead, a breath apart.

export type Sting = {
  cue: string;
  // When the server played it, which picks the recording (player.ts).
  at: number;
  // Its place in the order of arrival on this device.
  n: number;
  // Played by this device alone, by its own clock: the your-turn chime, and a
  // pop scare's scream as its picture lands.
  own?: boolean;
};

const KEPT = 8;

export function withSting(queue: readonly Sting[], sting: Omit<Sting, "n">): Sting[] {
  return [...queue.slice(1 - KEPT), { ...sting, n: (queue.at(-1)?.n ?? 0) + 1 }];
}

// An event this much older than one already heard is a replay after a
// reconnect, and its moment is gone.
const REPLAY_MS = 5_000;
const BREATH_MS = 280;
// Four blows and a death in one instant are a noise, not five sounds.
const TOGETHER = 3;

export type HeardTo = { n: number; at: number };

// What to play now and how long from now each one starts. The same sound
// twice in one instant is one sound. This device's own goes first and is
// never the one left out: a scare's scream belongs to its picture, and the
// sounds that came with it can wait a breath.
export function dueStings(queue: readonly Sting[], heard: HeardTo): { play: Array<{ cue: string; at: number; wait: number }>; heard: HeardTo } {
  const fresh = queue.filter((sting) => sting.n > heard.n);
  const live = fresh.filter((sting) => sting.own || sting.at >= heard.at - REPLAY_MS);
  const once = live.filter((sting, index) => live.findIndex((other) => other.cue === sting.cue) === index);
  const play = [...once.filter((sting) => !sting.own), ...once.filter((sting) => sting.own)]
    .slice(-TOGETHER)
    .sort((one, other) => Number(other.own ?? false) - Number(one.own ?? false))
    .map(({ cue, at }, index) => ({ cue, at, wait: index * BREATH_MS }));
  return {
    play,
    heard: {
      n: Math.max(heard.n, ...fresh.map((sting) => sting.n)),
      at: Math.max(heard.at, ...live.filter((sting) => !sting.own).map((sting) => sting.at)),
    },
  };
}
