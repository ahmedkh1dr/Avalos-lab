/* /api/teacher  POST {action, ...}  — teachers only (email must be on the teacher list).
   action "createHomework" {title, years[], set, due, paperIds[], mode, instructions}
   action "deleteHomework" {id}
*/
const L = require("./_lib");

module.exports = L.handler({
  async POST(req, res) {
    const s = await L.requireSession(req, "teacher");
    const b = L.readBody(req);

    switch (b.action) {
      case "createHomework": {
        const title = L.str(b.title, 140);
        const paperIds = (Array.isArray(b.paperIds) ? b.paperIds : [])
          .map((p) => L.str(p, 100)).filter(Boolean).slice(0, 20);
        if (!title) throw new L.HttpError(400, "Give the homework a title.");
        if (!paperIds.length) throw new L.HttpError(400, "Choose at least one paper.");
        if (b.set && !L.isDate(b.set)) throw new L.HttpError(400, "The set date isn't valid.");
        if (b.due && !L.isDate(b.due)) throw new L.HttpError(400, "The due date isn't valid.");
        const hw = {
          id: "h" + L.newId(6),
          title,
          years: [...new Set((Array.isArray(b.years) ? b.years : []).map(L.toYear).filter(Boolean))].sort((x, y) => x - y),
          set: b.set || new Date().toISOString().slice(0, 10),
          due: b.due || "",
          paperIds,
          mode: b.mode === "practice" ? "practice" : "exam",
          instructions: L.str(b.instructions, 1000),
          createdBy: s.email,
          createdAt: new Date().toISOString(),
        };
        await L.redis([["HSET", "hw", hw.id, JSON.stringify(hw)]]);
        return res.status(200).json({ homework: hw });
      }
      case "deleteHomework": {
        await L.redis([["HDEL", "hw", L.str(b.id, 40)]]);
        return res.status(200).json({ ok: true });
      }
      default:
        throw new L.HttpError(400, "Unknown action.");
    }
  },
});
