/* =====================================================================
   AVALOS LAB — Google sign-in (Google Identity Services)
   Shows the login screen until someone signs in with an allowed Google
   account, then calls AvalosAuth.start(onSignedIn).

   Note: this runs in the browser, so it's a sign-in gate, not a vault —
   it decides who gets the app, but files on a static host are still
   reachable by direct link.
   ===================================================================== */
(function () {
  "use strict";

  const CFG = window.AVALOS_CONFIG || {};
  const CLIENT_ID = (CFG.googleClientId || "").trim();
  const SESSION_KEY = "avalosLab.session";
  const lower = (a) => (a || []).map((s) => String(s).trim().toLowerCase()).filter(Boolean);
  const DOMAINS = lower(CFG.allowedDomains);
  const EMAILS = lower(CFG.allowedEmails);
  const TEACHERS = lower(CFG.teacherEmails);
  const DAYS = Number(CFG.sessionDays) || 30;

  let user = null;
  let onSignedIn = null;

  const $ = (s) => document.querySelector(s);

  /* ---------- session ---------- */
  function readSession() {
    try {
      const s = JSON.parse(localStorage.getItem(SESSION_KEY));
      if (s && s.email && s.until > Date.now() && isAllowed(s.email)) return s;
    } catch (e) { /* ignore */ }
    return null;
  }
  function writeSession(s) {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ }
  }
  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ }
  }

  /* ---------- rules ---------- */
  function isAllowed(email) {
    email = String(email).toLowerCase();
    if (TEACHERS.includes(email)) return true;
    if (!DOMAINS.length && !EMAILS.length) return true;
    const domain = email.split("@")[1] || "";
    return DOMAINS.includes(domain) || EMAILS.includes(email);
  }
  function isTeacher(email) {
    return !TEACHERS.length || TEACHERS.includes(String(email || "").toLowerCase());
  }

  /* ---------- Google credential ---------- */
  function decodeJwt(token) {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(part + "===".slice((part.length + 3) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function handleCredential(resp) {
    let p;
    try { p = decodeJwt(resp.credential); } catch (e) { return showMsg("Sign-in failed — please try again.", true); }
    const issOk = p.iss === "accounts.google.com" || p.iss === "https://accounts.google.com";
    if (p.aud !== CLIENT_ID || !issOk || (p.exp && p.exp * 1000 < Date.now())) {
      return showMsg("Sign-in failed — please try again.", true);
    }
    if (p.email_verified === false) return showMsg("That Google account's email isn't verified.", true);
    if (!isAllowed(p.email)) {
      try { google.accounts.id.disableAutoSelect(); } catch (e) { /* ignore */ }
      const hint = DOMAINS.length ? ` Use your <strong>@${DOMAINS[0]}</strong> account.` : "";
      return showMsg(`<strong>${escapeHtml(p.email)}</strong> isn't allowed into Avalos Lab.${hint}`, true);
    }
    const s = {
      email: p.email,
      name: p.name || p.email,
      firstName: p.given_name || (p.name || "").split(" ")[0] || "",
      picture: p.picture || "",
      until: Date.now() + DAYS * 86400000,
    };
    writeSession(s);
    enter(s);
  }

  /* ---------- UI ---------- */
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function showMsg(html, isError) {
    const m = $("#login-msg");
    m.innerHTML = html;
    m.className = "login-msg" + (isError ? " error" : "");
    m.hidden = false;
  }

  function showLogin() {
    document.body.classList.add("locked");
    $("#login").hidden = false;

    if (!CLIENT_ID) {
      $("#gsi-btn").innerHTML = `<button class="btn google-fake" disabled>${G_LOGO} Sign in with Google</button>`;
      showMsg("Google sign-in isn't switched on yet. Whoever runs the site needs to add a Google Client ID in <code>js/config.js</code> (see the README).", true);
      return;
    }
    if (location.protocol === "file:") {
      showMsg("Google sign-in doesn't work when the file is opened directly. Open the site from its web address (or run a local server).", true);
    }

    let tries = 0;
    (function waitForGoogle() {
      if (window.google && google.accounts && google.accounts.id) {
        google.accounts.id.initialize({
          client_id: CLIENT_ID,
          callback: handleCredential,
          auto_select: true,
          cancel_on_tap_outside: true,
          ux_mode: "popup",
        });
        google.accounts.id.renderButton($("#gsi-btn"), {
          theme: "filled_black", size: "large", shape: "pill", text: "signin_with", logo_alignment: "left", width: 280,
        });
        google.accounts.id.prompt();
        return;
      }
      if (++tries > 80) {
        showMsg("Couldn't reach Google. Check your internet connection (or school filter) and reload the page.", true);
        return;
      }
      setTimeout(waitForGoogle, 100);
    })();
  }

  function renderUserChip(s) {
    const chip = $("#user-chip");
    const initial = escapeHtml((s.firstName || s.email)[0].toUpperCase());
    chip.innerHTML = `
      <span class="avatar">${s.picture ? `<img src="${escapeHtml(s.picture)}" alt="" referrerpolicy="no-referrer" onerror="this.replaceWith(document.createTextNode('${initial}'))">` : initial}</span>
      <span class="user-name" title="${escapeHtml(s.email)}">${escapeHtml(s.firstName || s.name)}</span>
      <button class="btn ghost sm" id="sign-out">Sign out</button>`;
    chip.hidden = false;
    $("#sign-out").addEventListener("click", signOut);
  }

  function enter(s) {
    user = s;
    $("#login").hidden = true;
    document.body.classList.remove("locked");
    renderUserChip(s);
    if (onSignedIn) { const f = onSignedIn; onSignedIn = null; f(s); }
  }

  function signOut() {
    clearSession();
    try { google.accounts.id.disableAutoSelect(); } catch (e) { /* ignore */ }
    location.hash = "";
    location.reload();
  }

  const G_LOGO = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.5 2.4-7.2 2.4-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

  /* ---------- public ---------- */
  window.AvalosAuth = {
    start(cb) {
      onSignedIn = cb;
      const s = readSession();
      if (s) enter(s); else showLogin();
    },
    user: () => user,
    isTeacher: () => !!user && isTeacher(user.email),
    signOut,
  };
})();
