// Finds the English a reader sees that never went through a translator
// (issue #1499), and compares it with the list of what is already known.
// scripts/test-untranslated-text.mjs holds the code to that list;
// scripts/shrink-untranslated-text.mjs takes lines off it.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.join(import.meta.dirname, "..", "..", "src");
export const baselinePath = path.join(import.meta.dirname, "..", "untranslated-text.json");

// The props a person reads or hears, on an HTML element or on one of our
// components. A prop that ends in one of these words counts too
// (confirmLabel, emptyText).
const READ_PROPS = new Set([
  "title", "subtitle", "label", "alt", "placeholder", "description", "hint", "heading", "caption", "tooltip",
  "summary", "message", "note", "notice", "error", "text", "body", "loading", "empty", "what",
  "aria-label", "aria-description", "aria-roledescription", "aria-valuetext", "aria-placeholder",
]);
const READ_PROP_ENDING = /(?:Title|Label|Placeholder|Description|Hint|Heading|Caption|Tooltip|Message|Note|Text)$/;
const isReadProp = (name) => READ_PROPS.has(name) || READ_PROP_ENDING.test(name);

// What an element shows as it is typed: a command, a key, a file name.
const VERBATIM_ELEMENTS = new Set(["code", "kbd", "pre", "samp", "style", "script"]);

// Written the same in every language. Add here only what no translator
// would change; anything else goes through t().
const SAME_EVERYWHERE = [
  /^(?:Open Game Master|WorldForge|Discord|ComfyUI|Kokoro|Open5e)$/, // names of programs and services
  /^Copyright \(c\) \d{4} [\p{L} ]+$/u, // a licence's own notice
  /^(?:git|npm|node|docker|llama-server) \S.*$|^--\w/, // a command to copy, or its options
  /^[A-Z]*(?:-?X{4,})+$/, // the shape of a code to type
  /^(?:KB|MB|GB|sha256|https?)$/, // units and protocol names
];
// Routes whose errors a program reads, never a person: the MCP endpoint, the
// health check, an agent's wake-up poll.
const READ_BY_PROGRAMS = /^app\/api\/(?:mcp|health|agents\/signal)\//;

const EITHER_SIDE = new Set([ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.PlusToken]);

const ENTITIES = { apos: "'", quot: '"', amp: "&", lt: "<", gt: ">", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", mdash: "—", ndash: "–", middot: "·", times: "×", rarr: "→", larr: "←", rsaquo: "›", lsaquo: "‹" };
const clean = (text) =>
  text
    .replace(/&([a-z]+);/g, (whole, name) => ENTITIES[name] ?? whole)
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/\s+/g, " ")
    .trim();

// Two letters in a row, once the {…} slots and anything shaped like an
// address, a file or a setting's name are out: a word, or an abbreviation
// such as DC that other languages write differently.
const words = (text) => text.replaceAll("{…}", " ").split(" ").filter((word) => /\p{L}{2}/u.test(word) && !/\p{L}[/@_#]\S|\w\.\w{2}|^\.\w|:\/\//u.test(word));
const isText = (text) => words(text).length > 0 && !SAME_EVERYWHERE.some((pattern) => pattern.test(text));
// A bare string handed to a prop or an `error` is prose when it has two
// words, a word beside a slot, or a capital; the rest are ids and codes
// (invalid_request, sm).
const isProse = (text) => isText(text) && (words(text).length > 1 || text.includes("{…}") || /^\p{Lu}\p{L}/u.test(text));

const literalText = (node) => {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((span) => `{…}${span.literal.text}`).join("");
  return null;
};

// Every untranslated text of one module, in order: { kind, text, line }.
// `kind` is where the reader meets it: "text" on the screen, the prop's
// name, or "error" in a route's answer.
export function untranslatedTexts(source, fileName) {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const isRoute = fileName.startsWith("app/api/") && !READ_BY_PROGRAMS.test(fileName);
  const found = new Map();
  const add = (node, kind, raw) => {
    const text = clean(raw);
    if (found.has(node) || !(kind === "text" ? isText(text) : isProse(text))) return;
    found.set(node, { kind, text, line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1 });
  };

  // Every name's declarations and every plain call, to follow a name to where
  // its value comes from.
  const declared = new Map();
  const calls = new Map();
  const list = (map, key, node) => map.set(key, [...(map.get(key) ?? []), node]);
  const survey = (node) => {
    if ((ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node) || ts.isFunctionDeclaration(node)) && node.name && ts.isIdentifier(node.name)) {
      list(declared, node.name.text, node);
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) list(calls, node.expression.text, node);
    ts.forEachChild(node, survey);
  };
  survey(file);
  // The declaration a name refers to where it stands: a catch (error) beside
  // a component's own `error` state is another name.
  const isScope = (node) => ts.isBlock(node) || ts.isFunctionLike(node) || ts.isCatchClause(node) || ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node) || ts.isCaseBlock(node) || ts.isSourceFile(node);
  const scopeOf = (node) => {
    let scope = node.parent;
    while (!isScope(scope)) scope = scope.parent;
    return scope;
  };
  const declarationOf = (use) => {
    const options = (declared.get(use.text) ?? []).map((node) => [scopeOf(node), node]);
    for (let scope = options.length ? use.parent : null; scope; scope = scope.parent) {
      const own = options.find(([at]) => at === scope);
      if (own) return own[1];
    }
    return null;
  };
  const callsOf = (declaration) => (calls.get(declaration.name.text) ?? []).filter((call) => declarationOf(call.expression) === declaration);

  // Every expression a name can stand for: a const's value, what a useState
  // setter was given, what a function of this module was called with.
  const valuesOf = (use) => {
    const node = declarationOf(use);
    if (!node) return [];
    if (ts.isVariableDeclaration(node)) return node.parent.flags & ts.NodeFlags.Const ? [node.initializer] : [];
    if (ts.isBindingElement(node) && ts.isArrayBindingPattern(node.parent) && node.parent.elements[0] === node) {
      const hook = node.parent.parent.initializer;
      const setter = node.parent.elements[1];
      if (!hook || !ts.isCallExpression(hook) || hook.expression.getText(file) !== "useState") return [];
      return [hook.arguments[0], ...(setter && ts.isBindingElement(setter) ? callsOf(setter) : []).map((call) => call.arguments[0])];
    }
    if (ts.isParameter(node)) {
      const fn = ts.isFunctionDeclaration(node.parent) ? node.parent : node.parent.parent;
      if (!(ts.isFunctionDeclaration(fn) || ts.isVariableDeclaration(fn)) || !fn.name || !ts.isIdentifier(fn.name)) return [];
      return callsOf(fn).map((call) => call.arguments[node.parent.parameters.indexOf(node)]);
    }
    return [];
  };

  // The strings an expression can come out as. A call ends the walk: what
  // t() returns is translated, and what another function returns is not
  // decided here.
  const follow = (node, kind, seen = new Set()) => {
    if (!node) return;
    const text = literalText(node);
    if (text !== null) {
      add(node, kind, text);
      if (ts.isTemplateExpression(node)) for (const span of node.templateSpans) follow(span.expression, kind, seen);
    } else if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) {
      follow(node.expression, kind, seen);
    } else if (ts.isConditionalExpression(node)) {
      follow(node.whenTrue, kind, seen);
      follow(node.whenFalse, kind, seen);
    } else if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (EITHER_SIDE.has(operator)) follow(node.left, kind, seen);
      if (EITHER_SIDE.has(operator) || operator === ts.SyntaxKind.AmpersandAmpersandToken) follow(node.right, kind, seen);
    } else if (ts.isIdentifier(node) && !seen.has(declarationOf(node))) {
      seen.add(declarationOf(node));
      for (const value of valuesOf(node)) follow(value, kind, seen);
    }
  };

  const visit = (node) => {
    if (ts.isJsxElement(node)) {
      const { tagName, attributes } = node.openingElement;
      // An element with its own lang= is written in that language on purpose.
      const ownLanguage = attributes.properties.some((prop) => ts.isJsxAttribute(prop) && prop.name.getText(file) === "lang");
      if (ownLanguage || VERBATIM_ELEMENTS.has(tagName.getText(file))) {
        visit(node.openingElement);
        return;
      }
    }
    if (ts.isJsxText(node)) {
      add(node, "text", node.text);
    } else if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) {
      follow(node.expression, "text");
    } else if (ts.isJsxAttribute(node) && isReadProp(node.name.getText(file)) && node.initializer) {
      follow(ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer, node.name.getText(file));
    } else if (isRoute && ts.isPropertyAssignment(node) && node.name.getText(file) === "error") {
      follow(node.initializer, "error");
    } else if (isRoute && ts.isShorthandPropertyAssignment(node) && node.name.text === "error") {
      follow(node.name, "error");
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...found.values()];
}

function* sourceFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* sourceFiles(full);
    else if (entry.name.endsWith(".tsx") || (entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts"))) yield full;
  }
}

export function scanSource() {
  const all = {};
  for (const full of sourceFiles(root)) {
    const file = path.relative(root, full).split(path.sep).join("/");
    if (!file.endsWith(".tsx") && !file.startsWith("app/api/")) continue;
    const texts = untranslatedTexts(fs.readFileSync(full, "utf8"), file);
    if (texts.length) all[file] = texts;
  }
  return all;
}

export const readBaseline = () => JSON.parse(fs.readFileSync(baselinePath, "utf8"));

// Sets the code beside the list. A text is known by its file and its words,
// never by its line, and a text written twice in a file is listed twice.
//   added: in the code and not listed ({ file, text, kind, line })
//   gone:  listed and no longer in the code ({ file, text })
//   moved: gone from one file and added to another ({ from, file, text })
export function compareWithBaseline(found, listed) {
  const added = [];
  const gone = [];
  for (const file of new Set([...Object.keys(found), ...Object.keys(listed)])) {
    const waiting = [...(listed[file] ?? [])];
    for (const item of found[file] ?? []) {
      const at = waiting.indexOf(item.text);
      if (at < 0) added.push({ file, ...item });
      else waiting.splice(at, 1);
    }
    for (const text of waiting) gone.push({ file, text });
  }
  const moved = [];
  for (const item of [...added]) {
    const from = gone.findIndex((other) => other.text === item.text && other.file !== item.file);
    if (from < 0) continue;
    moved.push({ from: gone[from].file, file: item.file, text: item.text });
    gone.splice(from, 1);
    added.splice(added.indexOf(item), 1);
  }
  return { added, gone, moved };
}

// The list with what is gone struck off and what moved under its new file.
// Nothing `added` is ever let in, so the list can only get shorter.
export function shrink(listed, { gone, moved }) {
  const next = Object.fromEntries(Object.entries(listed).map(([file, texts]) => [file, [...texts]]));
  const strike = (file, text) => next[file].splice(next[file].indexOf(text), 1);
  for (const { file, text } of gone) strike(file, text);
  for (const { from, file, text } of moved) {
    strike(from, text);
    (next[file] ??= []).push(text);
  }
  const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return Object.fromEntries(
    Object.keys(next)
      .filter((file) => next[file].length)
      .sort(byCodeUnit)
      .map((file) => [file, next[file].sort(byCodeUnit)]),
  );
}
