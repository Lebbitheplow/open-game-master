// Synthetic payloads deliberately include Unicode and opaque nested JSON.
const stamp = "2026-01-02T03:04:05.000Z";
export const quote = (name) => `"${name.replaceAll('"', '""')}"`;

// Non-ASCII BMP characters distinguish the SQL character limit from a byte limit.
export const appearanceFixtures = [
  { id: "appearance-valid", appearance: "  Серебряные волосы, плащ 雪  ", expected: "Серебряные волосы, плащ 雪" },
  { id: "appearance-long", appearance: `   ${"Ж雪".repeat(260)}   `, expected: "Ж雪".repeat(250) },
  { id: "appearance-exact", appearance: `  ${"雪".repeat(500)}  `, expected: "雪".repeat(500) },
  { id: "appearance-absent-field", expected: "" },
  { id: "appearance-null", appearance: null, expected: "" },
  { id: "appearance-empty", appearance: "", expected: "" },
  { id: "appearance-spaces", appearance: "     ", expected: "" },
  { id: "appearance-invalid-json", invalidJson: true, expected: "" },
  { id: "appearance-missing-library", missingLibrary: true, expected: "" },
  { id: "appearance-no-library", noLibrary: true, expected: "" },
];

export function insert(db, table, row) {
  const keys = Object.keys(row);
  db.prepare(`INSERT INTO ${quote(table)} (${keys.map(quote).join(",")}) VALUES (${keys.map(() => "?").join(",")})`)
    .run(...Object.values(row));
}

export function seedWorld(db, withCarry) {
  insert(db, "users", { id: "user", username: "synthetic-player", password_hash: "synthetic-not-a-credential", created_at: stamp });
  insert(db, "campaigns", {
    id: "campaign", title: "Синтетический мир — migration", description: "Fixture 🐉 only",
    invite_code: "synthetic-invite", owner_user_id: "user", status: "active",
    settings_json: JSON.stringify({ fixture: { nested: ["雪", 7, false] } }),
    party_json: JSON.stringify({ formation: ["hero"], fixtureOpaque: { preserved: true } }),
    created_at: stamp, updated_at: stamp,
  });
  insert(db, "campaign_members", { campaign_id: "campaign", user_id: "user", role: "owner", use_real_dice: 1, hold_rolls: 1, joined_at: stamp });
  for (const scope of ["story", "rules", "sheet"]) insert(db, "campaign_asks", {
    id: `legacy-ask-${scope}`, campaign_id: "campaign", user_id: "user", scope,
    question: `Старый вопрос ${scope} 雪`, answer: `Preserve exact answer ${scope} 🐉`,
    citations_json: JSON.stringify([{ fixture: [scope, "雪", 7] }]),
    visibility: scope === "story" ? "table" : "private", created_at: stamp,
  });
  insert(db, "character_sheets", {
    id: "hero", campaign_id: "campaign", user_id: "user", name: "Искра 雪", race: "human", class: "fighter", level: 2,
    abilities_json: JSON.stringify({ str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 8 }),
    max_hp: 20, current_hp: 13, temp_hp: 3, ac: 16, gold: 37,
    hit_dice_json: JSON.stringify({ total: 2, used: 1, die: "d10" }),
    proficiencies_json: JSON.stringify({ saves: ["str", "con"], skills: ["athletics"], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple", "martial"], tools: [], languages: ["Common"] }),
    equipment_json: JSON.stringify([{ name: "Fixture token 雪", quantity: 2, fixture: { opaque: true } }]),
    features_json: JSON.stringify([{ name: "Second Wind", description: "Synthetic existing class feature" }]),
    resources_json: JSON.stringify({ second_wind: { max: 1, used: 1 }, action_surge: { max: 1, used: 1 } }),
    notes: "Synthetic notes stay byte-for-byte; no actual player data.", created_at: stamp, updated_at: stamp,
  });
  const hero = db.prepare("SELECT * FROM character_sheets WHERE id = 'hero'").get();
  for (const fixture of appearanceFixtures) {
    const owner = `owner-${fixture.id}`;
    const libraryId = fixture.noLibrary ? null : `library-${fixture.id}`;
    insert(db, "users", { id: owner, username: owner, password_hash: "synthetic-not-a-credential", created_at: stamp });
    if (!fixture.noLibrary && !fixture.missingLibrary) {
      insert(db, "library_characters", {
        id: libraryId, user_id: "user", name: fixture.id, race: "human", class: "fighter", level: 2,
        // Existing features avoid unrelated historical library-feature repairs.
        sheet_json: fixture.invalidJson ? "{invalid" : JSON.stringify({
          features: [], fixture: { opaque: ["雪", 7, false] },
          ...("appearance" in fixture ? { appearance: fixture.appearance } : {}),
        }),
        created_at: stamp, updated_at: stamp,
      });
    }
    // Different library/sheet owners catch an accidental transfer of ownership.
    insert(db, "character_sheets", {
      ...hero, id: fixture.id, user_id: owner, library_character_id: libraryId,
      name: `Synthetic ${fixture.id}`, notes: `Preserve old fields for ${fixture.id} 雪`,
    });
  }
  insert(db, "encounters", { id: "fight", campaign_id: "campaign", order_json: '["hero","enemy"]', created_at: stamp, updated_at: stamp });
  insert(db, "encounter_enemies", {
    id: "enemy", encounter_id: "fight", campaign_id: "campaign", slug: "synthetic-guard", display_name: "Страж",
    max_hp: 12, current_hp: 7, ac: 13, stat_json: '{"fixture":{"opaque":[1,"雪"]}}', created_at: stamp, updated_at: stamp,
  });
  // Retired solo objects must survive an upgrade with their original payloads.
  insert(db, "chats", { id: "solo", title: "Retired synthetic chat", settings_json: '{"legacy":true}', created_at: stamp, updated_at: stamp });
  insert(db, "messages", { id: "solo-message", chat_id: "solo", role: "user", content: "Старое сообщение 雪", created_at: stamp });
  insert(db, "characters", { id: "solo-character", chat_id: "solo", name: "Old fixture", details: "Legacy payload", inventory: "coin", skills: "lore", spells: "light", created_at: stamp, updated_at: stamp });
  insert(db, "app_settings", { key: "synthetic_payload", value_json: '{"kept":["雪",3,null]}', updated_at: stamp });

  const conversation = JSON.stringify([
    { role: "user", content: "Synthetic pending turn" },
    { role: "tool", tool_call_id: "held-answered-call", content: '{"ok":true}' },
    { role: "tool", tool_call_id: "held-refused-call", content: '{"error":"fixture refused","refused":"rules"}' },
    { role: "tool", tool_call_id: "reused-call", content: '{"ok":"historic ambiguity"}' },
  ]);
  for (const [id, status, rolls] of [
    ["open", "awaiting_rolls", ["roll-answered"]],
    ["failed", "failed", ["roll-failed-answered"]],
    ["done", "done", ["roll-done-answered"]],
  ]) {
    insert(db, "dm_turns", { id, campaign_id: "campaign", status, conversation_json: conversation, roll_ids_json: JSON.stringify(rolls), created_at: stamp, updated_at: stamp });
  }
  const cards = [
    ["plain-answered", "open", "roll-answered"],
    ["plain-new-b", "open", "roll-new-b"],
    ["plain-new-a", "open", "roll-new-a"],
    ["failed-answered", "failed", "roll-failed-answered"],
    ["failed-new", "failed", "roll-failed-new"],
    ["done-answered", "done", "roll-done-answered"],
    ["done-new", "done", "roll-done-new"],
    ["still-pending", "open", null],
  ];
  if (withCarry) cards.push(
    ["held-answered", "open", "roll-held", "held-answered-call"],
    ["held-unanswered", "open", "roll-held-unanswered", "held-unanswered-call"],
    ["held-refused", "open", null, "held-refused-call", "fallback"],
    ["held-reused-first", "open", "roll-reused-first", "reused-call"],
    ["held-reused-second", "open", "roll-reused-second", "reused-call"],
  );
  for (const [id, turnId, rollId, heldCallId, status] of cards) {
    if (rollId) insert(db, "rolls", {
      id: rollId, campaign_id: "campaign", character_id: "hero", requested_by: "dm", roll_kind: "check",
      detail: `Legacy sentence ${id} 雪`, expression: "1d20+2", total: 17, breakdown_json: '{"dice":[15],"modifier":2}', created_at: stamp,
    });
    insert(db, "pending_rolls", {
      id, campaign_id: "campaign", turn_id: turnId, tool_call_id: heldCallId ?? `call-${id}`, user_id: "user", character_id: "hero",
      kind: "check", detail: `Legacy pending ${id}`, expression: "1d20+2", status: status ?? (rollId ? "submitted" : "pending"), roll_id: rollId,
      ...(withCarry ? { carry_json: heldCallId ? JSON.stringify({ call: { id: heldCallId, function: { name: "fixture", arguments: "{}" } }, answer: { fixture: id } }) : null } : {}),
      // Equal timestamps intentionally exercise the rowid tie-breaker.
      created_at: stamp,
    });
  }
}

export function snapshot(db) {
  const schema = db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all();
  const tables = {};
  for (const object of schema.filter((entry) => entry.type === "table")) {
    tables[object.name] = {
      columns: db.prepare(`PRAGMA table_info(${quote(object.name)})`).all(),
      rows: db.prepare(`SELECT * FROM ${quote(object.name)} ORDER BY rowid`).all(),
    };
  }
  return { schema, tables, revision: db.pragma("user_version")[0].user_version };
}
