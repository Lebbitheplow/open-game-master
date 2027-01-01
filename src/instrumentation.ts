// Next's startup hook: the one code path a standalone server is guaranteed
// to run exactly once, which makes it the home for the background job loop.
// Guarded to the node runtime because register() is also evaluated for the
// edge bundle, where there is no database and no interval to own. Every
// node-only import stays inside that guard, so the edge bundle never traces it.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // First, so the admin's Server log holds every line after it
    // (src/lib/server-log.ts). The console still prints all of them.
    const { installServerLog } = await import("@/lib/server-log");
    installServerLog();

    // The catalogs, for whatever the server says in French, Spanish or German
    // outside a page or a route that imports them (src/lib/i18n/translate.ts).
    await import("@/lib/i18n/fr-catalog");
    await import("@/lib/i18n/es-catalog");
    await import("@/lib/i18n/de-catalog");
    await import("@/lib/i18n/zh-catalog");
    await import("@/lib/i18n/tr-catalog");
    await import("@/lib/i18n/ru-catalog");
    await import("@/lib/i18n/line-readers-install");

    // What a world move or import cut short by a restart left on the disk
    // (src/lib/ops/world-archive.ts). A swap it cut short is taken back, and
    // that before the job runner or anything else opens the database: opened
    // over the gap, it would start a new, empty world there.
    if (process.env.NEXT_PHASE !== "phase-production-build") {
      try {
        const { isDeviceWorld } = await import("@/lib/server-env");
        if (isDeviceWorld()) {
          const { clearTransferLeftovers, undoUnfinishedSwap } = await import("@/lib/ops/world-archive");
          await undoUnfinishedSwap();
          await clearTransferLeftovers();
        }
      } catch (error) {
        console.error("[world-archive] could not clear an unfinished transfer", error);
      }
    }

    const { startJobRunner } = await import("@/lib/jobs");
    startJobRunner();

    // Runs before the first request, so no search ever compares vectors from
    // two embedding models (src/lib/dm/embedding-reindex.ts). The re-embed
    // itself is left running in the background. A failure here must not stop
    // the server: the worst case is the keyword fallback search already has.
    if (process.env.NEXT_PHASE !== "phase-production-build") {
      // A route's JSON is gzipped like everything else Next serves
      // (src/lib/json-compression.ts), from the first request.
      try {
        const { installJsonCompression } = await import("@/lib/json-compression");
        installJsonCompression();
      } catch (error) {
        console.error("[compression] API answers will go out uncompressed", error);
      }

      // Whether the pages are cross-origin isolated for an addon's threads
      // (src/lib/page-isolation.ts), before the first page is served.
      try {
        const { refreshPageIsolation } = await import("@/lib/addons/store");
        refreshPageIsolation();
      } catch (error) {
        console.error("[addons] could not read whether the pages are isolated", error);
      }

      // The classes made in the workshop, registered with the engines before
      // the first request reads a sheet that holds one (src/lib/db/homebrew.ts).
      try {
        const { syncWorkshopClasses } = await import("@/lib/db/homebrew");
        syncWorkshopClasses();
      } catch (error) {
        console.error("[workshop] could not register the workshop's classes", error);
      }

      // The content pack's own classes and feats, registered with the
      // engines as it opens (src/lib/content/db.ts), before the first
      // request reads a sheet that holds one: a Mechanist read before any
      // request opened the pack had no class features.
      try {
        const { getContentDb } = await import("@/lib/content/db");
        getContentDb();
      } catch (error) {
        console.error("[content] could not open the content pack", error);
      }

      // The text or picture server may have been changed in the environment
      // while the server was down: the campaigns that were on the old one
      // come along (src/lib/server-backend-follow.ts).
      try {
        const { followServerBackends } = await import("@/lib/server-backend-follow");
        followServerBackends();
      } catch (error) {
        console.error("[settings] could not move the campaigns to the server's new backend", error);
      }

      // What the last process held in memory and a restart took from the
      // DM, put right from the database before the first request
      // (src/lib/dm/restart-recovery.ts). A failure must not stop the server.
      try {
        const { recoverDmAfterRestart } = await import("@/lib/dm/restart-recovery");
        recoverDmAfterRestart();
      } catch (error) {
        console.error("[dm] could not recover what the restart interrupted", error);
      }

      // Session recaps go to a campaign's Discord channel when they are
      // written, and a post Discord asked to wait for is tried again
      // (src/lib/discord/recap-post.ts). A failure must not stop the server.
      try {
        const { ensureDiscordRecapPosts } = await import("@/lib/discord/recap-post");
        ensureDiscordRecapPosts();
      } catch (error) {
        console.error("[discord] could not listen for session recaps", error);
      }

      // Tables waiting for everyone lost their timers with the process
      // (src/lib/dm/table-wait.ts). The loop is loaded first so a deadline
      // that passed while the server was down can wake the DM.
      try {
        await import("@/lib/dm/loop");
        const { rearmTableWaits } = await import("@/lib/dm/table-wait");
        rearmTableWaits();
      } catch (error) {
        console.error("[dm] could not re-arm the tables waiting for everyone", error);
      }

      // A message told is translated for the players who read another
      // language (src/lib/dm/story-translation.ts), also at a table whose
      // screens stayed open over the restart and ask for no page.
      try {
        await import("@/lib/dm/story-translation");
      } catch (error) {
        console.error("[translation] the story will not be translated", error);
      }

      // Agent run folders an earlier server left in the temp folder, with
      // their links to the admin's Codex sign-in (src/lib/harness/run-dir.ts).
      // A failure must not stop the server.
      try {
        const { sweepStaleRunDirs } = await import("@/lib/harness/run-dir");
        sweepStaleRunDirs();
      } catch (error) {
        console.error("[harness] could not sweep old run folders", error);
      }

      // Player decision webhooks, when the operator allowed receiver origins
      // in the environment or Admin > Player agents (src/lib/agents/webhooks.ts;
      // an admin's first address also starts it later, without a restart).
      // A failure must not stop the server.
      try {
        const { startPlayerWebhookRunner } = await import("@/lib/agents/webhooks");
        startPlayerWebhookRunner();
      } catch (error) {
        console.error("[player-webhooks] could not start", error);
      }

      // A server nobody has signed up to yet prints the one-time code that
      // claims its admin account (src/lib/setup-code.ts). The operator
      // reads it in the log; a stranger who found the port first cannot.
      try {
        const { announceSetupCode } = await import("@/lib/setup-code");
        announceSetupCode();
      } catch (error) {
        console.error("[setup] could not check for a first account", error);
      }

      try {
        const { applyServerLanguage, embedMissingVectors, reconcileEmbeddingModel } = await import(
          "@/lib/dm/embedding-reindex"
        );
        // The server's language picks the model before the stored vectors
        // are checked against it.
        const { getGlobalConfig } = await import("@/lib/db/app-settings");
        applyServerLanguage(getGlobalConfig().serverLanguage, { boot: true });
        reconcileEmbeddingModel();
        void embedMissingVectors().catch((error) => {
          console.error("[embeddings] catch-up failed", error);
        });
      } catch (error) {
        console.error("[embeddings] could not check the stored vectors against the model", error);
      }

      // Rules PDFs read by the old first-page-only reader get their whole
      // book, once (src/lib/dm/lore-attachments.ts).
      void import("@/lib/dm/lore-attachments")
        .then(({ rereadRulesAttachments }) => rereadRulesAttachments())
        .catch((error) => console.error("[lore] rules PDF re-read failed", error));

      // A library that came from an older release's sound pack gets the
      // sounds added since (src/lib/ambience/top-up.ts). Left running: a
      // server with no way out to the internet starts all the same.
      void Promise.all([import("@/lib/ambience/top-up"), import("../package.json")])
        .then(([{ topUpAmbience }, { default: { version } }]) => topUpAmbience(version))
        .catch((error) => console.error("[ambience] the new sounds could not be fetched; the next start tries again", error));
    }
  }
}
