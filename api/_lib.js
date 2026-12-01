/* Shared server helpers for Avalos Lab's API (Vercel serverless functions).
   Storage: Upstash Redis over its REST API (no database package needed).
   Keys:
     sess:<token>     JSON {email, role, name, firstName, picture, shared}  (expires; renewed while in use)
     usess:<email>    SET of that person's session tokens (so a removed student can be signed out)
     user:<email>     JSON profile {email, name, firstName, picture, firstSeen, lastSeen, logins,
                      roles[], year, yearSetAt, hwDone{homeworkId: date}}
     users            SET of emails that have signed in
     blocked          SET of student emails a teacher removed (can't sign in as a student)
     hw               HASH homeworkId -> JSON homework
     att:<email>      HASH attemptId  -> JSON attempt
     done:<email>     (old) HASH homeworkId -> date. Moved into the profile on first read.
     teachers         SET of emails holding a teacher place (max MAX_TEACHERS)
     papers           HASH paperId -> JSON paper uploaded by a teacher (files in Vercel Blob)
*/
const crypto = require("crypto");
const CONFIG = require("./_config");

const CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || CONFIG.googleClientId || "").trim();
const TEACHERS = [...String(process.env.TEACHER_EMAILS || "").split(","), ...(CONFIG.teacherEmails || [])]
  .map((s) => String(s).trim().toLowerCase())
  .filter(Boolean);
const R_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const R_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
const JWKS_URL = process.env.GOOGLE_JWKS_URL || "https://www.googleapis.com/oauth2/v3/certs";
const TOKENINFO = process.env.GOOGLE_TOKENINFO_URL || "https://oauth2.googleapis.com/tokeninfo";
const SESSION_TTL = 60 * 60 * 24 * 30; // 30 days since last use
const SHARED_SESSION_TTL = 60 * 60 * 12; // 12 hours since last use ("shared computer" ticked)
const TEACHER_CODE = String(process.env.TEACHER_CODE || "").trim();

class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

/* ---------------- Redis (Upstash REST) ---------------- */
async function redis(cmds) {
  if (!R_URL || !R_TOKEN) {
    throw new HttpError(503, "Avalos Lab's database isn't connected yet. The site admin needs to connect one in Vercel (Storage).", "no-db");
  }
  let r;
  try {
    r = await fetch(R_URL.replace(/\/$/, "") + "/pipeline", {
      method: "POST",
      headers: { Authorization: `Bearer ${R_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(cmds),
    });
  } catch (e) {
    throw new HttpError(502, "The database didn't respond. Please try again.");
  }
  if (!r.ok) throw new HttpError(502, "The database didn't respond. Please try again.");
  const out = await r.json().catch(() => null);
  if (!Array.isArray(out)) throw new HttpError(502, "Database error. Please try again.");
  return out.map((x) => {
    if (x && x.error) throw new HttpError(502, "Database error. Please try again.");
    return x ? x.result : null;
  });
}

const parse = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
function hashValues(flat) {
  const out = [];
  for (let i = 0; i < (flat || []).length; i += 2) { const v = parse(flat[i + 1]); if (v) out.push(v); }
  return out;
}
function hashObject(flat) {
  const o = {};
  for (let i = 0; i < (flat || []).length; i += 2) o[flat[i]] = flat[i + 1];
  return o;
}

/* ---------------- Google sign-in check ----------------
   ID tokens are checked here with Google's public keys (signature, audience,
   issuer, expiry). Google's "tokeninfo" service is only used as a backup if
   the keys can't be downloaded. */
let jwksCache = { keys: null, until: 0 };
async function googleKeys(force) {
  if (!force && jwksCache.keys && Date.now() < jwksCache.until) return jwksCache.keys;
  const r = await fetch(JWKS_URL);
  if (!r.ok) throw new Error("jwks " + r.status);
  const j = await r.json();
  const m = /max-age=(\d+)/.exec(r.headers.get("cache-control") || "");
  jwksCache = { keys: Array.isArray(j.keys) ? j.keys : [], until: Date.now() + (m ? Number(m[1]) * 1000 : 3600 * 1000) };
  return jwksCache.keys;
}
const signInFailed = () => new HttpError(401, "Google couldn't confirm that sign-in. Please try again.");
function checkClaims(p) {
  const now = Date.now() / 1000;
  const issOk = p.iss === "accounts.google.com" || p.iss === "https://accounts.google.com";
  if (p.aud !== CLIENT_ID || !issOk || !p.email || !(Number(p.exp) > now - 60) || Number(p.iat || 0) > now + 300) throw signInFailed();
  if (!(p.email_verified === true || p.email_verified === "true")) throw new HttpError(403, "That Google account's email isn't verified.");
  return p;
}
async function tokeninfo(credential) {
  let r;
  try { r = await fetch(`${TOKENINFO}?id_token=${encodeURIComponent(credential)}`); } catch (e) { throw signInFailed(); }
  if (!r.ok) throw signInFailed();
  return checkClaims(await r.json());
}
async function verifyGoogleIdToken(credential) {
  if (typeof credential !== "string" || credential.length > 5000) throw new HttpError(400, "Sign-in failed. Please try again.");
  const parts = credential.split(".");
  if (parts.length !== 3) throw signInFailed();
  let header, payload;
  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch (e) { throw signInFailed(); }
  if (header.alg !== "RS256" || !header.kid) throw signInFailed();
  let keys;
  try { keys = await googleKeys(false); } catch (e) { return tokeninfo(credential); } // keys unreachable → backup check
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) { try { jwk = (await googleKeys(true)).find((k) => k.kid === header.kid); } catch (e) { /* ignore */ } }
  if (!jwk) throw signInFailed();
  let ok = false;
  try {
    ok = crypto.verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), crypto.createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(parts[2], "base64url"));
  } catch (e) { ok = false; }
  if (!ok) throw signInFailed();
  return checkClaims(payload);
}

/* ---------------- Teachers ---------------- */
const ENV_OPEN = String(process.env.ANYONE_CAN_BE_TEACHER || "").toLowerCase();
const OPEN_TEACHERS = ENV_OPEN ? ENV_OPEN === "true" : !!CONFIG.anyoneCanBeTeacher;
const isTeacherEmail = (email) => TEACHERS.includes(String(email || "").toLowerCase());
const MAX_TEACHERS = Math.max(1, Number(process.env.MAX_TEACHERS || CONFIG.maxTeachers || 3));

/* Teacher places are kept in the Redis set "teachers".
   claimTeacherSeat: called at teacher sign-in. Listed emails always get in.
   Others get in if they already hold a place, or with the teacher code while a place is free. */
function teacherCodeOk(code) {
  if (!TEACHER_CODE) return true; // no code configured
  const h = (v) => crypto.createHash("sha256").update(String(v || "").trim().toLowerCase()).digest();
  return crypto.timingSafeEqual(h(code), h(TEACHER_CODE));
}
async function claimTeacherSeat(email, code) {
  email = String(email).toLowerCase();
  if (isTeacherEmail(email)) { await redis([["SADD", "teachers", email]]); return { ok: true }; }
  if (!OPEN_TEACHERS) return { ok: false, reason: "not-listed" };
  const [member] = await redis([["SISMEMBER", "teachers", email]]);
  if (Number(member) === 1) return { ok: true }; // already holds a place: no code needed
  if (!teacherCodeOk(code)) return { ok: false, reason: String(code || "").trim() ? "bad-code" : "need-code" };
  const [, count] = await redis([["SADD", "teachers", email], ["SCARD", "teachers"]]);
  if (Number(count) > MAX_TEACHERS) {
    await redis([["SREM", "teachers", email]]);
    return { ok: false, reason: "full" };
  }
  return { ok: true };
}
/* Re-checked on every teacher request: still listed, or still holds a place. */
async function isTeacherNow(email) {
  if (isTeacherEmail(email)) return true;
  if (!OPEN_TEACHERS) return false;
  const [m] = await redis([["SISMEMBER", "teachers", String(email).toLowerCase()]]);
  return Number(m) === 1;
}

/* ---------------- Small helpers ---------------- */
const newId = (bytes = 6) => crypto.randomBytes(bytes).toString("hex");
const str = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
/* Whole number within [min, max]; blank/missing → the default (never 0 → min). */
const int = (v, min, max, dflt) => {
  if (v === "" || v == null) return dflt;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
};
const YEARS = [7, 8, 9, 10, 11, 12, 13];
const toYear = (v) => { const n = Number(v); return YEARS.includes(n) ? n : null; };
/* Homework with no years is for everyone; otherwise only for those year groups. */
const hwIsFor = (hw, year) => !(hw.years && hw.years.length) || hw.years.includes(year);
const BLOB_URL = /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/[A-Za-z0-9._\/-]+$/;
const blobUrl = (v) => { const s = str(v, 500); return BLOB_URL.test(s) ? s : ""; };

/* Delete files from Vercel Blob, but never keep the teacher waiting more than a few seconds. */
async function deleteBlobs(urls) {
  urls = [...new Set((urls || []).filter((u) => blobUrl(u)))];
  if (!urls.length || !process.env.BLOB_READ_WRITE_TOKEN) return;
  const del = require("@vercel/blob").del(urls).catch((e) => console.error("blob delete failed", e));
  await Promise.race([del, new Promise((r) => setTimeout(r, 4000))]);
}

/* ---------------- Sessions ---------------- */
function tokenFrom(req) {
  const h = String(req.headers.authorization || "");
  const t = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  return /^[a-f0-9]{64}$/.test(t) ? t : null;
}

async function getSession(req) {
  const token = tokenFrom(req);
  if (!token) return null;
  const [raw, ttl] = await redis([["GET", `sess:${token}`], ["TTL", `sess:${token}`]]);
  const s = parse(raw);
  if (!s || !s.email) return null;
  // A teacher removed from the list / places loses teacher access immediately.
  if (s.role === "teacher" && !(await isTeacherNow(s.email))) return null;
  // Keep people who are using the site signed in: renew once half the time has passed.
  const full = s.shared ? SHARED_SESSION_TTL : SESSION_TTL;
  if (Number(ttl) > 0 && Number(ttl) < full / 2) await redis([["EXPIRE", `sess:${token}`, String(full)]]);
  return { ...s, token };
}

async function requireSession(req, role) {
  const s = await getSession(req);
  if (!s) throw new HttpError(401, "Please sign in again.", "signed-out");
  if (role && s.role !== role) throw new HttpError(403, "You don't have access to that.");
  return s;
}

/* Removed students can't write anything (covers sign-ins made before removal). */
async function assertNotRemoved(s) {
  if (s.role !== "student") return;
  const [blocked] = await redis([["SISMEMBER", "blocked", s.email]]);
  if (Number(blocked) === 1) {
    await redis([["DEL", `sess:${s.token}`]]);
    throw new HttpError(401, "This account has been removed from Avalos Lab by a teacher.", "removed");
  }
}

function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return parse(req.body) || {};
  return {};
}

function handler(methods) {
  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const fn = methods[req.method];
    if (!fn) return res.status(405).json({ error: "Method not allowed" });
    try {
      await fn(req, res);
    } catch (e) {
      if (!e.status) console.error(e);
      res.status(e.status || 500).json({ error: e.status ? e.message : "Something went wrong. Please try again.", code: e.code });
    }
  };
}

module.exports = {
  CLIENT_ID, SESSION_TTL, SHARED_SESSION_TTL, HttpError,
  redis, parse, hashValues, hashObject, verifyGoogleIdToken,
  isTeacherEmail, claimTeacherSeat, MAX_TEACHERS,
  newId, str, isDate, int, YEARS, toYear, hwIsFor, blobUrl, deleteBlobs,
  tokenFrom, getSession, requireSession, assertNotRemoved, readBody, handler,
};
