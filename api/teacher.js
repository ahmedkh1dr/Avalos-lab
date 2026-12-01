/* /api/teacher  POST {action, ...}  — teachers only (must hold a teacher place).
   action "createHomework" {title, years[], set, due, paperIds[], mode, instructions}
   action "updateHomework" {id, ...same fields}            (only the teacher who set it)
   action "deleteHomework" {id}                            (only the teacher who set it)
   action "createPaper"    {title, type, series, year, totalMarks, timeMinutes, readingMinutes,
                            playsPerTrack, themes[], notes, questionPaper, markScheme, transcript,
                            tracks[{label, src}]}   (file links must be this site's Vercel Blob files)
   action "updatePaper"    {id, ...same fields}  (only the uploader; replaced files are deleted)
   action "deletePaper"    {id}  (only the uploader; deletes its files and removes it from homework)
   action "discardFiles"   {urls[]}  (clean up uploads that never became a paper)
   action "removeStudent"  {email}   (deletes their data, signs them out, blocks student sign-in)
   action "allowStudent"   {email}   (lets a removed student sign in again)
*/
const L = require("./_lib");

const slug = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
const TYPES = ["Past paper", "Specimen", "Practice", "Exercise"];
const SERIES = ["June", "November", "January", "Specimen", "Other"];
const ownedBy = (item, s) => !item.createdBy || item.createdBy === s.email;

function readHomework(b) {
  const title = L.str(b.title, 140);
  const paperIds = [...new Set((Array.isArray(b.paperIds) ? b.paperIds : []).map((p) => L.str(p, 100)).filter(Boolean))].slice(0, 20);
  if (!title) throw new L.HttpError(400, "Give the homework a title.");
  if (!paperIds.length) throw new L.HttpError(400, "Choose at least one paper.");
  if (b.set && !L.isDate(b.set)) throw new L.HttpError(400, "The set date isn't valid.");
  if (b.due && !L.isDate(b.due)) throw new L.HttpError(400, "The due date isn't valid.");
  const set = b.set || new Date().toISOString().slice(0, 10);
  const due = b.due || "";
  if (due && due < set) throw new L.HttpError(400, "The due date can't be before the date the homework is set.");
  return {
    title,
    years: [...new Set((Array.isArray(b.years) ? b.years : []).map(L.toYear).filter(Boolean))].sort((x, y) => x - y),
    set, due, paperIds,
    mode: b.mode === "practice" ? "practice" : "exam",
    instructions: L.str(b.instructions, 1000),
  };
}

function readPaper(b) {
  const title = L.str(b.title, 140);
  if (!title) throw new L.HttpError(400, "Give the paper a title.");
  const tracks = (Array.isArray(b.tracks) ? b.tracks : []).slice(0, 40)
    .map((t, i) => ({ label: L.str(t && t.label, 80) || `Track ${i + 1}`, src: L.blobUrl(t && t.src) }))
    .filter((t) => t.src);
  if (!tracks.length) throw new L.HttpError(400, "Add at least one audio file.");
  return {
    title,
    type: TYPES.includes(b.type) ? b.type : "Past paper",
    series: SERIES.includes(b.series) ? b.series : "",
    year: L.int(b.year, 2000, 2100, null),
    totalMarks: L.int(b.totalMarks, 1, 500, 40),
    timeMinutes: L.int(b.timeMinutes, 1, 300, 35),
    readingMinutes: L.int(b.readingMinutes, 0, 30, 5),
    playsPerTrack: L.int(b.playsPerTrack, 1, 10, 2),
    themes: [...new Set((Array.isArray(b.themes) ? b.themes : []).filter((t) => ["A", "B", "C", "D", "E"].includes(t)))].sort(),
    questionPaper: L.blobUrl(b.questionPaper),
    markScheme: L.blobUrl(b.markScheme),
    transcript: L.blobUrl(b.transcript),
    tracks,
    notes: L.str(b.notes, 300),
  };
}
const paperFiles = (p) => [p.questionPaper, p.markScheme, p.transcript, ...(p.tracks || []).map((t) => t.src)].filter(Boolean);

module.exports = L.handler({
  async POST(req, res) {
    const s = await L.requireSession(req, "teacher");
    const b = L.readBody(req);
    const now = new Date().toISOString();

    switch (b.action) {
      /* ---------------- homework ---------------- */
      case "createHomework": {
        const hw = { id: "h" + L.newId(6), ...readHomework(b), createdBy: s.email, createdAt: now };
        await L.redis([["HSET", "hw", hw.id, JSON.stringify(hw)]]);
        return res.status(200).json({ homework: hw });
      }
      case "updateHomework": {
        const id = L.str(b.id, 40);
        const [raw] = await L.redis([["HGET", "hw", id]]);
        const old = L.parse(raw);
        if (!old) throw new L.HttpError(404, "That homework isn't on the site any more.");
        if (!ownedBy(old, s)) throw new L.HttpError(403, "Only the teacher who set this homework can change it.");
        const hw = { ...old, ...readHomework(b), id: old.id, updatedAt: now };
        await L.redis([["HSET", "hw", hw.id, JSON.stringify(hw)]]);
        return res.status(200).json({ homework: hw });
      }
      case "deleteHomework": {
        const id = L.str(b.id, 40);
        const [raw] = await L.redis([["HGET", "hw", id]]);
        const h = L.parse(raw);
        if (h && !ownedBy(h, s)) throw new L.HttpError(403, "Only the teacher who set this homework can delete it.");
        await L.redis([["HDEL", "hw", id]]);
        return res.status(200).json({ ok: true });
      }

      /* ---------------- papers ---------------- */
      case "createPaper": {
        const fields = readPaper(b);
        const paper = { id: `${slug(fields.title) || "paper"}-${L.newId(2)}`, ...fields, uploaded: true, createdBy: s.email, createdAt: now };
        await L.redis([["HSET", "papers", paper.id, JSON.stringify(paper)]]);
        return res.status(200).json({ paper });
      }
      case "updatePaper": {
        const id = L.str(b.id, 80);
        const [raw] = await L.redis([["HGET", "papers", id]]);
        const old = L.parse(raw);
        if (!old) throw new L.HttpError(404, "That paper isn't on the site any more.");
        if (!ownedBy(old, s)) throw new L.HttpError(403, "Only the teacher who uploaded this paper can change it.");
        const paper = { ...old, ...readPaper(b), id: old.id, uploaded: true, updatedAt: now };
        await L.redis([["HSET", "papers", paper.id, JSON.stringify(paper)]]);
        const kept = new Set(paperFiles(paper));
        await L.deleteBlobs(paperFiles(old).filter((u) => !kept.has(u))); // files that were replaced/removed
        return res.status(200).json({ paper });
      }
      case "deletePaper": {
        const id = L.str(b.id, 80);
        const [raw, hwAll] = await L.redis([["HGET", "papers", id], ["HGETALL", "hw"]]);
        const p = L.parse(raw);
        if (!p) throw new L.HttpError(404, "That paper isn't on the site any more.");
        if (!ownedBy(p, s)) throw new L.HttpError(403, "Only the teacher who uploaded this paper can delete it.");
        // Take the paper out of any homework; homework left with no papers is removed.
        const cmds = [["HDEL", "papers", id]];
        let changed = 0, removed = 0;
        for (const h of L.hashValues(hwAll)) {
          if (!(h.paperIds || []).includes(id)) continue;
          const left = h.paperIds.filter((x) => x !== id);
          if (left.length) { cmds.push(["HSET", "hw", h.id, JSON.stringify({ ...h, paperIds: left, updatedAt: now })]); changed++; }
          else { cmds.push(["HDEL", "hw", h.id]); removed++; }
        }
        await L.redis(cmds);
        await L.deleteBlobs(paperFiles(p));
        return res.status(200).json({ ok: true, homeworkChanged: changed, homeworkRemoved: removed });
      }
      case "discardFiles": {
        const urls = (Array.isArray(b.urls) ? b.urls : []).map(L.blobUrl).filter(Boolean).slice(0, 60);
        if (urls.length) {
          const [all] = await L.redis([["HGETALL", "papers"]]);
          const used = new Set(L.hashValues(all).flatMap(paperFiles));
          await L.deleteBlobs(urls.filter((u) => !used.has(u)));
        }
        return res.status(200).json({ ok: true });
      }

      /* ---------------- students ---------------- */
      case "removeStudent": {
        const email = L.str(b.email, 200).toLowerCase();
        if (!email) throw new L.HttpError(400, "Missing student.");
        const [seat, tokens] = await L.redis([["SISMEMBER", "teachers", email], ["SMEMBERS", `usess:${email}`]]);
        if (Number(seat) === 1 || L.isTeacherEmail(email)) throw new L.HttpError(400, "That account is a teacher, so it can't be removed here.");
        await L.redis([
          ...(tokens || []).map((t) => ["DEL", `sess:${t}`]),
          ["DEL", `usess:${email}`], ["DEL", `user:${email}`], ["DEL", `att:${email}`], ["DEL", `done:${email}`],
          ["SREM", "users", email], ["SADD", "blocked", email],
        ]);
        return res.status(200).json({ ok: true });
      }
      case "allowStudent": {
        await L.redis([["SREM", "blocked", L.str(b.email, 200).toLowerCase()]]);
        return res.status(200).json({ ok: true });
      }
      default:
        throw new L.HttpError(400, "Unknown action.");
    }
  },
});
