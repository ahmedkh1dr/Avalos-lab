/* Shared server helpers for Avalos Lab's API (Vercel serverless functions).
   Storage: Upstash Redis over its REST API (no npm packages needed).
   Keys:
     sess:<token>     JSON {email, role, name, firstName, picture}  (expires)
     user:<email>     JSON profile {email, name, firstName, picture, firstSeen, lastSeen, logins, roles[], year}
     users            SET of emails that have signed in
     hw               HASH homeworkId -> JSON homework
     att:<email>      HASH attemptId  -> JSON attempt
     done:<email>     HASH homeworkId -> ISO date (ticked "done" by the student)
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
const TOKENINFO = process.env.GOOGLE_TOKENINFO_URL || "https://oauth2.googleapis.com/tokeninfo";
const SESSION_TTL = 60 * 60 * 24 * 30; // 30 days
const SHARED_SESSION_TTL = 60 * 60 * 12; // 12 hours ("shared computer" ticked)
const TEACHER_CODE = String(process.env.TEACHER_CODE || "").trim();

class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

async function redis(cmds) {
  if (!R_URL || !R_TOKEN) {
    throw new HttpError(503, "Avalos Lab's database isn't connected yet. The site admin needs to connect one in Vercel (Storage).", "no-db");
  }
  const r = await fetch(R_URL.replace(/\/$/, "") + "/pipeline", {
    method: "POST",
    headers: { Authorization: `Bearer ${R_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new HttpError(502, "The database didn't respond. Please try again.");
  const out = await r.json();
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

const ENV_OPEN = String(process.env.ANYONE_CAN_BE_TEACHER || "").toLowerCase();
const OPEN_TEACHERS = ENV_OPEN ? ENV_OPEN === "true" : !!CONFIG.anyoneCanBeTeacher;
const isTeacherEmail = (email) => TEACHERS.includes(String(email || "").toLowerCase());
const MAX_TEACHERS = Math.max(1, Number(process.env.MAX_TEACHERS || CONFIG.maxTeachers || 3));

/* Teacher places are kept in the Redis set "teachers".
   claimTeacherSeat: called at teacher sign-in. Listed emails always get in.
   Others get in only if they already hold a place, or a place is free. */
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
const newId = (bytes = 6) => crypto.randomBytes(bytes).toString("hex");
const str = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
const YEARS = [7, 8, 9, 10, 11, 12, 13];
const toYear = (v) => { const n = Number(v); return YEARS.includes(n) ? n : null; };
/* Homework with no years is for everyone; otherwise only for those year groups. */
const hwIsFor = (hw, year) => !(hw.years && hw.years.length) || hw.years.includes(year);

function tokenFrom(req) {
  const h = String(req.headers.authorization || "");
  const t = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  return /^[a-f0-9]{64}$/.test(t) ? t : null;
}

async function getSession(req) {
  const token = tokenFrom(req);
  if (!token) return null;
  const [raw] = await redis([["GET", `sess:${token}`]]);
  const s = parse(raw);
  if (!s || !s.email) return null;
  // A teacher removed from the list / places loses teacher access immediately.
  if (s.role === "teacher" && !(await isTeacherNow(s.email))) return null;
  return { ...s, token };
}

async function requireSession(req, role) {
  const s = await getSession(req);
  if (!s) throw new HttpError(401, "Please sign in again.");
  if (role && s.role !== role) throw new HttpError(403, "You don't have access to that.");
  return s;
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
  CLIENT_ID, TOKENINFO, SESSION_TTL, SHARED_SESSION_TTL, HttpError,
  redis, parse, hashValues, hashObject, isTeacherEmail, claimTeacherSeat, MAX_TEACHERS, newId, str, isDate, YEARS, toYear, hwIsFor,
  tokenFrom, getSession, requireSession, readBody, handler,
};
