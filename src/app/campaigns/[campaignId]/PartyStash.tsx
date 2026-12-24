"use client";

import { ChevronRight } from "lucide-react";
import { useRef, useState } from "react";
import { elsewherePlace } from "@/app/campaigns/[campaignId]/ElsewhereBadge";
import { CoinField, coinsCopper, ItemPicker, NO_COINS, pickedLines, type Coins, type Picked } from "@/app/campaigns/[campaignId]/PackPickers";
import { KitButton, PanelError } from "@/app/campaigns/[campaignId]/PanelKit";
import { useStashWindowOpened } from "@/app/campaigns/[campaignId]/stash-window";
import { Dialog } from "@/components/ui/Dialog";
import { GameIcon } from "@/components/ui/GameIcon";
import { CountPop } from "@/components/ui/Reveal";
import { Select } from "@/components/ui/Select";
import { heroFell } from "@/lib/characters/fallen-logic";
import type { PartyState } from "@/lib/dm/party-logic";
import { borrows } from "@/lib/lent-character-logic";
import { useLocale, useT, useTp } from "@/lib/locale";
import { borrowedCharacters, ownedCharacters } from "@/lib/player-characters";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { formatPrice, purseCopper } from "@/lib/srd/currency";

// The party stash (issue #1593): what the party carries together, the shared
// pack and the common purse, as one line of the Party panel and one window.
// The record reached every screen and nothing drew it, so a player had to ask
// the GM what was in it. Things move at once and wake no storyteller
// (POST /party/stash); every seat's copy follows by party_updated.

type Props = {
  campaignId: string;
  party: PartyState;
  sheets: CharacterSheet[];
  meUserId: string;
  // The hero this player has in play, the one the window opens on.
  activeSheetId: string;
  // This seat runs the game: it moves things for any character, at any time.
  runsTable: boolean;
  inCombat: boolean;
};

export function PartyStash(props: Props) {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const { copper, inventory } = props.party;
  const holds = [
    ...(copper > 0 ? [formatPrice(copper, " ", locale)] : []),
    ...(inventory.length ? [tp("{count} item", "{count} items", { count: inventory.length })] : []),
  ].join(", ");
  return (
    <>
      <button
        type="button"
        data-party-stash=""
        onClick={() => setOpen(true)}
        className="panel motion-press flex min-h-12 w-full items-center gap-2.5 rounded-xl p-3 text-left transition-colors duration-200 hover:border-amber-500/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60"
      >
        <GameIcon icon={{ kind: "glyph", key: "coin-purse" }} size="size-7" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-stone-100">{t("Party stash")}</span>
          <CountPop value={holds} className="block text-xs text-stone-400">
            {holds || t("Nothing in it yet")}
          </CountPop>
        </span>
        <ChevronRight className="size-4 shrink-0 text-stone-400" aria-hidden="true" />
      </button>
      {open ? <StashDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

const NOTHING = { put: {} as Picked, take: {} as Picked, putCoins: NO_COINS as Coins, takeCoins: NO_COINS as Coins };

function StashDialog({ campaignId, party, sheets, meUserId, activeSheetId, runsTable, inCombat, onClose }: Props & { onClose: () => void }) {
  const t = useT();
  const locale = useLocale();
  useStashWindowOpened();
  const common = t("Common purse: {purse}", { purse: formatPrice(party.copper, " ", locale) });
  const choices = (runsTable ? sheets.filter((sheet) => !sheet.summon) : [...ownedCharacters(sheets, meUserId), ...borrowedCharacters(sheets, meUserId)]).filter((sheet) => !heroFell(sheet));
  const [chosenId, setChosenId] = useState(activeSheetId);
  const sheet = choices.find((entry) => entry.id === chosenId) ?? choices[0];
  const [picks, setPicks] = useState(NOTHING);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [moved, setMoved] = useState(false);
  const body = useRef<HTMLDivElement>(null);

  const pick = (part: Partial<typeof NOTHING>) => {
    setPicks((now) => ({ ...now, ...part }));
    setError("");
    setMoved(false);
  };

  // Why nothing moves now, as the server would answer (the stash route); it
  // answers for a table on a break too, which this panel does not know.
  const away = sheet && !runsTable && elsewherePlace(party.away, sheet.id, sheets) !== null;
  const held = !sheet
    ? t("You have no character here to move things for.")
    : runsTable
      ? ""
      : inCombat
        ? t("Nothing moves in or out of the stash while a fight is on.")
        : away
          ? t("{name} is away from the party, and the stash is with the others.", { name: sheet.name })
          : sheet.currentHp <= 0 && !sheet.wildShape
            ? t("{name} cannot reach the stash right now.", { name: sheet.name })
            : "";
  const takeOnly = Boolean(sheet && !runsTable && borrows(sheet, meUserId));

  const put = sheet && !takeOnly ? pickedLines(sheet.equipment, picks.put) : [];
  const take = pickedLines(party.inventory, picks.take);
  const putCp = takeOnly ? 0 : coinsCopper(picks.putCoins);
  const takeCp = coinsCopper(picks.takeCoins);
  const short = takeCp > party.copper || Boolean(sheet && putCp > purseCopper(sheet));
  const puts = put.length > 0 || putCp > 0;
  const takes = take.length > 0 || takeCp > 0;

  async function move() {
    if (!sheet) return;
    // The button goes dead under whoever pressed it, and focus would drop out
    // of the window's contents: a keyboard starts again from its top instead.
    body.current?.focus({ preventScroll: true });
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/party/stash`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterId: sheet.id, put, putCp, take, takeCp }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setError(data.error || t("Could not move that."));
        return;
      }
      setPicks(NOTHING);
      setMoved(true);
    } catch {
      setError(t("Could not reach the server.", { context: "table.unreachable" }));
    } finally {
      setBusy(false);
    }
  }

  const side = "min-w-0 space-y-3 rounded-lg border border-stone-700/60 bg-stone-900/40 p-3";
  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())} title={t("Party stash")} icon={<GameIcon icon={{ kind: "glyph", key: "coin-purse" }} size="size-7" />} width="w-[min(94vw,46rem)]">
      <div ref={body} tabIndex={-1} className="outline-none" data-party-stash-window="">
        {choices.length > 1 ? (
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-stone-300">
            <span>{t("Moving things for")}</span>
            <Select
              value={sheet?.id ?? ""}
              onChange={(id) => {
                setChosenId(id);
                pick({ put: {}, putCoins: NO_COINS });
              }}
              options={choices.map((entry) => ({ value: entry.id, label: entry.name }))}
              label={t("Moving things for")}
            />
          </div>
        ) : null}
        {held ? (
          <p role="status" className="reveal mb-3 rounded-lg border border-amber-600/40 bg-amber-950/20 px-3 py-2 text-sm text-amber-100">
            {held}
          </p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <section aria-label={t("Party")} data-stash-side="party" className={side}>
            <h3 className="font-display text-sm text-amber-100">{t("Party")}</h3>
            <ItemPicker items={party.inventory} picked={picks.take} onChange={(next) => pick({ take: next })} title={t("Shared pack")} empty={t("Nothing in it yet")} disabled={Boolean(held)} />
            {held ? <Purse words={common} /> : <CoinField who={t("The party")} purse={party.copper} value={picks.takeCoins} onChange={(next) => pick({ takeCoins: next })} title={common} />}
          </section>
          {sheet ? (
            <section aria-label={sheet.name} data-stash-side="mine" className={side}>
              <h3 className="font-display text-sm text-amber-100">{sheet.name}</h3>
              {takeOnly ? (
                <p className="text-sm text-stone-300">{t("{name}'s own player keeps their gear: you can take things out for {name}, not put theirs in.", { name: sheet.name })}</p>
              ) : (
                <>
                  <ItemPicker items={sheet.equipment} picked={picks.put} onChange={(next) => pick({ put: next })} title={t("Carried")} empty={t("Nothing carried.")} disabled={Boolean(held)} />
                  {held ? <Purse words={t("Coin: {purse}", { purse: formatPrice(purseCopper(sheet), " ", locale) })} /> : <CoinField who={sheet.name} purse={purseCopper(sheet)} value={picks.putCoins} onChange={(next) => pick({ putCoins: next })} />}
                </>
              )}
            </section>
          ) : null}
        </div>
        {held ? null : (
          <div className="sticky -bottom-6 z-10 -mx-6 -mb-6 mt-3 flex flex-wrap items-center justify-end gap-3 bg-stone-950 px-6 pb-5 pt-3">
            <div className="min-w-0 flex-1 text-sm">
              {error ? (
                <PanelError className="text-sm">{error}</PanelError>
              ) : (
                <p role="status" className="text-stone-400">
                  {moved ? <span className="motion-pop text-emerald-400">{t("Moved.")}</span> : puts || takes ? null : t("Pick what to move.")}
                </p>
              )}
            </div>
            <KitButton tone="primary" className="h-10 px-4 text-sm" busy={busy} disabled={busy || short || !(puts || takes)} onClick={() => void move()}>
              {puts && takes ? t("Swap") : takes ? t("Take from the stash") : t("Put in the stash")}
            </KitButton>
          </div>
        )}
      </div>
    </Dialog>
  );
}

// A side's coins while nothing moves.
function Purse({ words }: { words: string }) {
  return <p className="eyebrow text-(length:--text-caps) text-stone-400">{words}</p>;
}
