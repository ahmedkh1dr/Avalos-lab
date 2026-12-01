/* =====================================================================
   AVALOS LAB — SERVER SETTINGS
   ---------------------------------------------------------------------
   Who can sign in as a teacher: the accounts in teacherEmails — or, while
   anyoneCanBeTeacher is true, everyone.

   You can also (or instead) set these in Vercel → Settings →
   Environment Variables:
     TEACHER_EMAILS   comma-separated emails, e.g. a@x.com,b@y.com
     GOOGLE_CLIENT_ID overrides googleClientId below
   ===================================================================== */

module.exports = {
  googleClientId: "712563939820-ig1esg2abchpuh19pbv1pce33dc3fjei.apps.googleusercontent.com",

  // e.g. ["m.avalos@myschool.org"]
  teacherEmails: [],

  // TEMPORARY: true = ANY Google account can choose "I'm a teacher".
  // Set to false once teacherEmails is filled in, so only those accounts can.
  // (Vercel env var ANYONE_CAN_BE_TEACHER=true/false overrides this.)
  anyoneCanBeTeacher: true,
};
