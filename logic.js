// Job Tracker: the pure logic (no DOM, no Supabase), shared by the page and the tests.
// Loaded with a plain <script> before app.js, so everything here is a global there;
// in Node (tests/logic.test.js) the same file is loaded with require().

// "No answer" (fara_raspuns, December 2026): the company stopped answering. supabase/interviews.sql adds it
// to the database's list of allowed statuses.
const STATUS_LABELS = { aplicat:"Applied", interviu:"Interview", oferta:"Offer", respins:"Rejected", retras:"Withdrawn", fara_raspuns:"No answer" };
const STATUS_ORDER = ["aplicat","interviu","oferta","respins","retras","fara_raspuns"];
// A hiring process is in progress while its application is Applied or Interview; the other statuses end it.
const OPEN_STATUSES = ["aplicat","interviu"];
const OUTCOMES = [
  { key:"oferta",       label:"Offer",     hint:"You got an offer." },
  { key:"respins",      label:"Rejected",  hint:"The company said no." },
  { key:"retras",       label:"Withdrawn", hint:"You stepped out of the process." },
  { key:"fara_raspuns", label:"No answer", hint:"The company stopped answering." },
];

// The six text columns of a resume saved before December 2026 (one text box per section). New
// resumes are one structured object instead (the "Resumes" part below); cvFromLegacy turns an old
// row into it, so old resumes open in the new editor with their text in the same sections.
const CV_FIELDS = [
  { key:"descriere",   label:"Description / About me",   rows:3,  placeholder:"A short summary about you (optional)." },
  { key:"experienta",  label:"Experience",                rows:6,  placeholder:"Jobs, role, period, achievements..." },
  { key:"educatie",    label:"Education",                 rows:4,  placeholder:"School/university, major, period..." },
  { key:"competente",  label:"Skills",                    rows:3,  placeholder:"Technical skills, tools, languages..." },
  { key:"proiecte",    label:"Projects",                  rows:4,  placeholder:"Relevant personal/course projects..." },
  { key:"voluntariat", label:"Volunteering",              rows:3,  placeholder:"Volunteer activities (optional)." },
];

/* Everything a user types (company names, notes, resume text) goes through this before it
   is put into HTML, so it shows up as text and never runs as markup. */
function escapeHtml(s){
  return String(s ?? "").replace(/[&<>"']/g, m=>({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[m]));
}

/* Supabase's auth errors, in plain words. On registration, "already registered" is NOT
   confirmed: saying so would tell anyone which emails have an account. */
function friendlyAuthError(msg, mode){
  if(mode === "register" && /already registered/i.test(msg)){
    return "Registration failed. Check the email you entered, or try logging in instead.";
  }
  if(/invalid login credentials/i.test(msg)) return "Incorrect email or password.";
  if(/password/i.test(msg) && /6/i.test(msg)) return "Password must be at least 6 characters.";
  return msg || "Something went wrong.";
}

/* The Dashboard numbers. Response rate = applications that got an answer (interview,
   offer or rejection) out of all applications, rounded; 0 when there are none. */
function dashboardStats(aplicari, companii){
  const statusCounts = {};
  STATUS_ORDER.forEach(s=>{ statusCounts[s] = aplicari.filter(a=>a.status===s).length; });
  const answered = statusCounts.interviu + statusCounts.oferta + statusCounts.respins;
  const counts = {};
  aplicari.forEach(a=>{ const n = a.companii?.nume || "—"; counts[n] = (counts[n]||0)+1; });
  return {
    total: aplicari.length,
    companies: companii.length,
    responseRate: aplicari.length ? Math.round((answered/aplicari.length)*100) : 0,
    offers: statusCounts.oferta,
    statusCounts,
    maxStatusCount: Math.max(1, ...STATUS_ORDER.map(s=>statusCounts[s])),   // the full-width bar
    topCompanies: Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,5),  // [name, count], at most 5
  };
}

/* ===================== Resumes =====================
   Since December 2026 a resume is one object, saved in cv_versiuni.continut_json (supabase/cv_structured.sql;
   not "continut", which is a text column left from the app's first version):
     { v:1, template:"classic"|"simple", accent, photo,
       header:{ name, headline, email, phone, location, linkedin, website, github, showPhoto },
       sections:[ { type, title, hidden, text } or { type:"entries", title, hidden, items:[...] } ] }
   Section types: "text" (paragraphs; a line starting with "-" becomes a bullet point), "entries" (jobs,
   schools, projects: title, organisation, period, location and bullet points) and "skills" (one line
   per group, "Label: items"). The person adds, renames, hides, moves and deletes sections; the same
   object is drawn by renderCvSheet for the preview, the PDF (the browser's print) and the HTML file. */

const CV_TEMPLATES = [
  { key:"classic", label:"Classic", hint:"Photo, a colour accent, contact details in two columns." },
  { key:"two",     label:"Two columns", hint:"Photo, contact and short sections on the left; experience on the right. You choose each section's column." },
  { key:"simple",  label:"Simple (ATS-friendly)", hint:"Black on white, no photo: for companies that read resumes with software (ATS)." },
];
// Two columns: where a section goes when the person hasn't chosen. Short lists go on the left (as in the
// author's first CV, October 2026: contact, skills, education on the left), everything else on the right.
const CV_SIDE_TITLES = /^(education|certifications?|languages?|interests?|hobbies|skills?|tools|contact)\b/i;
function cvSectionColumn(s){
  if (s.column === "side" || s.column === "main") return s.column;
  return s.type === "skills" || CV_SIDE_TITLES.test(s.title.trim()) ? "side" : "main";
}
const CV_ACCENTS = [
  { key:"teal", label:"Teal" }, { key:"navy", label:"Navy" }, { key:"burgundy", label:"Burgundy" }, { key:"graphite", label:"Graphite" },
];
const CV_CONTACT_FIELDS = [
  { key:"email",    label:"Email",    type:"email", placeholder:"name@example.com" },
  { key:"phone",    label:"Phone",    type:"tel",   placeholder:"+40 700 000 000" },
  { key:"location", label:"Location", type:"text",  placeholder:"City, Country" },
  { key:"linkedin", label:"LinkedIn", type:"text",  placeholder:"linkedin.com/in/your-name" },
  { key:"website",  label:"Website",  type:"text",  placeholder:"your-site.com" },
  { key:"github",   label:"GitHub",   type:"text",  placeholder:"github.com/your-name" },
];
// "Add a section": ready-made titles; the title can be changed afterwards.
const CV_SECTION_PRESETS = [
  { key:"summary",        title:"Summary",        type:"text" },
  { key:"experience",     title:"Experience",     type:"entries" },
  { key:"education",      title:"Education",      type:"entries" },
  { key:"skills",         title:"Skills",         type:"skills" },
  { key:"projects",       title:"Projects",       type:"entries" },
  { key:"certifications", title:"Certifications", type:"entries" },
  { key:"languages",      title:"Languages",      type:"skills" },
  { key:"volunteering",   title:"Volunteering",   type:"entries" },
  { key:"interests",      title:"Interests",      type:"text" },
  { key:"custom-text",    title:"New section",    type:"text",    label:"Your own section (text)" },
  { key:"custom-entries", title:"New section",    type:"entries", label:"Your own section (entries)" },
];
const CV_MAX = { sections: 20, entries: 30 };   // per resume / per section: the editor stops adding there
const CV_SECTION_TYPES = ["text", "entries", "skills"];
const LEGACY_TITLES = { descriere:"Summary", experienta:"Experience", educatie:"Education",
                        competente:"Skills", proiecte:"Projects", voluntariat:"Volunteering" };

const cvStr = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const emptyEntry = () => ({ title:"", org:"", period:"", location:"", bullets:"" });

/* A new section from a preset ("experience" → an "Experience" section with one empty entry). */
function newCvSection(presetKey){
  const p = CV_SECTION_PRESETS.find(x => x.key === presetKey) || CV_SECTION_PRESETS[0];
  return p.type === "entries" ? { type:p.type, title:p.title, hidden:false, items:[emptyEntry()] }
                              : { type:p.type, title:p.title, hidden:false, text:"" };
}

/* A new resume: the usual four sections, empty, ready to fill in. */
function emptyCv(){
  return normalizeCv({ sections: ["summary", "experience", "education", "skills"].map(newCvSection) });
}

/* Whatever comes back from the database (or the editor) → a resume with every field present, of the
   right type and length. Unknown formats, colours and section types fall back to the defaults, and the
   photo is kept only if it is a small picture (safePhoto). */
function normalizeCv(raw){
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const h = o.header && typeof o.header === "object" ? o.header : {};
  const header = { name: cvStr(h.name, MAX_LEN.cvLine), headline: cvStr(h.headline, MAX_LEN.cvLine), showPhoto: h.showPhoto !== false };
  CV_CONTACT_FIELDS.forEach(f => { header[f.key] = cvStr(h[f.key], MAX_LEN.cvLine); });
  const sections = (Array.isArray(o.sections) ? o.sections : [])
    .filter(s => s && typeof s === "object").slice(0, CV_MAX.sections)
    .map(s => {
      const type = CV_SECTION_TYPES.includes(s.type) ? s.type : "text";
      const out = { type, title: cvStr(s.title, MAX_LEN.cvLine), hidden: s.hidden === true };
      if (s.column === "side" || s.column === "main") out.column = s.column;   // Two columns only; else chosen by cvSectionColumn
      if (type === "entries") {
        out.items = (Array.isArray(s.items) ? s.items : []).filter(e => e && typeof e === "object").slice(0, CV_MAX.entries)
          .map(e => ({ title: cvStr(e.title, MAX_LEN.cvLine), org: cvStr(e.org, MAX_LEN.cvLine), period: cvStr(e.period, MAX_LEN.cvLine),
                       location: cvStr(e.location, MAX_LEN.cvLine), bullets: cvStr(e.bullets, MAX_LEN.cvSection) }));
      } else out.text = cvStr(s.text, MAX_LEN.cvSection);
      return out;
    });
  return {
    v: 1,
    template: CV_TEMPLATES.some(t => t.key === o.template) ? o.template : "classic",
    accent: CV_ACCENTS.some(a => a.key === o.accent) ? o.accent : "teal",
    header,
    photo: safePhoto(o.photo),
    sections,
  };
}

/* A resume saved before December 2026 → the same text, one section each, in the same order; empty ones
   are left out. Two older shapes: the six section columns (CV_FIELDS), and before them a single text
   column, "continut", from the app's first version; if it still holds text, it becomes a first section,
   "Resume". A section keeps up to 20,000 characters (MAX_LEN.cvSection), the limit text_limits.sql puts on
   the six columns; its check on the live project found no row over it. */
function cvFromLegacy(row){
  const first = typeof row.continut === "string" && row.continut.trim()
    ? [{ type:"text", title:"Resume", hidden:false, text: row.continut }] : [];
  const sections = first.concat(CV_FIELDS.filter(f => typeof row[f.key] === "string" && row[f.key].trim())
    .map(f => ({ type:"text", title: LEGACY_TITLES[f.key], hidden:false, text: row[f.key] })));
  return normalizeCv({ sections });
}

/* The resume of a saved row, old or new. continut_json is the structured resume; an object only (the
   database checks it too), so the old text column can never be taken for it. */
function cvOf(row){
  const j = row && row.continut_json;
  return j && typeof j === "object" && !Array.isArray(j) ? normalizeCv(j) : cvFromLegacy(row || {});
}

/* The photo is shown only if it is what the editor makes: a small JPEG or PNG inside the resume
   (a data: address with base64 text). Anything else (a web address, "javascript:", something too large)
   is dropped, so a value changed through the API can't make the page load or run anything. */
function safePhoto(v){
  return typeof v === "string" && v.length <= MAX_LEN.cvPhoto && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+=*$/.test(v) ? v : null;
}

/* Links in the header. An address typed without "https://" gets it; only http(s) addresses become
   links ("javascript:…" stays plain text). Email → mailto:, phone → tel: with digits and "+" only. */
function safeUrl(v){
  const t = String(v || "").trim();
  if (/^https?:\/\/[^\s<>"'`]+$/i.test(t)) return t;
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/[^\s<>"'`]*)?$/i.test(t)) return "https://" + t;
  return null;
}
function contactHref(key, value){
  const t = String(value || "").trim();
  if (key === "email") return /^[^\s@<>"'`]+@[^\s@<>"'`]+\.[^\s@<>"'`]+$/.test(t) ? "mailto:" + t : null;
  if (key === "phone") { const d = t.replace(/[^\d+]/g, ""); return d.replace(/\D/g, "").length >= 6 ? "tel:" + d : null; }
  if (key === "location") return null;
  return safeUrl(t);
}
const shownUrl = (t) => t.replace(/^https?:\/\//i, "").replace(/\/$/, "");

// Text sections: blank lines separate paragraphs; lines starting with "-", "•" or "*" become a list.
function cvTextHtml(text){
  const out = []; let para = [], list = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${para.map(escapeHtml).join("<br>")}</p>`); para = []; } };
  const flushList = () => { if (list.length) { out.push(`<ul>${list.map(x => `<li>${escapeHtml(x)}</li>`).join("")}</ul>`); list = []; } };
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim(), bullet = line.match(/^[-•*]\s*(.+)$/);
    if (bullet) { flushPara(); list.push(bullet[1]); }
    else if (!line) { flushPara(); flushList(); }
    else { flushList(); para.push(line); }
  }
  flushPara(); flushList();
  return out.join("");
}
// Bullet points of an entry: one per line; a "-" or "•" typed at the start is not doubled.
function cvBulletsHtml(text){
  const items = String(text || "").split(/\r?\n/).map(l => l.trim().replace(/^[-•*]\s*/, "")).filter(Boolean);
  return items.length ? `<ul>${items.map(x => `<li>${escapeHtml(x)}</li>`).join("")}</ul>` : "";
}
// Skills: one line per group; "Testing: manual, exploratory" → the label in bold. A web address is not a label.
function cvSkillsHtml(text){
  return String(text || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
    const m = l.match(/^([^:/]{1,40}):\s+(.+)$/);
    return m ? `<p><b>${escapeHtml(m[1])}:</b> ${escapeHtml(m[2])}</p>` : `<p>${escapeHtml(l)}</p>`;
  }).join("");
}
function cvEntryHtml(e){
  if (![e.title, e.org, e.period, e.location, e.bullets].some(v => v.trim())) return "";
  const what = [
    e.title.trim() && `<strong>${escapeHtml(e.title.trim())}</strong>`,
    e.org.trim() && `<span class="cv-org">${escapeHtml(e.org.trim())}</span>`,
    e.location.trim() && `<span class="cv-loc">${escapeHtml(e.location.trim())}</span>`,
  ].filter(Boolean).join('<span class="cv-sep"> · </span>');
  return `<div class="cv-entry"><div class="cv-entry-head"><div class="cv-what">${what}</div>` +
    (e.period.trim() ? `<span class="cv-date">${escapeHtml(e.period.trim())}</span>` : "") + `</div>${cvBulletsHtml(e.bullets)}</div>`;
}
function cvSectionHtml(s){
  const inner = s.type === "entries" ? s.items.map(cvEntryHtml).join("") : s.type === "skills" ? cvSkillsHtml(s.text) : cvTextHtml(s.text);
  if (!inner) return "";   // an empty section isn't printed, even with a title
  return `<section class="cv-section cv-type-${s.type}">${s.title.trim() ? `<h2>${escapeHtml(s.title.trim())}</h2>` : ""}${inner}</section>`;
}

/* The resume as HTML, in its format (the classes are styled by cv-templates.css). Hidden and empty
   sections are left out; the Simple format never shows the photo or a colour. Everything typed goes
   through escapeHtml, so it shows as text and never runs as markup. */
function renderCvSheet(raw){
  const cv = normalizeCv(raw), h = cv.header, t = cv.template;
  const styled = t !== "simple";   // Classic and Two columns: photo and colour accent
  const photo = styled && h.showPhoto && cv.photo ? cv.photo : null;
  const contacts = CV_CONTACT_FIELDS.filter(f => h[f.key].trim()).map(f => {
    const v = h[f.key].trim(), href = contactHref(f.key, v);
    const val = href ? `<a href="${escapeHtml(href)}">${escapeHtml(f.key === "email" || f.key === "phone" ? v : shownUrl(v))}</a>` : escapeHtml(v);
    const label = `<span class="cv-label">${f.label.toUpperCase()}</span>`;
    return t === "classic" ? `<div>${label}${val}</div>` : t === "two" ? `<li>${label}${val}</li>` : `<span>${val}</span>`;
  });
  // Classic: a grid under the name; Simple: one line; Two columns: its own "Contact" section on the left
  const contact = !contacts.length || t === "two" ? ""
    : t === "classic" ? `<div class="cv-contact">${contacts.join("")}</div>`
    : `<p class="cv-contact">${contacts.join('<span class="cv-sep"> · </span>')}</p>`;
  const head = h.name.trim() || h.headline.trim() || contact || photo
    ? `<div class="cv-head">${photo ? `<img class="cv-photo" src="${escapeHtml(photo)}" alt="${escapeHtml(h.name.trim() || "Photo")}">` : ""}` +
      (h.name.trim() ? `<h1>${escapeHtml(h.name.trim())}</h1>` : "") +
      (h.headline.trim() ? `<p class="cv-headline">${escapeHtml(h.headline.trim())}</p>` : "") + `${contact}</div>`
    : "";
  const shown = cv.sections.filter(s => !s.hidden);
  const cls = `cv-sheet cv-${t}${styled ? ` cv-accent-${cv.accent}` : ""}${photo ? " cv-has-photo" : ""}`;
  const empty = '<p class="cv-empty">Nothing to show yet: add your name or fill in a section.</p>';
  if (t === "two") {
    // the left column first in the page (and in the PDF's text): name, contact, then the short sections
    const side = head + (contacts.length ? `<section class="cv-section cv-type-contact"><h2>Contact</h2><ul class="cv-contact-list">${contacts.join("")}</ul></section>` : "") +
      shown.filter(s => cvSectionColumn(s) === "side").map(cvSectionHtml).join("");
    const main = shown.filter(s => cvSectionColumn(s) === "main").map(cvSectionHtml).join("");
    return `<article class="${cls}">${side || main ? `<div class="cv-cols"><div class="cv-side">${side}</div><div class="cv-main">${main}</div></div>` : empty}</article>`;
  }
  const body = shown.map(cvSectionHtml).join("");
  return `<article class="${cls}">${head}${body || (head ? "" : empty)}</article>`;
}

/* ===================== Interviews =====================
   Each interview belongs to one application (supabase/interviews.sql); an application with its interviews
   is one hiring process. The "Interviews" tab shows the processes grouped by company. */
const INTERVIEW_TYPES = [
  { key:"hr",      label:"HR / intro" },
  { key:"tehnic",  label:"Technical" },
  { key:"test",    label:"Test / assignment" },
  { key:"manager", label:"Manager / final" },
  { key:"altul",   label:"Other" },
];
const INTERVIEW_FORMATS = [
  { key:"online",  label:"Online" },
  { key:"sediu",   label:"On-site" },
  { key:"telefon", label:"Phone" },
];
const labelOf = (list, key) => (list.find(x => x.key === key) || {}).label || "";
const interviewKey = (i) => `${i.data || ""} ${(i.ora || "").slice(0, 5)}`;   // sorts by day, then hour

/* The processes to show, grouped by company: an application appears once it has an interview or its
   status is Interview. filter: "all", "open" (in progress) or "closed" (finished). Companies with a process
   in progress come first, then the most recent; inside a company, the same. Interviews go oldest first
   (round 1, round 2…). The average rating counts only rated interviews, to one decimal. */
function interviewProcesses(aplicari, interviuri, filter){
  const byApp = {};
  (interviuri || []).forEach(i => { (byApp[i.aplicare_id] ||= []).push(i); });
  const recentFirst = (a, b) => (Number(b.open) - Number(a.open)) || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0);
  const groups = {};
  (aplicari || []).filter(a => byApp[a.id] || a.status === "interviu").forEach(a => {
    const list = (byApp[a.id] || []).slice().sort((x, y) => interviewKey(x) < interviewKey(y) ? -1 : interviewKey(x) > interviewKey(y) ? 1 : 0);
    const rated = list.filter(i => i.nota);
    const p = {
      app: a, interviews: list, open: OPEN_STATUSES.includes(a.status),
      last: list.length ? interviewKey(list[list.length - 1]) : (a.data_aplicarii || ""),
      avgRating: rated.length ? Math.round(rated.reduce((s, i) => s + i.nota, 0) / rated.length * 10) / 10 : null,
    };
    if (filter === "open" && !p.open || filter === "closed" && p.open) return;
    const g = groups[a.companie_id] ||= { companyId: a.companie_id, company: (a.companii && a.companii.nume) || "—", processes: [] };
    g.processes.push(p);
  });
  return Object.values(groups).map(g => {
    g.processes.sort(recentFirst);
    return { ...g, open: g.processes.some(p => p.open), last: g.processes.reduce((m, p) => p.last > m ? p.last : m, "") };
  }).sort(recentFirst);
}

/* The Dashboard's interview numbers. today = "YYYY-MM-DD": an interview on that day or later is upcoming,
   but only in a process still in progress (one dated later in a closed process won't take place). */
function interviewStats(aplicari, interviuri, today){
  const procs = interviewProcesses(aplicari, interviuri, "all").flatMap(g => g.processes);
  const openApps = new Set(procs.filter(p => p.open).map(p => p.app.id));
  const rated = (interviuri || []).filter(i => i.nota);
  const outcomes = {};
  OUTCOMES.forEach(o => { outcomes[o.key] = procs.filter(p => p.app.status === o.key).length; });
  return {
    inProgress: procs.filter(p => p.open).length,
    finished: procs.filter(p => !p.open).length,
    interviews: (interviuri || []).length,
    upcoming: (interviuri || []).filter(i => (i.data || "") >= today && openApps.has(i.aplicare_id)).length,
    avgRating: rated.length ? Math.round(rated.reduce((s, i) => s + i.nota, 0) / rated.length * 10) / 10 : null,
    outcomes,
  };
}

/* "Wed, Dec 9, 2026 · 14:30" (the time only when there is one). */
function formatInterviewWhen(i){
  const d = new Date(`${i.data}T00:00:00`);
  const day = isNaN(d) ? String(i.data || "") : d.toLocaleDateString("en-US", { weekday:"short", month:"short", day:"numeric", year:"numeric" });
  return i.ora ? `${day} · ${String(i.ora).slice(0, 5)}` : day;
}

/* The title of the PDF or HTML file: the person's name ("Ana Pop - CV"), or the version name. */
function cvDocTitle(row){
  const name = cvOf(row).header.name.trim();
  return name ? `${name} - CV` : (String((row && row.nume_versiune) || "").trim() || "CV");
}

/* The downloaded resume: a standalone HTML file with the resume's own styles inside it (css = the
   rules of cv-templates.css, read from the page), so it looks like the preview, opens in any browser
   or in Word, and prints on A4. The app's CSP doesn't apply to a downloaded file; the file loads
   nothing from other websites (only fonts already on the computer, the photo is inside it). */
function buildCvExportHtml(row, css){
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(cvDocTitle(row))}</title>
<style>
${String(css || "").replace(/<\/style/gi, "")}
/* the file's own page: after the resume's rules, which reset .cv-sheet (all: initial) */
body{margin:0;padding:24px 0;background:#e9e9ee;}
@media screen{.cv-sheet{margin:0 auto;box-shadow:0 2px 14px rgba(0,0,0,.18);}}
@media print{body{padding:0;background:#fff;}}
</style>
</head>
<body>
${renderCvSheet(cvOf(row))}
</body>
</html>`;
}

/* How big the saved resume is, in characters (the photo counts too): the page refuses to save more
   than MAX_LEN.cvContent, the database a little more (cv_structured.sql: it prints JSON with spaces). */
function cvContentSize(cv){ return JSON.stringify(cv).length; }

/* "Duplicate": the copy's name, still within the 120-character limit. */
function duplicateCvName(name){
  const base = String(name || "").trim() || "Resume";
  return base.slice(0, MAX_LEN.versionName - 7) + " (copy)";
}

/* The download's file name: only letters, digits, "-", "_" and spaces survive (so no "/" or
   ".." can reach the file system); a name that ends up empty becomes "cv". */
function cvExportFileName(name){
  return ((name || "").replace(/[^a-z0-9-_ ]/gi, "_").trim() || "cv") + ".html";
}

/* "Back to top" (the button in the bottom-right corner): shown only when the page is at least two
   screens tall (many companies or applications) and the user has scrolled down at least half a
   screen. With a short list, or at the top, it would only be in the way. */
function shouldShowToTop(scrollY, viewportHeight, pageHeight){
  return pageHeight >= viewportHeight * 2 && scrollY >= viewportHeight / 2;
}

/* The theme to show: the user's saved choice ("dark" or "light", from the header button) wins;
   anything else, including nothing saved yet, follows the system setting. theme-init.js calls it
   in <head>, before the page is drawn. */
function pickTheme(saved, systemPrefersDark){
  if (saved === "dark" || saved === "light") return saved;
  return systemPrefersDark ? "dark" : "light";
}

/* The longest value each field accepts. The same limits are enforced by the database
   (supabase/text_limits.sql); tests/limits.test.js checks the two agree, so a person typing in the
   page never gets a database error. */
const MAX_LEN = {
  companyName: 200, website: 500, notes: 5000,   // notes: companies and applications
  position: 200,
  versionName: 120, cvSection: 20000,            // cvSection: each of the old CV_FIELDS, and each text box of a resume
  cvLine: 200,                                   // a one-line field of a resume (name, contact, section title, job title…)
  cvPhoto: 150000,                               // the photo, as data: text (the editor makes about 30,000)
  cvContent: 200000,                             // the whole resume (cv_structured.sql allows 300,000: Postgres adds spaces)
  testDetails: 500, nextSteps: 500,              // an interview (its notes use `notes`); supabase/interviews.sql
};
const MAX_SALARY = 9999999999;

/* The most rows one account can keep. The database refuses more (supabase/row_limits.sql); the page
   checks first, when "Add" is clicked, so nobody fills in a form only to have it refused. */
const MAX_ROWS = { companies: 200, applications: 1000, cvVersions: 20, interviews: 2000 };   // interviews: interviews.sql
const ROW_NOUNS = { companies: "companies", applications: "applications", cvVersions: "resume versions", interviews: "interviews" };

/* null while there is room; otherwise the sentence to show. */
function rowLimitMessage(kind, count) {
  if (count < MAX_ROWS[kind]) return null;
  return `You've reached the limit of ${MAX_ROWS[kind].toLocaleString("en-US")} ${ROW_NOUNS[kind]} for one account. Delete one to add a new one.`;
}

/* A save the database refused. A value over a limit (Postgres check_violation, 23514) and the row
   limit (P0001 "row limit…", from row_limits.sql) get a plain sentence; anything else keeps the
   database's message. */
function friendlySaveError(error) {
  if (error && error.code === "23514") return "One of the fields is longer than allowed (or the salary is out of range). Shorten it and try again.";
  if (error && error.code === "P0001" && /row limit/i.test(error.message || "")) return "This account has reached the most entries it can keep. Delete some to add new ones.";
  return "Error: " + ((error && error.message) || "could not save.");
}

// In Node (the tests) `module` exists and the functions are exported; in the browser it doesn't,
// so this is skipped and everything above stays a plain global for app.js.
if (typeof module !== "undefined" && module.exports) {
  module.exports = { STATUS_LABELS, STATUS_ORDER, CV_FIELDS, escapeHtml, friendlyAuthError,
                     dashboardStats, buildCvExportHtml, cvExportFileName, shouldShowToTop, pickTheme,
                     MAX_LEN, MAX_SALARY, MAX_ROWS, rowLimitMessage, friendlySaveError,
                     CV_TEMPLATES, CV_ACCENTS, CV_CONTACT_FIELDS, CV_SECTION_PRESETS, CV_MAX, cvSectionColumn,
                     newCvSection, emptyCv, normalizeCv, cvFromLegacy, cvOf, safePhoto, safeUrl, contactHref,
                     renderCvSheet, cvDocTitle, cvContentSize, duplicateCvName,
                     OPEN_STATUSES, OUTCOMES, INTERVIEW_TYPES, INTERVIEW_FORMATS, interviewProcesses, interviewStats,
                     formatInterviewWhen };
}
