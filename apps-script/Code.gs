/**
 * Homegrown Holiday Bottle Drive: sign-up backend
 * ================================================
 * Lives inside the bottle drive Google Sheet (Extensions > Apps Script) and is
 * deployed as a web app. The website calls it to:
 *   - read the public "Settings" tab (amount raised, bags-out time, FAQ details...)
 *   - register a pickup: save a row, create the HG-XXXX code, send the confirmation email
 *     (pickups run every Thursday; holiday weeks can move to another day via moved_dates,
 *     and donors can opt in to monthly pickups after the drive via monthly_dates)
 *   - run My pickup: look up by code + email, skip/unskip a Thursday, edit details,
 *     change email preferences, stop pickups
 *   - run the pickup team page (team.html): emailed sign-in code, Thursday route,
 *     mark Collected / Bags not out (sends the thank-you or rebook email), sign-up list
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
  'confirmation_sent_at', 'stopped_at', 'updated_at',
  'monthly_after', 'monthly_after_at' // "yes" = keep going once a month after the drive wraps
];
// Pickups tab: one row per address per Thursday, filled in by the pickup team.
var PICKUP_COLS = ['pickup_date', 'code', 'outcome', 'bags_collected', 'driver', 'recorded_at', 'notes', 'email_sent_at'];
// Team tab: who can sign in to team.html. role = "team" (everything) or "driver" (route only).
var TEAM_COLS = ['email', 'name', 'role', 'active', 'added_at'];
var NEWSLETTER_COLS = ['email', 'name', 'consented_at', 'source', 'withdrawn_at'];

var STATUSES = ['registered', 'confirmed', 'collected', 'counted', 'skipped', 'bags_not_out'];
var CITIES = ['Calgary', 'Red Deer'];
var BAGS = ['1–2', '3–5', '6–10', '10+'];
var SPOTS = ['Front door', 'In front of the garage', 'Other'];
// Options from the first version of the form. Existing sign-ups may still have them.
var LEGACY_SPOTS = ['Front step', 'Side door', 'Back gate / alley', 'Garage pad'];
var RED_DEER_ZONE = 'Red Deer'; // Red Deer is one area; the zone menu is Calgary's
var FREQS = ['Every Thursday', 'Just once'];

// Settings tab rows: [key, value, what it's for]. Blank value = still a [PLACEHOLDER] on the site.
var SETTINGS_SEED = [
  ['goal', '2500', 'Fundraising goal in dollars (confirmed).'],
  ['raised', '', '[$ RAISED] Dollars raised so far. Update after each depot run.'],
  ['households', '', '[N] households signed up so far.'],
  ['businesses', '', '[N] businesses signed up so far.'],
  ['campaign_start', '2026-12-10', 'First pickup Thursday (YYYY-MM-DD).'],
  ['end_date', '2027-01-28', 'Last weekly pickup Thursday (YYYY-MM-DD). Confirmed: last Thursday of January.'],
  ['skip_dates', '', 'Thursdays with NO pickup at all, comma-separated YYYY-MM-DD.'],
  ['moved_dates', '2026-12-24 > 2026-12-28, 2026-12-31 > 2027-01-04', 'Thursdays moved to another day: "original > new", comma-separated. Confirmed: Christmas Eve and New Year\'s Eve move to the Monday after.'],
  ['bags_out_time', '10 am', 'Bags-out time as donors should read it. Confirmed: 10 am.'],
  ['cutoff_day', 'Tuesday', 'Weekday of the sign-up cutoff before each Thursday. Confirmed: Tuesday.'],
  ['cutoff_time', '6 pm', 'Time of the cutoff, e.g. "6 pm" or "18:00". Confirmed: 6 pm.'],
  ['holiday_cutoff_day', 'Monday', 'Cutoff weekday for a moved holiday pickup, in the week of the original Thursday (Mon Dec 21 for Dec 28, Mon Dec 28 for Jan 4).'],
  ['monthly_dates', '', 'Monthly pickup days after the drive, for donors who chose "Keep going after January". Comma-separated YYYY-MM-DD. Blank until the team picks them.'],
  ['zones', 'Downtown/Beltline, SW, SE, NW, NE', 'Calgary areas in the "Area of the city" menu, comma-separated. Red Deer is one area and has no menu.'],
  ['zones_note', '-', 'Extra text in the FAQ "Which areas do you cover?" answer. "-" hides it.'],
  ['accepted_list', 'That means aluminum cans, plastic and glass bottles, juice boxes and cartons, drink pouches, and milk and milk-alternative containers. We can’t take non-beverage containers, broken glass or anything still full.', 'Extra text in the FAQ "What can I donate?" answer.'],
  ['prep_rules', 'Just empty them out, no liquid left. Lids on are fine, and no sorting needed.', 'Prep text in the "What we take" box.'],
  ['not_accepted', 'No non-beverage containers, broken glass or anything still full.', 'What we can\'t take, in the "What we take" box.'],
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
  if (v.city === 'Red Deer') v.zone = RED_DEER_ZONE;
  else if (zones.length && zones.indexOf(v.zone) === -1) invalid_('Choose the area of the city.');
  if (BAGS.indexOf(v.bags) === -1) invalid_('Choose roughly how many bags.');
  if (SPOTS.indexOf(v.bag_spot) === -1) invalid_('Tell us where the bags will be.');
  if (FREQS.indexOf(v.frequency) === -1) invalid_('Choose every Thursday or just once.');
  v.monthly_after = v.frequency === 'Every Thursday' && b.monthly_after === true;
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
      confirmation_sent_at: '', stopped_at: '', updated_at: stamp,
      monthly_after: v.monthly_after ? 'yes' : 'no', monthly_after_at: v.monthly_after ? stamp : ''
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
  var spot = spotPhrase_(v.bag_spot);
  var day = fmtLong_(first).split(',')[0];
  var moved = movedText_(s);
  var end = isYmd_(s.end_date) ? fmtLong_(s.end_date) : '';
  var repeat = once ? 'Just this once.'
    : 'Then every Thursday after that' + (end ? ' until ' + end : '') + ', unless you skip a week or stop.' +
      (moved ? ' Holiday weeks, we come ' + moved + ' instead.' : '') +
      (v.monthly_after ? ' After that, you’re on our monthly list, and we’ll email you the dates.' : '');

  var text = [
    'Hi ' + firstName + ',',
    '',
    'Thanks for joining the Homegrown Holiday Bottle Drive. Every refund funds mental health supports for independent artists in Alberta.',
    '',
    'Your pickup code: ' + code,
    'First pickup: ' + when,
    repeat,
    '',
    'Bags out by ' + time + ' on ' + day + ', marked "Homegrown", at ' + spot + '. No need to be home.',
    'Empty containers only, no liquid left. Lids on are fine, and no sorting needed.',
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
    '<p style="margin:0 0 12px">' + h(repeat) + '</p>' +
    '<p style="margin:0 0 12px"><strong>Bags out by ' + h(time) + ' on ' + h(day) + ', marked “Homegrown”</strong>, at ' + h(spot) + '. No need to be home.</p>' +
    '<p style="margin:0 0 20px">Empty containers only, no liquid left. Lids on are fine, and no sorting needed.</p>' +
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
  else if (d.monthly_after === 'yes') all = all.concat(monthlyDates_(s).filter(function (t) { return t >= d.first_pickup; }));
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
    monthly_after: d.monthly_after === 'yes',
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
  if (!isYmd_(date)) invalid_('Pick a pickup day.');
  var sched = schedule_(d, s).map(function (p) { return p.date; });
  if (sched.indexOf(date) === -1) invalid_('That day isn’t on your schedule.');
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
  var city = out.city || d.city;
  if (city === 'Red Deer') { if ('zone' in ch || 'city' in ch) out.zone = RED_DEER_ZONE; }
  else if ('zone' in ch || 'city' in ch) {
    out.zone = 'zone' in ch ? clean_(ch.zone, 60) : d.zone;
    if (zones.length && zones.indexOf(out.zone) === -1) invalid_('Choose the area of the city.');
  }
  if ('bags' in ch) { out.bags = clean_(ch.bags, 10); if (BAGS.indexOf(out.bags) === -1) invalid_('Choose roughly how many bags.'); }
  if ('bag_spot' in ch) {
    out.bag_spot = clean_(ch.bag_spot, 40);
    var legacyOk = out.bag_spot === d.bag_spot && LEGACY_SPOTS.indexOf(out.bag_spot) !== -1;
    if (SPOTS.indexOf(out.bag_spot) === -1 && !legacyOk) invalid_('Tell us where the bags will be.');
  }
  if ('frequency' in ch) { out.frequency = clean_(ch.frequency, 40); if (FREQS.indexOf(out.frequency) === -1) invalid_('Choose every Thursday or just once.'); }
  if ('note' in ch) out.note = clean_(ch.note, 500);
  var freq = out.frequency || d.frequency;
  if ('monthly_after' in ch || 'frequency' in ch) {
    var monthly = freq === 'Every Thursday' && ('monthly_after' in ch ? ch.monthly_after === true : d.monthly_after === 'yes');
    if (monthly !== (d.monthly_after === 'yes')) {
      out.monthly_after = monthly ? 'yes' : 'no';
      out.monthly_after_at = isoNow_();
    }
  }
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
    bag_spot: d.bag_spot, note: d.note, frequency: d.frequency, monthly_after: d.monthly_after === 'yes', stopped: !!d.stopped_at,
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
  var dates = allPickupDates_(s);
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
  if (allPickupDates_(s).indexOf(date) === -1) invalid_('That isn’t a pickup day.');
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
    if (!prev && !due) invalid_('That address isn’t on the route for this day.');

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
  if (allPickupDates_(s).indexOf(date) === -1) invalid_('That isn’t a pickup day.');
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
      city: d.city, zone: d.zone, bags: d.bags, bag_spot: d.bag_spot, frequency: d.frequency, monthly_after: d.monthly_after, note: d.note,
      first_pickup: d.first_pickup, skipped_dates: d.skipped_dates, stopped_at: d.stopped_at,
      consent_pickup_emails_at: d.consent_pickup_emails_at, consent_newsletter: d.consent_newsletter,
      consent_newsletter_at: d.consent_newsletter_at, pickups: countBy[d.code] || 0, bags_total: bagsBy[d.code] || 0
    };
  });
  return { ok: true, signups: rows };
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
  var spot = spotPhrase_(d.bag_spot);
  var next = schedule_(d, s).filter(function (p) { return p.date > date && !p.skipped; })[0];
  var monthlyLater = d.monthly_after === 'yes' && d.frequency !== 'Just once' && !d.stopped_at;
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
    else if (monthlyLater) para('That was the last weekly pickup of this year’s drive. You’re on our monthly list, so we’ll email you the dates for monthly pickups.');
    else para('That was the last pickup of this year’s drive. Thanks for being part of it.');
  } else {
    subject = 'We missed your bags on ' + fmtLong_(date).split(',')[0];
    para('Our driver came by on ' + fmtLong_(date) + ' but didn’t find bags at ' + spot + '. No problem.');
    if (next) para((once ? 'We’ve rebooked you for ' : 'We’ll try again on ') + fmtLong_(next) + '. Bags out by ' + time + ', marked “Homegrown”, and the driver will find them.');
    else if (monthlyLater) para('That was the last weekly pickup. You’re on our monthly list, so we’ll email you the dates for monthly pickups.');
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
// moved_dates: "2026-12-24 > 2026-12-28, 2026-12-31 > 2027-01-04"
function movedMap_(s) {
  var out = {};
  String(s.moved_dates || '').split(/[,;\n]+/).forEach(function (pair) {
    var p = pair.split(/\s*(?:->|>|→)\s*/).map(function (x) { return x.trim(); });
    if (p.length === 2 && isYmd_(p[0]) && isYmd_(p[1])) out[p[0]] = p[1];
  });
  return out;
}
// The weekly campaign: Thursdays from campaign_start to end_date, minus skip_dates,
// with holiday weeks moved (moved_dates). Without an end date: 26 weeks.
function pickupThursdays_(s) {
  var start = isYmd_(s.campaign_start) ? s.campaign_start : '2026-12-10';
  while (weekday_(start) !== 4) start = addDays_(start, 1);
  var end = isYmd_(s.end_date) ? s.end_date : addDays_(start, 7 * 26);
  var skips = splitDates_(s.skip_dates), moved = movedMap_(s), out = [];
  for (var d = start; d <= end; d = addDays_(d, 7)) {
    if (skips.indexOf(d) !== -1) continue;
    out.push(moved[d] || d);
  }
  return out.sort();
}
// Monthly pickups after the campaign, only for donors with monthly_after = yes.
function monthlyDates_(s) {
  var last = pickupThursdays_(s).slice(-1)[0] || '';
  return splitDates_(s.monthly_dates).filter(function (d) { return d > last; }).sort();
}
// Every day the team might run a route: the campaign plus the monthly dates.
function allPickupDates_(s) {
  return pickupThursdays_(s).concat(monthlyDates_(s));
}
// Sign-up cutoff for a pickup day. Normal weeks: cutoff_day + cutoff_time before the
// Thursday. A moved holiday pickup uses holiday_cutoff_day in the week of the ORIGINAL
// Thursday (Mon Dec 21 for Dec 24 moved to Mon Dec 28).
// No cutoff set: sign-ups close at the end of the day before (stand-in, not a confirmed rule).
function cutoffFor_(date, s) {
  var moved = movedMap_(s), orig = date;
  Object.keys(moved).forEach(function (k) { if (moved[k] === date) orig = k; });
  var holiday = orig !== date && parseDay_(s.holiday_cutoff_day) !== -1;
  var day = holiday ? parseDay_(s.holiday_cutoff_day) : parseDay_(s.cutoff_day);
  var time = parseTime_(s.cutoff_time) || '23:59';
  if (day === -1) return { ymd: addDays_(date, -1), hm: '23:59' };
  return { ymd: addDays_(orig, -((weekday_(orig) - day + 7) % 7)), hm: time };
}
// "Monday, December 28 and Monday, January 4"
function movedText_(s) {
  var moved = movedMap_(s);
  var list = Object.keys(moved).sort().map(function (k) { return fmtLong_(moved[k]); });
  if (list.length < 2) return list.join('');
  return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
}
function spotPhrase_(spot) {
  spot = String(spot || '');
  if (!spot || spot === 'Other') return 'the spot you described';
  if (/^in front of the garage$/i.test(spot)) return 'the front of your garage';
  return 'your ' + spot.toLowerCase();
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
  // Fill in confirmed values where a row is still blank (never overwrites an edit),
  // and swap the first version's placeholder zone list for the confirmed one.
  var OLD_DEFAULTS = { zones: 'South, North, East, West, Downtown' };
  var rows = st.getRange(2, 1, st.getLastRow() - 1, 3).getValues();
  rows.forEach(function (row, i) {
    var seed = SETTINGS_SEED.filter(function (r) { return r[0] === String(row[0]).trim(); })[0];
    if (!seed || seed[1] === '') return;
    var cur = cellText_(row[1]);
    if (cur === '' || cur === OLD_DEFAULTS[seed[0]]) {
      st.getRange(i + 2, 2).setValue(seed[1]);
      st.getRange(i + 2, 3).setValue(seed[2]);
    }
  });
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
  sendConfirmation_({ name: 'Test Donor', email: me, address: '123 Example St', city: 'Calgary', zone: 'SW', bags: '3–5', bag_spot: 'Front door', frequency: 'Every Thursday', monthly_after: true },
    'HG-TEST', firstPickup_(s, nowAB_()) || '2026-12-10', s);
  SpreadsheetApp.getUi().alert('Test email sent to ' + me + '.');
}

function sendTestResultEmails() {
  var me = Session.getActiveUser().getEmail();
  var s = settings_(), dates = pickupThursdays_(s);
  var d = { code: 'HG-TEST', name: 'Test Donor', email: me, bag_spot: 'Front door', frequency: 'Every Thursday', first_pickup: dates[0], skipped_dates: '', stopped_at: '', monthly_after: 'no' };
  sendPickupResult_(d, dates[0], 'collected', 4, s);
  sendPickupResult_(d, dates[0], 'bags_not_out', '', s);
  SpreadsheetApp.getUi().alert('Test thank-you and rebook emails sent to ' + me + '.');
}

// After the campaign: blanks names, emails, addresses and notes in Signups.
// Keeps code, city, zone, bags and dates for totals. Newsletter opt-ins (their own tab) are kept.
// Donors still on monthly pickups (monthly_after = yes, not stopped) are kept until they stop;
// run this again later to clear them.
function purgePersonalData() {
  var ui = SpreadsheetApp.getUi();
  var ok = ui.alert('Delete personal data?', 'This blanks every name, email, address and driver note in the Signups tab, except donors still on monthly pickups. It can\'t be undone. Newsletter opt-ins are kept.', ui.ButtonSet.YES_NO);
  if (ok !== ui.Button.YES) return;
  var sh = sheet_(TAB.signups, SIGNUP_COLS), n = sh.getLastRow() - 1;
  if (n < 1) return;
  var rows = sh.getRange(2, 1, n, SIGNUP_COLS.length).getValues(), cleared = 0, kept = 0;
  rows.forEach(function (r, i) {
    var monthly = String(r[col_('monthly_after') - 1]) === 'yes' && !r[col_('stopped_at') - 1];
    if (monthly) { kept++; return; }
    ['name', 'email', 'address', 'note'].forEach(function (c) { sh.getRange(i + 2, col_(c)).clearContent(); });
    cleared++;
  });
  ui.alert('Done. Personal data removed from ' + cleared + ' sign-ups.' + (kept ? ' Kept ' + kept + ' donors who are still on monthly pickups.' : ''));
}
