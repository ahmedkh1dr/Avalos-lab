/* /api/teacher  POST {action, ...}  — teachers only (email must be on the teacher list).
   action "createHomework" {title, years[], set, due, paperIds[], mode, instructions}
   action "deleteHomework" {id}
   action "createPaper"    {title, type, series, year, totalMarks, timeMinutes, playsPerTrack, themes[],
                            notes, questionPaper, markScheme, transcript, tracks[{label, src}]}
                            (file URLs must be files uploaded to this site's Vercel Blob store)
   action "deletePaper"    {id}  (also deletes its uploaded files)
*/
const L = require("./_lib");

const BLOB_URL = /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/[A-Za-z0-9._\/-]+$/;
const blobUrl = (v) => { const s = L.str(v, 500); return BLOB_URL.test(s) ? s : ""; };
const int = (v, min, max, dflt) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; };
const slug = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
const TYPES = ["Past paper", "Specimen", "Practice", "Exercise"];
const SERIES = ["June", "November", "January", "Specimen", "Other"];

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
        const id = L.str(b.id, 40);
        const [raw] = await L.redis([["HGET", "hw", id]]);
        const h = L.parse(raw);
        if (h && h.createdBy && h.createdBy !== s.email) throw new L.HttpError(403, "Only the teacher who set this homework can delete it.");
        await L.redis([["HDEL", "hw", id]]);
        return res.status(200).json({ ok: true });
      }
      case "createPaper": {
        const title = L.str(b.title, 140);
        if (!title) throw new L.HttpError(400, "Give the paper a title.");
        const tracks = (Array.isArray(b.tracks) ? b.tracks : []).slice(0, 40)
          .map((t, i) => ({ label: L.str(t && t.label, 80) || `Track ${i + 1}`, src: blobUrl(t && t.src) }))
          .filter((t) => t.src);
        if (!tracks.length) throw new L.HttpError(400, "Add at least one audio file.");
        const themes = [...new Set((Array.isArray(b.themes) ? b.themes : []).filter((t) => ["A", "B", "C", "D", "E"].includes(t)))].sort();
        const paper = {
          id: `${slug(title) || "paper"}-${L.newId(2)}`,
          title,
          type: TYPES.includes(b.type) ? b.type : "Past paper",
          series: SERIES.includes(b.series) ? b.series : "",
          year: int(b.year, 2000, 2100, null),
          totalMarks: int(b.totalMarks, 1, 500, 40),
          timeMinutes: int(b.timeMinutes, 1, 300, 35),
          playsPerTrack: int(b.playsPerTrack, 1, 10, 2),
          themes,
          questionPaper: blobUrl(b.questionPaper),
          markScheme: blobUrl(b.markScheme),
          transcript: blobUrl(b.transcript),
          tracks,
          notes: L.str(b.notes, 300),
          uploaded: true,
          createdBy: s.email,
          createdAt: new Date().toISOString(),
        };
        await L.redis([["HSET", "papers", paper.id, JSON.stringify(paper)]]);
        return res.status(200).json({ paper });
      }
      case "deletePaper": {
        const id = L.str(b.id, 80);
        const [raw] = await L.redis([["HGET", "papers", id]]);
        const p = L.parse(raw);
        if (!p) throw new L.HttpError(404, "That paper isn't on the site any more.");
        if (p.createdBy && p.createdBy !== s.email) throw new L.HttpError(403, "Only the teacher who uploaded this paper can delete it.");
        await L.redis([["HDEL", "papers", id]]);
        const urls = [p.questionPaper, p.markScheme, p.transcript, ...(p.tracks || []).map((t) => t.src)].filter(Boolean);
        if (urls.length && process.env.BLOB_READ_WRITE_TOKEN) {
          // Remove the files too, but never keep the teacher waiting more than a few seconds.
          const del = require("@vercel/blob").del(urls).catch((e) => console.error("blob delete failed", e));
          await Promise.race([del, new Promise((r) => setTimeout(r, 4000))]);
        }
        return res.status(200).json({ ok: true });
      }
      default:
        throw new L.HttpError(400, "Unknown action.");
    }
  },
});
