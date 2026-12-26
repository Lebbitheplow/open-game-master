import { memo } from "react";
import { LanguageText } from "@/components/language-books";
import { parseInlineMarkdown } from "@/lib/dm/inline-markdown";

// Narration with its emphasis rendered: the model's **bold** and *italic*
// as type, not as asterisks. Spans only, so it sits inside any <p>.
// Kept while its text is the same: a roll, a hit point or a picture's
// progress re-renders every passage in the chronicle (they all read the
// table's rolls and sheets), and without this each of them parsed its whole
// text again for words that had not changed.
export const Prose = memo(function Prose({ text }: { text: string }) {
  return (
    <>
      {parseInlineMarkdown(text).map((span, index) =>
        span.bold ? (
          <strong key={index} className={span.italic ? "font-semibold italic" : "font-semibold"}>
            <LanguageText text={span.text} />
          </strong>
        ) : span.italic ? (
          <em key={index}><LanguageText text={span.text} /></em>
        ) : (
          <LanguageText key={index} text={span.text} />
        ),
      )}
    </>
  );
});
