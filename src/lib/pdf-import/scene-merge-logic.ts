import type { DraftRecord } from "./draft-logic.ts";
import { fold } from "./title-words-logic.ts";

// The book's own scenes and the ones a model tells of it, as one story. The
// book's headings give the scenes in order and in its own words; the model
// says what kind each is, where it is set and who is in it. Side by side
// they are the adventure told twice, the second time out of order. Pure.

// A scene of the book: its card, and all the words it stands for.
export type ToldScene = { record: DraftRecord; text: string };

const HAPPENS = new Set(["event", "npc_moment", "encounter"]);
// Past this a chapter is several scenes, whatever its heading: what the
// model found in it are cards of their own after the chapter's.
const ONE_SCENE = 9_000;
// The share of a telling's words a text has to hold to be what it tells.
const TOLD = 0.5;

const wordsOf = (text: string) => new Set(fold(text).split(" ").filter((word) => word.length > 3));

// How much of a telling each text holds, 0 to 1. A word every text has (the
// hero's name, the lighthouse) says little of which one is told; one that
// none has is the teller's own and says nothing.
export function toldIn(telling: string, texts: string[]): number[] {
  const each = texts.map(wordsOf);
  const weights = new Map<string, number>();
  let all = 0;
  for (const word of wordsOf(telling)) {
    const held = each.filter((words) => words.has(word)).length;
    if (!held) continue;
    const weight = Math.log(1 + texts.length / held);
    weights.set(word, weight);
    all += weight;
  }
  return each.map((words) => (all ? [...weights].reduce((sum, [word, weight]) => sum + (words.has(word) ? weight : 0), 0) / all : 0));
}

// The model's cards that are left to stand beside the book's: each scene of
// the book takes the kind, place and person of the model's telling of it,
// and a telling of a scene inside a long chapter stands after its card.
// `background` is what the book itself says came before.
export function foldScenes(records: DraftRecord[], scenes: ToldScene[], background: string): DraftRecord[] {
  const texts = [...scenes.map((scene) => `${scene.record.name} ${scene.text}`), ...(background ? [background] : [])];
  const best = new Map<DraftRecord, number>();
  const after = new Map<DraftRecord, number>();
  return records.filter((record) => {
    if (record.kind !== "beat" || record.from !== "model" || !texts.length) return true;
    const shares = toldIn(`${record.name} ${String(record.data.body ?? "")}`, texts);
    const at = shares.indexOf(Math.max(...shares));
    if (shares[at] < TOLD) return true;
    const scene = scenes[at];
    // The background retold is the background; anything else the model calls
    // one is a thing the heroes learn later, and worth its card.
    if (!scene) return record.data.beatKind !== "backstory";
    if (record.data.beatKind === "backstory") return true;
    if (scene.text.length > ONE_SCENE) {
      const turn = (after.get(scene.record) ?? 0) + 1;
      after.set(scene.record, turn);
      record.data.order = Number(scene.record.data.order) + turn / 100;
      record.pages = [...scene.record.pages];
      return true;
    }
    const { data } = scene.record;
    if (shares[at] > (best.get(scene.record) ?? 0)) {
      best.set(scene.record, shares[at]);
      if (HAPPENS.has(String(record.data.beatKind))) data.beatKind = record.data.beatKind;
    }
    if (!data.place && record.data.place) data.place = record.data.place;
    if (!data.npc && record.data.npc) data.npc = record.data.npc;
    return false;
  });
}
