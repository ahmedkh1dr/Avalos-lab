/* /api/auth
   POST   {credential, role, code?, shared?}  → verify Google ID token, check role
          (new teachers need the teacher code), start a session (12 h if shared computer)
   GET                        → who am I (from session token)
   DELETE                     → sign out
*/
const L = require("./_lib");

async function verifyGoogle(credential) {
  if (typeof credential !== "string" || credential.length > 5000) throw new L.HttpError(400, "Sign-in failed. Please try again.");
  const r = await fetch(`${L.TOKENINFO}?id_token=${encodeURIComponent(credential)}`);
  if (!r.ok) throw new L.HttpError(401, "Google couldn't confirm that sign-in. Please try again.");
  const p = await r.json();
  const issOk = p.iss === "accounts.google.com" || p.iss === "https://accounts.google.com";
  const verified = p.email_verified === true || p.email_verified === "true";
  if (p.aud !== L.CLIENT_ID || !issOk || !p.email || Number(p.exp) * 1000 < Date.now()) {
    throw new L.HttpError(401, "Google couldn't confirm that sign-in. Please try again.");
  }
  if (!verified) throw new L.HttpError(403, "That Google account's email isn't verified.");
  return p;
}

const publicUser = (s) => ({ email: s.email, name: s.name, firstName: s.firstName, picture: s.picture, role: s.role });

module.exports = L.handler({
  async POST(req, res) {
    const body = L.readBody(req);
    const role = body.role === "teacher" ? "teacher" : body.role === "student" ? "student" : null;
    if (!role) throw new L.HttpError(400, "Choose whether you're a student or a teacher.");
    const p = await verifyGoogle(body.credential);
    const email = String(p.email).toLowerCase();

    if (role === "teacher") {
      const seat = await L.claimTeacherSeat(email, body.code);
      if (!seat.ok && seat.reason === "need-code") {
        throw new L.HttpError(403, `To become a teacher on Avalos Lab you need the teacher code. Type it in the box above and sign in again. If you're a student, go back and choose "I'm a student".`, "need-code");
      }
      if (!seat.ok && seat.reason === "bad-code") {
        throw new L.HttpError(403, `That teacher code isn't right. Check it and sign in again. If you're a student, go back and choose "I'm a student".`, "bad-code");
      }
      if (!seat.ok && seat.reason === "full") {
        throw new L.HttpError(403, `Avalos Lab already has its ${L.MAX_TEACHERS} teachers, so ${email} can't be added as a teacher. If you're a student, go back and choose "I'm a student".`, "teachers-full");
      }
      if (!seat.ok) {
        throw new L.HttpError(403, `${email} isn't registered as a teacher. If you're a student, go back and choose "I'm a student".`, "not-teacher");
      }
    }

    const now = new Date().toISOString();
    const [rawUser] = await L.redis([["GET", `user:${email}`]]);
    const prev = L.parse(rawUser) || {};
    const profile = {
      ...prev, // keep everything already saved (year group, etc.)
      email,
      name: L.str(p.name || email, 120),
      firstName: L.str(p.given_name || String(p.name || "").split(" ")[0], 60),
      picture: L.str(p.picture, 500),
      firstSeen: prev.firstSeen || now,
      lastSeen: now,
      logins: (prev.logins || 0) + 1,
      roles: [...new Set([...(prev.roles || []), role])],
    };
    const session = { email, role, name: profile.name, firstName: profile.firstName, picture: profile.picture };
    const token = L.newId(32);
    await L.redis([
      ["SET", `user:${email}`, JSON.stringify(profile)],
      ["SADD", "users", email],
      ["SET", `sess:${token}`, JSON.stringify(session), "EX", String(body.shared ? L.SHARED_SESSION_TTL : L.SESSION_TTL)],
    ]);
    res.status(200).json({ token, user: publicUser(session) });
  },

  async GET(req, res) {
    const s = await L.requireSession(req);
    res.status(200).json({ user: publicUser(s) });
  },

  async DELETE(req, res) {
    const token = L.tokenFrom(req);
    if (token) await L.redis([["DEL", `sess:${token}`]]);
    res.status(200).json({ ok: true });
  },
});
