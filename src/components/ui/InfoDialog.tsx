"use client";

import { displayRulesMeta, displayRulesText } from "@/lib/i18n/rules-display-logic";

import { scopeQuery, useContentCampaign } from "@/lib/content-scope";
import { Info, Loader2 } from "lucide-react";
import { Tooltip } from "@/components/ui/Tooltip";
import { GameIcon } from "@/components/ui/GameIcon";
import type { IconRef } from "@/lib/icons";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { Dialog } from "@/components/ui/Dialog";
import type { ItemSheet } from "@/lib/help/item-sheet";
import { firstSentence, parseRulesBlocks } from "@/lib/help/rules-text";
import { textKey } from "@/lib/language/text-logic";
import { displayText } from "@/lib/i18n/display";
import type { Locale } from "@/lib/messages-logic";
import { srdDisplayPageId, srdDisplayPageMatchesKind } from "@/lib/rulebook/display-logic";
import { describeSpellDisplayEntry } from "@/lib/help";
import { spellDisplayTitle, type SpellDisplayEntry } from "@/lib/i18n/spell-display-logic";
import { itemSystemText, itemTagLabel, itemRarityLabel } from "@/lib/i18n/item-display-logic";
import { translate } from "@/lib/i18n/translate";
import { publishedClassRules } from "@/lib/i18n/published-class-display-logic";
import { referenceDescriptionText } from "@/lib/i18n/reference-display-logic";
import { needsDisplayNote } from "@/lib/i18n/needs-display-logic";
import { structuredPublishedDescription } from "@/lib/i18n/published-structured-display-logic";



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

async function readerDescription(entry: (NonNullable<Parameters<typeof srdDisplayPageId>[0]> & SpellDisplayEntry) | undefined, english: string | null, locale: Locale, kind: string, focus?: string): Promise<string | null> {
  if (locale !== "ru" || !entry || entry.source === "homebrew") return english;
  const sourceDescription = referenceDescriptionText(kind, entry, english, locale);
  const pageId = srdDisplayPageId(entry);
  // A creature's SRD page also carries its stat block. A newly translated
  // pack lore field must not replace that complete rules page with lore only.
  if (sourceDescription !== english && !(kind === "monsters" && pageId)) return sourceDescription;
  if (kind === "classes") {
    const sections = publishedClassRules(entry, locale);
    if (sections) return sections;
  }
  // A source spell can differ from the SRD book even under the same name.
  // Its own supplied definition wins; only a missing one uses the book.
  if (kind === "spells" && english) return describeSpellDisplayEntry(entry, locale) ?? displayRulesText(locale, english);
  if (pageId) {
    try {
      const response = await fetch(`/api/rulebook/pages/${pageId}`, { headers: { "X-Odm-Locale": locale } });
      const found = response.ok ? await response.json() : null;
      if (found?.page?.md && srdDisplayPageMatchesKind(found.page, kind)) return found.page.md;
    } catch { /* A missing book leaves the content pack's own text readable. */ }
  }
  if (sourceDescription !== english) return sourceDescription;
  const structured = structuredPublishedDescription(kind, entry, locale, focus);
  if (structured !== undefined) return structured;
  return english ? displayRulesText(locale, english, kind === "classes" ? entry.slug : undefined) : null;
}

// Content-pack descriptions are markdown-ish: headings, bold, italics, tables.
// The block structure comes from src/lib/help/rules-text.ts, which knows the
// pack's quirks; this only turns each block into elements.
function renderInline(text: string, keyPrefix: string, locale: Locale): ReactNode[] {
  const out: ReactNode[] = [];
  // A spell's trailing footnote star is not an opening emphasis marker.
  // Keep the existing foreign-language rendering while fixing Russian prose.
  const pattern = locale === "ru"
    ? /(<[bB][rR]\s*\/?>|\[[^\]\n]+\]\((?:https?:\/\/|page:)[^)\s]+\)|\*\*[^*]+\*\*|(?<![\p{L}\p{N}])\*[^*\s][^*]*\*|(?<![\w])_[^_\n]+_(?![\w]))/gu
    : /(<[bB][rR]\s*\/?>|\[[^\]\n]+\]\((?:https?:\/\/|page:)[^)\s]+\)|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|(?<![\w])_[^_\n]+_(?![\w]))/g;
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
    const link = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token);
    const internal = /^\[([^\]]+)\]\(page:([^)\s]+)\)$/.exec(token);
    if (/^<br\s*\/?>$/i.test(token)) {
      out.push(<br key={key} />);
    } else if (internal) {
      const [page, at] = internal[2].split("#", 2);
      const query = new URLSearchParams({ page });
      if (at) query.set("at", at);
      out.push(<a key={key} href={`/rulebook?${query}`} className="break-words text-amber-200 underline decoration-amber-200/40 underline-offset-2 hover:text-amber-100">{renderInline(internal[1], key, locale)}</a>);
    } else if (link) {
      out.push(<a key={key} href={link[2]} target="_blank" rel="noopener noreferrer" className="break-words text-amber-200 underline decoration-amber-200/40 underline-offset-2 hover:text-amber-100">{renderInline(link[1], key, locale)}</a>);
    } else if (token.startsWith("**")) {
      out.push(
        <strong key={key} className="font-medium text-stone-200">
          {locale === "ru" ? renderInline(token.slice(2, -2), key, locale) : token.slice(2, -2)}
        </strong>,
      );
    } else {
      out.push(
        <em key={key} className="text-stone-300">
          {locale === "ru" ? renderInline(token.slice(1, -1), key, locale) : token.slice(1, -1)}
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

// Authored prose keeps its content locale while table labels follow the interface.
export function renderRules(text: string, locale: Locale = "en", classId?: string, interfaceLocale: Locale = locale): ReactNode {
  return parseRulesBlocks(displayRulesText(locale, text, classId)).map((block, blockIndex) => {
    switch (block.kind) {
      case "table": {
        const cells = block.rows.map(row => row.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, "|")));
        const hasHeader = cells.length > 1 && cells[1].every(cell => /^:?-{2,}:?$/.test(cell));
        return (
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A wide rules table needs keyboard scrolling without widening its dialog.
          <div key={blockIndex} className="max-w-full overflow-x-auto rounded-md bg-stone-900/60 p-2" role="region" aria-label={translate(interfaceLocale, "Rules table")} tabIndex={0}>
            <table className="w-full border-collapse text-left text-xs leading-relaxed">
              {hasHeader ? <thead><tr>{cells[0].map((cell, column) => <th key={column} scope="col" className="border-b border-stone-700 px-2 py-1 align-top font-medium text-stone-200">{renderInline(cell, `${blockIndex}-h-${column}`, locale)}</th>)}</tr></thead> : null}
              <tbody>{cells.slice(hasHeader ? 2 : 0).map((row, index) => <tr key={index}>{row.map((cell, column) => (
                // Longer Russian prose must not split a die range into two lines.
                <td key={column} className={cn("border-b border-stone-800 px-2 py-1 align-top", interfaceLocale === "ru" && /^\d+(?:[-–/]\d+)?\+?$/.test(cell) && "whitespace-nowrap")}>{renderInline(cell, `${blockIndex}-${index}-${column}`, locale)}</td>
              ))}</tr>)}</tbody>
            </table>
          </div>
        );
      }
      case "list":
        return (
          <ul key={blockIndex} className="list-disc space-y-1 pl-4">
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{renderInline(item, `${blockIndex}-${itemIndex}`, locale)}</li>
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
        if (locale === "ru" && block.text.trim() === "---") return <hr key={blockIndex} className="border-stone-700" />;
        return <p key={blockIndex}>{renderInline(block.text, String(blockIndex), locale)}</p>;
    }
  });
}

// Loads a content-pack entry's description on first open, so opening a sheet
// with forty spells on it costs nothing until one is actually inspected.
function ContentBody({ reference }: { reference: ContentRef }) {
  // The table the dialog opened at reads its DMs' homebrew.
  const campaignId = useContentCampaign();
  const t = useT();
  const [state, setState] = useState<{ text: string | null; loading: boolean; preserveText: boolean }>({
    text: null,
    loading: true,
    preserveText: false,
  });

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const { describeContentEntry } = await import("@/lib/help");
        const headers = { "X-Odm-Locale": t.locale };
        // An entry built on rules this game does not play, or played from
        // mechanics the app read and nobody checked, says so first (issue
        // #570). The note is the reader's words — the keyed "best effort"
        // line, whose English is reading-logic's constant.
        const withNote = (entry: { needs?: Parameters<typeof needsDisplayNote>[0]; bestEffort?: boolean } | undefined, text: string | null) => {
          const notes = [needsDisplayNote(entry?.needs ?? [], t.locale), entry?.bestEffort ? t("Best effort: the app read this entry's rules from its text, and nobody has checked that reading yet. If it plays differently from what the text says, the text and the GM win, and a workshop copy can fix it for your table.") : null].filter(Boolean);
          return text && notes.length ? `${notes.join("\n\n")}\n\n${text}` : text;
        };
        const response = await fetch(
          `/api/content/${reference.kind}/${encodeURIComponent(reference.slug)}${scopeQuery(campaignId)}`,
          { headers },
        );
        if (response.ok) {
          const data = await response.json();
          // A background's feature asked by name opens that feature.
          const text = withNote(data?.entry, await readerDescription(data?.entry, describeContentEntry(data?.entry?.data, reference.kind === "backgrounds" ? reference.name : undefined), t.locale, reference.kind, reference.kind === "backgrounds" ? reference.name : undefined));
          if (text) {
            if (!cancelled) {
              setState({ text, loading: false, preserveText: data?.entry?.source === "homebrew" });
            }
            return;
          }
        }
        // The slug guessed from the name missed, or the row it found carries
        // no text. Search by name and take an exact match.
        const wanted = textKey(reference.name ?? reference.slug);
        const search = await fetch(
          `/api/content/${reference.kind}?q=${encodeURIComponent(wanted)}&limit=20&mechanics=1${scopeQuery(campaignId, "&")}`,
          { headers },
        );
        const results = search.ok ? ((await search.json()).results ?? []) : [];
        const hit = results.find(
          (entry: { name: string }) => textKey(entry.name) === wanted,
        );
        const text = withNote(hit, await readerDescription(hit, describeContentEntry(hit?.data), t.locale, reference.kind));
        if (!cancelled) setState({ text, loading: false, preserveText: hit?.source === "homebrew" });
      } catch {
        if (!cancelled) {
          setState({ text: null, loading: false, preserveText: false });
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [reference.kind, reference.slug, reference.name, campaignId, t]);

  if (state.loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-stone-500">
        <Loader2 className="size-4 animate-spin" /> {t("Looking it up...")}
      </p>
    );
  }
  if (!state.text) {
    return (
      <p className="text-sm text-stone-500">
        {t("No description available. The content pack may not be installed, or this entry was added by hand.")}
      </p>
    );
  }
  return <>{renderRules(state.text, state.preserveText ? "en" : t.locale, reference.kind === "classes" ? reference.slug : undefined, t.locale === "ru" ? "ru" : undefined)}</>;
}

function StatTile({ label, value, note }: { label: string; value: string | null; note?: string | null }) {
  const t = useT();
  return (
    <div className="rounded-md border border-stone-800 bg-stone-900/60 px-2.5 py-2">
      <p className="text-[10px] uppercase tracking-wider text-stone-500">{itemSystemText(label, t.locale)}</p>
      <p className={cn("font-display text-base leading-tight", value ? "text-amber-100" : "text-stone-600")}>
        {value ? itemSystemText(value, t.locale) : "—"}
      </p>
      {note ? <p className="text-[11px] leading-tight text-stone-400">{itemSystemText(note, t.locale)}</p> : null}
    </div>
  );
}

function ItemSection({ title, children }: { title: string; children: ReactNode }) {
  const t = useT();
  return (
    <section className="space-y-1.5">
      <p className="text-xs font-medium uppercase tracking-wide text-amber-200/80">{displayText(t.locale, title)}</p>
      {children}
    </section>
  );
}

function RuleList({ rows }: { rows: Array<{ label: string; text: string | null }> }) {
  const t = useT();
  return (
    <dl className="space-y-1.5">
      {rows.map((row) => (
        <div key={row.label} className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
          <dt className="shrink-0 font-medium text-stone-200 sm:w-32">{itemSystemText(row.label, t.locale)}</dt>
          <dd className="text-stone-400">{itemSystemText(row.text ?? "", t.locale)}</dd>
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
  const campaignId = useContentCampaign();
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
          fetch(`/api/content/items/${encodeURIComponent(reference.slug)}${scopeQuery(campaignId)}`, { headers }).then(readJson).catch(() => null),
          fetch(`/api/content/items?q=${encodeURIComponent(wanted)}&limit=20${scopeQuery(campaignId, "&")}`, { headers }).then(readJson).catch(() => null),
        ]);
        const hits = ((search?.results ?? []) as Array<{ name: string; data?: Record<string, unknown> }>)
          .filter((entry) => textKey(entry.name) === wanted)
          .map((entry) => entry.data);
        const sheet = buildItemSheet(name, [direct?.entry?.data, ...hits], { t, locale: t.locale });
        if (sheet) sheet.description = await readerDescription(direct?.entry, sheet.description, t.locale, "items");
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
  }, [reference.slug, reference.name, campaignId, t]);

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
          {sheet.type ? <span className="text-sm font-medium text-stone-200">{itemRarityLabel(sheet.type, t.locale) !== sheet.type ? itemRarityLabel(sheet.type, t.locale) : displayText(t.locale, sheet.type)}</span> : null}
          {tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-amber-200/20 bg-amber-200/5 px-2 py-0.5 text-[10px] uppercase tracking-wider text-amber-200/80"
            >
              {tag === sheet.rarity ? itemRarityLabel(tag, t.locale) : itemTagLabel(tag, t.locale) !== tag ? itemTagLabel(tag, t.locale) : displayText(t.locale, tag)}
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
          <div className="space-y-2 border-t border-stone-800 pt-2">{renderRules(sheet.description, t.locale)}</div>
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
  preserveText,
  localizedMeta,
  reference,
  meta,
  note,
  className,
  size = "sm",
}: {
  label: string;
  text?: string | null;
  preserveText?: boolean;
  localizedMeta?: boolean;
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
        aria-label={t("What is {label}?", { label: spellDisplayTitle(t.locale, label, reference, preserveText) })}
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
        preserveText={preserveText}
        localizedMeta={localizedMeta}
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
      {items.map((item) => {
        const line = firstLine(item.text);
        return (
          <span
            key={item.name}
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
  preserveText,
  localizedMeta,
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
  preserveText?: boolean;
  localizedMeta?: boolean;
  reference?: ContentRef;
  // The thing's painting. An action card's rectangular painting (from
  // cardArtwork, src/lib/battlemap/card-art.ts) spans the top at its own
  // 256x128; a round icon sits beside the meta line.
  icon?: IconRef;
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={spellDisplayTitle(t.locale, title, reference, preserveText)} width="w-[min(92vw,32rem)]">
      <InfoBody meta={meta} note={note} text={text} preserveText={preserveText} localizedMeta={localizedMeta} reference={reference} icon={icon}>
        {children}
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
  preserveText,
  localizedMeta,
  reference,
  icon,
  children,
  large,
}: {
  meta?: string;
  note?: string;
  text?: string | null;
  preserveText?: boolean;
  localizedMeta?: boolean;
  reference?: ContentRef;
  icon?: IconRef;
  children?: ReactNode;
  // The text at 1rem, where it is read beside the picks rather than in a
  // dialog opened to read it.
  large?: boolean;
}) {
  const t = useT();
  const metaLine = meta ? <p className="reveal text-xs uppercase tracking-wide text-amber-200/70">{localizedMeta || preserveText ? meta : displayRulesMeta(t.locale, meta)}</p> : null;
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
        {note ? <div className="rounded border border-amber-300/20 bg-amber-300/5 px-2.5 py-1.5 text-stone-300">{renderRules(note, t.locale)}</div> : null}
        {text?.trim() ? (
          renderRules(text, preserveText ? "en" : t.locale, reference?.kind === "classes" ? reference.slug : undefined, t.locale === "ru" ? "ru" : undefined)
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
