# 🎧 Avalos Lab

Listening practice for **Edexcel International GCSE Spanish (4SP1) — Paper 1 Listening**, built for Miss Avalos's classes.

## What students can do

- **Practice library** — browse every listening paper, filter by year, theme (A–E) and whether they've tried it.
- **Audio player with two modes**
  - 🎯 **Practice** — pause, rewind 5s, scrub, slow down (0.75×, 0.9×) and replay freely, with a stopwatch.
  - ⏱ **Exam** — 5 min reading time + the paper's exam time, each track limited to 2 plays (configurable), no rewinding or speed changes; auto-stops when time is up.
- **Question paper** shown next to the audio.
- **Mark scheme & transcript** locked until they press *"I've finished"* (they can unlock early, with a warning).
- **Self-marking** — enter a score, it's saved to **My progress** (history, chart, per-theme averages, export/import backup).
- **Homework** — see what's set, what's due/overdue, open the paper linked to the homework, and **copy a result summary** to send to Miss Avalos.

> Scores are stored in each student's browser (no accounts, no server).

## Adding content (Miss Avalos / site admin)

The **Teacher tools** page on the site has two forms that write the code for you.

### Add a listening paper
1. Make a folder in `papers/`, e.g. `papers/2023-june-paper1/`, and upload `question-paper.pdf`, `mark-scheme.pdf`, (optional `transcript.pdf`) and the audio files (`.mp3`).
2. Fill in **Teacher tools → Add a listening paper**, copy the output.
3. Paste it inside the list in `data/papers.js`.

### Set homework
1. Fill in **Teacher tools → Set homework** (title, dates, papers, exam/practice mode, instructions), copy the output.
2. Paste it inside the list in `data/homework.js`.

To remove homework or a paper, delete its `{ ... },` block.

## Running it

It's a plain static site — no build step.

- **Locally:** open `index.html` in a browser (or run `python3 -m http.server` in this folder and go to http://localhost:8000).
- **Online (free):** GitHub → *Settings → Pages* → Source: *Deploy from a branch* → pick the branch and `/ (root)`. The site will be at `https://<user>.github.io/<repo>/`.

## Files

```
index.html          page shell
css/style.css       styles
js/app.js           the app (routing, player, homework, progress, teacher tools)
data/papers.js      ← listening papers go here
data/homework.js    ← homework goes here
papers/             ← audio + PDFs go here
```
