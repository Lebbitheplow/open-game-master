// A GM's own starters: a shop, a prepared fight, a roll table, a person or
// a place they made, saved to start the next one from (Homebrewery's
// snippets, done as OGM's starters). Each is stored in the shape of a
// ready-made one of its kind (fights-and-people.ts, shops-and-tables.ts,
// places.ts), so the picker fills a form from either the same way, and the
// "Yours" rows need no reader of their own.
//
// Pure: the route validates with these schemas, the forms build with the
// helpers, the tests import both.

import { z } from "zod";
import { parseRoster } from "../../dm/encounter-template-logic.ts";
import type { FightStarter, PersonStarter } from "./fights-and-people.ts";
import type { PlaceStarter } from "./places.ts";
import type { ShopStarter, TableStarter } from "./shops-and-tables.ts";

export const SAVED_STARTER_KINDS = ["fight", "person", "shop", "table", "place"] as const;
export type SavedStarterKind = (typeof SAVED_STARTER_KINDS)[number];

export const STARTER_NAME_MAX = 80;
// Enough for a GM's habits, few enough that the picker stays a list.
export const SAVED_STARTERS_PER_KIND = 50;

const text = (max: number) => z.string().trim().max(max);
const axis = z.number().int().min(-3).max(3);

const fight = z.object({
  level: z.number().int().min(1).max(20).default(1),
  enemies: z.array(z.object({ monster: text(80).min(1), count: z.number().int().min(1).max(20) })).min(1).max(8),
  battlefield: text(300).default(""),
  scene: text(40).default(""),
  notes: text(2000).default(""),
});

const person = z.object({
  role: text(80).default(""),
  attitude: z.enum(["hostile", "indifferent", "friendly"]).default("indifferent"),
  trait: text(300).default(""),
  scene: text(300).default(""),
  session: text(300).default(""),
  ambition: text(300).default(""),
  personality: z
    .object({ drive: axis, diligence: axis, boldness: axis, warmth: axis, empathy: axis, composure: axis })
    .default({ drive: 0, diligence: 0, boldness: 0, warmth: 0, empathy: 0, composure: 0 }),
  statBlock: text(80).optional(),
});

const shop = z.object({
  about: text(200).default(""),
  kind: z.enum(["general", "smith", "apothecary", "outfitter", "curiosities"]).default("general"),
  size: z.enum(["hamlet", "village", "town", "city"]).default("village"),
  stock: z.array(z.object({ itemName: text(80).min(1), qty: z.number().int().min(0).max(999), priceCp: z.number().int().min(0).max(100_000_000) })).max(60).default([]),
});

const table = z.object({
  rows: z.array(text(300).min(1)).min(1).max(100),
});

const place = z.object({
  blurb: text(300).default(""),
});

const BODIES = { fight, person, shop, table, place } as const;

export const savedStarterInput = z.object({
  kind: z.enum(SAVED_STARTER_KINDS),
  name: text(STARTER_NAME_MAX).min(1),
  // The kind's own fields, checked below by kind.
  starter: z.record(z.string(), z.unknown()),
});

export type SavedStarterBody = {
  fight: Omit<FightStarter, "id" | "name">;
  person: Omit<PersonStarter, "id" | "label">;
  shop: Omit<ShopStarter, "id" | "name">;
  table: Omit<TableStarter, "id" | "name">;
  place: Omit<PlaceStarter, "id" | "name">;
};

export type SavedStarter<K extends SavedStarterKind = SavedStarterKind> = {
  id: string;
  kind: K;
  name: string;
  starter: SavedStarterBody[K];
  createdAt: string;
  updatedAt: string;
};

// A kind's fields read as the picker will use them, or why they cannot be.
export function readStarterBody<K extends SavedStarterKind>(kind: K, raw: unknown): { ok: true; body: SavedStarterBody[K] } | { ok: false; error: string } {
  const parsed = BODIES[kind].safeParse(raw ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.join(".") || "it";
    return { ok: false, error: `That ${KIND_WORDS[kind]} cannot be saved as a starter: ${where} ${issue?.message ?? "is not valid"}.` };
  }
  return { ok: true, body: parsed.data as SavedStarterBody[K] };
}

const KIND_WORDS: Record<SavedStarterKind, string> = {
  fight: "fight",
  person: "person",
  shop: "shop",
  table: "table",
  place: "place",
};

// The saved starter in the shape of a ready-made one of its kind, with the
// name the GM gave it where that kind keeps its name, so the picker's
// describe and fill read it exactly as they read a ready-made one.
export function asReadyMade(saved: SavedStarter): Record<string, unknown> {
  const nameKey = saved.kind === "person" ? "label" : "name";
  return { ...saved.starter, id: `yours:${saved.id}`, [nameKey]: saved.name };
}

// ---- building one from what the GM made ----

// A roll table's editor text as a starter's rows.
export function tableStarterRows(text: string): string[] {
  return String(text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 100);
}

// A person in the forge as a starter: who they are and what they want,
// never their name, their place or their ties, which are the next one's to
// be given. Null while the form says nothing worth keeping.
export function personStarterOf(draft: {
  role: string;
  attitude: string;
  trait: string;
  personality: Record<string, number> | null;
  goals: { scene?: string; session?: { text?: string }; ambition?: string };
  statBlock: string;
}): Record<string, unknown> | null {
  const body = {
    role: draft.role.trim(),
    attitude: ["hostile", "indifferent", "friendly"].includes(draft.attitude) ? draft.attitude : "indifferent",
    trait: draft.trait.trim(),
    scene: (draft.goals.scene ?? "").trim(),
    session: (draft.goals.session?.text ?? "").trim(),
    ambition: (draft.goals.ambition ?? "").trim(),
    ...(draft.personality ? { personality: draft.personality } : {}),
    ...(draft.statBlock.trim() ? { statBlock: draft.statBlock.trim() } : {}),
  };
  return body.role || body.trait || body.scene || body.ambition ? body : null;
}

// A prepared fight's form as a starter: its roster, ground and plan.
export function fightStarterOf(draft: { enemies: string; battlefield: string; scene: string; notes: string }): Record<string, unknown> | null {
  const enemies = parseRoster(draft.enemies).filter((row) => row.monster);
  if (!enemies.length) return null;
  return { level: 1, enemies: enemies.slice(0, 8), battlefield: draft.battlefield.trim(), scene: draft.scene.trim(), notes: draft.notes.trim() };
}

// A shop's kind, size and shelf as a starter.
export function shopStarterOf(draft: { kind: string; size: string }, stock: ReadonlyArray<{ itemName: string; qty: number; priceCp: number }>): Record<string, unknown> | null {
  const shelf = stock.filter((line) => line.itemName.trim()).slice(0, 60).map(({ itemName, qty, priceCp }) => ({ itemName: itemName.trim(), qty, priceCp }));
  return { about: "", kind: draft.kind, size: draft.size, stock: shelf };
}
