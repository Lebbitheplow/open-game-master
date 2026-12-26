// English that never went through a translator reads English at every table
// (issue #1499). This scans the screens (src/**/*.tsx) for text, read props
// and messages that reach the reader without t(), and the routes
// (src/app/api) for `error` answers without requestT(), and holds them to
// scripts/untranslated-text.json: what was untranslated when this was
// written. That list only shrinks. A new text goes through t(); a text that
// is translated or removed is struck off with
// `node scripts/shrink-untranslated-text.mjs`.
//
// Not seen here: sentences lib/ builds and a screen or a route passes on,
// t(variable) whose value has no catalog line, a zod schema's own messages,
// and words kept in a table or an object before they are shown.
import assert from "node:assert/strict";
import { compareWithBaseline, readBaseline, scanSource, shrink, untranslatedTexts } from "./lib/untranslated-text.mjs";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}
const screen = (source) => untranslatedTexts(source, "app/Panel.tsx").map(({ kind, text }) => `${kind}: ${text}`);
const route = (source, file = "app/api/campaigns/route.ts") => untranslatedTexts(source, file).map(({ kind, text }) => `${kind}: ${text}`);

test("text and read props outside t() are found", () => {
  assert.deepEqual(
    screen(`
      export function Panel({ name, open }) {
        return (
          <section title="The party's map" className="flex gap-2" data-testid="party-map">
            <h2>Who is here?</h2>
            <img alt={\`Portrait of \${name}\`} src="/portrait.png" />
            <button aria-label={open ? "Close the map" : "Open the map"}>{open ? "close" : "open"}</button>
            <Field label="Name" emptyText={"Nothing yet"} id="hero-name" />
            <p>{name || "A stranger"} &amp; friends</p>
            <p>DC</p>
          </section>
        );
      }
    `),
    [
      "title: The party's map",
      "text: Who is here?",
      "alt: Portrait of {…}",
      "aria-label: Close the map",
      "aria-label: Open the map",
      "text: close",
      "text: open",
      "label: Name",
      "emptyText: Nothing yet",
      "text: A stranger",
      "text: & friends",
      "text: DC",
    ],
  );
});

test("a name is followed to the text it holds, and a shadowed one is not mistaken for it", () => {
  assert.deepEqual(
    screen(`
      const HEADING = "Before you start";
      export function Panel({ data }) {
        const t = useT();
        const [error, setError] = useState("");
        const [told, setTold] = useState("");
        async function send() {
          try {
            setError(data.error ?? "That did not work.");
            setTold(t("Sent."));
          } catch (error) {
            console.error("could not send it", error);
          }
        }
        return <div><h2>{HEADING}</h2><p>{error}</p><p>{told}</p></div>;
      }
    `),
    ["text: Before you start", "text: That did not work."],
  );
});

test("translated text, code, names and other languages pass", () => {
  assert.deepEqual(
    screen(`
      const LABELS = { map: "The map" };
      export function Panel({ count, tab }) {
        const t = useT();
        const tp = useTp();
        return (
          <section title={t("The party's map")} className={count ? "text-lg font-bold" : "text-sm"}>
            <h2>{t("Who is here?")}</h2>
            <p>{tp("{count} item", "{count} items", { count })} · {count}</p>
            <T k="These are the terms." />
            <p>{t(LABELS[tab])}</p>
            <code>npm run setup</code>
            <span lang="fr">Document de référence</span>
            <a href="https://example.com">github.com/example/project</a>
            <b>Open Game Master</b>
          </section>
        );
      }
    `),
    [],
  );
});

test("a route's error outside requestT() is found", () => {
  assert.deepEqual(
    route(`
      const NOT_HERE = "That is not here.";
      function refuse(message) {
        return Response.json({ error: message }, { status: 409 });
      }
      export async function POST(request) {
        const t = requestT(request);
        if (!request.body) return Response.json({ error: "Not found." }, { status: 404 });
        if (request.a) return Response.json({ error: NOT_HERE });
        if (request.b) return refuse(\`\${request.b} is busy.\`);
        if (request.c) return Response.json({ error: t("Translated.") });
        if (request.d) return Response.json({ error: "invalid_request" });
        return Response.json({ ok: true, name: "Not an error" });
      }
    `),
    ["error: {…} is busy.", "error: Not found.", "error: That is not here."],
  );
});

test("an error only a program reads passes", () => {
  assert.deepEqual(route(`export const GET = () => Response.json({ error: "Method not allowed." });`, "app/api/mcp/route.ts"), []);
});

const at = (...texts) => texts.map((text, index) => ({ kind: "text", text, line: index + 1 }));

test("a new text, a repeat of a listed one, and a translated one each show", () => {
  const listed = { "a.tsx": ["Save", "Cancel"] };
  const same = compareWithBaseline({ "a.tsx": [{ kind: "text", text: "Cancel", line: 90 }, { kind: "text", text: "Save", line: 400 }] }, listed);
  assert.deepEqual(same, { added: [], gone: [], moved: [] }, "lines and order do not matter");
  assert.deepEqual(compareWithBaseline({ "a.tsx": at("Save", "Cancel", "Close") }, listed).added.map(({ text }) => text), ["Close"]);
  assert.deepEqual(compareWithBaseline({ "a.tsx": at("Save", "Cancel", "Save") }, listed).added.map(({ text }) => text), ["Save"]);
  assert.deepEqual(compareWithBaseline({ "a.tsx": at("Cancel") }, listed).gone, [{ file: "a.tsx", text: "Save" }]);
});

test("the list follows a renamed file and never takes a new text", () => {
  const listed = { "a.tsx": ["Cancel", "Save", "Save"], "b.tsx": ["Close"] };
  const difference = compareWithBaseline({ "new.tsx": at("Save", "Brand new", "Save"), "b.tsx": at("Close") }, listed);
  assert.deepEqual(difference.moved, [
    { from: "a.tsx", file: "new.tsx", text: "Save" },
    { from: "a.tsx", file: "new.tsx", text: "Save" },
  ]);
  assert.deepEqual(shrink(listed, difference), { "b.tsx": ["Close"], "new.tsx": ["Save", "Save"] });
  assert.deepEqual(listed["a.tsx"], ["Cancel", "Save", "Save"], "the list it was given is left alone");
});

test("no text is added outside t(), and the list holds no text that is gone", () => {
  const { added, gone, moved } = compareWithBaseline(scanSource(), readBaseline().texts);
  const lines = [];
  if (added.length) {
    lines.push(
      "These read English in every language. Put each through t() from useT() in a component, or requestT(request) in a route, as a whole sentence",
      '(docs/translation.md, "When you write new English"). A name no language changes goes in SAME_EVERYWHERE, scripts/lib/untranslated-text.mjs:',
      ...added.map(({ file, line, kind, text }) => `  src/${file}:${line} (${kind}): ${JSON.stringify(text)}`),
    );
  }
  if (gone.length || moved.length) {
    lines.push(
      "These are translated, removed or moved, and scripts/untranslated-text.json still lists them. Run `node scripts/shrink-untranslated-text.mjs` and commit the shorter list:",
      ...gone.map(({ file, text }) => `  src/${file}: ${JSON.stringify(text)}`),
      ...moved.map(({ from, file, text }) => `  src/${from} -> src/${file}: ${JSON.stringify(text)}`),
    );
  }
  assert.ok(lines.length === 0, lines.join("\n"));
});

console.log(`test-untranslated-text: ${passed} passed`);
