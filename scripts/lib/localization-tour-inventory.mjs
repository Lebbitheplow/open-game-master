import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export const tree = path.resolve(import.meta.dirname, "../..");
const literal = node => node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null;

function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? sources(path.join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [path.join(dir, entry.name)] : []);
}

export async function tourInventory() {
  const table = await import("../../src/lib/tours/table.ts");
  const workshop = await import("../../src/lib/tours/workshop.ts");
  const { WORKSHOP_GUIDES } = await import("../../src/lib/tours/workshop-guide.ts");
  const groups = [
    { id: "table-player", steps: table.PLAYER_TOUR },
    { id: "table-player:first-turn", steps: table.FIRST_TURN_TOUR },
    { id: "table-dm", steps: table.DM_TOUR },
    { id: "workshop-shelf", steps: workshop.SHELF_TOUR },
    { id: "workshop-hub", steps: workshop.HUB_TOUR },
    ...Object.entries(workshop.SYSTEM_TOURS).map(([id, steps]) => ({ id: workshop.systemTourId(id), steps })),
  ];
  const discovered = [];
  const onboarding = [];
  const builder = [];
  for (const file of sources(path.join(tree, "src"))) {
    const rel = path.relative(tree, file).replaceAll(path.sep, "/");
    const scanOnboarding = /(?:HandTutorial|HowToPlayDialog)\.tsx$/.test(rel);
    const scanBuilder = rel.startsWith("src/app/characters/builder/") || rel === "src/components/AttractionPicker.tsx";
    const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const visit = node => {
      if (ts.isObjectLiteralExpression(node)) {
        const props = Object.fromEntries(node.properties.filter(ts.isPropertyAssignment).map(prop => [prop.name.getText(source).replace(/^['"]|['"]$/g, ""), literal(prop.initializer)]));
        if ("anchors" in props && "title" in props && "body" in props && "id" in props) {
          if (![props.title, props.body, props.id].every(value => typeof value === "string")) throw new Error(`Dynamic tour copy needs an inventory reader: ${rel}`);
          discovered.push({ file: rel, id: props.id, title: props.title, body: props.body });
        }
        if (scanOnboarding) for (const key of ["title", "body", "tag"]) if (props[key]) onboarding.push({ file: rel, english: props[key] });
      }
      if ((scanOnboarding || scanBuilder) && ts.isCallExpression(node) && ["t", "_displayRu"].includes(node.expression.getText(source))) {
        const english = literal(node.arguments[0]);
        if (english !== null) (scanOnboarding ? onboarding : builder).push({ file: rel, english });
      }
      if ((scanOnboarding || scanBuilder) && ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === "LocalizedText") {
        const english = node.children.map(child => ts.isJsxText(child) ? child.text.replace(/\s+/g, " ").trim() : ts.isJsxExpression(child) ? literal(child.expression) : null).filter(value => value !== null).join("");
        if (english) (scanOnboarding ? onboarding : builder).push({ file: rel, english });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { groups, discovered, onboarding, builder, guides: WORKSHOP_GUIDES };
}
