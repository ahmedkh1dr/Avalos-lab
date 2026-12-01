/* =====================================================================
   AVALOS LAB — sign-in
   Step 1: "I'm a student" / "I'm a teacher"
   Step 2: Sign in with Google → the server checks the Google token and
           the role (teachers must be on the server's teacher list) and
           returns a session token used for every API call.
   ===================================================================== */
(function () {
  "use strict";

  const CFG = window.AVALOS_CONFIG || {};
  const CLIENT_ID = (CFG.googleClientId || "").trim();
  const TOKEN_KEY = "avalosLab.token";

  let token = null;
  let user = null;
  let role = null;
  let onSignedIn = null;
  let gsiReady = false;

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Normal: remembered on this device (localStorage). Shared computer: only until the browser closes (sessionStorage).
  function readToken() {
    try { return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY); } catch (e) { return null; }
  }
  function saveToken(t, shared) {
    token = t;
    try {
      sessionStorage.removeItem(TOKEN_KEY); localStorage.removeItem(TOKEN_KEY);
      if (t) (shared ? sessionStorage : localStorage).setItem(TOKEN_KEY, t);
    } catch (e) { /* ignore */ }
  }

  /* ---------- API ---------- */
  async function api(path, { method = "GET", body, quiet401 = false } = {}) {
    const headers = {};
    if (body) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = "Bearer " + token;
    let r;
    try {
      r = await fetch("/api/" + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch (e) {
      const err = new Error("Couldn't reach Avalos Lab. Check your internet connection.");
      err.code = "offline";
      throw err;
    }
    let data = {};
    try { data = await r.json(); } catch (e) { /* ignore */ }
    if (r.status === 401 && token && !quiet401) {
      saveToken(null);
      location.reload();
    }
    if (!r.ok) {
      const err = new Error(data.error || `Something went wrong (${r.status}).`);
      err.status = r.status; err.code = data.code;
      throw err;
    }
    return data;
  }

  /* ---------- login UI ---------- */
  function showMsg(html, kind) {
    const m = $("#login-msg");
    if (!html) { m.hidden = true; return; }
    m.innerHTML = html;
    m.className = "login-msg" + (kind === "error" ? " error" : "");
    m.hidden = false;
  }

  function showStep(step) {
    $("#step-role").hidden = step !== "role";
    $("#step-google").hidden = step !== "google";
  }

  function chooseRole(r) {
    role = r;
    showMsg("");
    $("#google-title").textContent = r === "teacher" ? "Sign in as a teacher" : "Sign in as a student";
    $("#google-sub").textContent = r === "teacher"
      ? "Use the Google account your teacher access is registered to."
      : "Use your own Google account so your scores are saved to you.";
    $("#step-google").dataset.role = r;
    $("#teacher-code-wrap").hidden = r !== "teacher";
    showStep("google");
    renderGoogleButton();
  }

  function renderGoogleButton() {
    const box = $("#gsi-btn");
    box.innerHTML = "";
    if (!CLIENT_ID) {
      showMsg("Google sign-in isn't set up yet (missing Client ID in <code>js/config.js</code>).", "error");
      return;
    }
    let tries = 0;
    (function wait() {
      if (window.google && google.accounts && google.accounts.id) {
        if (!gsiReady) {
          google.accounts.id.initialize({ client_id: CLIENT_ID, callback: onCredential, auto_select: false, ux_mode: "popup" });
          gsiReady = true;
        }
        google.accounts.id.renderButton(box, {
          theme: "filled_black", size: "large", shape: "pill", text: "signin_with", logo_alignment: "left", width: 280,
        });
        return;
      }
      if (++tries > 80) { showMsg("Couldn't reach Google. Check your internet connection (or school filter) and reload.", "error"); return; }
      setTimeout(wait, 100);
    })();
  }

  async function onCredential(resp) {
    showMsg("Signing you in…");
    try {
      const shared = $("#shared").checked;
      const code = role === "teacher" ? $("#teacher-code").value.trim() : "";
      const out = await api("auth", { method: "POST", body: { credential: resp.credential, role, code, shared } });
      saveToken(out.token, shared);
      enter(out.user);
    } catch (e) {
      try { google.accounts.id.disableAutoSelect(); } catch (_) { /* ignore */ }
      showMsg(esc(e.message), "error");
    }
  }

  function showLogin() {
    document.body.classList.add("locked");
    $("#login").hidden = false;
    showStep("role");
  }

  function renderUserChip(u) {
    const chip = $("#user-chip");
    const initial = esc((u.firstName || u.email || "?")[0].toUpperCase());
    chip.innerHTML = `
      <span class="avatar">${u.picture ? `<img src="${esc(u.picture)}" alt="" referrerpolicy="no-referrer">` : initial}</span>
      <span class="user-meta">
        <span class="user-name" title="${esc(u.email)}">${esc(u.firstName || u.name)}</span>
        <span class="role-pill ${u.role}">${u.role === "teacher" ? "Teacher" : "Student"}</span>
      </span>
      <button class="btn ghost sm" id="sign-out">Sign out</button>`;
    const img = chip.querySelector("img");
    if (img) img.addEventListener("error", () => { img.replaceWith(document.createTextNode(initial)); });
    chip.hidden = false;
    $("#sign-out").addEventListener("click", signOut);
  }

  function enter(u) {
    user = u;
    document.body.classList.remove("locked");
    document.body.dataset.role = u.role;
    $("#login").hidden = true;
    renderUserChip(u);
    if (onSignedIn) { const f = onSignedIn; onSignedIn = null; f(u); }
  }

  async function signOut() {
    try { await api("auth", { method: "DELETE", quiet401: true }); } catch (e) { /* ignore */ }
    saveToken(null);
    try { google.accounts.id.disableAutoSelect(); } catch (e) { /* ignore */ }
    location.hash = "";
    location.reload();
  }

  /* ---------- start ---------- */
  document.querySelectorAll("[data-pick-role]").forEach((b) => b.addEventListener("click", () => chooseRole(b.dataset.pickRole)));
  $("#role-back").addEventListener("click", () => { showMsg(""); showStep("role"); });

  window.AvalosAuth = {
    async start(cb) {
      onSignedIn = cb;
      token = readToken();
      if (!token) return showLogin();
      try {
        const out = await api("auth", { quiet401: true });
        enter(out.user);
      } catch (e) {
        if (e.status === 401 || e.status === 403) saveToken(null);
        showLogin();
        if (e.status !== 401) showMsg(esc(e.message), "error");
      }
    },
    user: () => user,
    token: () => token,
    api,
    signOut,
  };
})();
