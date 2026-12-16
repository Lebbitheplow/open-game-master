"use client";

import { SectionHead } from "@/components/ui/SectionHead";
import { useT } from "@/lib/locale";

// The line over copies of one published thing, kept together on a shelf
// (src/lib/workshop/variants-logic.ts).
export function VariantTitle({ name, glyph, className }: { name: string; glyph: string; className?: string }) {
  const t = useT();
  return <SectionHead title={t("Variants of {name}", { name })} glyph={glyph} level="h4" className={className} />;
}

// What a copy under its original says it is.
export function VariantTag({ of }: { of: string }) {
  const t = useT();
  return <span className="text-[11px] text-stone-500">{t("variant of {name}", { name: of })}</span>;
}
