// An area of several cubes laid side by side (Fire Storm, SRD 5.1: "up to ten
// 10-foot cubes, which you can arrange as you wish. Each cube must have at
// least one face adjacent to the face of another cube"): the cubes a pick on
// the board lays, and whether some arrangement of them holds the creatures a
// call names. Read as one cube, the storm caught whoever stood in the first
// ten feet of it.
//
// Pure, for the Hand's preview (hand-area.ts, through area-shape.ts
// blastCells) and the engine's catch (src/lib/dm/aoe-shape.ts) alike.
import type { XY } from "@/lib/battlemap/types";

type Size = { width: number; height: number };

// The first square of each cube a pick lays. The square picked starts the
// first cube and `toward` lies in the last: the block between the two when
// the cubes fill it, else as many as there are in a chain of steps toward it.
// With no second square, the widest square block the cubes fill, around the
// point.
export function cubeRun(at: XY, toward: XY | undefined, cubes: number, side: number): XY[] {
  if (!toward) {
    const wide = Math.floor(Math.sqrt(cubes));
    const back = Math.floor((wide - 1) / 2);
    return Array.from({ length: wide * wide }, (_, index) => ({
      x: at.x + ((index % wide) - back) * side,
      y: at.y + (Math.floor(index / wide) - back) * side,
    }));
  }
  const across = Math.floor((toward.x - at.x) / side);
  const down = Math.floor((toward.y - at.y) / side);
  const [sx, sy] = [Math.sign(across), Math.sign(down)];
  const [wide, high] = [Math.abs(across) + 1, Math.abs(down) + 1];
  const cube = (x: number, y: number) => ({ x: at.x + x * sx * side, y: at.y + y * sy * side });
  if (wide * high <= cubes) {
    return Array.from({ length: wide * high }, (_, index) => cube(index % wide, Math.floor(index / wide)));
  }
  const run = [cube(0, 0)];
  let [x, y] = [0, 0];
  while (run.length < cubes && (x < wide - 1 || y < high - 1)) {
    // The step that keeps the chain nearest the straight way there.
    if (y >= high - 1 || (x < wide - 1 && (x + 1) * (high - 1) <= (y + 1) * (wide - 1))) x += 1;
    else y += 1;
    run.push(cube(x, y));
  }
  return run;
}

// Past this many creatures apart the search below grows too large to run as
// a tool call is judged; the nearest is joined to the storm one at a time.
const EXACT = 8;

// Whether `cubes` cubes of `side` squares, each touching another by a face,
// can reach every group of cells (the squares each creature stands on): the
// smallest connected set of cubes over all of them, by the usual search over
// which of them a set already holds.
export function cubesReach(map: Size, groups: number[][], cubes: number, side: number): boolean {
  const wide = map.width + side;
  const total = wide * (map.height + side);
  // A cube is known by its first square, which may lie up to a side off the
  // board's top or left.
  const holding = groups.map((cells) => {
    const found = new Set<number>();
    for (const cell of cells) {
      const [x, y] = [cell % map.width, Math.floor(cell / map.width)];
      for (let dy = 0; dy < side; dy += 1) for (let dx = 0; dx < side; dx += 1) found.add((y - dy + side) * wide + (x - dx + side));
    }
    return [...found].filter((node) => node < total);
  });
  const steps: XY[] = [];
  for (let slip = 1 - side; slip < side; slip += 1) steps.push({ x: side, y: slip }, { x: -side, y: slip }, { x: slip, y: side }, { x: slip, y: -side });
  const grow = (cost: Uint8Array) => {
    for (let spent = 1; spent < cubes; spent += 1) {
      for (let node = 0; node < total; node += 1) {
        if (cost[node] !== spent) continue;
        const [x, y] = [node % wide, Math.floor(node / wide)];
        for (const step of steps) {
          const [nx, ny] = [x + step.x, y + step.y];
          if (nx < 0 || ny < 0 || nx >= wide || ny >= map.height + side) continue;
          const next = ny * wide + nx;
          if (cost[next] > spent + 1) cost[next] = spent + 1;
        }
      }
    }
    return cost;
  };
  const from = (nodes: number[]) => {
    const cost = new Uint8Array(total).fill(255);
    for (const node of nodes) cost[node] = 1;
    return grow(cost);
  };
  if (holding.length > EXACT) {
    return joinedOneByOne(holding, from, steps, wide, cubes);
  }
  const best: Uint8Array[] = [];
  const all = (1 << holding.length) - 1;
  for (let held = 1; held <= all; held += 1) {
    const only = 31 - Math.clz32(held);
    if (held === 1 << only) {
      best[held] = from(holding[only]);
      continue;
    }
    const cost = new Uint8Array(total).fill(255);
    for (let part = (held - 1) & held; part > held - part; part = (part - 1) & held) {
      const [one, other] = [best[part], best[held ^ part]];
      for (let node = 0; node < total; node += 1) {
        const sum = one[node] + other[node] - 1;
        if (sum <= cubes && sum < cost[node]) cost[node] = sum;
      }
    }
    best[held] = grow(cost);
  }
  return best[all].some((cost) => cost <= cubes);
}

// The same question answered by joining the nearest creature to the cubes
// already laid until none is left out.
function joinedOneByOne(holding: number[][], from: (nodes: number[]) => Uint8Array, steps: XY[], wide: number, cubes: number): boolean {
  return holding[0].some((start) => {
    const laid = new Set([start]);
    const left = holding.slice(1).filter((nodes) => !nodes.includes(start));
    while (left.length) {
      const cost = from([...laid]);
      const reach = left.map((nodes) => nodes.reduce((near, node) => (cost[node] < cost[near] ? node : near), nodes[0]));
      const nearest = reach.reduce((pick, node, index) => (cost[node] < cost[reach[pick]] ? index : pick), 0);
      if (laid.size + cost[reach[nearest]] - 1 > cubes) return false;
      for (let node = reach[nearest]; !laid.has(node); ) {
        laid.add(node);
        node = steps.map((step) => node + step.y * wide + step.x).find((next) => cost[next] === cost[node] - 1) ?? start;
      }
      for (let index = left.length - 1; index >= 0; index -= 1) if (left[index].some((node) => laid.has(node))) left.splice(index, 1);
    }
    return laid.size <= cubes;
  });
}
