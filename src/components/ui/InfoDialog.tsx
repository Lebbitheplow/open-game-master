"use client";

import { hasPublicationKind } from "@/lib/content/publication-locales";
import { readingField, contentReadingData } from "@/lib/content/published-reading-logic";
import { scopeQuery, useContentScope } from "@/lib/content-scope";
import { MakeItYours, useCopyOffer } from "@/components/MakeItYours";
import { Info, Loader2 } from "lucide-react";
import { Tooltip } from "@/components/ui/Tooltip";
import { GameIcon } from "@/components/ui/GameIcon";
import type { IconRef } from "@/lib/icons";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { Dialog } from "@/components/ui/Dialog";
import type { ItemSheet } from "@/lib/help/item-sheet";
import { firstSentence, parseRulesBlocks, rulesTableCells } from "@/lib/help/rules-text";
import { textKey } from "@/lib/language/text-logic";

// The "what does this do?" affordance, used everywhere a game term appears.
//
// Built on the shared Dialog rather than a popover on purpose: Radix tooltips
// never open on a touch tap, and the session layout is used on phones. A
// dialog behaves identically with a mouse, a finger and a keyboard.
//
// Text can be passed directly (features, glossary terms) or fetched lazily
// from the content pack by {kind, slug} for spells, feats and items, which is
// what /api/content/[kind]/[slug] was built for.

// `name` lets the lookup recover when a row's slug is not the plain
// slugified name (third-party documents pick their own), by falling back to
// a search.
export type ContentRef = { kind: string; slug: string; name?: string };

// Content-pack descriptions are markdown-ish: headings, bold, italics, tables.
// The block structure comes from src/lib/help/rules-text.ts, which knows the
// pack's quirks; this only turns each block into elements.
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /(\[[^\]\n]+\]\((?:#[\w-]+|https?:\/\/[^\s)]+|\/(?!\/)[^\s)]+)\)|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|(?<![\w])_[^_\n]+_(?![\w]))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) {
      out.push(text.slice(last, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${index}`;
    index += 1;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
    if (link) {
      out.push(<a key={key} href={link[2]} className="underline underline-offset-2">{link[1]}</a>);
    } else if (token.startsWith("**")) {
      out.push(
        <strong key={key} className="font-medium text-stone-200">
          {token.slice(2, -2)}
        </strong>,
      );
    } else {
      out.push(
        <em key={key} className="text-stone-300">
          {token.slice(1, -1)}
        </em>,
      );
    }
    last = match.index + token.length;
  }
  if (last < text.length) {
    out.push(text.slice(last));
  }
  return out;
}

export function renderRules(text: string): ReactNode {
  return parseRulesBlocks(text).map((block, blockIndex) => {
    switch (block.kind) {
      case "table":
        return (
          <div
            key={blockIndex}
            className="max-w-full overflow-x-auto rounded-md bg-stone-900/60 p-2 text-xs leading-relaxed text-stone-400"
          >
            <table className="w-full border-collapse text-left"><tbody>
              {block.rows.filter(row => !rulesTableCells(row).every(cell => /^:?-+:?$/.test(cell))).map((row, i) => <tr key={i}>
                {rulesTableCells(row).map((cell, j) => i === 0 ? <th key={j} className="border-b border-stone-700 px-2 py-1 font-medium">{renderInline(cell, `${blockIndex}-${i}-${j}`)}</th> : <td key={j} className="px-2 py-1 align-top">{renderInline(cell, `${blockIndex}-${i}-${j}`)}</td>)}
              </tr>)}
            </tbody></table>
          </div>
        );
      case "list":
        return (
          <ul key={blockIndex} className="list-disc space-y-1 pl-4">
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{renderInline(item, `${blockIndex}-${itemIndex}`)}</li>
            ))}
          </ul>
        );
      case "heading":
        // A heading line becomes a small label rather than showing its hashes.
        return (
          <p key={blockIndex} id={block.id} className="reveal mb-1 text-xs font-medium uppercase tracking-wide text-amber-200/80">
            {block.text}
          </p>
        );
      default:
        return <p key={blockIndex}>{renderInline(block.text, String(blockIndex))}</p>;
    }
  });
}

// Loads a content-pack entry's description on first open, so opening a sheet
// with forty spells on it costs nothing until one is actually inspected.
function ContentBody({ reference, fallbackText }: { reference: ContentRef; fallbackText?: string | null }) {
  // The table the dialog opened at reads its DMs' homebrew.
  const scope = useContentScope();
  const t = useT();
  const [state, setState] = useState<{ text: string | null; loading: boolean }>({
    text: null,
    loading: true,
  });

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const { describeContentEntry } = await import("@/lib/help");
        const { needsNote } = await import("@/lib/content/levelup-logic");
        const headers = { "X-Odm-Locale": t.locale };
        // An entry built on rules this game does not play, or played from
        // mechanics the app read and nobody checked, says so first (issue
        // #570). The note is the reader's words — the keyed "best effort"
        // line, whose English is reading-logic's constant.
        const withNote = (entry: { needs?: Parameters<typeof needsNote>[0]; bestEffort?: boolean } | undefined, text: string | null) => {
          const notes = [needsNote(entry?.needs ?? []), entry?.bestEffort ? t("Best effort: the app read this entry's rules from its text, and nobody has checked that reading yet. If it plays differently from what the text says, the text and the GM win, and a workshop copy can fix it for your table.") : null].filter(Boolean);
          return text && notes.length ? `${notes.join("\n\n")}\n\n${text}` : text;
        };
        const response = await fetch(
          `/api/content/${reference.kind}/${encodeURIComponent(reference.slug)}${scopeQuery(scope)}`,
          { headers },
        );
        if (response.ok) {
          const data = await response.json();
          // A background's feature asked by name opens that feature, and a
          // species' trait asked by name opens that trait (issue 1540).
          const focus = reference.kind === "backgrounds" && reference.name ? readingField(data?.entry?.reading, "feature", reference.name) : reference.kind === "races" ? reference.name : undefined;
          const text = withNote(data?.entry, describeContentEntry(contentReadingData(data?.entry), focus, t));
          if (text) {
            if (!cancelled) {
              setState({ text, loading: false });
            }
            return;
          }
        }
        // The slug guessed from the name missed, or the row it found carries
        // no text. Search by name and take an exact match.
        const wanted = textKey(reference.name ?? reference.slug);
        const search = await fetch(
          // mechanics=1 brings in the bundled rows a plain search leaves out
          // (backgrounds, classes, and with no pack races and subclasses);
          // reading=1 still attaches the reader's translation beside them.
          `/api/content/${reference.kind}?q=${encodeURIComponent(wanted)}&limit=20&mechanics=1&reading=1${scopeQuery(scope, "&")}`,
          { headers },
        );
        const results = search.ok ? ((await search.json()).results ?? []) : [];
        const hit = results.find(
          (entry: { name: string }) => textKey(entry.name) === wanted,
        );
        if (!cancelled) {
          setState({ text: withNote(hit, describeContentEntry(contentReadingData(hit), undefined, t)), loading: false });
        }
      } catch {
        if (!cancelled) {
          setState({ text: null, loading: false });
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [reference.kind, reference.slug, reference.name, scope, t]);

  if (state.loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-stone-500">
        <Loader2 className="size-4 animate-spin" /> {t("Looking it up...")}
      </p>
    );
  }
  if (!state.text) {
    if (fallbackText?.trim()) return <>{renderRules(fallbackText)}</>;
    return (
      <p className="text-sm text-stone-500">
        {t("No description available. The content pack may not be installed, or this entry was added by hand.")}
      </p>
    );
  }
  return <>{renderRules(state.text)}</>;
}

function StatTile({ label, value, note }: { label: string; value: string | null; note?: string | null }) {
  return (
    <div className="rounded-md border border-stone-800 bg-stone-900/60 px-2.5 py-2">
      <p className="text-[10px] uppercase tracking-wider text-stone-500">{label}</p>
      <p className={cn("font-display text-base leading-tight", value ? "text-amber-100" : "text-stone-600")}>
        {value ?? "—"}
      </p>
      {note ? <p className="text-[11px] leading-tight text-stone-400">{note}</p> : null}
    </div>
  );
}

function ItemSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <p className="text-xs font-medium uppercase tracking-wide text-amber-200/80">{title}</p>
      {children}
    </section>
  );
}

function RuleList({ rows }: { rows: Array<{ label: string; text: string | null }> }) {
  return (
    <dl className="space-y-1.5">
      {rows.map((row) => (
        <div key={row.label} className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
          <dt className="shrink-0 font-medium text-stone-200 sm:w-32">{row.label}</dt>
          <dd className="text-stone-400">{row.text ?? ""}</dd>
        </div>
      ))}
    </dl>
  );
}

// The item card: what it is, weight and value always on show, then the
// armour or weapon stats, then the long text when there is any. The facts
// come from every row that shares the name plus the bundled SRD tables
// (src/lib/help/item-sheet.ts), so a v1 table row with no prose, a v2 gear
// row with no stats and a genre item the pack lacks all get a full card.
function ItemBody({ reference }: { reference: ContentRef }) {
  const scope = useContentScope();
  const t = useT();
  const [state, setState] = useState<{ sheet: ItemSheet | null; loading: boolean }>({
    sheet: null,
    loading: true,
  });

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const name = (reference.name ?? reference.slug).trim();
      const wanted = textKey(name);
      const headers = { "X-Odm-Locale": t.locale };
      const readJson = async (response: Response) => (response.ok ? response.json() : null);
      try {
        const [{ buildItemSheet }, direct, search] = await Promise.all([
          import("@/lib/help/item-sheet"),
          fetch(`/api/content/items/${encodeURIComponent(reference.slug)}${scopeQuery(scope)}`, { headers }).then(readJson).catch(() => null),
          fetch(`/api/content/items?q=${encodeURIComponent(wanted)}&limit=20${scopeQuery(scope, "&")}`, { headers }).then(readJson).catch(() => null),
        ]);
        const hits = ((search?.results ?? []) as Array<{ name: string; data?: Record<string, unknown> }>)
          .filter((entry) => textKey(entry.name) === wanted)
          .map((entry) => contentReadingData(entry));
        // A bundled stand-in (the book's gear row, a kit's keepsake: the
        // content route's `fallback`) fills only what the pack's rows lack,
        // so a translated pack row keeps its words.
        const own = contentReadingData(direct?.entry);
        const sheet = buildItemSheet(name, direct?.fallback ? [...hits, own] : [own, ...hits], { t, locale: t.locale });
        if (!cancelled) {
          setState({ sheet, loading: false });
        }
      } catch {
        if (!cancelled) {
          setState({ sheet: null, loading: false });
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [reference.slug, reference.name, scope, t]);

  if (state.loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-stone-500">
        <Loader2 className="size-4 animate-spin" /> {t("Looking it up...")}
      </p>
    );
  }
  const sheet = state.sheet;
  if (!sheet) {
    return (
      <p className="text-sm text-stone-500">
        {t("No details available. The content pack may not be installed, or this item was added by hand.")}
      </p>
    );
  }

  const tags = [
    sheet.rarity,
    sheet.attunement ? t("Requires attunement") : null,
    sheet.bonus ? t("+{bonus} magic", { bonus: sheet.bonus }) : null,
  ].filter((tag): tag is string => Boolean(tag));
  const tiles: Array<{ label: string; value: string | null; note?: string | null }> = [
    { label: t("Weight"), value: sheet.weight },
    { label: t("Value"), value: sheet.cost },
  ];
  if (sheet.armor) {
    tiles.push({ label: sheet.armor.shield ? t("AC bonus") : t("Armor class"), value: sheet.armor.ac });
  }
  if (sheet.weapon) {
    tiles.push({
      label: t("Damage"),
      value: sheet.weapon.damage ?? t("None"),
      note: sheet.weapon.damageType,
    });
    if (sheet.weapon.range) {
      tiles.push({ label: t("Range"), value: sheet.weapon.range });
    }
  }

  const armorRows: Array<{ label: string; text: string | null }> = [];
  if (sheet.armor) {
    if (sheet.armor.shield) {
      armorRows.push({ label: t("Shield"), text: t("Carried in one hand; only one shield counts at a time.") });
    }
    if (sheet.armor.dex) {
      armorRows.push({ label: t("Dexterity"), text: sheet.armor.dex });
    }
    armorRows.push({
      label: t("Strength"),
      text: sheet.armor.strength
        ? t("Needs {strength}; below that, your speed drops by 10 feet while wearing it.", { strength: sheet.armor.strength })
        : t("No minimum."),
    });
    armorRows.push({
      label: t("Stealth"),
      text: sheet.armor.stealthDisadvantage
        ? t("Disadvantage on Dexterity (Stealth) checks while wearing it.")
        : t("No penalty."),
    });
  }
  const weaponRows: Array<{ label: string; text: string | null }> = [];
  if (sheet.weapon) {
    if (sheet.bonus) {
      weaponRows.push({ label: t("+{bonus} weapon", { bonus: sheet.bonus }), text: t("Adds {bonus} to attack and damage rolls.", { bonus: sheet.bonus }) });
    }
    for (const property of sheet.weapon.properties) {
      weaponRows.push({ label: property.name, text: property.blurb });
    }
    if (sheet.weapon.damageType && sheet.weapon.damageBlurb) {
      weaponRows.push({ label: `${capitalize(sheet.weapon.damageType)}`, text: sheet.weapon.damageBlurb });
    }
    if (!sheet.weapon.damage) {
      weaponRows.push({ label: t("No damage"), text: t("It does not hurt on its own; its special rules say what it does.") });
    }
  }

  return (
    <div className="space-y-4">
      {sheet.type || tags.length ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {sheet.type ? <span className="text-sm font-medium text-stone-200">{sheet.type}</span> : null}
          {tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-amber-200/20 bg-amber-200/5 px-2 py-0.5 text-[10px] uppercase tracking-wider text-amber-200/80"
            >
              {tag}
            </span>
          ))}
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))]">
        {tiles.map((tile) => (
          <StatTile key={tile.label} {...tile} />
        ))}
      </div>
      {armorRows.length ? (
        <ItemSection title={t("Armor")}>
          <RuleList rows={armorRows} />
        </ItemSection>
      ) : null}
      {weaponRows.length ? (
        <ItemSection title={t("Weapon")}>
          <RuleList rows={weaponRows} />
        </ItemSection>
      ) : null}
      {sheet.description ? (
        <ItemSection title={t("Description")}>
          <div className="space-y-2 border-t border-stone-800 pt-2">{renderRules(sheet.description)}</div>
        </ItemSection>
      ) : null}
    </div>
  );
}

function capitalize(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

// The ⓘ button plus its dialog. `label` names the thing; `text` is its
// description, or omit it and pass `reference` to fetch one.
export function InfoButton({
  label,
  text,
  reference,
  meta,
  note,
  className,
  size = "sm",
}: {
  label: string;
  text?: string | null;
  reference?: ContentRef;
  // A short line under the title: spell level and school, feature level, and
  // so on.
  meta?: string;
  // A rules line read before the entry itself, whichever way the entry
  // loads: how much of a spell the server settles (src/lib/srd/spell-support.ts).
  note?: string;
  className?: string;
  size?: "sm" | "md";
}) {
  const [open, setOpen] = useState(false);
  const t = useT();
  // Nothing to say and nothing to look up: render no control at all rather
  // than a button that opens an empty box.
  if (!text?.trim() && !reference) {
    return null;
  }
  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(true);
        }}
        aria-label={t("What is {label}?", { label })}
        // tap-reach: the glyph stays small in its line, a finger gets 40 px
        // round it (audit WA-08).
        className={cn(
          "tap-reach inline-flex shrink-0 items-center justify-center rounded-full text-stone-500 transition-colors hover:text-amber-200",
          className,
        )}
      >
        <Info className={size === "md" ? "size-4" : "size-3.5"} />
      </button>
      <InfoDialog
        open={open}
        onOpenChange={setOpen}
        title={label}
        meta={meta}
        note={note}
        text={text}
        reference={reference}
      />
    </>
  );
}

// A list of named things, each with its own ⓘ. Replaces the comma-joined
// strings the sheets used to print for features, feats and spells.
export function InfoChipList({
  items,
  emptyText,
}: {
  items: Array<{
    name: string;
    text?: string | null;
    meta?: string;
    reference?: ContentRef;
    // Rendered after the name, e.g. "(story)" for a feature the DM granted.
    note?: string;
    // The painted icon that leads the chip, when the thing has one.
    icon?: IconRef;
    // What leads the chip in the painting's place, when the painting cannot
    // be read at the chip's size (a carried item: src/lib/srd/
    // item-category-logic.ts). The painting stays in the hover, where it has
    // room, and the label is said for the picture.
    // Its tone names the kind on the chip (data-tone) and its style tints it
    // (src/lib/srd/item-category-logic.ts itemToneStyle).
    lead?: { icon: IconRef; label: string; tone?: string; style?: CSSProperties };
    // The thing's own name on the chip (data-chip), for a list whose chips
    // are picked up: the shown name is translated and carries a count.
    id?: string;
    // The chip can be dragged somewhere (the sheet's paperdoll), so a mouse
    // shows the open hand over it.
    grab?: boolean;
  }>;
  emptyText?: string;
}) {
  const t = useT();
  if (!items.length) {
    return emptyText ? <p className="text-xs text-stone-500">{emptyText}</p> : null;
  }
  return (
    <div className="stagger-pop flex flex-wrap gap-1.5">
      {items.map((item, index) => {
        const line = firstLine(item.text);
        return (
          <span
            // Two of one name (Elemental Adept, taken for two types) are two
            // chips.
            key={items.findIndex((other) => other.name === item.name) === index ? item.name : `${item.name} ${index}`}
            className={cn("info-chip", item.grab && "cursor-grab select-none")}
            data-chip={item.id}
            data-grab={item.grab ? "" : undefined}
            data-tone={item.lead?.tone}
            style={item.lead?.style}
          >
            <Tooltip
              content={
                <span className="flex items-start gap-2.5">
                  {/* A Hand card's painting is twice as wide as it is tall. */}
                  {item.icon ? <GameIcon icon={item.icon} size={item.icon.kind === "action" ? "h-12 w-24" : "size-12"} className="shrink-0" /> : null}
                  <span className="min-w-0">
                    <span className="block font-display text-[13px] tracking-wide text-amber-100">{item.name}</span>
                    {(item.meta ?? item.lead?.label) ? <span className="block text-[10px] uppercase tracking-wider text-stone-500">{item.meta ?? item.lead?.label}</span> : null}
                    <span className="mt-0.5 block text-stone-300">{line ?? t("Select the mark beside it for the full entry.")}</span>
                  </span>
                </span>
              }
            >
              <span className="flex min-w-0 items-center gap-1.5" tabIndex={-1}>
                {item.lead ? (
                  <>
                    <GameIcon icon={item.lead.icon} size="size-8" className="tone-rim" />
                    <span className="sr-only">{item.lead.label}:</span>
                  </>
                ) : item.icon ? (
                  <GameIcon icon={item.icon} size="size-8" />
                ) : null}
                <span className="truncate">{item.name}</span>
                {item.note ? <span className="text-stone-500">{item.note}</span> : null}
              </span>
            </Tooltip>
            <InfoButton
              label={item.name}
              meta={item.meta}
              text={item.text}
              reference={item.reference}
            />
          </span>
        );
      })}
    </div>
  );
}

// The first sentence of a write-up, for the hover preview, markdown removed.
function firstLine(text: string | null | undefined): string | null {
  return firstSentence(text);
}

export function InfoDialog({
  open,
  onOpenChange,
  title,
  meta,
  note,
  text,
  reference,
  icon,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  meta?: string;
  note?: string;
  text?: string | null;
  reference?: ContentRef;
  // The thing's painting. An action card's rectangular painting (from
  // cardArtwork, src/lib/battlemap/card-art.ts) spans the top at its own
  // 256x128; a round icon sits beside the meta line.
  icon?: IconRef;
  children?: ReactNode;
}) {
  // A catalog entry read where a copy of it is worth offering
  // (src/components/MakeItYours.tsx).
  const offersCopy = useCopyOffer() && reference !== undefined;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} width="w-[min(92vw,32rem)]">
      <InfoBody meta={meta} note={note} text={text} reference={reference} icon={icon}>
        {children}
        {offersCopy ? <MakeItYours entry={{ kind: reference.kind, slug: reference.slug, name: reference.name ?? title }} newTab /> : null}
      </InfoBody>
    </Dialog>
  );
}

// What the info dialog shows under its title, for the places that show the
// same write-up without a dialog (the builder's picks beside its steps).
export function InfoBody({
  meta,
  note,
  text,
  reference,
  icon,
  children,
  large,
}: {
  meta?: string;
  note?: string;
  text?: string | null;
  reference?: ContentRef;
  icon?: IconRef;
  children?: ReactNode;
  // The text at 1rem, where it is read beside the picks rather than in a
  // dialog opened to read it.
  large?: boolean;
}) {
  const t = useT();
  const metaLine = meta ? <p className="reveal text-xs uppercase tracking-wide text-amber-200/70">{meta}</p> : null;
  return (
    <>
      {icon?.kind === "action" ? (
        <div className="mb-3 space-y-2">
          <GameIcon icon={icon} size="mx-auto flex h-32 w-64 max-w-full" />
          {metaLine}
        </div>
      ) : icon ? (
        <div className="mb-3 flex items-center gap-3">
          <GameIcon icon={icon} size="size-16" />
          {metaLine}
        </div>
      ) : metaLine ? (
        <div className="mb-3">{metaLine}</div>
      ) : null}
      <div className={cn("space-y-2 leading-relaxed text-stone-400", large ? "text-base" : "text-sm")}>
        {note ? <div className="rounded border border-amber-300/20 bg-amber-300/5 px-2.5 py-1.5 text-stone-300">{renderRules(note)}</div> : null}
        {reference && reference.kind !== "items" && hasPublicationKind(t.locale, reference.kind) ? (
          <ContentBody reference={reference} fallbackText={text} />
        ) : text?.trim() ? (
          renderRules(text)
        ) : reference?.kind === "items" ? (
          <ItemBody reference={reference} />
        ) : reference ? (
          <ContentBody reference={reference} />
        ) : null}
        {children}
      </div>
    </>
  );
}
