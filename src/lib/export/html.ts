import { OGM_SITE } from "@/lib/share/caption-logic";
import { anchorOf, ENGLISH_LABELS, paragraphsOf, type ExportItem, type ExportSection } from "@/lib/export/export-model";
import { documentSections, escapeXml, type StoryDocument } from "@/lib/export/story-document";

// Renders a StoryDocument as a self-contained, stylized HTML page: an indexed
// table of contents that jumps to each section and chapter, then every
// section the reader ticked. No external assets, all CSS inline, and it
// prints cleanly (the print sheet below turns the night page to paper).

function paragraphs(text: string): string {
  return paragraphsOf(text)
    .map((block) => `<p>${escapeXml(block).replace(/\n/g, "<br />")}</p>`)
    .join("\n");
}

function itemHtml(section: ExportSection, item: ExportItem, index: number, secretLabel: string): string {
  const anchor = anchorOf(section.id, index);
  if (item.level === 1) {
    return `<div class="group" id="${anchor}"><h3 class="group-heading">${escapeXml(item.heading ?? "")}</h3>${item.body ? paragraphs(item.body) : ""}</div>`;
  }
  const bullets = item.bullets?.length ? `<ul class="bullets">${item.bullets.map((bullet) => `<li>${escapeXml(bullet)}</li>`).join("")}</ul>` : "";
  const lines = item.lines?.length
    ? `<div class="lines">${item.linesHeading ? `<h5>${escapeXml(item.linesHeading)}</h5>` : ""}${item.lines
        .map(
          (line) =>
            `<p class="line ${line.kind}">${line.time ? `<span class="time">${escapeXml(line.time)}</span>` : ""}<span class="speaker">${escapeXml(line.speaker)}</span>${escapeXml(line.text).replace(/\n/g, "<br />")}</p>`,
        )
        .join("\n")}</div>`
    : "";
  return `<article class="item${item.secret ? " secret" : ""}" id="${anchor}">
  ${item.heading ? `<h4>${escapeXml(item.heading)}${item.secret ? ` <span class="badge">${escapeXml(secretLabel)}</span>` : ""}</h4>` : ""}
  ${item.meta ? `<p class="item-meta">${escapeXml(item.meta)}</p>` : ""}
  ${bullets}
  ${item.body ? paragraphs(item.body) : ""}
  ${lines}
</article>`;
}

export function renderStoryHtml(doc: StoryDocument): string {
  const labels = doc.labels ?? ENGLISH_LABELS;
  const sections = documentSections(doc);
  const metaBits = [doc.scopeLabel ?? "", doc.meta.theme, `Level ${doc.meta.startingLevel} start`, doc.meta.difficulty, doc.meta.status].filter(Boolean);

  // The contents name every section and, under the story, every chapter and
  // act, so a long campaign is a click from any chapter.
  const toc = sections
    .map((section) => {
      const entries = section.id === "story"
        ? section.items
            .map((item, index) =>
              item.level === 1
                ? `<li class="act">${escapeXml(item.heading ?? "")}</li>`
                : `<li><a href="#${anchorOf(section.id, index)}">${escapeXml(item.heading ?? "")}</a></li>`,
            )
            .join("")
        : "";
      return `<li><a href="#${anchorOf(section.id)}">${escapeXml(section.title)}</a>${entries ? `<ol>${entries}</ol>` : ""}</li>`;
    })
    .join("\n");

  const body = sections
    .map(
      (section) => `<section class="section" id="${anchorOf(section.id)}">
  <h2>${escapeXml(section.title)}</h2>
  ${section.intro ? `<p class="intro">${escapeXml(section.intro)}</p>` : ""}
  ${section.items.map((item, index) => itemHtml(section, item, index, labels.secret)).join("\n")}
</section>`,
    )
    .join("\n");

  const exportedDate = new Date(doc.meta.exportedAt).toLocaleString(doc.locale ?? "en");
  const lang = escapeXml(doc.locale ?? "en");

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="description" content="${escapeXml(doc.premise).slice(0, 300)}" />
<meta name="generator" content="Open Game Master" />
<title>${escapeXml(doc.title)}${doc.scopeLabel ? `: ${escapeXml(doc.scopeLabel)}` : ""}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: #0c0a09; color: #d6d3d1;
    font-family: Georgia, "Iowan Old Style", "Times New Roman", serif;
    line-height: 1.65; padding: 2.5rem 1.25rem 5rem;
  }
  .sheet { max-width: 52rem; margin: 0 auto; }
  h1 { font-family: "Trebuchet MS", system-ui, sans-serif; font-size: 2.2rem; color: #fef3c7; margin: 0 0 .35rem; letter-spacing: .01em; }
  h2 { font-family: "Trebuchet MS", system-ui, sans-serif; color: #fcd34d; font-size: 1.6rem; margin: 3rem 0 .75rem; border-bottom: 1px solid #292524; padding-bottom: .35rem; }
  h3.group-heading { font-family: "Trebuchet MS", system-ui, sans-serif; color: #fde68a; font-size: 1.25rem; margin: 2rem 0 .5rem; font-variant: small-caps; letter-spacing: .06em; text-align: center; }
  h4 { font-family: "Trebuchet MS", system-ui, sans-serif; color: #fcd34d; font-size: 1.1rem; margin: 1.5rem 0 .25rem; }
  h5 { font-family: "Trebuchet MS", system-ui, sans-serif; color: #a8a29e; font-size: .8rem; text-transform: uppercase; letter-spacing: .12em; margin: 1rem 0 .35rem; }
  a { color: #fbbf24; text-decoration: none; }
  a:hover { text-decoration: underline; }
  .meta { color: #78716c; font-size: .9rem; margin: 0 0 .25rem; }
  .premise { color: #e7e5e4; font-style: italic; margin: 1rem 0 0; }
  .gm-copy { margin: 1rem 0 0; padding: .6rem .85rem; border: 1px solid #7f1d1d; border-radius: .5rem; background: #1f0b0b; color: #fecaca; font-family: "Trebuchet MS", system-ui, sans-serif; font-size: .9rem; }
  nav.toc { margin: 2rem 0; padding: 1rem 1.25rem; border: 1px solid #292524; border-radius: .6rem; background: #1c1917; }
  nav.toc h2 { margin: 0 0 .5rem; font-size: 1rem; border: 0; color: #fcd34d; }
  nav.toc ol { margin: 0; padding-left: 1.35rem; }
  nav.toc ol ol { margin: .2rem 0 .4rem; font-size: .92rem; }
  nav.toc li { margin: .2rem 0; }
  li.act { list-style: none; margin-top: .5rem; font-variant: small-caps; color: #a8a29e; }
  .section, .item, .group { scroll-margin-top: 1rem; }
  .intro { color: #a8a29e; font-style: italic; }
  .item-meta { color: #a8a29e; font-size: .85rem; margin: 0 0 .4rem; font-family: "Trebuchet MS", system-ui, sans-serif; }
  .item.secret { border-left: 3px solid #b91c1c; padding-left: .85rem; }
  .badge { display: inline-block; font-size: .7rem; text-transform: uppercase; letter-spacing: .1em; color: #fecaca; background: #7f1d1d; border-radius: .25rem; padding: 0 .35rem; vertical-align: middle; }
  ul.bullets { padding-left: 1.35rem; color: #fde68a; }
  ul.bullets li { margin: .2rem 0; }
  .lines { margin-top: 1rem; padding-top: .5rem; border-top: 1px dashed #292524; }
  .line { margin: .45rem 0; }
  .line .speaker { display: inline-block; font-family: "Trebuchet MS", system-ui, sans-serif; font-weight: 700; margin-right: .5rem; }
  .line .time { display: inline-block; min-width: 4.5rem; color: #78716c; font-size: .8rem; font-family: "Trebuchet MS", system-ui, sans-serif; }
  .line.dm .speaker { color: #fcd34d; }
  .line.player .speaker { color: #7dd3fc; }
  .line.voice .speaker { color: #c4b5fd; }
  .footer { margin-top: 3rem; color: #57534e; font-size: .8rem; text-align: center; }
  @media print {
    :root { color-scheme: light; }
    body { background: #fff; color: #1c1917; padding: 0; }
    h1, h2, h3.group-heading, h4, a, ul.bullets { color: #7c2d12; }
    nav.toc { background: none; border-color: #d6d3d1; }
    .line .speaker, .line.dm .speaker, .line.player .speaker, .line.voice .speaker { color: #1c1917; }
    h2 { break-after: avoid; } .item { break-inside: avoid-page; }
  }
</style>
</head>
<body>
<div class="sheet">
  <h1>${escapeXml(doc.title)}</h1>
  <p class="meta">${metaBits.map(escapeXml).join(" · ")}</p>
  ${doc.copy === "gm" ? `<p class="gm-copy">${escapeXml(labels.gmCopy)}</p>` : ""}
  ${doc.premise.trim() ? `<p class="premise">${escapeXml(doc.premise)}</p>` : ""}
  <nav class="toc">
    <h2>${escapeXml(labels.contents)}</h2>
    <ol>
${toc}
    </ol>
  </nav>
  ${body}
  <p class="footer">${escapeXml(labels.exportedOn.replace("{date}", exportedDate))} ${escapeXml(labels.madeWith)} <a href="${OGM_SITE}">Open Game Master</a>.</p>
</div>
</body>
</html>`;
}
