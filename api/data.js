/* /api/data  GET → everything the signed-in person needs.
   Student: homework for their year + their own attempts + their "done" ticks + papers
            (WITHOUT mark scheme / transcript links: those come from /api/student "unlock").
   Teacher: homework + papers + every student with their attempts and ticks + teacher places.
*/
const L = require("./_lib");

const TEN_MIN = 10 * 60 * 1000;
/* Students only learn whether a paper HAS a mark scheme/transcript, not where it is. */
function studentPaper(p) {
  const { markScheme, transcript, ...rest } = p;
  return { ...rest, hasMarkScheme: !!markScheme, hasTranscript: !!transcript };
}

module.exports = L.handler({
  async GET(req, res) {
    const s = await L.requireSession(req);
    const now = new Date().toISOString();

    if (s.role === "student") {
      const e = s.email;
      const [hw, att, rawUser, papers, blocked] = await L.redis([
        ["HGETALL", "hw"],
        ["HGETALL", `att:${e}`],
        ["GET", `user:${e}`],
        ["HGETALL", "papers"],
        ["SISMEMBER", "blocked", e],
      ]);
      if (Number(blocked) === 1) { // removed by a teacher: end this sign-in
        await L.redis([["DEL", `sess:${s.token}`]]);
        throw new L.HttpError(401, "This account has been removed from Avalos Lab by a teacher.", "removed");
      }
      const profile = L.parse(rawUser) || { email: e, name: s.name, firstName: s.firstName, picture: s.picture, roles: ["student"], firstSeen: now };
      const writes = [];
      if (profile.hwDone === undefined) { // move old-style ticks into the profile (one time)
        const [legacy] = await L.redis([["HGETALL", `done:${e}`]]);
        profile.hwDone = L.hashObject(legacy);
        writes.push(["DEL", `done:${e}`]);
      }
      if (!profile.lastSeen || Date.now() - new Date(profile.lastSeen) > TEN_MIN) { profile.lastSeen = now; writes.push(null); }
      if (writes.length) await L.redis([["SET", `user:${e}`, JSON.stringify(profile)], ["SADD", "users", e], ...writes.filter(Boolean)]);
      const year = L.toYear(profile.year);
      return res.status(200).json({
        year,
        yearSetAt: profile.yearSetAt || null,
        papers: L.hashValues(papers).map(studentPaper),
        homework: L.hashValues(hw).filter((h) => L.hwIsFor(h, year)),
        attempts: L.hashValues(att),
        hwDone: profile.hwDone || {},
      });
    }

    // ---- teacher ----
    const [hw, emails, seats, papers, blocked] = await L.redis([
      ["HGETALL", "hw"], ["SMEMBERS", "users"], ["SMEMBERS", "teachers"], ["HGETALL", "papers"], ["SMEMBERS", "blocked"],
    ]);
    const all = emails || [];
    const seatSet = new Set(seats || []);
    let profiles = [];
    if (all.length) {
      // one MGET for every profile + one HGETALL per student for their attempts (teachers skipped)
      const learners = all.filter((e) => !seatSet.has(e) && !L.isTeacherEmail(e));
      const out = await L.redis([["MGET", ...all.map((e) => `user:${e}`)], ...learners.map((e) => ["HGETALL", `att:${e}`])]);
      const attemptsOf = new Map(learners.map((e, i) => [e, L.hashValues(out[i + 1])]));
      profiles = all.map((e, i) => ({ ...(L.parse((out[0] || [])[i]) || { email: e, name: e }), email: e, attempts: attemptsOf.get(e) || [] }));
      // Old-style ticks (done:<email>) are moved into the profile once, then never looked up again.
      const legacy = profiles.filter((p) => p.hwDone === undefined && learners.includes(p.email));
      if (legacy.length) {
        const lo = await L.redis(legacy.map((p) => ["HGETALL", `done:${p.email}`]));
        legacy.forEach((p, i) => { p.hwDone = L.hashObject(lo[i]); });
        await L.redis(legacy.flatMap((p) => {
          const { attempts, ...saved } = p;
          return [["SET", `user:${p.email}`, JSON.stringify(saved)], ["DEL", `done:${p.email}`]];
        }));
      }
    }
    // Students = people who signed in as students and aren't teachers
    const students = profiles
      .filter((p) => !seatSet.has(p.email) && !L.isTeacherEmail(p.email) && (p.roles ? p.roles.includes("student") : true))
      .map((p) => ({
        email: p.email, name: p.name, firstName: p.firstName, picture: p.picture, year: L.toYear(p.year), yearSetAt: p.yearSetAt || null,
        firstSeen: p.firstSeen, lastSeen: p.lastSeen, logins: p.logins, attempts: p.attempts, hwDone: p.hwDone || {},
      }));
    const teachers = (seats || []).map((e) => {
      const p = profiles.find((x) => x.email === e) || { email: e, name: e };
      return { email: p.email, name: p.name, firstName: p.firstName, picture: p.picture, lastSeen: p.lastSeen };
    });
    res.status(200).json({
      homework: L.hashValues(hw), papers: L.hashValues(papers), students, teachers,
      maxTeachers: L.MAX_TEACHERS, removed: (blocked || []).sort(),
    });
  },
});
