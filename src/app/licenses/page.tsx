import Link from "next/link";
import { PageSection, PageShell } from "@/components/PageShell";
import { listDocuments } from "@/lib/content";
import { contentPackInstalled, contentPackStale } from "@/lib/content/db";
import { listWorldPackSummaries } from "@/lib/worlds";
import { installedTracks } from "@/lib/ambience/library";
import { cueById } from "@/lib/ambience/catalog";
import { addonCredits } from "@/lib/addons/offered";
import { T } from "@/components/T";
import { TranslationNotice } from "@/components/TranslationNotice";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Licenses | Open Game Master",
};

// The copyright line for the WorldForge code (docs/LICENSES.md lists it). Its
// terms are the root LICENSE's own, which every build carries; the line is
// here because that file names this application alone.
const WORLDFORGE_COPYRIGHT = "Copyright (c) 2026 Albert Ng";

const NOT_SHIPPED = (
  <span className="text-stone-200">
    <T k="not distributed with Open Game Master" />
  </span>
);

// Attribution for the imported Open5e dataset (a mix of CC-BY and OGL
// documents) plus the bundled SRD data. Required by the content licenses.
export default function LicensesPage() {
  const documents = listDocuments();
  const installed = contentPackInstalled();
  const stale = contentPackStale();
  const worldPacks = listWorldPackSummaries();
  const ambience = installedTracks();
  const addons = addonCredits();

  return (
    <PageShell
      glyph="ui-licenses"
      title={<T k="Licenses and attribution" />}
      blurb={<T k="Where the bundled rules, imported content and sounds come from." />}
      actions={
        <Link href="/" className="text-sm text-amber-200 hover:text-amber-100">
          <T k="Back to Open Game Master" />
        </Link>
      }
    >
      <TranslationNotice />
      <PageSection bodyClassName="space-y-3 text-sm leading-6 text-stone-300">
        <p>
          <T k="Open Game Master bundles game content from the System Reference Document 5.1 (SRD 5.1) by Wizards of the Coast LLC, available under the Creative Commons Attribution 4.0 International License (CC-BY-4.0)." />
        </p>
        <p>
          <T
            k="The {rulebook} is the full text of the SRD 5.1, set from Old Man Umby’s reForged markdown conversion of it (github.com/oldmanumby/dnd.srd.5.1). This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”) by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode."
            slots={{
              rulebook: (
                <Link href="/rulebook" className="text-amber-200 hover:text-amber-100">
                  <T k="rulebook" />
                </Link>
              ),
            }}
          />
        </p>
        <p>
          <T
            k="A reader whose browser asks for French reads the rulebook in Wizards of the Coast’s official French translation, the {title}, under the same license."
            slots={{ title: <span lang="fr">Document de Référence du Système 5.1</span> }}
          />{" "}
          <span lang="fr">
            Ce travail comprend la documentation tirée du Document de Référence du Système 5.1 (« SRD 5.1 »)
            par Wizards of the Coast LLC et disponible à l&rsquo;adresse
            https://dnd.wizards.com/fr/resources/systems-reference-document. Le SRD 5.1 est distribué en vertu
            de la licence Creative Commons Attribution 4.0 International disponible à l&rsquo;adresse
            https://creativecommons.org/licenses/by/4.0/legalcode.fr.
          </span>
        </p>
        <p>
          <T
            k="A reader whose interface is in Spanish reads it in Wizards of the Coast’s official Spanish translation, the {title}, under the same license."
            slots={{ title: <span lang="es">Documento de referencia del sistema 5.1</span> }}
          />{" "}
          <span lang="es">
            Esta obra incluye materiales extraídos del Documento de referencia del sistema 5.1 (“SRD 5.1”)
            de Wizards of the Coast LLC, que está disponible en
            https://dnd.wizards.com/es/resources/systems-reference-document. El SRD 5.1 tiene la licencia
            Creative Commons Atribución/Reconocimiento 4.0 Licencia Pública Internacional, que está
            disponible en https://creativecommons.org/licenses/by/4.0/legalcode.es.
          </span>
        </p>
        <p>
          <T
            k="A reader whose interface is in German reads it in Wizards of the Coast’s official German translation, the {title}, under the same license."
            slots={{ title: <span lang="de">Systemreferenzdokument 5.1</span> }}
          />{" "}
          <span lang="de">
            Dieses Werk enthält Material aus dem Systemreferenzdokument 5.1 („SRD 5.1”) von Wizards of the
            Coast LLC, das unter https://dnd.wizards.com/de/resources/systems-reference-document verfügbar
            ist. Das SRD 5.1 ist lizenziert gemäß der Lizenz Creative Commons Namensnennung 4.0
            International, die unter https://creativecommons.org/licenses/by/4.0/legalcode.de verfügbar ist.
          </span>
        </p>
        <p>
          <T k="A reader whose interface is in Simplified Chinese reads it in an unofficial Chinese translation of the English book, contributed by a player and mostly machine-made (Wizards of the Coast publishes no Chinese SRD 5.1), under the same license." />
        </p>
        <p lang="tr">
          Türkçe kural metinleri, Wizards of the Coast LLC tarafından hazırlanan Sistem Başvuru Belgesi
          5.1’in Türkçe çevirisini içerir. Çeviri, kaynak metinle aynı Creative Commons Atıf 4.0 Uluslararası
          Lisansı kapsamında sunulur.
        </p>
        <p lang="ru">
          Русские тексты правил содержат перевод Документа системных правил 5.1 (SRD 5.1) от Wizards of the
          Coast LLC. Перевод распространяется на тех же условиях, что и исходный текст: по лицензии Creative
          Commons «Атрибуция» 4.0 Международная.
        </p>
        <p>
          <T
            k="Expanded character options, spells, items, and monsters are imported from the {open5e} dataset (open5e.com), which aggregates open-licensed tabletop content. Each source document and its license is listed below."
            slots={{ open5e: <span className="text-stone-100">Open5e</span> }}
          />
        </p>
        {!installed ? (
          <p className="reveal rounded border border-stone-700 bg-stone-900 p-3 text-stone-400">
            <T
              k="The Open5e content pack is not installed on this server. Run {command} to download it; until then the app uses only the bundled SRD 5.1 data."
              slots={{ command: <span className="font-code">node scripts/import-open5e.mjs</span> }}
            />
          </p>
        ) : null}
        {stale ? (
          <p className="reveal rounded border border-stone-700 bg-stone-900 p-3 text-stone-400">
            <T
              k="This server’s content pack was built by an older release. Run {command} to replace it with the one this release plays."
              slots={{ command: <span className="font-code">npm run setup</span> }}
            />
          </p>
        ) : null}
      </PageSection>

      {documents.length ? (
        <PageSection heading={<T k="Imported source documents" />}>
          <ul className="mt-4 space-y-3">
            {documents.map((document) => (
              <li
                key={document.slug}
                className="rounded-lg border border-stone-800 bg-stone-900/60 p-4"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-stone-100">{document.title}</span>
                  <span className="text-xs text-amber-200">{document.license}</span>
                </div>
                {document.author ? (
                  <p className="reveal mt-1 text-xs text-stone-400">
                    <T k="by {author}" vars={{ author: document.author }} />
                  </p>
                ) : null}
                {document.url ? (
                  <a
                    href={document.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-block break-all text-xs text-stone-500 hover:text-stone-300"
                  >
                    {document.url}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        </PageSection>
      ) : null}

      {worldPacks.length ? (
        <PageSection heading={<T k="Campaign plugins" />}>
          <p className="text-sm leading-6 text-stone-400">
            <T k="World packs rename existing SRD races, classes, spells, items and monsters to fit a setting. No rule and no stat block is changed." />
          </p>
          <p className="text-sm leading-6 text-stone-400">
            <T
              k="Community campaign packs were installed on this server by its operator. They are {notShipped}, are not covered by its MIT license, and are the work of their own authors. Where a pack references an existing setting it is an unofficial fan work with no affiliation with or endorsement from that setting's rights holders. Each pack names its own attribution wherever it appears in the app."
              slots={{ notShipped: NOT_SHIPPED }}
            />
          </p>
        </PageSection>
      ) : null}

      {ambience.length ? (
        <PageSection heading={<T k="Sound library" />}>
          <p className="text-sm leading-6 text-stone-400">
            <T
              k="Each ambience and music file on this server is credited below as it arrived: made here with a music model, carried in the release's sound pack, supplied by the operator, or fetched from a public archive. Archive files are {notShipped} and are credited as their archive recorded them."
              slots={{ notShipped: NOT_SHIPPED }}
            />
          </p>
          <ul className="mt-4 space-y-2">
            {ambience.map((track) => (
              <li
                key={track.file}
                className="rounded-lg border border-stone-800 bg-stone-900/60 p-3 text-sm"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-stone-100">
                    {cueById(track.cueId)?.label ?? track.cueId}
                    <span className="ml-2 text-xs text-stone-500">{track.title}</span>
                  </span>
                  <span className="text-xs text-amber-200">{track.license}</span>
                </div>
                <p className="mt-1 text-xs text-stone-400">
                  <T k="by {author}" vars={{ author: track.author }} />
                </p>
                {track.source ? (
                  <a
                    href={track.source}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-block break-all text-xs text-stone-500 hover:text-stone-300"
                  >
                    {track.source}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        </PageSection>
      ) : null}

      {addons.length ? (
        <PageSection heading={<T k="Addons" />}>
          <p className="text-sm leading-6 text-stone-400">
            <T
              k="Addons switched on here add to what this server does. Each is its creator's own project, kept in their own repository: {notShipped} and not covered by its MIT license."
              slots={{ notShipped: NOT_SHIPPED }}
            />
          </p>
          <ul className="mt-4 space-y-2">
            {addons.map((addon) => (
              <li key={addon.id} className="rounded-lg border border-stone-800 bg-stone-900/60 p-3 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-stone-100">
                    {addon.name}
                    <span className="ml-2 text-xs text-stone-500">v{addon.version}</span>
                  </span>
                  <span className="text-xs text-amber-200">{addon.license}</span>
                </div>
                <p className="mt-1 text-xs text-stone-400">
                  <T
                    k="by {author}"
                    slots={{
                      author: addon.profile ? (
                        <a href={addon.profile} target="_blank" rel="noreferrer" className="text-stone-300 hover:text-amber-200">
                          {addon.author}
                        </a>
                      ) : (
                        addon.author
                      ),
                    }}
                  />
                </p>
                {addon.description ? <p className="mt-1 text-xs text-stone-500">{addon.description}</p> : null}
                {[addon.url, ...addon.also.map((repo) => `https://github.com/${repo}`)].filter(Boolean).map((url) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 mr-3 inline-block break-all text-xs text-stone-500 hover:text-stone-300"
                  >
                    {url}
                  </a>
                ))}
              </li>
            ))}
          </ul>
        </PageSection>
      ) : null}

      <PageSection heading={<T k="WorldForge" />}>
        <p className="text-sm leading-6 text-stone-400">
          <T k="The workshop's WorldForge tool is ported from WorldForge, the world-building app by Albert Ng (Smoebo). That code is under the MIT license, the same terms as the rest of Open Game Master:" />
        </p>
        <div className="mt-4 rounded-lg border border-stone-800 bg-stone-900/60 p-4 text-xs leading-5 text-stone-400">
          <p>{WORLDFORGE_COPYRIGHT}</p>
        </div>
      </PageSection>

      <p className="px-1 text-xs text-stone-500">
        <T k="Open Game Master itself is MIT licensed. Homebrew content belongs to the user who created it, and installed campaign plugins belong to their authors." />
      </p>
    </PageShell>
  );
}
