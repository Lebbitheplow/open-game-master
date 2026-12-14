// Test-only reader for the public content fixture. Uses the same installed
// SQLite binding as the app and never opens a campaign database for writing.
import Database from "better-sqlite3-multiple-ciphers";

export function queryContentRows(sql, ...params) {
  if (!process.env.CONTENT_DB_PATH) throw new Error("CONTENT_DB_PATH is required for the public fixture");
  const db = new Database(process.env.CONTENT_DB_PATH, { readonly: true, fileMustExist: true });
  try {
    return db.prepare(sql).all(...params);
  } finally {
    db.close();
  }
}
