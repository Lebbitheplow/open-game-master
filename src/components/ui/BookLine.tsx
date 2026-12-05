"use client";

import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { bookTitle } from "@/app/characters/builder/pickerRows";

// Which book a picker's row is from, in small print under it. Several books
// print the same thing, sometimes under another name: the SRD's "Giant Bat"
// is Black Flag's "Bat, Giant", and two Tomes of Beasts each have a Dust
// Goblin. With no book on the row they read as one entry listed twice (a GM
// reported the dropdowns "have duplicates"). Nothing for a row that names no
// book.
export function BookLine({
  entry,
  className,
}: {
  entry: { source?: string; document?: string };
  className?: string;
}) {
  const t = useT();
  const book = entry.source === "homebrew" ? t("your homebrew") : bookTitle(entry);
  return book ? (
    <span data-book-line className={cn("text-stone-500", className)}>
      {book}
    </span>
  ) : null;
}
