// A small XML reader for compendium files: elements, attributes, text,
// CDATA and the five named entities plus numeric ones. It builds a plain
// tree and nothing else (no DTDs, no external entities, so a hostile file
// cannot make it fetch or expand anything). The browser's own DOMParser is
// not used because the import also runs where there is none (a test, a
// worker), and a few megabytes read here in one pass. Pure.

export type XmlNode = { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string };

export class XmlRefusal extends Error {}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

const ATTR = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

export function parseXml(source: string): XmlNode {
  const root: XmlNode = { name: "#root", attrs: {}, children: [], text: "" };
  const stack: XmlNode[] = [root];
  let at = 0;
  const length = source.length;
  while (at < length) {
    const open = source.indexOf("<", at);
    const textEnd = open < 0 ? length : open;
    if (textEnd > at) stack[stack.length - 1].text += decodeEntities(source.slice(at, textEnd));
    if (open < 0) break;
    if (source.startsWith("<!--", open)) {
      const end = source.indexOf("-->", open + 4);
      at = end < 0 ? length : end + 3;
      continue;
    }
    if (source.startsWith("<![CDATA[", open)) {
      const end = source.indexOf("]]>", open + 9);
      stack[stack.length - 1].text += source.slice(open + 9, end < 0 ? length : end);
      at = end < 0 ? length : end + 3;
      continue;
    }
    if (source.startsWith("<?", open) || source.startsWith("<!", open)) {
      // A declaration or a DOCTYPE: read past, never followed.
      const end = source.indexOf(">", open);
      at = end < 0 ? length : end + 1;
      continue;
    }
    const close = source.indexOf(">", open);
    if (close < 0) throw new XmlRefusal("The file ends inside a tag.");
    const tag = source.slice(open + 1, close);
    at = close + 1;
    if (tag.startsWith("/")) {
      const name = tag.slice(1).trim().toLowerCase();
      // Close back to the matching element; a stray closing tag is ignored.
      const index = stack.map((node) => node.name).lastIndexOf(name);
      if (index > 0) stack.length = index;
      continue;
    }
    const selfClosing = tag.endsWith("/");
    const body = selfClosing ? tag.slice(0, -1) : tag;
    const name = (/^[^\s/>]+/.exec(body)?.[0] ?? "").toLowerCase();
    if (!name) continue;
    const attrs: Record<string, string> = {};
    for (const match of body.slice(name.length).matchAll(ATTR)) attrs[match[1].toLowerCase()] = decodeEntities(match[3] ?? match[4] ?? "");
    const node: XmlNode = { name, attrs, children: [], text: "" };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) stack.push(node);
  }
  return root;
}

// The first child of that name, its text trimmed; "" for none.
export function childText(node: XmlNode, name: string): string {
  return node.children.find((child) => child.name === name)?.text.trim() ?? "";
}

export function childrenNamed(node: XmlNode, name: string): XmlNode[] {
  return node.children.filter((child) => child.name === name);
}

// Every element of that name anywhere below, in document order.
export function findAll(node: XmlNode, name: string, out: XmlNode[] = []): XmlNode[] {
  for (const child of node.children) {
    if (child.name === name) out.push(child);
    else findAll(child, name, out);
  }
  return out;
}
