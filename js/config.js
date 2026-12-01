/*
  Homegrown Holiday Bottle Drive: site configuration
  ==================================================

  Day to day, you DON'T edit this file. Placeholders such as the amount raised,
  the bags-out time and the FAQ details live in the "Settings" tab of the
  bottle drive Google Sheet. The page reads that tab every time it loads.

  Edit this file only to:
    1. paste in the Apps Script web app URL once (see README.md), and
    2. point the header and footer links at the right pages on Homegrown's site.

  The `settings` block below is a fallback: it's used when the Sheet can't be
  reached, or before it's connected. A blank value means "not confirmed yet",
  and the page keeps showing the [BRACKETED] placeholder from the design.
*/
window.HG_CONFIG = {
  // Paste the "Web app" URL from Apps Script > Deploy here.
  // Leave it blank and the form runs in PREVIEW mode: nothing is saved or emailed.
  appsScriptUrl: 'https://script.google.com/macros/s/AKfycby1-kI9XjOiCLF1TwzS5i3WaT8ya2A3eG37Gc2MN2SSXyBJuVIZqsuRqOuy1fFfFxp_dw/exec',

  // Links in the header and footer. '#' = not set yet.
  links: {
    home: '#',
    about: '#',
    programs: '#',
    events: '#',
    sparks: '#',
    instagram: 'https://www.instagram.com/weare.homegrown/',
    discord: '#',
    emailList: '#'
  },

  settings: {
    goal: '2500',                  // confirmed by Amar
    campaign_start: '2026-12-10',  // first pickup Thursday
    zones: 'South, North, East, West, Downtown', // [CONFIRM ZONES]

    // "Why it matters": Canada Council for the Arts, Arts Community Pulse
    // Survey, Final Report (Dec 2024). National survey of 7,255 respondents.
    // A value in the Sheet's Settings tab overrides these.
    research_1: 'In a 2024 national survey of 7,255 artists and arts groups, 89% reported mental health and well-being challenges, and almost half called them significant or extensive. Seven in ten described their finances as unstable, as costs rise faster than income. For Deaf and disabled, gender-diverse, 2SLGBTQI+ and young artists, serious challenges reach 64% to 71%.',
    stat_1: '89%',
    stat_1_label: 'of artists report mental health challenges · Canada Council Pulse Survey, 2024',
    stat_2: '95%',
    stat_2_label: 'find it challenging to keep working in the arts · Canada Council Pulse Survey, 2024',
    stat_3: '71%',
    stat_3_label: 'call their finances unstable · Canada Council Pulse Survey, 2024'
  }
};
