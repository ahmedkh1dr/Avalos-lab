/* /api/student  POST {action, ...}  — students only, and only their own data.
   action "attempt"        {paperId, hwId?, score, total, mode, seconds, plays}
   action "deleteAttempt"  {id}
   action "clear"          delete all my scores and ticks
   action "hwDone"         {hwId, done: true|false}
   action "setYear"        {year: 7..13}
   action "unlock"         {paperId} → {markScheme, transcript} links (asked for when the
                           student finishes or chooses to unlock; not sent to students before)
*/
const L = require("./_lib");

const num = (v, max) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(max, Math.round(n))) : 0;
};

/* Read the profile (moving old-style ticks into it if needed), change it, save it. */
async function updateProfile(s, change) {
  const [raw, legacy] = await L.redis([["GET", `user:${s.email}`], ["HGETALL", `done:${s.email}`]]);
  const profile = L.parse(raw) || { email: s.email, name: s.name, firstName: s.firstName, picture: s.picture, roles: ["student"], firstSeen: new Date().toISOString() };
  if (profile.hwDone === undefined) profile.hwDone = L.hashObject(legacy);
  change(profile);
  await L.redis([["SET", `user:${s.email}`, JSON.stringify(profile)], ["SADD", "users", s.email], ["DEL", `done:${s.email}`]]);
  return profile;
}

module.exports = L.handler({
  async POST(req, res) {
    const s = await L.requireSession(req, "student");
    const b = L.readBody(req);
    const me = s.email;
    if (b.action !== "unlock") await L.assertNotRemoved(s);

    switch (b.action) {
      case "attempt": {
        const total = num(b.total, 1000);
        const paperId = L.str(b.paperId, 100);
        if (!paperId) throw new L.HttpError(400, "Missing paper.");
        const attempt = {
          id: "a" + L.newId(6),
          paperId,
          hwId: b.hwId ? L.str(b.hwId, 40) : null,
          score: Math.min(num(b.score, 1000), total || 1000),
          total,
          mode: b.mode === "exam" ? "exam" : "practice",
          seconds: num(b.seconds, 60 * 60 * 6),
          plays: Array.isArray(b.plays) ? b.plays.slice(0, 50).map((x) => num(x, 99)) : [],
          date: new Date().toISOString(),
        };
        await L.redis([["HSET", `att:${me}`, attempt.id, JSON.stringify(attempt)]]);
        return res.status(200).json({ attempt });
      }
      case "deleteAttempt": {
        await L.redis([["HDEL", `att:${me}`, L.str(b.id, 40)]]);
        return res.status(200).json({ ok: true });
      }
      case "clear": {
        await L.redis([["DEL", `att:${me}`]]);
        await updateProfile(s, (p) => { p.hwDone = {}; });
        return res.status(200).json({ ok: true });
      }
      case "hwDone": {
        const hwId = L.str(b.hwId, 40);
        if (!hwId) throw new L.HttpError(400, "Missing homework.");
        await updateProfile(s, (p) => { if (b.done) p.hwDone[hwId] = new Date().toISOString(); else delete p.hwDone[hwId]; });
        return res.status(200).json({ ok: true });
      }
      case "setYear": {
        const year = L.toYear(b.year);
        if (!year) throw new L.HttpError(400, "Choose a year from 7 to 13.");
        await updateProfile(s, (p) => { p.year = year; p.yearSetAt = new Date().toISOString(); });
        return res.status(200).json({ year });
      }
      case "unlock": {
        const [raw] = await L.redis([["HGET", "papers", L.str(b.paperId, 100)]]);
        const p = L.parse(raw);
        if (!p) throw new L.HttpError(404, "That paper isn't on the site any more.");
        return res.status(200).json({ markScheme: p.markScheme || "", transcript: p.transcript || "" });
      }
      default:
        throw new L.HttpError(400, "Unknown action.");
    }
  },
});
