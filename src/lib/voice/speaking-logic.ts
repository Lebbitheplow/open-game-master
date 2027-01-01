// Who is talking on a call, told from how loud each voice is right now.
//
// Each browser hears it for itself. The server cannot: a mesh call never
// passes through it, and on the other transport its speaker detection only
// says who took over from somebody else, so one person talking on, or a test
// tone, lit once for a moment or not at all.

// Root mean square of full scale. Speech into a browser microphone sits around
// 0.03 to 0.2; a quiet room behind its noise suppression stays under 0.005.
export const SPEAKING_LEVEL = 0.01;
// How long somebody stays lit after they were last heard, so the breath
// between two words does not blink the light.
export const SPEAKING_HOLD_MS = 600;

export function loudness(samples: ArrayLike<number>): number {
  let sum = 0;
  for (let index = 0; index < samples.length; index += 1) {
    sum += samples[index] * samples[index];
  }
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}

// Everyone talking at `now`. `lastHeard` is the meter's own memory: it is
// written here with whoever this reading heard.
export function talkers(lastHeard: Map<string, number>, readings: Iterable<readonly [string, number]>, now: number): string[] {
  const talking: string[] = [];
  for (const [userId, level] of readings) {
    if (level >= SPEAKING_LEVEL) {
      lastHeard.set(userId, now);
    }
    const heard = lastHeard.get(userId);
    if (heard !== undefined && now - heard < SPEAKING_HOLD_MS) {
      talking.push(userId);
    }
  }
  return talking.sort();
}

export function sameTalkers(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((userId, index) => userId === b[index]);
}

// Whether somebody heard talking is talking to the table. Their own browser
// hears a microphone the floor has silenced, and the table does not.
export function speaksToTable(
  peer: { userId: string; producing: boolean; muted: boolean; forceMuted: boolean },
  talking: readonly string[],
): boolean {
  return peer.producing && !peer.muted && !peer.forceMuted && talking.includes(peer.userId);
}
