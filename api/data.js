/* /api/data  GET → everything the signed-in person needs.
   Student: homework + their own attempts + their "done" ticks.
   Teacher: homework + every student with their attempts and ticks.
*/
const L = require("./_lib");

module.exports = L.handler({
  async GET(req, res) {
    const s = await L.requireSession(req);
    const now = new Date().toISOString();

    if (s.role === "student") {
      const [hw, att, done, rawUser, papers] = await L.redis([
        ["HGETALL", "hw"],
        ["HGETALL", `att:${s.email}`],
        ["HGETALL", `done:${s.email}`],
        ["GET", `user:${s.email}`],
        ["HGETALL", "papers"],
      ]);
      const profile = L.parse(rawUser);
      if (profile) {
        profile.lastSeen = now;
        await L.redis([["SET", `user:${s.email}`, JSON.stringify(profile)]]);
      }
      const year = L.toYear(profile && profile.year);
      return res.status(200).json({
        year,
        papers: L.hashValues(papers),
        homework: L.hashValues(hw).filter((h) => L.hwIsFor(h, year)),
        attempts: L.hashValues(att),
        hwDone: L.hashObject(done),
      });
    }

    // teacher
    const [hw, emails, seats, papers] = await L.redis([["HGETALL", "hw"], ["SMEMBERS", "users"], ["SMEMBERS", "teachers"], ["HGETALL", "papers"]]);
    const all = emails || [];
    const cmds = [];
    all.forEach((e) => cmds.push(["GET", `user:${e}`], ["HGETALL", `att:${e}`], ["HGETALL", `done:${e}`]));
    const out = cmds.length ? await L.redis(cmds) : [];
    const profiles = all.map((e, i) => {
      const p = L.parse(out[i * 3]) || { email: e, name: e };
      return { ...p, attempts: L.hashValues(out[i * 3 + 1]), hwDone: L.hashObject(out[i * 3 + 2]) };
    });
    const students = profiles.filter((p) => (p.roles ? p.roles.includes("student") : !L.isTeacherEmail(p.email)));
    const teachers = (seats || []).map((e) => {
      const p = profiles.find((x) => x.email === e) || { email: e, name: e };
      return { email: p.email, name: p.name, firstName: p.firstName, picture: p.picture, lastSeen: p.lastSeen };
    });
    res.status(200).json({ homework: L.hashValues(hw), papers: L.hashValues(papers), students, teachers, maxTeachers: L.MAX_TEACHERS });
  },
});
