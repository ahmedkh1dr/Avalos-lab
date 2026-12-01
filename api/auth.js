/* /api/auth
   POST   {credential, role, code?, shared?}  → check the Google ID token and the role
          (new teachers need the teacher code; removed students are refused), start a session
          (renewed while in use: 30 days, or 12 hours on a shared computer)
   GET    → who am I (from session token)
   DELETE → sign out
*/
const L = require("./_lib");

const publicUser = (s) => ({ email: s.email, name: s.name, firstName: s.firstName, picture: s.picture, role: s.role });

module.exports = L.handler({
  async POST(req, res) {
    const body = L.readBody(req);
    const role = body.role === "teacher" ? "teacher" : body.role === "student" ? "student" : null;
    if (!role) throw new L.HttpError(400, "Choose whether you're a student or a teacher.");
    const p = await L.verifyGoogleIdToken(body.credential);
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
    } else {
      const [blocked] = await L.redis([["SISMEMBER", "blocked", email]]);
      if (Number(blocked) === 1) {
        throw new L.HttpError(403, `${email} has been removed from Avalos Lab by a teacher. If you think this is a mistake, ask your teacher to let you back in.`, "removed");
      }
    }

    const now = new Date().toISOString();
    const [rawUser] = await L.redis([["GET", `user:${email}`]]);
    const prev = L.parse(rawUser) || {};
    const profile = {
      ...prev, // keep everything already saved (year group, ticks, etc.)
      email,
      name: L.str(p.name || email, 120),
      firstName: L.str(p.given_name || String(p.name || "").split(" ")[0], 60),
      picture: L.str(p.picture, 500),
      firstSeen: prev.firstSeen || now,
      lastSeen: now,
      logins: (prev.logins || 0) + 1,
      roles: [...new Set([...(prev.roles || []), role])],
      ...(rawUser ? {} : { hwDone: {} }), // brand-new accounts start with no "done" ticks
    };
    const shared = !!body.shared;
    const session = { email, role, name: profile.name, firstName: profile.firstName, picture: profile.picture, shared };
    const token = L.newId(32);
    await L.redis([
      ["SET", `user:${email}`, JSON.stringify(profile)],
      ["SADD", "users", email],
      ["SET", `sess:${token}`, JSON.stringify(session), "EX", String(shared ? L.SHARED_SESSION_TTL : L.SESSION_TTL)],
      ["SADD", `usess:${email}`, token],
      ["EXPIRE", `usess:${email}`, String(L.SESSION_TTL + 86400)],
    ]);
    res.status(200).json({ token, user: publicUser(session) });
  },

  async GET(req, res) {
    const s = await L.requireSession(req);
    res.status(200).json({ user: publicUser(s) });
  },

  async DELETE(req, res) {
    const token = L.tokenFrom(req);
    if (token) {
      const [raw] = await L.redis([["GET", `sess:${token}`]]);
      const s = L.parse(raw);
      await L.redis([["DEL", `sess:${token}`], ...(s && s.email ? [["SREM", `usess:${s.email}`, token]] : [])]);
    }
    res.status(200).json({ ok: true });
  },
});
