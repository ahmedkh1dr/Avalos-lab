/* /api/upload — lets a signed-in TEACHER upload paper files (audio + PDFs)
   straight from the browser to Vercel Blob (files never pass through this
   function, so big audio files are fine). Uses Vercel's official helper.
   Needs the BLOB_READ_WRITE_TOKEN env var (added when a Blob store is
   connected to the project).
*/
const { handleUpload } = require("@vercel/blob/client");
const L = require("./_lib");

const ALLOWED_TYPES = [
  "application/pdf",
  "audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/m4a", "audio/aac",
  "audio/wav", "audio/x-wav", "audio/wave", "audio/ogg", "audio/webm", "audio/flac", "audio/x-flac",
];
const MAX_BYTES = 200 * 1024 * 1024; // 200 MB per file

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") { // "is file storage connected?" — asked before a teacher uploads
    try {
      await L.requireSession(req, "teacher");
      return res.status(200).json({ ready: !!process.env.BLOB_READ_WRITE_TOKEN });
    } catch (e) {
      return res.status(e.status || 500).json({ error: e.status ? e.message : "Something went wrong.", code: e.code });
    }
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const body = L.readBody(req);
  try {
    // "Upload finished" notices come from Vercel Blob itself (signed, checked by
    // handleUpload) and carry no session. Everything else must be a teacher.
    if (body.type !== "blob.upload-completed") await L.requireSession(req, "teacher");
    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      throw new L.HttpError(503, "File storage isn't connected yet. The site admin needs to connect a Blob store in Vercel (Storage).", "no-blob");
    }
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!/^papers\/[a-z0-9-]{1,80}\/[A-Za-z0-9._-]{1,120}$/.test(pathname)) {
          throw new L.HttpError(400, "That file name isn't allowed.");
        }
        return { allowedContentTypes: ALLOWED_TYPES, maximumSizeInBytes: MAX_BYTES, addRandomSuffix: true };
      },
      onUploadCompleted: async () => { /* nothing to do: the paper is saved separately */ },
    });
    res.status(200).json(result);
  } catch (e) {
    if (!e.status) console.error(e);
    res.status(e.status || 400).json({ error: e.status ? e.message : "The upload couldn't start. Please try again.", code: e.code });
  }
};
