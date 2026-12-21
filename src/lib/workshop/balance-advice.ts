import baselines from "@/lib/workshop/balance-baselines.json";
import { adviseFeat, type FeatBaselines } from "@/lib/workshop/balance-feat-logic";
import { adviseItem, type ItemBaselines } from "@/lib/workshop/balance-item-logic";
import { adviseSpell, type SpellBaselines } from "@/lib/workshop/balance-spell-logic";
import type { BalanceAdvice } from "@/lib/workshop/balance-stats-logic";

// The balance advisor's one door for the homebrew editor: a draft of a
// spell, an item or a feat, against the comparison sets built from the
// content pack (scripts/build-balance-baselines.mjs writes the JSON beside
// this file). Shipped with the page, so the readout follows every
// keystroke and reads the same on a server with no pack.

type T = (key: string, vars?: Record<string, string | number>) => string;

export const BALANCE_BASELINES = baselines as unknown as { spells: SpellBaselines; items: ItemBaselines; feats: FeatBaselines };

export type AdvisedKind = "spell" | "item" | "feat";

export function isAdvisedKind(kind: string): kind is AdvisedKind {
  return kind === "spell" || kind === "item" || kind === "feat";
}

export function adviseHomebrew(kind: AdvisedKind, name: string, data: Record<string, unknown>, t?: T): BalanceAdvice {
  if (kind === "spell") return adviseSpell(data, BALANCE_BASELINES.spells, t);
  if (kind === "item") return adviseItem(data, name, BALANCE_BASELINES.items, t);
  return adviseFeat(data, BALANCE_BASELINES.feats, t);
}
