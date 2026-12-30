// A page's section heading can be longer than a phone is wide, in English
// ("Optional integrations configured by your server operator", on the privacy
// page) and more often in translation. The kit's headings stay on one line
// unless they ask to wrap (kit.css), so PageSection asks: a heading that
// could not break widened the whole page.
import assert from "node:assert/strict";
import fs from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test, vi } from "vitest";

vi.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));

const { PageSection } = await import("../src/components/PageShell.tsx");

const headClasses = (props) => {
  const html = renderToStaticMarkup(React.createElement(PageSection, { heading: "A long heading", ...props }, "Body"));
  return html.match(/<header class="([^"]*)"/)[1].split(" ");
};

test("a page section's heading asks to wrap, whatever its tone", () => {
  assert.ok(headClasses({}).includes("section-head-wraps"));
  const danger = headClasses({ tone: "danger" });
  assert.ok(danger.includes("section-head-wraps") && danger.includes("section-head-danger"));
});

test("the class it asks with lets a title break", () => {
  const css = fs.readFileSync(new URL("../src/app/styles/kit.css", import.meta.url), "utf8");
  const rule = css.match(/\.section-head-wraps > \.section-head-title \{([^}]*)\}/)?.[1] ?? "";
  assert.match(rule, /white-space: normal/);
  assert.match(rule, /overflow-wrap: anywhere/);
});
