"use client";

import * as RadixTooltip from "@radix-ui/react-tooltip";
import { useState, type ReactNode } from "react";

// Radix's root with its open state held here. A tooltip that opens tells
// every other one to close; left to its own state Radix says so from an
// effect, and in the apps (Preact) that effect runs once the new bubble is
// listening too, so each bubble closed itself a frame after it opened.
export function TooltipRoot(props: { disableHoverableContent?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <RadixTooltip.Root {...props} open={open} onOpenChange={setOpen} />;
}

// Shared hover tooltip styled to match the dropdown/dialog surfaces. Wraps a
// single interactive child (asChild), opens on hover and keyboard focus.
// Radix tooltips do not open on touch taps, so icon-only triggers should keep
// an aria-label and the Help dialog covers the long-form explanations.
export function Tooltip({
  content,
  side = "top",
  children,
}: {
  content: ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  children: ReactNode;
}) {
  return (
    <RadixTooltip.Provider delayDuration={300}>
      <TooltipRoot>
        <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
        <RadixTooltip.Portal>
          <RadixTooltip.Content
            side={side}
            sideOffset={6}
            collisionPadding={8}
            className="z-[70] max-w-60 rounded-md border border-stone-600/60 bg-stone-950 px-2.5 py-1.5 text-xs leading-snug text-stone-300 shadow-elev-2"
          >
            {content}
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      </TooltipRoot>
    </RadixTooltip.Provider>
  );
}
