// The size limits: the page (MAX_LEN, MAX_SALARY in logic.js) and the database
// (supabase/text_limits.sql) must agree, or a person typing a long note would get a database error.
// Run:  node --test "tests/*.test.js"
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const L = require("../logic.js");

const sql = fs.readFileSync(path.join(__dirname, "..", "supabase", "text_limits.sql"), "utf8");
// every "char_length(column) <= N" in the file, as column → limits found
const limits = {};
for (const m of sql.matchAll(/char_length\((\w+)\) <= (\d+)/g)) (limits[m[1]] ||= new Set()).add(Number(m[2]));

test("the page's limits are the database's limits, column by column", () => {
  const expected = {
    nume: L.MAX_LEN.companyName, website: L.MAX_LEN.website, notite: L.MAX_LEN.notes,
    post: L.MAX_LEN.position, nume_versiune: L.MAX_LEN.versionName,
  };
  for (const f of L.CV_FIELDS) expected[f.key] = L.MAX_LEN.cvSection;
  for (const [col, max] of Object.entries(expected)) {
    assert.deepEqual([...(limits[col] || [])], [max], `${col}: the SQL has ${[...(limits[col] || [])]}, the page ${max}`);
  }
  assert.match(sql, new RegExp(`salariu_estimat >= 0 and salariu_estimat <= ${L.MAX_SALARY}\\b`));
  // every limit in the SQL is one the page knows about (nothing capped in one place only)
  assert.deepEqual(Object.keys(limits).sort(), Object.keys(expected).sort());
});

test("a save the database refuses for a limit gets a plain sentence; other errors keep their message", () => {
  assert.match(L.friendlySaveError({ code: "23514", message: 'new row violates check constraint "companii_notite_len"' }), /longer than allowed/);
  assert.equal(L.friendlySaveError({ code: "42501", message: "permission denied" }), "Error: permission denied");
  assert.equal(L.friendlySaveError(null), "Error: could not save.");
});
