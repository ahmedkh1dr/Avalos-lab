/* =====================================================================
   AVALOS LAB — app
   Plain JavaScript, no build step. Data comes from data/papers.js and
   data/homework.js. Student progress is stored in localStorage.
   ===================================================================== */
(function () {
  "use strict";

  const PAPERS = Array.isArray(window.AVALOS_PAPERS) ? window.AVALOS_PAPERS : [];
  const HOMEWORK = Array.isArray(window.AVALOS_HOMEWORK) ? window.AVALOS_HOMEWORK : [];
  const THEMES = window.AVALOS_THEMES || {};
  const READING_MINUTES = 5;
  const LEGACY_KEY = "avalosLab.v1";
  const Auth = window.AvalosAuth;
  const me = () => (Auth && Auth.user()) || null;
  const storeKey = () => (me() ? `${LEGACY_KEY}:${me().email.toLowerCase()}` : LEGACY_KEY);

  const app = document.getElementById("app");

  /* ------------------------------------------------------------------
     Helpers
  ------------------------------------------------------------------ */
  const esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const paperById = (id) => PAPERS.find((p) => p.id === id);
  const hwById = (id) => HOMEWORK.find((h) => h.id === id);
  const pct = (score, total) => (total ? Math.round((score / total) * 100) : 0);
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
  const fmtDate = (d, opts = { day: "numeric", month: "short", year: "numeric" }) => {
    const date = d instanceof Date ? d : (String(d).length <= 10 ? parseDate(d) : new Date(d));
    return date ? date.toLocaleDateString("en-GB", opts) : "";
  };
  const daysUntil = (d) => Math.round((parseDate(d) - today()) / 86400000);
  const themeTags = (themes = []) =>
    themes.map((t) => `<span class="tag" title="${esc(THEMES[t] || "")}">Theme ${esc(t)}</span>`).join("");

  function toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 2600);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch (_) { /* ignore */ }
      ta.remove();
    }
    toast("Copied to clipboard ✓");
  }

  /* In-page dialog (browser confirm/prompt are blocked inside embeds) */
  function ask(msg, { input = false, okText = "OK" } = {}) {
    const modal = $("#modal"), yes = $("#modal-yes"), no = $("#modal-no"), ta = $("#modal-text");
    $("#modal-msg").textContent = msg;
    ta.hidden = !input; ta.value = "";
    yes.textContent = okText;
    modal.hidden = false;
    (input ? ta : yes).focus();
    return new Promise((resolve) => {
      const done = (v) => {
        modal.hidden = true;
        yes.onclick = no.onclick = modal.onclick = document.onkeydown = null;
        resolve(v);
      };
      yes.onclick = () => done(input ? ta.value : true);
      no.onclick = () => done(input ? null : false);
      modal.onclick = (e) => { if (e.target === modal) done(input ? null : false); };
      document.onkeydown = (e) => { if (e.key === "Escape") done(input ? null : false); };
    });
  }

  /* ------------------------------------------------------------------
     Storage (this device only)
  ------------------------------------------------------------------ */
  const Store = {
    load() {
      try {
        const d = JSON.parse(localStorage.getItem(storeKey()) || localStorage.getItem(LEGACY_KEY)) || {};
        return { name: d.name || (me() ? me().name : ""), attempts: d.attempts || [], hwDone: d.hwDone || {} };
      } catch (e) { return { name: me() ? me().name : "", attempts: [], hwDone: {} }; }
    },
    save(d) {
      try { localStorage.setItem(storeKey(), JSON.stringify(d)); }
      catch (e) { toast("Couldn't save on this device (storage blocked)"); }
    },
    update(fn) { const d = Store.load(); fn(d); Store.save(d); return d; },
  };

  function attemptsFor(paperId) {
    return Store.load().attempts.filter((a) => a.paperId === paperId);
  }
  function bestFor(paperId) {
    const list = attemptsFor(paperId);
    if (!list.length) return null;
    return list.reduce((b, a) => (pct(a.score, a.total) > pct(b.score, b.total) ? a : b));
  }

  /* Homework status */
  function hwStatus(hw, data = Store.load()) {
    const ids = hw.paperIds || [];
    const setDate = parseDate(hw.set);
    const donePapers = ids.filter((pid) =>
      data.attempts.some((a) => a.paperId === pid &&
        (a.hwId === hw.id || (setDate && new Date(a.date) >= setDate))));
    const manual = !!data.hwDone[hw.id];
    const done = manual || (ids.length > 0 && donePapers.length === ids.length);
    const d = hw.due ? daysUntil(hw.due) : null;
    let state = "open";
    if (done) state = "done";
    else if (d != null && d < 0) state = "overdue";
    else if (d != null && d <= 2) state = "soon";
    return { done, manual, donePapers, days: d, state };
  }

  function updateBadge() {
    const n = HOMEWORK.filter((h) => !hwStatus(h).done).length;
    const b = document.getElementById("hw-badge");
    b.textContent = n;
    b.hidden = n === 0;
  }

  /* ------------------------------------------------------------------
     Router
  ------------------------------------------------------------------ */
  const canTeach = () => !Auth || Auth.isTeacher();
  let cleanup = null;
  function route() {
    if (cleanup) { try { cleanup(); } catch (e) { /* ignore */ } cleanup = null; }
    // Plain hash names: #home, #practice, #paper-<id>, #hw<n>-paper-<id>, #homework, #progress, #teacher
    const raw = decodeURIComponent(location.hash.replace(/^#/, "")) || "home";
    let section = raw, paperId = null, hw = null;
    let m;
    if ((m = raw.match(/^hw(\d+)-paper-(.+)$/))) { section = "paper"; hw = HOMEWORK[Number(m[1])] || null; paperId = m[2]; }
    else if ((m = raw.match(/^paper-(.+)$/))) { section = "paper"; paperId = m[1]; }

    $$(".nav a").forEach((a) => a.classList.toggle("active",
      a.dataset.nav === (section === "paper" ? "practice" : section)));
    $(".nav").classList.remove("open");

    switch (section) {
      case "home": renderHome(); break;
      case "practice": renderPractice(); break;
      case "paper": renderPaper(paperId, hw); break;
      case "homework": renderHomework(); break;
      case "progress": renderProgress(); break;
      case "teacher": canTeach() ? renderTeacher() : renderNotFound("Teacher tools are for Miss Avalos only"); break;
      default: renderNotFound();
    }
    updateBadge();
    window.scrollTo(0, 0);
  }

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
    const best = bestFor(p.id);
    const tries = attemptsFor(p.id).length;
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
          <span class="muted">${tries ? `${tries} attempt${tries === 1 ? "" : "s"}` : "Not tried yet"}</span>
          <span style="color:var(--red);font-weight:600">Practise →</span>
        </div>
      </a>`;
  }

  const noPapersEmpty = () => `
    <div class="empty">
      <div class="icon">🎧</div>
      <h2>No listening papers yet</h2>
      <p>Miss Avalos hasn't uploaded any listening practice yet — check back soon. ¡Hasta pronto!</p>
      <a class="btn secondary" href="#teacher">Teacher? How to add papers →</a>
    </div>`;

  /* ------------------------------------------------------------------
     HOME
  ------------------------------------------------------------------ */
  function renderHome() {
    const data = Store.load();
    const pending = HOMEWORK
      .map((h) => ({ h, s: hwStatus(h, data) }))
      .filter((x) => !x.s.done)
      .sort((a, b) => (a.h.due || "9999").localeCompare(b.h.due || "9999"));
    const avg = data.attempts.length
      ? Math.round(data.attempts.reduce((t, a) => t + pct(a.score, a.total), 0) / data.attempts.length) : null;
    const recent = PAPERS.slice(-3).reverse();

    app.innerHTML = `
      <section class="hero">
        <div class="eyebrow">Edexcel International GCSE · Spanish</div>
        <h1>${me() && me().firstName ? `¡Hola, ${esc(me().firstName)}!` : "¡Bienvenidos a Avalos Lab!"}</h1>
        <p>Practise your Paper 1 listening, check your answers against the mark schemes, and keep on top of the homework Miss Avalos sets.</p>
        <div class="row" style="margin-top:1.25rem">
          <a class="btn" href="#practice">Start practising</a>
          <a class="btn light" href="#homework">See homework${pending.length ? ` (${pending.length})` : ""}</a>
        </div>
      </section>

      <div class="stats">
        <div class="stat"><div class="num">${PAPERS.length}</div><div class="lbl">Listening papers</div></div>
        <div class="stat"><div class="num">${pending.length}</div><div class="lbl">Homework to do</div></div>
        <div class="stat"><div class="num">${data.attempts.length}</div><div class="lbl">Your attempts</div></div>
        <div class="stat"><div class="num">${avg == null ? "–" : avg + "%"}</div><div class="lbl">Your average</div></div>
      </div>

      <div class="grid grid-2">
        <section class="card">
          <div class="row"><h2>📌 Homework</h2><span class="spacer"></span><a href="#homework" class="small">All homework →</a></div>
          ${pending.length ? pending.slice(0, 3).map(({ h, s }) => `
            <div class="hw-paper" style="margin-top:.6rem">
              <div>
                <strong>${esc(h.title)}</strong><br>
                <span class="small muted">${h.due ? "Due " + fmtDate(h.due) : "No due date"}</span>
              </div>
              ${s.state === "overdue" ? `<span class="tag red">Overdue</span>` : s.state === "soon" ? `<span class="tag amber">Due soon</span>` : `<span class="tag">To do</span>`}
            </div>`).join("")
          : `<p class="muted" style="margin-top:.6rem">${HOMEWORK.length ? "All done — ¡muy bien! 🎉" : "No homework set right now."}</p>`}
        </section>

        <section class="card">
          <h2>🧭 How it works</h2>
          <ol class="steps" style="margin-top:.9rem">
            <li><strong>Pick a paper</strong> from <a href="#practice">Practice</a> and open the question paper.</li>
            <li><strong>Choose a mode:</strong> <em>Practice</em> (pause, rewind, slow down) or <em>Exam</em> (timed, each track twice).</li>
            <li><strong>Finish, then unlock the mark scheme</strong> and mark your own answers.</li>
            <li><strong>Save your score</strong> — it shows in My progress and ticks off homework.</li>
          </ol>
        </section>
      </div>

      <section style="margin-top:1.75rem">
        <div class="row" style="margin-bottom:1rem"><h2>Latest papers</h2><span class="spacer"></span>${PAPERS.length ? `<a href="#practice" class="small">See all →</a>` : ""}</div>
        ${recent.length ? `<div class="grid grid-3">${recent.map((p) => paperCard(p)).join("")}</div>` : noPapersEmpty()}
      </section>`;
  }

  /* ------------------------------------------------------------------
     PRACTICE LIBRARY
  ------------------------------------------------------------------ */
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
        <div class="search"><input type="search" id="f-q" placeholder="Search papers…" value="" aria-label="Search"></div>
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
      $("#paper-grid").innerHTML = list.map((p) => paperCard(p)).join("");
      $("#no-match").hidden = list.length > 0;
    };
    ["#f-q", "#f-year", "#f-theme", "#f-status"].forEach((s) => $(s).addEventListener("input", draw));
    draw();
  }

  /* ------------------------------------------------------------------
     PAPER / PLAYER
  ------------------------------------------------------------------ */
  function renderPaper(id, hw) {
    const p = paperById(id);
    if (!p) return renderNotFound("Paper not found");
    const tracks = p.tracks || [];
    const maxPlays = p.playsPerTrack || 2;
    const examMinutes = p.timeMinutes || 35;

    const state = {
      mode: hw && hw.mode === "practice" ? "practice" : (hw ? "exam" : "practice"),
      started: false,
      finished: false,
      elapsed: 0,
      plays: tracks.map(() => 0),
      speed: 1,
      timer: null,
      startedAt: null,
      current: -1,
    };

    const audios = tracks.map((t) => {
      const a = new Audio();
      a.preload = "metadata";
      a.src = t.src;
      return a;
    });

    app.innerHTML = `
      <div class="row small" style="margin-bottom:.75rem">
        <a href="${hw ? "#homework" : "#practice"}">← ${hw ? "Back to homework" : "All papers"}</a>
      </div>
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

      <div class="player-layout">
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
                  <div class="audio-missing" data-missing hidden>⚠ Audio file not found (${esc(t.src)})</div>
                </div>`).join("") : `<p class="muted small">No audio tracks added for this paper yet.</p>`}
            </div>
          </div>

          <div class="card stack" id="finish-card">
            <button class="btn dark" id="finish-btn" style="width:100%">✅ I've finished — unlock mark scheme</button>
            <div id="score-area" hidden>
              <h3>Mark your answers</h3>
              <p class="small muted">Use the mark scheme to mark yourself honestly, then save your score.</p>
              <div class="score-box">
                <div class="score-input">
                  <input type="number" id="score" min="0" max="${esc(p.totalMarks || 999)}" inputmode="numeric" aria-label="Your score">
                  <span>/ ${esc(p.totalMarks || "?")}</span>
                </div>
                <button class="btn" id="save-score">Save score</button>
              </div>
              <div id="saved" style="margin-top:.75rem"></div>
            </div>
          </div>
        </aside>

        <section class="card">
          <div class="tabs" role="tablist">
            <button data-tab="qp" class="on">📄 Question paper</button>
            <button data-tab="ms">🔒 Mark scheme</button>
            ${p.transcript ? `<button data-tab="tr">🔒 Transcript</button>` : ""}
          </div>
          <div id="tab-body"></div>
        </section>
      </div>`;

    /* ---- Tabs ---- */
    let tab = "qp";
    const pdfPanel = (src, label) => src ? `
        <div class="row" style="margin-bottom:.6rem"><span class="muted small">${esc(label)}</span><span class="spacer"></span><a class="btn secondary sm" href="${esc(src)}" target="_blank" rel="noopener">Open in new tab ↗</a></div>
        <iframe class="pdf-frame" src="${esc(src)}" title="${esc(label)}"></iframe>`
      : `<div class="locked-panel"><div class="icon">📭</div><p>No ${esc(label.toLowerCase())} has been added for this paper yet.</p></div>`;
    const lockedPanel = (what) => `
      <div class="locked-panel">
        <div class="icon">🔒</div>
        <h3>The ${what} is locked</h3>
        <p class="muted">Finish the listening first — then press <strong>"I've finished"</strong> to unlock it.</p>
        <button class="btn secondary" data-peek>Unlock now anyway</button>
      </div>`;
    function drawTab() {
      $$(".tabs button").forEach((b) => {
        b.classList.toggle("on", b.dataset.tab === tab);
        if (b.dataset.tab === "ms") b.textContent = (state.finished ? "✅" : "🔒") + " Mark scheme";
        if (b.dataset.tab === "tr") b.textContent = (state.finished ? "✅" : "🔒") + " Transcript";
      });
      const body = $("#tab-body");
      if (tab === "qp") body.innerHTML = pdfPanel(p.questionPaper, "Question paper");
      else if (tab === "ms") body.innerHTML = state.finished ? pdfPanel(p.markScheme, "Mark scheme") : lockedPanel("mark scheme");
      else if (tab === "tr") body.innerHTML = state.finished ? pdfPanel(p.transcript, "Transcript") : lockedPanel("transcript");
      const peek = $("[data-peek]", body);
      if (peek) peek.addEventListener("click", () => finish(true));
    }
    $$(".tabs button").forEach((b) => b.addEventListener("click", () => { tab = b.dataset.tab; drawTab(); }));
    drawTab();

    /* ---- Timer ---- */
    const totalExamSec = (READING_MINUTES + examMinutes) * 60;
    function drawTimer() {
      const clock = $("#clock"), phase = $("#phase"), t = $("#timer"), btn = $("#start-btn");
      t.classList.remove("warn");
      if (state.mode === "exam") {
        const left = totalExamSec - state.elapsed;
        if (!state.started) { phase.textContent = `Reading time ${READING_MINUTES} min + ${examMinutes} min`; clock.textContent = fmtClock(totalExamSec); }
        else if (state.elapsed < READING_MINUTES * 60) { phase.textContent = "Reading time — read the questions"; clock.textContent = fmtClock(READING_MINUTES * 60 - state.elapsed); }
        else { phase.textContent = left > 0 ? "Exam time remaining" : "Time's up!"; clock.textContent = fmtClock(left); if (left <= 300) t.classList.add("warn"); }
        btn.textContent = state.finished ? "Finished" : state.started ? (state.elapsed < READING_MINUTES * 60 ? "Skip reading" : "Running") : "Start exam";
        btn.disabled = state.finished || (state.started && state.elapsed >= READING_MINUTES * 60);
      } else {
        phase.textContent = state.started ? "Time spent" : "Stopwatch";
        clock.textContent = fmtClock(state.elapsed);
        btn.textContent = state.timer ? "Pause" : state.started ? "Resume" : "Start";
        btn.disabled = state.finished;
      }
    }
    function tick() {
      state.elapsed += 1;
      if (state.mode === "exam" && state.elapsed >= totalExamSec) {
        stopTimer();
        drawTimer();
        toast("⏰ Time's up! Put your pen down.");
        finish(false);
        return;
      }
      drawTimer();
      drawTracks();
    }
    function startTimer() {
      if (state.timer || state.finished) return;
      if (!state.started) state.startedAt = Date.now();
      state.started = true;
      state.timer = setInterval(tick, 1000);
      drawTimer(); drawTracks();
    }
    function stopTimer() { clearInterval(state.timer); state.timer = null; }

    $("#start-btn").addEventListener("click", () => {
      if (state.mode === "exam") {
        if (!state.started) startTimer();
        else if (state.elapsed < READING_MINUTES * 60) { state.elapsed = READING_MINUTES * 60; drawTimer(); drawTracks(); }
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
      audios.forEach((a) => { a.pause(); try { a.currentTime = 0; } catch (e) { /* ignore */ } });
      Object.assign(state, { started: false, finished: false, elapsed: 0, current: -1, speed: 1 });
      state.plays = tracks.map(() => 0);
      audios.forEach((a) => (a.playbackRate = 1));
      $$(".mode-switch button").forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
      $("#mode-desc").innerHTML = m === "exam"
        ? `Like the real exam: ${READING_MINUTES} min reading time, then ${examMinutes} min. Each track plays <strong>${maxPlays} times</strong> max — no rewinding or speed changes.`
        : "Take your time: pause, rewind, slow the audio down and replay as often as you like.";
      $("#finish-btn").hidden = false;
      $("#score-area").hidden = true;
      $("#saved").innerHTML = "";
      tab = "qp";
      drawTab(); drawTimer(); drawTracks();
    }
    $$(".mode-switch button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));

    /* ---- Tracks ---- */
    function drawTracks() {
      const exam = state.mode === "exam";
      const lockedForReading = exam && (!state.started || state.elapsed < READING_MINUTES * 60);
      $$(".track").forEach((el) => {
        const i = Number(el.dataset.i), a = audios[i];
        const used = state.plays[i];
        const out = exam && used >= maxPlays && (a.paused || a.ended);
        const playing = !a.paused && !a.ended;
        el.classList.toggle("playing", playing);
        const plays = $("[data-plays]", el);
        plays.textContent = exam ? `${Math.min(used, maxPlays)} / ${maxPlays} plays` : used ? `Played ${used}×` : "";
        plays.hidden = !exam && !used;
        plays.classList.toggle("out", out);
        const btn = $("[data-play]", el);
        btn.textContent = playing ? "❚❚" : "▶";
        btn.disabled = (out || lockedForReading || state.finished && exam) && !playing;
        btn.title = lockedForReading ? "Start the exam and finish reading time first" : out ? "No plays left" : "";
        $("[data-back]", el).hidden = exam;
        $("[data-speed]", el).hidden = exam;
        $("[data-bar]", el).classList.toggle("locked", exam);
        const dur = isFinite(a.duration) ? a.duration : 0;
        $(".fill", el).style.width = dur ? `${(a.currentTime / dur) * 100}%` : "0%";
        $("[data-time]", el).textContent = `${fmtClock(a.currentTime).replace(/^0/, "")} / ${dur ? fmtClock(dur).replace(/^0/, "") : "–:––"}`;
      });
    }

    audios.forEach((a, i) => {
      a.addEventListener("timeupdate", drawTracks);
      a.addEventListener("loadedmetadata", drawTracks);
      a.addEventListener("pause", drawTracks);
      a.addEventListener("ended", () => { drawTracks(); });
      a.addEventListener("error", () => {
        const el = $(`.track[data-i="${i}"] [data-missing]`);
        if (el) el.hidden = false;
      });
    });

    $$(".track").forEach((el) => {
      const i = Number(el.dataset.i), a = audios[i];
      $("[data-play]", el).addEventListener("click", () => {
        if (!a.paused && !a.ended) { a.pause(); return; }
        const exam = state.mode === "exam";
        const fromStart = a.ended || a.currentTime < 0.3;
        if (exam && fromStart && state.plays[i] >= maxPlays) return;
        audios.forEach((o, j) => { if (j !== i) o.pause(); });
        if (a.ended) a.currentTime = 0;
        if (fromStart) state.plays[i] += 1;
        a.playbackRate = exam ? 1 : state.speed;
        if (!state.started && !exam) startTimer();
        a.play().catch(() => {
          if (fromStart) state.plays[i] -= 1;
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

    /* ---- Finish & score ---- */
    async function finish(early) {
      if (state.finished) return;
      if (early && !(await ask("Unlock the mark scheme now? Try to finish the listening first — no peeking! 👀"))) return;
      state.finished = true;
      stopTimer();
      audios.forEach((a) => a.pause());
      $("#finish-btn").hidden = true;
      $("#score-area").hidden = false;
      tab = "ms";
      drawTab(); drawTimer(); drawTracks();
      $("#score").focus({ preventScroll: true });
    }
    $("#finish-btn").addEventListener("click", () => finish(false));

    $("#save-score").addEventListener("click", () => {
      const total = Number(p.totalMarks) || 0;
      const v = $("#score").value;
      const score = Number(v);
      if (v === "" || isNaN(score) || score < 0 || (total && score > total)) {
        toast(`Enter a score between 0 and ${total || "the total"}`);
        return;
      }
      const attempt = {
        id: "a" + Date.now(),
        paperId: p.id,
        hwId: hw ? hw.id : null,
        score, total,
        mode: state.mode,
        seconds: state.elapsed,
        plays: state.plays.slice(),
        date: new Date().toISOString(),
      };
      const data = Store.update((d) => d.attempts.push(attempt));
      const percentage = pct(score, total);
      const msg = percentage >= 80 ? "¡Excelente! 🌟" : percentage >= 60 ? "¡Muy bien! 👏" : percentage >= 40 ? "¡Buen trabajo! Keep going 💪" : "¡Ánimo! Every attempt helps 🙌";
      $("#saved").innerHTML = `
        <div class="result">
          <div class="big">${score}/${total} · ${percentage}%</div>
          <div>${msg}</div>
        </div>
        ${hw ? `<button class="btn secondary sm" id="copy-res" style="margin-top:.6rem;width:100%">📋 Copy result to send Miss Avalos</button>` : ""}
        <div class="row" style="margin-top:.6rem">
          <a class="btn secondary sm" href="#progress">My progress</a>
          <button class="btn ghost sm" id="again">Try again</button>
        </div>`;
      $("#save-score").disabled = true;
      updateBadge();
      if (hw) $("#copy-res").addEventListener("click", () => copyText(resultText(hw, data)));
      $("#again").addEventListener("click", () => { $("#save-score").disabled = false; setMode(state.mode, true); });
      toast("Score saved ✓");
    });

    setMode(state.mode, true);

    cleanup = () => {
      stopTimer();
      audios.forEach((a) => { a.pause(); a.removeAttribute("src"); a.load(); });
    };
  }

  function resultText(hw, data = Store.load()) {
    const lines = [];
    lines.push(`Avalos Lab — homework result`);
    lines.push(`Student: ${data.name || "(add your name in My progress)"}${me() ? ` <${me().email}>` : ""}`);
    lines.push(`Homework: ${hw.title}${hw.due ? ` (due ${fmtDate(hw.due)})` : ""}`);
    (hw.paperIds || []).forEach((pid) => {
      const p = paperById(pid);
      const list = data.attempts.filter((a) => a.paperId === pid && (a.hwId === hw.id || new Date(a.date) >= (parseDate(hw.set) || 0)));
      const last = list[list.length - 1];
      lines.push(`• ${p ? p.title : pid}: ${last ? `${last.score}/${last.total} (${pct(last.score, last.total)}%) — ${last.mode} mode, ${fmtDate(last.date)}` : "not done yet"}`);
    });
    return lines.join("\n");
  }

  /* ------------------------------------------------------------------
     HOMEWORK
  ------------------------------------------------------------------ */
  function renderHomework() {
    const data = Store.load();
    const list = HOMEWORK.map((h) => ({ h, s: hwStatus(h, data) }));
    const todo = list.filter((x) => !x.s.done).sort((a, b) => (a.h.due || "9999").localeCompare(b.h.due || "9999"));
    const done = list.filter((x) => x.s.done).sort((a, b) => (b.h.due || "").localeCompare(a.h.due || ""));

    const item = ({ h, s }) => {
      const due = h.due ? parseDate(h.due) : null;
      const status = s.state === "done" ? `<span class="tag green">Done ✓</span>`
        : s.state === "overdue" ? `<span class="tag red">Overdue by ${-s.days} day${s.days === -1 ? "" : "s"}</span>`
        : s.days === 0 ? `<span class="tag amber">Due today</span>`
        : s.state === "soon" ? `<span class="tag amber">Due in ${s.days} day${s.days === 1 ? "" : "s"}</span>`
        : s.days != null ? `<span class="tag">Due in ${s.days} days</span>` : "";
      return `
        <article class="card hw ${s.state}">
          <div class="hw-date">${due ? `<div class="d">${due.getDate()}</div><div class="m">${due.toLocaleDateString("en-GB", { month: "short" })}</div>` : `<div class="d">–</div><div class="m">no date</div>`}</div>
          <div>
            <div class="tags" style="margin-bottom:.35rem">${status}${h.group ? `<span class="tag">${esc(h.group)}</span>` : ""}<span class="tag">${h.mode === "practice" ? "🎯 Practice mode" : "⏱ Exam mode"}</span></div>
            <h3>${esc(h.title)}</h3>
            ${h.instructions ? `<p class="small" style="color:var(--ink-2)">${esc(h.instructions)}</p>` : ""}
            <p class="small muted" style="margin:0">${h.set ? `Set ${fmtDate(h.set)}` : ""}${h.set && h.due ? " · " : ""}${h.due ? `Due ${fmtDate(h.due, { weekday: "long", day: "numeric", month: "long" })}` : ""}</p>
            <div class="hw-papers">
              ${(h.paperIds || []).map((pid) => {
                const p = paperById(pid);
                const ok = s.donePapers.includes(pid);
                return p ? `
                  <div class="hw-paper">
                    <span>${ok ? "✅" : "⬜"} ${esc(p.title)}</span>
                    <a class="btn sm ${ok ? "secondary" : ""}" href="#hw${HOMEWORK.indexOf(h)}-paper-${esc(pid)}">${ok ? "Redo" : "Start"}</a>
                  </div>` : `<div class="hw-paper"><span class="muted">⚠ Paper "${esc(pid)}" isn't uploaded yet</span></div>`;
              }).join("")}
            </div>
          </div>
          <div class="hw-actions stack">
            <button class="btn secondary sm" data-copy="${esc(h.id)}">📋 Copy result</button>
            <label class="check small"><input type="checkbox" data-done="${esc(h.id)}" ${s.manual ? "checked" : ""}> Mark as done</label>
          </div>
        </article>`;
    };

    app.innerHTML = `
      <div class="page-head">
        <h1>Homework</h1>
        <p>Listening homework set by Miss Avalos. Open a paper from here so your score is linked to the homework, then copy your result and send it to her.</p>
      </div>
      ${!HOMEWORK.length ? `
        <div class="empty">
          <div class="icon">📭</div>
          <h2>No homework set</h2>
          <p>Nothing to do right now — but you can always <a href="#practice">practise a listening</a>. 😉</p>
        </div>` : `
        <h2 style="margin-bottom:.9rem">To do <span class="muted">(${todo.length})</span></h2>
        <div class="stack">${todo.length ? todo.map(item).join("") : `<p class="muted">All caught up — ¡fenomenal! 🎉</p>`}</div>
        ${done.length ? `<h2 style="margin:2rem 0 .9rem">Completed <span class="muted">(${done.length})</span></h2><div class="stack">${done.map(item).join("")}</div>` : ""}`}`;

    $$("[data-copy]").forEach((b) => b.addEventListener("click", () => copyText(resultText(hwById(b.dataset.copy)))));
    $$("[data-done]").forEach((c) => c.addEventListener("change", () => {
      Store.update((d) => { if (c.checked) d.hwDone[c.dataset.done] = new Date().toISOString(); else delete d.hwDone[c.dataset.done]; });
      renderHomework(); updateBadge();
    }));
  }

  /* ------------------------------------------------------------------
     PROGRESS
  ------------------------------------------------------------------ */
  function renderProgress() {
    const data = Store.load();
    const atts = data.attempts.slice().sort((a, b) => b.date.localeCompare(a.date));
    const avg = atts.length ? Math.round(atts.reduce((t, a) => t + pct(a.score, a.total), 0) / atts.length) : null;
    const best = atts.length ? Math.max(...atts.map((a) => pct(a.score, a.total))) : null;
    const papersDone = new Set(atts.map((a) => a.paperId)).size;
    const last12 = atts.slice(0, 12).reverse();
    const themeStats = Object.keys(THEMES).map((k) => {
      const rel = atts.filter((a) => ((paperById(a.paperId) || {}).themes || []).includes(k));
      return { k, n: rel.length, avg: rel.length ? Math.round(rel.reduce((t, a) => t + pct(a.score, a.total), 0) / rel.length) : null };
    });

    app.innerHTML = `
      <div class="page-head">
        <h1>My progress</h1>
        <p>Your scores are saved in this browser on this device. Use the backup buttons at the bottom to keep a copy or move them to another device.</p>
      </div>

      <div class="card" style="margin-bottom:1.25rem">
        <div class="row">
          <div style="flex:1;min-width:220px">
            <label for="name">Your name <span class="hint">(goes on results you send Miss Avalos)</span></label>
            <input type="text" id="name" value="${esc(data.name)}" placeholder="e.g. Sofía García">
          </div>
          <button class="btn" id="save-name" style="align-self:flex-end">Save</button>
        </div>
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
            ${last12.map((a) => `<div class="col" style="height:${Math.max(3, pct(a.score, a.total))}%" title="${esc((paperById(a.paperId) || {}).title || a.paperId)} — ${pct(a.score, a.total)}%"><span>${pct(a.score, a.total)}</span></div>`).join("")}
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
                  <td>${p ? `<a href="#paper-${esc(p.id)}">${esc(p.title)}</a>` : esc(a.paperId)}${a.hwId ? ` <span class="tag">HW</span>` : ""}</td>
                  <td>${a.mode === "exam" ? "⏱ Exam" : "🎯 Practice"}</td>
                  <td><span class="bar-mini"><span style="width:${pct(a.score, a.total)}%"></span></span>${a.score}/${a.total} (${pct(a.score, a.total)}%)</td>
                  <td>${a.seconds ? fmtClock(a.seconds) : "–"}</td>
                  <td><button class="btn ghost sm" data-del="${esc(a.id)}" title="Delete attempt">✕</button></td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>` : `
      <div class="empty" style="margin-bottom:1.25rem">
        <div class="icon">📈</div>
        <h2>No attempts yet</h2>
        <p>Do a listening and save your score — your progress will appear here.</p>
        <a class="btn" href="#practice">Go to practice</a>
      </div>`}

      <div class="card flat">
        <h3>Backup</h3>
        <p class="small muted">Scores live in this browser only. Copy or download a backup to keep them safe, then paste or import it on another device.</p>
        <div class="row">
          <button class="btn secondary sm" id="copy-backup">📋 Copy backup</button>
          <button class="btn secondary sm" id="export">⬇ Download backup</button>
          <button class="btn secondary sm" id="paste-backup">📥 Paste backup</button>
          <label class="btn secondary sm" style="margin:0">⬆ Import file<input type="file" id="import" accept="application/json" hidden></label>
          <span class="spacer"></span>
          <button class="btn ghost sm" id="reset" style="color:var(--red)">Delete all my data</button>
        </div>
      </div>`;

    $("#save-name").addEventListener("click", () => {
      Store.update((d) => (d.name = $("#name").value.trim()));
      toast("Name saved ✓");
    });
    $$("[data-del]").forEach((b) => b.addEventListener("click", async () => {
      if (!(await ask("Delete this attempt?"))) return;
      Store.update((d) => (d.attempts = d.attempts.filter((a) => a.id !== b.dataset.del)));
      renderProgress(); updateBadge();
    }));
    $("#export").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(Store.load(), null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `avalos-lab-progress-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    $("#copy-backup").addEventListener("click", () => copyText(JSON.stringify(Store.load())));
    const importText = (text) => {
      try {
        const incoming = JSON.parse(text);
        if (!Array.isArray(incoming.attempts)) throw new Error("bad file");
        Store.update((d) => {
          const ids = new Set(d.attempts.map((a) => a.id));
          incoming.attempts.forEach((a) => { if (!ids.has(a.id)) d.attempts.push(a); });
          Object.assign(d.hwDone, incoming.hwDone || {});
          if (!d.name && incoming.name) d.name = incoming.name;
        });
        toast("Imported ✓");
        renderProgress(); updateBadge();
      } catch (err) { toast("That backup couldn't be imported"); }
    };
    $("#import").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (f) importText(await f.text());
    });
    $("#paste-backup").addEventListener("click", async () => {
      const text = await ask("Paste your Avalos Lab backup below:", { input: true, okText: "Import" });
      if (text) importText(text);
    });
    $("#reset").addEventListener("click", async () => {
      if (!(await ask("Delete ALL your scores and homework ticks on this device? This can't be undone."))) return;
      try { localStorage.removeItem(storeKey()); localStorage.removeItem(LEGACY_KEY); } catch (e) { /* ignore */ }
      renderProgress(); updateBadge();
    });
  }

  /* ------------------------------------------------------------------
     TEACHER TOOLS
  ------------------------------------------------------------------ */
  function renderTeacher() {
    const slug = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const iso = (d) => d.toISOString().slice(0, 10);
    const inAWeek = new Date(Date.now() + 7 * 86400000);

    app.innerHTML = `
      <div class="page-head">
        <h1>Teacher tools</h1>
        <p>For Miss Avalos. Fill in a form and the site writes the entry for you — copy it into the right file (or send it to whoever manages the site) and it appears for everyone.</p>
      </div>

      <div class="callout info" style="margin-bottom:1.25rem">
        <strong>How publishing works:</strong> papers live in <code>data/papers.js</code> and homework in <code>data/homework.js</code>.
        Audio and PDFs go in the <code>papers/</code> folder. On GitHub you can edit these files right in the browser (✏️ pencil icon → paste → <em>Commit changes</em>) and the site updates within a minute or two.
      </div>

      <div class="grid grid-2">
        <!-- Homework builder -->
        <section class="card">
          <h2>📌 Set homework</h2>
          <div class="field"><label for="hw-title">Title</label><input type="text" id="hw-title" placeholder="e.g. Paper 1 practice — exam conditions"></div>
          <div class="grid" style="grid-template-columns:1fr 1fr;gap:.75rem">
            <div class="field"><label for="hw-set">Date set</label><input type="date" id="hw-set" value="${iso(new Date())}"></div>
            <div class="field"><label for="hw-due">Due date</label><input type="date" id="hw-due" value="${iso(inAWeek)}"></div>
          </div>
          <div class="grid" style="grid-template-columns:1fr 1fr;gap:.75rem">
            <div class="field"><label for="hw-group">Class / group <span class="hint">(optional)</span></label><input type="text" id="hw-group" placeholder="e.g. Year 11"></div>
            <div class="field"><label for="hw-mode">Mode</label><select id="hw-mode"><option value="exam">⏱ Exam (timed, limited plays)</option><option value="practice">🎯 Practice (free)</option></select></div>
          </div>
          <div class="field">
            <label>Papers</label>
            ${PAPERS.length ? `<div class="check-list">${PAPERS.map((p) => `<label class="check"><input type="checkbox" value="${esc(p.id)}" data-hwpaper> ${esc(p.title)}</label>`).join("")}</div>`
              : `<div class="callout">No papers have been added yet — add a paper first, or type paper ids below.</div>`}
            <input type="text" id="hw-extra" placeholder="Other paper ids, comma separated (optional)" style="margin-top:.5rem">
          </div>
          <div class="field"><label for="hw-instr">Instructions <span class="hint">(optional)</span></label><textarea id="hw-instr" placeholder="e.g. Do it in one go without stopping. Mark it with the mark scheme and send me your score."></textarea></div>
          <label>Paste this into <code>data/homework.js</code></label>
          <pre class="code" id="hw-out"></pre>
          <div class="row" style="margin-top:.6rem"><button class="btn" id="hw-copy">📋 Copy</button></div>
        </section>

        <!-- Paper builder -->
        <section class="card">
          <h2>🎧 Add a listening paper</h2>
          <div class="field"><label for="p-title">Title</label><input type="text" id="p-title" placeholder="e.g. June 2023 — Paper 1 Listening"></div>
          <div class="grid" style="grid-template-columns:1fr 1fr 1fr;gap:.75rem">
            <div class="field"><label for="p-type">Type</label><select id="p-type"><option>Past paper</option><option>Specimen</option><option>Practice</option><option>Exercise</option></select></div>
            <div class="field"><label for="p-series">Series</label><select id="p-series"><option>June</option><option>November</option><option>January</option><option>Specimen</option><option>Other</option></select></div>
            <div class="field"><label for="p-year">Year</label><input type="number" id="p-year" value="${new Date().getFullYear() - 1}"></div>
          </div>
          <div class="grid" style="grid-template-columns:1fr 1fr 1fr;gap:.75rem">
            <div class="field"><label for="p-marks">Total marks</label><input type="number" id="p-marks" value="40"></div>
            <div class="field"><label for="p-time">Minutes</label><input type="number" id="p-time" value="35"></div>
            <div class="field"><label for="p-plays">Plays / track</label><input type="number" id="p-plays" value="2" min="1"></div>
          </div>
          <div class="field">
            <label>Themes</label>
            <div class="row">${Object.entries(THEMES).map(([k, v]) => `<label class="check small" title="${esc(v)}"><input type="checkbox" value="${k}" data-ptheme> ${k}</label>`).join("")}</div>
          </div>
          <div class="field"><label for="p-folder">Folder name <span class="hint">(inside papers/ — auto from title)</span></label><input type="text" id="p-folder"></div>
          <div class="field">
            <label>Audio tracks <span class="hint">(one file per question, or one file for the whole paper)</span></label>
            <div class="track-rows" id="p-tracks"></div>
            <button class="btn secondary sm" id="p-add-track">+ Add track</button>
          </div>
          <div class="field"><label class="check"><input type="checkbox" id="p-has-tr"> There's a transcript PDF</label></div>
          <div class="field"><label for="p-notes">Note to students <span class="hint">(optional)</span></label><input type="text" id="p-notes"></div>
          <p class="small muted">Upload into <code>papers/<span id="p-folder-show"></span>/</code>: <code>question-paper.pdf</code>, <code>mark-scheme.pdf</code><span id="p-tr-file"></span> and the audio files listed above.</p>
          <label>Paste this into <code>data/papers.js</code></label>
          <pre class="code" id="p-out"></pre>
          <div class="row" style="margin-top:.6rem"><button class="btn" id="p-copy">📋 Copy</button></div>
        </section>
      </div>

      <section class="card" style="margin-top:1.25rem">
        <h2>📚 What's on the site now</h2>
        <p class="small muted">${PAPERS.length} paper${PAPERS.length === 1 ? "" : "s"} · ${HOMEWORK.length} homework task${HOMEWORK.length === 1 ? "" : "s"}</p>
        ${PAPERS.length ? `<div class="table-wrap"><table><thead><tr><th>Paper id</th><th>Title</th><th>Tracks</th><th>QP</th><th>MS</th></tr></thead><tbody>
          ${PAPERS.map((p) => `<tr><td><code>${esc(p.id)}</code></td><td>${esc(p.title)}</td><td>${(p.tracks || []).length}</td><td>${p.questionPaper ? "✓" : "—"}</td><td>${p.markScheme ? "✓" : "—"}</td></tr>`).join("")}
        </tbody></table></div>` : `<p class="muted">Nothing yet.</p>`}
        <h3 style="margin-top:1rem">Getting students' results</h3>
        <p class="small">Each student's scores are kept on their own device. On the Homework page they press <strong>📋 Copy result</strong> and paste it to you (Teams, email, Google Classroom…). It includes their name, the paper, score, mode and date.</p>
      </section>`;

    /* --- Homework builder --- */
    const hwOut = () => {
      const title = $("#hw-title").value.trim() || "Listening homework";
      const ids = [...$$("[data-hwpaper]:checked").map((c) => c.value),
        ...$("#hw-extra").value.split(",").map((s) => s.trim()).filter(Boolean)];
      const obj = {
        id: `hw-${$("#hw-set").value || iso(new Date())}-${slug(title).slice(0, 24)}`,
        title,
        ...($("#hw-group").value.trim() ? { group: $("#hw-group").value.trim() } : {}),
        set: $("#hw-set").value,
        due: $("#hw-due").value,
        paperIds: ids,
        mode: $("#hw-mode").value,
        instructions: $("#hw-instr").value.trim(),
      };
      $("#hw-out").textContent = toJs(obj);
    };
    $$("#hw-title, #hw-set, #hw-due, #hw-group, #hw-mode, #hw-extra, #hw-instr, [data-hwpaper]")
      .forEach((el) => el.addEventListener("input", hwOut));
    $("#hw-copy").addEventListener("click", () => copyText($("#hw-out").textContent));
    hwOut();

    /* --- Paper builder --- */
    let folderTouched = false;
    const addTrackRow = (label = "", file = "") => {
      const n = $$("#p-tracks .track-row").length + 1;
      const row = document.createElement("div");
      row.className = "track-row";
      row.innerHTML = `
        <input type="text" placeholder="Label, e.g. Questions 1–4" value="${esc(label || `Question ${n}`)}" data-tlabel>
        <input type="text" placeholder="file name" value="${esc(file || `track-${String(n).padStart(2, "0")}.mp3`)}" data-tfile>
        <button class="btn ghost sm" title="Remove">✕</button>`;
      $("button", row).addEventListener("click", () => { row.remove(); pOut(); });
      $$("input", row).forEach((i) => i.addEventListener("input", pOut));
      $("#p-tracks").appendChild(row);
    };
    const pOut = () => {
      const title = $("#p-title").value.trim() || "New listening paper";
      if (!folderTouched) $("#p-folder").value = slug(title);
      const folder = slug($("#p-folder").value) || "new-paper";
      const base = `papers/${folder}/`;
      const obj = {
        id: folder,
        title,
        type: $("#p-type").value,
        year: Number($("#p-year").value) || undefined,
        series: $("#p-series").value,
        totalMarks: Number($("#p-marks").value) || 40,
        timeMinutes: Number($("#p-time").value) || 35,
        playsPerTrack: Number($("#p-plays").value) || 2,
        themes: $$("[data-ptheme]:checked").map((c) => c.value),
        questionPaper: base + "question-paper.pdf",
        markScheme: base + "mark-scheme.pdf",
        ...($("#p-has-tr").checked ? { transcript: base + "transcript.pdf" } : {}),
        tracks: $$("#p-tracks .track-row").map((r) => ({
          label: $("[data-tlabel]", r).value.trim(),
          src: base + $("[data-tfile]", r).value.trim(),
        })),
        notes: $("#p-notes").value.trim(),
      };
      $("#p-folder-show").textContent = folder;
      $("#p-tr-file").innerHTML = $("#p-has-tr").checked ? ", <code>transcript.pdf</code>" : "";
      $("#p-out").textContent = toJs(obj);
    };
    $("#p-folder").addEventListener("input", () => { folderTouched = true; pOut(); });
    $$("#p-title, #p-type, #p-series, #p-year, #p-marks, #p-time, #p-plays, #p-has-tr, #p-notes, [data-ptheme]")
      .forEach((el) => el.addEventListener("input", pOut));
    $("#p-add-track").addEventListener("click", () => { addTrackRow(); pOut(); });
    $("#p-copy").addEventListener("click", () => copyText($("#p-out").textContent));
    addTrackRow();
    pOut();
  }

  /* Pretty-print an object as a JS object literal (unquoted keys) */
  function toJs(obj) {
    const json = JSON.stringify(obj, (k, v) => (v === undefined ? undefined : v), 2);
    return json.replace(/^(\s*)"([a-zA-Z_][a-zA-Z0-9_]*)":/gm, "$1$2:") + ",";
  }

  /* ------------------------------------------------------------------
     Boot
  ------------------------------------------------------------------ */
  $(".nav-toggle").addEventListener("click", (e) => {
    const nav = $(".nav");
    nav.classList.toggle("open");
    e.currentTarget.setAttribute("aria-expanded", nav.classList.contains("open"));
  });
  function start() {
    $$('[data-nav="teacher"]').forEach((a) => (a.hidden = !canTeach()));
    window.addEventListener("hashchange", route);
    window.addEventListener("storage", updateBadge);
    route();
  }
  if (Auth) Auth.start(start); else start();
})();
