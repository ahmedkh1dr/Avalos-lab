/* =====================================================================
   AVALOS LAB — SETTINGS
   ---------------------------------------------------------------------
   Sign-in is Google only. To switch it on you need a Google "OAuth
   Client ID" (free, takes ~5 minutes — see README.md → "Google sign-in").
   ===================================================================== */

window.AVALOS_CONFIG = {
  // Paste the Client ID from Google Cloud Console here, e.g.
  // "1234567890-abc123def456.apps.googleusercontent.com"
  googleClientId: "712563939820-ig1esg2abchpuh19pbv1pce33dc3fjei.apps.googleusercontent.com",

  // Who may sign in. Leave BOTH lists empty to allow any Google account.
  // allowedDomains: only accounts ending in these domains, e.g. ["myschool.org"]
  allowedDomains: [],
  // allowedEmails: individual extra accounts, e.g. ["someone@gmail.com"]
  allowedEmails: [],

  // Who sees "Teacher tools". Leave empty to show it to everyone.
  // e.g. ["m.avalos@myschool.org"]  (these accounts are always allowed in)
  teacherEmails: [],

  // How many days students stay signed in on a device
  sessionDays: 30
};
