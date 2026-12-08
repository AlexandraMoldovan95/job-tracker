/* ======================================================================
   CONFIG — replace with your own URL and publishable key from Supabase
   (Settings -> API)
   ====================================================================== */
const SUPABASE_URL = "https://jenfjfhbhelpllkprygu.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_VSrYIeBa3AaSmy3QsApwsw_spnYp2PW";

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

/* ======================================================================
   STRIPE — for demonstration only (Stripe Payment Link, test mode).
   There is no backend/webhook here: the button only opens the checkout page
   hosted by Stripe. No access is granted automatically in the app based on
   payment — that would need a serverless function (Supabase Edge Function /
   Netlify Function) listening for the successful-payment webhook.
   Replace the link below with your own from the Stripe Dashboard →
   Payment Links → Create (Test mode, so no real card is requested).
   ====================================================================== */
const STRIPE_PAYMENT_LINK = "https://buy.stripe.com/test_28E00lgI24fCbulb8U5AQ00";

document.getElementById("supportBtn").addEventListener("click", ()=>{
  if(STRIPE_PAYMENT_LINK.includes("REPLACE_ME")){
    toast("Add your Stripe Payment Link in the code (STRIPE_PAYMENT_LINK) — see the comment in app.js.", true);
    return;
  }
  window.open(STRIPE_PAYMENT_LINK, "_blank", "noopener");
});

if("serviceWorker" in navigator){
  window.addEventListener("load", ()=>{
    navigator.serviceWorker.register("sw.js").catch(()=>{});
  });
}

// STATUS_LABELS, STATUS_ORDER, CV_FIELDS, escapeHtml, friendlyAuthError and the Dashboard /
// resume-export logic are in logic.js (loaded first), with tests in tests/logic.test.js.

let currentUser = null;
let companii = [];
let aplicari = [];
let cvVersiuni = [];
let interviuri = [];   // supabase/interviews.sql; each belongs to an application
let DEMO_MODE = false;
// The shared demo account can't delete itself (see supabase/delete_my_account.sql).
const SHARED_DEMO_ACCOUNT_ID = "b50e790b-6604-4833-bcc5-1bfd5a2a9668";

function uid(){ return "demo-" + Math.random().toString(36).slice(2, 10); }

/* ---------------- Demo mode ----------------
   Lets anyone try the app with realistic sample data, with zero calls to
   Supabase. Useful while the real project's database is paused — nothing
   typed here is persisted anywhere, it only lives in this tab's memory. */
function demoSeedData(){
  const co1 = { id:"demo-co-1", nume:"Nova Peak Games", website:"novapeakgames.com", notite:"Referral from a former classmate.", created_at:"2026-09-02T09:00:00.000Z" };
  const co2 = { id:"demo-co-2", nume:"Lighthouse Studios", website:"lighthousestudios.io", notite:null, created_at:"2026-09-10T09:00:00.000Z" };
  const co3 = { id:"demo-co-3", nume:"BrightForge Interactive", website:"brightforge.dev", notite:"Found through BestJobs.eu.", created_at:"2026-09-18T09:00:00.000Z" };
  const companiiSeed = [co3, co2, co1];
  const aplicariSeed = [
    { id:"demo-ap-1", companie_id:co1.id, post:"Game Designer", status:"interviu", data_aplicarii:"2026-09-03", salariu_estimat:4200, notite:"Second interview scheduled next week.", created_at:"2026-09-03T10:00:00.000Z", companii:{ id:co1.id, nume:co1.nume } },
    { id:"demo-ap-2", companie_id:co1.id, post:"QA Analyst", status:"aplicat", data_aplicarii:"2026-09-05", salariu_estimat:null, notite:null, created_at:"2026-09-05T10:00:00.000Z", companii:{ id:co1.id, nume:co1.nume } },
    { id:"demo-ap-3", companie_id:co2.id, post:"Associate Producer", status:"oferta", data_aplicarii:"2026-09-11", salariu_estimat:4800, notite:"Offer received, deciding by Friday.", created_at:"2026-09-11T10:00:00.000Z", companii:{ id:co2.id, nume:co2.nume } },
    { id:"demo-ap-4", companie_id:co2.id, post:"Game Designer", status:"respins", data_aplicarii:"2026-09-12", salariu_estimat:null, notite:"Rejected after the first screening call.", created_at:"2026-09-12T10:00:00.000Z", companii:{ id:co2.id, nume:co2.nume } },
    { id:"demo-ap-5", companie_id:co3.id, post:"QA Tester", status:"fara_raspuns", data_aplicarii:"2026-09-19", salariu_estimat:3600, notite:"No reply since the first call.", created_at:"2026-09-19T10:00:00.000Z", companii:{ id:co3.id, nume:co3.nume } },
  ];
  // Interviews: two rounds in progress at Nova Peak, a finished process with an offer and one rejection at
  // Lighthouse (the same company, two roles), one call at BrightForge that got no answer afterwards.
  const iv = (id, aplicare_id, data, ora, tip, format, nota, extra = {}) => ({ id, aplicare_id, data, ora, tip, format, nota,
    test_dat:false, test_detalii:null, pasi_urmatori:null, notite:null, created_at:`${data}T08:00:00.000Z`, ...extra });
  const interviuriSeed = [
    iv("demo-iv-1", "demo-ap-1", "2026-09-08", "10:00", "hr", "online", 4, { notite:"Friendly 30-minute call about the team and the role." }),
    iv("demo-iv-2", "demo-ap-1", "2026-09-15", "14:00", "tehnic", "sediu", 3, { test_dat:true, test_detalii:"Two-hour level design task",
      pasi_urmatori:"Second interview next week", notite:"Hard questions on balancing; the task went better than the talk." }),
    iv("demo-iv-3", "demo-ap-3", "2026-09-14", "11:00", "hr", "telefon", 5),
    iv("demo-iv-4", "demo-ap-3", "2026-09-18", "16:30", "manager", "online", 4, { pasi_urmatori:"Decide on the offer by Friday" }),
    iv("demo-iv-5", "demo-ap-4", "2026-09-16", null, "hr", "online", 2, { notite:"Short screening; they wanted more Unity experience." }),
    iv("demo-iv-6", "demo-ap-5", "2026-09-24", "09:30", "hr", "telefon", 3),
  ];
  // The sample resumes belong to an invented person ("Sam Example", example.com addresses, no photo of
  // anyone real); the version names say so too, so nobody reads them as the author's CV. One in each format.
  const samHeader = (headline)=>({ name:"Sam Example", headline, email:"sam@example.com", phone:"",
    location:"Cluj-Napoca, Romania", linkedin:"", website:"example.com/sam", github:"", showPhoto:true });
  const qaSections = ()=>[
    { type:"text", title:"Summary", text:"QA tester with a support background: I find what breaks, reproduce it and describe it so it gets fixed. At home with test plans, exploratory testing and defect tracking." },
    { type:"entries", title:"Experience", items:[
      { title:"QA Intern", org:"Brightline Apps", period:"2025 – 2026", location:"Cluj-Napoca",
        bullets:"Wrote and ran manual test plans (70+ cases) for two mobile apps\nLogged defects and followed each one through to the fix\nAdded a regression checklist used before every release" },
      { title:"Technical Support Agent", org:"Helpdesk Co.", period:"2022 – 2025", location:"",
        bullets:"Solved software and hardware issues by phone and chat\nEscalated reproducible bugs with clear steps and screenshots" } ] },
    { type:"entries", title:"Education", items:[
      { title:"Software Testing course", org:"Example Academy", period:"2025", location:"", bullets:"" },
      { title:"Bachelor's degree, Computer Science", org:"Example University", period:"2018 – 2021", location:"", bullets:"" } ] },
    { type:"skills", title:"Skills", text:"Testing: test plans, exploratory, regression, bug reports\nTools: Jira, Postman, Chrome DevTools, Git\nLanguages: English (C1), Romanian (native)" },
  ];
  const cvSeed = [
    { id:"demo-cv-3", nume_versiune:"Fictional sample: QA, two columns", updated_at:"2026-09-22T12:00:00.000Z",
      continut_json:{ v:1, template:"two", accent:"teal", photo:null, header:samHeader("QA Tester"), sections:qaSections() } },
    { id:"demo-cv-2", nume_versiune:"Fictional sample: QA", updated_at:"2026-09-21T12:00:00.000Z",
      continut_json:{ v:1, template:"classic", accent:"teal", photo:null, header:samHeader("QA Tester"), sections:qaSections() } },
    { id:"demo-cv-1", nume_versiune:"Fictional sample: Game Design", updated_at:"2026-09-20T12:00:00.000Z",
      continut_json:{ v:1, template:"simple", accent:"teal", photo:null, header:samHeader("Game Designer"), sections:[
        { type:"text", title:"Summary", text:"Game designer focused on systems and QA, with a habit of testing my own designs before anyone else does." },
        { type:"entries", title:"Experience", items:[
          { title:"QA & Design Intern", org:"Nova Play Studio", period:"2025 – 2026", location:"",
            bullets:"Wrote test plans and logged defects for two updates\nProposed balance changes that shipped" } ] },
        { type:"entries", title:"Projects", items:[
          { title:"Tiny Tactics (prototype)", org:"Personal project", period:"2025", location:"",
            bullets:"Playable HTML/JS prototype, used to test the core loop before full production" } ] },
        { type:"entries", title:"Education", items:[
          { title:"Game Design (in progress)", org:"Example Academy", period:"2024 – present", location:"", bullets:"" } ] },
        { type:"skills", title:"Skills", text:"Design: systems, balancing, prototyping\nTools: Unreal Engine, Figma, HTML/JS" },
      ] } },
  ];
  return { companii: companiiSeed, aplicari: aplicariSeed, cvVersiuni: cvSeed, interviuri: interviuriSeed };
}

document.getElementById("demoLoginBtn").addEventListener("click", ()=>{
  DEMO_MODE = true;
  currentUser = { id:"demo-user", email:"demo@jobtracker.app" };
  const seed = demoSeedData();
  companii = seed.companii;
  aplicari = seed.aplicari;
  cvVersiuni = seed.cvVersiuni;
  interviuri = seed.interviuri;
  document.getElementById("authScreen").classList.add("hidden");
  document.getElementById("appScreen").classList.remove("hidden");
  document.getElementById("userEmail").textContent = "demo@jobtracker.app";
  document.getElementById("demoBadge").classList.remove("hidden");
  updateDeleteAccountButton();
  renderCompanii(); renderAplicari(); renderDashboard(); renderCv(); renderInterviews();
});

/* ---------------- Toast ---------------- */
function toast(msg, isError){
  const el = document.createElement("div");
  el.className = isError ? "toast toast-error" : "toast";   // colours in styles.css, per theme
  el.textContent = msg;
  document.getElementById("toastRoot").appendChild(el);
  setTimeout(()=>el.remove(), 3200);
}

/* ---------------- Auth ---------------- */
let authMode = "login";
document.getElementById("toggleLogin").addEventListener("click", ()=>setAuthMode("login"));
document.getElementById("toggleRegister").addEventListener("click", ()=>setAuthMode("register"));
function setAuthMode(mode){
  authMode = mode;
  document.getElementById("toggleLogin").classList.toggle("active", mode==="login");
  document.getElementById("toggleRegister").classList.toggle("active", mode==="register");
  document.getElementById("authSubmit").textContent = mode==="login" ? "Login" : "Create account";
  document.getElementById("authError").textContent = "";
}

document.getElementById("authForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;
  const errEl = document.getElementById("authError");
  errEl.textContent = "";
  const submitBtn = document.getElementById("authSubmit");
  submitBtn.disabled = true;
  try{
    if(authMode === "login"){
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if(error) throw error;
    } else {
      const { data, error } = await sb.auth.signUp({ email, password });
      if(error) throw error;
      errEl.style.color = "var(--good)";
      // A session comes back only when no email confirmation is needed.
      errEl.textContent = data && data.session
        ? "Account created. You're logged in."
        : "Account created. Check your inbox to confirm your email, then log in.";
    }
  } catch(err){
    errEl.style.color = "var(--bad)";
    errEl.textContent = friendlyAuthError(err.message, authMode);
  } finally {
    submitBtn.disabled = false;
  }
});

/* Security note: on registration we deliberately do NOT confirm whether the
   email already has an account ("an account with this email already exists")
   — that would allow account enumeration (someone could check, email by
   email, who uses the app). The message below is intentionally ambiguous
   on registration. */
document.getElementById("logoutBtn").addEventListener("click", async ()=>{
  if(DEMO_MODE){
    DEMO_MODE = false;
    currentUser = null;
    companii = []; aplicari = []; cvVersiuni = []; interviuri = [];
    document.getElementById("demoBadge").classList.add("hidden");
    document.getElementById("appScreen").classList.add("hidden");
    document.getElementById("authScreen").classList.remove("hidden");
    return;
  }
  await sb.auth.signOut();
});

/* ---------------- Delete account ----------------
   Deletes the signed-in user's companies, applications, resume versions and the
   account itself. The browser can't delete an account with the public key, so
   it calls the database function delete_my_account() (supabase/delete_my_account.sql),
   which runs with admin rights but only ever for the user who calls it. */
function updateDeleteAccountButton(){
  const hide = DEMO_MODE || !currentUser || currentUser.id === SHARED_DEMO_ACCOUNT_ID;
  document.getElementById("deleteAccountBtn").classList.toggle("hidden", hide);
}

document.getElementById("deleteAccountBtn").addEventListener("click", ()=>{
  if(DEMO_MODE || !currentUser) return;
  openModal("Delete account", `
    <p>This permanently deletes your account (<strong>${escapeHtml(currentUser.email)}</strong>)
      and everything you saved in it: companies, applications, interviews and resume versions.
      It can't be undone.</p>
    <div class="field"><label for="deleteConfirm">Type DELETE to confirm</label>
      <input id="deleteConfirm" name="confirm" autocomplete="off" required></div>
  `, async (fd)=>{
    if(String(fd.get("confirm")).trim() !== "DELETE") return; // the button is disabled until then anyway
    const deleteBtn = document.getElementById("modalSave");
    deleteBtn.disabled = true;
    deleteBtn.textContent = "Deleting...";
    const { error } = await sb.rpc("delete_my_account");
    if(error){
      deleteBtn.disabled = false;
      deleteBtn.textContent = "Delete my account";
      toast("Error: " + error.message, true);
      return;
    }
    closeModal();
    companii = []; aplicari = []; cvVersiuni = []; interviuri = [];
    // The account no longer exists on the server; only clear the session saved in this browser.
    await sb.auth.signOut({ scope: "local" });
    toast("Your account and all your data were deleted.");
  });
  // The modal's main button says "Save" by default: here it says what it does,
  // and it stays disabled until DELETE is typed, so it can't be pressed by accident.
  const deleteBtn = document.getElementById("modalSave");
  deleteBtn.textContent = "Delete my account";
  deleteBtn.className = "btn-danger";
  deleteBtn.disabled = true;
  document.getElementById("deleteConfirm").addEventListener("input", (e)=>{
    deleteBtn.disabled = e.target.value.trim() !== "DELETE";
  });
});

sb.auth.onAuthStateChange((event, session)=>{
  currentUser = session ? session.user : null;
  updateDeleteAccountButton();
  if(currentUser){
    document.getElementById("authScreen").classList.add("hidden");
    document.getElementById("appScreen").classList.remove("hidden");
    document.getElementById("userEmail").textContent = currentUser.email;
    loadAll();
  } else {
    document.getElementById("appScreen").classList.add("hidden");
    document.getElementById("authScreen").classList.remove("hidden");
  }
});

/* ---------------- Tabs ---------------- */
document.querySelectorAll(".tab-btn").forEach(btn=>{
  btn.addEventListener("click", ()=>{
    document.querySelectorAll(".tab-btn").forEach(b=>b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach(p=>p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById("tab-"+btn.dataset.tab).classList.add("active");
  });
});

/* ---------------- Data loading ---------------- */
async function loadAll(){
  await Promise.all([loadCompanii(), loadAplicari(), loadCv(), loadInterviuri()]);
  renderCompanii();
  renderAplicari();
  renderDashboard();
  renderCv();
  renderInterviews();
}

async function loadInterviuri(){
  const { data, error } = await sb.from("interviuri").select("*").order("data", { ascending:true });
  if(error){ toast("Error loading interviews: " + error.message, true); return; }
  interviuri = data || [];
}

async function loadCv(){
  const { data, error } = await sb.from("cv_versiuni").select("*").order("updated_at", { ascending:false });
  if(error){ toast("Error loading resumes: " + error.message, true); return; }
  cvVersiuni = data || [];
}

async function loadCompanii(){
  const { data, error } = await sb.from("companii").select("*").order("created_at", { ascending:false });
  if(error){ toast("Error loading companies: " + error.message, true); return; }
  companii = data || [];
}

async function loadAplicari(){
  const { data, error } = await sb.from("aplicari").select("*, companii(id, nume)").order("created_at", { ascending:false });
  if(error){ toast("Error loading applications: " + error.message, true); return; }
  aplicari = data || [];
}

/* ---------------- Modal helper ----------------
   Note: the modal no longer closes on backdrop click — only Cancel or Save.
   Reason: otherwise, selecting text in an input/textarea (a click+drag that
   visually ends over the backdrop) would accidentally close the modal and you
   would lose what you were writing. */
/* Keyboard and screen readers: the window is announced as a dialog, Escape works like
   Cancel, Tab stays inside it, and focus goes back to the button that opened it. */
let modalOpener = null;
function onModalKeydown(e){
  const modal = document.querySelector("#modalRoot .modal");
  if(!modal) return;
  if(e.key === "Escape"){ e.preventDefault(); closeModal(); return; }
  if(e.key !== "Tab") return;
  const items = [...modal.querySelectorAll("button, [href], input, select, textarea")]
    .filter(el => !el.disabled && el.offsetParent !== null);
  if(!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if(e.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))){ e.preventDefault(); last.focus(); }
  else if(!e.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))){ e.preventDefault(); first.focus(); }
}

function openModal(title, bodyHtml, onSubmit){
  const root = document.getElementById("modalRoot");
  modalOpener = document.activeElement;
  root.innerHTML = `
    <div class="modal-backdrop" id="modalBackdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
        <div class="modal-titlebar">
          <span class="dot" aria-hidden="true"></span><span class="dot" aria-hidden="true"></span><span class="dot" aria-hidden="true"></span>
          <h3 id="modalTitle">${title}</h3>
        </div>
        <div class="modal-body">
          <form id="modalForm">${bodyHtml}
            <div class="modal-actions">
              <button type="button" class="btn-secondary" id="modalCancel">Cancel</button>
              <button type="submit" class="btn-primary" id="modalSave">Save</button>
            </div>
          </form>
        </div>
      </div>
    </div>`;
  const form = document.getElementById("modalForm");
  const saveBtn = document.getElementById("modalSave");
  form.addEventListener("input", ()=>{ saveBtn.classList.add("needs-save"); }, { once:false });
  document.getElementById("modalCancel").addEventListener("click", closeModal);
  // While a save is on its way, another submit (a double click, or Enter then a click) is ignored:
  // otherwise both would reach the database and add the same row twice.
  let busy = false;
  form.addEventListener("submit", async (e)=>{
    e.preventDefault();
    if(busy) return;
    busy = true;
    try{ await onSubmit(new FormData(e.target)); }
    finally{ busy = false; }
  });
  document.removeEventListener("keydown", onModalKeydown);
  document.addEventListener("keydown", onModalKeydown);
  (form.querySelector("input, select, textarea") || saveBtn).focus();
}
function closeModal(){
  document.getElementById("modalRoot").innerHTML = "";
  document.removeEventListener("keydown", onModalKeydown);
  if(modalOpener && document.contains(modalOpener)) modalOpener.focus();
  modalOpener = null;
}

/* ---------------- Companii CRUD ---------------- */
document.getElementById("addCompanyBtn").addEventListener("click", ()=>{
  const full = rowLimitMessage("companies", companii.length);   // the database's limit (row_limits.sql)
  if(full){ toast(full, true); return; }
  openCompanyModal();
});

/* Event delegation on the list, instead of inline onclick="" on each row
   (fragile under a strict CSP and, potentially, under XSS if the id were ever
   not a server-generated UUID). */
document.getElementById("companiiList").addEventListener("click", (e)=>{
  const btn = e.target.closest("button[data-action]");
  if(!btn) return;
  const id = btn.dataset.id;
  if(btn.dataset.action === "edit") editCompanyById(id);
  else if(btn.dataset.action === "delete") deleteCompany(id);
});

function openCompanyModal(company){
  const isEdit = !!company;
  openModal(isEdit ? "Edit company" : "New company", `
    <div class="field"><label>Company name</label><input name="nume" required maxlength="${MAX_LEN.companyName}" value="${escapeHtml(company?.nume||"")}"></div>
    <div class="field"><label>Website (optional)</label><input name="website" maxlength="${MAX_LEN.website}" value="${escapeHtml(company?.website||"")}"></div>
    <div class="field"><label>Notes (optional)</label><textarea name="notite" rows="3" maxlength="${MAX_LEN.notes}">${escapeHtml(company?.notite||"")}</textarea></div>
  `, async (fd)=>{
    const payload = {
      nume: fd.get("nume").trim(),
      website: fd.get("website").trim() || null,
      notite: fd.get("notite").trim() || null,
    };
    if(DEMO_MODE){
      if(isEdit){ Object.assign(company, payload); }
      else { companii.unshift({ id:uid(), ...payload, created_at:new Date().toISOString() }); }
      closeModal();
      toast(isEdit ? "Company updated. (demo)" : "Company added. (demo)");
      renderCompanii(); renderAplicari(); renderDashboard(); renderInterviews();
      return;
    }
    let error;
    if(isEdit){
      ({ error } = await sb.from("companii").update(payload).eq("id", company.id));
    } else {
      payload.user_id = currentUser.id;
      ({ error } = await sb.from("companii").insert(payload));
    }
    if(error){ toast(friendlySaveError(error), true); return; }   // a limit from text_limits.sql or row_limits.sql → a plain sentence
    closeModal();
    toast(isEdit ? "Company updated." : "Company added.");
    await loadCompanii(); await loadAplicari();
    renderCompanii(); renderAplicari(); renderDashboard(); renderInterviews();
  });
}

async function deleteCompany(id){
  if(!confirm("Delete this company? Its applications, and their interviews, will be deleted too.")) return;
  if(DEMO_MODE){
    companii = companii.filter(c=>c.id!==id);
    aplicari = aplicari.filter(a=>a.companie_id!==id);
    interviuri = interviuri.filter(i=>aplicari.some(a=>a.id===i.aplicare_id));   // the database deletes them in cascade
    toast("Company deleted. (demo)");
    renderCompanii(); renderAplicari(); renderDashboard(); renderInterviews();
    return;
  }
  const { error } = await sb.from("companii").delete().eq("id", id);
  if(error){ toast("Error: " + error.message, true); return; }
  toast("Company deleted.");
  await loadCompanii(); await loadAplicari(); await loadInterviuri();
  renderCompanii(); renderAplicari(); renderDashboard(); renderInterviews();
}

function renderCompanii(){
  const el = document.getElementById("companiiList");
  if(companii.length === 0){
    el.innerHTML = `<div class="empty-state">No companies yet. Add your first one with the button above.</div>`;
    return;
  }
  el.innerHTML = companii.map(c=>{
    const nrAplicari = aplicari.filter(a=>a.companie_id===c.id).length;
    return `
    <div class="row-item">
      <div class="row-main">
        <div class="row-title">${escapeHtml(c.nume)}</div>
        <div class="row-sub">${nrAplicari} application(s)${c.website ? " · " + escapeHtml(c.website) : ""}</div>
      </div>
      <div class="row-actions">
        <button class="btn-secondary" data-action="edit" data-id="${c.id}">Edit</button>
        <button class="btn-danger" data-action="delete" data-id="${c.id}">Delete</button>
      </div>
    </div>`;
  }).join("");
}
function editCompanyById(id){ openCompanyModal(companii.find(c=>c.id===id)); }

/* ---------------- Aplicari CRUD ---------------- */
document.getElementById("addApplicationBtn").addEventListener("click", ()=>{
  if(companii.length === 0){ toast("Add a company first.", true); return; }
  const full = rowLimitMessage("applications", aplicari.length);
  if(full){ toast(full, true); return; }
  openApplicationModal();
});

document.getElementById("aplicariList").addEventListener("click", (e)=>{
  const btn = e.target.closest("button[data-action]");
  if(!btn) return;
  const id = btn.dataset.id;
  if(btn.dataset.action === "edit") editApplicationById(id);
  else if(btn.dataset.action === "delete") deleteApplication(id);
  else if(btn.dataset.action === "iv-add") addInterviewTo(id);
});

function openApplicationModal(app){
  const isEdit = !!app;
  const companyOptions = companii.map(c=>`<option value="${c.id}" ${app?.companie_id===c.id?"selected":""}>${escapeHtml(c.nume)}</option>`).join("");
  const statusOptions = STATUS_ORDER.map(s=>`<option value="${s}" ${app?.status===s?"selected":""}>${STATUS_LABELS[s]}</option>`).join("");
  openModal(isEdit ? "Edit application" : "New application", `
    <div class="form-grid">
      <div class="field full"><label>Company</label><select name="companie_id" required>${companyOptions}</select></div>
      <div class="field full"><label>Position</label><input name="post" required maxlength="${MAX_LEN.position}" value="${escapeHtml(app?.post||"")}"></div>
      <div class="field"><label>Status</label><select name="status">${statusOptions}</select></div>
      <div class="field"><label>Application date</label><input type="date" name="data_aplicarii" value="${app?.data_aplicarii || new Date().toISOString().slice(0,10)}"></div>
      <div class="field full"><label>Estimated salary (optional)</label><input type="number" name="salariu_estimat" step="1" min="0" max="${MAX_SALARY}" value="${app?.salariu_estimat ?? ""}"></div>
      <div class="field full"><label>Notes (optional)</label><textarea name="notite" rows="3" maxlength="${MAX_LEN.notes}">${escapeHtml(app?.notite||"")}</textarea></div>
    </div>
  `, async (fd)=>{
    const payload = {
      companie_id: fd.get("companie_id"),
      post: fd.get("post").trim(),
      status: fd.get("status"),
      data_aplicarii: fd.get("data_aplicarii") || null,
      salariu_estimat: fd.get("salariu_estimat") ? Number(fd.get("salariu_estimat")) : null,
      notite: fd.get("notite").trim() || null,
    };
    if(DEMO_MODE){
      const companyRef = companii.find(c=>c.id===payload.companie_id);
      const companiiField = companyRef ? { id:companyRef.id, nume:companyRef.nume } : null;
      if(isEdit){ Object.assign(app, payload, { companii: companiiField }); }
      else { aplicari.unshift({ id:uid(), ...payload, created_at:new Date().toISOString(), companii: companiiField }); }
      closeModal();
      toast(isEdit ? "Application updated. (demo)" : "Application added. (demo)");
      renderAplicari(); renderCompanii(); renderDashboard(); renderInterviews();
      return;
    }
    let error;
    if(isEdit){
      ({ error } = await sb.from("aplicari").update(payload).eq("id", app.id));
    } else {
      payload.user_id = currentUser.id;
      ({ error } = await sb.from("aplicari").insert(payload));
    }
    if(error){ toast(friendlySaveError(error), true); return; }   // a limit from text_limits.sql or row_limits.sql → a plain sentence
    closeModal();
    toast(isEdit ? "Application updated." : "Application added.");
    await loadAplicari();
    renderAplicari(); renderCompanii(); renderDashboard(); renderInterviews();
  });
}

async function deleteApplication(id){
  const n = interviuri.filter(i=>i.aplicare_id===id).length;
  if(!confirm(n ? `Delete this application and its ${n} interview${n === 1 ? "" : "s"}?` : "Delete this application?")) return;
  if(DEMO_MODE){
    aplicari = aplicari.filter(a=>a.id!==id);
    interviuri = interviuri.filter(i=>i.aplicare_id!==id);
    toast("Application deleted. (demo)");
    renderAplicari(); renderCompanii(); renderDashboard(); renderInterviews();
    return;
  }
  const { error } = await sb.from("aplicari").delete().eq("id", id);
  if(error){ toast("Error: " + error.message, true); return; }
  toast("Application deleted.");
  await loadAplicari(); await loadInterviuri();
  renderAplicari(); renderCompanii(); renderDashboard(); renderInterviews();
}

function renderAplicari(){
  const el = document.getElementById("aplicariList");
  if(aplicari.length === 0){
    el.innerHTML = `<div class="empty-state">No applications yet.</div>`;
    return;
  }
  // each row: how many interviews it has, and "+ Interview" (the Interviews tab shows them)
  el.innerHTML = aplicari.map((a, n)=>{
    const count = interviuri.filter(i=>i.aplicare_id===a.id).length;
    return `
    <div class="row-item">
      <div class="row-main">
        <div class="row-title" id="apr-${n}">${escapeHtml(a.post)} <span class="badge badge-${escapeHtml(a.status)}">${escapeHtml(STATUS_LABELS[a.status] || a.status)}</span></div>
        <div class="row-sub">${escapeHtml(a.companii?.nume || "—")} · ${escapeHtml(a.data_aplicarii || "no date")}${count ? ` · ${count} interview${count === 1 ? "" : "s"}` : ""}</div>
      </div>
      <div class="row-actions">
        <button class="btn-secondary" data-action="iv-add" data-id="${a.id}" aria-describedby="apr-${n}">+ Interview</button>
        <button class="btn-secondary" data-action="edit" data-id="${a.id}">Edit</button>
        <button class="btn-danger" data-action="delete" data-id="${a.id}">Delete</button>
      </div>
    </div>`;
  }).join("");
}
function editApplicationById(id){ openApplicationModal(aplicari.find(a=>a.id===id)); }

/* ---------------- Interviews ----------------
   Each interview belongs to an application (supabase/interviews.sql). The tab shows the hiring processes
   grouped by company (interviewProcesses in logic.js), in progress first; "Close process" sets the
   application's final status (Offer, Rejected, Withdrawn, No answer). */
let ivFilter = "all";
const todayISO = ()=>{ const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

document.getElementById("addInterviewBtn").addEventListener("click", ()=>addInterviewTo(null));
document.getElementById("ivFilter").addEventListener("click", (e)=>{
  const b = e.target.closest("button[data-filter]");
  if(!b) return;
  ivFilter = b.dataset.filter;
  renderInterviews();
});
document.getElementById("interviewsList").addEventListener("click", (e)=>{
  const b = e.target.closest("button[data-action]");
  if(!b) return;
  const id = b.dataset.id;
  if(b.dataset.action === "iv-add") addInterviewTo(id);
  else if(b.dataset.action === "iv-edit") openInterviewModal(interviuri.find(i=>i.id===id));
  else if(b.dataset.action === "iv-delete") deleteInterview(id);
  else if(b.dataset.action === "iv-close") openOutcomeModal(aplicari.find(a=>a.id===id));
});

/* "+ Interview" (from the tab, a process or an application row): an application must exist first. */
function addInterviewTo(appId){
  if(!aplicari.length){ toast("Add an application first: each interview belongs to one.", true); return; }
  const full = rowLimitMessage("interviews", interviuri.length);
  if(full){ toast(full, true); return; }
  openInterviewModal(null, appId);
}

function renderInterviews(){
  const el = document.getElementById("interviewsList");
  const all = interviewProcesses(aplicari, interviuri, "all").flatMap(g=>g.processes);
  const counts = { all: all.length, open: all.filter(p=>p.open).length, closed: all.filter(p=>!p.open).length };
  document.querySelectorAll("#ivFilter button").forEach(b=>{
    b.setAttribute("aria-pressed", String(b.dataset.filter === ivFilter));
    b.querySelector(".n").textContent = counts[b.dataset.filter];
  });
  const groups = interviewProcesses(aplicari, interviuri, ivFilter);
  if(!groups.length){
    el.innerHTML = `<div class="card"><div class="empty-state">${
      !all.length ? "No interviews yet. When a company invites you, add the interview here (or with “+ Interview” on the application)."
      : ivFilter === "open" ? "No process in progress." : "No finished process yet."}</div></div>`;
    return;
  }
  const today = todayISO();
  el.innerHTML = groups.map((g, gi)=>`
    <section class="card iv-company" aria-labelledby="ivc-${gi}">
      <h3 id="ivc-${gi}">${escapeHtml(g.company)}</h3>
      ${g.processes.map((p, pi)=>interviewProcessHtml(p, `${gi}-${pi}`, today)).join("")}
    </section>`).join("");
}

function interviewProcessHtml(p, key, today){
  const a = p.app, n = p.interviews.length, t = `ivp-${key}`;
  const sub = [`${n} interview${n === 1 ? "" : "s"}`, a.data_aplicarii ? `applied ${a.data_aplicarii}` : null,
               p.avgRating ? `average rating ${p.avgRating}/5` : null].filter(Boolean).join(" · ");
  return `
      <div class="iv-process ${p.open ? "is-open" : "is-closed"}">
        <div class="iv-process-head">
          <div class="row-main">
            <div class="row-title" id="${t}">${escapeHtml(a.post)} <span class="badge badge-${escapeHtml(a.status)}">${escapeHtml(STATUS_LABELS[a.status] || a.status)}</span></div>
            <div class="row-sub">${p.open ? "In progress" : "Finished"} · ${escapeHtml(sub)}</div>
          </div>
          <div class="row-actions">
            <button class="btn-secondary" data-action="iv-add" data-id="${escapeHtml(a.id)}" aria-describedby="${t}">+ Interview</button>
            <button class="${p.open ? "btn-primary" : "btn-secondary"}" data-action="iv-close" data-id="${escapeHtml(a.id)}" aria-describedby="${t}">${p.open ? "Close process" : "Change outcome"}</button>
          </div>
        </div>
        ${n ? `<ol class="iv-timeline">${p.interviews.map((i, k)=>interviewItemHtml(i, k, t, p.open ? today : null)).join("")}</ol>`
            : `<p class="row-sub iv-none">No interview added yet.</p>`}
      </div>`;
}

// today: null in a closed process, so a round dated later there isn't marked "Upcoming"
function interviewItemHtml(i, k, processTitleId, today){
  const facts = [
    labelOf(INTERVIEW_FORMATS, i.format),
    i.nota ? `Rating ${i.nota}/5` : null,
    i.test_dat ? `Test: ${i.test_detalii ? i.test_detalii : "yes"}` : null,
  ].filter(Boolean);
  const round = `Round ${k + 1}`;
  return `
          <li class="iv-item">
            <div class="iv-item-head">
              <div class="row-main">
                <div class="iv-when">${escapeHtml(formatInterviewWhen(i))}${today && (i.data || "") >= today ? ` <span class="iv-upcoming">Upcoming</span>` : ""}</div>
                <div class="row-title">${round} · ${escapeHtml(labelOf(INTERVIEW_TYPES, i.tip) || i.tip)}${i.nota ? ` <span class="iv-stars" aria-hidden="true">${"★".repeat(i.nota)}${"☆".repeat(5 - i.nota)}</span>` : ""}</div>
                ${facts.length ? `<div class="row-sub">${facts.map(escapeHtml).join(" · ")}</div>` : ""}
              </div>
              <div class="row-actions">
                <button class="btn-secondary" data-action="iv-edit" data-id="${escapeHtml(i.id)}" aria-label="Edit ${round}" aria-describedby="${processTitleId}">Edit</button>
                <button class="btn-danger" data-action="iv-delete" data-id="${escapeHtml(i.id)}" aria-label="Delete ${round}" aria-describedby="${processTitleId}">Delete</button>
              </div>
            </div>
            ${i.pasi_urmatori ? `<p class="iv-next"><strong>Next:</strong> ${escapeHtml(i.pasi_urmatori)}</p>` : ""}
            ${i.notite ? `<p class="iv-notes">${escapeHtml(i.notite)}</p>` : ""}
          </li>`;
}

/* One interview: which application, when, what kind, how, a test or not, how it went, what's next. Adding
   one to an application still at "Applied" moves it to "Interview". */
function openInterviewModal(iv, appId){
  const isEdit = !!iv;
  const current = iv ? iv.aplicare_id : (appId || (interviewProcesses(aplicari, interviuri, "open")[0]?.processes[0]?.app.id) || aplicari[0].id);
  // the applications, grouped by company (as in the tab), in a list with one group per company
  const byCompany = {};
  aplicari.forEach(a=>{ (byCompany[a.companie_id] ||= { name: a.companii?.nume || "—", apps: [] }).apps.push(a); });
  const appOptions = Object.values(byCompany).map(g=>`<optgroup label="${escapeHtml(g.name)}">${g.apps.map(a=>
    // the company in the text too: closed, the list shows only the chosen option, and two companies can have the same role
    `<option value="${escapeHtml(a.id)}" ${a.id === current ? "selected" : ""}>${escapeHtml(a.post)} · ${escapeHtml(g.name)} (${escapeHtml(STATUS_LABELS[a.status] || a.status)})</option>`).join("")}</optgroup>`).join("");
  const opts = (list, val, blank)=> (blank ? `<option value="">${blank}</option>` : "") +
    list.map(x=>`<option value="${x.key}" ${x.key === val ? "selected" : ""}>${x.label}</option>`).join("");
  const rating = [1, 2, 3, 4, 5].map(r=>`<label class="iv-rate"><input type="radio" name="nota" value="${r}" ${iv?.nota === r ? "checked" : ""}> ${r}</label>`).join("") +
    `<label class="iv-rate"><input type="radio" name="nota" value="" ${!iv?.nota ? "checked" : ""}> Not rated</label>`;
  openModal(isEdit ? "Edit interview" : "New interview", `
    <div class="form-grid">
      <div class="field full"><label for="ivApp">Application</label><select id="ivApp" name="aplicare_id" required>${appOptions}</select></div>
      <div class="field"><label for="ivDate">Date</label><input type="date" id="ivDate" name="data" required value="${escapeHtml(iv?.data || todayISO())}"></div>
      <div class="field"><label for="ivTime">Time (optional)</label><input type="time" id="ivTime" name="ora" value="${escapeHtml(iv?.ora ? String(iv.ora).slice(0, 5) : "")}"></div>
      <div class="field"><label for="ivType">Type</label><select id="ivType" name="tip">${opts(INTERVIEW_TYPES, iv?.tip || "hr")}</select></div>
      <div class="field"><label for="ivFormat">Format (optional)</label><select id="ivFormat" name="format">${opts(INTERVIEW_FORMATS, iv?.format || "", "—")}</select></div>
      <div class="field full"><label class="cv-check"><input type="checkbox" name="test_dat" ${iv?.test_dat ? "checked" : ""}> A test or assignment was given</label></div>
      <div class="field full"><label for="ivTest">Which test (optional)</label><input id="ivTest" name="test_detalii" maxlength="${MAX_LEN.testDetails}" placeholder="e.g. Two-hour level design task" value="${escapeHtml(iv?.test_detalii || "")}"></div>
      <fieldset class="field full iv-rating"><legend>How did it go? (1 = badly, 5 = very well)</legend>${rating}</fieldset>
      <div class="field full"><label for="ivNext">Next steps (optional)</label><input id="ivNext" name="pasi_urmatori" maxlength="${MAX_LEN.nextSteps}" placeholder="e.g. Answer by Friday" value="${escapeHtml(iv?.pasi_urmatori || "")}"></div>
      <div class="field full"><label for="ivNotes">Notes (optional)</label><textarea id="ivNotes" name="notite" rows="4" maxlength="${MAX_LEN.notes}" placeholder="What they asked, how it felt, what to prepare next time">${escapeHtml(iv?.notite || "")}</textarea></div>
    </div>
  `, async (fd)=>{
    const payload = {
      aplicare_id: fd.get("aplicare_id"),
      data: fd.get("data"),
      ora: fd.get("ora") || null,
      tip: fd.get("tip"),
      format: fd.get("format") || null,
      test_dat: fd.get("test_dat") === "on",
      test_detalii: fd.get("test_detalii").trim() || null,
      nota: fd.get("nota") ? Number(fd.get("nota")) : null,
      pasi_urmatori: fd.get("pasi_urmatori").trim() || null,
      notite: fd.get("notite").trim() || null,
    };
    const app = aplicari.find(a=>a.id === payload.aplicare_id);
    const bump = app && app.status === "aplicat";   // an interview means the process moved on
    let bumped = bump;                              // false if the status change was refused: the message says so
    if(DEMO_MODE){
      if(isEdit) Object.assign(iv, payload);
      else interviuri.push({ id:uid(), ...payload, created_at:new Date().toISOString() });
      if(bump) app.status = "interviu";
    } else {
      let error;
      if(isEdit) ({ error } = await sb.from("interviuri").update(payload).eq("id", iv.id));
      else ({ error } = await sb.from("interviuri").insert({ ...payload, user_id: currentUser.id }));
      if(error){ toast(friendlySaveError(error), true); return; }   // a limit from interviews.sql → a plain sentence
      if(bump){
        const { error: e2 } = await sb.from("aplicari").update({ status:"interviu" }).eq("id", app.id);
        if(e2) bumped = false;
      }
      await loadInterviuri(); if(bump) await loadAplicari();
    }
    closeModal();
    const saved = isEdit ? "Interview updated." : "Interview added.";
    if(bump && !bumped) toast(`${saved} The application's status couldn't be changed to “Interview”: change it in Applications.`, true);
    else toast(saved + (bumped ? " The application is now at “Interview”." : "") + (DEMO_MODE ? " (demo)" : ""));
    renderInterviews(); renderAplicari(); renderDashboard();
  });
}

async function deleteInterview(id){
  if(!confirm("Delete this interview?")) return;
  if(DEMO_MODE){
    interviuri = interviuri.filter(i=>i.id!==id);
    toast("Interview deleted. (demo)");
  } else {
    const { error } = await sb.from("interviuri").delete().eq("id", id);
    if(error){ toast("Error: " + error.message, true); return; }
    toast("Interview deleted.");
    await loadInterviuri();
  }
  renderInterviews(); renderAplicari(); renderDashboard();
}

/* "Close process" / "Change outcome": the application's final status, or back to "Interview" to reopen it. */
function openOutcomeModal(app){
  if(!app) return;
  const open = OPEN_STATUSES.includes(app.status);
  const choices = [...OUTCOMES, ...(open ? [] : [{ key:"interviu", label:"Still in progress", hint:"Reopen it: the interviews go on." }])];
  openModal(open ? "Close process" : "Change outcome", `
    <p class="iv-outcome-for"><strong>${escapeHtml(app.post)}</strong> · ${escapeHtml(app.companii?.nume || "—")}</p>
    <fieldset class="iv-outcomes"><legend>How did it end?</legend>
      ${choices.map(o=>`<label class="cv-choice-card"><input type="radio" name="status" value="${o.key}" required ${app.status === o.key ? "checked" : ""}>
        <span><span class="cv-choice-name">${o.label}</span><span class="cv-choice-hint">${o.hint}</span></span></label>`).join("")}
    </fieldset>
  `, async (fd)=>{
    const status = fd.get("status");
    if(!status) return;
    if(DEMO_MODE) app.status = status;
    else {
      const { error } = await sb.from("aplicari").update({ status }).eq("id", app.id);
      if(error){ toast(friendlySaveError(error), true); return; }
      await loadAplicari();
    }
    closeModal();
    toast(`Process ${OPEN_STATUSES.includes(status) ? "reopened" : "closed: " + STATUS_LABELS[status]}.${DEMO_MODE ? " (demo)" : ""}`);
    renderInterviews(); renderAplicari(); renderDashboard();
  });
  document.getElementById("modalSave").textContent = open ? "Close process" : "Save";
}

/* ---------------- Resumes ----------------
   The list (renderCv) and a full-screen editor (openCvEditor): the form on the left, the resume as it
   will look on the right; on a phone, "Edit" / "Preview" buttons switch between them. A resume is one
   object (logic.js: normalizeCv, renderCvSheet, styled by cv-templates.css), saved in the continut_json
   column (supabase/cv_structured.sql). The editor changes a copy (cvEd.cv) until Save. */
document.getElementById("addCvBtn").addEventListener("click", ()=>{
  const full = rowLimitMessage("cvVersions", cvVersiuni.length);
  if(full){ toast(full, true); return; }
  openCvEditor(null);
});

document.getElementById("cvList").addEventListener("click", (e)=>{
  const btn = e.target.closest("button[data-action]");
  if(!btn) return;
  const row = cvVersiuni.find(c=>c.id===btn.dataset.id);
  if(!row) return;
  const act = btn.dataset.action;
  if(act === "edit") openCvEditor(row);
  else if(act === "pdf") printCv(row);
  else if(act === "html") downloadCvHtml(row);
  else if(act === "duplicate") duplicateCv(row);
  else if(act === "delete") deleteCv(row.id);
});

/* "Duplicate": a copy of the whole resume, to change for another company. */
async function duplicateCv(row){
  const full = rowLimitMessage("cvVersions", cvVersiuni.length);
  if(full){ toast(full, true); return; }
  const payload = { nume_versiune: duplicateCvName(row.nume_versiune), continut_json: cvOf(row), updated_at: new Date().toISOString() };
  if(DEMO_MODE){
    cvVersiuni.unshift({ id:uid(), ...payload });
  } else {
    payload.user_id = currentUser.id;
    const { error } = await sb.from("cv_versiuni").insert(payload);
    if(error){ toast(friendlySaveError(error), true); return; }
    await loadCv();
  }
  renderCv();
  // the copy is the newest, so it is first in the list: keyboard focus goes to its Edit button
  const first = document.querySelector("#cvList [data-action=edit]");
  if(first) first.focus();
  toast(`Copy created: “${payload.nume_versiune}”.${DEMO_MODE ? " (demo)" : ""}`);
}

/* ---- the editor ---- */
let cvEd = null;            // { row (null until a new resume is saved), name, cv, dirty, rev, opener }
let cvPreviewQueued = false;

function openCvEditor(row){
  cvEd = { row: row || null, name: row ? row.nume_versiune : "", cv: row ? cvOf(row) : emptyCv(),
           dirty:false, rev:0, opener: document.activeElement, openerId: row ? row.id : null };
  const root = document.getElementById("cvEditorRoot");
  root.innerHTML = `
    <div class="cv-editor" role="dialog" aria-modal="true" aria-labelledby="cvEdTitle" data-view="edit">
      <div class="cv-editor-bar">
        <span class="dot" aria-hidden="true"></span><span class="dot" aria-hidden="true"></span><span class="dot" aria-hidden="true"></span>
        <h3 id="cvEdTitle">${row ? "Edit resume" : "New resume"}</h3>
        <span class="cv-ed-status" id="cvEdStatus" role="status"></span>
        <div class="cv-editor-switch" role="group" aria-label="Show on screen">
          <button type="button" data-act="view" data-view="edit" aria-pressed="true">Edit</button>
          <button type="button" data-act="view" data-view="preview" aria-pressed="false">Preview</button>
        </div>
        <div class="cv-editor-actions">
          <button type="button" class="btn-secondary" data-act="pdf">Print / PDF</button>
          <button type="button" class="btn-secondary" data-act="close">Close</button>
          <button type="button" class="btn-primary" data-act="save" id="cvSaveBtn">Save</button>
        </div>
      </div>
      <div class="cv-editor-body">
        <form class="cv-form" id="cvForm" novalidate aria-label="Resume details"></form>
        <div class="cv-preview-pane" id="cvPreview" role="region" aria-label="Preview of the resume" tabindex="0"></div>
      </div>
    </div>`;
  const form = document.getElementById("cvForm");
  form.addEventListener("input", onCvEditorInput);
  form.addEventListener("change", onCvEditorInput);
  form.addEventListener("click", onCvEditorClick);
  form.addEventListener("submit", (e)=>e.preventDefault());   // Enter in a field doesn't send anything
  root.querySelector(".cv-editor-bar").addEventListener("click", onCvEditorBarClick);
  // the contact links are for the PDF and the HTML file; in the preview a click would leave the page
  document.getElementById("cvPreview").addEventListener("click", (e)=>{ if(e.target.closest("a")) e.preventDefault(); });
  document.addEventListener("keydown", onCvEditorKeydown);
  window.addEventListener("resize", fitCvEditorPreview);
  window.addEventListener("beforeunload", onCvBeforeUnload);
  document.body.classList.add("cv-editing");
  renderCvEditorForm();
  renderCvEditorPreview();
  document.getElementById("cvf-name").focus();
}

function closeCvEditor(){
  if(!cvEd) return;
  if(cvEd.dirty && !confirm("You have unsaved changes. Close without saving them?")) return;
  const { opener, openerId } = cvEd;
  cvEd = null;
  document.getElementById("cvEditorRoot").innerHTML = "";
  document.removeEventListener("keydown", onCvEditorKeydown);
  window.removeEventListener("resize", fitCvEditorPreview);
  window.removeEventListener("beforeunload", onCvBeforeUnload);
  document.body.classList.remove("cv-editing");
  // back to the button that opened the editor; if the list was redrawn, to the same resume's Edit button
  const target = opener && document.contains(opener) ? opener
    : document.querySelector(`#cvList [data-action=edit][data-id="${openerId}"]`) || document.getElementById("addCvBtn");
  if(target) target.focus();
}

/* Reload or close the tab with unsaved changes: the browser asks first. */
function onCvBeforeUnload(e){
  if(cvEd && cvEd.dirty){ e.preventDefault(); e.returnValue = ""; }
}

function markCvDirty(){
  cvEd.dirty = true; cvEd.rev++;
  document.getElementById("cvSaveBtn").classList.add("needs-save");
  document.getElementById("cvEdStatus").textContent = "Unsaved changes";
}

/* Keyboard: Escape closes (asking first if something is unsaved), Ctrl+S saves, Tab stays inside. */
function onCvEditorKeydown(e){
  const ed = document.querySelector("#cvEditorRoot .cv-editor");
  if(!ed) return;
  if(e.key === "Escape"){ e.preventDefault(); closeCvEditor(); return; }
  if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s"){ e.preventDefault(); saveCvEditor(); return; }
  if(e.key !== "Tab") return;
  const items = [...ed.querySelectorAll("button, [href], input:not([type=file]), select, textarea, [tabindex='0']")]
    .filter(el => !el.disabled && el.offsetParent !== null);
  if(!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if(e.shiftKey && (document.activeElement === first || !ed.contains(document.activeElement))){ e.preventDefault(); last.focus(); }
  else if(!e.shiftKey && (document.activeElement === last || !ed.contains(document.activeElement))){ e.preventDefault(); first.focus(); }
}

function onCvEditorBarClick(e){
  const b = e.target.closest("button[data-act]");
  if(!b || !cvEd) return;
  const act = b.dataset.act;
  if(act === "save") saveCvEditor();
  else if(act === "close") closeCvEditor();
  else if(act === "pdf") printCv({ nume_versiune: cvEd.name, continut_json: cvEd.cv });   // what is on screen, saved or not
  else if(act === "view"){
    const ed = b.closest(".cv-editor");
    ed.dataset.view = b.dataset.view;
    ed.querySelectorAll("[data-act=view]").forEach(x=>x.setAttribute("aria-pressed", String(x === b)));
    if(b.dataset.view === "preview") fitCvEditorPreview();
  }
}

/* The form, drawn from cvEd.cv. Typing changes cvEd.cv and redraws only the preview; adding, moving or
   deleting redraws the form too, and focus goes to the control that follows from the action. */
function renderCvEditorForm(focusSel){
  const form = document.getElementById("cvForm");
  const cv = cvEd.cv, h = cv.header, L = MAX_LEN.cvLine;
  const scroll = form.scrollTop;
  const classic = cv.template !== "simple";   // Classic and Two columns have the photo and the colour accent
  const contact = CV_CONTACT_FIELDS.map(c=>`
          <div class="field"><label for="cvf-h-${c.key}">${c.label}</label>
            <input id="cvf-h-${c.key}" type="${c.type}" data-f="header.${c.key}" maxlength="${L}" placeholder="${c.placeholder}" value="${escapeHtml(h[c.key])}"></div>`).join("");
  form.innerHTML = `
    <fieldset class="cv-group"><legend>This version</legend>
      <div class="field"><label for="cvf-name">Version name (only you see it)</label>
        <input id="cvf-name" data-f="name" required maxlength="${MAX_LEN.versionName}" placeholder="e.g. QA, for Company X" value="${escapeHtml(cvEd.name)}"></div>
      <p class="cv-field-label" id="cvf-tpl-l">Format</p>
      <div class="cv-choice" role="radiogroup" aria-labelledby="cvf-tpl-l">
        ${CV_TEMPLATES.map(t=>`<label class="cv-choice-card"><input type="radio" name="cv-template" value="${t.key}" data-f="template" ${cv.template===t.key?"checked":""}>
          <span><span class="cv-choice-name">${t.label}</span><span class="cv-choice-hint">${t.hint}</span></span></label>`).join("")}
      </div>
      ${classic ? `<p class="cv-field-label" id="cvf-acc-l">Accent colour</p>
      <div class="cv-swatches" role="radiogroup" aria-labelledby="cvf-acc-l">
        ${CV_ACCENTS.map(a=>`<label class="cv-swatch-label"><input type="radio" name="cv-accent" value="${a.key}" data-f="accent" ${cv.accent===a.key?"checked":""}><span class="cv-swatch cv-swatch-${a.key}" aria-hidden="true"></span>${a.label}</label>`).join("")}
      </div>` : ""}
    </fieldset>
    <fieldset class="cv-group"><legend>Header</legend>
      <div class="form-grid">
        <div class="field full"><label for="cvf-h-name">Full name</label>
          <input id="cvf-h-name" data-f="header.name" maxlength="${L}" autocomplete="name" value="${escapeHtml(h.name)}"></div>
        <div class="field full"><label for="cvf-h-headline">Headline</label>
          <input id="cvf-h-headline" data-f="header.headline" maxlength="${L}" placeholder="e.g. QA Engineer" value="${escapeHtml(h.headline)}"></div>
        ${contact}
      </div>
      <p class="cv-hint">Every field is optional: leave out what this version doesn't need.</p>
      <div class="cv-photo-row">
        ${cv.photo ? `<img class="cv-photo-thumb" src="${escapeHtml(cv.photo)}" alt="Your photo">` : `<span class="cv-photo-thumb cv-photo-none" aria-hidden="true"></span>`}
        <input type="file" id="cvf-photo" accept="image/jpeg,image/png,image/webp" class="visually-hidden" tabindex="-1" aria-hidden="true">
        <button type="button" class="btn-secondary btn-small" data-act="photo-pick">${cv.photo ? "Change photo" : "Add photo"}</button>
        ${cv.photo ? `<button type="button" class="btn-danger btn-small" data-act="photo-remove">Remove photo</button>
        <label class="cv-check"><input type="checkbox" data-f="header.showPhoto" ${h.showPhoto?"checked":""}> Show the photo</label>` : ""}
      </div>
      <p class="cv-hint">${classic ? "The photo is made small (a square of 320 px) in your browser before it is saved. Only you can see it."
        : "The Simple format never shows a photo: software that reads resumes skips pictures."}</p>
    </fieldset>
    <fieldset class="cv-group"><legend>Sections</legend>
      <p class="cv-hint cv-hint-top">Printed in this order. Rename, hide, move or delete any of them; empty ones are left out.</p>
      ${cv.template === "two" ? `<p class="cv-hint cv-hint-top">Two columns: choose each section's column. Name, photo and contact details are always on the left.</p>` : ""}
      ${cv.sections.map((s,i)=>cvSectionFormHtml(s, i, cv.sections.length, cv.template === "two")).join("") || `<p class="cv-hint">No sections yet: add one below.</p>`}
      <div class="cv-add-row">
        <div class="field"><label for="cvf-add">Add a section</label>
          <select id="cvf-add">${CV_SECTION_PRESETS.map(p=>`<option value="${p.key}">${escapeHtml(p.label || p.title)}</option>`).join("")}</select></div>
        <button type="button" class="btn-secondary" data-act="sec-add" ${cv.sections.length >= CV_MAX.sections ? "disabled" : ""}>+ Add</button>
      </div>
      ${cv.sections.length >= CV_MAX.sections ? `<p class="cv-hint">A resume can have up to ${CV_MAX.sections} sections.</p>` : ""}
    </fieldset>`;
  form.scrollTop = scroll;
  if(focusSel){
    const el = form.querySelector(focusSel);
    if(el){ el.focus({ preventScroll:true }); el.scrollIntoView({ block:"nearest" }); }
  }
}

function cvSectionFormHtml(s, i, n, twoColumns){
  const p = `cvs-${i}`, t = escapeHtml(s.title.trim() || "this section");
  const col = cvSectionColumn(s);   // logic.js: the person's choice, or left for short lists, right for the rest
  const column = twoColumns ? `<div class="field cv-col-field"><label for="${p}-col">Column</label>
            <select id="${p}-col" data-s="${i}" data-k="column"><option value="side" ${col === "side" ? "selected" : ""}>Left</option><option value="main" ${col === "main" ? "selected" : ""}>Right</option></select></div>` : "";
  let body;
  if(s.type === "entries"){
    body = s.items.map((e,j)=>cvEntryFormHtml(e, i, j, s.items.length)).join("") +
      `<button type="button" class="btn-secondary btn-small" data-act="ent-add" data-s="${i}" ${s.items.length >= CV_MAX.entries ? "disabled" : ""}>+ Add entry</button>`;
  } else {
    const hint = s.type === "skills" ? "One line per group, e.g. “Testing: manual, exploratory, regression”. The part before “:” is printed in bold."
                                     : "Start a line with “-” to make it a bullet point. A blank line starts a new paragraph.";
    body = `<div class="field"><label for="${p}-text">Text</label>
      <textarea id="${p}-text" data-s="${i}" data-k="text" rows="${s.type === "skills" ? 4 : 5}" maxlength="${MAX_LEN.cvSection}" aria-describedby="${p}-hint">${escapeHtml(s.text)}</textarea></div>
      <p class="cv-hint" id="${p}-hint">${hint}</p>`;
  }
  return `
      <div class="cv-sec${s.hidden ? " is-hidden" : ""}">
        <div class="cv-sec-head">
          <div class="field"><label for="${p}-title">Section title</label>
            <input id="${p}-title" data-s="${i}" data-k="title" maxlength="${MAX_LEN.cvLine}" value="${escapeHtml(s.title)}"></div>
          ${column}
          <div class="cv-tools">
            <label class="cv-check"><input type="checkbox" data-s="${i}" data-k="show" ${s.hidden ? "" : "checked"}> Show</label>
            <button type="button" data-act="sec-up" data-s="${i}" ${i === 0 ? "disabled" : ""} aria-label="Move ${t} up" title="Move up">↑</button>
            <button type="button" data-act="sec-down" data-s="${i}" ${i === n - 1 ? "disabled" : ""} aria-label="Move ${t} down" title="Move down">↓</button>
            <button type="button" class="btn-danger" data-act="sec-del" data-s="${i}" aria-label="Delete ${t}" title="Delete section">✕</button>
          </div>
        </div>
        ${body}
      </div>`;
}

function cvEntryFormHtml(e, i, j, n){
  const p = `cve-${i}-${j}`, t = escapeHtml(e.title.trim() || `entry ${j + 1}`), L = MAX_LEN.cvLine;
  const input = (k, label, ph) => `<div class="field"><label for="${p}-${k}">${label}</label>
            <input id="${p}-${k}" data-s="${i}" data-e="${j}" data-k="${k}" maxlength="${L}" ${ph ? `placeholder="${ph}"` : ""} value="${escapeHtml(e[k])}"></div>`;
  return `
        <div class="cv-entry-card">
          <div class="form-grid">
            ${input("title", "Title / role", "e.g. QA Tester")}
            ${input("org", "Company / school", "")}
            ${input("period", "Period", "e.g. 2023 – Present")}
            ${input("location", "Location (optional)", "")}
            <div class="field full"><label for="${p}-bullets">Bullet points (one per line, optional)</label>
              <textarea id="${p}-bullets" data-s="${i}" data-e="${j}" data-k="bullets" rows="3" maxlength="${MAX_LEN.cvSection}">${escapeHtml(e.bullets)}</textarea></div>
          </div>
          <div class="cv-tools cv-entry-tools">
            <button type="button" data-act="ent-up" data-s="${i}" data-e="${j}" ${j === 0 ? "disabled" : ""} aria-label="Move ${t} up" title="Move up">↑</button>
            <button type="button" data-act="ent-down" data-s="${i}" data-e="${j}" ${j === n - 1 ? "disabled" : ""} aria-label="Move ${t} down" title="Move down">↓</button>
            <button type="button" class="btn-danger" data-act="ent-del" data-s="${i}" data-e="${j}" aria-label="Delete ${t}" title="Delete entry">✕</button>
          </div>
        </div>`;
}

/* Typing: the value goes into cvEd.cv and the preview is redrawn (once per frame). Text fields are read
   on "input", ticks and choices on "change". */
function onCvEditorInput(e){
  const el = e.target;
  if(!cvEd || !el.matches("input, textarea, select")) return;
  const choice = el.type === "checkbox" || el.type === "radio" || el.type === "file" || el.tagName === "SELECT";
  if((e.type === "input") === choice) return;
  if(el.type === "file"){ onCvPhotoChosen(el); return; }
  const cv = cvEd.cv;
  if(el.dataset.f){
    const path = el.dataset.f, value = el.type === "checkbox" ? el.checked : el.value;
    if(path === "name") cvEd.name = value;
    else if(path === "template"){
      cv.template = value;
      markCvDirty();
      renderCvEditorForm(`input[name=cv-template][value="${value}"]`);   // the accent and photo parts depend on the format
      renderCvEditorPreview();
      return;
    }
    else if(path === "accent") cv.accent = value;
    else if(path.startsWith("header.")) cv.header[path.slice(7)] = value;
  } else if(el.dataset.s !== undefined){
    const s = cv.sections[Number(el.dataset.s)];
    if(!s) return;
    if(el.dataset.e !== undefined){ const it = s.items[Number(el.dataset.e)]; if(it) it[el.dataset.k] = el.value; }
    else if(el.dataset.k === "show"){ s.hidden = !el.checked; el.closest(".cv-sec").classList.toggle("is-hidden", s.hidden); }
    else s[el.dataset.k] = el.value;
  } else return;
  markCvDirty();
  queueCvEditorPreview();
}

/* Buttons inside the form: add, move and delete sections and entries; the photo. */
function onCvEditorClick(e){
  const b = e.target.closest("button[data-act]");
  if(!b || !cvEd) return;
  const cv = cvEd.cv, secs = cv.sections, act = b.dataset.act;
  const i = Number(b.dataset.s), j = Number(b.dataset.e);
  const swap = (arr, a, c) => { [arr[a], arr[c]] = [arr[c], arr[a]]; };
  const hasText = (o) => Object.values(o).some(v => typeof v === "string" && v.trim());
  let focus = null;
  if(act === "photo-pick"){ document.getElementById("cvf-photo").click(); return; }
  if(act === "photo-remove"){ cv.photo = null; focus = "[data-act=photo-pick]"; }
  else if(act === "sec-add"){
    if(secs.length >= CV_MAX.sections) return;
    secs.push(newCvSection(document.getElementById("cvf-add").value));
    focus = `#cvs-${secs.length - 1}-title`;
  }
  else if(act === "sec-up" || act === "sec-down"){
    const to = act === "sec-up" ? i - 1 : i + 1;
    if(to < 0 || to >= secs.length) return;
    swap(secs, i, to);
    // the same button on the section's new place, or the other arrow when it reached the top or bottom
    focus = `[data-act=${(act === "sec-up" ? to > 0 : to < secs.length - 1) ? act : act === "sec-up" ? "sec-down" : "sec-up"}][data-s="${to}"]`;
  }
  else if(act === "sec-del"){
    const s = secs[i];
    const filled = s.type === "entries" ? s.items.some(hasText) : s.text.trim();
    if(filled && !confirm(`Delete the section “${s.title.trim() || "untitled"}” and its text?`)) return;
    secs.splice(i, 1);
    focus = secs.length ? `#cvs-${Math.min(i, secs.length - 1)}-title` : "#cvf-add";
  }
  else if(act === "ent-add"){
    const items = secs[i].items;
    if(items.length >= CV_MAX.entries) return;
    items.push(emptyEntry());
    focus = `#cve-${i}-${items.length - 1}-title`;
  }
  else if(act === "ent-up" || act === "ent-down"){
    const items = secs[i].items, to = act === "ent-up" ? j - 1 : j + 1;
    if(to < 0 || to >= items.length) return;
    swap(items, j, to);
    focus = `[data-act=${(act === "ent-up" ? to > 0 : to < items.length - 1) ? act : act === "ent-up" ? "ent-down" : "ent-up"}][data-s="${i}"][data-e="${to}"]`;
  }
  else if(act === "ent-del"){
    const items = secs[i].items;
    if(hasText(items[j]) && !confirm(`Delete “${items[j].title.trim() || "this entry"}”?`)) return;
    items.splice(j, 1);
    focus = items.length ? `#cve-${i}-${Math.min(j, items.length - 1)}-title` : `[data-act=ent-add][data-s="${i}"]`;
  }
  else return;
  markCvDirty();
  renderCvEditorForm(focus);
  renderCvEditorPreview();
}

/* The photo: made into a small square JPEG in the browser (about 30 KB as text), so the database keeps a
   thumbnail, not the original file. The crop keeps the upper part of a tall picture, where the face
   usually is; a transparent PNG gets a white background. */
async function shrinkCvPhoto(file){
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const sx = (bmp.width - side) / 2, sy = Math.max(0, (bmp.height - side) * 0.2);
  try{
    for(const [size, quality] of [[320, .85], [256, .8], [200, .72]]){
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, size, size);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bmp, sx, sy, side, side, 0, 0, size, size);
      const url = c.toDataURL("image/jpeg", quality);
      if(safePhoto(url)) return url;   // logic.js: the same check the page uses when it shows a photo
    }
  } finally { if(bmp.close) bmp.close(); }
  throw new Error("photo too large");
}

async function onCvPhotoChosen(input){
  const file = input.files && input.files[0];
  input.value = "";   // choosing the same file again still counts as a choice
  if(!file || !cvEd) return;
  if(!/^image\/(jpeg|png|webp)$/.test(file.type)){ toast("Choose a JPG, PNG or WebP picture.", true); return; }
  if(file.size > 15 * 1024 * 1024){ toast("That picture is over 15 MB. Choose a smaller one.", true); return; }
  const ed = cvEd;
  let photo;
  try{ photo = await shrinkCvPhoto(file); }
  catch(err){ toast("Couldn't read that picture. Try another one.", true); return; }
  if(cvEd !== ed) return;   // the editor was closed while the picture was being made small
  ed.cv.photo = photo;
  ed.cv.header.showPhoto = true;
  markCvDirty();
  renderCvEditorForm("[data-act=photo-pick]");
  renderCvEditorPreview();
}

function renderCvEditorPreview(){
  cvPreviewQueued = false;
  const pane = document.getElementById("cvPreview");
  if(!pane || !cvEd) return;
  pane.innerHTML = renderCvSheet(cvEd.cv);   // logic.js; escapes everything typed
  fitCvEditorPreview();
}
function queueCvEditorPreview(){
  if(cvPreviewQueued) return;
  cvPreviewQueued = true;
  requestAnimationFrame(renderCvEditorPreview);
}
/* The page is drawn at its real A4 width (210 mm ≈ 794 px) and zoomed out to fit the pane. */
function fitCvEditorPreview(){
  const pane = document.getElementById("cvPreview");
  const sheet = pane && pane.querySelector(".cv-sheet");
  if(!sheet || !pane.clientWidth) return;
  const pad = parseFloat(getComputedStyle(pane).paddingLeft) || 0;
  sheet.style.zoom = String(Math.max(.3, Math.min(1, (pane.clientWidth - 2 * pad) / 794)));
}

/* Save: the whole resume in continut_json. The old text columns (the six sections, and "continut" from
   the first version) are emptied, since an old resume's text now lives in its sections (cv_structured.sql).
   The editor stays open, so the person can go on. */
async function saveCvEditor(){
  // one save at a time: Ctrl+S pressed twice on a new resume would otherwise insert it twice
  if(!cvEd || cvEd.saving) return;
  const ed = cvEd, name = ed.name.trim();
  if(!name){ toast("Give this version a name first (only you see it).", true); document.getElementById("cvf-name").focus(); return; }
  const cv = normalizeCv(ed.cv);
  if(cvContentSize(cv) > MAX_LEN.cvContent){ toast("This resume is too large to save. Shorten some sections or remove the photo.", true); return; }
  const payload = { nume_versiune: name, continut_json: cv, updated_at: new Date().toISOString() };
  CV_FIELDS.forEach(f=>{ payload[f.key] = null; });
  // the first version's column exists only on databases that old (the live one); a row read from it has the key
  if(ed.row && "continut" in ed.row) payload.continut = null;
  const btn = document.getElementById("cvSaveBtn"), rev = ed.rev;
  btn.disabled = true;
  ed.saving = true;
  try{
    if(DEMO_MODE){
      if(ed.row) Object.assign(ed.row, payload);
      else { ed.row = { id:uid(), ...payload }; cvVersiuni.unshift(ed.row); }
    } else {
      const query = ed.row ? sb.from("cv_versiuni").update(payload).eq("id", ed.row.id).select().single()
                           : sb.from("cv_versiuni").insert({ ...payload, user_id: currentUser.id }).select().single();
      const { data, error } = await query;
      if(error){ toast(friendlySaveError(error), true); return; }   // a limit (text_limits.sql, row_limits.sql, cv_structured.sql) → a plain sentence
      ed.row = data;
      await loadCv();
    }
    ed.openerId = ed.row.id;
    renderCv();
    if(cvEd !== ed) return;   // closed meanwhile
    if(ed.rev === rev){       // nothing typed while it was saving
      ed.dirty = false;
      btn.classList.remove("needs-save");
      document.getElementById("cvEdStatus").textContent = "Saved";
    }
    document.getElementById("cvEdTitle").textContent = "Edit resume";
    toast(DEMO_MODE ? "Resume saved. (demo)" : "Resume saved.");
  } finally {
    ed.saving = false;
    if(document.contains(btn)) btn.disabled = false;
  }
}

/* ---- printing and the HTML file ---- */
/* "Print / PDF": the browser's print dialog with only the resume on an A4 page (styles.css hides the
   app while body has cv-printing); "Save as PDF" there makes the PDF. The page title becomes the
   resume's ("Ana Pop - CV"), which the browser offers as the file name. */
function printCv(row){
  const old = document.getElementById("cvPrintRoot");
  if(old) old.remove();
  const root = document.createElement("div");
  root.id = "cvPrintRoot";
  root.className = "cv-print-root";
  root.innerHTML = renderCvSheet(cvOf(row));
  document.body.appendChild(root);
  document.body.classList.add("cv-printing");
  const oldTitle = document.title;
  document.title = cvDocTitle(row);
  const done = ()=>{
    window.removeEventListener("afterprint", done);
    root.remove();
    document.body.classList.remove("cv-printing");
    document.title = oldTitle;
  };
  window.addEventListener("afterprint", done);
  const img = root.querySelector("img");
  Promise.resolve(img && img.decode ? img.decode().catch(()=>{}) : null).then(()=>window.print());
}

/* The rules of cv-templates.css, read from the page, to copy into the downloaded file. */
function cvTemplateCss(){
  const sheet = [...document.styleSheets].find(s => (s.href || "").split(/[?#]/)[0].endsWith("/cv-templates.css"));
  try{ return sheet ? [...sheet.cssRules].map(r=>r.cssText).join("\n") : ""; }
  catch(e){ return ""; }   // not readable (the page opened from disk): handled below
}

function downloadCvHtml(row){
  const css = cvTemplateCss();
  if(!css){ toast("Couldn't prepare the file: the resume styles didn't load. Reload the page and try again.", true); return; }
  const html = buildCvExportHtml(row, css);   // logic.js
  const blob = new Blob([html], { type:"text/html" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = cvExportFileName(row.nume_versiune);
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast("Resume saved as an HTML file. Open it in a browser to print it, or open it in Word.");
}

async function deleteCv(id){
  if(!confirm("Delete this resume version?")) return;
  if(DEMO_MODE){
    cvVersiuni = cvVersiuni.filter(cv=>cv.id!==id);
    toast("Resume deleted. (demo)");
    renderCv();
    return;
  }
  const { error } = await sb.from("cv_versiuni").delete().eq("id", id);
  if(error){ toast("Error: " + error.message, true); return; }
  toast("Resume deleted.");
  await loadCv();
  renderCv();
}

/* The list: each resume with its format, how many sections it shows, and the name and headline on it.
   Each row's buttons are described by its title (aria-describedby), so a screen reader says which
   resume "Edit" or "Delete" is for. */
function renderCv(){
  const el = document.getElementById("cvList");
  if(cvVersiuni.length === 0){
    el.innerHTML = `<div class="empty-state">No resumes yet. Create your first one with the button above.</div>`;
    return;
  }
  el.innerHTML = cvVersiuni.map((row, n)=>{
    const cv = cvOf(row);
    const format = (CV_TEMPLATES.find(t=>t.key===cv.template) || CV_TEMPLATES[0]).label;
    const shown = cv.sections.filter(s=>!s.hidden).length;
    const who = [cv.header.name, cv.header.headline].map(s=>s.trim()).filter(Boolean).join(" · ");
    const d = `aria-describedby="cvr-${n}"`, id = escapeHtml(row.id);
    return `
    <div class="row-item cv-row">
      <div class="row-main">
        <div class="row-title" id="cvr-${n}">${escapeHtml(row.nume_versiune)}</div>
        <div class="row-sub">${escapeHtml(format)} · ${shown} section${shown === 1 ? "" : "s"} · Updated ${new Date(row.updated_at).toLocaleDateString("en-US")}</div>
        ${who ? `<div class="cv-preview">${escapeHtml(who)}</div>` : ""}
      </div>
      <div class="row-actions">
        <button class="btn-primary" data-action="edit" data-id="${id}" ${d}>Edit</button>
        <button class="btn-secondary" data-action="pdf" data-id="${id}" ${d}>Print / PDF</button>
        <button class="btn-secondary" data-action="html" data-id="${id}" ${d}>HTML</button>
        <button class="btn-secondary" data-action="duplicate" data-id="${id}" ${d}>Duplicate</button>
        <button class="btn-danger" data-action="delete" data-id="${id}" ${d}>Delete</button>
      </div>
    </div>`;
  }).join("");
}

/* ---------------- Dashboard ---------------- */
function renderDashboard(){
  const stats = dashboardStats(aplicari, companii);   // the numbers: logic.js
  document.getElementById("statTotal").textContent = stats.total;
  document.getElementById("statCompanii").textContent = stats.companies;
  document.getElementById("statRate").textContent = stats.responseRate + "%";
  document.getElementById("statOferte").textContent = stats.offers;

  const barsEl = document.getElementById("statusBars");
  // The colour comes from a class in styles.css (bar-fill-<status>). The width is set below,
  // through the DOM: the CSP blocks style="" attributes inside HTML, not el.style.
  barsEl.innerHTML = STATUS_ORDER.map(s=>{
    const count = stats.statusCounts[s];
    const pct = (count/stats.maxStatusCount)*100;
    return `<div class="bar-row">
      <div class="bar-label">${STATUS_LABELS[s]}</div>
      <div class="bar-track"><div class="bar-fill bar-fill-${s}" data-pct="${pct}"></div></div>
      <div class="bar-count">${count}</div>
    </div>`;
  }).join("");
  barsEl.querySelectorAll(".bar-fill").forEach(el=>{ el.style.width = el.dataset.pct + "%"; });

  const top = stats.topCompanies;
  const topEl = document.getElementById("topCompanies");
  topEl.innerHTML = top.length
    ? top.map(([nume,count])=>`<div class="top-company"><span>${escapeHtml(nume)}</span><strong>${count}</strong></div>`).join("")
    : `<div class="empty-state">No data yet.</div>`;

  // Interviews: processes in progress and finished (with how they ended), interviews, upcoming, average rating
  const iv = interviewStats(aplicari, interviuri, todayISO());   // logic.js
  const ended = OUTCOMES.map(o=>`${o.label} ${iv.outcomes[o.key]}`).join(" · ");
  document.getElementById("interviewStats").innerHTML = iv.interviews || iv.inProgress || iv.finished ? `
    <div class="top-company"><span>Processes in progress</span><strong>${iv.inProgress}</strong></div>
    <div class="top-company"><span>Finished processes<span class="row-sub iv-ended">${ended}</span></span><strong>${iv.finished}</strong></div>
    <div class="top-company"><span>Interviews (upcoming)</span><strong>${iv.interviews} (${iv.upcoming})</strong></div>
    <div class="top-company"><span>Average rating</span><strong>${iv.avgRating === null ? "—" : iv.avgRating + "/5"}</strong></div>`
    : `<div class="empty-state">No interviews yet.</div>`;
}

// ===================== THEME =====================
// The light/dark buttons (login card and app header) switch the theme and save the choice in this
// browser; theme-init.js applies it before the page is drawn on the next visit. With nothing saved,
// the system setting decides (pickTheme in logic.js). aria-pressed says whether dark is on.
(function setUpThemeToggle(){
  const root = document.documentElement;
  const buttons = document.querySelectorAll(".theme-toggle");
  const isDark = ()=> root.getAttribute("data-theme") !== "light";
  const sync = ()=> buttons.forEach(b=> b.setAttribute("aria-pressed", String(isDark())));
  buttons.forEach(b=> b.addEventListener("click", ()=>{
    const next = isDark() ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try{ localStorage.setItem("jt-theme", next); }catch(e){ /* not saved (storage blocked): lasts this visit */ }
    sync();
  }));
  sync();
})();

// ===================== BACK TO TOP =====================
// Shown only when the page is long enough to need it (shouldShowToTop in logic.js): checked on
// scroll, on resize and whenever the page's height changes (companies or applications added,
// another tab, login). A click scrolls up (instantly with reduced motion) and puts keyboard focus
// on the first visible link or button, at the top.
(function setUpBackToTop(){
  const btn = document.getElementById("toTopBtn");
  if(!btn) return;
  let queued = false;
  const update = ()=>{
    queued = false;
    btn.classList.toggle("is-shown",
      shouldShowToTop(window.scrollY, window.innerHeight, document.documentElement.scrollHeight));
  };
  const queue = ()=>{ if(!queued){ queued = true; requestAnimationFrame(update); } };
  window.addEventListener("scroll", queue, { passive:true });
  window.addEventListener("resize", queue);
  if("ResizeObserver" in window) new ResizeObserver(queue).observe(document.body);
  btn.addEventListener("click", ()=>{
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top:0, behavior: reduce ? "auto" : "smooth" });
    const first = [...document.querySelectorAll("a[href], button:not([disabled])")]
      .find(el => el !== btn && el.offsetParent !== null);
    if(first) first.focus({ preventScroll:true });
  });
  update();
})();
