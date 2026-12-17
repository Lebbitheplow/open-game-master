"use client";

import { useRef, useState } from "react";
import { ImageOff, Loader2, Paintbrush, Upload } from "lucide-react";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { useT } from "@/lib/locale";
import type { Resident } from "./resident";

// The largest side an uploaded picture keeps: the stage draws it at about
// 220 pixels, twice that for a sharp screen, with room to spare.
const UPLOAD_SIDE = 768;

async function shrunk(file: File): Promise<string> {
  const source = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("unreadable"));
      element.src = source;
    });
    const scale = Math.min(1, UPLOAD_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/webp", 0.86);
  } finally {
    URL.revokeObjectURL(source);
  }
}

// Looking after a resident's picture, and letting it go. Its owner's only.
export function ResidentKeeping({
  resident,
  imagesReady,
  onChange,
  onReleased,
}: {
  resident: Resident;
  imagesReady: boolean;
  onChange: (patch: Partial<Resident>) => void;
  onReleased: () => void;
}) {
  const t = useT();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const name = resident.name;

  async function patch(body: Record<string, unknown>): Promise<boolean> {
    const response = await fetch(`/api/sanctuary/${resident.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (!response?.ok) {
      const payload = await response?.json().catch(() => null);
      setNote({ text: payload?.error ?? t("Something went wrong."), error: true });
      return false;
    }
    return true;
  }

  async function paint() {
    setNote(null);
    const response = await fetch(`/api/sanctuary/${resident.id}/portrait`, { method: "POST" }).catch(() => null);
    if (!response?.ok) {
      const payload = await response?.json().catch(() => null);
      setNote({ text: payload?.error ?? t("Something went wrong."), error: true });
      return;
    }
    onChange({ painting: true });
    setNote({ text: t("Painting {name}. The portrait appears here when it is done.", { name }), error: false });
  }

  async function upload(picked: File | undefined) {
    if (!picked) return;
    setBusy(true);
    setNote(null);
    try {
      const dataUrl = await shrunk(picked);
      const response = await fetch("/api/upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dataUrl, name: picked.name, type: "image/webp" }) });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.url) {
        setNote({ text: payload?.error ?? t("That picture could not be uploaded."), error: true });
        return;
      }
      if (await patch({ portraitUrl: payload.url })) {
        onChange({ portrait: payload.url });
      }
    } catch {
      setNote({ text: t("That picture could not be read."), error: true });
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  }

  async function release() {
    const sure = await appConfirm(t("Let {name} go from your sanctuary? It will not come back here, even if a table still has it.", { name }), { actionLabel: t("Let go"), tone: "danger" });
    if (sure && (await patch({ released: true }))) {
      onReleased();
    }
  }

  return (
    <section className="sanc-keeping" aria-labelledby={`keeping-${resident.id}`}>
      <h3 id={`keeping-${resident.id}`} className="sanc-section-title">
        {t("Portrait")}
      </h3>
      <div className="sanc-stage-tools">
        {imagesReady ? (
          <button type="button" className="sanc-tool" onClick={() => void paint()} disabled={resident.painting}>
            {resident.painting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Paintbrush className="size-4" aria-hidden="true" />}
            {resident.painting ? t("Painting…") : t("Paint a portrait")}
          </button>
        ) : null}
        <button type="button" className="sanc-tool" onClick={() => file.current?.click()} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Upload className="size-4" aria-hidden="true" />}
          {t("Upload a picture")}
        </button>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => void upload(event.target.files?.[0])} />
        {resident.portrait ? (
          <button
            type="button"
            className="sanc-tool"
            onClick={() => void patch({ portraitUrl: null }).then((ok) => ok && onChange({ portrait: null }))}
          >
            <ImageOff className="size-4" aria-hidden="true" />
            {t("Use the plate")}
          </button>
        ) : null}
      </div>
      {note ? (
        <p role={note.error ? "alert" : "status"} className={note.error ? "motion-shake mt-2 text-xs text-red-400" : "live-in mt-2 text-xs text-emerald-300"}>
          {note.text}
        </p>
      ) : null}
      <div className="sanc-release">
        <button type="button" className="sanc-release-button" onClick={() => void release()}>
          {t("Let {name} go", { name })}
        </button>
      </div>
    </section>
  );
}
