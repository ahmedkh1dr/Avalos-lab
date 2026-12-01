/* =====================================================================
   AVALOS LAB — SERVER SETTINGS
   ---------------------------------------------------------------------
   Only Google accounts listed in teacherEmails can sign in as a teacher.
   Everyone else can only sign in as a student.

   You can also (or instead) set these in Vercel → Settings →
   Environment Variables:
     TEACHER_EMAILS   comma-separated emails, e.g. a@x.com,b@y.com
     GOOGLE_CLIENT_ID overrides googleClientId below
   ===================================================================== */

module.exports = {
  googleClientId: "712563939820-ig1esg2abchpuh19pbv1pce33dc3fjei.apps.googleusercontent.com",

  // e.g. ["m.avalos@myschool.org"]
  teacherEmails: [],
};
