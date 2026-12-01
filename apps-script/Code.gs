/**
 * Homegrown Holiday Bottle Drive: sign-up backend
 * ================================================
 * Lives inside the bottle drive Google Sheet (Extensions > Apps Script) and is
 * deployed as a web app. The website calls it to:
 *   - read the public "Settings" tab (amount raised, bags-out time, FAQ details...)
 *   - register a pickup: save a row, create the HG-XXXX code, send the confirmation email
 *   - run My pickup: look up by code + email, skip/unskip a Thursday, edit details,
 *     change email preferences, stop pickups
 *   - run the pickup team page (team.html): emailed sign-in code, Thursday route,
 *     mark Collected / Bags not out (sends the thank-you or rebook email), sign-up list
 *   - run the admin page (admin.html): username + password sign-in, overview,
 *     edit the Settings tab, all sign-ups (stop/resume), manage the Team tab
 *
 * Setup steps are in README.md. Emails go out from the Google account that deploys this.
 */

var TZ = 'America/Edmonton';
var CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L

var TAB = { signups: 'Signups', pickups: 'Pickups', newsletter: 'Newsletter', settings: 'Settings', team: 'Team' };

// Signups tab columns. Add new columns at the END only.
var SIGNUP_COLS = [
  'code', 'status', 'created_at', 'name', 'email', 'address', 'city', 'zone', 'bags', 'bag_spot',
  'frequency', 'note', 'first_pickup', 'skipped_dates',
  'consent_pickup_emails', 'consent_pickup_emails_at', 'consent_newsletter', 'consent_newsletter_at',
  'confirmation_sent_at', 'stopped_at', 'updated_at'
];
// Pickups tab: one row per address per Thursday, filled in by the pickup team.
var PICKUP_COLS = ['pickup_date', 'code', 'outcome', 'bags_collected', 'driver', 'recorded_at', 'notes', 'email_sent_at'];
// Team tab: who can sign in to team.html. role = "team" (everything) or "driver" (route only).
var TEAM_COLS = ['email', 'name', 'role', 'active', 'added_at'];
var NEWSLETTER_COLS = ['email', 'name', 'consented_at', 'source', 'withdrawn_at'];

var STATUSES = ['registered', 'confirmed', 'collected', 'counted', 'skipped', 'bags_not_out'];
var CITIES = ['Calgary', 'Red Deer'];
var BAGS = ['1–2', '3–5', '6–10', '10+'];
var SPOTS = ['Front step', 'Side door', 'Back gate / alley', 'Garage pad', 'Other'];
var FREQS = ['Every Thursday', 'Just once'];

// Settings tab rows: [key, value, what it's for]. Blank value = still a [PLACEHOLDER] on the site.
var SETTINGS_SEED = [
  ['goal', '2500', 'Fundraising goal in dollars (confirmed).'],
  ['raised', '', '[$ RAISED] Dollars raised so far. Update after each depot run.'],
  ['households', '', '[N] households signed up so far.'],
  ['businesses', '', '[N] businesses signed up so far.'],
  ['campaign_start', '2026-12-10', 'First pickup Thursday (YYYY-MM-DD).'],
  ['end_date', '', '[END DATE] Last pickup Thursday (YYYY-MM-DD).'],
  ['skip_dates', '', 'Thursdays with NO pickup, comma-separated YYYY-MM-DD (e.g. 2026-12-24, 2026-12-31). Still to decide.'],
  ['bags_out_time', '', '[TIME] Bags-out time as donors should read it, e.g. "8 am".'],
  ['cutoff_day', '', '[CUTOFF] Weekday of the sign-up cutoff, e.g. "Tuesday". Blank = sign-ups close at the end of Wednesday.'],
  ['cutoff_time', '', 'Time of the cutoff, e.g. "6 pm" or "18:00". Blank = 11:59 pm.'],
  ['zones', 'South, North, East, West, Downtown', '[CONFIRM ZONES] Options in the "Area of the city" menu, comma-separated.'],
  ['zones_note', '', '[CONFIRM ZONES] Extra text in the FAQ "Which areas do you cover?" answer. "-" hides the placeholder.'],
  ['accepted_list', '', '[CONFIRM LIST] Extra text in the FAQ "What can I donate?" answer. "-" hides the placeholder.'],
  ['prep_rules', '', '[CONFIRM ANY PREP RULES] Extra text in the "What we take" box. "-" hides the placeholder.'],
  ['contact_email', '', '[BOTTLE DRIVE EMAIL] Public contact address. Also the reply-to on donor emails.'],
  ['site_url', '', 'Web address of the bottle drive page (e.g. https://example.org/bottle-drive). Used for the My pickup link in emails.'],
  ['research_1', 'In a 2024 national survey of 7,255 artists and arts groups, 89% reported mental health and well-being challenges, and almost half called them significant or extensive. Seven in ten described their finances as unstable, as costs rise faster than income. For Deaf and disabled, gender-diverse, 2SLGBTQI+ and young artists, serious challenges reach 64% to 71%.', 'Why it matters, paragraph 1. Source: Canada Council for the Arts, Arts Community Pulse Survey (Dec 2024).'],
  ['research_2', '', '[WHAT THE SUPPORTS ARE]'],
  ['stat_1', '89%', 'Card 1 number'], ['stat_1_label', 'of artists report mental health challenges · Canada Council Pulse Survey, 2024', 'Card 1: what it measures · source'],
  ['stat_2', '95%', 'Card 2 number'], ['stat_2_label', 'find it challenging to keep working in the arts · Canada Council Pulse Survey, 2024', 'Card 2: what it measures · source'],
  ['stat_3', '71%', 'Card 3 number'], ['stat_3_label', 'call their finances unstable · Canada Council Pulse Survey, 2024', 'Card 3: what it measures · source'],
  ['bucket_1', '', '[BUCKET 1] name'], ['bucket_1_pct', '', 'Bucket 1 %'],
  ['bucket_2', '', '[BUCKET 2] name'], ['bucket_2_pct', '', 'Bucket 2 %'],
  ['bucket_3', '', '[BUCKET 3] name'], ['bucket_3_pct', '', 'Bucket 3 %'],
  ['bucket_4', '', '[BUCKET 4] name'], ['bucket_4_pct', '', 'Bucket 4 %'],
  ['partners', '', 'One venue per line: Name | logo URL | website. The logo grid appears once 3+ are listed.'],
  ['partner_link', '', 'Where "Partner with us" goes (form or mailto:). Blank = email the contact address.']
];

/* =================================================================
   Web app entry points
   ================================================================= */

function doGet(e) {
  var action = e && e.parameter && e.parameter.action;
  if (action === 'settings') return json_({ ok: true, settings: publicSettings_() });
  return json_({ ok: true, service: 'Homegrown bottle drive' });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, code: 'bad_request', error: 'Could not read the request.' });
  }
  try {
    switch (body.action) {
      case 'register': return json_(register_(body));
      case 'lookup': return json_(withDonor_(body, function (d) { return { ok: true, profile: profile_(d) }; }));
      case 'skip': return json_(withDonor_(body, function (d) { return skip_(d, body.date, true); }));
      case 'unskip': return json_(withDonor_(body, function (d) { return skip_(d, body.date, false); }));
      case 'update': return json_(withDonor_(body, function (d) { return update_(d, body.changes || {}); }));
      case 'newsletter': return json_(withDonor_(body, function (d) { return newsletter_(d, !!body.subscribe); }));
      case 'stop': return json_(withDonor_(body, function (d) { return stop_(d); }));
      case 'team_login_start': return json_(teamLoginStart_(body));
      case 'team_login_verify': return json_(teamLoginVerify_(body));
      case 'team_logout': return json_(teamLogout_(body));
      case 'team_route': return json_(withTeam_(body, 'driver', function (m) { return teamRoute_(m, body); }));
      case 'team_record': return json_(withTeam_(body, 'driver', function (m) { return teamRecord_(m, body); }));
      case 'team_counted': return json_(withTeam_(body, 'team', function (m) { return teamCounted_(m, body); }));
      case 'team_signups': return json_(withTeam_(body, 'team', function (m) { return teamSignups_(m); }));
      case 'admin_login': return json_(adminLogin_(body));
      case 'admin_logout': return json_(adminLogout_(body));
      case 'admin_overview': return json_(withAdmin_(body, adminOverview_));
      case 'admin_settings': return json_(withAdmin_(body, function () { return { ok: true, settings: adminSettingsRows_() }; }));
      case 'admin_settings_save': return json_(withAdmin_(body, function () { return adminSettingsSave_(body.values || {}); }));
      case 'admin_signups': return json_(withAdmin_(body, function () { return teamSignups_(null); }));
      case 'admin_signup_stop': return json_(withAdmin_(body, function () { return adminSignupStop_(body); }));
      case 'admin_team': return json_(withAdmin_(body, function () { return { ok: true, team: adminTeamRows_() }; }));
      case 'admin_team_save': return json_(withAdmin_(body, function () { return adminTeamSave_(body); }));
      default: return json_({ ok: false, code: 'bad_request', error: 'Unknown action.' });
    }
  } catch (err) {
    var shown = err.code === 'validation' || err.code === 'auth' || err.code === 'forbidden';
    if (!shown) console.error(err && err.stack || err);
    return json_({ ok: false, code: err.code || 'server', error: shown ? err.message : 'Something went wrong on our side.' });
  }
}

/* =================================================================
   Register
   ================================================================= */

function register_(b) {
  if (b.website) return { ok: false, code: 'validation', error: 'Please try again.' }; // honeypot

  var v = {
    name: clean_(b.name, 120),
    email: clean_(b.email, 200).toLowerCase(),
    address: clean_(b.address, 200),
    city: clean_(b.city, 40),
    zone: clean_(b.zone, 60),
    bags: clean_(b.bags, 10),
    bag_spot: clean_(b.bag_spot, 40),
    frequency: clean_(b.frequency, 40),
    note: clean_(b.note, 500)
  };
  var s = settings_();
  var zones = String(s.zones || '').split(/\s*[,\n]\s*/).filter(String);

  if (v.name.length < 2) invalid_('Enter your name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email)) invalid_('Enter a valid email address.');
  if (v.address.length < 5) invalid_('Enter the street address for pickup.');
  if (CITIES.indexOf(v.city) === -1) invalid_('Choose Calgary or Red Deer.');
  if (zones.length && zones.indexOf(v.zone) === -1) invalid_('Choose the area of the city.');
  if (BAGS.indexOf(v.bags) === -1) invalid_('Choose roughly how many bags.');
  if (SPOTS.indexOf(v.bag_spot) === -1) invalid_('Tell us where the bags will be.');
  if (FREQS.indexOf(v.frequency) === -1) invalid_('Choose every Thursday or just once.');
  if (v.bag_spot === 'Other' && !v.note) invalid_('Tell the driver where to find your bags.');
  if (b.consent_pickup_emails !== true) invalid_('Tick "Email me about my pickups" so we can send your pickup code.');

  var first = firstPickup_(s, nowAB_());
  if (!first) invalid_('The bottle drive has wrapped up for this season. Thank you!');

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var code, rowIndex, stamp = isoNow_();
  try {
    var sh = sheet_(TAB.signups, SIGNUP_COLS);
    var existing = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
    do { code = newCode_(); } while (existing.indexOf(code) !== -1);

    var row = {
      code: code, status: 'registered', created_at: stamp,
      name: v.name, email: v.email, address: v.address, city: v.city, zone: v.zone, bags: v.bags,
      bag_spot: v.bag_spot, frequency: v.frequency, note: v.note, first_pickup: first, skipped_dates: '',
      consent_pickup_emails: 'yes', consent_pickup_emails_at: stamp,
      consent_newsletter: b.consent_newsletter === true ? 'yes' : 'no',
      consent_newsletter_at: b.consent_newsletter === true ? stamp : '',
      confirmation_sent_at: '', stopped_at: '', updated_at: stamp
    };
    sh.appendRow(SIGNUP_COLS.map(function (c) { return safe_(row[c]); }));
    rowIndex = sh.getLastRow();

    if (b.consent_newsletter === true) {
      sheet_(TAB.newsletter, NEWSLETTER_COLS).appendRow([safe_(v.email), safe_(v.name), stamp, 'bottle drive sign-up ' + code, '']);
    }
  } finally {
    lock.releaseLock();
  }

  var sent = false;
  try {
    sendConfirmation_(v, code, first, s);
    sent = true;
    var sh2 = sheet_(TAB.signups, SIGNUP_COLS);
    sh2.getRange(rowIndex, col_('status')).setValue('confirmed');
    sh2.getRange(rowIndex, col_('confirmation_sent_at')).setValue(isoNow_());
  } catch (err) {
    console.error('Confirmation email failed for ' + code + ': ' + err);
  }

  return { ok: true, code: code, first_pickup: first, frequency: v.frequency, email_sent: sent };
}

function sendConfirmation_(v, code, first, s) {
  var time = s.bags_out_time || '[TIME]';
  var when = fmtLong_(first);
  var once = v.frequency === 'Just once';
  var link = s.site_url ? String(s.site_url).replace(/\/+$/, '') + '/my-pickup.html?code=' + encodeURIComponent(code) : '';
  var firstName = v.name.split(/\s+/)[0];
  var spot = v.bag_spot === 'Other' ? 'the spot you described' : 'your ' + v.bag_spot.toLowerCase();

  var text = [
    'Hi ' + firstName + ',',
    '',
    'Thanks for joining the Homegrown Holiday Bottle Drive. Every refund funds mental health supports for independent artists in Alberta.',
    '',
    'Your pickup code: ' + code,
    'First pickup: ' + when,
    once ? 'Just this once.' : 'Then every Thursday after that, until you skip or stop.',
    '',
    'Bags out by ' + time + ', marked "Homegrown", at ' + spot + '. No need to be home.',
    '',
    'Pickup address: ' + v.address + ', ' + v.city + ' (' + v.zone + ')',
    'Bags: ' + v.bags,
    '',
    'To skip a week, change your details or stop, open My pickup with your code and this email address' + (link ? ': ' + link : '.'),
    '',
    'Homegrown is a non-profit collective, not a registered charity, so we can\'t issue tax receipts. Your address is only seen by the pickup team and is deleted after the campaign.',
    '',
    'Homegrown Arts & Media Collective'
  ].join('\n');

  var h = escHtml_;
  var html =
    '<div style="background:#f4f3da;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#101e37">' +
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border:3px solid #0a1428">' +
    '<div style="background:#101e37;color:#f4f3da;padding:20px 24px;font-size:20px;font-weight:bold">Homegrown Holiday Bottle Drive</div>' +
    '<div style="padding:24px;font-size:16px;line-height:1.5">' +
    '<p style="margin:0 0 16px">Hi ' + h(firstName) + ',</p>' +
    '<p style="margin:0 0 20px">Thanks for joining the bottle drive. Every refund funds mental health supports for independent artists in Alberta.</p>' +
    '<table role="presentation" style="width:100%;border-collapse:collapse;background:#101e37;color:#f4f3da;margin:0 0 20px"><tr>' +
    '<td style="padding:16px 20px"><div style="font-size:13px">YOUR PICKUP CODE</div><div style="font-size:30px;font-weight:bold;color:#edbe69;letter-spacing:2px">' + h(code) + '</div></td>' +
    '<td style="padding:16px 20px"><div style="font-size:13px">FIRST PICKUP</div><div style="font-size:18px;font-weight:bold">' + h(when) + '</div></td>' +
    '</tr></table>' +
    '<p style="margin:0 0 12px">' + (once ? 'Just this once.' : 'Then every Thursday after that, until you skip a week or stop.') + '</p>' +
    '<p style="margin:0 0 20px"><strong>Bags out by ' + h(time) + ', marked “Homegrown”</strong>, at ' + h(spot) + '. No need to be home.</p>' +
    '<p style="margin:0 0 20px;font-size:14px;color:#33405a">Pickup address: ' + h(v.address) + ', ' + h(v.city) + ' (' + h(v.zone) + ')<br>Bags: ' + h(v.bags) + '</p>' +
    (link
      ? '<p style="margin:0 0 20px"><a href="' + h(link) + '" style="display:inline-block;background:#ce5352;color:#ffffff;font-weight:bold;padding:12px 20px;text-decoration:none;border:3px solid #0a1428">Open My pickup</a></p>'
      : '<p style="margin:0 0 20px">To skip a week, change your details or stop, open My pickup on the bottle drive page with your code and this email address.</p>') +
    '<p style="margin:0;font-size:13px;color:#33405a">Homegrown is a non-profit collective, not a registered charity, so we can’t issue tax receipts. Your address is only seen by the pickup team and is deleted after the campaign.</p>' +
    '</div></div></div>';

  var opts = { name: 'Homegrown Bottle Drive', htmlBody: html };
  if (s.contact_email && /@/.test(s.contact_email)) opts.replyTo = s.contact_email;
  MailApp.sendEmail(v.email, 'You’re booked: bottle pickup code ' + code, text, opts);
}

/* =================================================================
   My pickup
   ================================================================= */

function withDonor_(b, fn) {
  var code = normCode_(b.code), email = clean_(b.email, 200).toLowerCase();
  if (!code || !email) return { ok: false, code: 'not_found', error: 'Enter your pickup code and email.' };
  var d = findDonor_(code, email);
  if (!d) return { ok: false, code: 'not_found', error: 'We couldn’t find a pickup with that code and email.' };
  return fn(d);
}

function findDonor_(code, email) {
  var sh = sheet_(TAB.signups, SIGNUP_COLS);
  if (sh.getLastRow() < 2) return null;
  var values = sh.getRange(2, 1, sh.getLastRow() - 1, SIGNUP_COLS.length).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]).toUpperCase() === code && String(values[i][col_('email') - 1]).toLowerCase() === email) {
      var d = { _row: i + 2 };
      SIGNUP_COLS.forEach(function (c, j) { d[c] = cellText_(values[i][j]); });
      return d;
    }
  }
  return null;
}

function schedule_(d, s) {
  if (d.stopped_at) return [];
  var skipped = splitDates_(d.skipped_dates);
  var all = pickupThursdays_(s).filter(function (t) { return t >= d.first_pickup; });
  if (d.frequency === 'Just once') all = all.slice(0, 1);
  return all.map(function (t) { return { date: t, skipped: skipped.indexOf(t) !== -1 }; });
}

function profile_(d) {
  var s = settings_(), now = nowAB_();
  var history = pickupsFor_(d.code);
  var upcoming = schedule_(d, s).filter(function (p) { return p.date >= now.ymd; }).slice(0, 8).map(function (p) {
    p.locked = !beforeCutoff_(p.date, s, now);
    return p;
  });
  return {
    code: d.code, status: d.status, name: d.name, email: d.email, address: d.address, city: d.city,
    zone: d.zone, bags: d.bags, bag_spot: d.bag_spot, frequency: d.frequency, note: d.note,
    first_pickup: d.first_pickup, newsletter: d.consent_newsletter === 'yes', stopped: !!d.stopped_at,
    upcoming: upcoming, history: history
  };
}

function pickupsFor_(code) {
  var sh = sheet_(TAB.pickups, PICKUP_COLS);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, PICKUP_COLS.length).getValues()
    .filter(function (r) { return String(r[1]).toUpperCase() === code; })
    .map(function (r) { return { date: cellText_(r[0]), outcome: cellText_(r[2]), bags: cellText_(r[3]) }; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
}

function skip_(d, date, skip) {
  var s = settings_();
  if (!isYmd_(date)) invalid_('Pick a Thursday.');
  var sched = schedule_(d, s).map(function (p) { return p.date; });
  if (sched.indexOf(date) === -1) invalid_('That Thursday isn’t on your schedule.');
  if (!beforeCutoff_(date, s, nowAB_())) invalid_('That pickup is already locked in. The route is set, but you can just leave no bags out.');
  var list = splitDates_(d.skipped_dates).filter(function (x) { return x !== date; });
  if (skip) list.push(date);
  list.sort();
  setCells_(d, { skipped_dates: list.join(', ') });
  d.skipped_dates = list.join(', ');
  return { ok: true, profile: profile_(d) };
}

function update_(d, ch) {
  var s = settings_();
  var zones = String(s.zones || '').split(/\s*[,\n]\s*/).filter(String);
  var out = {};
  if ('address' in ch) { out.address = clean_(ch.address, 200); if (out.address.length < 5) invalid_('Enter the street address for pickup.'); }
  if ('city' in ch) { out.city = clean_(ch.city, 40); if (CITIES.indexOf(out.city) === -1) invalid_('Choose Calgary or Red Deer.'); }
  if ('zone' in ch) { out.zone = clean_(ch.zone, 60); if (zones.length && zones.indexOf(out.zone) === -1) invalid_('Choose the area of the city.'); }
  if ('bags' in ch) { out.bags = clean_(ch.bags, 10); if (BAGS.indexOf(out.bags) === -1) invalid_('Choose roughly how many bags.'); }
  if ('bag_spot' in ch) { out.bag_spot = clean_(ch.bag_spot, 40); if (SPOTS.indexOf(out.bag_spot) === -1) invalid_('Tell us where the bags will be.'); }
  if ('frequency' in ch) { out.frequency = clean_(ch.frequency, 40); if (FREQS.indexOf(out.frequency) === -1) invalid_('Choose every Thursday or just once.'); }
  if ('note' in ch) out.note = clean_(ch.note, 500);
  var spot = out.bag_spot || d.bag_spot, note = 'note' in out ? out.note : d.note;
  if (spot === 'Other' && !note) invalid_('Tell the driver where to find your bags.');
  setCells_(d, out);
  Object.keys(out).forEach(function (k) { d[k] = out[k]; });
  return { ok: true, profile: profile_(d) };
}

function newsletter_(d, subscribe) {
  var stamp = isoNow_();
  setCells_(d, { consent_newsletter: subscribe ? 'yes' : 'no', consent_newsletter_at: stamp });
  var sh = sheet_(TAB.newsletter, NEWSLETTER_COLS);
  if (subscribe) {
    sh.appendRow([safe_(d.email), safe_(d.name), stamp, 'My pickup ' + d.code, '']);
  } else if (sh.getLastRow() > 1) {
    var rows = sh.getRange(2, 1, sh.getLastRow() - 1, NEWSLETTER_COLS.length).getValues();
    rows.forEach(function (r, i) {
      if (String(r[0]).toLowerCase() === d.email && !r[4]) sh.getRange(i + 2, 5).setValue(stamp);
    });
  }
  d.consent_newsletter = subscribe ? 'yes' : 'no';
  return { ok: true, profile: profile_(d) };
}

function stop_(d) {
  var stamp = isoNow_();
  setCells_(d, { stopped_at: stamp });
  d.stopped_at = stamp;
  return { ok: true, profile: profile_(d) };
}

/* =================================================================
   Pickup team (team.html)
   Sign-in: a team member enters their email; if it's an active row in the
   Team tab, we email a 6-digit code. The code buys a session token that lasts
   6 hours from the last use. Drivers see the route; "team" also sees all
   sign-ups and can mark a Thursday as counted.
   ================================================================= */

var TEAM_TTL = 21600; // seconds (CacheService maximum)

function teamMember_(email) {
  email = String(email || '').trim().toLowerCase();
  if (!email) return null;
  var sh = sheet_(TAB.team, TEAM_COLS);
  if (sh.getLastRow() < 2) return null;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, TEAM_COLS.length).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toLowerCase() !== email) continue;
    if (String(rows[i][3]).trim().toLowerCase() === 'no') return null;
    var role = String(rows[i][2]).trim().toLowerCase() === 'team' ? 'team' : 'driver';
    return { email: email, name: cellText_(rows[i][1]) || email.split('@')[0], role: role };
  }
  return null;
}

function hash_(s) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s)));
}

function teamLoginStart_(b) {
  var email = clean_(b.email, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) invalid_('Enter your email address.');
  var cache = CacheService.getScriptCache();
  // Same answer whether or not the email is on the team, so the list can't be probed.
  if (cache.get('tlr:' + email)) return { ok: true };
  cache.put('tlr:' + email, '1', 60); // at most one code a minute per address
  var m = teamMember_(email);
  if (!m) return { ok: true };
  var code = String(Math.floor(100000 + Math.random() * 900000));
  cache.put('tl:' + email, JSON.stringify({ h: hash_(email + ':' + code), tries: 0 }), 600);
  var s = settings_();
  var text = 'Hi ' + m.name + ',\n\nYour sign-in code for the bottle drive pickup team page is:\n\n' + code +
    '\n\nIt works for 10 minutes. If you didn\'t ask for it, you can ignore this email.\n\nHomegrown Arts & Media Collective';
  var html = emailShell_('Pickup team sign-in',
    '<p style="margin:0 0 16px">Hi ' + escHtml_(m.name) + ',</p>' +
    '<p style="margin:0 0 16px">Your sign-in code for the bottle drive pickup team page:</p>' +
    '<p style="margin:0 0 20px;font-size:34px;font-weight:bold;letter-spacing:6px;color:#101e37">' + code + '</p>' +
    '<p style="margin:0;font-size:14px;color:#33405a">It works for 10 minutes. If you didn’t ask for it, you can ignore this email.</p>');
  var opts = { name: 'Homegrown Bottle Drive', htmlBody: html };
  if (s.contact_email && /@/.test(s.contact_email)) opts.replyTo = s.contact_email;
  MailApp.sendEmail(email, 'Bottle drive team sign-in code', text, opts);
  return { ok: true };
}

function teamLoginVerify_(b) {
  var email = clean_(b.email, 200).toLowerCase();
  var code = String(b.code || '').replace(/\D/g, '');
  var cache = CacheService.getScriptCache();
  var hit = cache.get('tl:' + email);
  var wrong = { ok: false, code: 'auth', error: 'That code didn’t work. Check it, or ask for a new one.' };
  if (!hit || code.length !== 6) return wrong;
  var st = JSON.parse(hit);
  if (st.h !== hash_(email + ':' + code)) {
    st.tries++;
    if (st.tries >= 5) cache.remove('tl:' + email); // too many guesses: ask for a new code
    else cache.put('tl:' + email, JSON.stringify(st), 600);
    return wrong;
  }
  cache.remove('tl:' + email);
  var m = teamMember_(email);
  if (!m) return wrong;
  var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  cache.put('tt:' + token, email, TEAM_TTL);
  return { ok: true, token: token, name: m.name, role: m.role, email: m.email };
}

function teamLogout_(b) {
  if (b.token) CacheService.getScriptCache().remove('tt:' + String(b.token).replace(/[^a-f0-9]/gi, ''));
  return { ok: true };
}

function withTeam_(b, need, fn) {
  var token = String(b.token || '').replace(/[^a-f0-9]/gi, '');
  var cache = CacheService.getScriptCache();
  var email = token && cache.get('tt:' + token);
  var m = email && teamMember_(email); // re-checked every call: set active = no to lock someone out
  if (!m) { var e = new Error('Your session has ended. Sign in again.'); e.code = 'auth'; throw e; }
  if (need === 'team' && m.role !== 'team') { var f = new Error('Only the core team can do that.'); f.code = 'forbidden'; throw f; }
  cache.put('tt:' + token, email, TEAM_TTL); // sliding expiry
  return fn(m);
}

function allSignups_() {
  var sh = sheet_(TAB.signups, SIGNUP_COLS);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, SIGNUP_COLS.length).getValues().map(function (r, i) {
    var d = { _row: i + 2 };
    SIGNUP_COLS.forEach(function (c, j) { d[c] = cellText_(r[j]); });
    d.code = d.code.toUpperCase();
    return d;
  }).filter(function (d) { return d.code; });
}

function allPickups_() {
  var sh = sheet_(TAB.pickups, PICKUP_COLS);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, PICKUP_COLS.length).getValues().map(function (r, i) {
    var p = { _row: i + 2 };
    PICKUP_COLS.forEach(function (c, j) { p[c] = cellText_(r[j]); });
    p.code = p.code.toUpperCase();
    return p;
  });
}

function stopFor_(d, entry, rec) {
  return {
    code: d.code, name: d.name, address: d.address, city: d.city, zone: d.zone, bags: d.bags,
    bag_spot: d.bag_spot, note: d.note, frequency: d.frequency, stopped: !!d.stopped_at,
    skipped: !!(entry && entry.skipped),
    outcome: rec ? rec.outcome : '', bags_collected: rec ? rec.bags_collected : '',
    driver: rec ? rec.driver : '', recorded_at: rec ? rec.recorded_at : '', emailed: !!(rec && rec.email_sent_at)
  };
}

// Everyone due on one Thursday, plus anyone already logged for it.
function routeFor_(date, s) {
  var recs = {};
  allPickups_().forEach(function (p) { if (p.pickup_date === date) recs[p.code] = p; });
  var stops = [];
  allSignups_().forEach(function (d) {
    var entry = schedule_(d, s).filter(function (p) { return p.date === date; })[0];
    if (entry || recs[d.code]) stops.push(stopFor_(d, entry, recs[d.code]));
  });
  stops.sort(function (a, b) {
    return (a.city + '|' + a.zone + '|' + a.address).toLowerCase() < (b.city + '|' + b.zone + '|' + b.address).toLowerCase() ? -1 : 1;
  });
  return stops;
}

function teamRoute_(m, b) {
  var s = settings_(), now = nowAB_();
  var dates = pickupThursdays_(s);
  var date = isYmd_(b.date) && dates.indexOf(b.date) !== -1 ? b.date : defaultRouteDate_(dates, now.ymd);
  return {
    ok: true, me: { name: m.name, role: m.role }, today: now.ymd, dates: dates, date: date,
    stops: date ? routeFor_(date, s) : []
  };
}

// Today if it's a pickup Thursday, else the most recent one in the last 3 days (late logging), else the next one.
function defaultRouteDate_(dates, today) {
  var past = dates.filter(function (d) { return d <= today; });
  var last = past[past.length - 1];
  if (last && addDays_(last, 3) >= today) return last;
  return dates.filter(function (d) { return d > today; })[0] || last || '';
}

function statusFromHistory_(d, recs) {
  var mine = recs.filter(function (p) { return p.code === d.code && p.outcome; })
    .sort(function (a, b) { return a.pickup_date < b.pickup_date ? -1 : 1; });
  if (mine.length) return mine[mine.length - 1].outcome;
  return d.confirmation_sent_at ? 'confirmed' : 'registered';
}

function teamRecord_(m, b) {
  var s = settings_(), now = nowAB_();
  var date = String(b.date || ''), code = normCode_(b.code), outcome = String(b.outcome || '');
  if (pickupThursdays_(s).indexOf(date) === -1) invalid_('That isn’t a pickup Thursday.');
  if (date > now.ymd) invalid_('You can log a pickup on the day or after, not before.');
  if (['collected', 'bags_not_out', 'clear'].indexOf(outcome) === -1) invalid_('Choose Collected or Bags not out.');
  var bags = '';
  if (outcome === 'collected') {
    bags = parseInt(b.bags_collected, 10);
    if (!(bags >= 1 && bags <= 200)) invalid_('Enter how many bags you collected.');
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var d, prev, rec, sendEmail = false, stamp = isoNow_();
  try {
    d = allSignups_().filter(function (x) { return x.code === code; })[0];
    if (!d) invalid_('No sign-up with that code.');
    var recs = allPickups_();
    prev = recs.filter(function (p) { return p.code === code && p.pickup_date === date; })[0];
    var due = schedule_(d, s).some(function (p) { return p.date === date && !p.skipped; });
    if (!prev && !due) invalid_('That address isn’t on the route for this Thursday.');

    var pk = sheet_(TAB.pickups, PICKUP_COLS);
    if (outcome === 'clear') {
      if (prev) {
        pk.deleteRow(prev._row);
        recs = recs.filter(function (p) { return p !== prev; });
      }
    } else {
      rec = {
        pickup_date: date, code: code, outcome: outcome, bags_collected: bags === '' ? '' : String(bags),
        driver: m.name, recorded_at: stamp, notes: prev ? prev.notes : '', email_sent_at: prev ? prev.email_sent_at : ''
      };
      var values = [PICKUP_COLS.map(function (c) { return safe_(rec[c]); })];
      if (prev) pk.getRange(prev._row, 1, 1, PICKUP_COLS.length).setValues(values);
      else { pk.appendRow(values[0]); rec._row = pk.getLastRow(); }
      if (prev) rec._row = prev._row;
      recs = recs.filter(function (p) { return p !== prev; }).concat([rec]);
      // One email per address per Thursday: a correction doesn't send a second one.
      sendEmail = !rec.email_sent_at && !!d.email && !d.stopped_at;
    }

    // "Just once" donors whose bags weren't out get rebooked for the next Thursday.
    var changes = {};
    if (d.frequency === 'Just once') {
      var next = pickupThursdays_(s).filter(function (t) { return t > date; })[0];
      if (outcome === 'bags_not_out' && d.first_pickup === date && next) changes.first_pickup = next;
      if (outcome !== 'bags_not_out' && prev && prev.outcome === 'bags_not_out' && d.first_pickup > date) changes.first_pickup = date;
    }
    changes.status = statusFromHistory_(d, recs);
    setCells_(d, changes);
    Object.keys(changes).forEach(function (k) { d[k] = changes[k]; });
  } finally {
    lock.releaseLock();
  }

  var emailed = false;
  if (sendEmail) {
    try {
      sendPickupResult_(d, date, outcome, bags, s);
      emailed = true;
      sheet_(TAB.pickups, PICKUP_COLS).getRange(rec._row, PICKUP_COLS.indexOf('email_sent_at') + 1).setValue(isoNow_());
    } catch (err) {
      console.error('Pickup email failed for ' + code + ': ' + err);
    }
  }

  var recNow = outcome === 'clear' ? null : { outcome: outcome, bags_collected: rec.bags_collected, driver: m.name, recorded_at: stamp, email_sent_at: (rec.email_sent_at || emailed) ? 'y' : '' };
  var entry = schedule_(d, s).filter(function (p) { return p.date === date; })[0];
  return { ok: true, stop: stopFor_(d, entry, recNow), emailed: emailed, email_attempted: sendEmail };
}

// After the depot run: every "collected" row for that Thursday becomes "counted".
function teamCounted_(m, b) {
  var s = settings_(), date = String(b.date || '');
  if (pickupThursdays_(s).indexOf(date) === -1) invalid_('That isn’t a pickup Thursday.');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var n = 0;
  try {
    var pk = sheet_(TAB.pickups, PICKUP_COLS), recs = allPickups_();
    var oc = PICKUP_COLS.indexOf('outcome') + 1;
    recs.forEach(function (p) {
      if (p.pickup_date === date && p.outcome === 'collected') { pk.getRange(p._row, oc).setValue('counted'); p.outcome = 'counted'; n++; }
    });
    if (n) {
      allSignups_().forEach(function (d) {
        var st = statusFromHistory_(d, recs);
        if (st !== d.status && st === 'counted') setCells_(d, { status: st });
      });
    }
  } finally {
    lock.releaseLock();
  }
  return { ok: true, counted: n, stops: routeFor_(date, s) };
}

function teamSignups_(m) {
  var bagsBy = {}, countBy = {};
  allPickups_().forEach(function (p) {
    if (p.outcome !== 'collected' && p.outcome !== 'counted') return;
    countBy[p.code] = (countBy[p.code] || 0) + 1;
    bagsBy[p.code] = (bagsBy[p.code] || 0) + (parseInt(p.bags_collected, 10) || 0);
  });
  var rows = allSignups_().map(function (d) {
    return {
      code: d.code, status: d.status, created_at: d.created_at, name: d.name, email: d.email, address: d.address,
      city: d.city, zone: d.zone, bags: d.bags, bag_spot: d.bag_spot, frequency: d.frequency, note: d.note,
      first_pickup: d.first_pickup, skipped_dates: d.skipped_dates, stopped_at: d.stopped_at,
      consent_pickup_emails_at: d.consent_pickup_emails_at, consent_newsletter: d.consent_newsletter,
      consent_newsletter_at: d.consent_newsletter_at, pickups: countBy[d.code] || 0, bags_total: bagsBy[d.code] || 0
    };
  });
  return { ok: true, signups: rows };
}

/* =================================================================
   Admin (admin.html)
   One shared username + password, set from the Sheet menu
   (Bottle drive > Set admin login). Only a salted hash is kept, in this
   script's Script Properties: never in the Sheet or in the website code.
   After 10 wrong tries in 15 minutes, sign-in pauses for 15 minutes.
   A session lasts 2 hours from the last thing you did. Changing the
   login signs every admin session out.
   ================================================================= */

var ADMIN_TTL = 7200;       // seconds, sliding
var ADMIN_MAX_FAILS = 10;   // per 15 minutes
var ADMIN_ROUNDS = 1000;    // hash rounds

function pwHash_(pw, salt) {
  var h = Utilities.computeHmacSha256Signature(String(pw), String(salt));
  for (var i = 1; i < ADMIN_ROUNDS; i++) h = Utilities.computeHmacSha256Signature(h, Utilities.newBlob(String(salt)).getBytes());
  return Utilities.base64Encode(h);
}

function adminCreds_() {
  var p = PropertiesService.getScriptProperties().getProperties();
  return p.ADMIN_USER && p.ADMIN_HASH && p.ADMIN_SALT ? { user: p.ADMIN_USER, hash: p.ADMIN_HASH, salt: p.ADMIN_SALT } : null;
}

function adminLogin_(b) {
  var c = adminCreds_();
  if (!c) return { ok: false, code: 'not_setup', error: 'The admin login isn’t set up yet. In the Sheet, choose Bottle drive → Set admin login.' };
  var cache = CacheService.getScriptCache();
  var fails = +(cache.get('admin_fails') || 0);
  if (fails >= ADMIN_MAX_FAILS) return { ok: false, code: 'locked', error: 'Too many wrong tries. Wait 15 minutes, then try again.' };
  var user = String(b.username || '').trim().slice(0, 100), pw = String(b.password || '').slice(0, 200);
  var ok = user.toLowerCase() === c.user.toLowerCase() && pwHash_(pw, c.salt) === c.hash;
  if (!ok) {
    cache.put('admin_fails', String(fails + 1), 900);
    return { ok: false, code: 'auth', error: 'That username and password don’t match.' };
  }
  cache.remove('admin_fails');
  var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  cache.put('at:' + token, c.hash.slice(0, 16), ADMIN_TTL);
  return { ok: true, token: token, name: c.user };
}

function adminLogout_(b) {
  if (b.token) CacheService.getScriptCache().remove('at:' + String(b.token).replace(/[^a-f0-9]/gi, ''));
  return { ok: true };
}

function withAdmin_(b, fn) {
  var token = String(b.token || '').replace(/[^a-f0-9]/gi, '');
  var cache = CacheService.getScriptCache(), c = adminCreds_();
  var stamp = token && cache.get('at:' + token);
  // The stamp ties the session to the current password: changing it ends every session.
  if (!c || !stamp || stamp !== c.hash.slice(0, 16)) { var e = new Error('Your admin session has ended. Sign in again.'); e.code = 'auth'; throw e; }
  cache.put('at:' + token, stamp, ADMIN_TTL); // sliding expiry
  return fn();
}

/* ---------- overview ---------- */

function adminOverview_() {
  var s = settings_(), now = nowAB_();
  var signups = allSignups_(), recs = allPickups_(), dates = pickupThursdays_(s);
  var count = function (list, fn) { return list.filter(fn).length; };
  var active = signups.filter(function (d) { return !d.stopped_at; });
  var tally = function (list, key) {
    var out = {};
    list.forEach(function (d) { var k = d[key] || '—'; out[k] = (out[k] || 0) + 1; });
    return out;
  };

  var scheds = {};
  signups.forEach(function (d) { scheds[d.code] = schedule_(d, s); });
  var upcoming = dates.filter(function (t) { return t >= now.ymd; });
  var shown = dates.filter(function (t) { return t < now.ymd; }).concat(upcoming.slice(0, 3));
  var weeks = shown.map(function (t) {
    var due = 0, skipped = 0;
    signups.forEach(function (d) {
      var e = scheds[d.code].filter(function (p) { return p.date === t; })[0];
      if (e) { if (e.skipped) skipped++; else due++; }
    });
    var day = recs.filter(function (p) { return p.pickup_date === t; });
    var got = day.filter(function (p) { return p.outcome === 'collected' || p.outcome === 'counted'; });
    return {
      date: t, due: due, skipped: skipped, collected: got.length,
      counted: count(day, function (p) { return p.outcome === 'counted'; }),
      not_out: count(day, function (p) { return p.outcome === 'bags_not_out'; }),
      bags: got.reduce(function (n, p) { return n + (parseInt(p.bags_collected, 10) || 0); }, 0)
    };
  });
  var collected = recs.filter(function (p) { return p.outcome === 'collected' || p.outcome === 'counted'; });

  return {
    ok: true, today: now.ymd, next_pickup: upcoming[0] || '', first_pickup_for_new: firstPickup_(s, now) || '',
    goal: s.goal, raised: s.raised, households: s.households, businesses: s.businesses,
    signups: {
      total: signups.length, active: active.length, stopped: signups.length - active.length,
      weekly: count(active, function (d) { return d.frequency === 'Every Thursday'; }),
      once: count(active, function (d) { return d.frequency === 'Just once'; }),
      newsletter: count(signups, function (d) { return d.consent_newsletter === 'yes'; }),
      email_not_sent: count(signups, function (d) { return !d.confirmation_sent_at && d.email; }),
      by_city: tally(active, 'city'), by_zone: tally(active, 'zone')
    },
    pickups: {
      collected: collected.length,
      bags: collected.reduce(function (n, p) { return n + (parseInt(p.bags_collected, 10) || 0); }, 0),
      not_out: count(recs, function (p) { return p.outcome === 'bags_not_out'; })
    },
    weeks: weeks,
    team: count(adminTeamRows_(), function (m) { return m.active !== 'no'; })
  };
}

/* ---------- settings (site content) ---------- */

function adminSettingsRows_() {
  var sh = sheet_(TAB.settings, ['key', 'value', 'what it is']);
  var rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues() : [];
  var seen = {}, out = [];
  rows.forEach(function (r) {
    var k = String(r[0]).trim();
    if (!k || seen[k]) return;
    seen[k] = true;
    out.push({ key: k, value: cellText_(r[1]), note: cellText_(r[2]) });
  });
  SETTINGS_SEED.forEach(function (r) { if (!seen[r[0]]) out.push({ key: r[0], value: '', note: r[2] }); });
  return out;
}

function checkSetting_(k, v) {
  if (v === '' || v === '-') return '';
  if (/^(goal|raised|households|businesses)$/.test(k) && !/^\$?\s*[\d,]+(\.\d+)?$/.test(v)) return 'Use a number, like 1250.';
  if (/^bucket_\d_pct$/.test(k) && !/^\d{1,3}(\.\d+)?\s*%?$/.test(v)) return 'Use a percentage, like 25.';
  if ((k === 'campaign_start' || k === 'end_date') && !(isYmd_(v) && weekday_(v) === 4)) return 'Use a Thursday as YYYY-MM-DD, like 2026-12-10.';
  if (k === 'skip_dates' && v.split(/[\s,;]+/).filter(String).some(function (x) { return !isYmd_(x); })) return 'List dates as YYYY-MM-DD, separated by commas.';
  if (k === 'cutoff_day' && parseDay_(v) === -1) return 'Use a weekday, like Tuesday.';
  if (k === 'cutoff_time' && !parseTime_(v)) return 'Use a time like 6 pm or 18:00.';
  if (k === 'contact_email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'Use an email address.';
  if ((k === 'site_url') && !/^https?:\/\/\S+$/.test(v)) return 'Use a full web address starting with https://';
  return '';
}

function adminSettingsSave_(values) {
  var rows = adminSettingsRows_(), known = {};
  rows.forEach(function (r) { known[r.key] = r; });
  var changes = {}, errors = {};
  Object.keys(values).forEach(function (k) {
    if (!known[k]) return;
    var v = String(values[k] == null ? '' : values[k]).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim().slice(0, 4000);
    if (k !== 'partners' && k.indexOf('research_') !== 0) v = v.replace(/\s*\n\s*/g, ' ');
    var err = checkSetting_(k, v);
    if (err) errors[k] = err; else if (v !== known[k].value) changes[k] = v;
  });
  if (Object.keys(errors).length) return { ok: false, code: 'validation', error: 'Some values need fixing.', fields: errors };

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet_(TAB.settings, ['key', 'value', 'what it is']);
    var keys = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]).trim(); }) : [];
    Object.keys(changes).forEach(function (k) {
      var i = keys.indexOf(k);
      if (i === -1) { sh.appendRow([k, safe_(changes[k]), known[k].note]); keys.push(k); }
      else sh.getRange(i + 2, 2).setValue(safe_(changes[k]));
    });
  } finally {
    lock.releaseLock();
  }
  CacheService.getScriptCache().remove('settings');
  return { ok: true, saved: Object.keys(changes), settings: adminSettingsRows_() };
}

/* ---------- sign-ups ---------- */

function adminSignupStop_(b) {
  var code = normCode_(b.code);
  var d = allSignups_().filter(function (x) { return x.code === code; })[0];
  if (!d) invalid_('No sign-up with that code.');
  setCells_(d, { stopped_at: b.stop ? isoNow_() : '' });
  return teamSignups_(null);
}

/* ---------- team ---------- */

function adminTeamRows_() {
  var sh = sheet_(TAB.team, TEAM_COLS);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, TEAM_COLS.length).getValues().map(function (r) {
    return {
      email: cellText_(r[0]).toLowerCase(), name: cellText_(r[1]),
      role: cellText_(r[2]).toLowerCase() === 'team' ? 'team' : 'driver',
      active: cellText_(r[3]).toLowerCase() === 'no' ? 'no' : 'yes', added_at: cellText_(r[4])
    };
  }).filter(function (m) { return m.email; });
}

function adminTeamSave_(b) {
  var email = clean_(b.email, 200).toLowerCase(), name = clean_(b.name, 120);
  var role = b.role === 'team' ? 'team' : 'driver', active = b.active === 'no' ? 'no' : 'yes';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) invalid_('Enter a valid email address.');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet_(TAB.team, TEAM_COLS);
    var emails = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]).trim().toLowerCase(); }) : [];
    var i = emails.indexOf(email);
    if (i === -1) {
      if (!name) invalid_('Enter their name.');
      sh.appendRow([safe_(email), safe_(name), role, active, isoNow_()]);
    } else {
      sh.getRange(i + 2, 2, 1, 3).setValues([[safe_(name || cellText_(sh.getRange(i + 2, 2).getValue())), role, active]]);
    }
  } finally {
    lock.releaseLock();
  }
  return { ok: true, team: adminTeamRows_() };
}

/* ---------- thank-you and rebook emails ---------- */

function emailShell_(heading, inner) {
  return '<div style="background:#f4f3da;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#101e37">' +
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border:3px solid #0a1428">' +
    '<div style="background:#101e37;color:#f4f3da;padding:20px 24px;font-size:20px;font-weight:bold">' + escHtml_(heading) + '</div>' +
    '<div style="padding:24px;font-size:16px;line-height:1.5">' + inner + '</div></div></div>';
}

function sendPickupResult_(d, date, outcome, bags, s) {
  var time = s.bags_out_time || '[TIME]';
  var base = s.site_url ? String(s.site_url).replace(/\/+$/, '') : '';
  var link = base ? base + '/my-pickup.html?code=' + encodeURIComponent(d.code) : '';
  var book = base ? base + '/#book' : '';
  var firstName = String(d.name || '').split(/\s+/)[0] || 'there';
  var spot = d.bag_spot === 'Other' ? 'the spot you described' : 'your ' + String(d.bag_spot || 'door').toLowerCase();
  var next = schedule_(d, s).filter(function (p) { return p.date > date && !p.skipped; })[0];
  next = next && next.date;
  var once = d.frequency === 'Just once';
  var h = escHtml_;
  var subject, lines = [], html = [];

  function para(t, style) { lines.push(t, ''); html.push('<p style="margin:0 0 16px' + (style || '') + '">' + h(t) + '</p>'); }

  para('Hi ' + firstName + ',');
  if (outcome === 'collected') {
    var nb = bags + (bags === 1 ? ' bag' : ' bags');
    subject = 'Thank you! We picked up ' + nb;
    para('On ' + fmtLong_(date) + ' we picked up ' + nb + ' of empties from ' + spot + '. Thank you! Every refund goes to mental health supports for independent artists in Alberta.');
    if (once) para('That was your one pickup. Got more empties? You can book another pickup anytime' + (book ? ': ' + book : ' on the bottle drive page.'));
    else if (next) para('Your next pickup is ' + fmtLong_(next) + '. Bags out by ' + time + ', marked “Homegrown”. Need a week off? Skip it in My pickup.');
    else para('That was the last pickup of this year’s drive. Thanks for being part of it.');
  } else {
    subject = 'We missed your bags on Thursday';
    para('Our driver came by on ' + fmtLong_(date) + ' but didn’t find bags at ' + spot + '. No problem.');
    if (next) para((once ? 'We’ve rebooked you for ' : 'We’ll try again on ') + fmtLong_(next) + '. Bags out by ' + time + ', marked “Homegrown”, and the driver will find them.');
    else para('The drive has wrapped up, so we can’t come back this time. Thank you for thinking of us.');
    if (next) para('If something’s changed, you can skip that week, update where the bags go, or stop pickups in My pickup.');
  }
  lines.push(link ? 'My pickup: ' + link + '\n' : '');
  if (link) html.push('<p style="margin:0 0 20px"><a href="' + h(link) + '" style="display:inline-block;background:#ce5352;color:#ffffff;font-weight:bold;padding:12px 20px;text-decoration:none;border:3px solid #0a1428">Open My pickup</a></p>');
  var foot = 'Your pickup code is ' + d.code + '. Homegrown is a non-profit collective, not a registered charity, so we can’t issue tax receipts.';
  lines.push(foot, '', 'Homegrown Arts & Media Collective');
  html.push('<p style="margin:0;font-size:13px;color:#33405a">' + h(foot) + '</p>');

  var opts = { name: 'Homegrown Bottle Drive', htmlBody: emailShell_('Homegrown Holiday Bottle Drive', html.join('')) };
  if (s.contact_email && /@/.test(s.contact_email)) opts.replyTo = s.contact_email;
  MailApp.sendEmail(d.email, subject, lines.join('\n'), opts);
}

/* =================================================================
   Pickup dates (same rules as js/site.js)
   ================================================================= */

function nowAB_() {
  var d = new Date();
  return { ymd: Utilities.formatDate(d, TZ, 'yyyy-MM-dd'), hm: Utilities.formatDate(d, TZ, 'HH:mm') };
}
function addDays_(ymd, n) {
  var d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function weekday_(ymd) { return new Date(ymd + 'T00:00:00Z').getUTCDay(); }
function isYmd_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '').trim()); }
function splitDates_(s) { return String(s || '').split(/[\s,;]+/).filter(isYmd_); }
function parseTime_(s) {
  s = String(s || '').trim().toLowerCase().replace(/\./g, '');
  if (!s) return null;
  if (s === 'noon') return '12:00';
  if (s === 'midnight') return '23:59';
  var m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  var h = +m[1], min = m[2] ? +m[2] : 0;
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return (h < 10 ? '0' : '') + h + ':' + (min < 10 ? '0' : '') + min;
}
function parseDay_(s) {
  var days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return days.indexOf(String(s || '').trim().toLowerCase().slice(0, 3));
}
function pickupThursdays_(s) {
  var start = isYmd_(s.campaign_start) ? s.campaign_start : '2026-12-10';
  while (weekday_(start) !== 4) start = addDays_(start, 1);
  var end = isYmd_(s.end_date) ? s.end_date : addDays_(start, 7 * 26);
  var skips = splitDates_(s.skip_dates), out = [];
  for (var d = start; d <= end; d = addDays_(d, 7)) if (skips.indexOf(d) === -1) out.push(d);
  return out;
}
// No cutoff set yet: sign-ups close at the end of the Wednesday before (stand-in, not a confirmed rule).
function cutoffFor_(thu, s) {
  var day = parseDay_(s.cutoff_day), time = parseTime_(s.cutoff_time) || '23:59';
  if (day === -1) return { ymd: addDays_(thu, -1), hm: '23:59' };
  return { ymd: addDays_(thu, -((4 - day + 7) % 7)), hm: time };
}
function beforeCutoff_(thu, s, now) {
  var c = cutoffFor_(thu, s);
  return now.ymd < c.ymd || (now.ymd === c.ymd && now.hm <= c.hm);
}
function firstPickup_(s, now) {
  var list = pickupThursdays_(s);
  for (var i = 0; i < list.length; i++) if (beforeCutoff_(list[i], s, now)) return list[i];
  return null;
}
function fmtLong_(ymd) {
  var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var p = ymd.split('-');
  return days[weekday_(ymd)] + ', ' + months[+p[1] - 1] + ' ' + +p[2];
}

/* =================================================================
   Sheet helpers
   ================================================================= */

function sheet_(name, cols) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (cols) {
      sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
      sh.setFrozenRows(1);
      sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@'); // plain text: no date auto-conversion
    }
  } else if (cols && sh.getLastColumn() < cols.length) {
    // A column was added in a later version of this script: extend the header row.
    var from = sh.getLastColumn() + 1, extra = cols.slice(from - 1);
    sh.getRange(1, from, 1, extra.length).setValues([extra]).setFontWeight('bold');
    sh.getRange(1, from, sh.getMaxRows(), extra.length).setNumberFormat('@');
  }
  return sh;
}

function col_(name) { return SIGNUP_COLS.indexOf(name) + 1; }

function setCells_(d, values) {
  var sh = sheet_(TAB.signups, SIGNUP_COLS);
  values.updated_at = isoNow_();
  Object.keys(values).forEach(function (k) {
    var c = col_(k);
    if (c > 0) sh.getRange(d._row, c).setValue(safe_(values[k]));
  });
}

function settings_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('settings');
  if (hit) return JSON.parse(hit);
  var out = {};
  SETTINGS_SEED.forEach(function (r) { out[r[0]] = ''; });
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TAB.settings);
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
      var k = String(r[0]).trim();
      if (k) out[k] = cellText_(r[1]);
    });
  }
  cache.put('settings', JSON.stringify(out), 60); // edits show on the site within a minute
  return out;
}

// Everything in the Settings tab is public page content.
function publicSettings_() { return settings_(); }

function cellText_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  return v === null || v === undefined ? '' : String(v).trim();
}

/* =================================================================
   Small utilities
   ================================================================= */

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function invalid_(msg) { var e = new Error(msg); e.code = 'validation'; throw e; }
function clean_(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }
// Stop text that starts with = + - @ from being read as a spreadsheet formula.
function safe_(v) { v = v == null ? '' : String(v); return /^[=+\-@]/.test(v) ? "'" + v : v; }
function isoNow_() { return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ssXXX"); }
function normCode_(c) {
  c = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c.indexOf('HG') === 0 && c.length === 6) c = c.slice(2);
  return /^[A-Z0-9]{4}$/.test(c) ? 'HG-' + c : '';
}
function newCode_() {
  var out = 'HG-';
  for (var i = 0; i < 4; i++) out += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
  return out;
}
function escHtml_(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/* =================================================================
   Sheet menu: setup and end-of-campaign clean-up
   ================================================================= */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Bottle drive')
    .addItem('Set up tabs', 'setup')
    .addItem('Send a test confirmation email to me', 'sendTestEmail')
    .addItem('Send test thank-you and rebook emails to me', 'sendTestResultEmails')
    .addItem('Set admin login', 'setAdminLogin')
    .addSeparator()
    .addItem('Delete personal data (after the campaign)', 'purgePersonalData')
    .addToUi();
}

// Creates the tabs with headers, seeds Settings and adds you to Team. Safe to run again.
function setup() {
  sheet_(TAB.signups, SIGNUP_COLS);
  var pk = sheet_(TAB.pickups, PICKUP_COLS);
  pk.getRange('C2:C').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(['collected', 'bags_not_out', 'skipped', 'counted'], true).build());
  sheet_(TAB.newsletter, NEWSLETTER_COLS);
  var st = sheet_(TAB.settings, ['key', 'value', 'what it is']);
  var have = st.getLastRow() > 1 ? st.getRange(2, 1, st.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
  SETTINGS_SEED.forEach(function (r) { if (have.indexOf(r[0]) === -1) st.appendRow(r); });
  st.setColumnWidth(1, 160); st.setColumnWidth(2, 320); st.setColumnWidth(3, 520);
  var tm = sheet_(TAB.team, TEAM_COLS);
  tm.getRange('C2:C').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['team', 'driver'], true).build());
  tm.getRange('D2:D').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['yes', 'no'], true).build());
  var me = Session.getActiveUser().getEmail();
  if (me && tm.getLastRow() < 2) tm.appendRow([me.toLowerCase(), 'Me', 'team', 'yes', isoNow_()]);
  var sg = sheet_(TAB.signups, SIGNUP_COLS);
  sg.getRange('B2:B').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).build());
  CacheService.getScriptCache().remove('settings');
}

function sendTestEmail() {
  var me = Session.getActiveUser().getEmail();
  var s = settings_();
  sendConfirmation_({ name: 'Test Donor', email: me, address: '123 Example St', city: 'Calgary', zone: 'South', bags: '3–5', bag_spot: 'Front step', frequency: 'Every Thursday' },
    'HG-TEST', firstPickup_(s, nowAB_()) || '2026-12-10', s);
  SpreadsheetApp.getUi().alert('Test email sent to ' + me + '.');
}

function sendTestResultEmails() {
  var me = Session.getActiveUser().getEmail();
  var s = settings_(), dates = pickupThursdays_(s);
  var d = { code: 'HG-TEST', name: 'Test Donor', email: me, bag_spot: 'Front step', frequency: 'Every Thursday', first_pickup: dates[0], skipped_dates: '', stopped_at: '' };
  sendPickupResult_(d, dates[0], 'collected', 4, s);
  sendPickupResult_(d, dates[0], 'bags_not_out', '', s);
  SpreadsheetApp.getUi().alert('Test thank-you and rebook emails sent to ' + me + '.');
}

// After the campaign: blanks names, emails, addresses and notes in Signups.
// Keeps code, city, zone, bags and dates for totals. Newsletter opt-ins (their own tab) are kept.
function purgePersonalData() {
  var ui = SpreadsheetApp.getUi();
  var ok = ui.alert('Delete personal data?', 'This blanks every name, email, address and driver note in the Signups tab. It can\'t be undone. Newsletter opt-ins are kept.', ui.ButtonSet.YES_NO);
  if (ok !== ui.Button.YES) return;
  var sh = sheet_(TAB.signups, SIGNUP_COLS), n = sh.getLastRow() - 1;
  if (n < 1) return;
  ['name', 'email', 'address', 'note'].forEach(function (c) { sh.getRange(2, col_(c), n, 1).clearContent(); });
  ui.alert('Done. Personal data removed from ' + n + ' sign-ups.');
}

// Sets the username and password for admin.html. Only a salted hash is stored
// (Script Properties), so nobody can read the password back, here or on the website.
function setAdminLogin() {
  var ui = SpreadsheetApp.getUi();
  var u = ui.prompt('Admin login (1 of 2)', 'Username for the admin page:', ui.ButtonSet.OK_CANCEL);
  if (u.getSelectedButton() !== ui.Button.OK) return;
  var user = u.getResponseText().trim();
  if (user.length < 3) { ui.alert('Use a username of at least 3 characters.'); return; }
  var p = ui.prompt('Admin login (2 of 2)', 'Password, at least 8 characters. It\'s stored only as a salted hash and can\'t be read back.', ui.ButtonSet.OK_CANCEL);
  if (p.getSelectedButton() !== ui.Button.OK) return;
  var pw = p.getResponseText();
  if (pw.length < 8) { ui.alert('Use a password of at least 8 characters.'); return; }
  var salt = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperties({ ADMIN_USER: user, ADMIN_SALT: salt, ADMIN_HASH: pwHash_(pw, salt) });
  CacheService.getScriptCache().remove('admin_fails');
  ui.alert('Admin login saved for "' + user + '". Anyone already signed in to the admin page has been signed out.');
}
