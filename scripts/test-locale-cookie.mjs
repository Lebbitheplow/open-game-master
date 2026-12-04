import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
const { resolveLocale, resolveRequestLocale } = await import("../src/lib/i18n/locale.ts");

for (const cookieHeader of [null, "", "other=fr", "odm_locale", "odm_locale=", "odm_locale=unknown", "odm_locale=%", "odm_locale=%E0%A4%A", "odm_locale=fr=extra", 'odm_locale="fr"']) {
  assert.equal(resolveLocale({ cookieHeader }), "en", `default for ${cookieHeader}`);
  assert.equal(resolveLocale({ cookieHeader, serverLocale: "es", acceptLanguage: "fr" }), "es", `server fallback for ${cookieHeader}`);
  assert.equal(resolveLocale({ cookieHeader, acceptLanguage: "fr" }), "fr", `browser fallback for ${cookieHeader}`);
}
assert.equal(resolveLocale({ cookieHeader: "other=%;  odm_locale = %66%72 ; foo=bar" }), "fr");
assert.equal(resolveLocale({ savedLocale: "es", cookieHeader: "odm_locale=%" }), "es");
assert.equal(resolveRequestLocale(new Request("http://localhost", { headers: { cookie: "odm_locale=%FF" } })), "en");
console.log("locale-cookie: tests passed");
