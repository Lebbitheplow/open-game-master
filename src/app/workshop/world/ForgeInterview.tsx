"use client";

import { MessageCircleQuestion, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { Select } from "@/components/ui/Select";
import { readStored, writeStored } from "@/lib/safe-storage";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { INTERVIEW_STYLE_MAX, INTERVIEW_STYLES, INTERVIEW_TOPIC_MAX, INTERVIEW_TURN_MAX, hasAnswer, interviewFull, tidyTurns, type InterviewStyle, type InterviewTurn } from "@/lib/worldforge/interview";
import type { WorldApi } from "./useWorld";
import { useT } from "@/lib/locale";

// The forge's interview, after WorldForge's Forge chat: for a game master
// with an idea and no notes. The model asks one question at a time and the
// game master answers; "Forge what I said" reads the talk into the same list
// the notes box fills (ForgeView.tsx), so nothing is written until rows are
// ticked there. The talk is kept for this browser tab only (a long one would
// otherwise be lost to a look at the wiki and back) and the server keeps
// none of it (src/lib/worldforge/interview.ts). The tour's forge step
// (src/lib/tours/worldforge-tour.ts) points at the forge's main button, which
// here is the one that starts the talk, then the one that forges it.

export type Talk = { topic: string; turns: InterviewTurn[] };
export const NO_TALK: Talk = { topic: "", turns: [] };

const talkKey = (campaignId: string) => `odm:forge-interview:${campaignId}`;

export function keptTalk(campaignId: string): Talk {
  try {
    const raw = JSON.parse(sessionStorage.getItem(talkKey(campaignId)) ?? "null") as Partial<Talk> | null;
    const turns = Array.isArray(raw?.turns) ? raw.turns.filter((turn) => (turn?.role === "asks" || turn?.role === "answers") && typeof turn.text === "string") : [];
    return { topic: typeof raw?.topic === "string" ? raw.topic.slice(0, INTERVIEW_TOPIC_MAX) : "", turns: tidyTurns(turns) };
  } catch {
    // Without storage the talk lasts as long as the forge stays open.
    return NO_TALK;
  }
}

export function keepTalk(campaignId: string, talk: Talk): void {
  try {
    if (talk.turns.length || talk.topic) sessionStorage.setItem(talkKey(campaignId), JSON.stringify(talk));
    else sessionStorage.removeItem(talkKey(campaignId));
  } catch {
    // As above.
  }
}

// How this game master likes to be asked, remembered in this browser for the
// world: it outlasts the talk, so starting over keeps it.
type Manner = { style: InterviewStyle; custom: string };
const PLAIN: Manner = { style: "plain", custom: "" };
const mannerKey = (campaignId: string) => `odm:forge-interviewer:${campaignId}`;

function keptManner(campaignId: string): Manner {
  try {
    const raw = JSON.parse(readStored(mannerKey(campaignId)) ?? "null") as Partial<Manner> | null;
    const style = INTERVIEW_STYLES.find((known) => known === raw?.style);
    return { style: style ?? "plain", custom: typeof raw?.custom === "string" ? raw.custom.slice(0, INTERVIEW_STYLE_MAX) : "" };
  } catch {
    return PLAIN;
  }
}

function Interviewer({ manner, onManner }: { manner: Manner; onManner: (manner: Manner) => void }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-2" data-testid="interviewer">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-stone-400" aria-hidden="true">{t("Interviewer")}</span>
        <Select
          label={t("Interviewer")}
          size="sm"
          className="min-h-10 w-44 sm:min-h-0"
          value={manner.style}
          onChange={(style) => onManner({ ...manner, style })}
          options={[
            { value: "plain", label: t("Neutral"), hint: t("Asks plainly") },
            { value: "critic", label: t("Critic"), hint: t("Looks for the weak point in what you say") },
            { value: "enthusiast", label: t("Enthusiast"), hint: t("Builds on your ideas and never finds fault") },
            { value: "systems", label: t("Systems"), hint: t("Asks how it works: causes, costs and limits") },
            { value: "dramatist", label: t("Dramatist"), hint: t("Asks what people want and feel") },
            { value: "custom", label: t("Custom"), hint: t("Asks the way you describe") },
          ]}
        />
        <span className="text-xs text-stone-400">{t("Changes how you are asked, never what is forged.")}</span>
      </div>
      {manner.style === "custom" ? (
        <input
          className={cn(ui.input, "min-h-10 text-xs")}
          placeholder={t("A suspicious old sailor who only cares about ships and weather, say")}
          aria-label={t("How the interviewer asks")}
          maxLength={INTERVIEW_STYLE_MAX}
          value={manner.custom}
          onChange={(event) => onManner({ ...manner, custom: event.target.value })}
        />
      ) : null}
    </div>
  );
}

export function ForgeInterview({
  api,
  talk,
  onTalk,
  busy,
  onForge,
}: {
  api: WorldApi;
  talk: Talk;
  onTalk: (talk: Talk) => void;
  // The forge is reading the talk, or keeping ticked rows.
  busy: boolean;
  onForge: () => void;
}) {
  const t = useT();
  const { topic, turns } = talk;
  const [reply, setReply] = useState("");
  const styled = hostOffers(useCapabilities(), "interviewStyles");
  const [manner, setMannerState] = useState<Manner>(() => keptManner(api.campaignId));
  const setManner = (next: Manner) => {
    setMannerState(next);
    writeStored(mannerKey(api.campaignId), JSON.stringify(next));
  };
  const interviewer = styled ? <Interviewer manner={manner} onManner={setManner} /> : null;
  const [asking, setAsking] = useState(false);
  const answerBox = useRef<HTMLTextAreaElement | null>(null);
  const last = turns.at(-1);
  const full = interviewFull(topic, turns);
  const asked = last?.role === "asks";

  // A new question takes the focus to its answer, so a talk is typed
  // without reaching for the mouse between turns.
  const questions = turns.filter((turn) => turn.role === "asks").length;
  const seen = useRef(questions);
  useEffect(() => {
    if (questions > seen.current) answerBox.current?.focus();
    seen.current = questions;
  }, [questions]);

  async function ask(so: InterviewTurn[]) {
    setAsking(true);
    const payload = await api.ai("interview", { topic, turns: so, ...(styled ? manner : {}) });
    setAsking(false);
    if (payload && typeof payload.question === "string") onTalk({ topic, turns: [...so, { role: "asks", text: payload.question }] });
  }

  function answer() {
    const said = reply.trim();
    // Enter reaches here with the button disabled: an answer sent while the
    // forge reads the talk, or keeps its rows, would be left out of what it
    // read and bring the talk back once the rows were kept.
    if (!said || asking || busy) return;
    const next = tidyTurns([...turns, { role: "answers", text: said }]);
    onTalk({ topic, turns: next });
    setReply("");
    if (!interviewFull(topic, next)) void ask(next);
  }

  if (!turns.length) {
    return (
      <div className="flex flex-col gap-2">
      <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); void ask([]); }}>
        <input
          className={cn(ui.input, "min-h-10 min-w-0 flex-1")}
          placeholder={t("What do you want to work out? The smugglers of Gullhaven, say. Leave it empty to be asked.")}
          aria-label={t("What to work out (optional)")}
          maxLength={INTERVIEW_TOPIC_MAX}
          value={topic}
          onChange={(event) => onTalk({ topic: event.target.value, turns })}
        />
        <KitButton tone="primary" type="submit" busy={asking} disabled={asking || busy} data-tour="world-forge">
          {asking ? null : <MessageCircleQuestion className="size-3.5" />} {t("Ask me a question")}
        </KitButton>
      </form>
      {interviewer}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {topic.trim() ? <p className="text-xs text-stone-400">{t("Working out: {topic}", { topic: topic.trim() })}</p> : null}
      {/* The log is the frame and the list sits inside it: a list given the
          log role itself stops being a list, and its items are then orphans
          to a screen reader. */}
      <div role="log" aria-label={t("The interview so far")}>
        <ol className="flex flex-col gap-2">
          {turns.map((turn, at) => (
            <li key={at} className={cn("rounded-lg px-3 py-2 text-sm leading-6", turn.role === "asks" ? "panel text-amber-100" : "ml-4 border border-stone-700/70 bg-stone-900/40 text-stone-200 sm:ml-10")}>
              <span className="sr-only">{turn.role === "asks" ? t("Question:") : t("Your answer:")} </span>
              <span className="whitespace-pre-wrap">{turn.text}</span>
            </li>
          ))}
        </ol>
      </div>
      {full ? (
        <p className="text-xs text-amber-200" role="status">{t("This interview is as long as the forge can read whole. Forge what you said, then start another.")}</p>
      ) : asked ? (
        <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); answer(); }}>
          <textarea
            ref={answerBox}
            className={cn(ui.input, "min-h-20")}
            placeholder={t("Your answer. Say you do not know yet to be asked something else.")}
            aria-label={t("Your answer")}
            maxLength={INTERVIEW_TURN_MAX}
            value={reply}
            onChange={(event) => setReply(event.target.value)}
            onKeyDown={(event) => {
              // Enter sends, as it does in the table's message box; Shift
              // and Enter is a new line.
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                answer();
              }
            }}
          />
          <div className="flex justify-end">
            <KitButton tone="small" type="submit" disabled={asking || busy || !reply.trim()}>{t("Answer")}</KitButton>
          </div>
        </form>
      ) : (
        // The answer went and no question came back (the model failed, or
        // the page was left mid-request): the next one is asked for again.
        <div className="flex justify-end">
          <KitButton tone="small" busy={asking} disabled={asking || busy} onClick={() => void ask(turns)}>
            {asking ? t("Thinking of a question") : t("Ask the next question")}
          </KitButton>
        </div>
      )}
      {full ? null : interviewer}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-800/80 pt-2">
        <KitButton tone="small" disabled={asking || busy} onClick={() => { setReply(""); onTalk(NO_TALK); }}>{t("Start over")}</KitButton>
        <KitButton tone="primary" busy={busy} disabled={busy || asking || !hasAnswer(turns)} onClick={onForge} data-tour="world-forge">
          {busy ? null : <Sparkles className="size-3.5" />} {t("Forge what I said")}
        </KitButton>
      </div>
    </div>
  );
}
