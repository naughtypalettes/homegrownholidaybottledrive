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

    // Confirmed by the team, Dec 1 2026
    end_date: '2027-01-28',        // last Thursday of January
    moved_dates: '2026-12-24 > 2026-12-28, 2026-12-31 > 2027-01-04', // holiday Thursdays move to the Monday after
    cutoff_day: 'Tuesday',
    cutoff_time: '6 pm',
    holiday_cutoff_day: 'Monday',  // in the two holiday weeks (Mon Dec 21, Mon Dec 28)
    bags_out_time: '10 am',
    contact_email: 'community@wearehomegrown.ca', // public contact + reply-to on donor emails
    zones: 'Downtown/Beltline, SW, SE, NW, NE', // Calgary. Red Deer is one area.
    zones_note: '-',
    accepted_list: 'That means aluminum cans, plastic and glass bottles, juice boxes and cartons, drink pouches, and milk and milk-alternative containers. We can’t take non-beverage containers, broken glass or anything still full.',
    prep_rules: 'Just empty them out, no liquid left. Lids on are fine, and no sorting needed.',
    not_accepted: 'No non-beverage containers, broken glass or anything still full.',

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
