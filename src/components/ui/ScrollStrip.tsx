"use client";

import { useRef, type ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/cn";
import { useScrollEdges } from "@/lib/use-scroll-edges";

// A row wider than a narrow page: it scrolls sideways inside itself, and
// fades at the edge more of it lies past, so nobody takes the last cell in
// view for the last one there is. `as="nav"` for a row of links or jumps.
export function ScrollStrip({ as: Tag = "div", className, ...rest }: ComponentPropsWithoutRef<"nav"> & { as?: "div" | "nav" }) {
  const ref = useRef<HTMLElement | null>(null);
  useScrollEdges(ref);
  return <Tag ref={(element: HTMLElement | null) => { ref.current = element; }} className={cn("no-scrollbar overflow-x-auto overflow-y-hidden overscroll-x-contain", className)} {...rest} />;
}
