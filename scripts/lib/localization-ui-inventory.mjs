import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "../..");
const literal = node => node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null;
const files = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
  ? files(path.join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [path.join(dir, entry.name)] : []);

// The same source literals that the real display functions receive. A
// context and display-only leaf have different lookup rules from plain t.
export function uiInventory(sourceRoot = path.join(root, "src")) {
  const rows = [];
  for (const file of files(sourceRoot)) {
    const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const bindings = new Map(source.statements.filter(ts.isVariableStatement).flatMap(statement => statement.declarationList.declarations.filter(declaration => ts.isIdentifier(declaration.name) && declaration.initializer).map(declaration => [declaration.name.text, declaration.initializer])));
    const unwrap = node => {
      while (node && (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node))) node = node.expression;
      return node;
    };
    const objectOf = node => unwrap(ts.isIdentifier(node) ? bindings.get(node.text) : node);
    const properties = node => {
      const object = node && objectOf(node);
      return object && ts.isObjectLiteralExpression(object) ? object.properties.filter(ts.isPropertyAssignment) : [];
    };
    // Enumerate source literals only, never evaluate app code. This covers
    // conditional copy and closed local maps such as KIND_LABELS[value],
    // whose options stay hidden until a new editor control is opened.
    const choices = (expression, depth = 0) => {
      const node = unwrap(expression);
      if (!node || depth > 8) return [];
      const text = literal(node);
      if (text !== null) return [{ text, node }];
      if (ts.isIdentifier(node)) return choices(bindings.get(node.text), depth + 1);
      if (ts.isConditionalExpression(node)) return [...choices(node.whenTrue, depth + 1), ...choices(node.whenFalse, depth + 1)];
      if (ts.isBinaryExpression(node) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind)) return [...choices(node.left, depth + 1), ...choices(node.right, depth + 1)];
      if (ts.isElementAccessExpression(node)) {
        const key = literal(node.argumentExpression);
        return properties(node.expression).filter(property => key === null || property.name.getText(source).replace(/^['"]|['"]$/g, "") === key).flatMap(property => choices(property.initializer, depth + 1));
      }
      if (ts.isPropertyAccessExpression(node)) {
        const bases = ts.isElementAccessExpression(node.expression) ? properties(node.expression.expression).map(property => property.initializer) : [node.expression];
        return bases.flatMap(base => properties(base).filter(property => property.name.getText(source).replace(/^['"]|['"]$/g, "") === node.name.text).flatMap(property => choices(property.initializer, depth + 1)));
      }
      return [];
    };
    // Resolve only context constants and the nearest lexical translator
    // wrapper. Function parameters must stop an outer binding from leaking
    // through a shadowed name. No application code is executed here.
    const lexicalBinding = (name, at) => {
      for (let scope = at.parent; scope; scope = scope.parent) {
        if (ts.isFunctionLike(scope) && scope.parameters.some(parameter => ts.isIdentifier(parameter.name) && parameter.name.text === name)) return undefined;
        if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue;
        const declarations = scope.statements.filter(ts.isVariableStatement).flatMap(statement => [...statement.declarationList.declarations])
          .filter(declaration => ts.isIdentifier(declaration.name) && declaration.name.text === name);
        if (declarations.length) return declarations.length === 1 ? declarations[0].initializer : undefined;
      }
      return undefined;
    };
    const contextChoices = (expression, depth = 0) => {
      const node = unwrap(expression);
      if (!node || depth > 8) return [];
      const text = literal(node);
      if (text !== null) return [text];
      if (ts.isIdentifier(node)) return contextChoices(lexicalBinding(node.text, node), depth + 1);
      if (ts.isConditionalExpression(node)) return [...contextChoices(node.whenTrue, depth + 1), ...contextChoices(node.whenFalse, depth + 1)];
      return [];
    };
    const contextProperty = object => object && ts.isObjectLiteralExpression(object)
      ? object.properties.findLast(property => (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) && property.name.getText(source) === "context") : undefined;
    const propertyContext = property => contextChoices(ts.isShorthandPropertyAssignment(property) ? property.name : property.initializer);
    const wrapperContext = node => {
      const binding = unwrap(lexicalBinding("t", node));
      if (!binding || (!ts.isArrowFunction(binding) && !ts.isFunctionExpression(binding))) return null;
      const call = unwrap(binding.body);
      if (!call || !ts.isCallExpression(call) || call.expression.getText(source) !== "translate") return null;
      const parameter = binding.parameters[0]?.name;
      if (!parameter || !ts.isIdentifier(parameter) || !ts.isIdentifier(call.arguments[1]) || call.arguments[1].text !== parameter.text) return null;
      const vars = unwrap(call.arguments[2]), property = contextProperty(vars);
      if (!property) return null;
      // A later spread can override the wrapper's context. Refuse inference
      // rather than claim a translation from an unrelated catalog context.
      if (vars.properties.slice(vars.properties.indexOf(property) + 1).some(ts.isSpreadAssignment)) return null;
      const contexts = propertyContext(property);
      return contexts.length === 1 ? contexts[0] : null;
    };
    const add = (node, kind, english, context, other) => {
      if (english === null || !english.trim() || !/[A-Za-z]{2}/.test(english.replace(/\{\w+\}/g, ""))) return;
      rows.push({ file: path.relative(root, file).replaceAll(path.sep, "/"), line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, kind, english, context, ...(other !== undefined ? { other } : {}) });
    };
    const visit = node => {
      if (ts.isCallExpression(node)) {
        const name = node.expression.getText(source);
        if (["t", "_displayRu"].includes(name)) {
          const vars = node.arguments[1];
          const property = contextProperty(vars);
          const contexts = property ? propertyContext(property) : [];
          const explicitContext = contexts.length === 1 ? contexts[0] : null;
          const context = (name === "t" ? wrapperContext(node) : null) ?? explicitContext;
          for (const choice of choices(node.arguments[0])) add(choice.node, name, choice.text, context);
        } else if (name === "tp") {
          const one = literal(node.arguments[0]), other = literal(node.arguments[1]);
          if (other !== null) add(node, "tp", one, null, other);
        }
      }
      if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === "LocalizedText") {
        const english = node.children.map(child => ts.isJsxText(child) ? child.text.replace(/\s+/g, " ").trim()
          : ts.isJsxExpression(child) ? literal(child.expression) : null).filter(value => value !== null).join("");
        const context = literal(node.openingElement.attributes.properties.find(prop => ts.isJsxAttribute(prop) && prop.name.getText(source) === "context")?.initializer);
        add(node, "leaf", english, context);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return rows;
}

// Catch copy that bypasses i18n altogether, including short units such as
// HP/GP. Code/pre blocks are literal command examples, not menu copy.
export function rawUiInventory() {
  const rows = [];
  for (const file of files(path.join(root, "src")).filter(file => file.endsWith(".tsx"))) {
    const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const add = (node, english, kind) => {
      english = english.replace(/\s+/g, " ").trim();
      if (!/[A-Za-z]{2,}/.test(english)) return;
      rows.push({ file: path.relative(root, file).replaceAll(path.sep, "/"), line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, kind, english });
    };
    const visit = node => {
      if (ts.isJsxText(node)) {
        const tag = ts.isJsxElement(node.parent) ? node.parent.openingElement.tagName.getText(source) : "";
        if (!["LocalizedText", "script", "style", "code", "pre"].includes(tag)) add(node, node.text, "text");
      }
      if (ts.isJsxAttribute(node) && ["title", "aria-label", "placeholder", "alt"].includes(node.name.getText(source)) && node.initializer && ts.isStringLiteral(node.initializer)) add(node, node.initializer.text, node.name.getText(source));
      if (ts.isJsxExpression(node) && node.expression && (ts.isStringLiteral(node.expression) || ts.isNoSubstitutionTemplateLiteral(node.expression)) && ts.isJsxElement(node.parent) && node.parent.openingElement.tagName.getText(source) !== "LocalizedText") add(node, node.expression.text, "literal");
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return rows;
}
