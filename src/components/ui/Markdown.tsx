"use client";

import { inlineExpression } from "@/lib/dm/inline-dice-logic";
import { Dices, Languages } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { trainingLanguageLabel } from "@/lib/content/names";
import { loreParts } from "@/lib/dm/lore-fences-logic";
import { splitLoreLinks, type LoreLinkTarget, type LoreStyle } from "@/lib/dm/world-lore-logic";
import { useLocale, useT } from "@/lib/locale";

// The small markdown a world bible needs, rendered to React and never to
// HTML: headings, bold, italics, code, bullet and numbered lists, and the
// [[Name]] links between documents. Anything else is a paragraph. No
// dependency, no HTML injection, and it reads the same on a phone.

type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "paragraph"; text: string }
  // A :::secret fence (docs/vtt-parity-implementation-plan.md 5.1): kept
  // for the DM seat, dropped for everyone else before this runs.
  | { kind: "secret"; blocks: Block[] }
  // A passage in a language (issue #1609): its words where this seat reads
  // it, nothing in it where the server kept them back.
  | { kind: "language"; language: string; blocks: Block[] };

function blocks(source: string): Block[] {
  return loreParts(source).flatMap((part): Block[] =>
    part.kind === "text"
      ? textBlocks(part.text)
      : part.kind === "secret"
        ? [{ kind: "secret", blocks: blocks(part.text) }]
        : [{ kind: "language", language: part.language, blocks: blocks(part.text) }],
  );
}

function textBlocks(source: string): Block[] {
  const out: Block[] = [];
  const lines = source.split("\n");
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (paragraph.length) {
      out.push({ kind: "paragraph", text: paragraph.join(" ") });
      paragraph = [];
    }
    if (list) {
      out.push({ kind: "list", ...list });
      list = null;
    }
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    const bullet = /^\s*[-*]\s+(.+)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (!line.trim()) {
      flush();
      continue;
    }
    if (heading) {
      flush();
      out.push({ kind: "heading", level: heading[1].length, text: heading[2] });
      continue;
    }
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      if (paragraph.length) {
        flush();
      }
      if (!list || list.ordered !== ordered) {
        if (list) {
          out.push({ kind: "list", ...list });
        }
        list = { ordered, items: [] };
      }
      list.items.push((bullet ?? numbered)![1]);
      continue;
    }
    if (list) {
      flush();
    }
    paragraph.push(line.trim());
  }
  flush();
  return out;
}

const INLINE = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;

// [[1d6]] in a handout, a house rule or a lore entry is a die to roll, not
// a link (docs/vtt-parity-implementation-plan.md 5.6), read by the same rule
// the server rolls them by (inline-dice-logic.ts), so the chips count the
// dice the way the kept totals do.
function RollChip({ expression, index, kept, onRoll }: { expression: string; index: number; kept?: number; onRoll?: (expression: string, index: number) => Promise<number | null> }) {
  const [result, setResult] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = result ?? kept ?? null;
  return (
    <button
      type="button"
      disabled={!onRoll || busy}
      aria-busy={busy}
      onClick={async () => {
        if (!onRoll) {
          return;
        }
        setBusy(true);
        try {
          setResult(await onRoll(expression, index));
        } finally {
          setBusy(false);
        }
      }}
      title={onRoll ? (shown !== null ? `${expression} came to ${shown}. Roll it again` : `Roll ${expression}`) : expression}
      aria-label={onRoll ? (shown !== null ? `${expression} came to ${shown}. Roll it again` : `Roll ${expression}`) : expression}
      data-testid="inline-die"
      className="motion-press inline-flex min-h-7 items-center gap-1 rounded-md border border-amber-700/60 bg-amber-950/40 px-1.5 py-0 align-baseline font-mono text-[0.85em] text-amber-100 hover:bg-amber-900/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 disabled:opacity-70"
    >
      <Dices className="size-3" aria-hidden="true" />
      {expression}
      {shown !== null ? <span key={shown} className="fx-pop font-semibold text-amber-300">{shown}</span> : null}
    </button>
  );
}

type InlineOptions = {
  onRoll?: (expression: string, index: number) => Promise<number | null>;
  totals?: Record<number, number>;
  // Counts the dice in reading order across blocks, so each chip knows its
  // place in the text and the kept total that goes with it.
  dice: { next: number };
};

function inline(
  text: string,
  targets: LoreLinkTarget[],
  onLink?: (target: LoreLinkTarget) => void,
  options: InlineOptions = { dice: { next: 0 } },
): ReactNode[] {
  const nodes: ReactNode[] = [];
  splitLoreLinks(text, targets).forEach((segment, index) => {
    const expression = segment.kind === "link" ? inlineExpression(segment.name) : null;
    if (expression) {
      const at = options.dice.next++;
      nodes.push(<RollChip key={`roll-${index}`} expression={expression} index={at} kept={options.totals?.[at]} onRoll={options.onRoll} />);
      return;
    }
    if (segment.kind === "link") {
      nodes.push(
        segment.target && onLink ? (
          <button
            key={`link-${index}`}
            type="button"
            onClick={() => onLink(segment.target as LoreLinkTarget)}
            className="rounded-sm border-b border-dotted border-amber-400/60 text-amber-200 hover:text-amber-100"
          >
            {segment.name}
          </button>
        ) : (
          <span
            key={`link-${index}`}
            className={cn("rounded-sm", segment.target ? "text-amber-200" : "text-stone-400 line-through decoration-stone-600")}
            title={segment.target ? `A ${segment.target.kind}` : "Nothing by this name yet"}
          >
            {segment.name}
          </span>
        ),
      );
      return;
    }
    segment.text.split(INLINE).forEach((piece, at) => {
      if (!piece) {
        return;
      }
      const key = `t-${index}-${at}`;
      if (piece.startsWith("**") && piece.endsWith("**")) {
        nodes.push(<strong key={key} className="text-stone-100">{piece.slice(2, -2)}</strong>);
      } else if (piece.startsWith("*") && piece.endsWith("*")) {
        nodes.push(<em key={key}>{piece.slice(1, -1)}</em>);
      } else if (piece.startsWith("`") && piece.endsWith("`")) {
        nodes.push(<code key={key} className="rounded bg-stone-900 px-1 text-[0.9em] text-amber-100">{piece.slice(1, -1)}</code>);
      } else {
        nodes.push(piece);
      }
    });
  });
  return nodes;
}

// The three dressings (docs/vtt-parity-implementation-plan.md 5.6):
// plain for the bible, parchment for a letter or a page, notice for a
// poster. The two paper styles are in globals.css.
const STYLE_CLASS: Record<LoreStyle, { root: string; heading: string; body: string }> = {
  plain: { root: "space-y-1.5 text-[12px] leading-5 text-stone-300", heading: "font-display tracking-wide text-amber-50", body: "" },
  parchment: { root: "parchment space-y-2 font-serif text-[13px] leading-6", heading: "font-display tracking-wide", body: "" },
  notice: { root: "notice space-y-2 text-[13px] leading-6", heading: "font-display uppercase tracking-[0.14em] text-center", body: "text-center" },
};

export function Markdown({
  source,
  targets = [],
  onLink,
  className,
  style = "plain",
  dmView = false,
  onRoll,
  totals,
}: {
  source: string;
  // Names the [[links]] may resolve to.
  targets?: LoreLinkTarget[];
  onLink?: (target: LoreLinkTarget) => void;
  className?: string;
  style?: LoreStyle;
  // Renders :::secret blocks in a marked box instead of dropping them.
  dmView?: boolean;
  // Rolls a [[1d6]] chip; without it the chip is only a label. `index` is
  // which die in the text it is.
  onRoll?: (expression: string, index: number) => Promise<number | null>;
  // The totals already kept for the text's dice at a table, by index.
  totals?: Record<number, number>;
}) {
  const t = useT();
  const locale = useLocale();
  const rendered = blocks(source);
  const look = STYLE_CLASS[style];
  const options: InlineOptions = { onRoll, totals, dice: { next: 0 } };
  const renderBlocks = (list: Block[], keyPrefix = ""): ReactNode[] =>
    list.map((block, index) => {
      const key = `${keyPrefix}${index}`;
      if (block.kind === "secret") {
        if (!dmView) {
          return null;
        }
        return (
          <div key={key} className="rounded-md border border-dashed border-violet-700/70 bg-violet-950/30 px-2 py-1.5">
            <p className="mb-1 text-[10px] uppercase tracking-wide text-violet-300">Only the GM reads this</p>
            <div className="space-y-1.5">{renderBlocks(block.blocks, `${key}-`)}</div>
          </div>
        );
      }
      if (block.kind === "language") {
        const named = block.language ? t("Written in {language}", { language: trainingLanguageLabel(block.language, locale) }) : t("Written in an unknown language");
        // Drawn in the page's own ink, so it reads on parchment and a
        // notice as on the plain page. Keyed by whether it is open, so the
        // words arrive with the reveal when a spell opens them.
        const sealed = block.blocks.length === 0;
        return (
          <div key={`${key}-${sealed}`} className="reveal rounded-md border border-dashed border-current/40 px-2.5 py-1.5" data-testid={sealed ? "sealed-writing" : "language-writing"}>
            <p className="flex items-center gap-1.5 text-[11px] font-semibold opacity-85">
              <Languages className="size-3.5 shrink-0" aria-hidden="true" />
              {named}
            </p>
            {sealed ? (
              dmView ? null : <p className="italic opacity-85">{t("Only someone who reads it knows what it says.")}</p>
            ) : (
              <div className="mt-1 space-y-1.5">{renderBlocks(block.blocks, `${key}-`)}</div>
            )}
          </div>
        );
      }
      if (block.kind === "heading") {
        const size = block.level === 1 ? "text-base" : block.level === 2 ? "text-sm" : "text-[13px]";
        return (
          <p key={key} className={cn(look.heading, size)}>
            {inline(block.text, targets, onLink, options)}
          </p>
        );
      }
      if (block.kind === "list") {
        const Tag = block.ordered ? "ol" : "ul";
        return (
          <Tag key={key} className={cn("space-y-0.5 pl-5", block.ordered ? "list-decimal" : "list-disc")}>
            {block.items.map((item, at) => (
              <li key={at}>{inline(item, targets, onLink, options)}</li>
            ))}
          </Tag>
        );
      }
      return (
        <p key={key} className={look.body}>
          {inline(block.text, targets, onLink, options)}
        </p>
      );
    });
  return <div className={cn(look.root, className)}>{renderBlocks(rendered)}</div>;
}
