import { getDatabase, parseJson } from "@/lib/db/core";
import { textKey } from "@/lib/language/text-logic";
import { renameFencedLanguage } from "@/lib/dm/lore-fences-logic";
import { fightLine } from "@/lib/dm/encounter-template-logic";
import { withPlacedItems, type PlacedItem } from "@/lib/dm/placed-items-logic";
import { storedRace } from "@/lib/npc-race";

// The places a campaign's (or a workshop's) prep names a hand-built monster
// or a Homebrew item by NAME, rewritten under a new name in one pass: a Cast
// member's stat block, a prepared fight's roster and its reinforcement
// waves, a roll-table row that is a
// monster or an item, a shop's shelf line, an item placed on a prepared
// fight's creature, and the language a lore passage is written in.
//
// Three callers: a bundle whose monsters or items arrived renamed beside the
// importer's own (src/lib/db/workshop-bundle-shelf.ts), a campaign import
// that brought another author's monster or item in under a new name
// (src/lib/db/import-monsters.ts), and a rename in the author's own Homebrew
// or bestiary (src/lib/db/homebrew-rename.ts). Before this the first only
// rewrote stat blocks and rosters, and the others nothing, so a table row or
// a shelf line went on naming the old entry, or a different one of that name.

// Old name (any spelling textKey folds together) to the new one. `placed`:
// an item placed on a fight's creature is also held by its entry's own slug
// (placed-items-logic.ts), so an entry that is another one here is found by
// that slug, and written as the item it became.
export type PrepRenames = { monster?: Map<string, string>; item?: Map<string, string>; language?: Map<string, string>; placed?: Map<string, PlacedItem> };

const renamed = (map: Map<string, string> | undefined, name: unknown): string | null =>
  typeof name === "string" && map ? (map.get(textKey(name)) ?? null) : null;

// A fight line with its creature and its mount renamed, the rest as typed:
// a roster line takes Start a fight's shorthand ("Gloam Moth as Swarm
// Queen", "Gloam Moth cr 2", "goblin riding Gloam Moth":
// encounter-template-logic.ts fightLine), and matched whole such a line
// kept the old name, which then named nobody. Null when neither is renamed.
function renamedLine(map: Map<string, string>, line: unknown): string | null {
  if (typeof line !== "string") {
    return null;
  }
  const read = fightLine({ monster: line, count: 1 }, (words) => Boolean(storedRace(words)));
  const creature = renamed(map, read.monster);
  const mount = read.mount ? renamed(map, read.mount) : null;
  // The mount ends the line and the creature starts it, so each is found
  // from its own end, the mount first while the creature's place holds.
  const mountAt = mount && read.mount ? line.lastIndexOf(read.mount) : -1;
  let out = mountAt >= 0 && mount && read.mount ? `${line.slice(0, mountAt)}${mount}${line.slice(mountAt + read.mount.length)}` : line;
  const creatureAt = creature ? out.indexOf(read.monster) : -1;
  if (creature && creatureAt >= 0) {
    out = `${out.slice(0, creatureAt)}${creature}${out.slice(creatureAt + read.monster.length)}`;
  }
  return out === line ? null : out;
}

// The rows an import just wrote, when only those may change: the target's
// own rows that name a monster of that name meant their own.
export type PrepRows = { npcs?: string[]; encounters?: string[]; tables?: string[]; shops?: string[]; maps?: string[]; lore?: string[] };

// Rewrites one campaign's prep; returns how many rows changed.
export function renamePrepRefs(campaignId: string, renames: PrepRenames, only?: PrepRows): number {
  const { monster, item, language, placed } = renames;
  if (!monster?.size && !item?.size && !language?.size && !placed?.size) {
    return 0;
  }
  const db = getDatabase();
  const allowed = (kind: keyof PrepRows, id: string) => !only || (only[kind] ?? []).includes(id);
  let changed = 0;
  if (language?.size) {
    // A lore passage is fenced in the language it is written in
    // (src/lib/dm/lore-fences-logic.ts): on the old name, nobody read it.
    const entries = (db.prepare(`SELECT id, body FROM lore_entries WHERE campaign_id = ?`).all(campaignId) as Array<{ id: string; body: string }>).filter((row) => allowed("lore", row.id));
    for (const entry of entries) {
      const body = renameFencedLanguage(entry.body, (name) => renamed(language, name));
      if (body !== null) {
        db.prepare(`UPDATE lore_entries SET body = ? WHERE id = ?`).run(body, entry.id);
        changed += 1;
      }
    }
  }
  if (item?.size || placed?.size) {
    const fights = (db.prepare(`SELECT id, extras_json FROM encounter_templates WHERE campaign_id = ?`).all(campaignId) as Array<{ id: string; extras_json: string | null }>).filter((row) => allowed("encounters", row.id));
    for (const fight of fights) {
      const extras = parseJson<Record<string, unknown>>(fight.extras_json ?? "{}", {});
      const overrides = withPlacedItems(extras.overrides, (thing) => {
        const to = renamed(item, thing.name);
        return (thing.slug && placed?.get(thing.slug)) || (to ? { ...thing, name: to } : thing);
      });
      if (JSON.stringify(overrides) !== JSON.stringify(extras.overrides)) {
        db.prepare(`UPDATE encounter_templates SET extras_json = ? WHERE id = ?`).run(JSON.stringify({ ...extras, overrides }), fight.id);
        changed += 1;
      }
    }
  }
  if (monster?.size) {
    // Matched in code: SQLite's lower() folds ASCII only.
    const npcs = (db.prepare(`SELECT id, stat_block FROM npcs WHERE campaign_id = ? AND stat_block <> ''`).all(campaignId) as Array<{ id: string; stat_block: string }>).filter((row) => allowed("npcs", row.id));
    for (const npc of npcs) {
      const to = renamed(monster, npc.stat_block);
      if (to) {
        db.prepare(`UPDATE npcs SET stat_block = ? WHERE id = ?`).run(to, npc.id);
        changed += 1;
      }
    }
    const fights = (db.prepare(`SELECT id, enemies_json, extras_json FROM encounter_templates WHERE campaign_id = ?`).all(campaignId) as Array<{ id: string; enemies_json: string; extras_json: string | null }>).filter((row) => allowed("encounters", row.id));
    for (const fight of fights) {
      let touched = false;
      const enemies = parseJson<unknown[]>(fight.enemies_json, []).map((enemy) => {
        const to = renamedLine(monster, typeof enemy === "string" ? enemy : (enemy as { monster?: unknown } | null)?.monster);
        if (!to) return enemy;
        touched = true;
        return typeof enemy === "string" ? to : { ...(enemy as Record<string, unknown>), monster: to };
      });
      // A reinforcement wave names its creatures too (fight-event-logic.ts):
      // left on the old name, add_enemies refused the wave mid-fight.
      let extrasTouched = false;
      const extras = parseJson<Record<string, unknown>>(fight.extras_json ?? "{}", {});
      const events = Array.isArray(extras.events)
        ? (extras.events as Array<Record<string, unknown>>).map((event) => ({
            ...event,
            actions: Array.isArray(event?.actions)
              ? (event.actions as Array<Record<string, unknown>>).map((action) =>
                  action?.kind === "reinforce" && Array.isArray(action.enemies)
                    ? {
                        ...action,
                        enemies: (action.enemies as Array<Record<string, unknown>>).map((arrival) => {
                          const to = renamedLine(monster, arrival?.monster);
                          if (!to) return arrival;
                          extrasTouched = true;
                          return { ...arrival, monster: to };
                        }),
                      }
                    : action,
                )
              : event?.actions,
          }))
        : extras.events;
      // So does a job (encounter-template-logic.ts jobFor): on the old name,
      // the line it was given to had none.
      const jobs = Array.isArray(extras.jobs)
        ? (extras.jobs as Array<Record<string, unknown>>).map((entry) => {
            const to = renamedLine(monster, entry?.monster);
            if (!to) return entry;
            extrasTouched = true;
            return { ...entry, monster: to };
          })
        : extras.jobs;
      if (touched) {
        db.prepare(`UPDATE encounter_templates SET enemies_json = ? WHERE id = ?`).run(JSON.stringify(enemies), fight.id);
      }
      if (extrasTouched) {
        db.prepare(`UPDATE encounter_templates SET extras_json = ? WHERE id = ?`).run(JSON.stringify({ ...extras, events, jobs }), fight.id);
      }
      if (touched || extrasTouched) {
        changed += 1;
      }
    }
  }
  if (monster?.size) {
    // A map pin that opens a monster names it.
    const maps = (db.prepare(`SELECT id, labels_json FROM prepared_maps WHERE campaign_id = ?`).all(campaignId) as Array<{ id: string; labels_json: string }>).filter((row) => allowed("maps", row.id));
    for (const map of maps) {
      let touched = false;
      const labels = parseJson<Array<Record<string, unknown>>>(map.labels_json, []).map((label) => {
        const ref = label?.ref as { kind?: unknown; id?: unknown } | undefined;
        const to = ref?.kind === "monster" ? renamed(monster, ref.id) : null;
        if (!to || !ref) return label;
        touched = true;
        return { ...label, ref: { ...ref, id: to } };
      });
      if (touched) {
        db.prepare(`UPDATE prepared_maps SET labels_json = ? WHERE id = ?`).run(JSON.stringify(labels), map.id);
        changed += 1;
      }
    }
  }
  const tables = (db.prepare(`SELECT id, entries_json FROM roll_tables WHERE campaign_id = ?`).all(campaignId) as Array<{ id: string; entries_json: string }>).filter((row) => allowed("tables", row.id));
  for (const table of tables) {
    let touched = false;
    const entries = parseJson<Array<Record<string, unknown>>>(table.entries_json, []).map((entry) => {
      const ref = entry?.ref as { kind?: unknown; name?: unknown } | undefined;
      const map = ref?.kind === "monster" ? monster : ref?.kind === "item" ? item : undefined;
      const to = renamed(map, ref?.name);
      if (!to || !ref) return entry;
      touched = true;
      // A row that is a thing reads as its name (roll-table-logic.ts parseRowText).
      return { ...entry, text: to, ref: { ...ref, name: to } };
    });
    if (touched) {
      db.prepare(`UPDATE roll_tables SET entries_json = ? WHERE id = ?`).run(JSON.stringify(entries), table.id);
      changed += 1;
    }
  }
  if (item?.size) {
    const shops = (db.prepare(`SELECT id, stock_json, prepared_stock_json FROM shops WHERE campaign_id = ?`).all(campaignId) as Array<{ id: string; stock_json: string; prepared_stock_json: string | null }>).filter((row) => allowed("shops", row.id));
    for (const shop of shops) {
      let touched = false;
      const shelf = (json: string | null) =>
        json
          ? JSON.stringify(
              parseJson<Array<Record<string, unknown>>>(json, []).map((line) => {
                const to = renamed(item, line?.itemName);
                if (!to) return line;
                touched = true;
                return { ...line, itemName: to };
              }),
            )
          : json;
      const stock = shelf(shop.stock_json);
      const prepared = shelf(shop.prepared_stock_json);
      if (touched) {
        db.prepare(`UPDATE shops SET stock_json = ?, prepared_stock_json = ? WHERE id = ?`).run(stock, prepared, shop.id);
        changed += 1;
      }
    }
  }
  return changed;
}
