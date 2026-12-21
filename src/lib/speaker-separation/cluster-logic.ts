// Grouping voice prints into the people who spoke, and recognising people
// heard before. A voice print is a short list of numbers a speaker model
// gives for a stretch of someone talking; two stretches by the same person
// point the same way. Pure, for the separator and the tests.

export type Vector = Float32Array;

export function normalise(vector: ArrayLike<number>): Vector {
  let sum = 0;
  for (let i = 0; i < vector.length; i += 1) sum += vector[i] * vector[i];
  const scale = sum > 0 ? 1 / Math.sqrt(sum) : 0;
  const out = new Float32Array(vector.length);
  for (let i = 0; i < vector.length; i += 1) out[i] = vector[i] * scale;
  return out;
}

// For unit vectors: 1 is the same direction, 0 unrelated.
export function similarity(a: Vector, b: Vector): number {
  let dot = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) dot += a[i] * b[i];
  return dot;
}

// The direction a group points, each member counted by how much speech it
// holds.
export function centroid(vectors: Vector[], weights?: number[]): Vector {
  const dim = vectors[0]?.length ?? 0;
  const sum = new Float32Array(dim);
  vectors.forEach((vector, index) => {
    const weight = weights?.[index] ?? 1;
    for (let i = 0; i < dim; i += 1) sum[i] += vector[i] * weight;
  });
  return normalise(sum);
}

export type ClusterOptions = {
  // Two groups closer than this (1 - similarity) are one person.
  threshold: number;
  // At most this many people (who was there); 0 for no limit.
  maxClusters: number;
  // More prints than this are grouped from an even sample, then the rest
  // join the nearest group: the work grows with the square of the count.
  sampleLimit: number;
};

export const DEFAULT_CLUSTERING: ClusterOptions = { threshold: 0.6, maxClusters: 0, sampleLimit: 2500 };

// Average-linkage grouping of unit vectors by cosine distance. Returns a
// group index for each vector, groups numbered from 0 in no set order.
export function agglomerate(vectors: Vector[], options: Partial<ClusterOptions> = {}): number[] {
  const { threshold, maxClusters, sampleLimit } = { ...DEFAULT_CLUSTERING, ...options };
  const total = vectors.length;
  if (total === 0) return [];
  if (total === 1) return [0];
  const picked: number[] = [];
  if (total > sampleLimit) {
    for (let i = 0; i < sampleLimit; i += 1) picked.push(Math.floor((i * total) / sampleLimit));
  } else {
    for (let i = 0; i < total; i += 1) picked.push(i);
  }
  const n = picked.length;
  const distance = new Float32Array(n * n);
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const d = 1 - similarity(vectors[picked[i]], vectors[picked[j]]);
      distance[i * n + j] = d;
      distance[j * n + i] = d;
    }
  }
  const size = new Int32Array(n).fill(1);
  const alive = new Uint8Array(n).fill(1);
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const nearest = new Int32Array(n);
  const nearestDistance = new Float32Array(n);
  const findNearest = (i: number) => {
    let best = -1;
    let bestDistance = Infinity;
    for (let j = 0; j < n; j += 1) {
      if (j === i || !alive[j]) continue;
      const d = distance[i * n + j];
      if (d < bestDistance) {
        bestDistance = d;
        best = j;
      }
    }
    nearest[i] = best;
    nearestDistance[i] = bestDistance;
  };
  for (let i = 0; i < n; i += 1) findNearest(i);
  let groups = n;
  while (groups > 1) {
    let a = -1;
    for (let i = 0; i < n; i += 1) {
      if (alive[i] && nearest[i] >= 0 && (a < 0 || nearestDistance[i] < nearestDistance[a])) a = i;
    }
    if (a < 0) break;
    const d = nearestDistance[a];
    if (d > threshold && (!maxClusters || groups <= maxClusters)) break;
    const b = nearest[a];
    // b joins a; a's distances become the size-weighted average.
    for (let k = 0; k < n; k += 1) {
      if (!alive[k] || k === a || k === b) continue;
      const merged = (size[a] * distance[a * n + k] + size[b] * distance[b * n + k]) / (size[a] + size[b]);
      distance[a * n + k] = merged;
      distance[k * n + a] = merged;
    }
    size[a] += size[b];
    alive[b] = 0;
    parent[b] = a;
    groups -= 1;
    for (let k = 0; k < n; k += 1) {
      if (!alive[k]) continue;
      if (k === a || nearest[k] === a || nearest[k] === b) {
        findNearest(k);
      } else if (distance[k * n + a] < nearestDistance[k]) {
        nearest[k] = a;
        nearestDistance[k] = distance[k * n + a];
      }
    }
  }
  const root = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r];
    return r;
  };
  const numbering = new Map<number, number>();
  const sampled = picked.map((_, i) => {
    const r = root(i);
    if (!numbering.has(r)) numbering.set(r, numbering.size);
    return numbering.get(r)!;
  });
  if (n === total) return sampled;
  // The rest join the group whose centre they are nearest.
  const members: Vector[][] = Array.from({ length: numbering.size }, () => []);
  sampled.forEach((group, i) => members[group].push(vectors[picked[i]]));
  const centres = members.map((group) => centroid(group));
  return vectors.map((vector) => nearestCentre(vector, centres));
}

export function nearestCentre(vector: Vector, centres: Vector[]): number {
  let best = 0;
  let bestSimilarity = -Infinity;
  centres.forEach((centre, index) => {
    const s = similarity(vector, centre);
    if (s > bestSimilarity) {
      bestSimilarity = s;
      best = index;
    }
  });
  return best;
}

// Rectangular assignment maximising the total score (Hungarian method).
// Returns, for each row, its column or -1.
export function bestAssignment(score: number[][]): number[] {
  const rows = score.length;
  const cols = score[0]?.length ?? 0;
  if (!rows || !cols) return new Array(rows).fill(-1);
  const n = Math.max(rows, cols);
  const top = Math.max(0, ...score.flat());
  const cost = (i: number, j: number) => top - (score[i]?.[j] ?? 0);
  const u = new Float64Array(n + 1);
  const v = new Float64Array(n + 1);
  const p = new Int32Array(n + 1);
  const way = new Int32Array(n + 1);
  for (let i = 1; i <= n; i += 1) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(n + 1).fill(Infinity);
    const used = new Uint8Array(n + 1);
    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= n; j += 1) {
        if (used[j]) continue;
        const current = cost(i0 - 1, j - 1) - u[i0] - v[j];
        if (current < minv[j]) {
          minv[j] = current;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= n; j += 1) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const answer = new Array(rows).fill(-1);
  for (let j = 1; j <= n; j += 1) {
    const i = p[j] - 1;
    if (i >= 0 && i < rows && j - 1 < cols) answer[i] = j - 1;
  }
  return answer;
}

export type KnownVoice = { id: string; print: Vector };

// Which known voice each new speaker most likely is: one person per
// speaker and one speaker per person, and only where the likeness clears
// `minimum`. Returns the known voice's id (or null) and the likeness.
export function recogniseVoices(speakers: Vector[], known: KnownVoice[], minimum: number): { id: string | null; likeness: number }[] {
  if (!known.length) return speakers.map(() => ({ id: null, likeness: 0 }));
  const score = speakers.map((speaker) => known.map((voice) => similarity(speaker, voice.print)));
  const assignment = bestAssignment(score.map((row) => row.map((s) => Math.max(0, s))));
  return assignment.map((column, row) => {
    const likeness = column >= 0 ? score[row][column] : 0;
    return column >= 0 && likeness >= minimum ? { id: known[column].id, likeness } : { id: null, likeness };
  });
}

// A voice print learnt again from a new session: the old one counts for
// the speech it was built on, up to `cap` seconds, so a voice can drift
// (a cold, a new microphone) without one session overruling many.
export function blendPrints(old: Vector | null, oldSeconds: number, next: Vector, nextSeconds: number, cap = 1800): { print: Vector; seconds: number } {
  if (!old || old.length !== next.length) return { print: normalise(next), seconds: nextSeconds };
  const weightOld = Math.min(oldSeconds, cap);
  const mixed = new Float32Array(next.length);
  for (let i = 0; i < next.length; i += 1) mixed[i] = old[i] * weightOld + next[i] * nextSeconds;
  return { print: normalise(mixed), seconds: Math.min(oldSeconds + nextSeconds, cap) };
}
