"use client";

import { Check, ChevronDown, Loader2, Send, Users } from "lucide-react";
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { cn } from "@/lib/cn";
import { EmptyState } from "@/components/EmptyState";
import { GameIcon } from "@/components/ui/GameIcon";
import { SectionHead } from "@/components/ui/SectionHead";
import { KitButton, PanelError, PanelLoading, panelRow } from "./PanelKit";
import { announceArcChanged } from "./arc-changed";
import { Prose } from "./Prose";
import { Tooltip } from "@/components/ui/Tooltip";
import { LengthNote } from "@/components/ui/LengthNote";
import type { CampaignAsk } from "@/lib/db/asks";
import { QUESTION_MAX_CHARS, questionLength, type AskScope, type AskVisibility } from "@/lib/dm/ask-logic";
import { PLAN_SCOPE, approvalRequest, beatEditOf, type PlanProposal } from "@/lib/dm/ask-plan-logic";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";
import type { CastMember } from "@/lib/dm/cast";
import { citationLabel } from "@/lib/dm/citation-words";
import type { CampaignState } from "@/app/campaigns/[campaignId]/useCampaignStream";
import { NameMenu, useNameMenu } from "@/app/campaigns/[campaignId]/NameMenu";
import { nameChoices } from "@/app/campaigns/[campaignId]/name-menu-logic";

// The Ask thread: out-of-character questions to the DM and their grounded
// answers. Framed hard as an aside, because the one thing a player must
// never wonder is whether asking moved the story.
//
// This strip is the ONLY Ask surface in the app. It owns the whole feature,
// question box included. Ask used to be a composer mode as well, which meant
// the table was offered the same thing twice, inches apart in the same
// column; the composer no longer knows Ask exists and "ask" is no longer an
// InputKind (src/lib/campaign-types.ts). Anything that adds a second entry
// point is a regression.
//
// It is still an aside and never a transcript entry: an ask writes no
// campaign_messages row and no dm_turns row (src/lib/dm/ask.ts), and nothing
// here is rendered into MessageList.

// Scope chips carry dictionary keys (table.ask.scope.*); a scope the record
// does not know still reads as itself.
const SCOPE_LABELS: Record<string, string> = {
  story: "Story",
  rules: "Rules",
  sheet: "Sheet",
  plan: "Plan",
};

// The picker offers "auto" on top of the stored scopes, and names the sheet
// scope from the asker's point of view.
type PickedScope = AskScope | "auto" | typeof PLAN_SCOPE;
const SCOPE_PICKER_LABELS: Record<PickedScope, string> = {
  auto: "Auto",
  story: "Story",
  rules: "Rules",
  sheet: "My sheet",
  plan: "Plan",
};

// The painted glyph for what a question was about.
const SCOPE_GLYPHS: Record<string, string> = { auto: "tab-reference", story: "tab-story", rules: "system-rules", sheet: "tab-characters", plan: "tab-dm" };

// ---- what a planning answer proposed (issue 1227) ----
//
// The GM's answer may propose a change: a beat reworded, added or skipped, a
// fact only the GM knows, a direction for the next turn. Nothing has changed
// when a proposal is shown. Approve sends what the hand control for that
// change sends (the Chapters tab's beat editor, the facts route, the
// composer's private direction), so the server holds a proposal to every
// rule it holds a hand edit to, and says no in the same words.

type Translate = ReturnType<typeof useT>;

function proposalTitle(proposal: PlanProposal, t: Translate): string {
  switch (proposal.kind) {
    case "reword_beat":
      return t("Reword beat {beat}", { beat: proposal.beat });
    case "skip_beat":
      return t("Skip beat {beat}", { beat: proposal.beat });
    case "add_beat":
      return t("Add a beat to act {act}", { act: proposal.act });
    case "fact":
      return t("A fact only the GM knows");
    default:
      return t("A direction for the next turn");
  }
}

// Where an approved proposal went, so the GM knows where to look for it.
function approvedNote(proposal: PlanProposal, t: Translate): string {
  if (proposal.kind === "fact") {
    return t("Approved. It is in Story, Facts.");
  }
  if (proposal.kind === "direction") {
    return t("Approved. The next turn follows it.");
  }
  return t("Approved. It is in Story, Chapters.");
}

// Sends an approved proposal through the route its hand control uses
// (ask-plan-logic.ts approvalRequest), naming the proposal it settles: the
// server makes the change and marks the card in one step, so a reload or a
// second press never makes the change twice. The server's own words come
// back on a refusal: a beat that already played, or one that reads
// differently now.
async function applyProposal(campaignId: string, askId: string, index: number, proposal: PlanProposal, t: Translate): Promise<string | null> {
  const { route, method, body } = approvalRequest(proposal, { askId, proposal: index });
  const response = await fetch(`/api/campaigns/${campaignId}/${route}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (response.ok) {
    return null;
  }
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  return data.error || t("That could not be approved.");
}

function ProposalCard({
  campaignId,
  askId,
  index,
  proposal,
  onSettled,
}: {
  campaignId: string;
  askId: string;
  index: number;
  proposal: PlanProposal;
  onSettled: () => Promise<void>;
}) {
  const t = useT();
  const [busy, setBusy] = useState<"" | "approve" | "decline">("");
  const [error, setError] = useState("");
  const title = proposalTitle(proposal, t);
  // A refusal is written under the buttons, and the newest card sits at the
  // foot of the thread's scrolling list: the words landed just below its
  // edge, so Approve seemed to do nothing. They are brought into view.
  const refusal = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) {
      refusal.current?.scrollIntoView({ block: "nearest" });
    }
  }, [error]);

  const settle = async (state: "approved" | "declined") => {
    if (busy) {
      return;
    }
    setBusy(state === "approved" ? "approve" : "decline");
    setError("");
    try {
      if (state === "approved") {
        const refusal = await applyProposal(campaignId, askId, index, proposal, t);
        if (refusal) {
          setError(refusal);
          // A card settled in another tab, or by a request whose answer was
          // lost, reads as settled once the thread is read again.
          await onSettled();
          return;
        }
        if (beatEditOf(proposal)) {
          announceArcChanged();
        }
      } else {
        const declined = await fetch(`/api/campaigns/${campaignId}/ask`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ askId, proposal: index, state }),
        });
        if (!declined.ok) {
          const data = (await declined.json().catch(() => ({}))) as { error?: string };
          setError(data.error || t("Could not reach the server.", { context: "table.ask.unreachable" }));
          await onSettled();
          return;
        }
      }
      await onSettled();
    } catch {
      setError(t("Could not reach the server.", { context: "table.ask.unreachable" }));
    } finally {
      setBusy("");
    }
  };

  return (
    <li data-proposal={proposal.kind} data-state={proposal.state} className="rounded-md border border-stone-700/50 bg-stone-950/60 p-2 text-xs leading-5">
      <p className="font-medium text-stone-200">{title}</p>
      {"was" in proposal && proposal.was ? (
        <p className="text-stone-400">
          <span className="text-stone-500">{t("As it is now:")}</span> {proposal.was}
        </p>
      ) : null}
      {proposal.kind === "fact" && proposal.subject ? (
        <p className="text-stone-400">
          <span className="text-stone-500">{t("About", { context: "table.ask.about" })}</span> {proposal.subject}
        </p>
      ) : null}
      {"text" in proposal ? (
        <p className="text-stone-200">
          {proposal.kind === "reword_beat" ? <span className="text-stone-500">{t("Proposed:")} </span> : null}
          {proposal.text}
        </p>
      ) : null}
      {proposal.state === "open" ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <KitButton tone="small" busy={busy === "approve"} disabled={busy !== ""} aria-label={t("Approve: {change}", { change: title })} onClick={() => void settle("approved")}>
            {busy === "approve" ? null : <Check className="size-3.5" aria-hidden="true" />}
            {t("Approve")}
          </KitButton>
          <KitButton tone="small" busy={busy === "decline"} disabled={busy !== ""} aria-label={t("Decline: {change}", { change: title })} onClick={() => void settle("declined")}>
            {t("Decline")}
          </KitButton>
          <span className="text-[11px] italic text-stone-500">{t("Nothing changes until you approve.")}</span>
        </div>
      ) : (
        <p role="status" className="mt-1 text-[11px] text-stone-400">
          {proposal.state === "approved" ? approvedNote(proposal, t) : t("Declined. Nothing was changed.")}
        </p>
      )}
      {error && proposal.state === "open" ? (
        <div ref={refusal} className="mt-1.5">
          <PanelError>{error}</PanelError>
        </div>
      ) : null}
    </li>
  );
}

function AskEntry({
  campaignId,
  ask,
  meUserId,
  onSettled,
}: {
  campaignId: string;
  ask: CampaignAsk;
  meUserId: string;
  onSettled: () => Promise<void>;
}) {
  const t = useT();
  const mine = ask.userId === meUserId;
  return (
    <li className={panelRow}>
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-400">
        <span className="pk-chip">
          <GameIcon icon={{ kind: "glyph", key: SCOPE_GLYPHS[ask.scope] ?? "tab-reference" }} size="size-4" />
          {t(SCOPE_LABELS[ask.scope] ?? ask.scope)}
        </span>
        {ask.visibility === "table" ? (
          <span className="inline-flex items-center gap-1 text-stone-400">
            <Users className="size-3" /> {mine ? t("Shared with the table") : t("Asked by the table")}
          </span>
        ) : (
          <span className="text-stone-500">{t("Only you")}</span>
        )}
      </div>
      <p className="mb-1.5 text-xs font-medium leading-5 text-stone-200">{ask.question}</p>
      {ask.status === "failed" ? (
        <p className="live-in text-xs italic text-red-400">{t("The GM could not answer this one.")}</p>
      ) : (
        <p className="whitespace-pre-wrap font-serif text-xs leading-5 text-stone-300">
          <Prose text={ask.answer} />
        </p>
      )}
      {ask.citations.length ? (
        <div className="reveal mt-2 space-y-1">
          <SectionHead title={t("From the record", { context: "table.ask.fromRecord" })} glyph="tab-log" level="h4" />
          {ask.citations.map((citation, index) => (
            <p
              key={index}
              className="rounded-md border border-stone-700/50 bg-stone-950/60 p-1.5 text-[11px] leading-4 text-stone-400"
            >
              <span className="eyebrow mr-1 rounded bg-stone-800 px-1 text-(length:--text-caps) text-amber-300/80">
                {citationLabel(t, citation)}
              </span>
              {citation.quote}
            </p>
          ))}
        </div>
      ) : null}
      {ask.proposals?.length ? (
        <div className="reveal mt-2 space-y-1">
          <SectionHead title={t("Proposed changes")} glyph="tab-dm" level="h4" />
          <ul className="space-y-1">
            {ask.proposals.map((proposal, index) => (
              <ProposalCard key={index} campaignId={campaignId} askId={ask.id} index={index} proposal={proposal} onSettled={onSettled} />
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  );
}

// The one Ask surface: a collapsible strip directly above the composer,
// holding the thread and the question box.
//
// The toggle row below is the only place the words "Ask the DM" appear. The
// expanded body deliberately has no header of its own; it used to repeat the
// same title and icon one border down, which read as a second Ask feature
// stacked on the first.
//
// Collapsing HIDES rather than unmounts, so a half-typed question and the
// thread's scroll position both survive a collapse.
function AskDockInner({
  campaignId,
  asks,
  meUserId,
  loaded,
  open,
  onOpenChange,
  onAsked,
  canPlan = false,
  sheets,
  cast,
  places,
}: {
  campaignId: string;
  asks: CampaignAsk[];
  meUserId: string;
  loaded: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Refetches the thread once an answer lands.
  onAsked: () => Promise<void>;
  // Whether this seat is offered the Plan scope (issue 1227): the seat that
  // keeps the story's secrets, at a table an AI narrates. The server checks
  // again; this only decides whether the chip is shown.
  canPlan?: boolean;
  // The table's names, for the @ menu the composer below offers too (issue
  // 650): the same two boxes, inches apart, answer @ the same way.
  sheets: CampaignState["sheets"];
  cast: CastMember[];
  places: CampaignState["locations"];
}) {
  const [question, setQuestion] = useState("");
  const [picked, setScope] = useState<PickedScope>("auto");
  // A seat that stops steering mid-session loses the chip, and the pick
  // with it.
  const scope: PickedScope = picked === PLAN_SCOPE && !canPlan ? "auto" : picked;
  const planning = scope === PLAN_SCOPE;
  const [visibility, setVisibility] = useState<AskVisibility>("private");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // The question in flight, echoed into the list because an ask answers here
  // rather than in the transcript and a local model can take a while; without
  // it the box just empties and nothing visibly happens.
  const [pendingQuestion, setPendingQuestion] = useState("");
  // The strip's words follow the interface's language.
  const t = useT();
  // The limit is said under the box from the first keystroke, and a draft
  // over it stays in the box, marked, instead of earning a bare refusal
  // after the send (issue 207). The route counts the same way.
  const noteId = useId();
  const length = questionLength(question);
  const tooLong = length > QUESTION_MAX_CHARS;
  // A question is the asker's own words, so it is offered what a character
  // knows: never someone the story has not introduced.
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const choices = useMemo(() => nameChoices({ sheets, cast, places, storyVoice: false }), [sheets, cast, places]);
  const names = useNameMenu({ text: question, setText: setQuestion, field: boxRef, choices });

  // No floor gating anywhere in here, by design. Asking never consumes the
  // floor and /ask runs no floor check (ask/route.ts), so this stays usable
  // during a hold, a spotlight, someone else's initiative turn, and while the
  // opening narration plays. That is the whole point of the feature.
  const submit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const text = question.trim();
      if (!text || sending || questionLength(text) > QUESTION_MAX_CHARS) {
        return;
      }
      setSending(true);
      setError("");
      setPendingQuestion(text);
      try {
        const response = await fetch(`/api/campaigns/${campaignId}/ask`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: text, scope, visibility }),
        });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          setError(data.error || t("The GM could not answer."));
          return;
        }
        setQuestion("");
        await onAsked();
      } catch {
        setError(t("Could not reach the server.", { context: "table.ask.unreachable" }));
      } finally {
        setSending(false);
        setPendingQuestion("");
      }
    },
    [campaignId, question, scope, sending, visibility, onAsked, t],
  );

  const answered = asks.length;
  return (
    // data-open: on a phone the rows round the panel make room for it (session.css).
    <div data-ask-dock="" data-open={open ? "" : undefined} className="border-t border-stone-900">
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        data-tour="ask-dm"
        aria-expanded={open}
        className="pk-tap flex w-full items-center gap-1.5 px-3 py-1.5 text-xs text-stone-400 transition-colors hover:text-amber-100 motion-press"
      >
        <GameIcon icon={{ kind: "glyph", key: "tab-reference" }} size="size-5" />
        <span className="eyebrow text-[11px] text-amber-300/90">{t("Ask the GM")}</span>
        {answered ? <span key={answered} className="count-pop text-stone-500">({answered})</span> : null}
        {pendingQuestion && !open ? (
          <Loader2 className="size-3 animate-spin text-stone-500" />
        ) : null}
        <ChevronDown
          className={cn("ml-auto size-3.5 transition-transform", open ? "" : "-rotate-90")}
        />
      </button>

      {/* The column needs a DEFINITE height, or the list's `min-h-0 flex-1
          overflow-y-auto` has nothing to scroll against and a long thread
          pushes the question box off screen. */}
      <div className={cn("max-h-[28rem] flex-col", open ? "flex" : "hidden")}>
        {/* The list is a Tab stop: with nothing in it to focus, no key could
            scroll it (axe scrollable-region-focusable). */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling region has to take focus for the arrow keys to scroll it */}
        <div data-ask-list="" role="group" aria-label={t("Ask the GM")} tabIndex={0} className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-400/40">
          <p className="pb-2 text-xs leading-5 text-stone-500">
            {planning
              ? t("Planning with the GM. It reads the secret plan (the arc and its beats, the GM's facts, what the factions want) and may propose changes. Only you see this, and nothing changes until you approve it.")
              : t("Questions about the story, the world, the rules, or your sheet. Answers come from what the campaign has on record and never move the story forward.")}
          </p>
          {!loaded ? (
            <PanelLoading label={t("Loading...")} rows={2} />
          ) : !asks.length && !pendingQuestion ? (
            <EmptyState size="sm" art="scrolls" title={t("Nothing asked yet. Put a question to the GM below.")} />
          ) : (
            <ul className="stagger space-y-2">
              {asks.map((ask) => (
                <AskEntry key={ask.id} campaignId={campaignId} ask={ask} meUserId={meUserId} onSettled={onAsked} />
              ))}
              {pendingQuestion ? (
                <li className={cn(panelRow, "live-in opacity-70")}>
                  <p className="mb-1.5 text-xs font-medium leading-5 text-stone-200">
                    {pendingQuestion}
                  </p>
                  <p className="flex items-center gap-2 text-xs text-stone-500">
                    <Loader2 className="size-3.5 animate-spin" />
                    {t("Checking the record (queued behind the GM)...")}
                  </p>
                </li>
              ) : null}
            </ul>
          )}
        </div>

        <form onSubmit={submit} className="border-t border-stone-800 px-3 py-2.5">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500">
            <span>{t("About", { context: "table.ask.about" })}</span>
            {/* Each choice row is its own group, so each gets its own sliding pill. */}
            <span data-pill-group="" role="group" aria-label={t("About", { context: "table.ask.aboutAria" })} className="inline-flex flex-wrap items-center gap-1.5">
            {(canPlan ? (["auto", "story", "rules", "sheet", PLAN_SCOPE] as const) : (["auto", "story", "rules", "sheet"] as const)).map((option) => (
              <button data-on={scope === option ? "" : undefined}
                key={option}
                type="button"
                aria-pressed={scope === option}
                onClick={() => setScope(option)}
                className="pk-pill pk-tap motion-press"
              >
                <GameIcon icon={{ kind: "glyph", key: SCOPE_GLYPHS[option] }} size="size-4" />
                {t(SCOPE_PICKER_LABELS[option])}
              </button>
            ))}
            </span>
            {/* A planning ask is always private (the server stores it so), so
                the choice is not offered where it could not matter. */}
            {planning ? <span className="ml-2">{t("Planning is seen only by you.")}</span> : null}
            <span className={cn("ml-2", planning && "hidden")}>{t("Seen by")}</span>
            <span data-pill-group="" role="group" aria-label={t("Seen by")} className={cn("flex-wrap items-center gap-1.5", planning ? "hidden" : "inline-flex")}>
            {(["private", "table"] as const).map((option) => (
              <Tooltip
                key={option}
                content={option === "private" ? t("Only you see the question and the answer.") : t("The whole table sees the question and the answer.")}
              >
                <button data-on={visibility === option ? "" : undefined}
                  type="button"
                  aria-pressed={visibility === option}
                  onClick={() => setVisibility(option)}
                  className="pk-pill pk-tap motion-press"
                >
                  {option === "private" ? t("Just me") : t("The table")}
                </button>
              </Tooltip>
            ))}
            </span>
            <span className="ml-auto italic text-stone-500">{t("The story does not move.")}</span>
          </div>
          <div ref={rowRef} className="flex items-end gap-2">
            <NameMenu menu={names} anchor={rowRef} />
            <textarea
              ref={boxRef}
              value={question}
              onChange={(event) => {
                setQuestion(event.target.value);
                names.read(event.target);
              }}
              onSelect={(event) => names.read(event.currentTarget)}
              onBlur={names.close}
              {...names.fieldProps}
              onKeyDown={(event) => {
                if (names.onKeyDown(event)) {
                  return;
                }
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  submit(event);
                }
              }}
              rows={2}
              placeholder={planning ? t("Talk the plan over with the GM: where the story is going, a beat, a secret") : t("Ask the GM about the story, the world, the rules, or your sheet")}
              aria-label={planning ? t("Talk the plan over with the GM: where the story is going, a beat, a secret") : t("Ask the GM about the story, the world, the rules, or your sheet")}
              aria-describedby={noteId}
              aria-invalid={tooLong || undefined}
              className={cn(ui.input, "resize-none text-xs leading-5", tooLong && "border-red-500/60")}
            />
            <button
              type="submit"
              disabled={!question.trim() || sending || tooLong}
              title={tooLong ? t("Questions can be up to {count} characters", { count: QUESTION_MAX_CHARS.toLocaleString("en-US") }) : undefined}
              className={cn(ui.btnPrimary, "pk-tap pk-display h-9 shrink-0 px-3 text-[12px]")}
            >
              {sending ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Send className="size-3.5" />
              )}
              {t("Ask")}
            </button>
          </div>
          <LengthNote
            id={noteId}
            length={length}
            max={QUESTION_MAX_CHARS}
            idle={t("Up to {count} characters", { count: QUESTION_MAX_CHARS.toLocaleString("en-US") })}
            className="mt-1"
          />
          {error ? <PanelError className="mt-1.5">{error}</PanelError> : null}
        </form>
      </div>
    </div>
  );
}

// Memoized for the same reason as SidePanel: its props do not change while
// the DM streams narration into the message list.
export const AskDock = memo(AskDockInner);
