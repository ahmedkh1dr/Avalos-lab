/* =====================================================================
   AVALOS LAB — LISTENING PAPERS
   ---------------------------------------------------------------------
   Every listening practice lives in this list. To add one:
     1. Put the files in  papers/<folder-name>/  (audio + PDFs)
     2. Copy the TEMPLATE below into the list and fill it in
        (or use the "Teacher tools" page on the site, which writes it
        for you — then paste it here).

   TEMPLATE (copy everything between the { } including the comma):

   {
     id: "2023-june-paper1",              // unique, no spaces
     title: "June 2023 — Paper 1 Listening",
     type: "Past paper",                  // "Past paper" | "Specimen" | "Practice" | "Exercise"
     year: 2023,
     series: "June",                      // June | November | January | Specimen | Other
     totalMarks: 40,
     timeMinutes: 35,                     // exam time (5 extra mins reading time is added in exam mode)
     playsPerTrack: 2,                    // how many plays allowed in exam mode
     themes: ["A", "B"],                  // Edexcel themes A–E (see THEMES below)
     questionPaper: "papers/2023-june-paper1/question-paper.pdf",
     markScheme:    "papers/2023-june-paper1/mark-scheme.pdf",
     transcript:    "papers/2023-june-paper1/transcript.pdf",   // optional — delete line if none
     tracks: [
       { label: "Questions 1–4", src: "papers/2023-june-paper1/track-01.mp3" },
       { label: "Questions 5–8", src: "papers/2023-june-paper1/track-02.mp3" }
     ],
     notes: ""                            // optional message shown to students
   },

   ===================================================================== */

window.AVALOS_PAPERS = [
  // ⬇ Paste papers here ⬇

];

/* Edexcel International GCSE Spanish (4SP1) themes */
window.AVALOS_THEMES = {
  A: "Home and abroad",
  B: "Education and employment",
  C: "Personal life and relationships",
  D: "The world around us",
  E: "Social activities, fitness and health"
};
