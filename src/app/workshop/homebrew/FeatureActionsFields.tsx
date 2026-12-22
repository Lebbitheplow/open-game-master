"use client";

import { ChoiceOptionList } from "@/app/workshop/homebrew/ChoiceOptionList";
import { MechGroup } from "@/app/workshop/homebrew/MechGroup";
import { ActionFields, type ActionContext } from "@/app/workshop/homebrew/ActionFields";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { ACTION_LIMITS } from "@/lib/srd/feature-actions";
import { checkFeatureAction } from "@/lib/srd/feature-actions-check";
import { describeAction } from "@/lib/srd/feature-action-words";
import { PUBLISHED_POINT_POOLS } from "@/lib/srd/feature-action-presets";
import type { Data } from "@/app/workshop/homebrew/draft";

// A feature's actions, for every workshop editor that writes a feature (a
// feat, a background's feature, a species' trait, a class's or subclass's
// row, an option pool's option) and a magic item: each a card at the table
// the player plays as a spell or an attack, built from what the engine
// resolves (src/lib/srd/feature-actions.ts). Closed until opened, like the
// "Limited use" and "Always on" blocks beside it; shown only where the host
// keeps the field (an older one drops it unread on save).

type Props = {
  value: unknown;
  onChange: (actions: Data[] | undefined) => void;
  // Whether the feature has uses an action may spend (an item: charges).
  canSpendUses: boolean;
  item?: boolean;
  // The entry's own features with uses, whose points an action may spend.
  counters?: ActionContext["counters"];
};

export function FeatureActionsFields({ value, onChange, canSpendUses, item = false, counters = [] }: Props) {
  const t = useT();
  const offered = hostOffers(useCapabilities(), "featureActions");
  if (!offered) return null;
  const actions = Array.isArray(value) ? (value as Data[]) : [];
  const context: ActionContext = { canSpendUses, item, counters: [...counters, ...PUBLISHED_POINT_POOLS.map((pool) => ({ id: pool.id, label: t(pool.label) }))] };
  const summary = actions.length
    ? actions.map((action) => String(action.name ?? "").trim()).filter(Boolean).join(", ") || t("{count} actions", { count: actions.length })
    : t("none: words for the GM");
  return (
    <div data-feature-actions>
      <MechGroup title={t("Actions")} summary={summary} open={false}>
        <div className="col-span-2 space-y-2 sm:col-span-4">
          <p className="text-[11px] text-stone-400">{t("Each action is a card at the table, played like a spell or an attack: the server rolls it, spends its cost and lays what it does.")}</p>
          <ChoiceOptionList
            options={actions}
            putOptions={(next) => onChange(next.length ? next : undefined)}
            renderFields={(action, put) => <ActionFields action={action} put={put} context={context} />}
            summary={(action) => {
              const checked = checkFeatureAction({ ...action, name: String(action.name ?? "").trim() || "This action" });
              return "ok" in checked ? describeAction(checked.ok, { t }).slice(0, 1).concat(describeAction(checked.ok, { t }).slice(3, 4)).join("; ") : t("not finished");
            }}
            attr="action"
            limits={{ options: ACTION_LIMITS.perFeature, minOptions: 0, name: ACTION_LIMITS.name }}
            placeholder={t("Searing Lash")}
            labels={{ list: t("Actions"), newName: t("New action's name"), add: t("Add action"), first: t("Name an action to add it") }}
          />
        </div>
      </MechGroup>
    </div>
  );
}
