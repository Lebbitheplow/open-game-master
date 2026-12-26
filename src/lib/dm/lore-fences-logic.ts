// The fenced passages of a lore body (docs/vtt-parity-implementation-plan.md
// 5.1), read in one place by the renderer, the GM's prompt and every
// projection a player is sent:
//
//   :::secret
//   The innkeeper is the cult's ear.
//   :::
//
//   :::language Elvish
//   Speak the name of the moon.
//   :::original
//   Vora sel om.
//   :::
//   :::
//
// A secret is the GM's alone. A passage in a language (issue #1609) opens to
// the players whose hero reads it and says only what it is written in to the
// rest. The original is how the page itself looks, in the language: the server
// writes it from the language's dictionary (src/lib/language/table-dictionaries.ts)
// and an author who has their own wording for it writes it there by hand. One
// fence may stand inside another, and a fence left open runs to the
// end of the body, so a slip of the author's hides too much, never too
// little. Pure and free of "@/" imports, as world-lore-logic.ts is.

export type LorePart = { kind: "text"; text: string } | { kind: "secret" | "original"; text: string } | { kind: "language"; language: string; text: string };

const OPENS = /^[ \t]*:::(?:(secret|original)|language(?:[ \t]+(\S.*?))?)[ \t]*$/;
const CLOSES = /^[ \t]*:::[ \t]*$/;

export function loreParts(body: string): LorePart[] {
  const parts: LorePart[] = [];
  let lines: string[] = [];
  let fence: { kind: "secret" | "original" } | { kind: "language"; language: string } | null = null;
  let depth = 0;
  const flush = () => {
    if (fence) {
      parts.push({ ...fence, text: lines.join("\n") });
    } else if (lines.length) {
      parts.push({ kind: "text", text: lines.join("\n") });
    }
    lines = [];
  };
  for (const line of body.replace(/\r\n/g, "\n").split("\n")) {
    const opens = OPENS.exec(line);
    if (!fence) {
      if (opens) {
        flush();
        fence = opens[1] ? { kind: opens[1] as "secret" | "original" } : { kind: "language", language: opens[2] ?? "" };
      } else {
        lines.push(line);
      }
      continue;
    }
    if (opens) {
      depth += 1;
    } else if (CLOSES.test(line)) {
      if (depth === 0) {
        flush();
        fence = null;
        continue;
      }
      depth -= 1;
    }
    lines.push(line);
  }
  flush();
  return parts;
}

export function languageFence(language: string, text: string): string {
  return `:::language ${language}\n${text ? `${text}\n` : ""}:::`;
}

export function originalFence(text: string): string {
  return `:::original\n${text}\n:::`;
}

// A passage in a language as its two readings: what it says, and how it
// looks on the page ("" when nobody wrote that down).
export function readings(passage: string): { words: string; original: string } {
  return {
    words: withFences(passage, { secret: (text) => `:::secret\n${text}\n:::`, language: languageFence, original: () => "" }).trim(),
    original: loreParts(passage).flatMap((part) => (part.kind === "original" ? [part.text] : [])).join("\n").trim(),
  };
}

// The body with each fenced passage answered by the caller: what stands in
// its place, or "" for nothing at all.
export function withFences(
  body: string,
  answer: { secret: (text: string) => string; original: (text: string) => string; language: (language: string, text: string) => string },
): string {
  return loreParts(body)
    .flatMap((part) => (part.kind === "text" ? [part.text] : [part.kind === "language" ? answer.language(part.language, part.text) : answer[part.kind](part.text)].filter(Boolean)))
    .join("\n");
}

// A body for paper and for a card, which draw no boxes: each passage says
// what it is on its own first line, then its words, or its original where the
// words are kept back. A sealed one with neither is that line alone.
export function labelFences(body: string, t: (text: string, values?: Record<string, string>) => string): string {
  return withFences(body, {
    secret: (text) => `[${t("Secret")}] ${labelFences(text, t).trim()}\n`,
    original: (text) => labelFences(text, t),
    language: (language, text) => {
      const { words, original } = readings(text);
      return `[${language ? t("Written in {language}", { language }) : t("Written in an unknown language")}] ${labelFences(words || original, t).trim()}`.trimEnd() + "\n";
    },
  });
}

// The languages a page has passages in, each once; one inside a secret is
// the secret's, and no player sees it.
export function fencedLanguages(body: string): string[] {
  const found = new Set<string>();
  const walk = (text: string) => {
    for (const part of loreParts(text)) {
      if (part.kind !== "language") continue;
      if (part.language) found.add(part.language);
      walk(part.text);
    }
  };
  walk(body);
  return [...found];
}

// The body with a language's passages under its new name, or null when it
// has none. Only the fence lines are rewritten.
export function renameFencedLanguage(body: string, renamed: (language: string) => string | null): string | null {
  let changed = false;
  const next = body
    .split("\n")
    .map((line) => {
      const language = OPENS.exec(line.replace(/\r$/, ""))?.[2];
      const to = language ? renamed(language) : null;
      if (!language || !to || to === language) return line;
      changed = true;
      return `:::language ${to}${line.endsWith("\r") ? "\r" : ""}`;
    })
    .join("\n");
  return changed ? next : null;
}

// A picked language around the author's selection, or an empty passage at the
// caret to write in, on lines of its own. `from`/`to` are where the words
// inside start and end.
export function fenceSelection(body: string, start: number, end: number, language: string): { text: string; from: number; to: number } {
  const at = Math.max(0, Math.min(start, body.length));
  const until = Math.max(at, Math.min(end, body.length));
  const before = body.slice(0, at).replace(/[ \t]+$/, "");
  const inside = body.slice(at, until).trim();
  const after = body.slice(until).replace(/^[ \t]+/, "");
  const lead = !before ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const open = `${before}${lead}:::language ${language}\n`;
  const trail = !after ? "" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  return { text: `${open}${inside}\n:::${trail}${after}`, from: open.length, to: open.length + inside.length };
}
