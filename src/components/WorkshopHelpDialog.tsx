"use client";

import {
  BookOpen,
  CircleHelp,
  Copy,
  Footprints,
  Hammer,
  Share2,
  Sparkles,
  Wrench,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { displayText } from "@/lib/i18n/display";
import { useLocale, useT } from "@/lib/locale";
import { WORKSHOP_GUIDES } from "@/lib/tours/workshop-guide";
import { Dialog } from "@/components/ui/Dialog";
import { Section } from "@/components/HelpDialog";

// The workshop's own help. The main HelpDialog is written for a table
// mid-session; a workshop has no table, no transcript and no AI turns, so
// its help is its own read: the tours it can replay, a guide per tool (the
// open tool first and unfolded), and the short version of what a workshop
// is and how prep reaches a campaign. Opened from the shelf, the hub and
// every tool.

export type HelpTour = { label: string; detail: string; onStart: () => void };

export function WorkshopHelpDialog({
  open,
  onOpenChange,
  tours,
  system,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The tours this page can start; each closes the dialog first.
  tours?: HelpTour[];
  // The tool open right now, whose guide leads and starts unfolded.
  system?: string | null;
}) {
  const t = useT();
  const locale = useLocale();
  // Each guide follows the reader: the French fields when the locale is fr
  // and present, the English source otherwise.
  const french = locale === "fr";
  const guides = [
    ...WORKSHOP_GUIDES.filter((guide) => guide.id === system),
    ...WORKSHOP_GUIDES.filter((guide) => guide.id !== system),
  ];
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("Workshop help")}
      icon={<CircleHelp className="size-5 text-amber-500/80" />}
      width="w-[min(94vw,44rem)]"
    >
      {tours && tours.length ? (
        <Section icon={Footprints} title={t("Guided tours")} id="Guided tours">
          <p>
            {t("A spotlight walk through the controls, one at a time. Each tour ran once when you first opened its page; take it again whenever you like.")}
          </p>
          <div className="flex flex-wrap gap-2">
            {tours.map((tour) => (
              <button
                key={tour.label}
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  tour.onStart();
                }}
                className={ui.btnSmall}
                title={tour.detail}
              >
                <Footprints className="size-4" /> {tour.label}
              </button>
            ))}
          </div>
        </Section>
      ) : null}
      <Section icon={Wrench} title={t("The tools, one by one")} id="The tools, one by one">
        <p>
          {t("What each tool is for, how a first session with it goes, and the things people miss.")}
          {system ? t(" The tool you have open comes first.") : ""}
        </p>
        <div className="space-y-1.5">
          {guides.map((guide) => {
            const title = french && guide.titleFr ? guide.titleFr : locale === "ru" ? t(guide.title, { context: "workshop.guide.title" }) : displayText(locale, guide.title);
            const purpose = french && guide.purposeFr ? guide.purposeFr : displayText(locale, guide.purpose);
            const steps = french && guide.stepsFr ? guide.stepsFr : guide.steps.map(step => displayText(locale, step));
            const atTable = french && guide.atTableFr ? guide.atTableFr : displayText(locale, guide.atTable);
            const tips = french && guide.tipsFr ? guide.tipsFr : guide.tips.map(tip => displayText(locale, tip));
            return (
            <details
              key={guide.id}
              open={guide.id === system}
              className="group rounded-lg border border-stone-800 bg-stone-950/50"
            >
              <summary
                className={cn(
                  "cursor-pointer list-none px-3 py-2 font-display text-sm tracking-wide text-amber-100 marker:content-none",
                  "flex items-baseline gap-2",
                )}
              >
                <span>{title}</span>
                <span className="text-xs font-normal normal-case tracking-normal text-stone-500">
                  {purpose}
                </span>
              </summary>
              <div className="space-y-2 border-t border-stone-800/70 px-3 py-2">
                <ol className="list-decimal space-y-1 pl-5 text-sm text-stone-300">
                  {steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                <p className="text-sm text-stone-300">
                  <span className="text-amber-200/90">{t("At the table:")}</span> {atTable}
                </p>
                {tips.length ? (
                  <ul className="reveal space-y-1 text-xs text-stone-500">
                    {tips.map((tip) => (
                      <li key={tip} className="flex gap-1.5">
                        <span className="text-amber-500/70">&#8226;</span>
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </details>
            );
          })}
        </div>
      </Section>
      <Section icon={Hammer} title={t("What a workshop is")} id="What a workshop is">
        <p>{t("A prep space: everything a campaign holds, with no players, no transcript and no AI narrator. Build the material on your own time, then bring it into a real campaign when the table sits down. Nothing you do here can start a fight or move a story, because there is no story running. The stand-in party bar at the top sets the party size and level your prep is measured against, so encounter difficulty readouts mean something before real characters exist.")}</p>
      </Section>
      <Section icon={Share2} title={t("Into a campaign, and back out")} id="Into a campaign, and back out">
        <p>
          {t("Creating a campaign offers a ")}
          <span className="text-stone-300">{t("Bring in prep", { context: "help.workshop.inOut.span1" })}</span>
          {t(" step: pick a workshop (or another campaign you can see) and tick what to copy in. A campaign lobby can import the same way after creation, and once play has begun the table's ")}
          <span className="text-stone-300">{t("Settings", { context: "help.workshop.inOut.span2" })}</span>
          {t(" tab does too. Before anything is copied, the review says what each pick brings along: WorldForge brings the people, places, factions and lore it describes, and the hand-built monsters and items your prep uses are copied into that table's Bestiary and Homebrew, so its fights and World entries work there as they did here. Copies are copies: the workshop keeps its version, the campaign owns its own from then on, and name collisions get numbered instead of overwritten. The Share tool exports the whole workshop as a bundle file another server can import, and can compile a draft world pack from it.")}
        </p>
      </Section>
      <Section icon={Copy} title={t("Copying things")} id="Copying things">
        <p>{t("A whole workshop can be cloned from the shelf or the hub, and individual pieces (maps, NPCs, monsters, encounters, tables, lore) each have a duplicate action, for the version-two-of-this-boss workflow. Hand-built monsters, items, spells and options belong to your account rather than to any one workshop, so they follow you into every workshop. They travel too: a bundle carries your whole homebrew shelf or only what the workshop uses, and a campaign that brings prep in gets its own copy of the monsters and items it uses.")}</p>
      </Section>
      <Section icon={Sparkles} title={t("With or without AI")} id="With or without AI">
        <p>
          {t("Everything in a workshop can be made by hand or copied from one that exists. Drafting with AI (Draft with AI, Draft a world from an idea, Forge, Ask and Draft in WorldForge, Suggest in the Cast) needs a text model, and Paint needs an image backend. Where the server has neither, those buttons are not offered and the rest works the same. An admin adds them under ")}
          <span className="text-stone-300">{t("Admin > Text model defaults")}</span>
          {t(" and ", { context: "help.workshop.ai.body.b" })}
          <span className="text-stone-300">{t("Admin > Image generation")}</span>
          {t(".", { context: "help.workshop.ai.body.c" })}
        </p>
      </Section>
      <Section icon={BookOpen} title={t("Where the rules live")} id="Where the rules live">
        <p>{t("Everything here is still 5e underneath: attack expressions have to roll, challenge ratings show their working, and imported material behaves in a campaign exactly like material made there. When you want the numbers themselves, the rules reference and its calculators are one click away in the account menu.")}</p>
      </Section>
    </Dialog>
  );
}
