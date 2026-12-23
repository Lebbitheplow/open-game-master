"use client";

import { ImageOff, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { stripToolText } from "@/lib/dm/tool-text";
import { withoutVoiceTags } from "@/lib/dm/quote-logic";
import { cardsOf, segmentsOf, type Speaker, type SpokenLine } from "@/lib/dm/speech";
import type { CastMember } from "@/lib/dm/cast";
import { speakerFaces } from "@/lib/speaker-faces";
import { SpeechLine } from "@/app/campaigns/[campaignId]/SpeechLine";
import { Prose } from "@/app/campaigns/[campaignId]/Prose";
import { RollCard } from "@/app/campaigns/[campaignId]/RollCard";
import type { StoredRoll } from "@/lib/db/rolls";
import type { TranscriptSheet } from "@/app/campaigns/[campaignId]/departing";
import type { MediaStatus } from "@/app/campaigns/[campaignId]/useCampaignStream";
import { SystemMessage } from "@/app/campaigns/[campaignId]/MessageParts";
import type { SystemGlyph } from "@/lib/system-glyphs";
import { useT } from "@/lib/locale";
import { personsNoteWords } from "@/lib/roll-labels";

// What a DM passage is made of: the prose (with its inline roll cards and
// speech lines) and the placeholder shown while a picture is on the render
// queue. Lifted out of MessageList.tsx to keep that file about the list.

function formatElapsed(fromIso: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(fromIso)) / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

// Placeholder for media still on the render queue. The durable pending
// signal is the message's unanswered imageRequest, so this survives
// reloads; the ephemeral media_status refines the label.
export function MediaPlaceholder({
  label,
  status,
  fallbackStartedAt,
}: {
  label: string;
  status?: MediaStatus;
  fallbackStartedAt: string;
}) {
  const [now, setNow] = useState(() => Date.now());
  const failed = status?.state === "failed";
  useEffect(() => {
    if (failed) {
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [failed]);

  if (failed) {
    return (
      <p className="live-in mt-3 flex items-start gap-1.5 text-xs text-stone-600">
        <ImageOff className="mt-0.5 size-3.5 shrink-0" />
        <span>
          Illustration failed; the story carries on.
          {status?.reason ? <span className="block text-stone-500">{status.reason}</span> : null}
        </span>
      </p>
    );
  }
  return (
    <div className="mt-3 flex aspect-video max-h-56 w-full max-w-md flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-stone-800 bg-stone-950/40">
      <Loader2 className="size-5 animate-spin text-amber-700" />
      <p className="text-xs text-stone-400">
        {status?.state === "queued" ? "Waiting for the render queue..." : label}
      </p>
      <p className="font-mono text-[11px] text-stone-600">
        {formatElapsed(status?.startedAt ?? fallbackStartedAt, now)}
      </p>
    </div>
  );
}

const ROLL_MARKER = /\[roll:([0-9a-f-]{36})\]/g;

// A table note that carries rolls: what a person's adjudication leaves at a
// table they run (src/lib/dm/persons-record-logic.ts, issue 713). A card for
// each roll this seat holds (the newest few, as for a passage), then the
// line, whose words stand alone where a screen has no cards to draw.
export function RolledNote({ content, rollIds, glyph, rollsById, sheetsById }: {
  content: string;
  rollIds: readonly string[];
  glyph?: SystemGlyph;
  rollsById: Map<string, StoredRoll>;
  sheetsById: ReadonlyMap<string, TranscriptSheet>;
}) {
  const t = useT();
  const rolls = rollIds.flatMap((id) => {
    const roll = rollsById.get(id);
    return roll ? [roll] : [];
  });
  return (
    <div className="space-y-2" data-rolled-note="">
      {rolls.map((roll) => (
        <RollCard key={roll.id} roll={roll} characterName={roll.characterId ? sheetsById.get(roll.characterId)?.name : undefined} />
      ))}
      <SystemMessage content={rolls.length === rollIds.length ? personsNoteWords(t, content, rolls, id => id ? sheetsById.get(id)?.name : undefined) : content} glyph={glyph} />
    </div>
  );
}

export function DmContent({ content, rollsById, sheetsById, cast = [], lines, speaker }: {
  content: string;
  rollsById: Map<string, StoredRoll>;
  sheetsById: ReadonlyMap<string, TranscriptSheet>;
  // The cast, for the faces of the people who speak
  // (docs/vtt-parity-implementation-plan.md 8.1).
  cast?: CastMember[];
  // Who speaks each quoted line, stored with the message (src/lib/dm/speech.ts).
  lines: readonly SpokenLine[];
  // The whole passage spoken as one person.
  speaker?: Speaker;
}) {
  // Older messages may still carry leaked "[request_roll ...]" tool text;
  // never render it. Delivery tags the narrator wrote for a voice that acts
  // on them (src/lib/dm/quote-logic.ts VOICE_TAG) are direction, not story:
  // the transcript never shows them, and the gap a tag leaves closes.
  const cleaned = withoutVoiceTags(stripToolText(content)).replace(/ {2,}/g, " ");
  const parts: Array<{ kind: "text"; text: string } | { kind: "roll"; roll: StoredRoll }> = [];
  let lastIndex = 0;
  for (const match of cleaned.matchAll(ROLL_MARKER)) {
    if (match.index! > lastIndex) {
      parts.push({ kind: "text", text: cleaned.slice(lastIndex, match.index) });
    }
    const roll = rollsById.get(match[1]);
    if (roll) {
      parts.push({ kind: "roll", roll });
    }
    lastIndex = match.index! + match[0].length;
  }
  if (lastIndex < cleaned.length) {
    parts.push({ kind: "text", text: cleaned.slice(lastIndex) });
  }

  // A creature's line is voiced but stays in the narration here: the
  // transcript gives a face only to the cast and the characters.
  const faced = lines.filter((entry) => entry.speaker.kind !== "monster");
  // A character speaks with their portrait, else the painted plate for their
  // class and race (speakerFaces). Unlike their own lines (PlayerMessage),
  // the player's avatar is not among them: it stands for the player, and the
  // narration shows the character.
  if (speaker) {
    return (
      <div className="narration space-y-2">
        {parts.map((part, index) =>
          part.kind === "text" ? (
            <SpeechLine key={index} speaker={speaker} cast={cast}>
              <Prose text={part.text.trim()} />
            </SpeechLine>
          ) : (
            <RollCard key={index} roll={part.roll} characterName={part.roll.characterId ? sheetsById.get(part.roll.characterId)?.name : undefined} />
          ),
        )}
      </div>
    );
  }
  return (
    <div className="narration space-y-2">
      {parts.map((part, index) =>
        part.kind === "text" ? (
          <div key={index} className="space-y-2">
            {cardsOf(segmentsOf(part.text.trim(), faced)).map((card, at) =>
              card.kind === "speech" ? (
                <SpeechLine key={at} speaker={card.speaker} cast={cast} faces={speakerFaces(card.speaker, sheetsById)}>
                  {/* The tag that split the line stays in it, set upright
                      and quieter than the words (cardsOf). */}
                  {card.parts.map((piece, step) => (
                    <span key={step} className={piece.kind === "tag" ? "speech-tag not-italic text-stone-400" : undefined}>
                      {step > 0 ? " " : null}
                      <Prose text={piece.text} />
                    </span>
                  ))}
                </SpeechLine>
              ) : (
                <p key={at} className="whitespace-pre-wrap text-pretty font-serif text-base leading-relaxed text-stone-100">
                  <Prose text={card.text.trim()} />
                </p>
              ),
            )}
          </div>
        ) : (
          <RollCard
            key={index}
            roll={part.roll}
            characterName={
              part.roll.characterId
                ? sheetsById.get(part.roll.characterId)?.name
                : undefined
            }
          />
        ),
      )}
    </div>
  );
}
