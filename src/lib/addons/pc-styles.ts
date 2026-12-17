import { createHash, randomUUID } from "node:crypto";
import { listInstalledAddons } from "@/lib/addons/installed";
import { fittingStyles, offeredStyle, showsStyle, type PcStyles, type StyleChoice, type StyleView } from "@/lib/addons/pc-style-logic";
import type { PlayerMapView } from "@/lib/battlemap/view-types";
import { getDatabase, parseJson } from "@/lib/db/core";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// Keep this data out of the character model. Only this viewer's board
// projection may carry a look, and only the matching view gets it.
type Saved = Record<string, { id: string | null; revision: string }>;
function saved(raw?: string): Saved {
  const value = parseJson<Saved>(raw, {});
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

export function boardPcStyles(
  campaignId: string, userId: string, view: PlayerMapView, sheets: Map<string, CharacterSheet>,
): PcStyles[] {
  if (view.board !== "fight") return [];
  const boards = listInstalledAddons().flatMap((addon) => {
    if (addon.status !== "ready" || !addon.manifest) return [];
    const { id: addonId, version: addonVersion, contributes } = addon.manifest;
    return contributes.boardViews.flatMap((board) =>
      board.pcStyles && (!board.needsViewData || view.addonView?.addonId === addonId)
        ? [{ addonId, addonVersion, viewId: board.id, choices: board.pcStyles }] : []);
  });
  if (!boards.length) return [];
  const rows = getDatabase().prepare(
    "SELECT id, board_styles_json FROM character_sheets WHERE campaign_id = ? AND COALESCE(is_companion, 0) = 0",
  ).all(campaignId) as { id: string; board_styles_json: string }[];
  const looks = new Map(rows.map((row) => [row.id, saved(row.board_styles_json)]));
  const shown = view.tokens.filter((token) => showsStyle(view, token));
  const out: PcStyles[] = [];
  for (const { choices, ...board } of boards) {
    const styles: PcStyles = { ...board, tokens: {} };
    for (const token of shown) {
      const sheet = sheets.get(token.refId);
      if (!sheet || sheet.isCompanion) continue;
      const ids = fittingStyles(choices, sheet);
      if (!ids.length) continue;
      const current = looks.get(sheet.id)?.[`${board.addonId}:${board.viewId}`];
      if (current?.id && ids.includes(current.id)) styles.tokens[token.id] = current.id;
      // "mine" also follows a borrowed hero, whose look is still its owner's.
      if (token.id === view.myTokenId && token.mine && sheet.userId === userId) {
        const revision = createHash("sha256").update(JSON.stringify([
          board, view.mapId, token.id, userId, sheet.id, sheet.race, sheet.class, sheet.gender, ids, current,
        ])).digest("hex").slice(0, 32);
        styles.offer = { tokenId: token.id, ids, revision };
      }
    }
    if (styles.offer || Object.keys(styles.tokens).length) out.push(styles);
  }
  return out;
}

// Called inside the transaction that rebuilt the offer. Clearing keeps
// a fresh revision too, so a delayed request cannot undo a reset.
export function savePcStyle(
  view: PlayerMapView, sheet: CharacterSheet, board: StyleView, choice: StyleChoice,
): boolean {
  if (!offeredStyle(view, board, choice)) return false;
  const db = getDatabase();
  const row = db.prepare("SELECT board_styles_json FROM character_sheets WHERE id = ?").get(sheet.id) as
    { board_styles_json: string } | undefined;
  if (!row) return false;
  const values = saved(row.board_styles_json);
  const key = `${board.addonId}:${board.viewId}`;
  if (!Object.hasOwn(values, key) && Object.keys(values).length >= 64) return false;
  values[key] = { id: choice.styleId, revision: randomUUID() };
  return db.prepare("UPDATE character_sheets SET board_styles_json = ? WHERE id = ? AND user_id = ? AND COALESCE(is_companion, 0) = 0")
    .run(JSON.stringify(values), sheet.id, sheet.userId).changes === 1;
}
