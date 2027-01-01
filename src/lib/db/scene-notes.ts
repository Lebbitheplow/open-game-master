import { getDatabase, parseJson } from "@/lib/db/core";
import { normalizeSceneNotes, type SceneNotes } from "@/lib/dm/scene-notes-logic";

// The Game Master's notes for its scenes (src/lib/dm/scene-notes-logic.ts).
//
// A secret of whoever runs the story, so it is read here and never put on the
// Campaign the routes hand out.

export function getSceneNotes(campaignId: string): SceneNotes {
  const row = getDatabase()
    .prepare(`SELECT scene_notes_json FROM campaigns WHERE id = ?`)
    .get(campaignId) as { scene_notes_json?: string } | undefined;
  return normalizeSceneNotes(parseJson(row?.scene_notes_json ?? "", null));
}

export function setSceneNotes(campaignId: string, notes: SceneNotes) {
  getDatabase()
    .prepare(`UPDATE campaigns SET scene_notes_json = ? WHERE id = ?`)
    .run(JSON.stringify(notes), campaignId);
}
