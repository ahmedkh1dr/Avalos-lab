/* =====================================================================
   AVALOS LAB — app
   Plain JavaScript, no build step.
   Two separate experiences, chosen at sign-in:
     • Student: Inicio · Practice · Homework · My progress
     • Teacher: Dashboard · Homework · Students · Papers
   Papers come from data/papers.js. Homework, scores and sign-ins live in
   the database behind /api (see api/).
   ===================================================================== */
(function () {
  "use strict";

  /* Papers = built-in ones (data/papers.js) + ones teachers uploaded (database) */
  const BUILT_IN_PAPERS = Array.isArray(window.AVALOS_PAPERS) ? window.AVALOS_PAPERS : [];
  let PAPERS = BUILT_IN_PAPERS.slice();
  function setPapers() {
    const up = (DB.papers || []).slice().sort((a, b) => (b.year || 0) - (a.year || 0) || (a.createdAt || "").localeCompare(b.createdAt || ""));
    PAPERS = [...BUILT_IN_PAPERS.filter((p) => !up.some((u) => u.id === p.id)), ...up];
  }
  const THEMES = window.AVALOS_THEMES || {};
  const READING_MINUTES = 5;
  const Auth = window.AvalosAuth;
  const api = Auth.api;

  const app = document.getElementById("app");
  let ME = null;
  const isTeacher = () => !!ME && ME.role === "teacher";

  /* Data from the server */
  const DB = { homework: [], attempts: [], hwDone: {}, students: [], teachers: [], maxTeachers: 3, year: null, yearSetAt: null, papers: [], removed: [] };
  const YEARS = [7, 8, 9, 10, 11, 12, 13];

  /* ------------------------------------------------------------------
     Helpers
  ------------------------------------------------------------------ */
  const esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const paperById = (id) => PAPERS.find((p) => p.id === id);
  const paperTitle = (id) => (paperById(id) || {}).title || "(removed paper)";
  /* iPhone / iPad (iPadOS reports itself as a Mac with touch) */
  const isAppleTouch = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const hwById = (id) => DB.homework.find((h) => h.id === id);
  const pct = (score, total) => (total ? Math.round((score / total) * 100) : 0);
  const avgPct = (list) => (list.length ? Math.round(list.reduce((t, a) => t + pct(a.score, a.total), 0) / list.length) : null);
  const fmtClock = (sec) => {
    sec = Math.max(0, Math.floor(sec));
    const m = Math.floor(sec / 60), s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };
  const parseDate = (d) => {
    if (!d) return null;
    const [y, m, day] = String(d).split("-").map(Number);
    return new Date(y, (m || 1) - 1, day || 1);
  };
  const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const fmtDate = (d, opts = { day: "numeric", month: "short", year: "numeric" }) => {
    if (!d) return "";
    const date = d instanceof Date ? d : (String(d).length <= 10 ? parseDate(d) : new Date(d));
    return date ? date.toLocaleDateString("en-GB", opts) : "";
  };
  const fmtWhen = (iso) => {
    if (!iso) return "–";
    const mins = Math.round((Date.now() - new Date(iso)) / 60000);
    if (mins < 2) return "just now";
    if (mins < 60) return `${mins} min ago`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `${hrs} h ago`;
    const days = Math.round(hrs / 24);
    if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
    return fmtDate(iso);
  };
  const daysUntil = (d) => Math.round((parseDate(d) - today()) / 86400000);
  const themeTags = (themes = []) =>
    themes.map((t) => `<span class="tag" title="${esc(THEMES[t] || "")}">Theme ${esc(t)}</span>`).join("");
  const byDueAsc = (a, b) => (a.due || "9999").localeCompare(b.due || "9999");

  function toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 2800);
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch (_) { /* ignore */ }
      ta.remove();
    }
    toast("Copied to clipboard ✓");
  }

  /* In-page dialog */
  function ask(msg, { okText = "OK" } = {}) {
    const modal = $("#modal"), yes = $("#modal-yes"), no = $("#modal-no");
    $("#modal-msg").textContent = msg;
    $("#modal-text").hidden = true;
    yes.textContent = okText;
    modal.hidden = false;
    yes.focus();
    return new Promise((resolve) => {
      const done = (v) => {
        modal.hidden = true;
        yes.onclick = no.onclick = modal.onclick = document.onkeydown = null;
        resolve(v);
      };
      yes.onclick = () => done(true);
      no.onclick = () => done(false);
      modal.onclick = (e) => { if (e.target === modal) done(false); };
      document.onkeydown = (e) => { if (e.key === "Escape") done(false); };
    });
  }

  /* ------------------------------------------------------------------
     Data
  ------------------------------------------------------------------ */
  let lastLoad = 0;
  async function loadData({ quiet = false } = {}) {
    const d = await api("data", { quiet401: quiet });
    lastLoad = Date.now();
    DB.homework = (d.homework || []).sort((a, b) => (b.set || "").localeCompare(a.set || "") || (b.createdAt || "").localeCompare(a.createdAt || ""));
    DB.attempts = (d.attempts || []).sort((a, b) => a.date.localeCompare(b.date));
    DB.hwDone = d.hwDone || {};
    DB.teachers = d.teachers || [];
    DB.year = d.year || null;
    DB.yearSetAt = d.yearSetAt || null;
    DB.removed = d.removed || [];
    DB.papers = d.papers || [];
    setPapers();
    DB.maxTeachers = d.maxTeachers || 3;
    DB.students = (d.students || []).map((s) => ({ ...s, attempts: (s.attempts || []).sort((a, b) => a.date.localeCompare(b.date)) }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }

  const attemptsFor = (paperId, list = DB.attempts) => list.filter((a) => a.paperId === paperId);
  function bestFor(paperId, list = DB.attempts) {
    const l = attemptsFor(paperId, list);
    return l.length ? l.reduce((b, a) => (pct(a.score, a.total) > pct(b.score, b.total) ? a : b)) : null;
  }
  /* Attempts that count for a piece of homework + paper:
     1. tries opened from that homework (the real homework attempts), or if there are none,
     2. tries done after it was set that weren't for another homework, in the right mode
        (exam-mode homework only counts exam-mode tries). */
  function hwAttempts(hw, pid, attempts) {
    const own = attempts.filter((a) => a.paperId === pid && a.hwId === hw.id);
    if (own.length) return own;
    const setD = parseDate(hw.set);
    return attempts.filter((a) => a.paperId === pid && !a.hwId && setD && new Date(a.date) >= setD && (hw.mode !== "exam" || a.mode === "exam"));
  }
  /* The score shown for homework = the FIRST counted try (their real go), plus how many tries */
  function hwResult(hw, pid, attempts) {
    const l = hwAttempts(hw, pid, attempts);
    return l.length ? { a: l[0], n: l.length } : null;
  }

  function hwStatus(hw, attempts = DB.attempts, hwDone = DB.hwDone) {
    const all = hw.paperIds || [];
    const ids = all.filter((pid) => paperById(pid)); // papers that still exist
    const donePapers = ids.filter((pid) => hwAttempts(hw, pid, attempts).length > 0);
    const manual = !!hwDone[hw.id];
    // If every paper in it was removed there's nothing left to do, so it counts as done.
    const done = manual || (ids.length > 0 ? donePapers.length === ids.length : all.length > 0);
    const d = hw.due ? daysUntil(hw.due) : null;
    let state = "open";
    if (done) state = "done";
    else if (d != null && d < 0) state = "overdue";
    else if (d != null && d <= 2) state = "soon";
    return { done, manual, donePapers, days: d, state };
  }

  /* Year groups */
  const hwIsFor = (hw, year) => !(hw.years && hw.years.length) || hw.years.includes(year);
  function yearsLabel(h) {
    const y = h.years || [];
    if (y.length === 1) return `Year ${y[0]}`;
    if (y.length > 1) return `Years ${y.slice(0, -1).join(", ")} & ${y[y.length - 1]}`;
    return h.group || "All years";
  }
  const yearTag = (h) => `<span class="tag year">${esc(yearsLabel(h))}</span>`;


  function updateBadge() {
    const b = document.getElementById("hw-badge");
    if (!b) return;
    const n = DB.homework.filter((h) => !hwStatus(h).done).length;
    b.textContent = n;
    b.hidden = n === 0;
  }

  /* ------------------------------------------------------------------
     Navigation (different for each role)
  ------------------------------------------------------------------ */
  const NAV = {
    student: [
      ["home", "Inicio"], ["practice", "Practice"],
      ["homework", `Homework <span class="badge" id="hw-badge" hidden></span>`], ["progress", "My progress"],
    ],
    teacher: [
      ["home", "Dashboard"], ["homework", "Homework"], ["students", "Students"], ["papers", "Papers"],
    ],
  };
  function buildNav() {
    $("#nav").innerHTML = NAV[ME.role].map(([k, label]) => `<a href="#${k}" data-nav="${k}">${label}</a>`).join("") + `
      <div class="nav-user"><strong>${esc(ME.name || ME.email)}</strong> · <span id="nav-role">${ME.role === "teacher" ? "Teacher" : "Student"}</span><br><small>${esc(ME.email)}</small></div>
      <button class="nav-signout" type="button">Sign out</button>`;
    $(".nav-signout").addEventListener("click", () => Auth.signOut());
  }

  /* ------------------------------------------------------------------
     Router
  ------------------------------------------------------------------ */
  let cleanup = null;
  let leaveGuard = null;   // set by pages where leaving would lose something; returns a message or null
  let uploadsRunning = 0;  // paper uploads still going (teacher)
  let currentHash = location.hash;
  let currentSection = "home";
  function route({ keepScroll = false } = {}) {
    if (cleanup) { try { cleanup(); } catch (e) { /* ignore */ } cleanup = null; }
    leaveGuard = null;
    currentHash = location.hash;
    // Hash names: #home, #practice, #paper-<id>, #hw<hwId>-paper-<paperId>, #homework, #progress, #students, #papers
    const raw = decodeURIComponent(location.hash.replace(/^#/, "")) || "home";
    let section = raw, paperId = null, hw = null, m;
    if ((m = raw.match(/^hw([a-z0-9]+)-paper-(.+)$/))) { section = "paper"; hw = hwById(m[1]) || null; paperId = m[2]; }
    else if ((m = raw.match(/^paper-(.+)$/))) { section = "paper"; paperId = m[1]; }

    currentSection = section;
    const navKey = section === "paper" ? (isTeacher() ? "papers" : "practice") : section;
    $$("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.nav === navKey));
    $("#nav").classList.remove("open");

    const routes = isTeacher()
      ? { home: renderTeacherHome, homework: renderTeacherHomework, students: renderStudents, papers: renderPapers, paper: () => renderPaper(paperId, null) }
      : { home: renderHome, practice: renderPractice, homework: renderHomework, progress: renderProgress, paper: () => renderPaper(paperId, hw) };
    (routes[section] || (() => renderNotFound()))();
    updateBadge();
    if (!keepScroll) window.scrollTo(0, 0);
  }

  /* Changing page with the menu or back button: ask first if something would be lost. */
  async function onHashChange() {
    if (document.body.classList.contains("onboarding")) return;
    const msg = leaveGuard && leaveGuard();
    if (msg) {
      const target = location.hash;
      history.replaceState(null, "", currentHash || "#home"); // put the address back while we ask
      if (!(await ask(msg, { okText: "Leave" }))) return;
      leaveGuard = null;
      if (location.hash !== target) { location.hash = target; return; } // → hashchange → route
    }
    route();
  }
  window.addEventListener("beforeunload", (e) => {
    if (Auth.leaving) return;
    if ((leaveGuard && leaveGuard()) || uploadsRunning > 0) { e.preventDefault(); e.returnValue = ""; }
  });
  Auth.beforeSignOut = async () => {
    const msg = (leaveGuard && leaveGuard()) || (uploadsRunning > 0 ? "Files are still uploading. If you sign out now, the paper won't be published." : null);
    return !msg || ask(msg + " Sign out anyway?", { okText: "Sign out" });
  };

  /* Keep data fresh: when the tab comes back into view (at most once a minute) and every
     10 minutes while it's open. Only pages with nothing typed/playing are redrawn. */
  async function refresh() {
    if (!ME || Date.now() - lastLoad < 60 * 1000) return;
    try { await loadData({ quiet: true }); } catch (e) { return; }
    const safe = isTeacher() ? ["home"] : ["home", "practice", "homework", "progress"];
    const busy = !$("#modal").hidden || document.body.classList.contains("onboarding") || (leaveGuard && leaveGuard());
    if (safe.includes(currentSection) && !busy && document.activeElement === document.body) route({ keepScroll: true });
    updateBadge();
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });
  setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 10 * 60 * 1000);

  function renderNotFound(msg) {
    app.innerHTML = `
      <div class="empty">
        <div class="icon">🤔</div>
        <h2>${esc(msg || "Página no encontrada")}</h2>
        <p>That page doesn't exist.</p>
        <a class="btn" href="#home">Back to start</a>
      </div>`;
  }

  /* ------------------------------------------------------------------
     Shared bits
  ------------------------------------------------------------------ */
  function paperCard(p) {
    const best = isTeacher() ? null : bestFor(p.id);
    const tries = isTeacher() ? 0 : attemptsFor(p.id).length;
    return `
      <a class="card paper-card" href="#paper-${esc(p.id)}">
        <div class="tags">
          <span class="tag dark">${esc(p.type || "Practice")}</span>
          ${p.year ? `<span class="tag">${esc(p.series ? p.series + " " : "")}${esc(p.year)}</span>` : ""}
          ${best ? `<span class="tag green">Best ${pct(best.score, best.total)}%</span>` : ""}
        </div>
        <h3>${esc(p.title)}</h3>
        <div class="meta">${(p.tracks || []).length} audio track${(p.tracks || []).length === 1 ? "" : "s"} · ${esc(p.totalMarks || "?")} marks · ${esc(p.timeMinutes || "?")} min</div>
        <div class="tags">${themeTags(p.themes)}</div>
        <div class="foot">
          <span class="muted">${isTeacher() ? `<code>${esc(p.id)}</code>` : tries ? `${tries} attempt${tries === 1 ? "" : "s"}` : "Not tried yet"}</span>
          <span style="color:var(--red);font-weight:600">${isTeacher() ? "Preview →" : "Practise →"}</span>
        </div>
      </a>`;
  }

  const noPapersEmpty = () => `
    <div class="empty">
      <div class="icon">🎧</div>
      <h2>No listening papers yet</h2>
      <p>Miss Avalos hasn't uploaded any listening practice yet — check back soon. ¡Hasta pronto!</p>
    </div>`;

  const dueTag = (s) => s.state === "done" ? `<span class="tag green">Done ✓</span>`
    : s.state === "overdue" ? `<span class="tag red">Overdue${s.days != null ? ` by ${-s.days} day${s.days === -1 ? "" : "s"}` : ""}</span>`
    : s.days === 0 ? `<span class="tag amber">Due today</span>`
    : s.state === "soon" ? `<span class="tag amber">Due in ${s.days} day${s.days === 1 ? "" : "s"}</span>`
    : s.days != null ? `<span class="tag">Due in ${s.days} days</span>` : "";

  const dateBlock = (d) => {
    const due = d ? parseDate(d) : null;
    return `<div class="hw-date">${due ? `<div class="d">${due.getDate()}</div><div class="m">${due.toLocaleDateString("en-GB", { month: "short" })}</div>` : `<div class="d">–</div><div class="m">no date</div>`}</div>`;
  };

  /* ==================================================================
     STUDENT
  ================================================================== */
  function renderHome() {
    const pending = DB.homework.map((h) => ({ h, s: hwStatus(h) })).filter((x) => !x.s.done).sort((a, b) => byDueAsc(a.h, b.h));
    const avg = avgPct(DB.attempts);
    const recent = PAPERS.slice().sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "")).slice(0, 3);

    app.innerHTML = `
      <section class="hero">
        <div class="eyebrow">Edexcel International GCSE · Spanish</div>
        <h1>¡Hola, ${esc(ME.firstName || "")}!</h1>
        <p>Practise your Paper 1 listening, check your answers against the mark schemes, and keep on top of the homework Miss Avalos sets.</p>
        <div class="row" style="margin-top:1.25rem">
          <a class="btn" href="#practice">Start practising</a>
          <a class="btn light" href="#homework">See homework${pending.length ? ` (${pending.length})` : ""}</a>
        </div>
      </section>

      <div class="stats">
        <div class="stat"><div class="num">${PAPERS.length}</div><div class="lbl">Listening papers</div></div>
        <div class="stat"><div class="num">${pending.length}</div><div class="lbl">Homework to do</div></div>
        <div class="stat"><div class="num">${DB.attempts.length}</div><div class="lbl">Your attempts</div></div>
        <div class="stat"><div class="num">${avg == null ? "–" : avg + "%"}</div><div class="lbl">Your average</div></div>
      </div>

      <div class="grid grid-2">
        <section class="card">
          <div class="row"><h2>📌 Homework</h2><span class="spacer"></span><a href="#homework" class="small">All homework →</a></div>
          ${pending.length ? pending.slice(0, 3).map(({ h, s }) => `
            <div class="hw-paper" style="margin-top:.6rem">
              <div><strong>${esc(h.title)}</strong><br><span class="small muted">${h.due ? "Due " + fmtDate(h.due) : "No due date"}</span></div>
              ${s.state === "overdue" ? `<span class="tag red">Overdue</span>` : s.state === "soon" ? `<span class="tag amber">Due soon</span>` : `<span class="tag">To do</span>`}
            </div>`).join("")
          : `<p class="muted" style="margin-top:.6rem">${DB.homework.length ? "All done — ¡muy bien! 🎉" : "No homework set right now."}</p>`}
        </section>

        <section class="card">
          <h2>🧭 How it works</h2>
          <ol class="steps" style="margin-top:.9rem">
            <li><strong>Pick a paper</strong> from <a href="#practice">Practice</a> and open the question paper.</li>
            <li><strong>Choose a mode:</strong> <em>Practice</em> (pause, rewind, slow down) or <em>Exam</em> (timed, limited plays — like the real thing).</li>
            <li><strong>Finish, then unlock the mark scheme</strong> and mark your own answers.</li>
            <li><strong>Save your score</strong> — Miss Avalos sees it automatically.</li>
          </ol>
        </section>
      </div>

      <section style="margin-top:1.75rem">
        <div class="row" style="margin-bottom:1rem"><h2>Latest papers</h2><span class="spacer"></span>${PAPERS.length ? `<a href="#practice" class="small">See all →</a>` : ""}</div>
        ${recent.length ? `<div class="grid grid-3">${recent.map(paperCard).join("")}</div>` : noPapersEmpty()}
      </section>`;
  }

  function renderPractice() {
    const years = [...new Set(PAPERS.map((p) => p.year).filter(Boolean))].sort((a, b) => b - a);
    const types = [...new Set(PAPERS.map((p) => p.type).filter(Boolean))];

    app.innerHTML = `
      <div class="page-head">
        <h1>Listening practice</h1>
        <p>Every Paper 1 listening Miss Avalos has added. Open one to play the audio, follow the question paper and check the mark scheme when you're done.</p>
      </div>
      ${PAPERS.length ? `
      <div class="filters">
        <div class="search"><input type="search" id="f-q" placeholder="Search papers…" aria-label="Search"></div>
        <select id="f-year" aria-label="Year"><option value="">All years</option>${years.map((y) => `<option>${esc(y)}</option>`).join("")}</select>
        <select id="f-theme" aria-label="Theme"><option value="">All themes</option>${Object.entries(THEMES).map(([k, v]) => `<option value="${k}">${k} — ${esc(v)}</option>`).join("")}</select>
        <select id="f-status" aria-label="Status"><option value="">Any status</option><option value="new">Not tried</option><option value="done">Tried</option>${types.map((t) => `<option value="type:${esc(t)}">${esc(t)}s</option>`).join("")}</select>
      </div>
      <div id="paper-grid" class="grid grid-3"></div>
      <div id="no-match" class="empty" hidden><div class="icon">🔍</div><p>No papers match those filters.</p></div>`
      : noPapersEmpty()}`;

    if (!PAPERS.length) return;
    const draw = () => {
      const q = $("#f-q").value.trim().toLowerCase();
      const y = $("#f-year").value, th = $("#f-theme").value, st = $("#f-status").value;
      const list = PAPERS.filter((p) => {
        if (q && !`${p.title} ${p.series} ${p.year} ${p.type}`.toLowerCase().includes(q)) return false;
        if (y && String(p.year) !== y) return false;
        if (th && !(p.themes || []).includes(th)) return false;
        if (st === "new" && attemptsFor(p.id).length) return false;
        if (st === "done" && !attemptsFor(p.id).length) return false;
        if (st.startsWith("type:") && p.type !== st.slice(5)) return false;
        return true;
      });
      $("#paper-grid").innerHTML = list.map(paperCard).join("");
      $("#no-match").hidden = list.length > 0;
    };
    ["#f-q", "#f-year", "#f-theme", "#f-status"].forEach((s) => $(s).addEventListener("input", draw));
    draw();
  }

  function renderHomework() {
    const list = DB.homework.map((h) => ({ h, s: hwStatus(h) }));
    const todo = list.filter((x) => !x.s.done).sort((a, b) => byDueAsc(a.h, b.h));
    const done = list.filter((x) => x.s.done).sort((a, b) => (b.h.due || "").localeCompare(a.h.due || ""));

    const item = ({ h, s }) => `
      <article class="card hw ${s.state}">
        ${dateBlock(h.due)}
        <div>
          <div class="tags" style="margin-bottom:.35rem">${dueTag(s)}<span class="tag">${h.mode === "practice" ? "🎯 Practice mode" : "⏱ Exam mode"}</span></div>
          <h3>${esc(h.title)}</h3>
          ${h.instructions ? `<p class="small" style="color:var(--ink-2)">${esc(h.instructions)}</p>` : ""}
          <p class="small muted" style="margin:0">${h.set ? `Set ${fmtDate(h.set)}` : ""}${h.set && h.due ? " · " : ""}${h.due ? `Due ${fmtDate(h.due, { weekday: "long", day: "numeric", month: "long" })}` : ""}</p>
          <div class="hw-papers">
            ${(h.paperIds || []).map((pid) => {
              const p = paperById(pid);
              const ok = s.donePapers.includes(pid);
              const r = hwResult(h, pid, DB.attempts);
              return p ? `
                <div class="hw-paper">
                  <span>${ok ? "✅ " : ""}${esc(p.title)}${r ? ` <span class="small muted">· ${r.a.score}/${r.a.total}${r.n > 1 ? ` (${r.n} tries)` : ""}</span>` : ` <span class="tag">Not done</span>`}</span>
                  <a class="btn sm ${ok ? "secondary" : ""}" href="#hw${esc(h.id)}-paper-${esc(pid)}">${ok ? "Redo" : "Start"}</a>
                </div>` : `<div class="hw-paper"><span class="muted">⚠ This paper was removed by your teacher</span></div>`;
            }).join("")}
          </div>
        </div>
        <div class="hw-actions stack">
          ${s.done && !s.manual ? "" : `<label class="check small"><input type="checkbox" data-done="${esc(h.id)}" ${s.manual ? "checked" : ""}> ${s.manual ? "Marked as done" : "Mark as done"}</label>`}
        </div>
      </article>`;

    app.innerHTML = `
      <div class="page-head">
        <h1>Homework</h1>
        <p>Listening homework set by Miss Avalos. Open a paper from here, mark it and save your score — she sees your results automatically.</p>
      </div>
      ${!DB.homework.length ? `
        <div class="empty">
          <div class="icon">📭</div>
          <h2>No homework set</h2>
          <p>Nothing to do right now — but you can always <a href="#practice">practise a listening</a>. 😉</p>
        </div>` : `
        <h2 style="margin-bottom:.9rem">To do <span class="muted">(${todo.length})</span></h2>
        <div class="stack">${todo.length ? todo.map(item).join("") : `<p class="muted">All caught up — ¡fenomenal! 🎉</p>`}</div>
        ${done.length ? `<h2 style="margin:2rem 0 .9rem">Completed <span class="muted">(${done.length})</span></h2><div class="stack">${done.map(item).join("")}</div>` : ""}`}`;

    $$("[data-done]").forEach((c) => c.addEventListener("change", async () => {
      const hwId = c.dataset.done, on = c.checked;
      c.disabled = true;
      try {
        await api("student", { method: "POST", body: { action: "hwDone", hwId, done: on } });
        if (on) DB.hwDone[hwId] = new Date().toISOString(); else delete DB.hwDone[hwId];
        renderHomework(); updateBadge();
      } catch (e) { c.checked = !on; c.disabled = false; toast(e.message); }
    }));
  }

  function renderProgress() {
    const atts = DB.attempts.slice().sort((a, b) => b.date.localeCompare(a.date));
    const avg = avgPct(atts);
    const best = atts.length ? Math.max(...atts.map((a) => pct(a.score, a.total))) : null;
    const papersDone = new Set(atts.map((a) => a.paperId).filter((pid) => paperById(pid))).size;
    const last12 = atts.slice(0, 12).reverse();
    const themeStats = Object.keys(THEMES).map((k) => {
      const rel = atts.filter((a) => ((paperById(a.paperId) || {}).themes || []).includes(k));
      return { k, n: rel.length, avg: avgPct(rel) };
    });

    app.innerHTML = `
      <div class="page-head">
        <h1>My progress</h1>
        <p>Your scores are saved to your account, so they're here on any device you sign in on. Miss Avalos can see them too.</p>
      </div>

      <div class="card year-card" style="margin-bottom:1.25rem">
        <div><span class="muted small">Your year group</span><br><strong class="year-big">${DB.year ? `Year ${DB.year}` : "Not set"}</strong></div>
        <span class="spacer"></span>
        <button class="btn secondary sm" id="change-year">Change year</button>
      </div>

      <div class="stats">
        <div class="stat"><div class="num">${atts.length}</div><div class="lbl">Attempts</div></div>
        <div class="stat"><div class="num">${papersDone}/${PAPERS.length}</div><div class="lbl">Papers tried</div></div>
        <div class="stat"><div class="num">${avg == null ? "–" : avg + "%"}</div><div class="lbl">Average</div></div>
        <div class="stat"><div class="num">${best == null ? "–" : best + "%"}</div><div class="lbl">Best</div></div>
      </div>

      ${atts.length ? `
      <div class="grid grid-2" style="margin-bottom:1.25rem">
        <div class="card">
          <h3>Last ${last12.length} attempt${last12.length === 1 ? "" : "s"}</h3>
          <div class="grade-chart" style="margin-top:1.5rem">
            ${last12.map((a) => `<div class="col" style="height:${Math.max(3, pct(a.score, a.total))}%" title="${esc(paperTitle(a.paperId))} — ${pct(a.score, a.total)}%"><span>${pct(a.score, a.total)}</span></div>`).join("")}
          </div>
        </div>
        <div class="card">
          <h3>By theme</h3>
          <table style="margin-top:.5rem"><tbody>
            ${themeStats.map((t) => `<tr><td><strong>${t.k}</strong> <span class="small muted">${esc(THEMES[t.k])}</span></td><td style="white-space:nowrap">${t.avg == null ? `<span class="muted small">no attempts</span>` : `<span class="bar-mini"><span style="width:${t.avg}%"></span></span>${t.avg}%`}</td></tr>`).join("")}
          </tbody></table>
        </div>
      </div>

      <div class="card" style="margin-bottom:1.25rem">
        <h3>All attempts</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Paper</th><th>Mode</th><th>Score</th><th>Time</th><th></th></tr></thead>
            <tbody>
              ${atts.map((a) => {
                const p = paperById(a.paperId);
                return `<tr>
                  <td>${fmtDate(a.date)}</td>
                  <td>${p ? `<a href="#paper-${esc(p.id)}">${esc(p.title)}</a>` : esc(paperTitle(a.paperId))}${a.hwId ? ` <span class="tag">HW</span>` : ""}</td>
                  <td>${a.mode === "exam" ? "⏱ Exam" : "🎯 Practice"}</td>
                  <td><span class="bar-mini"><span style="width:${pct(a.score, a.total)}%"></span></span>${a.score}/${a.total} (${pct(a.score, a.total)}%)</td>
                  <td>${a.seconds ? fmtClock(a.seconds) : "–"}</td>
                  <td><button class="btn ghost sm" data-del="${esc(a.id)}" title="Delete attempt">✕</button></td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
      <div class="row"><span class="spacer"></span><button class="btn ghost sm" id="reset" style="color:var(--red)">Delete all my scores</button></div>` : `
      <div class="empty">
        <div class="icon">📈</div>
        <h2>No attempts yet</h2>
        <p>Do a listening and save your score — your progress will appear here.</p>
        <a class="btn" href="#practice">Go to practice</a>
      </div>`}`;

    $("#change-year").addEventListener("click", () => renderYearPicker(false));
    $$("[data-del]").forEach((b) => b.addEventListener("click", async () => {
      if (!(await ask("Delete this attempt? Miss Avalos won't see it any more."))) return;
      try {
        await api("student", { method: "POST", body: { action: "deleteAttempt", id: b.dataset.del } });
        DB.attempts = DB.attempts.filter((a) => a.id !== b.dataset.del);
        renderProgress(); updateBadge();
      } catch (e) { toast(e.message); }
    }));
    const reset = $("#reset");
    if (reset) reset.addEventListener("click", async () => {
      if (!(await ask("Delete ALL your scores and homework ticks? This can't be undone.", { okText: "Delete all" }))) return;
      try {
        await api("student", { method: "POST", body: { action: "clear" } });
        DB.attempts = []; DB.hwDone = {};
        renderProgress(); updateBadge();
      } catch (e) { toast(e.message); }
    });
  }

  /* Year picker — shown after a student's first sign-in, and from My progress */
  /* Start of the school year (1 September). Students confirm their year again after it. */
  function schoolYearStart() {
    const d = new Date();
    return new Date(d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1, 8, 1);
  }
  function renderYearPicker(first, newSchoolYear = false) {
    if (cleanup) { try { cleanup(); } catch (e) { /* ignore */ } cleanup = null; }
    leaveGuard = null;
    document.body.classList.toggle("onboarding", !!first);
    const suggest = newSchoolYear && DB.year && DB.year < 13 ? DB.year + 1 : null;
    app.innerHTML = `
      <section class="year-picker card">
        <div class="year-emoji" aria-hidden="true">🎓</div>
        <h1>${newSchoolYear ? `¡Nuevo curso, ${esc(ME.firstName || "")}!` : first ? `¡Bienvenido/a, ${esc(ME.firstName || "")}!` : "Change your year group"}</h1>
        <p class="muted">${newSchoolYear ? `It's a new school year. You were in <strong>Year ${DB.year}</strong> — what year are you in now?` : "What year are you in? Miss Avalos sets homework by year group, so this makes sure you see the right homework."}</p>
        <div class="year-grid" role="group" aria-label="Year group">
          ${YEARS.map((y) => `<button class="year-btn ${(suggest ? suggest === y : DB.year === y) ? "on" : ""}" data-year="${y}"><span>Year</span><strong>${y}</strong></button>`).join("")}
        </div>
        ${first ? `<p class="small muted">You can change this later in <em>My progress</em>.</p>` : `<button class="btn ghost sm" id="year-cancel">Cancel</button>`}
      </section>`;
    $$("[data-year]").forEach((b) => b.addEventListener("click", async () => {
      const year = Number(b.dataset.year);
      $$("[data-year]").forEach((x) => (x.disabled = true));
      b.classList.add("on");
      try {
        await api("student", { method: "POST", body: { action: "setYear", year } });
        await loadData();
        updateYearPill();
        document.body.classList.remove("onboarding");
        toast(`Year ${year} saved ✓`);
        route(); // carries on to the page they opened (e.g. a homework link)
      } catch (e) {
        $$("[data-year]").forEach((x) => (x.disabled = false));
        toast(e.message);
      }
    }));
    const c = $("#year-cancel");
    if (c) c.addEventListener("click", route);
    window.scrollTo(0, 0);
  }
  function updateYearPill() {
    if (isTeacher()) return;
    const label = DB.year ? `Student · Year ${DB.year}` : "Student";
    const pill = $(".role-pill");
    if (pill) pill.textContent = label;
    const nr = $("#nav-role");
    if (nr) nr.textContent = label;
  }

  /* ==================================================================
     PAPER / PLAYER  (students practise; teachers preview)
  ================================================================== */
  /* How PDFs are shown:
       "frame"  – computers: the browser's own PDF viewer inside the page
       "viewer" – iPad / tablets (700px+): our PDF.js viewer beside the audio
                  (Safari only shows page 1 of a PDF inside a page)
       "links"  – phones: big buttons that open the PDF full-screen (above the audio) */
  function pdfMode() {
    const w = window.innerWidth;
    if (w < 700) return "links";
    if (isAppleTouch() || w <= 960) return window.AvalosPdf ? "viewer" : "links";
    return "frame";
  }

  function renderPaper(id, hw) {
    const p = paperById(id);
    if (!p) return renderNotFound("Paper not found");
    const preview = isTeacher();
    const tracks = p.tracks || [];
    const maxPlays = p.playsPerTrack || 2;
    const examMinutes = p.timeMinutes || 35;
    const readingMin = typeof p.readingMinutes === "number" ? p.readingMinutes : READING_MINUTES;
    const readSec = readingMin * 60;
    const totalExamSec = readSec + examMinutes * 60;
    const playsWord = (n) => `${n} play${n === 1 ? "" : "s"}`;

    const state = {
      mode: hw && hw.mode === "practice" ? "practice" : (hw ? "exam" : "practice"),
      started: false, finished: false, saved: false, elapsed: 0, base: 0, runStart: null,
      plays: tracks.map(() => 0), inPlay: tracks.map(() => false), speed: 1, timer: null,
    };
    const unlocked = () => preview || state.finished;
    const mode = pdfMode();

    /* Students get the mark scheme / transcript links from the server only when they unlock them. */
    const urls = { qp: p.questionPaper || "", ms: p.markScheme || "", tr: p.transcript || "" };
    const has = { qp: !!p.questionPaper, ms: !!(p.markScheme || p.hasMarkScheme), tr: !!(p.transcript || p.hasTranscript) };
    let linksReady = preview || !p.uploaded; // teacher previews and built-in papers already have them
    async function fetchLinks() {
      if (linksReady) return true;
      try {
        const r = await api("student", { method: "POST", body: { action: "unlock", paperId: p.id } });
        urls.ms = r.markScheme || ""; urls.tr = r.transcript || "";
        linksReady = true;
        return true;
      } catch (e) { toast("Couldn't open the mark scheme: " + e.message); return false; }
    }

    const audios = tracks.map((t) => { const a = new Audio(); a.preload = "metadata"; a.src = t.src; return a; });
    const LABEL = { qp: "Question paper", ms: "Mark scheme", tr: "Transcript" };
    const TAB = mode === "viewer" ? { ...LABEL, qp: "Questions" } : LABEL; // shorter tabs beside the audio on iPad
    const ICON = { qp: "📄", ms: "✅", tr: "📝" };
    const kinds = ["qp", "ms", ...(has.tr ? ["tr"] : [])];
    const isLocked = (k) => k !== "qp" && !unlocked();

    const back = preview ? ["#papers", "All papers"] : hw ? ["#homework", "Back to homework"] : ["#practice", "All papers"];
    app.innerHTML = `
      <div class="row small" style="margin-bottom:.75rem"><a href="${back[0]}">← ${back[1]}</a></div>
      ${preview ? `<div class="callout info" style="margin-bottom:1rem">👩‍🏫 <strong>Teacher preview.</strong> This is what students see. The mark scheme is unlocked for you and nothing you do here is saved.</div>` : ""}
      ${hw ? `<div class="callout info" style="margin-bottom:1rem">📌 <strong>Homework:</strong> ${esc(hw.title)}${hw.due ? ` · due <strong>${fmtDate(hw.due)}</strong>` : ""}${hw.instructions ? `<br><span>${esc(hw.instructions)}</span>` : ""}</div>` : ""}
      <div class="page-head">
        <div class="tags" style="margin-bottom:.5rem">
          <span class="tag dark">${esc(p.type || "Practice")}</span>
          ${p.year ? `<span class="tag">${esc(p.series || "")} ${esc(p.year)}</span>` : ""}
          <span class="tag">${esc(p.totalMarks || "?")} marks</span>
          ${themeTags(p.themes)}
        </div>
        <h1>${esc(p.title)}</h1>
        ${p.notes ? `<p>${esc(p.notes)}</p>` : ""}
      </div>

      <div class="player-layout mode-${mode}">
        <aside class="stack sticky">
          <div class="card stack">
            <div class="mode-switch" role="tablist" aria-label="Mode">
              <button data-mode="practice">🎯 Practice</button>
              <button data-mode="exam">⏱ Exam</button>
            </div>
            <p class="small muted" id="mode-desc"></p>
            <div class="timer" id="timer">
              <div><div class="phase" id="phase"></div><div class="clock" id="clock">00:00</div></div>
              <button class="btn light sm" id="start-btn">Start</button>
            </div>
            <div id="tracks">
              ${tracks.length ? tracks.map((t, i) => `
                <div class="track" data-i="${i}">
                  <div class="track-head">
                    <span class="track-title">${i + 1}. ${esc(t.label || "Track " + (i + 1))}</span>
                    <span class="plays" data-plays></span>
                  </div>
                  <div class="track-controls">
                    <button class="btn round" data-play aria-label="Play">▶</button>
                    <button class="btn ghost sm" data-back title="Back 5 seconds">↺5</button>
                    <div class="bar" data-bar><div class="fill"></div></div>
                    <span class="time" data-time>0:00 / –:––</span>
                  </div>
                  <div class="speed" data-speed>
                    ${[0.75, 0.9, 1, 1.25].map((s) => `<button data-rate="${s}" class="${s === 1 ? "on" : ""}">${s}×</button>`).join("")}
                  </div>
                  <div class="audio-missing" data-missing hidden>⚠ This recording couldn't be played. Check your connection and try again.</div>
                </div>`).join("") : `<p class="muted small">No audio has been added for this paper yet.</p>`}
            </div>
          </div>

          <div class="card stack" id="finish-card" ${preview ? "hidden" : ""}>
            <button class="btn dark" id="finish-btn" style="width:100%">✅ I've finished — unlock mark scheme</button>
            <div id="score-area" hidden>
              <h3>Mark your answers</h3>
              <p class="small muted">Use the mark scheme to mark yourself honestly, then save your score. Miss Avalos will see it.</p>
              <div class="score-box">
                <div class="score-input">
                  <input type="number" id="score" min="0" max="${esc(p.totalMarks || 999)}" step="1" inputmode="numeric" aria-label="Your score">
                  <span>/ ${esc(p.totalMarks || "?")}</span>
                </div>
                <button class="btn" id="save-score">Save score</button>
              </div>
              <div id="saved" style="margin-top:.75rem"></div>
            </div>
          </div>
        </aside>

        ${mode === "links" ? `
        <section class="card docs-card">
          <h3>Papers</h3>
          <div class="doc-list" id="doc-list"></div>
          <p class="small muted" style="margin:.7rem 0 0">PDFs open full-screen in a new tab. Come back to this tab for the audio.</p>
        </section>` : `
        <section class="card docs-card docs-${mode}">
          <div class="tabs" role="tablist">
            ${kinds.map((k) => `<button data-tab="${k}" class="${k === "qp" ? "on" : ""}">${ICON[k]} ${TAB[k]}</button>`).join("")}
          </div>
          <div id="doc-body"></div>
        </section>`}
      </div>`;

    /* ---- Papers panel ---- */
    let tab = "qp";
    let viewer = null;
    const lockedPanel = (k) => `
      <div class="locked-panel">
        <div class="icon">🔒</div>
        <h3>The ${LABEL[k].toLowerCase()} is locked</h3>
        <p class="muted">Finish the listening first — then press <strong>"I've finished"</strong> to unlock it.</p>
        <button class="btn secondary" data-peek>Unlock now anyway</button>
      </div>`;
    const missingPanel = (k) => `<div class="locked-panel"><div class="icon">📭</div><p>No ${LABEL[k].toLowerCase()} has been added for this paper.</p></div>`;
    const retryPanel = (k) => `<div class="locked-panel"><div class="icon">⚠️</div><p>The ${LABEL[k].toLowerCase()} couldn't be opened.</p><button class="btn secondary" data-retry>Try again</button></div>`;
    const openBtn = (k) => `<a class="btn secondary sm" href="${esc(urls[k])}" target="_blank" rel="noopener">Open full screen ↗</a>`;

    function drawDocs() {
      if (viewer) { viewer.destroy(); viewer = null; }
      if (mode === "links") {
        $("#doc-list").innerHTML = kinds.map((k) => {
          if (!has[k]) return `<div class="doc-btn missing"><span>📭</span><b>${LABEL[k]}</b><i>Not added</i></div>`;
          if (isLocked(k)) return `<button class="doc-btn locked" data-peek><span>🔒</span><b>${LABEL[k]}</b><i>Unlocks when you finish</i></button>`;
          if (!urls[k]) return `<button class="doc-btn locked" data-retry><span>⚠️</span><b>${LABEL[k]}</b><i>Tap to try again</i></button>`;
          return `<a class="doc-btn" href="${esc(urls[k])}" target="_blank" rel="noopener"><span>${ICON[k]}</span><b>${LABEL[k]}</b><i>Open ↗</i></a>`;
        }).join("");
      } else {
        $$(".docs-card .tabs button").forEach((b) => {
          const k = b.dataset.tab;
          b.classList.toggle("on", k === tab);
          b.textContent = `${isLocked(k) ? "🔒" : ICON[k]} ${TAB[k]}`;
        });
        const body = $("#doc-body");
        if (isLocked(tab)) body.innerHTML = lockedPanel(tab);
        else if (!has[tab]) body.innerHTML = missingPanel(tab);
        else if (!urls[tab]) body.innerHTML = retryPanel(tab);
        else if (mode === "frame") {
          body.innerHTML = `
            <div class="row" style="margin-bottom:.6rem"><span class="muted small">${LABEL[tab]}</span><span class="spacer"></span>${openBtn(tab)}</div>
            <iframe class="pdf-frame" src="${esc(urls[tab])}" title="${LABEL[tab]}"></iframe>`;
        } else {
          body.innerHTML = `
            <div class="row pdfv-tools">
              <button class="btn ghost sm" data-zoom="-0.25" aria-label="Zoom out">−</button>
              <button class="btn ghost sm" data-zoom="0.25" aria-label="Zoom in">＋</button>
              <span class="spacer"></span>${openBtn(tab)}
            </div>
            <div class="pdfv-box" id="pdfv-box"></div>`;
          const src = urls[tab];
          viewer = window.AvalosPdf.mount($("#pdfv-box"), src);
          const mine = viewer;
          viewer.ready.catch(() => {
            if (viewer !== mine) return;
            $("#pdfv-box").innerHTML = `<div class="locked-panel"><div class="icon">📄</div><p>This PDF can't be shown here.</p><a class="btn" href="${esc(src)}" target="_blank" rel="noopener">Open ${LABEL[tab].toLowerCase()} ↗</a></div>`;
          });
          $$("[data-zoom]", body).forEach((b) => b.addEventListener("click", () => viewer && viewer.zoom(Number(b.dataset.zoom))));
        }
      }
      $$(".docs-card [data-peek]").forEach((b) => b.addEventListener("click", () => finish(true)));
      $$(".docs-card [data-retry]").forEach((b) => b.addEventListener("click", async () => { if (await fetchLinks()) drawDocs(); }));
    }
    $$(".docs-card .tabs button").forEach((b) => b.addEventListener("click", () => { if (tab !== b.dataset.tab) { tab = b.dataset.tab; drawDocs(); } }));

    /* ---- Timer ---- */
    function drawTimer() {
      const clock = $("#clock"), phase = $("#phase"), t = $("#timer"), btn = $("#start-btn");
      t.classList.remove("warn");
      if (state.mode === "exam") {
        const left = totalExamSec - state.elapsed;
        if (!state.started) { phase.textContent = `${readingMin ? `Reading time ${readingMin} min + ` : ""}${examMinutes} min`; clock.textContent = fmtClock(totalExamSec); }
        else if (state.elapsed < readSec) { phase.textContent = "Reading time — read the questions"; clock.textContent = fmtClock(readSec - state.elapsed); }
        else { phase.textContent = left > 0 ? "Exam time remaining" : "Time's up!"; clock.textContent = fmtClock(left); if (left <= 300) t.classList.add("warn"); }
        btn.textContent = state.finished ? "Finished" : state.started ? (state.elapsed < readSec ? "Skip reading" : "Running") : "Start exam";
        btn.disabled = state.finished || (state.started && state.elapsed >= readSec);
      } else {
        phase.textContent = state.started ? "Time spent" : "Stopwatch";
        clock.textContent = fmtClock(state.elapsed);
        btn.textContent = state.timer ? "Pause" : state.started ? "Resume" : "Start";
        btn.disabled = state.finished;
      }
    }
    const runningMs = () => state.base + (state.runStart ? Date.now() - state.runStart : 0);
    function tick() {
      state.elapsed = Math.floor(runningMs() / 1000);
      if (state.mode === "exam" && state.elapsed >= totalExamSec) {
        stopTimer(); drawTimer();
        toast("⏰ Time's up! Put your pen down.");
        finish(false);
        return;
      }
      drawTimer(); drawTracks();
    }
    function startTimer() {
      if (state.timer || state.finished) return;
      state.started = true;
      state.runStart = Date.now();
      state.timer = setInterval(tick, 500);
      drawTimer(); drawTracks();
    }
    function stopTimer() {
      if (state.runStart) { state.base += Date.now() - state.runStart; state.runStart = null; }
      clearInterval(state.timer); state.timer = null;
      state.elapsed = Math.floor(state.base / 1000);
    }
    // Catch up straight away when the student comes back to the tab/app
    const onVisible = () => { if (state.timer && document.visibilityState === "visible") tick(); };
    document.addEventListener("visibilitychange", onVisible);

    $("#start-btn").addEventListener("click", () => {
      if (state.mode === "exam") {
        if (!state.started) startTimer();
        else if (state.elapsed < readSec) { stopTimer(); state.base = readSec * 1000; startTimer(); tick(); }
      } else {
        if (state.timer) stopTimer(); else startTimer();
        drawTimer();
      }
    });

    /* ---- Mode ---- */
    async function setMode(m, force) {
      if (m === state.mode && !force) return;
      if (!force && (state.started || state.plays.some(Boolean)) &&
        !(await ask("Switching mode restarts this attempt (timer and play counts). Continue?"))) return;
      state.mode = m;
      stopTimer();
      audios.forEach((a) => { a.pause(); try { a.currentTime = 0; } catch (e) { /* ignore */ } a.playbackRate = 1; });
      Object.assign(state, { started: false, finished: false, saved: false, elapsed: 0, base: 0, runStart: null, speed: 1 });
      state.plays = tracks.map(() => 0);
      state.inPlay = tracks.map(() => false);
      $$("[data-rate]").forEach((x) => x.classList.toggle("on", Number(x.dataset.rate) === 1));
      $$(".mode-switch button").forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
      $("#mode-desc").innerHTML = m === "exam"
        ? `Like the real exam: ${readingMin ? `${readingMin} min reading time, then ` : ""}${examMinutes} min. Each recording plays <strong>${playsWord(maxPlays)}</strong> at most — you can pause, but not rewind or change the speed.`
        : "Take your time: pause, rewind, slow the audio down and replay as often as you like.";
      $("#finish-btn").hidden = false;
      $("#score-area").hidden = true;
      $("#saved").innerHTML = "";
      $("#save-score").disabled = false;
      $("#save-score").textContent = "Save score";
      tab = "qp";
      drawDocs(); drawTimer(); drawTracks();
    }
    $$(".mode-switch button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));

    /* ---- Tracks ----
       A "play" is counted when a recording starts from the beginning. Pausing and
       carrying on is the same play, so pausing never uses up a play or locks you out. */
    function drawTracks() {
      const exam = state.mode === "exam";
      const lockedForReading = exam && (!state.started || state.elapsed < readSec);
      $$(".track").forEach((el) => {
        const i = Number(el.dataset.i), a = audios[i];
        const used = state.plays[i];
        const out = exam && used >= maxPlays && !state.inPlay[i];
        const playing = !a.paused && !a.ended;
        el.classList.toggle("playing", playing);
        const plays = $("[data-plays]", el);
        plays.textContent = exam ? `${Math.min(used, maxPlays)} / ${playsWord(maxPlays)}` : used ? `Played ${used}×` : "";
        plays.hidden = !exam && !used;
        plays.classList.toggle("out", out);
        const btn = $("[data-play]", el);
        btn.textContent = playing ? "❚❚" : "▶";
        btn.setAttribute("aria-label", playing ? "Pause" : state.inPlay[i] ? "Carry on" : "Play");
        btn.disabled = (out || lockedForReading || (state.finished && exam)) && !playing;
        btn.title = lockedForReading ? (state.started ? "Reading time — the recordings start after it" : "Start the exam first") : out ? "No plays left" : "";
        $("[data-back]", el).hidden = exam;
        $("[data-speed]", el).hidden = exam;
        $("[data-bar]", el).classList.toggle("locked", exam);
        const dur = isFinite(a.duration) ? a.duration : 0;
        $(".fill", el).style.width = dur ? `${(a.currentTime / dur) * 100}%` : "0%";
        $("[data-time]", el).textContent = `${fmtClock(a.currentTime).replace(/^0/, "")} / ${dur ? fmtClock(dur).replace(/^0/, "") : "–:––"}`;
      });
    }

    audios.forEach((a, i) => {
      ["timeupdate", "loadedmetadata", "pause"].forEach((ev) => a.addEventListener(ev, drawTracks));
      a.addEventListener("ended", () => { state.inPlay[i] = false; drawTracks(); });
      a.addEventListener("error", () => { const el = $(`.track[data-i="${i}"] [data-missing]`); if (el) el.hidden = false; });
    });

    $$(".track").forEach((el) => {
      const i = Number(el.dataset.i), a = audios[i];
      $("[data-play]", el).addEventListener("click", () => {
        if (!a.paused && !a.ended) { a.pause(); return; }
        const exam = state.mode === "exam";
        const fresh = !state.inPlay[i]; // starting a new play (not carrying on after a pause)
        if (exam && fresh && state.plays[i] >= maxPlays) return;
        audios.forEach((o, j) => { if (j !== i) o.pause(); });
        if (fresh) {
          if (a.ended || exam) { try { a.currentTime = 0; } catch (e) { /* ignore */ } }
          state.plays[i] += 1;
          state.inPlay[i] = true;
        }
        a.playbackRate = exam ? 1 : state.speed;
        if (!state.started && !exam) startTimer();
        $("[data-missing]", el).hidden = true;
        a.play().catch(() => {
          if (fresh) { state.plays[i] -= 1; state.inPlay[i] = false; }
          $("[data-missing]", el).hidden = false;
          drawTracks();
        });
        drawTracks();
      });
      $("[data-back]", el).addEventListener("click", () => { a.currentTime = Math.max(0, a.currentTime - 5); drawTracks(); });
      $("[data-bar]", el).addEventListener("click", (e) => {
        if (state.mode === "exam" || !isFinite(a.duration)) return;
        const r = e.currentTarget.getBoundingClientRect();
        a.currentTime = ((e.clientX - r.left) / r.width) * a.duration;
        drawTracks();
      });
      $$("[data-rate]", el).forEach((b) => b.addEventListener("click", () => {
        state.speed = Number(b.dataset.rate);
        audios.forEach((o) => (o.playbackRate = state.speed));
        $$("[data-rate]").forEach((x) => x.classList.toggle("on", Number(x.dataset.rate) === state.speed));
      }));
    });

    /* ---- Finish & score (students) ---- */
    async function finish(early) {
      if (state.finished) return;
      if (early && !(await ask("Unlock the mark scheme now? Try to finish the listening first — no peeking! 👀"))) return;
      state.finished = true;
      stopTimer();
      audios.forEach((a) => a.pause());
      $("#finish-btn").hidden = true;
      $("#score-area").hidden = preview;
      drawTimer(); drawTracks();
      await fetchLinks();
      if (has.ms) tab = "ms";
      drawDocs();
      if (!preview && mode === "frame") $("#score").focus({ preventScroll: true });
    }
    $("#finish-btn").addEventListener("click", () => finish(false));

    $("#save-score").addEventListener("click", async () => {
      const total = Number(p.totalMarks) || 0;
      const v = $("#score").value.trim(), score = Number(v);
      if (v === "" || !Number.isInteger(score) || score < 0 || (total && score > total)) {
        toast(`Enter a whole number from 0 to ${total || "the total"}`);
        $("#score").focus();
        return;
      }
      const btn = $("#save-score");
      btn.disabled = true; btn.textContent = "Saving…";
      try {
        const out = await api("student", { method: "POST", body: {
          action: "attempt", paperId: p.id, hwId: hw ? hw.id : null, score, total,
          mode: state.mode, seconds: state.elapsed, plays: state.plays.slice(),
        } });
        DB.attempts.push(out.attempt);
      } catch (e) {
        btn.disabled = false; btn.textContent = "Save score";
        toast(e.message);
        return;
      }
      state.saved = true;
      btn.textContent = "Saved ✓";
      const percentage = pct(score, total);
      const msg = percentage >= 80 ? "¡Excelente! 🌟" : percentage >= 60 ? "¡Muy bien! 👏" : percentage >= 40 ? "¡Buen trabajo! Keep going 💪" : "¡Ánimo! Every attempt helps 🙌";
      $("#saved").innerHTML = `
        <div class="result">
          <div class="big">${score}/${total} · ${percentage}%</div>
          <div>${msg}</div>
          ${hw ? `<div class="small" style="margin-top:.3rem">Sent to Miss Avalos with your homework ✓</div>` : ""}
        </div>
        <div class="row" style="margin-top:.6rem">
          <a class="btn secondary sm" href="${hw ? "#homework" : "#progress"}">${hw ? "Back to homework" : "My progress"}</a>
          <button class="btn ghost sm" id="again">Try again</button>
        </div>`;
      updateBadge();
      $("#again").addEventListener("click", () => setMode(state.mode, true));
      toast("Score saved ✓");
    });

    setMode(state.mode, true);

    // Leaving (menu, back button, reload, sign out) asks first if an attempt would be lost
    leaveGuard = () => (preview || state.saved || !(state.started || state.plays.some(Boolean) || state.finished)) ? null
      : state.finished ? "You haven't saved your score yet. Leave this paper anyway? Your score won't be saved."
      : "Your attempt is still in progress. Leave this paper? The timer and plays will be lost.";

    cleanup = () => {
      stopTimer();
      document.removeEventListener("visibilitychange", onVisible);
      if (viewer) { viewer.destroy(); viewer = null; }
      audios.forEach((a) => { a.pause(); a.removeAttribute("src"); a.load(); });
    };
  }

  /* ==================================================================
     TEACHER
  ================================================================== */
  function hwCompletion(hw) {
    const rows = DB.students.filter((s) => hwIsFor(hw, s.year)).map((s) => ({ s, st: hwStatus(hw, s.attempts, s.hwDone || {}) }));
    return { rows, done: rows.filter((r) => r.st.done).length, total: rows.length };
  }

  const progressBar = (n, total) => `
    <div class="completion"><div class="completion-bar"><span style="width:${total ? Math.round((n / total) * 100) : 0}%"></span></div>
    <span class="small"><strong>${n}</strong>/${total} done</span></div>`;

  const teacherName = (email) => { const t = DB.teachers.find((x) => x.email === email); return t ? (t.firstName || t.name || email) : email; };
  const canDelete = (item) => !item.createdBy || item.createdBy === ME.email;
  const initial = (s) => esc(String(s.firstName || s.name || s.email || "?")[0].toUpperCase());
  const avatar = (s) => `<span class="avatar sm">${s.picture ? `<img src="${esc(s.picture)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}<b>${initial(s)}</b></span>`;

  function renderTeacherHome() {
    const allAtts = DB.students.flatMap((s) => s.attempts.map((a) => ({ ...a, student: s })));
    const weekAgo = Date.now() - 7 * 86400000;
    const thisWeek = allAtts.filter((a) => new Date(a.date) >= weekAgo);
    const active = DB.homework.filter((h) => !h.due || daysUntil(h.due) >= 0).sort(byDueAsc);
    const recent = allAtts.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
    const avg = avgPct(allAtts);

    app.innerHTML = `
      <section class="hero teacher">
        <div class="eyebrow">Teacher dashboard</div>
        <h1>¡Hola, ${esc(ME.firstName || "")}!</h1>
        <p>Set listening homework, see who's done it and how your class is getting on.</p>
        <div class="row" style="margin-top:1.25rem">
          <a class="btn" href="#homework">＋ Set homework</a>
          <a class="btn light" href="#students">View students</a>
        </div>
      </section>

      <div class="stats">
        <div class="stat"><div class="num">${DB.students.length}</div><div class="lbl">Students signed up</div></div>
        <div class="stat"><div class="num">${active.length}</div><div class="lbl">Active homework</div></div>
        <div class="stat"><div class="num">${thisWeek.length}</div><div class="lbl">Attempts this week</div></div>
        <div class="stat"><div class="num">${avg == null ? "–" : avg + "%"}</div><div class="lbl">Class average</div></div>
      </div>

      <div class="grid grid-2">
        <section class="card">
          <div class="row"><h2>📌 Active homework</h2><span class="spacer"></span><a href="#homework" class="small">Manage →</a></div>
          ${active.length ? active.slice(0, 5).map((h) => { const c = hwCompletion(h); return `
            <div class="hw-paper" style="margin-top:.6rem;flex-wrap:wrap">
              <div><strong>${esc(h.title)}</strong><br><span class="small muted">${h.due ? "Due " + fmtDate(h.due) : "No due date"} · ${esc(yearsLabel(h))}</span></div>
              ${progressBar(c.done, c.total)}
            </div>`; }).join("")
          : `<p class="muted" style="margin-top:.6rem">No active homework. <a href="#homework">Set some →</a></p>`}
        </section>

        <section class="card">
          <h2>🕒 Recent activity</h2>
          ${recent.length ? `<div class="activity">${recent.map((a) => `
            <div class="activity-row">
              ${avatar(a.student)}
              <div><strong>${esc(a.student.name)}</strong> scored <strong>${a.score}/${a.total}</strong> (${pct(a.score, a.total)}%)<br>
              <span class="small muted">${esc(paperTitle(a.paperId))} · ${a.mode === "exam" ? "exam" : "practice"} mode · ${fmtWhen(a.date)}${a.hwId ? " · homework" : ""}</span></div>
            </div>`).join("")}</div>`
          : `<p class="muted" style="margin-top:.6rem">Nothing yet. When students save a score it shows up here.</p>`}
        </section>
      </div>

      <section class="card" style="margin-top:1.25rem">
        <div class="row"><h2>👩‍🏫 Teachers</h2><span class="spacer"></span><span class="tag ${DB.teachers.length >= DB.maxTeachers ? "amber" : ""}">${DB.teachers.length} of ${DB.maxTeachers} places used</span></div>
        <div class="teacher-seats">
          ${DB.teachers.map((t) => `<div class="activity-row">${avatar(t)}<div><strong>${esc(t.name)}</strong>${t.email === ME.email ? ` <span class="tag">You</span>` : ""}<br><span class="small muted email">${esc(t.email)}</span></div></div>`).join("")}
          ${Array.from({ length: Math.max(0, DB.maxTeachers - DB.teachers.length) }, () => `<div class="activity-row seat-free"><span class="avatar sm"><b>＋</b></span><div><span class="muted">Free place</span><br><span class="small muted">A new teacher takes it by signing in as a teacher with the teacher code</span></div></div>`).join("")}
        </div>
      </section>

      ${!DB.students.length ? `
      <div class="callout info" style="margin-top:1.25rem">
        <strong>Get your class started:</strong> share <a href="https://avalos-lab.vercel.app" target="_blank" rel="noopener">avalos-lab.vercel.app</a> with them. They choose <em>"I'm a student"</em> and sign in with Google — then they appear under <a href="#students">Students</a>.
        <button class="btn secondary sm" id="copy-link" style="margin-left:.5rem">Copy link</button>
      </div>` : ""}`;

    const cl = $("#copy-link");
    if (cl) cl.addEventListener("click", () => copyText("https://avalos-lab.vercel.app"));
  }

  function renderTeacherHomework() {
    // Editing an existing piece of homework? (only your own)
    let editing = renderTeacherHomework.editing ? hwById(renderTeacherHomework.editing) : null;
    if (editing && !canDelete(editing)) editing = null;
    renderTeacherHomework.editing = editing ? editing.id : null;
    const f = editing || {};
    const set = f.set || isoDay(new Date());
    const due = editing ? (f.due || "") : isoDay(new Date(Date.now() + 7 * 86400000));
    const list = DB.homework.slice().sort((a, b) => {
      const ao = a.due && daysUntil(a.due) < 0, bo = b.due && daysUntil(b.due) < 0;
      return ao === bo ? byDueAsc(a, b) * (ao ? -1 : 1) : ao ? 1 : -1;
    });

    const resultsTable = (h) => {
      const c = hwCompletion(h);
      if (!c.total) return `<p class="small muted">${h.years && h.years.length ? `No students in ${esc(yearsLabel(h))} have signed up yet.` : "No students have signed up yet."}</p>`;
      return `
        <div class="table-wrap"><table class="results">
          <thead><tr><th>Student</th><th>Status</th>${(h.paperIds || []).map((pid) => `<th class="paper-col" title="${esc(paperTitle(pid))}"><span>${esc(paperTitle(pid))}</span></th>`).join("")}</tr></thead>
          <tbody>${c.rows.sort((a, b) => Number(a.st.done) - Number(b.st.done)).map(({ s, st }) => `
            <tr>
              <td><div class="row" style="gap:.5rem;flex-wrap:nowrap">${avatar(s)}<span>${esc(s.name)}<br><span class="small muted email">${esc(s.email)}</span></span></div></td>
              <td>${st.done ? (st.manual && st.donePapers.length < (h.paperIds || []).filter((pid) => paperById(pid)).length ? `<span class="tag amber">Ticked done</span>` : `<span class="tag green">Done</span>`) : st.state === "overdue" ? `<span class="tag red">Missing</span>` : `<span class="tag">Not yet</span>`}</td>
              ${(h.paperIds || []).map((pid) => { const r = hwResult(h, pid, s.attempts); if (!r) return `<td><span class="muted">—</span></td>`; const a = r.a; return `<td><strong>${a.score}/${a.total}</strong> <span class="small muted">${pct(a.score, a.total)}% · ${fmtDate(a.date, { day: "numeric", month: "short" })}${a.mode !== (h.mode || "exam") ? ` · ${a.mode} mode` : ""}${r.n > 1 ? ` · ${r.n} tries` : ""}</span></td>`; }).join("")}
            </tr>`).join("")}
          </tbody></table></div>`;
    };

    app.innerHTML = `
      <div class="page-head">
        <h1>Homework</h1>
        <p>Set listening homework for your students and see who has done it. Students can't create or change homework.</p>
      </div>

      <div class="teacher-layout">
        <section class="card form-card ${editing ? "editing" : ""}" id="hw-form-card">
          <h2>${editing ? "✏️ Edit homework" : "＋ Set new homework"}</h2>
          ${editing ? `<p class="small muted">Changes show up for students straight away. Their scores stay linked to this homework.</p>` : ""}
          <form id="hw-form" novalidate>
            <div class="field"><label for="hw-title">Title</label><input type="text" id="hw-title" maxlength="140" placeholder="e.g. Paper 1 practice — exam conditions" value="${esc(f.title || "")}" required></div>
            <div class="form-grid">
              <div class="field"><label for="hw-set">Date set</label><input type="date" id="hw-set" value="${esc(set)}"></div>
              <div class="field"><label for="hw-due">Due date</label><input type="date" id="hw-due" value="${esc(due)}"></div>
            </div>
            <div class="field">
              <label>Who is it for?</label>
              <div class="year-chips" role="group" aria-label="Year groups">
                ${YEARS.map((y) => { const n = DB.students.filter((s) => s.year === y).length; return `<label class="year-chip"><input type="checkbox" value="${y}" data-hwyear ${(f.years || []).includes(y) ? "checked" : ""}><span>Year ${y}<small>${n} student${n === 1 ? "" : "s"}</small></span></label>`; }).join("")}
              </div>
              <p class="small muted" id="hw-who" style="margin:.4rem 0 0">No year picked = all students.</p>
            </div>
            <div class="field"><label for="hw-mode">Mode</label><select id="hw-mode"><option value="exam" ${f.mode !== "practice" ? "selected" : ""}>⏱ Exam (timed, limited plays)</option><option value="practice" ${f.mode === "practice" ? "selected" : ""}>🎯 Practice (free)</option></select></div>
            <div class="field">
              <label>Papers</label>
              ${PAPERS.length ? `<div class="check-list">${PAPERS.map((p) => `<label class="check"><input type="checkbox" value="${esc(p.id)}" data-hwpaper ${(f.paperIds || []).includes(p.id) ? "checked" : ""}> ${esc(p.title)}</label>`).join("")}</div>`
                : `<div class="callout">There are no papers on the site yet, so homework can't be set. Add papers first (see <a href="#papers">Papers</a>).</div>`}
            </div>
            <div class="field"><label for="hw-instr">Instructions <span class="hint">(optional)</span></label><textarea id="hw-instr" maxlength="1000" placeholder="e.g. Do it in one go without stopping, then mark it with the mark scheme.">${esc(f.instructions || "")}</textarea></div>
            <button class="btn" type="submit" id="hw-submit" ${PAPERS.length ? "" : "disabled"} style="width:100%">${editing ? "Save changes" : "Set homework"}</button>
            ${editing ? `<button class="btn ghost" type="button" id="hw-cancel" style="width:100%;margin-top:.4rem">Cancel</button>` : ""}
          </form>
        </section>

        <section>
          <h2 style="margin-bottom:.9rem">All homework <span class="muted">(${list.length})</span></h2>
          ${list.length ? `<div class="stack">${list.map((h) => { const c = hwCompletion(h); const past = h.due && daysUntil(h.due) < 0; return `
            <article class="card hw-teacher ${editing && editing.id === h.id ? "is-editing" : ""}">
              <div class="hw">
                ${dateBlock(h.due)}
                <div>
                  <div class="tags" style="margin-bottom:.35rem">${past ? `<span class="tag">Closed</span>` : `<span class="tag green">Active</span>`}${yearTag(h)}<span class="tag">${h.mode === "practice" ? "🎯 Practice" : "⏱ Exam"}</span></div>
                  <h3>${esc(h.title)}</h3>
                  ${h.instructions ? `<p class="small" style="color:var(--ink-2)">${esc(h.instructions)}</p>` : ""}
                  <p class="small muted" style="margin:0 0 .5rem">Set ${fmtDate(h.set)}${h.due ? ` · due ${fmtDate(h.due)}` : ""} · ${(h.paperIds || []).map((pid) => esc(paperTitle(pid))).join(", ")}</p>
                  ${progressBar(c.done, c.total)}
                </div>
                <div class="hw-actions">${canDelete(h) ? `<button class="btn ghost sm" data-edithw="${esc(h.id)}">Edit</button><button class="btn ghost sm" data-delhw="${esc(h.id)}" style="color:var(--red)">Delete</button>` : `<span class="small muted">Set by ${esc(teacherName(h.createdBy))}</span>`}</div>
              </div>
              <details class="results-details"><summary>See results</summary>${resultsTable(h)}</details>
            </article>`; }).join("")}</div>`
          : `<div class="empty"><div class="icon">📭</div><h2>No homework yet</h2><p>Use the form to set your first piece of homework.</p></div>`}
        </section>
      </div>`;

    const who = () => {
      const ys = $$("[data-hwyear]:checked").map((c) => Number(c.value));
      const n = ys.length ? DB.students.filter((s) => ys.includes(s.year)).length : DB.students.length;
      $("#hw-who").textContent = `${ys.length ? yearsLabel({ years: ys }) : "All students"} · ${n} student${n === 1 ? "" : "s"} will get this homework.`;
    };
    $$("[data-hwyear]").forEach((c) => c.addEventListener("change", who));
    who();

    $("#hw-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = $("#hw-title").value.trim();
      const paperIds = $$("[data-hwpaper]:checked").map((c) => c.value);
      const setD = $("#hw-set").value, dueD = $("#hw-due").value;
      if (!title) { toast("Give the homework a title"); $("#hw-title").focus(); return; }
      if (!paperIds.length) { toast("Choose at least one paper"); return; }
      if (setD && dueD && dueD < setD) { toast("The due date is before the date it's set — please fix it"); $("#hw-due").focus(); return; }
      if (dueD && daysUntil(dueD) < 0 && !(await ask(`The due date (${fmtDate(dueD)}) has already passed, so every student will show as "Missing" straight away. Save it anyway?`, { okText: "Save anyway" }))) return;
      const btn = $("#hw-submit");
      btn.disabled = true; btn.textContent = "Saving…";
      const body = {
        action: editing ? "updateHomework" : "createHomework", id: editing ? editing.id : undefined, title, paperIds,
        set: setD, due: dueD, years: $$("[data-hwyear]:checked").map((c) => Number(c.value)),
        mode: $("#hw-mode").value, instructions: $("#hw-instr").value.trim(),
      };
      try {
        const out = await api("teacher", { method: "POST", body });
        if (editing) DB.homework = DB.homework.map((x) => (x.id === out.homework.id ? out.homework : x));
        else DB.homework.unshift(out.homework);
        renderTeacherHomework.editing = null;
        toast(editing ? "Homework updated ✓" : "Homework set ✓ Students can see it now");
        if (currentSection === "homework") renderTeacherHomework();
      } catch (err) {
        btn.disabled = false; btn.textContent = editing ? "Save changes" : "Set homework";
        toast(err.message);
      }
    });
    const cancel = $("#hw-cancel");
    if (cancel) cancel.addEventListener("click", () => { renderTeacherHomework.editing = null; renderTeacherHomework(); });

    $$("[data-edithw]").forEach((b) => b.addEventListener("click", () => {
      renderTeacherHomework.editing = b.dataset.edithw;
      renderTeacherHomework();
      $("#hw-form-card").scrollIntoView({ behavior: "smooth", block: "start" });
      $("#hw-title").focus({ preventScroll: true });
    }));
    $$("[data-delhw]").forEach((b) => b.addEventListener("click", async () => {
      const h = hwById(b.dataset.delhw);
      if (!(await ask(`Delete "${h ? h.title : "this homework"}"? Students won't see it any more. Their scores are kept.`, { okText: "Delete" }))) return;
      try {
        await api("teacher", { method: "POST", body: { action: "deleteHomework", id: b.dataset.delhw } });
        DB.homework = DB.homework.filter((x) => x.id !== b.dataset.delhw);
        if (renderTeacherHomework.editing === b.dataset.delhw) renderTeacherHomework.editing = null;
        toast("Homework deleted");
        renderTeacherHomework();
      } catch (e) { toast(e.message); }
    }));
  }

  function renderStudents() {
    const q0 = renderStudents.q || "";
    app.innerHTML = `
      <div class="page-head">
        <h1>Students</h1>
        <p>Everyone who has signed in as a student, with their scores. Click a student to see every attempt — or to remove an account that shouldn't be here.</p>
      </div>
      ${DB.students.length ? `
        <div class="row" style="margin-bottom:1rem">
          <input type="search" id="s-q" placeholder="Search by name or email…" value="${esc(q0)}" style="max-width:320px" aria-label="Search students">
          <select id="s-year" style="max-width:190px" aria-label="Year group">
            <option value="">All years</option>
            ${YEARS.map((y) => { const n = DB.students.filter((s) => s.year === y).length; return `<option value="${y}" ${renderStudents.y === String(y) ? "selected" : ""}>Year ${y} (${n})</option>`; }).join("")}
            <option value="none" ${renderStudents.y === "none" ? "selected" : ""}>Year not set (${DB.students.filter((s) => !s.year).length})</option>
          </select>
          <span class="spacer"></span><span class="muted small" id="s-count"></span>
        </div>
        <div id="s-list" class="stack"></div>` : `
        <div class="empty">
          <div class="icon">🎒</div>
          <h2>No students yet</h2>
          <p>Share <strong>avalos-lab.vercel.app</strong> with your class. When they choose <em>"I'm a student"</em> and sign in with Google, they'll appear here.</p>
          <button class="btn" id="copy-link">Copy the link</button>
        </div>`}
      ${DB.removed.length ? `
        <details class="card removed-list" style="margin-top:1.25rem">
          <summary>Removed accounts (${DB.removed.length})</summary>
          <p class="small muted">These accounts can't sign in as students. Let someone back in if they were removed by mistake.</p>
          ${DB.removed.map((e) => `<div class="row removed-row"><span class="email">${esc(e)}</span><span class="spacer"></span><button class="btn secondary sm" data-allow="${esc(e)}">Let back in</button></div>`).join("")}
        </details>` : ""}`;

    const cl = $("#copy-link");
    if (cl) cl.addEventListener("click", () => copyText("https://avalos-lab.vercel.app"));
    $$("[data-allow]").forEach((b) => b.addEventListener("click", async () => {
      b.disabled = true;
      try {
        await api("teacher", { method: "POST", body: { action: "allowStudent", email: b.dataset.allow } });
        DB.removed = DB.removed.filter((x) => x !== b.dataset.allow);
        toast(`${b.dataset.allow} can sign in again`);
        renderStudents();
      } catch (e) { b.disabled = false; toast(e.message); }
    }));
    if (!DB.students.length) return;

    const draw = () => {
      const q = $("#s-q").value.trim().toLowerCase();
      const yf = $("#s-year").value;
      renderStudents.q = q; renderStudents.y = yf;
      const list = DB.students.filter((s) => (!q || `${s.name} ${s.email}`.toLowerCase().includes(q))
        && (!yf || (yf === "none" ? !s.year : s.year === Number(yf))))
        .sort((a, b) => (a.year || 99) - (b.year || 99) || String(a.name).localeCompare(String(b.name)));
      $("#s-count").textContent = `${list.length} student${list.length === 1 ? "" : "s"}`;
      $("#s-list").innerHTML = list.length ? list.map((s) => {
        const avg = avgPct(s.attempts);
        const forThem = DB.homework.filter((h) => hwIsFor(h, s.year));
        const hwDone = forThem.filter((h) => hwStatus(h, s.attempts, s.hwDone || {}).done).length;
        const atts = s.attempts.slice().sort((a, b) => b.date.localeCompare(a.date));
        return `
          <details class="card student">
            <summary>
              ${avatar(s)}
              <span class="student-id"><strong>${esc(s.name)} ${s.year ? `<span class="tag year">Year ${s.year}</span>` : `<span class="tag amber">No year</span>`}</strong><span class="small muted email">${esc(s.email)}</span></span>
              <span class="student-stats">
                <span><strong>${s.attempts.length}</strong><span class="small muted">attempts</span></span>
                <span><strong>${avg == null ? "–" : avg + "%"}</strong><span class="small muted">average</span></span>
                <span><strong>${hwDone}/${forThem.length}</strong><span class="small muted">homework</span></span>
                <span><strong>${fmtWhen(s.lastSeen)}</strong><span class="small muted">last active</span></span>
              </span>
            </summary>
            <div class="student-body">
              <p class="small muted">Joined ${fmtDate(s.firstSeen)} · ${s.logins || 1} sign-in${(s.logins || 1) === 1 ? "" : "s"}</p>
              ${atts.length ? `<div class="table-wrap"><table>
                <thead><tr><th>Date</th><th>Paper</th><th>Mode</th><th>Score</th><th>Time</th></tr></thead>
                <tbody>${atts.map((a) => `<tr>
                  <td>${fmtDate(a.date)}</td>
                  <td>${esc(paperTitle(a.paperId))}${a.hwId ? ` <span class="tag">HW${hwById(a.hwId) ? ": " + esc(hwById(a.hwId).title) : ""}</span>` : ""}</td>
                  <td>${a.mode === "exam" ? "⏱ Exam" : "🎯 Practice"}</td>
                  <td><span class="bar-mini"><span style="width:${pct(a.score, a.total)}%"></span></span>${a.score}/${a.total} (${pct(a.score, a.total)}%)</td>
                  <td>${a.seconds ? fmtClock(a.seconds) : "–"}</td>
                </tr>`).join("")}</tbody></table></div>` : `<p class="muted">No attempts yet.</p>`}
              <div class="row" style="margin-top:.9rem"><span class="spacer"></span><button class="btn ghost sm" data-remove="${esc(s.email)}" style="color:var(--red)">Remove from Avalos Lab</button></div>
            </div>
          </details>`;
      }).join("") : `<p class="muted">No students match.</p>`;
      $$("[data-remove]").forEach((b) => b.addEventListener("click", async () => {
        const st = DB.students.find((x) => x.email === b.dataset.remove);
        if (!(await ask(`Remove ${st ? st.name : ""} (${b.dataset.remove}) from Avalos Lab? Their scores are deleted and they're signed out. They can't sign in as a student again unless you let them back in.`, { okText: "Remove" }))) return;
        b.disabled = true;
        try {
          await api("teacher", { method: "POST", body: { action: "removeStudent", email: b.dataset.remove } });
          DB.students = DB.students.filter((x) => x.email !== b.dataset.remove);
          DB.removed = [...new Set([...DB.removed, b.dataset.remove])].sort();
          toast("Student removed");
          renderStudents();
        } catch (e) { b.disabled = false; toast(e.message); }
      }));
    };
    $("#s-q").addEventListener("input", draw);
    $("#s-year").addEventListener("change", draw);
    draw();
  }

  /* Turn any upload error into something a teacher can act on. */
  function friendlyError(err) {
    if (!err) return "Something went wrong. Please try again.";
    if (err.status || err.code === "offline") return err.message;
    const m = String(err.message || "");
    if (/^Vercel Blob:/i.test(m)) return m.replace(/^Vercel Blob:\s*/i, "Upload failed: ");
    return "The upload didn't finish. Check your internet connection and try again.";
  }

  function renderPapers() {
    let editing = renderPapers.editing ? (DB.papers || []).find((p) => p.id === renderPapers.editing) : null;
    if (editing && !canDelete(editing)) editing = null;
    renderPapers.editing = editing ? editing.id : null;
    const f = editing || {};
    const usedIn = (pid) => DB.homework.filter((h) => (h.paperIds || []).includes(pid)).length;
    const uploaded = PAPERS.filter((p) => p.uploaded);
    const builtIn = PAPERS.filter((p) => !p.uploaded);
    const yearNow = new Date().getFullYear();
    const sel = (a, b) => (a === b ? "selected" : "");
    const filePick = (id, icon, label, current) => `
      <label class="file-pick"><input type="file" id="${id}" accept="application/pdf,.pdf"><span data-for="${id}">${current ? `🔁 Replace ${label.toLowerCase()} (optional)` : `${icon} Choose PDF`}</span></label>
      ${current ? `<p class="small muted" style="margin:.3rem 0 0">Current: <a href="${esc(current)}" target="_blank" rel="noopener">${label} ↗</a> — leave this empty to keep it.</p>` : ""}`;

    app.innerHTML = `
      <div class="page-head">
        <h1>Papers</h1>
        <p>Upload listening papers here and they're available to students straight away. Open any paper to preview it exactly as students see it.</p>
      </div>

      <div class="teacher-layout papers-layout">
        <section class="card form-card ${editing ? "editing" : ""}" id="paper-form-card">
          <h2>${editing ? "✏️ Edit paper" : "＋ Add a listening paper"}</h2>
          ${editing ? `<p class="small muted">Homework and students' scores stay linked to this paper.</p>` : ""}
          <form id="paper-form" novalidate>
            <div class="field"><label for="p-title">Title</label><input type="text" id="p-title" maxlength="140" placeholder="e.g. June 2023 — Paper 1 Listening" value="${esc(f.title || "")}"></div>
            <div class="form-grid type-row">
              <div class="field"><label for="p-type">Type</label><select id="p-type">${["Past paper", "Specimen", "Practice", "Exercise"].map((t) => `<option ${sel(t, f.type || "Past paper")}>${t}</option>`).join("")}</select></div>
              <div class="field"><label for="p-series">Series</label><select id="p-series">${["June", "November", "January", "Specimen", "Other"].map((t) => `<option ${sel(t, f.series || "June")}>${t}</option>`).join("")}</select></div>
              <div class="field"><label for="p-year">Year</label><input type="number" id="p-year" inputmode="numeric" min="2000" max="2100" value="${esc(editing ? (f.year || "") : yearNow - 1)}"></div>
            </div>
            <div class="form-grid">
              <div class="field"><label for="p-marks">Total marks</label><input type="number" id="p-marks" inputmode="numeric" min="1" value="${esc(f.totalMarks || 40)}"></div>
              <div class="field"><label for="p-plays">Plays per recording</label><input type="number" id="p-plays" inputmode="numeric" min="1" max="10" value="${esc(f.playsPerTrack || 2)}"></div>
              <div class="field"><label for="p-time">Exam time (min)</label><input type="number" id="p-time" inputmode="numeric" min="1" value="${esc(f.timeMinutes || 35)}"></div>
              <div class="field"><label for="p-reading">Reading time (min)</label><input type="number" id="p-reading" inputmode="numeric" min="0" max="30" value="${esc(typeof f.readingMinutes === "number" ? f.readingMinutes : 5)}"></div>
            </div>
            <p class="small muted" id="p-exam-hint" style="margin:-.3rem 0 .9rem"></p>
            <div class="field"><label>Themes <span class="hint">(optional)</span></label>
              <div class="row" style="gap:.9rem">${Object.entries(THEMES).map(([k, v]) => `<label class="check small" title="${esc(v)}"><input type="checkbox" value="${k}" data-ptheme ${(f.themes || []).includes(k) ? "checked" : ""}> ${k}</label>`).join("")}</div>
            </div>

            <div class="field">
              <label>Audio <span class="hint">(one file for the whole paper, or one per question)</span></label>
              <div id="p-tracks" class="file-rows"></div>
              <label class="file-pick"><input type="file" id="p-audio" accept="audio/*,.mp3,.m4a,.wav" multiple><span>🎧 ${editing ? "Add audio files" : "Choose audio files"}</span></label>
            </div>
            <div class="field"><label>Question paper <span class="hint">(PDF)</span></label>${filePick("p-qp", "📄", "Question paper", f.questionPaper)}</div>
            <div class="field"><label>Mark scheme <span class="hint">(PDF)</span></label>${filePick("p-ms", "✅", "Mark scheme", f.markScheme)}</div>
            <div class="field"><label>Transcript <span class="hint">(PDF, optional)</span></label>${filePick("p-tr", "📝", "Transcript", f.transcript)}</div>
            <div class="field"><label for="p-notes">Note to students <span class="hint">(optional)</span></label><input type="text" id="p-notes" maxlength="300" placeholder="e.g. Section B is the hardest — take your time" value="${esc(f.notes || "")}"></div>

            <div id="p-progress" class="upload-progress" hidden></div>
            <button class="btn" type="submit" id="p-submit" style="width:100%">${editing ? "Save changes" : "Upload &amp; publish"}</button>
            ${editing ? `<button class="btn ghost" type="button" id="p-cancel" style="width:100%;margin-top:.4rem">Cancel</button>` : ""}
          </form>
        </section>

        <section>
          <h2 style="margin-bottom:.9rem">On the site <span class="muted">(${PAPERS.length})</span></h2>
          ${uploadsRunning ? `<div class="callout info" style="margin-bottom:1rem">⏳ An upload is still running — it'll appear here when it's finished.</div>` : ""}
          ${PAPERS.length ? `<div class="stack">${[...uploaded.slice().sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "")), ...builtIn].map((p) => {
            const n = usedIn(p.id);
            const files = [p.questionPaper && "question paper", p.markScheme && "mark scheme", p.transcript && "transcript"].filter(Boolean);
            return `
            <article class="card paper-row ${editing && editing.id === p.id ? "is-editing" : ""}">
              <div class="paper-row-main">
                <div class="tags" style="margin-bottom:.3rem">
                  <span class="tag dark">${esc(p.type || "Practice")}</span>
                  ${p.year ? `<span class="tag">${esc(p.series ? p.series + " " : "")}${esc(p.year)}</span>` : ""}
                  ${themeTags(p.themes)}
                </div>
                <h3><a href="#paper-${esc(p.id)}">${esc(p.title)}</a></h3>
                <p class="small muted" style="margin:0">${(p.tracks || []).length} audio · ${esc(p.totalMarks || "?")} marks · ${typeof p.readingMinutes === "number" && p.readingMinutes ? `${p.readingMinutes} + ` : ""}${esc(p.timeMinutes || "?")} min · ${files.length ? esc(files.join(", ")) : `<span style="color:var(--red)">no PDFs</span>`}${n ? ` · used in ${n} homework` : ""}${p.uploaded ? ` · added ${fmtDate(p.createdAt)}` : ""}</p>
              </div>
              <div class="paper-row-actions">
                <a class="btn secondary sm" href="#paper-${esc(p.id)}">Preview</a>
                ${p.uploaded ? (canDelete(p) ? `<button class="btn ghost sm" data-editpaper="${esc(p.id)}">Edit</button><button class="btn ghost sm" data-delpaper="${esc(p.id)}" style="color:var(--red)">Delete</button>` : `<span class="small muted">Added by ${esc(teacherName(p.createdBy))}</span>`) : `<span class="small muted" title="Added in the site's files (data/papers.js)">built-in</span>`}
              </div>
            </article>`; }).join("")}</div>`
          : `<div class="empty"><div class="icon">🎧</div><h2>No papers yet</h2><p>Use the form to upload your first listening paper. Students will see it as soon as it's published.</p></div>`}
        </section>
      </div>`;

    /* ---- audio list: existing recordings (when editing) + newly chosen files ---- */
    let tracks = (f.tracks || []).map((t) => ({ src: t.src, label: t.label || "" })); // {file?|src?, label}
    let playsTouched = !!editing;
    const baseName = (file) => file.name.replace(/\.[^.]+$/, "").replace(/_+/g, " ").replace(/\s*-+\s*/g, " – ").replace(/\s+/g, " ").replace(/^[\s–]+|[\s–]+$/g, "");
    const fmtSize = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
    function examHint() {
      const plays = Number($("#p-plays").value) || 2, reading = $("#p-reading").value === "" ? 5 : Number($("#p-reading").value);
      $("#p-exam-hint").innerHTML = `In exam mode each recording can be played <strong>${plays} time${plays === 1 ? "" : "s"}</strong>${reading ? `, after <strong>${reading} min</strong> reading time` : ""}. ${tracks.length === 1 ? "Official full recordings already repeat each extract, so 1 play is usually right for a single full recording." : "If the exam time already includes reading time, set reading time to 0."}`;
    }
    function drawTracks() {
      $("#p-tracks").innerHTML = tracks.map((t, i) => `
        <div class="file-row">
          <span class="file-num">${i + 1}</span>
          <input type="text" value="${esc(t.label)}" data-tlabel="${i}" maxlength="80" aria-label="Name for audio ${i + 1}">
          <span class="small muted file-size" title="${esc(t.file ? t.file.name : "already uploaded")}">${t.file ? fmtSize(t.file.size) : "saved"}</span>
          <button type="button" class="btn ghost sm" data-tup="${i}" title="Move up" ${i === 0 ? "disabled" : ""}>↑</button>
          <button type="button" class="btn ghost sm" data-tdel="${i}" title="Remove">✕</button>
        </div>`).join("");
      $$("[data-tlabel]").forEach((el) => el.addEventListener("input", () => { tracks[Number(el.dataset.tlabel)].label = el.value; }));
      $$("[data-tup]").forEach((el) => el.addEventListener("click", () => { const i = Number(el.dataset.tup); [tracks[i - 1], tracks[i]] = [tracks[i], tracks[i - 1]]; drawTracks(); }));
      $$("[data-tdel]").forEach((el) => el.addEventListener("click", () => { tracks.splice(Number(el.dataset.tdel), 1); drawTracks(); }));
      if (!playsTouched) $("#p-plays").value = tracks.length === 1 ? 1 : 2; // one full recording → 1 play
      examHint();
    }
    $("#p-plays").addEventListener("input", () => { playsTouched = true; examHint(); });
    $("#p-reading").addEventListener("input", examHint);
    $("#p-audio").addEventListener("change", (e) => {
      const files = Array.from(e.target.files || []).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      files.forEach((file) => tracks.push({ file, label: files.length === 1 && !tracks.length ? "Full recording" : baseName(file) }));
      e.target.value = "";
      drawTracks();
    });
    ["p-qp", "p-ms", "p-tr"].forEach((id) => $("#" + id).addEventListener("change", (e) => {
      const file = e.target.files[0];
      const span = $(`[data-for="${id}"]`);
      span.textContent = file ? `📎 ${file.name} (${fmtSize(file.size)})` : span.dataset.label;
      span.parentElement.classList.toggle("chosen", !!file);
    }));
    $$("[data-for]").forEach((sp) => (sp.dataset.label = sp.textContent));
    drawTracks();

    /* ---- upload & publish (keeps going even if you open another page) ---- */
    const folderFor = (title) => (String(title).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "paper") + "-" + Math.random().toString(36).slice(2, 6);
    const safeName = (name) => {
      const ext = (name.match(/\.[A-Za-z0-9]{1,5}$/) || [""])[0];
      const base = name.slice(0, name.length - ext.length).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 90);
      return (base || "file") + ext.toLowerCase();
    };

    $("#paper-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      // Read everything from the form NOW, so the upload doesn't need the page any more.
      const meta = {
        id: editing ? editing.id : null,
        title: $("#p-title").value.trim(),
        type: $("#p-type").value, series: $("#p-series").value, year: $("#p-year").value,
        totalMarks: $("#p-marks").value, timeMinutes: $("#p-time").value, readingMinutes: $("#p-reading").value, playsPerTrack: $("#p-plays").value,
        themes: $$("[data-ptheme]:checked").map((c) => c.value), notes: $("#p-notes").value.trim(),
        tracks: tracks.map((t, i) => ({ ...t, label: (t.label || "").trim() || `Track ${i + 1}` })),
        qp: $("#p-qp").files[0] || null, ms: $("#p-ms").files[0] || null, tr: $("#p-tr").files[0] || null,
        keep: { qp: f.questionPaper || "", ms: f.markScheme || "", tr: f.transcript || "" },
      };
      if (!meta.title) { toast("Give the paper a title"); $("#p-title").focus(); return; }
      if (!meta.tracks.length) { toast("Add at least one audio file"); return; }
      const hasQp = meta.qp || meta.keep.qp, hasMs = meta.ms || meta.keep.ms;
      if ((!hasQp || !hasMs) && !(await ask(`${!hasQp && !hasMs ? "No question paper or mark scheme" : !hasQp ? "No question paper" : "No mark scheme"} chosen. Save without ${!hasQp && !hasMs ? "them" : "it"}?`, { okText: "Save anyway" }))) return;

      // Is file storage set up? (gives a clear message instead of a failed upload)
      if (meta.tracks.some((t) => t.file) || meta.qp || meta.ms || meta.tr) {
        try {
          const st = await api("upload");
          if (!st.ready) { toast("File storage isn't connected yet — ask whoever runs the site to connect Vercel Blob."); return; }
        } catch (err) { toast(friendlyError(err)); return; }
      }

      const jobs = [
        ...meta.tracks.map((t, i) => (t.file ? { key: "track" + i, file: t.file, label: `Audio ${i + 1}: ${t.label}` } : null)),
        meta.qp && { key: "qp", file: meta.qp, label: "Question paper" },
        meta.ms && { key: "ms", file: meta.ms, label: "Mark scheme" },
        meta.tr && { key: "tr", file: meta.tr, label: "Transcript" },
      ].filter(Boolean);

      const form = $("#paper-form"), btn = $("#p-submit"), prog = $("#p-progress");
      $$("input, select, button", form).forEach((el) => (el.disabled = true));
      btn.textContent = jobs.length ? "Uploading…" : "Saving…";
      prog.hidden = !jobs.length;
      prog.innerHTML = jobs.map((j) => `<div class="up-row" data-job="${j.key}"><span>${esc(j.label)}</span><b><i></i></b></div>`).join("") +
        (jobs.length ? `<p class="small muted" style="margin:.2rem 0 0">You can open other pages while this uploads — don't close the tab.</p>
          <p class="small" id="p-stall" hidden style="margin:.3rem 0 0;color:#8a5a00">⏳ Still trying… this is taking longer than usual. Check the internet connection — the upload carries on by itself when it can.</p>` : "");

      uploadsRunning++;
      const folder = folderFor(meta.title);
      const urls = {};
      // If nothing has moved for 15 s (e.g. the connection dropped and the uploader is retrying), say so.
      let lastProgress = Date.now();
      const stall = setInterval(() => { const n = prog.querySelector("#p-stall"); if (n) n.hidden = Date.now() - lastProgress < 15000; }, 2000);
      try {
        for (const j of jobs) {
          if (!window.VercelBlobClient) throw new Error("The uploader didn't load. Reload the page and try again.");
          const row = prog.querySelector(`[data-job="${j.key}"]`);
          const out = await window.VercelBlobClient.upload(`papers/${folder}/${safeName(j.file.name)}`, j.file, {
            access: "public",
            handleUploadUrl: "/api/upload",
            headers: { Authorization: "Bearer " + Auth.token() },
            multipart: j.file.size > 8 * 1048576,
            onUploadProgress: ({ percentage }) => { lastProgress = Date.now(); if (row) row.querySelector("i").style.width = `${Math.round(percentage)}%`; },
          });
          urls[j.key] = out.url;
          lastProgress = Date.now();
          if (row) { row.classList.add("done"); row.querySelector("i").style.width = "100%"; }
        }
        clearInterval(stall);
        const out = await api("teacher", { method: "POST", body: {
          action: meta.id ? "updatePaper" : "createPaper", id: meta.id || undefined, title: meta.title,
          type: meta.type, series: meta.series, year: meta.year, totalMarks: meta.totalMarks, timeMinutes: meta.timeMinutes,
          readingMinutes: meta.readingMinutes, playsPerTrack: meta.playsPerTrack, themes: meta.themes, notes: meta.notes,
          questionPaper: urls.qp || meta.keep.qp, markScheme: urls.ms || meta.keep.ms, transcript: urls.tr || meta.keep.tr,
          tracks: meta.tracks.map((t, i) => ({ label: t.label, src: t.file ? urls["track" + i] : t.src })),
        } });
        uploadsRunning--;
        DB.papers = meta.id ? DB.papers.map((x) => (x.id === out.paper.id ? out.paper : x)) : [...DB.papers, out.paper];
        setPapers();
        renderPapers.editing = null;
        toast(`“${meta.title}” ${meta.id ? "updated" : "published"} ✓${meta.id ? "" : " Students can see it now"}`);
        if (currentSection === "papers") renderPapers();
      } catch (err) {
        clearInterval(stall);
        uploadsRunning--;
        const done = Object.values(urls);
        if (done.length) api("teacher", { method: "POST", body: { action: "discardFiles", urls: done } }).catch(() => {}); // tidy up half-finished uploads
        const msg = friendlyError(err);
        if (document.body.contains(form)) {
          $$("input, select, button", form).forEach((el) => (el.disabled = false));
          btn.textContent = "Try again";
          prog.insertAdjacentHTML("beforeend", `<p class="small" style="color:var(--red);margin:.4rem 0 0">⚠ ${esc(msg)}</p>`);
        }
        toast(msg);
      }
    });

    const cancel = $("#p-cancel");
    if (cancel) cancel.addEventListener("click", () => { renderPapers.editing = null; renderPapers(); });
    $$("[data-editpaper]").forEach((b) => b.addEventListener("click", () => {
      renderPapers.editing = b.dataset.editpaper;
      renderPapers();
      $("#paper-form-card").scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    $$("[data-delpaper]").forEach((b) => b.addEventListener("click", async () => {
      const p = paperById(b.dataset.delpaper);
      const n = usedIn(b.dataset.delpaper);
      if (!(await ask(`Delete "${p ? p.title : "this paper"}" and its files?${n ? ` It's used in ${n} homework — it will be taken out of ${n === 1 ? "it" : "them"}, and homework with no other papers will be deleted.` : ""} Students' past scores are kept.`, { okText: "Delete" }))) return;
      b.disabled = true; b.textContent = "Deleting…";
      try {
        await api("teacher", { method: "POST", body: { action: "deletePaper", id: b.dataset.delpaper } });
        if (renderPapers.editing === b.dataset.delpaper) renderPapers.editing = null;
        await loadData();
        toast("Paper deleted");
        if (currentSection === "papers") renderPapers();
      } catch (e) { b.disabled = false; b.textContent = "Delete"; toast(e.message); }
    }));
  }

  /* ------------------------------------------------------------------
     Boot
  ------------------------------------------------------------------ */
  $(".nav-toggle").addEventListener("click", (e) => {
    const nav = $("#nav");
    nav.classList.toggle("open");
    e.currentTarget.setAttribute("aria-expanded", nav.classList.contains("open"));
  });

  async function start(user) {
    ME = user;
    buildNav();
    app.innerHTML = `<div class="loading"><span class="spinner"></span> Loading…</div>`;
    try {
      await loadData();
    } catch (e) {
      app.innerHTML = `<div class="empty"><div class="icon">⚠️</div><h2>Couldn't load your data</h2><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div>`;
      return;
    }
    window.addEventListener("hashchange", onHashChange);
    if (!isTeacher()) {
      updateYearPill();
      if (!DB.year) return renderYearPicker(true);
      if (DB.yearSetAt && new Date(DB.yearSetAt) < schoolYearStart()) return renderYearPicker(true, true);
    }
    route();
  }

  Auth.start(start);
})();
