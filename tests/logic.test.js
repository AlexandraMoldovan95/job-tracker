// Tests for logic.js: escaping user text, the auth error messages, the Dashboard numbers
// and the resumes (structure, old resumes, the two formats, links, photo, the HTML file). No browser, no Supabase.
// Run:  node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../logic.js");

const app = (status, company) => ({ status, companii: company ? { nume: company } : null });

// ---------- user text never runs as markup ----------

test("escapeHtml turns markup characters into plain text", () => {
  assert.equal(L.escapeHtml(`<img src=x onerror="alert('x')">`),
    "&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;");
  assert.equal(L.escapeHtml("Tom & Jerry"), "Tom &amp; Jerry");
});

test("escapeHtml copes with empty and non-text values", () => {
  assert.equal(L.escapeHtml(null), "");
  assert.equal(L.escapeHtml(undefined), "");
  assert.equal(L.escapeHtml(4200), "4200");
});

// ---------- auth messages ----------

test("registering with an email that already has an account doesn't confirm it", () => {
  const msg = L.friendlyAuthError("User already registered", "register");
  assert.doesNotMatch(msg, /already/i);
  assert.match(msg, /try logging in instead/);
});

test("wrong login and a short password get plain messages", () => {
  assert.equal(L.friendlyAuthError("Invalid login credentials", "login"), "Incorrect email or password.");
  assert.equal(L.friendlyAuthError("Password should be at least 6 characters.", "register"),
    "Password must be at least 6 characters.");
});

test("an unknown error is passed through, and an empty one gets a fallback", () => {
  assert.equal(L.friendlyAuthError("Email rate limit exceeded", "register"), "Email rate limit exceeded");
  assert.equal(L.friendlyAuthError("", "login"), "Something went wrong.");
});

// ---------- Dashboard ----------

test("no applications yet: 0% response rate, not an error", () => {
  const s = L.dashboardStats([], []);
  assert.equal(s.total, 0);
  assert.equal(s.responseRate, 0);
  assert.equal(s.offers, 0);
  assert.equal(s.maxStatusCount, 1);       // bars stay at 0 width instead of dividing by 0
  assert.deepEqual(s.topCompanies, []);
});

test("response rate counts interview, offer and rejection, and is rounded", () => {
  // 1 interview + 1 rejection out of 3 = 66.7% -> 67
  const s = L.dashboardStats([app("interviu"), app("respins"), app("aplicat")], [{}, {}]);
  assert.equal(s.responseRate, 67);
  assert.equal(s.companies, 2);
});

test("withdrawn, still-applied and no answer don't count as answers", () => {
  const s = L.dashboardStats([app("aplicat"), app("retras"), app("fara_raspuns")], []);
  assert.equal(s.responseRate, 0);
  assert.equal(s.statusCounts.fara_raspuns, 1);
});

// ---------- interviews ----------

const A = (id, status, company, data_aplicarii = "2026-09-01") => ({ id, status, companie_id: company, companii: { nume: company.toUpperCase() }, post: id, data_aplicarii });
const I = (id, aplicare_id, data, ora = null, nota = null) => ({ id, aplicare_id, data, ora, nota });

test("interview processes: grouped by company, in progress first, then the most recent", () => {
  const apps = [A("qa", "interviu", "nova"), A("design", "respins", "nova"), A("prod", "oferta", "light"), A("ops", "aplicat", "bright"), A("none", "aplicat", "nova")];
  const ivs = [I("1", "design", "2026-09-10"), I("2", "qa", "2026-09-20", "14:00"), I("3", "qa", "2026-09-20", "09:30"),
               I("4", "prod", "2026-10-02"), I("5", "ops", "2026-09-05")];
  const g = L.interviewProcesses(apps, ivs, "all");
  // nova and bright have a process in progress; nova's is more recent. light has only a finished one.
  assert.deepEqual(g.map(x => x.company), ["NOVA", "BRIGHT", "LIGHT"]);
  assert.deepEqual(g[0].processes.map(p => p.app.id), ["qa", "design"]);      // in progress before finished
  assert.deepEqual(g[0].processes[0].interviews.map(i => i.id), ["3", "2"]);  // same day: 09:30 before 14:00
  assert.ok(!g[0].processes.some(p => p.app.id === "none"));                   // Applied, no interview: not a process yet
});

test("interview processes: the In progress and Finished filters, and Interview status without interviews yet", () => {
  const apps = [A("qa", "interviu", "nova"), A("prod", "fara_raspuns", "light")];
  const ivs = [I("1", "prod", "2026-09-10")];
  assert.deepEqual(L.interviewProcesses(apps, ivs, "open").flatMap(g => g.processes.map(p => p.app.id)), ["qa"]);
  assert.deepEqual(L.interviewProcesses(apps, ivs, "closed").flatMap(g => g.processes.map(p => p.app.id)), ["prod"]);
  assert.deepEqual(L.interviewProcesses(apps, ivs, "open")[0].processes[0].interviews, []);
  assert.deepEqual(L.interviewProcesses([], [], "all"), []);
});

test("average rating counts only rated interviews, to one decimal", () => {
  const g = L.interviewProcesses([A("qa", "interviu", "nova")], [I("1", "qa", "2026-09-01", null, 4), I("2", "qa", "2026-09-02", null, 3),
    I("3", "qa", "2026-09-03", null, 4), I("4", "qa", "2026-09-04")], "all");
  assert.equal(g[0].processes[0].avgRating, 3.7);
  assert.equal(L.interviewProcesses([A("x", "interviu", "n")], [I("1", "x", "2026-09-01")], "all")[0].processes[0].avgRating, null);
});

test("the Dashboard's interview numbers: in progress, finished by outcome, upcoming, average", () => {
  const apps = [A("qa", "interviu", "nova"), A("prod", "oferta", "light"), A("ops", "fara_raspuns", "bright"), A("x", "aplicat", "n")];
  const ivs = [I("1", "qa", "2026-12-09", "10:00", 5), I("4", "qa", "2026-12-08"), I("2", "prod", "2026-09-01", null, 2), I("3", "ops", "2026-12-08")];
  const s = L.interviewStats(apps, ivs, "2026-12-08");
  assert.equal(s.inProgress, 1);
  assert.equal(s.finished, 2);
  assert.deepEqual(s.outcomes, { oferta: 1, respins: 0, retras: 0, fara_raspuns: 1 });
  assert.equal(s.interviews, 4);
  // today and later count as upcoming, but not in a closed process ("ops" got no answer: its round won't happen)
  assert.equal(s.upcoming, 2);
  assert.equal(s.avgRating, 3.5);
});

test("an interview's date reads like a calendar entry, with the time only when there is one", () => {
  assert.equal(L.formatInterviewWhen({ data: "2026-12-09", ora: "14:30:00" }), "Wed, Dec 9, 2026 · 14:30");
  assert.equal(L.formatInterviewWhen({ data: "2026-12-09", ora: null }), "Wed, Dec 9, 2026");
});

test("every status has a label, and the four endings are the statuses that close a process", () => {
  for (const s of L.STATUS_ORDER) assert.ok(L.STATUS_LABELS[s], s);
  assert.deepEqual(L.OUTCOMES.map(o => o.key).sort(), L.STATUS_ORDER.filter(s => !L.OPEN_STATUSES.includes(s)).sort());
  assert.equal(L.STATUS_LABELS.fara_raspuns, "No answer");
});

test("counts per status, in the dashboard's order, and the offers tile", () => {
  const s = L.dashboardStats([app("oferta"), app("oferta"), app("interviu")], []);
  assert.deepEqual(s.statusCounts, { aplicat: 0, interviu: 1, oferta: 2, respins: 0, retras: 0, fara_raspuns: 0 });
  assert.equal(s.offers, 2);
  assert.equal(s.maxStatusCount, 2);
});

test("top companies: most applications first, at most 5, a missing company shown as a dash", () => {
  const list = [
    ...["A", "A", "A"].map((c) => app("aplicat", c)),
    ...["B", "B"].map((c) => app("aplicat", c)),
    ...["C", "D", "E", "F"].map((c) => app("aplicat", c)),
    app("aplicat", null), app("aplicat", null),
  ];
  const top = L.dashboardStats(list, []).topCompanies;
  assert.equal(top.length, 5);
  assert.deepEqual(top.slice(0, 3), [["A", 3], ["B", 2], ["—", 2]]);
});

// ---------- resumes ----------

const fs = require("node:fs");
const path = require("node:path");
const CSS = fs.readFileSync(path.join(__dirname, "..", "cv-templates.css"), "utf8");
const PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";
const cvRow = (continut_json, name = "QA, Company X") => ({ nume_versiune: name, continut_json });
const ana = (over = {}) => ({
  template: "classic", accent: "navy", photo: PHOTO,
  header: { name: "Ana Pop", headline: "QA Engineer", email: "ana@example.com", phone: "+40 700 000 000",
            location: "Cluj-Napoca", linkedin: "linkedin.com/in/ana-pop", website: "", github: "https://github.com/ana", showPhoto: true },
  sections: [
    { type: "text", title: "Summary", text: "Finds what breaks.\n- Test plans\n- Bug reports" },
    { type: "entries", title: "Experience", items: [
      { title: "QA Intern", org: "Brightline", period: "2025 – 2026", location: "Cluj", bullets: "- Wrote 70 test cases\n• Logged defects\n\n" },
      { title: "", org: "", period: "", location: "", bullets: "  " } ] },
    { type: "skills", title: "Skills", text: "Testing: manual, regression\nhttps://example.com/portfolio" },
    { type: "text", title: "Hobbies", hidden: true, text: "Chess" },
    { type: "entries", title: "Volunteering", items: [] },
  ],
  ...over,
});

test("a resume saved before December 2026 opens as sections, in the same order, nothing cut", () => {
  const long = "x".repeat(19000);
  const cv = L.cvOf({ nume_versiune: "Old", descriere: "About me", experienta: long, educatie: "  ", competente: null });
  assert.deepEqual(cv.sections.map(s => s.title), ["Summary", "Experience"]);
  assert.equal(cv.sections[1].text.length, 19000);
  assert.equal(cv.sections[0].type, "text");
  assert.equal(cv.template, "classic");
  assert.equal(cv.header.name, "");
});

test("the first version's single text column (continut) still opens: its text becomes a first section, 'Resume'", () => {
  const cv = L.cvOf({ nume_versiune: "Very old", continut: "Ana Pop\nQA tester\n- Test plans", experienta: "HP" });
  assert.deepEqual(cv.sections.map(s => [s.title, s.type]), [["Resume", "text"], ["Experience", "text"]]);
  assert.equal(cv.sections[0].text, "Ana Pop\nQA tester\n- Test plans");
  assert.deepEqual(L.cvOf({ nume_versiune: "x", continut: "   " }).sections, []);
});

test("only an object in continut_json is a structured resume; the old text column can't be taken for one", () => {
  // a row with the structured resume: its sections, not the old columns
  const both = L.cvOf({ continut_json: { sections: [{ type: "text", title: "New", text: "n" }] }, continut: "old", experienta: "old" });
  assert.deepEqual(both.sections.map(s => s.title), ["New"]);
  // a string or an array where the object should be: read as an old resume, nothing invented
  assert.deepEqual(L.cvOf({ continut_json: "text", descriere: "About" }).sections.map(s => s.title), ["Summary"]);
  assert.deepEqual(L.cvOf({ continut_json: [1, 2], descriere: "About" }).sections.map(s => s.title), ["Summary"]);
});

test("a new resume starts with Summary, Experience (one empty entry), Education and Skills", () => {
  const cv = L.emptyCv();
  assert.deepEqual(cv.sections.map(s => [s.title, s.type]), [["Summary", "text"], ["Experience", "entries"], ["Education", "entries"], ["Skills", "skills"]]);
  assert.equal(cv.sections[1].items.length, 1);
  assert.equal(cv.photo, null);
});

test("whatever comes back from the database becomes a well-formed resume", () => {
  const cv = L.normalizeCv({ template: "fancy", accent: "pink", photo: "https://evil.example/x.png", header: { name: 42, showPhoto: "no" },
    sections: [null, "x", { type: "weird", title: "A", text: 5 }, { type: "entries", items: [null, { title: "T".repeat(500) }] },
               ...Array.from({ length: 30 }, () => ({ type: "text", title: "x", text: "y" }))] });
  assert.equal(cv.template, "classic");
  assert.equal(cv.accent, "teal");
  assert.equal(cv.photo, null);
  assert.equal(cv.header.name, "");
  assert.equal(cv.header.showPhoto, true);   // only an explicit false hides it
  assert.equal(cv.sections.length, L.CV_MAX.sections);
  assert.deepEqual(cv.sections[0], { type: "text", title: "A", hidden: false, text: "" });
  assert.equal(cv.sections[1].items.length, 1);
  assert.equal(cv.sections[1].items[0].title.length, L.MAX_LEN.cvLine);
  assert.deepEqual(L.normalizeCv(null).sections, []);
  assert.deepEqual(L.normalizeCv([1, 2]).sections, []);
});

test("Classic: name, headline, contact details with labels and links, round photo, the accent", () => {
  const html = L.renderCvSheet(ana());
  assert.match(html, /^<article class="cv-sheet cv-classic cv-accent-navy cv-has-photo">/);
  assert.match(html, /<h1>Ana Pop<\/h1><p class="cv-headline">QA Engineer<\/p>/);
  assert.match(html, /<span class="cv-label">EMAIL<\/span><a href="mailto:ana@example.com">ana@example.com<\/a>/);
  assert.match(html, /<span class="cv-label">PHONE<\/span><a href="tel:\+40700000000">\+40 700 000 000<\/a>/);
  assert.match(html, /<span class="cv-label">LOCATION<\/span>Cluj-Napoca<\/div>/);
  assert.match(html, /<a href="https:\/\/linkedin.com\/in\/ana-pop">linkedin.com\/in\/ana-pop<\/a>/);
  assert.match(html, /<a href="https:\/\/github.com\/ana">github.com\/ana<\/a>/);
  assert.doesNotMatch(html, /WEBSITE/);                       // left empty: not printed
  assert.match(html, /<img class="cv-photo" src="data:image\/jpeg;base64,[^"]+" alt="Ana Pop">/);
});

test("Simple: no photo, no colour, the contact details on one line", () => {
  const html = L.renderCvSheet(ana({ template: "simple" }));
  assert.match(html, /^<article class="cv-sheet cv-simple">/);
  assert.doesNotMatch(html, /<img|cv-accent|cv-label/);
  assert.match(html, /<p class="cv-contact"><span><a href="mailto:ana@example.com">ana@example.com<\/a><\/span><span class="cv-sep"> · <\/span>/);
});

test("Two columns: name, contact and short sections on the left, the rest on the right", () => {
  const html = L.renderCvSheet(ana({ template: "two" }));
  assert.match(html, /^<article class="cv-sheet cv-two cv-accent-navy cv-has-photo"><div class="cv-cols"><div class="cv-side"><div class="cv-head"><img class="cv-photo" [^>]+><h1>Ana Pop<\/h1>/);
  const [side, main] = html.split('<div class="cv-main">');
  assert.match(side, /<h2>Contact<\/h2><ul class="cv-contact-list"><li><span class="cv-label">EMAIL<\/span><a href="mailto:ana@example.com">/);
  assert.match(side, /<h2>Skills<\/h2>/);
  assert.match(main, /<h2>Summary<\/h2>[\s\S]*<h2>Experience<\/h2>/);
  assert.doesNotMatch(main, /Skills|Contact|<h1>/);
  assert.doesNotMatch(html, /class="cv-contact"/);   // the contact details aren't also under the name
});

test("Two columns: the person's choice of column wins; Classic and Simple ignore it", () => {
  const moved = ana().sections.map(s => s.title === "Summary" ? { ...s, column: "side" } : s.title === "Skills" ? { ...s, column: "main" } : s);
  const [side, main] = L.renderCvSheet(ana({ template: "two", sections: moved })).split('<div class="cv-main">');
  assert.match(side, /Summary/);
  assert.match(main, /Skills/);
  const classic = L.renderCvSheet(ana({ sections: moved }));
  assert.deepEqual([...classic.matchAll(/<h2>([^<]+)<\/h2>/g)].map(m => m[1]), ["Summary", "Experience", "Skills"]);
});

test("Two columns: where a section goes when nobody chose (short lists left, the rest right)", () => {
  const col = (title, type = "entries", column) => L.cvSectionColumn({ title, type, column });
  assert.equal(col("Education"), "side");
  assert.equal(col("Certifications"), "side");
  assert.equal(col("Languages", "skills"), "side");
  assert.equal(col("Interests", "text"), "side");
  assert.equal(col("My toolbox", "skills"), "side");     // any skills list
  assert.equal(col("Experience"), "main");
  assert.equal(col("Projects"), "main");
  assert.equal(col("Summary", "text"), "main");
  assert.equal(col("Education", "entries", "main"), "main");   // chosen by the person
  assert.equal(L.normalizeCv({ sections: [{ type: "text", title: "x", column: "left" }] }).sections[0].column, undefined);
  assert.equal(L.normalizeCv({ sections: [{ type: "text", title: "x", column: "side" }] }).sections[0].column, "side");
});

test("the photo can be hidden on one version, and Classic without a photo has no space for it", () => {
  const html = L.renderCvSheet(ana({ header: { ...ana().header, showPhoto: false } }));
  assert.doesNotMatch(html, /<img|cv-has-photo/);
});

test("sections: in their order; hidden and empty ones left out; bullets, entries and skills drawn", () => {
  const html = L.renderCvSheet(ana());
  const titles = [...html.matchAll(/<h2>([^<]+)<\/h2>/g)].map(m => m[1]);
  assert.deepEqual(titles, ["Summary", "Experience", "Skills"]);   // Hobbies hidden, Volunteering empty
  assert.match(html, /<p>Finds what breaks.<\/p><ul><li>Test plans<\/li><li>Bug reports<\/li><\/ul>/);
  assert.match(html, /<strong>QA Intern<\/strong><span class="cv-sep"> · <\/span><span class="cv-org">Brightline<\/span><span class="cv-sep"> · <\/span><span class="cv-loc">Cluj<\/span><\/div><span class="cv-date">2025 – 2026<\/span>/);
  assert.match(html, /<ul><li>Wrote 70 test cases<\/li><li>Logged defects<\/li><\/ul>/);   // "-" and "•" not doubled
  assert.equal((html.match(/class="cv-entry"/g) || []).length, 1);                     // the blank entry isn't drawn
  assert.match(html, /<p><b>Testing:<\/b> manual, regression<\/p><p>https:\/\/example.com\/portfolio<\/p>/);   // a web address isn't a label
});

test("an empty resume says so instead of a blank page", () => {
  assert.match(L.renderCvSheet({}), /Nothing to show yet/);
  assert.doesNotMatch(L.renderCvSheet(ana()), /Nothing to show yet/);
});

test("markup typed anywhere in a resume stays text", () => {
  const evil = "<script>alert(1)</script>";
  const html = L.renderCvSheet({ template: "classic", header: { name: evil, headline: evil, location: evil, website: `"><img src=x onerror=alert(1)>` },
    sections: [{ type: "text", title: evil, text: evil }, { type: "skills", title: "S", text: `${evil}: ${evil}` },
               { type: "entries", title: "E", items: [{ title: evil, org: evil, period: evil, location: evil, bullets: evil }] }] });
  assert.doesNotMatch(html, /<script|<img src=x/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test("only http(s) addresses become links; email and phone get mailto: and tel:", () => {
  assert.equal(L.safeUrl("javascript:alert(1)"), null);
  assert.equal(L.safeUrl("JaVaScRiPt:alert(1)//x.com"), null);
  assert.equal(L.safeUrl("data:text/html,x"), null);
  assert.equal(L.safeUrl("linkedin.com/in/ana"), "https://linkedin.com/in/ana");
  assert.equal(L.safeUrl("www.ana.ro"), "https://www.ana.ro");
  assert.equal(L.safeUrl("http://ana.ro/cv"), "http://ana.ro/cv");
  assert.equal(L.safeUrl("not a site"), null);
  assert.equal(L.contactHref("email", "ana@example.com"), "mailto:ana@example.com");
  assert.equal(L.contactHref("email", "ana at example"), null);
  assert.equal(L.contactHref("phone", "(+40) 700-000-000"), "tel:+40700000000");
  assert.equal(L.contactHref("phone", "ask me"), null);
  assert.equal(L.contactHref("location", "Cluj"), null);
});

test("the photo is kept only as a small JPEG or PNG inside the resume", () => {
  assert.equal(L.safePhoto(PHOTO), PHOTO);
  assert.equal(L.safePhoto("data:image/png;base64,iVBORw0KGgo="), "data:image/png;base64,iVBORw0KGgo=");
  assert.equal(L.safePhoto("data:image/svg+xml;base64,PHN2Zz4="), null);
  assert.equal(L.safePhoto("https://example.com/me.jpg"), null);
  assert.equal(L.safePhoto('data:image/jpeg;base64,AAAA" onerror="alert(1)'), null);
  assert.equal(L.safePhoto("data:image/jpeg;base64," + "A".repeat(L.MAX_LEN.cvPhoto)), null);
  assert.equal(L.safePhoto(null), null);
});

test("the HTML file: the resume, its styles inside, titled with the person's name, nothing loaded from outside", () => {
  const html = L.buildCvExportHtml(cvRow(ana()), CSS);
  assert.match(html, /<title>Ana Pop - CV<\/title>/);
  assert.ok(html.includes(".cv-sheet.cv-simple"), "the styles of both formats are inside");
  assert.match(html, /<article class="cv-sheet cv-classic/);
  // no stylesheet, script, font or picture fetched from the web (the links in the contact details are only links)
  assert.doesNotMatch(html, /<link\b|<script\b|@import|url\(\s*["']?https?:|src="https?:/i);
  assert.doesNotMatch(html, /Exported from Job Tracker/);    // a real CV doesn't advertise the tool
});

test("the HTML file of an old resume, and a version with no name on it, are titled with the version name", () => {
  assert.match(L.buildCvExportHtml({ nume_versiune: "Frontend", experienta: "HP" }, CSS), /<title>Frontend<\/title>[\s\S]*<h2>Experience<\/h2><p>HP<\/p>/);
  assert.equal(L.cvDocTitle({ nume_versiune: "  " }), "CV");
});

test("a stylesheet can't close the file's <style> early", () => {
  const html = L.buildCvExportHtml(cvRow(ana()), "a{} </style><script>alert(1)</script>");
  assert.doesNotMatch(html, /<\/style><script>/);
});

test("duplicating keeps the name within 120 characters", () => {
  assert.equal(L.duplicateCvName("QA, Company X"), "QA, Company X (copy)");
  assert.equal(L.duplicateCvName("x".repeat(120)).length, 120);
  assert.equal(L.duplicateCvName(""), "Resume (copy)");
});

test("a resume with a photo stays well under the size the page can save", () => {
  const big = L.normalizeCv(ana({ photo: "data:image/jpeg;base64," + "A".repeat(60000) }));
  assert.ok(L.cvContentSize(big) < L.MAX_LEN.cvContent);
  assert.equal(big.photo.length, 60023);
});

test("every class the resume uses has a rule in cv-templates.css", () => {
  const used = new Set();
  for (const html of [L.renderCvSheet(ana()), L.renderCvSheet(ana({ template: "simple" })), L.renderCvSheet(ana({ template: "two" })), L.renderCvSheet({})]) {
    for (const m of html.matchAll(/class="([^"]+)"/g)) m[1].split(/\s+/).forEach(c => used.add(c));
  }
  for (const a of L.CV_ACCENTS) used.add(`cv-accent-${a.key}`);
  for (const c of used) {
    // hooks styled through their children, and Classic, which is the base look (only Simple overrides it)
    if (["cv-type-text", "cv-type-entries", "cv-type-contact", "cv-section", "cv-classic"].includes(c)) continue;
    assert.ok(CSS.includes("." + c), `.${c} has no rule in cv-templates.css`);
  }
});

test("the file name keeps letters, digits, dashes and spaces; slashes and dots can't get through", () => {
  assert.equal(L.cvExportFileName("QA Tester-2026_v2"), "QA Tester-2026_v2.html");
  assert.equal(L.cvExportFileName("../../etc/passwd"), "______etc_passwd.html");
  assert.equal(L.cvExportFileName("Română"), "Rom_n_.html");
});

test("a name that is empty or only spaces becomes cv.html", () => {
  assert.equal(L.cvExportFileName(""), "cv.html");
  assert.equal(L.cvExportFileName(undefined), "cv.html");
  assert.equal(L.cvExportFileName("   "), "cv.html");   // used to give ".html"
});

test("back to top: hidden on a page shorter than two screens (a short list), however far it's scrolled", () => {
  assert.equal(L.shouldShowToTop(0, 900, 900), false);
  assert.equal(L.shouldShowToTop(700, 900, 1600), false);
  assert.equal(L.shouldShowToTop(899, 900, 1799), false);
});

test("back to top: on a long page (many companies or applications), only after half a screen of scrolling", () => {
  assert.equal(L.shouldShowToTop(0, 900, 5000), false);
  assert.equal(L.shouldShowToTop(449, 900, 5000), false);
  assert.equal(L.shouldShowToTop(450, 900, 5000), true);
  assert.equal(L.shouldShowToTop(422, 844, 1688), true);   // exactly two phone screens
});

test("theme: a saved choice wins over the system setting", () => {
  assert.equal(L.pickTheme("light", true), "light");
  assert.equal(L.pickTheme("dark", false), "dark");
});

test("theme: with nothing saved (or something else), the system setting decides", () => {
  assert.equal(L.pickTheme(null, true), "dark");
  assert.equal(L.pickTheme(null, false), "light");
  assert.equal(L.pickTheme("purple", false), "light");
});
