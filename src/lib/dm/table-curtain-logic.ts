// The standby screen's record as the screens read it (table-curtain.ts
// publishes it). No database here: the stream hook reads it in the browser.

export type TableCurtain = { at: number; by: string };

export function curtainFrom(payload: unknown): TableCurtain | null {
  const value = payload as { down?: unknown; at?: unknown; by?: unknown } | null;
  if (!value || value.down !== true) {
    return null;
  }
  const at = Number(value.at);
  return { at: Number.isFinite(at) ? at : Date.now(), by: typeof value.by === "string" ? value.by : "" };
}
