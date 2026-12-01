/* =====================================================================
   AVALOS LAB — SERVER SETTINGS
   ---------------------------------------------------------------------
   Who can sign in as a teacher: the accounts in teacherEmails, plus — while
   anyoneCanBeTeacher is true — the first accounts to choose "I'm a teacher",
   up to maxTeachers teachers in total.

   You can also (or instead) set these in Vercel → Settings →
   Environment Variables:
     TEACHER_EMAILS   comma-separated emails, e.g. a@x.com,b@y.com
     GOOGLE_CLIENT_ID overrides googleClientId below
   ===================================================================== */

module.exports = {
  googleClientId: "712563939820-ig1esg2abchpuh19pbv1pce33dc3fjei.apps.googleusercontent.com",

  // e.g. ["m.avalos@myschool.org"]
  teacherEmails: [],

  // true = any Google account can choose "I'm a teacher" while there are
  // free teacher places (see maxTeachers). Set to false to allow ONLY the
  // accounts in teacherEmails. (Env var ANYONE_CAN_BE_TEACHER overrides.)
  anyoneCanBeTeacher: true,

  // The most teacher accounts the site will ever have. The first accounts to
  // sign in as a teacher take the places; after that new ones are refused.
  // To free a place, remove the email from the "teachers" set in the database
  // (Upstash → Data Browser → teachers). (Env var MAX_TEACHERS overrides.)
  maxTeachers: 3,

  // New teachers must also type the TEACHER CODE. It is NOT stored here (this
  // repository is public): set it in Vercel → Settings → Environment
  // Variables as TEACHER_CODE. Teachers who already hold a place don't need it.
};
