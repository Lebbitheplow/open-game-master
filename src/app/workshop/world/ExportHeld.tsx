"use client";

import { Download } from "lucide-react";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { useT, useTp } from "@/lib/locale";
import type { OutsideWorldFile } from "@/lib/db/world-export-outside";
import type { SceneLoss } from "@/lib/worldforge/scenes";
import { SceneLosses } from "./SceneLosses";

// What a WorldForge file of this world could not carry, named before the
// download (audit WF-19): each storyboard card's losses as a scene, and what
// the file format has no place for at all (ranks, what a faction or a god
// holds dear, clocks, clues, lore priorities), which stays here and travels in a workshop bundle.
export type ExportCheck = { scenes: SceneLoss[]; notes: string[]; outside?: OutsideWorldFile };

export function exportHolds(check: ExportCheck): boolean {
  return check.scenes.length > 0 || Object.values(check.outside ?? {}).some((count) => count > 0);
}

export function ExportHeld({ check, href, onClose, onShare }: { check: ExportCheck; href: string; onClose: () => void; onShare?: () => void }) {
  const t = useT();
  const tp = useTp();
  const outside = check.outside;
  const left = outside
    ? [
        outside.ranks ? tp("{count} faction rank", "{count} faction ranks", { count: outside.ranks }) : "",
        outside.values ? tp("what {count} faction or god holds dear and abhors", "what {count} factions and gods hold dear and abhor", { count: outside.values }) : "",
        // An older host writes a god as a plain faction, and says how many.
        outside.gods ? tp("{count} god, with the favour it gives", "{count} gods, with the favour they give", { count: outside.gods }) : "",
        outside.clocks ? tp("{count} clock", "{count} clocks", { count: outside.clocks }) : "",
        outside.clues ? tp("{count} clue", "{count} clues", { count: outside.clues }) : "",
        outside.loreKeys ? tp("{count} lore entry's priority", "{count} lore entries' priority", { count: outside.loreKeys }) : "",
      ].filter(Boolean)
    : [];
  return (
    <div className="motion-pop flex flex-col gap-2 rounded-lg border border-amber-700/50 bg-amber-950/30 px-3 py-2 text-xs text-amber-100" role="alert" data-testid="world-export-losses">
      {check.scenes.length ? (
        <>
          <span>{t("A WorldForge file holds scenes in a line, so it cannot carry all of this storyboard. Nothing has been saved yet.")}</span>
          <SceneLosses scenes={check.scenes} label={t("What each storyboard card would lose")} />
          {check.notes.map((note) => (
            <span key={note} className="text-stone-300">{note}</span>
          ))}
        </>
      ) : null}
      {left.length ? (
        <div className="flex flex-col gap-1" data-testid="world-export-outside">
          <span>
            {check.scenes.length
              ? t("A WorldForge file also has no place for these, so they are not in it:")
              : t("A WorldForge file has no place for these, so they are not in it. Nothing has been saved yet.")}
          </span>
          <ul className="list-disc pl-4 text-stone-200">
            {left.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <span className="text-stone-300">{outside?.gods ? t("They stay in this workshop as they are. A god saved in the file comes back as a plain faction.") : t("They stay in this workshop as they are. A god saved in the file comes back a god, without these.")}</span>
        </div>
      ) : null}
      <span className="text-stone-300">
        {check.scenes.length
          ? t("A workshop bundle carries the whole adventure: every card, arrow and route, and what each card picked.")
          : t("A workshop bundle carries all of it: ranks, what factions and gods hold dear, clocks, clues and lore keys.")}
      </span>
      <span className="flex flex-wrap gap-2">
        <a href={href} download onClick={onClose} className="pk-tap inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-stone-600/60 bg-stone-900/50 px-2.5 py-1 text-xs text-stone-300 hover:border-amber-500/40 hover:text-amber-100 motion-press focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 sm:min-h-0">
          <Download className="size-3.5" /> {t("Save the file anyway")}
        </a>
        {onShare ? (
          <KitButton tone="small" onClick={onShare}>
            {t("Share as a bundle instead")}
          </KitButton>
        ) : null}
        <KitButton tone="small" onClick={onClose}>
          {t("Cancel")}
        </KitButton>
      </span>
    </div>
  );
}
