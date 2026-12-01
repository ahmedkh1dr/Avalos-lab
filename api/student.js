/* /api/student  POST {action, ...}  — students only, and only their own data.
   action "attempt"        {paperId, hwId?, score, total, mode, seconds, plays}
   action "deleteAttempt"  {id}
   action "clear"          delete all my scores and ticks
   action "hwDone"         {hwId, done: true|false}
   action "setYear"        {year: 7..13}
*/
const L = require("./_lib");

const num = (v, max) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(max, Math.round(n))) : 0;
};

module.exports = L.handler({
  async POST(req, res) {
    const s = await L.requireSession(req, "student");
    const b = L.readBody(req);
    const me = s.email;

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
        await L.redis([["DEL", `att:${me}`], ["DEL", `done:${me}`]]);
        return res.status(200).json({ ok: true });
      }
      case "hwDone": {
        const hwId = L.str(b.hwId, 40);
        if (!hwId) throw new L.HttpError(400, "Missing homework.");
        await L.redis([b.done ? ["HSET", `done:${me}`, hwId, new Date().toISOString()] : ["HDEL", `done:${me}`, hwId]]);
        return res.status(200).json({ ok: true });
      }
      case "setYear": {
        const year = L.toYear(b.year);
        if (!year) throw new L.HttpError(400, "Choose a year from 7 to 13.");
        const [raw] = await L.redis([["GET", `user:${me}`]]);
        const profile = L.parse(raw) || { email: me, name: s.name, firstName: s.firstName, picture: s.picture };
        profile.year = year;
        profile.yearSetAt = new Date().toISOString();
        await L.redis([["SET", `user:${me}`, JSON.stringify(profile)], ["SADD", "users", me]]);
        return res.status(200).json({ year });
      }
      default:
        throw new L.HttpError(400, "Unknown action.");
    }
  },
});
