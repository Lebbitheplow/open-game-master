import { z } from "zod";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { PlayerMapView } from "@/lib/battlemap/view-types";

// A key in the view's own catalogue. No URLs, filenames, commands or labels.
const styleId = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const sheetIds = z.array(z.string().trim().min(1).max(60)).min(1).max(128);
export const pcStylesSchema = z.array(z.object({
  id: styleId,
  races: sheetIds.optional(),
  classes: sheetIds.optional(),
  genders: z.array(z.enum(["", "Female", "Male", "Nonbinary"])).min(1).max(4).optional(),
}).strict()).min(1).max(64).refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length,
  "Each style in a board view needs its own id.");

const tokenKey = z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/);
export const pcStyleChoice = z.object({
  mapId: tokenKey,
  tokenId: tokenKey,
  revision: z.string().regex(/^[a-f0-9]{32}$/),
  styleId: styleId.nullable(),
}).strict();

export type StyleChoice = z.infer<typeof pcStyleChoice>;
export type StyleView = { addonId: string; viewId: string; addonVersion: string };
export type StyleOffer = { tokenId: string; revision: string; ids: string[] };
export type PcStyles = StyleView & { tokens: Record<string, string>; offer?: StyleOffer };

export function fittingStyles(styles: z.infer<typeof pcStylesSchema>, sheet: CharacterSheet): string[] {
  return styles.filter((entry) =>
    (!entry.races || entry.races.includes(sheet.race)) &&
    (!entry.classes || entry.classes.includes(sheet.class)) &&
    (!entry.genders || entry.genders.includes(sheet.gender))
  ).map(({ id }) => id);
}

// Allies can keep a marker in the fog. A marker alone never reveals a look.
export function showsStyle(view: PlayerMapView, token: PlayerMapView["tokens"][number]): boolean {
  return token.kind === "pc" && !token.hidden && (view.fullVision || (
    view.visible.includes(token.y * view.width + token.x) && !view.unseen?.includes(token.refId)
  ));
}

export function stylesFor(view: PlayerMapView, board: StyleView): PcStyles | undefined {
  return view.pcStyles?.find((entry) => entry.addonId === board.addonId &&
    entry.viewId === board.viewId && entry.addonVersion === board.addonVersion);
}

// Rechecked by the server against its current projection. A stale menu
// cannot follow a switch of seat, board, addon version or character.
export function offeredStyle(view: PlayerMapView, board: StyleView, choice: StyleChoice): boolean {
  const offer = stylesFor(view, board)?.offer;
  return Boolean(offer && view.mapId === choice.mapId && view.myTokenId === choice.tokenId &&
    offer.tokenId === choice.tokenId && offer.revision === choice.revision &&
    (choice.styleId === null || offer.ids.includes(choice.styleId)));
}
