"use client";

import { ChevronDown, EyeOff, Pin, Presentation, Users } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { GameIcon } from "@/components/ui/GameIcon";
import { RowMenu } from "@/app/workshop/kit";
import { useEffect, useState } from "react";
import type { LoreLinkTarget, LoreMention } from "@/lib/dm/world-lore-logic";
import { LoreEntryActions } from "@/app/workshop/lore/LoreEntryActions";
import { LoreBody } from "@/app/workshop/lore/LoreFields";
import { LorePaint } from "@/app/workshop/lore/LorePaint";
import type { LoreEntryView } from "@/app/workshop/lore/types";
import { useShare } from "@/components/share/useShare";
import { useShareCampaign } from "@/components/share/share-context";
import { capitalized, handoutCard } from "@/lib/share/specs-logic";
import { useT } from "@/lib/locale";
import { SayLine } from "@/components/SayLine";

// One entry in the campaign's binder list, and the "Mentioned in" line
// under an opened entry (docs/vtt-parity-implementation-plan.md 5.4).

// "Mentioned in" (section 5.4): everything that links this entry, fetched
// when the entry is opened.
export function MentionedIn({
  campaignId,
  entryId,
  onOpen,
}: {
  campaignId: string;
  entryId: string;
  onOpen: (target: LoreLinkTarget) => void;
}) {
  const t = useT();
  const [mentions, setMentions] = useState<LoreMention[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/lore/${entryId}/backlinks`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { mentions?: LoreMention[] } | null) => {
        if (!cancelled) {
          setMentions(data?.mentions ?? []);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [campaignId, entryId]);
  if (!mentions?.length) {
    return null;
  }
  return (
    <p className="flex flex-wrap items-center gap-1 text-[11px] text-stone-500">
      {t("Mentioned in")}
      {mentions.map((mention) => (
        <button
          key={`${mention.kind}-${mention.id}`}
          type="button"
          disabled={mention.kind !== "lore"}
          onClick={() => onOpen({ kind: "lore", id: mention.id, name: mention.name })}
          className={cn(ui.btnSmall, "px-2 py-1 disabled:cursor-default")}
          title={mention.kind}
        >
          {mention.name}
        </button>
      ))}
    </p>
  );
}

export function LoreEntryRow({
  entry,
  steersStory,
  targets,
  onLink,
  campaignId,
  onShow,
  onEdit,
  onPin,
  onDuplicate,
  onDelete,
  onPictureChanged,
}: {
  entry: LoreEntryView;
  steersStory: boolean;
  targets: LoreLinkTarget[];
  onLink: (target: LoreLinkTarget) => void;
  campaignId: string;
  onShow?: () => void;
  onEdit: () => void;
  onPin: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  // Given where the lore's author may paint the entry (pictures on for the
  // table, a host that paints lore from its open words): read the list again
  // once a painted picture is kept.
  onPictureChanged?: () => void;
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const { share, dialog: shareDialog } = useShare();
  const where = useShareCampaign();
  // Only what the whole party can read is shared: an entry for the GM's eyes
  // never becomes a picture, and handoutCard cuts its secret blocks.
  // An entry kept to some characters may have nobody reading it now (an
  // empty list), which is still not the party.
  const shareable = entry.visibility === "party" && !entry.audience;
  // The same doors the opened entry shows as buttons, for a right-click, a
  // long press or the kebab, so an entry can be pinned without opening it.
  const items: ContextMenuItem[] = [
    { id: "read", label: expanded ? t("Close") : t("Read"), glyph: "system-lore", onSelect: () => setExpanded((current) => !current) },
    ...(onShow ? [{ id: "show", label: t("Show this now"), glyph: "tab-handout", onSelect: onShow }] : []),
    ...(shareable
      ? [
          {
            id: "share",
            label: t("Share"),
            glyph: "system-share",
            onSelect: () =>
              share({
                kind: "card" as const,
                label: entry.title,
                spec: handoutCard({ t, title: entry.title, body: entry.playerBody ?? entry.body, imageUrl: entry.imagePath || null, category: capitalized(entry.category.replace(/_/g, " ")), campaignName: where?.campaignName }),
                sources: entry.imagePath ? { picture: entry.imagePath } : {},
                campaignId: where?.campaignId ?? campaignId,
              }),
          },
        ]
      : []),
    ...(steersStory
      ? [
          { id: "edit", label: t("Edit"), glyph: "ui-edit", onSelect: onEdit },
          { id: "pin", label: entry.pinned ? t("Unpin") : t("Pin"), glyph: "ui-pin", onSelect: onPin },
          { id: "duplicate", label: t("Duplicate"), glyph: "ui-duplicate", onSelect: onDuplicate },
          { id: "delete", label: t("Delete"), glyph: "ui-delete", tone: "danger" as const, separated: true, onSelect: onDelete },
        ]
      : []),
  ];
  return (
    <ContextMenu as="li" label={entry.title} items={items} className="panel rounded-lg p-2">
      <div className="flex items-center gap-1">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => !current)}
        className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left"
      >
        <GameIcon icon={{ kind: "glyph", key: entry.visibility === "dm" ? "quest-hidden" : "system-lore" }} size="size-7" />
        {entry.pinned ? <Pin className="size-3 shrink-0 text-amber-400" /> : null}
        {entry.visibility === "dm" ? <EyeOff className="size-3 shrink-0 text-violet-300" /> : null}
        {entry.audience ? <Users className="size-3 shrink-0 text-sky-300" /> : null}
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-stone-200">
          {entry.title}
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-stone-500 transition-transform", expanded && "rotate-180")} aria-hidden="true" />
      </button>
      {items.length > 2 || shareable ? <RowMenu items={items} label={entry.title} /> : null}
      </div>
      {shareDialog}
      {expanded ? (
        <div className="reveal mt-2 space-y-2">
          <SayLine say={entry.say} className="-mt-1.5 pl-9" />
          <LoreBody entry={entry} targets={targets} onLink={onLink} dmView={steersStory} campaignId={campaignId} />
          {entry.tags.length ? (
            <p className="reveal text-[11px] text-stone-500">{entry.tags.join(" · ")}</p>
          ) : null}
          <MentionedIn campaignId={campaignId} entryId={entry.id} onOpen={onLink} />
          {onShow ? (
            <button
              type="button"
              onClick={onShow}
              className={cn(ui.btnSecondary, "h-9")}
            >
              <Presentation className="size-3.5" /> {t("Show this now")}
            </button>
          ) : null}
          {steersStory && onPictureChanged ? <LorePaint campaignId={campaignId} entry={entry} onPictureChanged={onPictureChanged} /> : null}
          {steersStory ? (
            <LoreEntryActions
              entry={entry}
              onEdit={onEdit}
              onPin={onPin}
              onDuplicate={onDuplicate}
              onDelete={onDelete}
              onShow={onShow}
            />
          ) : null}
        </div>
      ) : null}
    </ContextMenu>
  );
}
