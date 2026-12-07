// The size limits: the page (MAX_LEN, MAX_SALARY in logic.js) and the database
// (supabase/text_limits.sql) must agree, or a person typing a long note would get a database error.
// The same for the number of rows per account (MAX_ROWS, supabase/row_limits.sql).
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
  assert.match(L.friendlySaveError({ code: "P0001", message: "row limit: at most 200 rows in companii per account" }), /most entries it can keep/);
  // another P0001 (a plain "raise exception" elsewhere) is not taken for the row limit
  assert.equal(L.friendlySaveError({ code: "P0001", message: "something else" }), "Error: something else");
  assert.equal(L.friendlySaveError({ code: "42501", message: "permission denied" }), "Error: permission denied");
  assert.equal(L.friendlySaveError(null), "Error: could not save.");
});

// ---------- the number of rows per account (supabase/row_limits.sql) ----------

const rowSql = fs.readFileSync(path.join(__dirname, "..", "supabase", "row_limits.sql"), "utf8");

test("the page's row limits are the database's, table by table", () => {
  // every "before insert on public.<table> ... enforce_row_limit('N')" in the file
  const triggers = {};
  for (const m of rowSql.matchAll(/before insert on public\.(\w+)\s+for each row execute function public\.enforce_row_limit\('(\d+)'\)/g)) {
    triggers[m[1]] = Number(m[2]);
  }
  assert.deepEqual(triggers, {
    companii: L.MAX_ROWS.companies, aplicari: L.MAX_ROWS.applications, cv_versiuni: L.MAX_ROWS.cvVersions,
  });
  // the closing query's "limita" column uses the same numbers
  for (const [table, max] of Object.entries(triggers)) {
    assert.match(rowSql, new RegExp(`'${table}',? (as tabel, )?${max}\\b`), `${table}: the closing query should show ${max}`);
  }
  // the message the page recognises is the one the database raises
  assert.match(rowSql, /errcode = 'P0001'/);
  assert.match(rowSql, /raise exception 'row limit:/);
  // the check file expects the same limits
  const checkSql = fs.readFileSync(path.join(__dirname, "..", "supabase", "row_limits_check.sql"), "utf8");
  for (const [table, max] of Object.entries(triggers)) {
    assert.match(checkSql, new RegExp(`'${table}', ${max}, had, added`), `row_limits_check.sql: ${table} should expect ${max}`);
    assert.match(checkSql, new RegExp(`greatest\\(${max} - had, 0\\)`), `row_limits_check.sql: ${table} should count up to ${max}`);
  }
});

test("Add is refused exactly at the limit, with the number in the sentence", () => {
  assert.equal(L.rowLimitMessage("companies", 199), null);
  assert.match(L.rowLimitMessage("companies", 200), /limit of 200 companies/);
  assert.equal(L.rowLimitMessage("applications", 999), null);
  assert.match(L.rowLimitMessage("applications", 1000), /limit of 1,000 applications/);
  assert.match(L.rowLimitMessage("cvVersions", 25), /limit of 20 resume versions/);   // already over: still refused
});
