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

> Students sign in with Google. Scores are stored in the browser, per Google account (no server).

## Google sign-in

The whole site sits behind a **Sign in with Google** screen (Google is the only way in). Each Google account gets its own scores on the device, results are labelled with the student's Google name and email, and *Teacher tools* can be limited to Miss Avalos.

### Switch it on (one-time, ~5 minutes)
1. Go to <https://console.cloud.google.com/> and create a project (e.g. "Avalos Lab").
2. **APIs & Services → OAuth consent screen**: choose *External* (or *Internal* if it's a school Google Workspace), app name "Avalos Lab", add your email, save.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID** → type **Web application**.
4. Under **Authorised JavaScript origins** add `https://avalos-lab.vercel.app` (and `http://localhost:8000` for testing). No redirect URIs needed.
   On the **Branding** page use: authorised domain `avalos-lab.vercel.app`, home page `https://avalos-lab.vercel.app`, privacy policy `https://avalos-lab.vercel.app/privacy.html`, terms `https://avalos-lab.vercel.app/terms.html`. Skip the logo (it triggers Google verification). Then **Audience → Publish app**.
5. Copy the **Client ID** and paste it into `js/config.js` → `googleClientId`.

### Choose who can get in — `js/config.js`
```js
allowedDomains: ["myschool.org"],          // only school accounts (empty = any Google account)
allowedEmails:  ["student@gmail.com"],     // extra individual accounts
teacherEmails:  ["m.avalos@myschool.org"], // only these see Teacher tools (empty = everyone)
```

> This is a browser-side sign-in gate: it controls who gets into the app, but files on a static host (audio, PDFs) can still be opened by anyone who has their exact link. Locking the files themselves needs a server check (e.g. Vercel middleware) — ask if you need that.
>
> Google sign-in only works from a web address (`https://…` or `http://localhost`), not by double-clicking `index.html`.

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

- **Locally:** run `python3 -m http.server 8000` in this folder and go to http://localhost:8000 (Google sign-in needs a web address).
- **Live site:** <https://avalos-lab.vercel.app> (Vercel). Any other static host works too, e.g. GitHub Pages.

## Files

```
index.html          page shell
css/style.css       styles
privacy.html        Privacy Policy (public, no sign-in)
terms.html          Terms of Service (public, no sign-in)
js/config.js        ← Google Client ID + who's allowed in
js/auth.js          Google sign-in / login screen
js/app.js           the app (routing, player, homework, progress, teacher tools)
data/papers.js      ← listening papers go here
data/homework.js    ← homework goes here
papers/             ← audio + PDFs go here
```
