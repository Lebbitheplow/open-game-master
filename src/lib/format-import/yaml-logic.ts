// The YAML a stat block note holds: mappings and lists by indentation,
// "- name: x" items, [a, b] and {a: 1} flow collections, quoted and plain
// strings (plain ones may run on over several lines), "|" and ">" blocks,
// comments, and "---" between documents. Anchors, tags and other YAML
// machinery a stat block never uses are read as plain text. Pure, and no
// library: the apps that carry these screens bundle none.

export class YamlRefusal extends Error {}

type Line = { indent: number; text: string; n: number };

function stripComment(text: string): string {
  let quote = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quote) {
      if (char === quote && text[index - 1] !== "\\") quote = "";
    } else if (char === '"' || char === "'") {
      if (index === 0 || /[\s:[{,-]/.test(text[index - 1])) quote = char;
    } else if (char === "#" && (index === 0 || /\s/.test(text[index - 1]))) return text.slice(0, index).trimEnd();
  }
  return text.trimEnd();
}

function scalar(raw: string): unknown {
  const text = raw.trim();
  if (text === "" || text === "~" || text === "null") return null;
  if (text === "true") return true;
  if (text === "false") return false;
  if (/^[-+]?\d+(\.\d+)?$/.test(text)) return Number(text);
  if (text.startsWith('"') && text.endsWith('"') && text.length >= 2) {
    return text.slice(1, -1).replace(/\\(["\\/bfnrt]|u[0-9a-fA-F]{4})/g, (_, code: string) => ({ b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" } as Record<string, string>)[code] ?? (code[0] === "u" ? String.fromCharCode(parseInt(code.slice(1), 16)) : code));
  }
  if (text.startsWith("'") && text.endsWith("'") && text.length >= 2) return text.slice(1, -1).replace(/''/g, "'");
  if (text.startsWith("[") || text.startsWith("{")) return flow(text);
  return text;
}

// "[8, 14, 10]" and "{dexterity: 4}", nested, with quoted items.
function flow(text: string): unknown {
  let at = 0;
  const value = (): unknown => {
    while (text[at] === " ") at += 1;
    if (text[at] === "[") {
      at += 1;
      const out: unknown[] = [];
      while (at < text.length && text[at] !== "]") {
        out.push(value());
        while (text[at] === " " || text[at] === ",") at += 1;
      }
      at += 1;
      return out;
    }
    if (text[at] === "{") {
      at += 1;
      const out: Record<string, unknown> = {};
      while (at < text.length && text[at] !== "}") {
        const key = String(token(":") ?? "");
        at += 1;
        out[key] = value();
        while (text[at] === " " || text[at] === ",") at += 1;
      }
      at += 1;
      return out;
    }
    return scalar(String(token(",]}") ?? ""));
  };
  const token = (stops: string): string => {
    while (text[at] === " ") at += 1;
    if (text[at] === '"' || text[at] === "'") {
      const quote = text[at];
      let end = at + 1;
      while (end < text.length && !(text[end] === quote && text[end - 1] !== "\\")) end += 1;
      const raw = text.slice(at, end + 1);
      at = end + 1;
      return String(scalar(raw));
    }
    let end = at;
    while (end < text.length && !stops.includes(text[end])) end += 1;
    const raw = text.slice(at, end);
    at = end;
    return raw.trim();
  };
  return value();
}

// A "key: value" line's key and the rest, or null for a line that is not one.
function keyValue(text: string): [string, string] | null {
  const quoted = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')\s*:(?:\s+|$)(.*)$/.exec(text);
  if (quoted) return [String(scalar(quoted[1])), quoted[2]];
  const plain = /^([^\s"'[{#-][^:]*?|-[^\s][^:]*?)\s*:(?:\s+|$)(.*)$/.exec(text);
  return plain ? [plain[1].trim(), plain[2]] : null;
}

class Reader {
  at = 0;
  lines: Line[];
  constructor(lines: Line[]) {
    this.lines = lines;
  }

  peek(): Line | undefined {
    return this.lines[this.at];
  }

  // A "|" or ">" block: every line indented deeper than its key.
  block(style: string, parent: number): string {
    const out: string[] = [];
    let indent = -1;
    while (this.at < this.lines.length) {
      const line = this.lines[this.at];
      if (line.text && line.indent <= parent) break;
      if (indent < 0 && line.text) indent = line.indent;
      out.push(line.text ? " ".repeat(Math.max(0, line.indent - indent)) + line.text : "");
      this.at += 1;
    }
    while (out.length && !out[out.length - 1]) out.pop();
    if (style.startsWith(">")) return out.join("\n").replace(/([^\n])\n(?=[^\n ])/g, "$1 ");
    return out.join("\n");
  }

  // A value that starts on its key's line: a scalar, which plain text may
  // run on over the deeper lines below.
  inline(raw: string, parent: number): unknown {
    const text = raw.trim();
    if (text === "|" || text === ">" || /^[|>][-+]?\d?$/.test(text)) return this.block(text, parent);
    if ((text.startsWith('"') && !text.endsWith('"')) || (text.startsWith("'") && !text.endsWith("'")) || ((text.startsWith("[") || text.startsWith("{")) && !/[\]}]$/.test(text))) {
      // A quoted or flow value that runs over several lines.
      let joined = text;
      while (this.at < this.lines.length && this.lines[this.at].indent > parent) {
        joined += ` ${this.lines[this.at].text}`;
        this.at += 1;
        if (/["'\]}]$/.test(joined)) break;
      }
      return scalar(joined);
    }
    // Every deeper line is more of it, colons and all: an action's words
    // ("Hit: 5 (1d6 + 2)") are no key.
    let joined = text;
    while (this.at < this.lines.length) {
      const line = this.lines[this.at];
      if (!line.text || line.indent <= parent) break;
      joined += ` ${line.text}`;
      this.at += 1;
    }
    return scalar(joined);
  }

  node(indent: number): unknown {
    const line = this.peek();
    if (!line) return null;
    if (line.text === "-" || line.text.startsWith("- ")) return this.sequence(line.indent);
    if (keyValue(line.text)) return this.mapping(line.indent);
    this.at += 1;
    return this.inline(line.text, indent - 1);
  }

  sequence(indent: number): unknown[] {
    const out: unknown[] = [];
    while (this.at < this.lines.length) {
      const line = this.lines[this.at];
      if (!line.text) {
        this.at += 1;
        continue;
      }
      if (line.indent !== indent || !(line.text === "-" || line.text.startsWith("- "))) break;
      const rest = line.text.slice(1).trimStart();
      if (!rest) {
        this.at += 1;
        const next = this.peek();
        out.push(next && next.indent > indent ? this.node(next.indent) : null);
        continue;
      }
      // "- name: x" opens a mapping whose keys sit two columns in.
      const inner = indent + (line.text.length - rest.length);
      if (keyValue(rest) || rest.startsWith("- ")) {
        this.lines[this.at] = { ...line, indent: inner, text: rest };
        out.push(this.node(inner));
      } else {
        this.at += 1;
        out.push(this.inline(rest, indent));
      }
    }
    return out;
  }

  mapping(indent: number): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    while (this.at < this.lines.length) {
      const line = this.lines[this.at];
      if (!line.text) {
        this.at += 1;
        continue;
      }
      if (line.indent !== indent) break;
      const pair = keyValue(line.text);
      if (!pair) break;
      this.at += 1;
      const [key, rest] = pair;
      if (rest.trim()) {
        out[key] = this.inline(rest, indent);
        continue;
      }
      const next = this.peek();
      // A list may sit at the key's own indent ("saves:\n- dex: 4").
      if (next && next.text && (next.indent > indent || (next.indent === indent && next.text.startsWith("- ")))) out[key] = this.node(next.indent);
      else out[key] = null;
    }
    return out;
  }
}

// Every document in the text ("---" between them).
export function parseYamlDocuments(source: string): unknown[] {
  const documents: Line[][] = [[]];
  for (const [n, raw] of source.replace(/^\uFEFF/, "").replace(/\t/g, "  ").split(/\r?\n/).entries()) {
    if (/^---\s*$/.test(raw) || /^\.\.\.\s*$/.test(raw)) {
      documents.push([]);
      continue;
    }
    const text = stripComment(raw);
    documents[documents.length - 1].push({ indent: text.length - text.trimStart().length, text: text.trim(), n: n + 1 });
  }
  const out: unknown[] = [];
  for (const lines of documents) {
    const first = lines.findIndex((line) => line.text);
    if (first < 0) continue;
    const reader = new Reader(lines);
    reader.at = first;
    const value = reader.node(lines[first].indent);
    const stray = lines.slice(reader.at).find((line) => line.text);
    if (stray) throw new YamlRefusal(`Line ${stray.n} could not be read: "${stray.text.slice(0, 60)}".`);
    out.push(value);
  }
  return out;
}
