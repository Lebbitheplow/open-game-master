// The TV view shows the table's view of the fight, whoever's seat opened it.
// A player's screen is never sent a hidden creature or a monster's numbers,
// but the GM often drives the TV from their own seat, and their stream
// carries both, marked, because they are the one hiding them. These strip
// what the players' own projection would not have (encounter-view.ts), so a
// GM's TV shows exactly what a player's would.
//
// Pure: the TV page applies them in the browser.
import type { PublicEncounter } from "@/lib/db/encounter-view";
import type { FxEvent } from "@/lib/battlemap/fx-plan";

export function tableEncounter(encounter: PublicEncounter | null | undefined): PublicEncounter | null {
  if (!encounter) {
    return null;
  }
  const kept = encounter.order.map((entry, at) => ({ entry, at })).filter(({ entry }) => !entry.hidden);
  // The pointer stays on the same combatant, or the next one the table sees.
  const pointer = kept.findIndex(({ at }) => at >= encounter.turnIndex);
  const shown: PublicEncounter = {
    ...encounter,
    turnIndex: pointer < 0 ? 0 : pointer,
    order: kept.map(({ entry }) => {
      const plain = { ...entry };
      delete plain.initiative;
      return plain;
    }),
    enemies: encounter.enemies
      .filter((enemy) => !enemy.hidden)
      .map((enemy) => {
        const plain = { ...enemy };
        delete plain.currentHp;
        delete plain.maxHp;
        delete plain.ac;
        delete plain.initiative;
        delete plain.legendary;
        delete plain.actions;
        return plain;
      }),
  };
  delete shown.staged;
  delete shown.enemiesDue;
  delete shown.companionTurn;
  return shown;
}

// The board itself is asked for as the table sees it (battle-map/route.ts
// `?table=1`): GM-only markers, door states and unfound traps never reach
// the TV. This stays for an older host, which answers that as it answers any
// GM, so its TV keeps at least its hidden creatures off the screen.
export function tableTokens<T extends { hidden: boolean }>(tokens: T[]): T[] {
  return tokens.filter((token) => !token.hidden);
}

// An area effect as the table sees it: the GM's seat is sent every creature
// the blast caught, and one the GM hides would have its save called out over
// an empty square (area-fx-view.ts marks them).
export function tableFx(events: FxEvent[]): FxEvent[] {
  return events.map((fx) => {
    const hides = new Set(fx.tableHides ?? []);
    if (!hides.size || !Array.isArray(fx.to) || !Array.isArray(fx.toTokenId)) {
      return fx;
    }
    const ids = fx.toTokenId;
    const shown = <T>(row: T[]): T[] => row.filter((_, index) => !hides.has(ids[index]));
    const plain: FxEvent = {
      ...fx,
      to: shown(fx.to),
      toTokenId: shown(ids),
      ...(fx.outcomes ? { outcomes: shown(fx.outcomes) } : {}),
      ...(fx.amounts ? { amounts: shown(fx.amounts) } : {}),
      ...(fx.landings ? { landings: shown(fx.landings) } : {}),
    };
    delete plain.tableHides;
    if (fx.fromTokenId && hides.has(fx.fromTokenId)) {
      delete plain.from;
      delete plain.fromTokenId;
      delete plain.spell;
    }
    return plain;
  });
}
