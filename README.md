# 🎧 Avalos Lab

Listening practice for **Edexcel International GCSE Spanish (4SP1) — Paper 1 Listening**, built for Miss Avalos's classes.
Live at **<https://avalos-lab.vercel.app>** (Vercel, deploys automatically from the `claude/nice-bohr-wuwz41` branch).

## Two sides, chosen at sign-in

Sign-in starts with **"I'm a student" / "I'm a teacher"**, then **Sign in with Google** (Google is the only way in). The server checks the role, so students can never set or change homework.

| Student | Teacher |
|---|---|
| **Inicio** — homework due, stats, newest papers | **Dashboard** — active homework with completion, recent activity, class average, teacher places |
| **Practice** — every paper, with filters | **Homework** — set, **edit** and delete homework for chosen year groups; who's done it and their scores |
| **Homework** — what's set for their year, what's due/overdue | **Students** — everyone who's signed in, by year group, scores, last active; **remove** accounts that shouldn't be there |
| **My progress** — scores, chart, per-theme averages, year group | **Papers** — **upload** papers (audio + PDFs), **edit** them, preview them as students see them |

### The player
- 🎯 **Practice**: pause, rewind 5 s, scrub, 0.75–1.25× speed, replay freely, stopwatch.
- ⏱ **Exam**: reading time (per paper, default 5 min) then the exam time, a set number of plays per recording (per paper; pausing never costs a play), no rewinding or speed changes, stops when time's up. Timers follow the real clock, so switching apps doesn't pause them.
- The mark scheme (and transcript) unlock when the student presses **I've finished**; their links aren't even sent to the student's device before that. Scores must be whole numbers.
- **PDFs**: on computers they're shown in the page; on **iPad/tablets** an in-page viewer (PDF.js) shows every page beside the audio, with zoom (Safari only shows page 1 of an embedded PDF); on **phones** big buttons open them full-screen, above the audio.
- Leaving a paper mid-attempt (menu, back button, reload, sign out) asks first.

### Homework results
Each homework result uses the try the student opened **from that homework** (the first one; extra tries are counted). If they did the paper another way after it was set, that counts too — but exam-mode homework only accepts exam-mode tries.

### Year groups
After their first sign-in students pick Year 7–13, and at the start of each school year (1 September) they're asked to confirm it (next year is suggested). Teachers set homework for one or more years (or everyone) and see how many students are in each.

### Sign-in
- Students stay signed in for 30 days **since they last used the site**; ticking *"Shared or school computer"* signs them out when the browser closes.
- If a sign-in runs out while a page is open, a "Please sign in again" panel appears on top and whatever they were doing (like saving a score) carries on afterwards.
- Google sign-ins are checked on the server with Google's public keys (signature, audience, expiry), with Google's `tokeninfo` service as a backup.

## Setup

### 1. Database — Upstash Redis (free), via Vercel → Storage
Already connected as `avalos-lab-db` (adds `KV_REST_API_URL` / `KV_REST_API_TOKEN`).

### 2. File storage for paper uploads — Vercel Blob
Vercel → avalos-lab → **Storage → Create → Blob** (public access) → connect to the project → redeploy. This adds `BLOB_READ_WRITE_TOKEN`. Until it exists, the Papers page says "File storage isn't connected yet".

### 3. Teacher accounts (max 3, teacher code)
- **3 teacher places** (`maxTeachers` in `api/_config.js`, or `MAX_TEACHERS` in Vercel). A new teacher chooses "I'm a teacher" **and types the teacher code** — the `TEACHER_CODE` environment variable in Vercel (never put it in this public repo). Teachers who already hold a place don't need it again.
- Each teacher can only edit/delete the homework and papers **they** created.
- **Free a place:** Upstash Data Browser → key `teachers` → remove the email (`SREM teachers someone@gmail.com`). That person loses teacher access immediately.
- **Named teachers only:** put emails in `teacherEmails` and set `anyoneCanBeTeacher: false` (or `ANYONE_CAN_BE_TEACHER=false`).

### 4. Google sign-in (done)
OAuth Client ID in `js/config.js` and `api/_config.js`. Google Auth Platform: origin `https://avalos-lab.vercel.app`, authorised domain `avalos-lab.vercel.app`, app published, privacy `/privacy.html`, terms `/terms.html`.

## Adding a listening paper
**Papers → Add a listening paper**: title, details, audio file(s), question paper, mark scheme (and transcript) → **Upload & publish**. Files go from the browser straight to Vercel Blob; the paper appears for students immediately. Uploads keep going if the teacher opens another page (just don't close the tab); if one fails, the message says why and half-finished files are cleaned up. **Edit** changes details, audio names/order, or replaces PDFs without breaking homework links. Deleting a paper removes it from homework (homework left with no papers is deleted).

Tip: official full recordings already repeat each extract, so one full-recording file should get **1 play** (the form sets this automatically).

## How it's built
Plain HTML/CSS/JS (no build step) + small Vercel serverless functions.

```
index.html              page shell + sign-in screen
privacy.html, terms.html
css/style.css
js/config.js            Google Client ID (browser)
js/auth.js              role picker, Google sign-in, "sign in again" panel, API helper
js/app.js               student + teacher apps, player, uploads
js/pdfviewer.js         in-page PDF viewer for iPad/tablets (loads PDF.js on demand)
js/vendor/blob-client.js  Vercel Blob browser uploader (npm run build:blob-client)
js/vendor/pdfjs/        PDF.js 3.11 legacy build + fonts (Mozilla, Apache-2.0; npm run vendor:pdfjs)
data/papers.js          optional built-in papers
api/_config.js          teacher places, teacher emails, Client ID (server)
api/_lib.js             Upstash REST client, Google token check, sessions, helpers
api/auth.js             sign in / who am I / sign out
api/data.js             everything a student or teacher needs in one request
api/student.js          save/delete scores, ticks, year group, unlock mark scheme
api/teacher.js          homework + papers (create/edit/delete), remove/allow students, file clean-up
api/upload.js           upload tokens for Vercel Blob (teachers only)
```

**Database keys** are documented at the top of `api/_lib.js`. A teacher page load costs about *(number of students + 9)* Upstash commands; student pages about 8. Open tabs refresh their data when you come back to them (at most once a minute) and every 10 minutes.
