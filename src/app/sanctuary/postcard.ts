import { downloadBlob } from "@/lib/download";
import { ZONE_BOXES } from "@/lib/sanctuary/sanctuary-logic";
import { VALE_ART } from "./SanctuaryVale";
import { KIND_WORDS, type Resident } from "./resident";

type Translate = (english: string, vars?: Record<string, string | number>) => string;

const WIDTH = 1200;
const HEIGHT = 800;
const SOURCE = { width: 1600, height: 704 };

// A picture fetched into a blob first: the canvas stays clean (a tainted one
// cannot be saved), and inside the apps the host's pictures arrive through
// fetch anyway.
async function loadImage(url: string): Promise<HTMLImageElement | null> {
  try {
    const response = await fetch(url, { credentials: "include" });
    if (!response.ok) return null;
    const source = URL.createObjectURL(await response.blob());
    return await new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = source;
    });
  } catch {
    return null;
  }
}

function displayFont(): string {
  if (typeof document === "undefined") return "serif";
  const probe = document.createElement("span");
  probe.className = "font-display";
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  document.body.appendChild(probe);
  const family = getComputedStyle(probe).fontFamily || "serif";
  probe.remove();
  return family;
}

function roundRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}

// A postcard from the sanctuary: the creature's own corner of the vale, its
// portrait in a gold ring, its name on a ribbon, and a line of where it has
// been. Shared through the device's share sheet where there is one, saved
// as a file everywhere else.
export async function sendPostcard(resident: Resident, options: { t: Translate; ownerName: string; self: boolean }): Promise<void> {
  const { t } = options;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) return;
  await document.fonts?.ready.catch(() => undefined);
  const [vale, face] = await Promise.all([loadImage(VALE_ART), loadImage(resident.portrait ?? resident.plate)]);

  // The creature's corner of the painting, cropped to the card.
  if (vale) {
    const box = ZONE_BOXES[resident.zone];
    const cropWidth = SOURCE.width * 0.5;
    const cropHeight = cropWidth * (HEIGHT / WIDTH);
    const centreX = ((box.x0 + box.x1) / 200) * SOURCE.width;
    const centreY = ((box.y0 + box.y1) / 200) * SOURCE.height;
    const sx = Math.min(Math.max(0, centreX - cropWidth / 2), SOURCE.width - cropWidth);
    const sy = Math.min(Math.max(0, centreY - cropHeight * 0.62), SOURCE.height - cropHeight);
    context.drawImage(vale, sx * (vale.naturalWidth / SOURCE.width), sy * (vale.naturalHeight / SOURCE.height), cropWidth * (vale.naturalWidth / SOURCE.width), cropHeight * (vale.naturalHeight / SOURCE.height), 0, 0, WIDTH, HEIGHT);
  } else {
    context.fillStyle = "#3b4a2a";
    context.fillRect(0, 0, WIDTH, HEIGHT);
  }
  const shade = context.createRadialGradient(WIDTH / 2, HEIGHT * 0.45, 120, WIDTH / 2, HEIGHT / 2, WIDTH * 0.7);
  shade.addColorStop(0, "rgba(0,0,0,0)");
  shade.addColorStop(1, "rgba(10,6,2,0.55)");
  context.fillStyle = shade;
  context.fillRect(0, 0, WIDTH, HEIGHT);

  // A cream border with a gold rule, like a card from a market stall.
  context.lineWidth = 28;
  context.strokeStyle = "#f1e4c3";
  context.strokeRect(14, 14, WIDTH - 28, HEIGHT - 28);
  context.lineWidth = 3;
  context.strokeStyle = "#c9a14f";
  context.strokeRect(38, 38, WIDTH - 76, HEIGHT - 76);

  // The portrait in its ring, standing on its shadow.
  const cx = WIDTH / 2;
  const cy = 330;
  const radius = 190;
  context.fillStyle = "rgba(0,0,0,0.35)";
  context.beginPath();
  context.ellipse(cx, cy + radius + 18, radius * 0.8, 22, 0, 0, Math.PI * 2);
  context.fill();
  context.save();
  context.beginPath();
  context.arc(cx, cy, radius, 0, Math.PI * 2);
  context.clip();
  if (face) {
    const side = Math.min(face.naturalWidth, face.naturalHeight);
    context.drawImage(face, (face.naturalWidth - side) / 2, (face.naturalHeight - side) / 2, side, side, cx - radius, cy - radius, radius * 2, radius * 2);
  }
  context.restore();
  context.lineWidth = 10;
  context.strokeStyle = "#d8b25c";
  context.beginPath();
  context.arc(cx, cy, radius + 4, 0, Math.PI * 2);
  context.stroke();
  context.lineWidth = 2;
  context.strokeStyle = "rgba(60,36,10,0.8)";
  context.beginPath();
  context.arc(cx, cy, radius + 10, 0, Math.PI * 2);
  context.stroke();

  // The name on its ribbon, and where it has been beneath.
  const font = displayFont();
  context.font = `600 58px ${font}`;
  const nameWidth = Math.min(WIDTH - 200, context.measureText(resident.name).width + 120);
  roundRect(context, cx - nameWidth / 2, 560, nameWidth, 84, 18);
  context.fillStyle = "#f1e4c3";
  context.fill();
  context.lineWidth = 3;
  context.strokeStyle = "#c9a14f";
  context.stroke();
  context.fillStyle = "#3a2712";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(resident.name, cx, 604, WIDTH - 260);
  context.font = `500 26px ${font}`;
  context.fillStyle = "#f6ecd2";
  context.shadowColor = "rgba(0,0,0,0.8)";
  context.shadowBlur = 8;
  context.fillText(`${t(resident.bond.name)} · ${t(KIND_WORDS[resident.kind])}`, cx, 680, WIDTH - 160);
  const where = [resident.characterName, resident.campaignTitle].filter(Boolean).join(" · ");
  if (where) {
    context.font = `400 22px ${font}`;
    context.fillText(where, cx, 716, WIDTH - 160);
  }
  context.shadowBlur = 0;

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return;
  const fileName = `${resident.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase() || "sanctuary"}-postcard.png`;
  const file = typeof File === "function" ? new File([blob], fileName, { type: "image/png" }) : null;
  if (file && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: t("A postcard from {name}", { name: resident.name }) });
      return;
    } catch (error) {
      // Closed on purpose: nothing more to do. Refused: save it instead.
      if ((error as Error)?.name === "AbortError") return;
    }
  }
  downloadBlob(fileName, blob);
}
