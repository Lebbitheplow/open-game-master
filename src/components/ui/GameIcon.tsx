"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { EFFECT_GLYPH_PATHS } from "@/lib/battlemap/spell-glyph-logic";
import { iconCandidates, iconPath, itemArtScales, needsEffect, type IconRef } from "@/lib/icon-files";
import { cn } from "@/lib/cn";
import { equipmentArtwork } from "@/lib/equipment-art-logic";
import { useEquipmentGenre } from "@/components/ui/EquipmentArtProvider";
import inventoryArt from "@/lib/inventory-art.json";

// Action illustrations are wide paintings (256x128): they fill the box the
// caller gives them, uncropped and unzoomed. Every other icon sits on the lit
// round plate with its thin gold rim, scaled so the painting meets the rim.
// The chain tries the requested painting, then its family's (a round one,
// behind an action painting too), then renders nothing, so a homebrew thing
// never shows a broken image (src/lib/icons.ts).
const SNUG_KINDS = new Set<IconRef["kind"]>(["glyph", "condition"]);

function EquipmentSurface({ icon, base, compact }: { icon: IconRef; base: string; compact: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const img = canvas?.previousElementSibling;
    if (!canvas || !(img instanceof HTMLImageElement)) return;
    // Keep canvas painting off the initial load. Plain gear and bonus-only
    // icons use the image alone, even if the optional chunk is unavailable.
    let active = true;
    const draw = () => {
      if (!img.naturalWidth) return;
      void import("@/lib/equipment-surface").then(({ paintEquipment }) => {
        if (active) paintEquipment(img, canvas);
      }).catch(() => {
        // The original painting stays visible if the chunk cannot load.
      });
    };
    if (img.complete) draw();
    else img.addEventListener("load", draw, { once: true });
    return () => {
      active = false;
      img.removeEventListener("load", draw);
    };
  }, []);
  return (
    <canvas
      ref={ref} width={256} height={256}
      data-compact={compact || undefined}
      data-base={base} data-material={icon.material} data-element={icon.enchantment?.element} data-glow={icon.enchantment?.glow}
      style={{ position: "absolute", left: "-16.6667%", top: "-16.6667%", width: "133.3333%", height: "133.3333%", visibility: "hidden" }}
    />
  );
}

type IconProps = { icon: IconRef; size?: string; className?: string };

// Sheets can refer to hundreds of passive traits. Keep their index out of
// the initial bundle and reserve the plate while the first sheet opens.
const NamedIcon = lazy(async () => {
  // A page left open over an update can ask for a chunk that is gone. Draw
  // the family's emblem or nothing then, never an error in place of the sheet.
  const index = await import("@/lib/icons").catch(() => null);
  return { default: (props: IconProps) => <FileIcon {...props} icon={index ? index.resolvedIcon(props.icon) : props.icon} /> };
});

export function GameIcon(props: IconProps) {
  if (!needsEffect(props.icon)) return <FileIcon {...props} />;
  return (
    <Suspense fallback={<span aria-hidden="true" className={cn("inline-flex shrink-0", props.size ?? "size-6", props.className)} />}>
      <NamedIcon {...props} />
    </Suspense>
  );
}

function FileIcon({ icon, size = "size-6", className }: IconProps) {
  const genre = useEquipmentGenre();
  const artwork = equipmentArtwork(icon, genre, icon.kind === "action" ? "card" : "inventory");
  const candidates = artwork === icon ? iconCandidates(icon) : [iconPath(artwork.kind, artwork.key), ...iconCandidates(icon)];
  const [attempt, setAttempt] = useState(0);
  const [shownFor, setShownFor] = useState(candidates[0]);
  // A list row can be reused for another thing; start its chain again.
  if (shownFor !== candidates[0]) {
    setShownFor(candidates[0]);
    setAttempt(0);
  }
  if (attempt >= candidates.length) {
    return null;
  }
  // A base card after a failed genre variant is still a wide painting;
  // only the family fallback belongs inside the circular frame.
  const actionArt = icon.kind === "action" && candidates[attempt]?.startsWith("/assets/icons/action/");
  // These paintings already fill their circle. Check the actual path so
  // an item falling back to a family badge keeps its tips inside the rim.
  const effectGlyph = EFFECT_GLYPH_PATHS.has(candidates[attempt]);
  const schoolBadge = !effectGlyph && candidates[attempt].startsWith("/assets/icons/family/spell-");
  const identity = schoolBadge || (!effectGlyph && /^\/assets\/icons\/(?:family\/(?:class|item)|glyph\/(?:ability|skill))-/.test(candidates[attempt]));
  const inventoryKey = /^\/assets\/icons\/inventory\/([^/]+)\.webp$/.exec(candidates[attempt])?.[1];
  const genreKey = /^\/assets\/icons\/item\/([^/]+)\.webp$/.exec(candidates[attempt])?.[1];
  const inventoryScale = inventoryKey
    ? (inventoryArt as Record<string, { scale: number }>)[inventoryKey]?.scale
    : genreKey ? itemArtScales[genreKey] : undefined;
  const magic = icon.enchantment;
  const surface = (icon.material || magic?.element) && (inventoryKey ?? genreKey);
  // Frame the torso in compact rows. Broaden the thin blades across
  // their own axes so the guard and tip stay in the circle. These trims
  // belong to the source paintings, never to other genre variants.
  const compact = size === "size-8";
  // School colors need to read at 16px. Keep portrait badges quieter.
  const paintFilter = schoolBadge ? "saturate(.73) sepia(.09) brightness(1.04)"
    : identity ? "saturate(.54) sepia(.16) brightness(.95)"
    : inventoryKey === "weapon-mace" || inventoryKey === "weapon-handaxe" ? "saturate(.68)" : undefined;
  const flames = magic?.element === "fire";
  const room = flames && inventoryKey !== "weapon-scimitar" && !(compact && inventoryKey === "weapon-longsword") ? "translateY(5%) scale(.89)"
    : surface && inventoryKey === "armor-shield" ? "scale(.95)" : "";
  const framing = inventoryKey === "armor-plate" && compact ? "translateY(34%) scale(1.95)"
    : inventoryKey === "armor-chain-mail" && compact ? "translateY(10%) scale(1.28)"
    : inventoryKey === "weapon-longsword" && compact && magic?.element ? "rotate(-52deg) scaleY(1.4) rotate(52deg)"
    : inventoryKey === "weapon-greatsword" && compact && magic?.bonus ? "translateY(-5%)"
    : inventoryKey === "weapon-scimitar" ? "rotate(-27deg) scaleY(1.35) rotate(25deg)" : "";
  const finish = inventoryKey === "weapon-scimitar" ? `brightness(${compact ? 1.7 : 1.32}) saturate(.7)`
    : inventoryKey === "armor-chain-mail" ? "brightness(1.32) saturate(.5)"
    : inventoryKey === "armor-wooden-shield" ? "saturate(.65)" : "brightness(1.16)";
  const plate = (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden",
        actionArt
          ? "rounded-md"
          : "rounded-full border border-amber-700/50 bg-[radial-gradient(circle_at_50%_36%,#5b4c3a,#1d1712_80%)] p-px shadow-inner",
        magic ? "size-full" : size,
        className,
      )}
      style={magic ? {
        backgroundImage: "radial-gradient(circle at 50% 36%, #302723, #0f0b0a 80%)",
        // Keep the white halo inside a dark keyline even on parchment.
        boxShadow: magic.glow === "#ffffff"
          ? "inset 0 0 3px 1px white, 0 0 0 1px white, 0 0 0 3px #170f09, 0 0 6px 2px #fffc"
          : "inset 0 0 4px #170f09, 0 0 0 1px #271c15",
        borderColor: magic.element ? "#92764b" : magic.glow,
      } : undefined}
    >
      <span
        key={[candidates[attempt], icon.material, magic?.element, magic?.glow, compact].join("|")}
        className={cn(
          "relative size-full shrink-0",
          !magic && !actionArt && "[filter:drop-shadow(0_0_1px_rgba(255,224,160,0.75))_brightness(1.06)]",
          !actionArt && !effectGlyph && !identity && inventoryScale === undefined && (SNUG_KINDS.has(icon.kind) ? "scale-[1.25]" : "scale-[1.7]"),
        )}
        style={{
          transform: inventoryScale === undefined ? undefined : `${room} ${framing} scale(${inventoryScale})`.trim(),
          filter: magic?.element ? `drop-shadow(0 0 ${compact ? 1 : 1.25}px ${magic.glow})`
            : icon.material && !magic ? "drop-shadow(0 0 .65px #d3d5d6)"
            : compact && inventoryKey === "armor-plate" && !magic ? "contrast(1.2) brightness(1.15)"
            : magic ? `${finish} contrast(1.1) drop-shadow(0 0 1px ${magic.glow})` : undefined,
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={candidates[attempt]} alt="" loading="lazy" decoding="async" className="size-full object-contain" style={paintFilter ? { filter: paintFilter } : undefined} onError={() => setAttempt((n) => n + 1)} />
        {surface ? <EquipmentSurface icon={icon} base={surface} compact={compact} /> : null}
      </span>
    </span>
  );
  if (!magic) return plate;
  // Keep the badge outside the plate's circular clip.
  return (
    <span aria-hidden="true" className={cn("relative inline-flex shrink-0", size)}>
      {plate}
      {magic.bonus ? (
        <svg viewBox="0 0 18 13" className="pointer-events-none absolute -right-[3px] -bottom-0.5 w-[60%] max-w-[24px]">
          <rect x=".5" y=".5" width="17" height="12" rx="4" fill="#191515" stroke={magic.glow} strokeWidth=".8" />
          <text x="9" y="10.6" textAnchor="middle" fontFamily="system-ui, sans-serif" fontWeight="750" fontSize="11.4" fill="white">+{magic.bonus}</text>
        </svg>
      ) : null}
    </span>
  );
}
