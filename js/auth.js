/* =====================================================================
   AVALOS LAB — sign-in
   Step 1: "I'm a student" / "I'm a teacher"
   Step 2: Sign in with Google → the server checks the Google token and
           the role (new teachers need the teacher code) and returns a
           session token used for every API call.
   If a session runs out while the site is open, the sign-in screen is shown
   on top of the page and the request is retried afterwards — nothing on the
   page (like an unsaved score) is lost.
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
  let reauth = null; // { promise, resolve } while asking an already-signed-in person to sign in again

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Normal: remembered on this device (localStorage). Shared computer: only until the browser closes (sessionStorage).
  function readToken() {
    try { return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY); } catch (e) { return null; }
  }
  function wasShared() {
    try { return !!sessionStorage.getItem(TOKEN_KEY); } catch (e) { return false; }
  }
  function saveToken(t, shared) {
    token = t;
    try {
      sessionStorage.removeItem(TOKEN_KEY); localStorage.removeItem(TOKEN_KEY);
      if (t) (shared ? sessionStorage : localStorage).setItem(TOKEN_KEY, t);
    } catch (e) { /* ignore */ }
  }

  /* ---------- API ---------- */
  async function api(path, opts = {}) {
    const { method = "GET", body, quiet401 = false, retried = false } = opts;
    const headers = {};
    if (body) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = "Bearer " + token;
    let r;
    try {
      r = await fetch("/api/" + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch (e) {
      const err = new Error("Couldn't reach Avalos Lab. Check your internet connection and try again.");
      err.code = "offline";
      throw err;
    }
    let data = {};
    try { data = await r.json(); } catch (e) { /* ignore */ }
    if (r.status === 401 && token && !quiet401) {
      if (data.code === "removed") { showRemoved(data.error); throw Object.assign(new Error(data.error), { status: 401, code: "removed" }); }
      if (user && !retried) {
        await signInAgain();                    // shows Google sign-in over the page
        return api(path, { ...opts, retried: true }); // …then carries on with the same request
      }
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
      ? "First time as a teacher? Type the teacher code below, then sign in with Google. Already a teacher here? Just sign in."
      : "Use your own Google account so your scores are saved to you.";
    $("#step-google").dataset.role = r;
    $("#teacher-code-wrap").hidden = r !== "teacher";
    $("#role-back").hidden = false;
    $("#reauth-signout").hidden = true;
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
        // Fit the button to the card (Google allows 200–400px), so it never sticks out on small phones.
        const width = Math.max(200, Math.min(280, Math.floor(box.getBoundingClientRect().width) || 280));
        google.accounts.id.renderButton(box, {
          theme: "filled_black", size: "large", shape: "pill", text: "signin_with", logo_alignment: "left", width,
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
      const out = await api("auth", { method: "POST", body: { credential: resp.credential, role, code, shared }, quiet401: true });
      if (reauth) {
        if (out.user.email !== user.email || out.user.role !== user.role) {
          // A different person signed in: start fresh for them.
          saveToken(out.token, shared);
          location.hash = "";
          location.reload();
          return;
        }
        saveToken(out.token, shared);
        hideLogin();
        const r = reauth; reauth = null;
        r.resolve();
        return;
      }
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
  function hideLogin() {
    document.body.classList.remove("locked");
    $("#login").hidden = true;
    showMsg("");
  }

  /* Sign-in ran out while the page is open: ask the same person to sign in again, keep the page. */
  function signInAgain() {
    if (reauth) return reauth.promise;
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    reauth = { promise, resolve };
    role = user.role;
    document.body.classList.add("locked");
    $("#login").hidden = false;
    $("#google-title").textContent = "Please sign in again";
    $("#google-sub").textContent = `Your sign-in has run out. Sign in again as ${user.email} to carry on — nothing on this page is lost.`;
    $("#teacher-code-wrap").hidden = true;
    $("#role-back").hidden = true;
    $("#reauth-signout").hidden = false;
    $("#shared").checked = wasShared();
    showMsg("");
    showStep("google");
    renderGoogleButton();
    return promise;
  }

  function showRemoved(message) {
    saveToken(null);
    user = null; reauth = null;
    document.body.classList.add("locked");
    $("#login").hidden = false;
    showStep("role");
    showMsg(esc(message || "This account has been removed from Avalos Lab by a teacher."), "error");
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
      <button class="btn ghost sm chip-signout" id="sign-out">Sign out</button>`;
    const img = chip.querySelector("img");
    if (img) img.addEventListener("error", () => { img.replaceWith(document.createTextNode(initial)); });
    chip.hidden = false;
    $("#sign-out").addEventListener("click", signOut);
  }

  function enter(u) {
    user = u;
    hideLogin();
    document.body.dataset.role = u.role;
    renderUserChip(u);
    if (onSignedIn) { const f = onSignedIn; onSignedIn = null; f(u); }
  }

  async function signOut() {
    if (window.AvalosAuth.beforeSignOut && !(await window.AvalosAuth.beforeSignOut())) return;
    window.AvalosAuth.leaving = true;
    try { await api("auth", { method: "DELETE", quiet401: true }); } catch (e) { /* ignore */ }
    saveToken(null);
    try { google.accounts.id.disableAutoSelect(); } catch (e) { /* ignore */ }
    location.hash = "";
    location.reload();
  }

  /* ---------- start ---------- */
  document.querySelectorAll("[data-pick-role]").forEach((b) => b.addEventListener("click", () => chooseRole(b.dataset.pickRole)));
  $("#role-back").addEventListener("click", () => { showMsg(""); showStep("role"); });
  $("#reauth-signout").addEventListener("click", () => { reauth = null; saveToken(null); location.hash = ""; location.reload(); });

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
        if (e.status !== 401 && e.code !== "removed") showMsg(esc(e.message), "error");
      }
    },
    user: () => user,
    token: () => token,
    api,
    signOut,
    beforeSignOut: null, // set by the app: return false to stay (e.g. an exam is in progress)
    leaving: false,
  };
})();
