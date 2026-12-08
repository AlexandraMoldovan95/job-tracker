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

test("structured resumes: the database allows half again what the page saves (Postgres prints JSON with spaces)", () => {
  const cvSql = fs.readFileSync(path.join(__dirname, "..", "supabase", "cv_structured.sql"), "utf8");
  const m = cvSql.match(/char_length\(continut_json::text\) <= (\d+)/);
  assert.ok(m, "cv_structured.sql caps continut_json");
  assert.equal(Number(m[1]), L.MAX_LEN.cvContent * 1.5, `the SQL allows ${m[1]}, the page ${L.MAX_LEN.cvContent}`);
  assert.match(cvSql, /jsonb_typeof\(continut_json\) = 'object'/);
  // the live table's old text column "continut" is only read, never changed or retyped here
  assert.doesNotMatch(cvSql, /alter table[^;]*\bcontinut\b(?!_json)/i);
  assert.match(cvSql, /add column if not exists continut_json jsonb/);
  // the photo and every field fit inside what the page saves
  assert.ok(L.MAX_LEN.cvPhoto < L.MAX_LEN.cvContent);
  // the worst case of JSON spacing: a resume of only empty entries (many keys, short values) printed the
  // way Postgres prints it is still under the database's limit when the page's size check lets it through
  const cv = L.normalizeCv({ sections: Array.from({ length: L.CV_MAX.sections }, () => ({ type: "entries",
    items: Array.from({ length: L.CV_MAX.entries }, () => ({})) })) });
  const pgText = JSON.stringify(cv).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/,\{/g, ", {");
  const ratio = pgText.length / L.cvContentSize(cv);
  assert.ok(L.MAX_LEN.cvContent * ratio < Number(m[1]), `spacing adds ${Math.round((ratio - 1) * 100)}%`);
});

test("interviews: the page's limits, the row limit and the statuses are the database's (interviews.sql)", () => {
  const ivSql = fs.readFileSync(path.join(__dirname, "..", "supabase", "interviews.sql"), "utf8");
  const found = {};
  for (const m of ivSql.matchAll(/char_length\((\w+)\) <= (\d+)/g)) found[m[1]] = Number(m[2]);
  assert.deepEqual(found, { test_detalii: L.MAX_LEN.testDetails, pasi_urmatori: L.MAX_LEN.nextSteps, notite: L.MAX_LEN.notes });
  const trig = ivSql.match(/before insert on public\.interviuri\s+for each row execute function public\.enforce_row_limit\('(\d+)'\)/);
  assert.equal(Number(trig && trig[1]), L.MAX_ROWS.interviews);
  // the database's list of statuses is the page's, in the same order
  const st = ivSql.match(/check \(status in \(([^)]+)\)\)/);
  assert.deepEqual(st[1].split(",").map(s => s.trim().replace(/'/g, "")), L.STATUS_ORDER);
  // the interview types and formats the page offers are the ones the database accepts
  const tip = ivSql.match(/tip in \(([^)]+)\)/)[1].replace(/'/g, "").split(",");
  assert.deepEqual(tip, L.INTERVIEW_TYPES.map(t => t.key));
  const fmt = ivSql.match(/format in \(([^)]+)\)/)[1].replace(/'/g, "").split(",");
  assert.deepEqual(fmt, L.INTERVIEW_FORMATS.map(f => f.key));
  // an interview can only point to one of your own applications, on insert and on update
  assert.equal((ivSql.match(/a\.id = interviuri\.aplicare_id and a\.user_id = auth\.uid\(\)/g) || []).length, 2);
  assert.match(ivSql, /aplicare_id uuid not null references public\.aplicari\(id\) on delete cascade/);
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
