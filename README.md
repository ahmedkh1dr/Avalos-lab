# 🎧 Avalos Lab

Listening practice for **Edexcel International GCSE Spanish (4SP1) — Paper 1 Listening**, built for Miss Avalos's classes.
Live at **<https://avalos-lab.vercel.app>** (Vercel, auto-deploys from the `claude/nice-bohr-wuwz41` branch).

## Two sides, chosen at sign-in

Sign-in starts with **"I'm a student" / "I'm a teacher"**, then **Sign in with Google** (Google is the only way in). The server checks the role: once the teacher list is switched on (see setup step 2), only Google accounts on it can get into the teacher side, so students can't create or change homework.

| Student | Teacher |
|---|---|
| **Inicio** — homework due, stats | **Dashboard** — active homework with completion, recent activity, class average |
| **Practice** — every paper, filters | **Homework** — set homework (saved instantly), see who's done it and their scores, delete |
| **Homework** — what's set for their year, what's due/overdue | **Students** — everyone who's signed in, by year group, with attempts, average, homework done, last active |
| **My progress** — scores, chart, per-theme averages | **Papers** — preview any paper as students see it; form that prepares new paper entries |

**Year groups:** after their first sign-in, students pick Year 7–13 (changeable in *My progress*). Teachers set homework for one or more year groups (or everyone), see how many students are in each, and students only see homework for their year. Completion and results count only the targeted years.

The **player** has 🎯 *Practice* mode (pause, rewind, 0.75–1.25× speed) and ⏱ *Exam* mode (5 min reading time + exam time, 2 plays per track, no rewinding). The mark scheme stays locked until the student finishes. Scores save to their account and the teacher sees them automatically. Teachers get a preview with the mark scheme unlocked and nothing saved.

## One-time setup

### 1. Database (free) — Vercel → Storage
1. Open the **avalos-lab** project on vercel.com → **Storage** → **Create Database** → **Upstash for Redis** (free plan) → Create.
2. **Connect** it to the avalos-lab project (all environments). This adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`) as environment variables.
3. **Deployments** → latest → **Redeploy**, so the site picks them up.

### 2. Teacher accounts (max 3)
There are **3 teacher places** (`maxTeachers` in `api/_config.js`, or `MAX_TEACHERS` in Vercel). The first 3 Google accounts to sign in as "I'm a teacher" take them; after that, new accounts are refused (they can still sign in as students). Teachers see who holds the places on their dashboard.

- **Free a place:** Vercel → Storage → avalos-lab-db → Open in Upstash → Data Browser → key `teachers` → remove the email (or run `SREM teachers someone@gmail.com` in the Upstash CLI). That person is signed out of the teacher side immediately.
- **Lock to named accounts only:** put the emails in `teacherEmails` and set `anyoneCanBeTeacher: false` (or `ANYONE_CAN_BE_TEACHER=false` in Vercel). Listed accounts always get in.

### 3. Google sign-in (already done)
The OAuth Client ID is in `js/config.js` and `api/_config.js`. In Google Cloud → Google Auth Platform it must have `https://avalos-lab.vercel.app` as an *Authorised JavaScript origin*, `avalos-lab.vercel.app` as an authorised domain, and the app must be **published** (Audience → Publish app). Privacy policy: `/privacy.html`, terms: `/terms.html`.

## Adding a listening paper
Teachers do it on the site: **Papers → Add a listening paper** → title, details, audio file(s), question paper, mark scheme (and transcript) → **Upload & publish**. Files go straight from the browser to **Vercel Blob** (needs a Blob store connected to the project: Vercel → Storage → Create → Blob, public access). The paper appears for students immediately. Teachers can preview or delete uploaded papers there too.

Papers can also still be added the old way in `data/papers.js` + `papers/` (shown as "built-in").

## How it's built
Plain HTML/CSS/JS (no build step) + small Vercel serverless functions. The only package is `@vercel/blob` (Vercel's official file-storage library); its browser uploader is pre-bundled into `js/vendor/blob-client.js` (`npm run build:blob-client`).

```
index.html          page shell + sign-in screen
privacy.html        Privacy Policy (public)
terms.html          Terms of Service (public)
css/style.css       styles
js/config.js        Google Client ID (browser)
js/auth.js          role picker + Google sign-in + API helper
js/app.js           student and teacher apps, player
data/papers.js      ← listening papers
papers/             ← audio + PDFs
api/_config.js      ← teacher emails + Client ID (server)
api/_lib.js         Upstash Redis REST client, sessions, helpers
api/auth.js         POST sign in (verifies Google token + role) · GET me · DELETE sign out
api/data.js         GET: student → homework + own scores; teacher → homework + all students
api/student.js      POST: save/delete scores, tick homework (students only, own data only)
api/teacher.js      POST: create/delete homework, publish/delete papers (teachers only)
api/upload.js       issues short-lived upload tokens for Vercel Blob (teachers only)
```

Security notes: Google ID tokens are verified on the server with Google's `tokeninfo` endpoint (audience must match the Client ID). Sessions are random 256-bit tokens stored in Redis (30 days). Teacher access is re-checked against the teacher list on every request. Audio/PDF files are static, so anyone with a file's exact URL can open it.
