import { useMemo } from "react";
import type { PreparedBook } from "@/lib/book/book-download";
import { useTp } from "@/lib/locale";

// What a book had to leave out, for its author to know before it is handed on.
export function useBookNotes(book: PreparedBook | null): string[] {
  const tp = useTp();
  return useMemo(
    () =>
      book
        ? [
            book.skippedImages ? tp("{count} picture stayed out: missing on disk or over the size caps.", "{count} pictures stayed out: missing on disk or over the size caps.", { count: book.skippedImages }) : "",
            book.unpaintedMaps ? tp("{count} map could not be drawn here and stayed out.", "{count} maps could not be drawn here and stayed out.", { count: book.unpaintedMaps }) : "",
          ].filter(Boolean)
        : [],
    [book, tp],
  );
}
