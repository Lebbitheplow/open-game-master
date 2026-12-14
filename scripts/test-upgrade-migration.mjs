// Cross-version rehearsal: every database and key is synthetic and disposable.
import { runMigrationRegression } from "./lib/upgrade-migration-run.mjs";

await runMigrationRegression();
