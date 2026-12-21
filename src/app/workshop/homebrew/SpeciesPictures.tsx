"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, Paintbrush, Trash2, Upload } from "lucide-react";
import { AvatarCropDialog } from "@/app/settings/AvatarCropDialog";
import { TextArea } from "@/app/workshop/homebrew/fields";
import { SectionHead } from "@/components/ui/SectionHead";
import { cn } from "@/lib/cn";
import {
  readSpeciesPictures,
  SPECIES_APPEARANCE_MAX,
  SPECIES_LOOKS,
  type SpeciesLook,
  type SpeciesPictures as Pictures,
} from "@/lib/homebrew/species-pictures-logic";
import { useT } from "@/lib/locale";
import { shelfQuery, useWorkshopShare } from "@/app/workshop/coauthors/share-context";
import { ui } from "@/lib/ui";
import { offersImages, useCapabilities } from "@/lib/use-capabilities";
import { variantUrl } from "@/lib/image-variant-url";

// A workshop species' own faces (issue 1375): the three looks every species
// plate is painted in, each uploaded and cropped square, or painted by the
// server's image model from what the species says of itself. The builder
// shows the look that matches a hero's gender, and a hero without a portrait
// of their own wears it on every token and in every list.
//
// A picture is kept the moment it is added or taken away, not with Save: a
// painting lands while the form is open, and a Save made meanwhile must not
// undo it (src/app/api/homebrew/[id]/pictures/route.ts). A species not yet
// kept holds its uploads in the form until Keep; painting keeps it first,
// since the painter reads the species as it is stored.

type Painting = Partial<Record<SpeciesLook, string | null>>;
type Answer = { pictures?: Pictures; painting?: Painting };

async function readPictures(entryId: string, scoped: string): Promise<Answer | null> {
  const answer = await fetch(`/api/homebrew/${entryId}/pictures${scoped}`).catch(() => null);
  return answer?.ok ? ((await answer.json().catch(() => null)) as Answer | null) : null;
}

const POLL_MS = 2500;

export function SpeciesPictures({
  entryId,
  data,
  campaignId,
  onData,
  ensureSaved,
  onStored,
}: {
  // The stored species, or null while it is new.
  entryId: string | null;
  data: Record<string, unknown>;
  // The workshop the editor is open in: a painting follows its look.
  campaignId?: string;
  onData: (data: Record<string, unknown>) => void;
  // Keeps the form and answers with the stored species' id, or null when it
  // could not be kept (no name yet, a refused field).
  ensureSaved: () => Promise<string | null>;
  // A picture stored on the server, so the shelf shows it.
  onStored: () => void;
}) {
  const t = useT();
  // From inside a shared workshop, its owner's shelf (share-context.tsx).
  const share = useWorkshopShare();
  const scoped = share ? shelfQuery(share.workshopId) : "";
  const paints = offersImages(useCapabilities());
  const pictures = readSpeciesPictures(data.pictures);
  const [cropping, setCropping] = useState<SpeciesLook | null>(null);
  const [painting, setPainting] = useState<Painting>({});
  const [error, setError] = useState("");
  const [busyLook, setBusyLook] = useState<SpeciesLook | null>(null);
  // The latest form and handlers, for answers that arrive after the author
  // typed on; read through refs so the polling does not restart each render.
  const latest = useRef(data);
  const handlers = useRef({ onData, onStored });
  useEffect(() => {
    latest.current = data;
    handlers.current = { onData, onStored };
  });

  const LABELS: Record<SpeciesLook, string> = {
    feminine: t("Feminine"),
    masculine: t("Masculine"),
    neutral: t("Neutral"),
  };
  // The same look inside a sentence ("Upload a feminine face").
  const WORDS: Record<SpeciesLook, string> = {
    feminine: t("feminine", { context: "workshop.species.look" }),
    masculine: t("masculine", { context: "workshop.species.look" }),
    neutral: t("neutral", { context: "workshop.species.look" }),
  };

  const withPictures = useCallback((next: Pictures) => {
    const rest = { ...latest.current };
    delete rest.pictures;
    const merged = Object.keys(next).length ? { ...rest, pictures: next } : rest;
    latest.current = merged;
    handlers.current.onData(merged);
  }, []);

  // Where each look's painting is, and the pictures stored meanwhile.
  const apply = useCallback(
    (body: Answer | null) => {
      if (!body) return;
      setPainting(body.painting ?? {});
      const stored = readSpeciesPictures(body.pictures);
      const shown = readSpeciesPictures(latest.current.pictures);
      if (SPECIES_LOOKS.some((look) => stored[look] !== shown[look])) {
        withPictures(stored);
        handlers.current.onStored();
      }
    },
    [withPictures],
  );

  // A species opened while one of its looks is painting picks it up.
  useEffect(() => {
    if (!entryId) return;
    let live = true;
    void readPictures(entryId, scoped).then((body) => {
      if (live) apply(body);
    });
    return () => {
      live = false;
    };
  }, [entryId, apply, scoped]);

  const pending = SPECIES_LOOKS.some((look) => painting[look] === "queued" || painting[look] === "generating");
  useEffect(() => {
    if (!pending || !entryId) return;
    const timer = window.setInterval(() => {
      void readPictures(entryId, scoped).then(apply);
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [pending, entryId, apply, scoped]);

  async function store(look: SpeciesLook, url: string | null) {
    setError("");
    if (!entryId) {
      const next = { ...pictures };
      if (url) next[look] = url;
      else delete next[look];
      withPictures(next);
      return;
    }
    setBusyLook(look);
    try {
      const answer = await fetch(`/api/homebrew/${entryId}/pictures${scoped}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ look, url }),
      }).catch(() => null);
      const body = (await answer?.json().catch(() => null)) as { pictures?: Pictures; error?: string } | null;
      if (!answer?.ok || !body?.pictures) {
        setError(body?.error ?? t("Could not reach the server. The picture was not kept; try again."));
        return;
      }
      withPictures(readSpeciesPictures(body.pictures));
      handlers.current.onStored();
    } finally {
      setBusyLook(null);
    }
  }

  async function paint(look: SpeciesLook) {
    setError("");
    setBusyLook(look);
    try {
      const id = await ensureSaved();
      if (!id) {
        setError(t("Name the species and keep it first: the painter reads the species as it is kept."));
        return;
      }
      const answer = await fetch(`/api/homebrew/${id}/pictures${scoped}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ look, ...(campaignId ? { campaignId } : {}) }),
      }).catch(() => null);
      const body = (await answer?.json().catch(() => null)) as { status?: string; error?: string } | null;
      if (!answer?.ok) {
        setError(body?.error ?? t("Could not reach the server. Nothing is painting; try again."));
        return;
      }
      setPainting((current) => ({ ...current, [look]: body?.status ?? "queued" }));
    } finally {
      setBusyLook(null);
    }
  }

  return (
    <section className="space-y-2" aria-labelledby="species-pictures-title">
      <SectionHead title={<span id="species-pictures-title">{t("Faces")}</span>} glyph="tab-characters" className="mb-0" />
      <p className="text-xs text-stone-400">
        {t("The character builder shows the face that matches a hero's gender, and a hero with no portrait of their own wears it on the board and at the table. One face serves every hero of the species.")}
      </p>
      <ul className="stagger-up grid grid-cols-3 gap-2 sm:max-w-md">
        {SPECIES_LOOKS.map((look) => {
          const url = pictures[look];
          const state = painting[look];
          const working = state === "queued" || state === "generating" || busyLook === look;
          return (
            <li key={look} className={cn(ui.card, "flex min-w-0 flex-col gap-1.5 p-1.5")} data-look={look}>
              <button
                type="button"
                onClick={() => setCropping(look)}
                disabled={working}
                aria-label={url ? t("Replace the {look} face", { look: WORDS[look] }) : t("Upload a {look} face", { look: WORDS[look] })}
                className="motion-press relative grid aspect-square w-full place-items-center overflow-hidden rounded-lg border border-dashed border-stone-700 bg-stone-950/60 text-stone-500 hover:border-amber-500/50 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/50"
              >
                {url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={url} src={variantUrl(url, 256)} alt="" className="live-in size-full object-cover" />
                ) : (
                  <ImagePlus className="size-5" aria-hidden="true" />
                )}
                {working ? (
                  <span className="absolute inset-0 grid place-items-center bg-stone-950/70 text-amber-200" role="status">
                    <Loader2 className="size-5 animate-spin" aria-hidden="true" />
                    <span className="sr-only">{state ? t("Painting the {look} face", { look: WORDS[look] }) : t("Working")}</span>
                  </span>
                ) : null}
              </button>
              <p className="truncate text-center text-xs text-stone-200">{LABELS[look]}</p>
              <div className="flex flex-wrap justify-center gap-1">
                <button
                  type="button"
                  disabled={working}
                  onClick={() => setCropping(look)}
                  aria-label={t("Upload a {look} face", { look: WORDS[look] })}
                  title={t("Upload")}
                  className={cn(ui.btnSmall, "px-2 max-sm:min-h-10 max-sm:min-w-10 max-sm:justify-center")}
                >
                  <Upload className="size-3.5" aria-hidden="true" />
                </button>
                {paints ? (
                  <button
                    type="button"
                    disabled={working}
                    onClick={() => void paint(look)}
                    aria-label={t("Paint a {look} face", { look: WORDS[look] })}
                    title={t("Paint")}
                    className={cn(ui.btnSmall, "px-2 max-sm:min-h-10 max-sm:min-w-10 max-sm:justify-center")}
                  >
                    <Paintbrush className="size-3.5" aria-hidden="true" />
                  </button>
                ) : null}
                {url ? (
                  <button
                    type="button"
                    disabled={working}
                    onClick={() => void store(look, null)}
                    aria-label={t("Take away the {look} face", { look: WORDS[look] })}
                    title={t("Take it away")}
                    className={cn(ui.btnSmall, "px-2 hover:border-red-500/50 hover:text-red-300 max-sm:min-h-10 max-sm:min-w-10 max-sm:justify-center")}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              {state === "failed" ? (
                <p role="alert" className="motion-shake text-center text-[11px] text-red-300">{t("The painting failed. Try again.")}</p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {!paints ? (
        <p className="text-xs text-stone-500">{t("Painting faces needs an image model, which an admin adds under Admin > Image generation. Uploads work without one.")}</p>
      ) : null}
      {error ? <p role="alert" className="motion-shake text-xs text-red-400">{error}</p> : null}
      {paints ? (
        <TextArea
          label={t("What they look like")}
          value={String(data.appearance ?? "")}
          onChange={(appearance) => onData({ ...latest.current, appearance })}
          maxLength={SPECIES_APPEARANCE_MAX}
          rows={2}
          placeholder={t("Ash-grey skin, hollow silver eyes, long and gaunt, frost in the hair.")}
          hint={t("For the painter, a line or two: skin, eyes, build, what marks them. Painted faces of this species, and of heroes built on it, start from these words; without them the description is read.")}
        />
      ) : null}
      {cropping ? (
        <AvatarCropDialog
          title={t("The {look} face", { look: WORDS[cropping] })}
          onUploaded={(image) => {
            const look = cropping;
            setCropping(null);
            void store(look, image.url);
          }}
          onClose={() => setCropping(null)}
        />
      ) : null}
    </section>
  );
}
