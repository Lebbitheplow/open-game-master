"use client";

import { Hammer, MessageCircleQuestion, Sparkles } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { KitButton, PanelError } from "@/app/campaigns/[campaignId]/PanelKit";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { mentionSegments, type Named } from "@/lib/worldforge/text";
import { canonMeaning } from "@/lib/worldforge/canon";
import { CITATION, citationNumbers, notesWith, omittedLine, partWords, type AskOmitted } from "@/lib/worldforge/ask-words";
import type { AskPassage } from "@/lib/worldforge/ask";
import type { ForgeApi } from "./useForge";
import type { WorldApi, WorldState } from "./useWorld";
import { useT } from "@/lib/locale";

// Ask the world, after WorldForge's grounded chat: a question about the
// world answered from the world, hidden truths included (it is the DM who
// asks). The server searches the world's passages the way search_lore does
// in play and the answer cites the ones it used (src/lib/worldforge/ask.ts,
// audit WF-15): each citation opens its source below the answer, and each
// source names its entry (a link), where in the entry it is, its canon
// state and whether it is the DM's alone. When matches were left out for
// space, the answer says so. When the world does not say, the answer says
// so and suggests what could be decided. The answers stay on this screen
// only: nothing is written.
//
// "Help me build" asks the same way for something to add
// (src/lib/worldforge/ask-build.ts). Its answer says what the world holds,
// cited, and then its suggestions, shown apart and marked as not in the
// world. "Take to the forge" puts them in the forge's notes and opens the
// forge, where they are read, ticked and kept as any notes are: Ask itself
// still writes nothing. The answers are this screen's, as before, so the
// card is gone when the author comes back from the forge. A host older than this has only the question.

type Mode = "ask" | "build";
// `suggested`: set (to "" when the model suggested nothing) on an answer
// that was asked for help with building.
type Answer = { key: number; question: string; answer: string; sources: AskPassage[]; read: AskPassage[]; omitted: AskOmitted; suggested?: string };

const NO_OMITTED: AskOmitted = { count: 0, names: [], others: 0 };

export function AskView({ api, forge, world, onOpen, onForge }: { api: WorldApi; forge: ForgeApi; world: WorldState; onOpen: (ref: string) => void; onForge: () => void }) {
  const t = useT();
  const builds = hostOffers(useCapabilities(), "askBuild");
  const [mode, setMode] = useState<Mode>("ask");
  const build = builds && mode === "build";
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const named = useMemo(() => world.entities.map((entity) => ({ ref: entity.ref, name: entity.name, aliases: entity.aliases })), [world.entities]);

  async function ask() {
    const asked = question.trim();
    if (!asked) return;
    setBusy(true);
    const payload = await api.ai("ask", build ? { question: asked, build: true } : { question: asked });
    setBusy(false);
    if (payload && typeof payload.answer === "string") {
      const list = (value: unknown) => (Array.isArray(value) ? (value as AskPassage[]) : []);
      const omitted = payload.omitted && typeof payload.omitted === "object" ? (payload.omitted as AskOmitted) : NO_OMITTED;
      setAnswers((current) =>
        [{ key: Date.now(), question: asked, answer: payload.answer as string, sources: list(payload.sources), read: list(payload.read), omitted, ...(build ? { suggested: typeof payload.suggested === "string" ? payload.suggested : "" } : {}) }, ...current].slice(0, 12),
      );
      setQuestion("");
    }
  }

  // The forge's notes take the suggestions after what they hold. A list
  // waiting to be ticked, or a text being read, is finished first: new
  // notes would start the reading over under it.
  const forgeBusy = forge.reading !== null || forge.list !== null;
  function toForge(suggested: string) {
    forge.setText(notesWith(forge.text, suggested));
    onForge();
  }

  return (
    <div className="flex flex-col gap-3">
      {builds ? (
        <SegmentedControl
          size="sm"
          className="self-start"
          optionClassName="h-10 sm:h-7"
          label={t("What to ask for")}
          value={mode}
          onChange={setMode}
          options={[
            { value: "ask", label: t("Ask the world") },
            { value: "build", label: t("Help me build") },
          ]}
        />
      ) : null}
      <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void ask(); }}>
        <input className={cn(ui.input, "pk-tap min-w-0 flex-1")} placeholder={build ? t("Gullhaven needs a rival harbour. Who runs it?") : t("Who in Gullhaven could have sold the sluice codes?")} aria-label={build ? t("What you want to add to the world") : t("A question about the world")} maxLength={1_000} value={question} onChange={(event) => setQuestion(event.target.value)} />
        <KitButton tone="primary" type="submit" busy={busy} disabled={busy || !question.trim()} data-tour="world-ask">
          {busy ? null : build ? <Hammer className="size-3.5" /> : <MessageCircleQuestion className="size-3.5" />} {build ? t("Suggest") : t("Ask")}
        </KitButton>
      </form>
      <p className="text-[11px] text-stone-500">
        {build
          ? t("Suggestions are made from this world, hidden truths included, and are not in it. Take the ones you want to the forge and tick what to keep there.")
          : t("Answered from this world only, hidden truths included. Each source under an answer is a passage it rests on.")}
      </p>
      {api.error ? <PanelError>{api.error}</PanelError> : null}
      <ul className="flex flex-col gap-2">
        {answers.map((entry) => (
          <AnswerCard key={entry.key} entry={entry} named={named} onOpen={onOpen} forgeBusy={forgeBusy} onForge={toForge} />
        ))}
      </ul>
    </div>
  );
}

function AnswerCard({ entry, named, onOpen, forgeBusy, onForge }: { entry: Answer; named: Named[]; onOpen: (ref: string) => void; forgeBusy: boolean; onForge: (suggested: string) => void }) {
  const t = useT();
  const cited = useMemo(() => new Set(entry.sources.map((source) => source.n)), [entry.sources]);
  const sourceId = (n: number) => `ask-${entry.key}-source-${n}`;
  const goTo = (n: number) => {
    const target = document.getElementById(sourceId(n));
    if (!target) return;
    target.scrollIntoView({ block: "nearest", behavior: "smooth" });
    target.focus({ preventScroll: true });
  };
  const words = (text: string, at: number): ReactNode[] =>
    mentionSegments(text, named).map((segment, index) =>
      segment.ref ? (
        <button key={`${at}-${index}`} type="button" onClick={() => onOpen(segment.ref!)} className="text-amber-200 underline decoration-amber-500/40 underline-offset-2 hover:text-amber-100">
          {segment.text}
        </button>
      ) : (
        <span key={`${at}-${index}`}>{segment.text}</span>
      ),
    );
  // The answer's words with its names linked, and each citation a button to
  // its source. A number the answer made up is left out.
  const body: ReactNode[] = [];
  let from = 0;
  for (const match of entry.answer.matchAll(CITATION)) {
    body.push(...words(entry.answer.slice(from, match.index), from));
    for (const n of citationNumbers(match[1])) {
      if (!cited.has(n)) continue;
      body.push(
        <button key={`cite-${match.index}-${n}`} type="button" onClick={() => goTo(n)} aria-label={`Source ${n}`} className="mx-0.5 inline-flex min-h-6 min-w-6 items-center justify-center rounded border border-amber-500/40 px-1 align-baseline text-[11px] leading-none text-amber-200 hover:bg-amber-400/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400">
          {n}
        </button>,
      );
    }
    from = match.index + match[0].length;
  }
  body.push(...words(entry.answer.slice(from), from));
  const uncited = entry.read.filter((passage) => !cited.has(passage.n));

  return (
    <li className="panel motion-pop rounded-lg p-3">
      <p className="text-xs text-amber-200/90">{entry.question}</p>
      {entry.answer ? <p className="mt-1.5 whitespace-pre-wrap text-sm leading-6 text-stone-200">{body}</p> : null}
      {entry.suggested !== undefined ? (
        <section aria-label={t("Suggestions")} data-testid="ask-suggestions" className="mt-2.5 rounded-md border border-dashed border-amber-500/40 p-2.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className="text-[11px] uppercase tracking-[0.12em] text-amber-200/90">{t("Suggestions")}</h4>
            <span className="rounded-md border border-stone-600 px-1.5 py-0.5 text-[10px] uppercase tracking-[0.12em] text-stone-400">{t("Not in the world")}</span>
          </div>
          {entry.suggested ? (
            <>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-6 text-stone-200">{words(entry.suggested, -1)}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <KitButton tone="small" disabled={forgeBusy} onClick={() => onForge(entry.suggested!)}>
                  <Sparkles className="size-3.5" /> {t("Take to the forge")}
                </KitButton>
                <p className="min-w-0 flex-1 text-[11px] text-stone-500">
                  {forgeBusy ? t("The forge has a list waiting. Finish it there first.") : t("Nothing is added to the world until you tick it in the forge.")}
                </p>
              </div>
            </>
          ) : (
            <p className="mt-1 text-xs text-stone-400">{t("The model suggested nothing. Ask again, or say more of what you want.")}</p>
          )}
        </section>
      ) : null}
      <section aria-label="Sources" className="mt-2.5 border-t border-stone-800/80 pt-2">
        <h4 className="text-[11px] uppercase tracking-[0.12em] text-stone-500">Sources</h4>
        {entry.sources.length ? (
          <ol className="mt-1.5 flex flex-col gap-2">
            {entry.sources.map((source) => (
              <li key={source.n} id={sourceId(source.n)} tabIndex={-1} className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60">
                <PassageCard passage={source} onOpen={onOpen} />
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-1 text-xs text-stone-400">The answer cites no passage. Check it against the world before you use it.</p>
        )}
        {entry.omitted.count ? (
          <p className="mt-2 text-xs text-stone-400">{omittedLine(entry.omitted)} Ask about one of them by name to read it.</p>
        ) : null}
        {uncited.length ? (
          <details className="mt-2 text-xs text-stone-400">
            <summary className="flex min-h-10 cursor-pointer items-center rounded-md px-1 hover:text-stone-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400">
              {uncited.length} other passage{uncited.length === 1 ? "" : "s"} read, not cited
            </summary>
            <ol className="mt-1 flex flex-col gap-2">
              {uncited.map((passage) => (
                <li key={passage.n}>
                  <PassageCard passage={passage} onOpen={onOpen} />
                </li>
              ))}
            </ol>
          </details>
        ) : null}
      </section>
    </li>
  );
}

function PassageCard({ passage, onOpen }: { passage: AskPassage; onOpen: (ref: string) => void }) {
  const meaning = canonMeaning(passage.canon);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className="font-mono text-[11px] text-amber-200/80">[{passage.n}]</span>
        {passage.ref ? (
          <button type="button" onClick={() => onOpen(passage.ref)} className="min-h-6 pointer-coarse:min-h-10 text-left text-amber-200 underline decoration-amber-500/40 underline-offset-2 hover:text-amber-100">
            {passage.name}
          </button>
        ) : (
          <span className="text-stone-200">{passage.name}</span>
        )}
        <span className="text-stone-500">{partWords(passage.part, passage.at, passage.of)}</span>
        {passage.canon !== "canon" ? (
          <span title={meaning} className="rounded-md border border-stone-600 px-1.5 py-0.5 text-[10px] uppercase tracking-[0.12em] text-stone-400">
            {passage.canon}
            <span className="sr-only">: {meaning.slice(passage.canon.length + 2)}</span>
          </span>
        ) : null}
        {passage.dmOnly ? <span className="rounded-md border border-rose-500/40 px-1.5 py-0.5 text-[10px] uppercase tracking-[0.12em] text-rose-300">GM only</span> : null}
      </div>
      <blockquote className="border-l-2 border-stone-700 pl-2 text-xs leading-5 text-stone-300">{passage.text}</blockquote>
    </div>
  );
}
