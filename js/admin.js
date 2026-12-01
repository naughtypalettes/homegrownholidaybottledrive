/* Homegrown Holiday Bottle Drive: admin page (admin.html)
   Username + password are checked by Apps Script (apps-script/Code.gs, "Admin").
   Nothing secret lives in this file: the login is set from the Sheet menu,
   Bottle drive > Set admin login. */
(function () {
  'use strict';
  var HG = window.HG, $ = HG.$, $$ = HG.$$, esc = HG.esc;
  var SESSION_KEY = 'hg-admin';
  var TABS = ['overview', 'content', 'signups', 'team'];

  // How the Settings tab is grouped on the Site content tab. Keys not listed land in "Other".
  var GROUPS = [
    ['Fundraising', 'Shown in the hero card and progress bar.', ['goal', 'raised', 'households', 'businesses']],
    ['Dates and times', 'Pickup Thursdays, the bags-out time and the weekly sign-up cutoff.', ['campaign_start', 'end_date', 'skip_dates', 'bags_out_time', 'cutoff_day', 'cutoff_time']],
    ['Areas and what we take', '', ['zones', 'zones_note', 'accepted_list', 'prep_rules']],
    ['Contact and partners', '', ['contact_email', 'site_url', 'partner_link', 'partners']],
    ['Why it matters', '', ['research_1', 'research_2', 'stat_1', 'stat_1_label', 'stat_2', 'stat_2_label', 'stat_3', 'stat_3_label']],
    ['Where the money goes', 'The four buckets and their share of the bar.', ['bucket_1', 'bucket_1_pct', 'bucket_2', 'bucket_2_pct', 'bucket_3', 'bucket_3_pct', 'bucket_4', 'bucket_4_pct']]
  ];
  var LABELS = {
    goal: 'Goal ($)', raised: 'Raised so far ($)', households: 'Households signed up', businesses: 'Businesses signed up',
    campaign_start: 'First pickup Thursday', end_date: 'Last pickup Thursday', skip_dates: 'Thursdays with no pickup',
    bags_out_time: 'Bags-out time', cutoff_day: 'Sign-up cutoff day', cutoff_time: 'Sign-up cutoff time',
    zones: 'Areas (menu options)', zones_note: 'Areas: extra FAQ text', accepted_list: 'What we take: FAQ text', prep_rules: 'Prep rules',
    contact_email: 'Bottle drive email', site_url: 'Bottle drive page address', partner_link: '“Partner with us” link', partners: 'Partner venues',
    research_1: 'Research paragraph 1', research_2: 'Research paragraph 2'
  };
  var LONG = /^(research_\d|partners|accepted_list|prep_rules|zones_note|stat_\d_label)$/;

  var sess = null, settings = null, signups = null, team = null, overview = null, fieldErrors = {};

  function session(set) {
    try {
      if (set === null) sessionStorage.removeItem(SESSION_KEY);
      else if (set) sessionStorage.setItem(SESSION_KEY, JSON.stringify(set));
      else return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    } catch (e) { return null; }
  }

  /* ---------- preview data (no Apps Script URL) ---------- */
  var P = null;
  function previewData() {
    if (P) return P;
    var s = HG.settings;
    var rows = [];
    GROUPS.forEach(function (g) { g[2].forEach(function (k) { rows.push({ key: k, value: s[k] || '', note: '' }); }); });
    var people = [
      ['HG-7KQ4', 'Sam Rivera', '412 Elbow Dr SW', 'Calgary', 'South', '3–5', 'Every Thursday', 'collected', 2, 7],
      ['HG-M3XR', 'Priya N.', '88 Mahogany Blvd SE', 'Calgary', 'South', '6–10', 'Every Thursday', 'confirmed', 0, 0],
      ['HG-TQ9P', 'Jordan Lee', '1500 7 St SW, unit 4', 'Calgary', 'Downtown', '1–2', 'Just once', 'counted', 1, 2],
      ['HG-ZP2K', 'Morgan Diaz', '310 Edgemont Blvd NW', 'Calgary', 'North', '3–5', 'Every Thursday', 'bags_not_out', 0, 0],
      ['HG-HB5S', 'Taylor Brooks', '4902 Ross St', 'Red Deer', 'Downtown', '1–2', 'Just once', 'registered', 0, 0]
    ];
    P = {
      settings: rows,
      signups: people.map(function (r) {
        return { code: r[0], name: r[1], email: r[1].split(' ')[0].toLowerCase() + '@example.com', address: r[2], city: r[3], zone: r[4], bags: r[5],
          bag_spot: 'Front step', frequency: r[6], note: '', status: r[7], first_pickup: '2026-12-10', stopped_at: '',
          consent_pickup_emails_at: '2026-12-02T10:00:00-07:00', consent_newsletter: r[0] === 'HG-7KQ4' ? 'yes' : 'no', consent_newsletter_at: '',
          pickups: r[8], bags_total: r[9], created_at: '2026-12-02T10:00:00-07:00', skipped_dates: '' };
      }),
      team: [{ email: 'you@example.com', name: 'Me', role: 'team', active: 'yes' }, { email: 'driver@example.com', name: 'Sample Driver', role: 'driver', active: 'yes' }]
    };
    return P;
  }
  function previewOverview() {
    var d = previewData(), s = HG.settings, now = HG.nowAB(), dates = HG.pickupThursdays(s);
    var act = d.signups.filter(function (x) { return !x.stopped_at; });
    var tally = function (k) { var o = {}; act.forEach(function (x) { o[x[k]] = (o[x[k]] || 0) + 1; }); return o; };
    return { ok: true, today: now.ymd, next_pickup: dates.filter(function (t) { return t >= now.ymd; })[0] || '', first_pickup_for_new: HG.firstPickup(s) || '',
      goal: s.goal, raised: s.raised, households: s.households, businesses: s.businesses,
      signups: { total: d.signups.length, active: act.length, stopped: d.signups.length - act.length,
        weekly: act.filter(function (x) { return x.frequency === 'Every Thursday'; }).length, once: act.filter(function (x) { return x.frequency === 'Just once'; }).length,
        newsletter: 1, email_not_sent: 1, by_city: tally('city'), by_zone: tally('zone') },
      pickups: { collected: 3, bags: 9, not_out: 1 },
      weeks: dates.slice(0, 3).map(function (t, i) { return { date: t, due: 4 - i, skipped: i ? 0 : 1, collected: i ? 0 : 2, counted: i ? 0 : 1, not_out: i ? 0 : 1, bags: i ? 0 : 9 }; }),
      team: d.team.length };
  }
  function preview(action, p) {
    var d = previewData();
    var copy = function (o) { return JSON.parse(JSON.stringify(o)); };
    if (action === 'admin_login') return Promise.resolve({ ok: true, token: 'preview', name: p.username || 'admin' });
    if (action === 'admin_overview') return Promise.resolve(previewOverview());
    if (action === 'admin_settings') return Promise.resolve({ ok: true, settings: copy(d.settings) });
    if (action === 'admin_settings_save') {
      var saved = [];
      d.settings.forEach(function (r) { if (r.key in p.values && r.value !== p.values[r.key]) { r.value = p.values[r.key]; saved.push(r.key); } });
      return Promise.resolve({ ok: true, saved: saved, settings: copy(d.settings) });
    }
    if (action === 'admin_signups') return Promise.resolve({ ok: true, signups: copy(d.signups) });
    if (action === 'admin_signup_stop') {
      d.signups.forEach(function (x) { if (x.code === p.code) x.stopped_at = p.stop ? '2026-12-01T12:00:00-07:00' : ''; });
      return Promise.resolve({ ok: true, signups: copy(d.signups) });
    }
    if (action === 'admin_team') return Promise.resolve({ ok: true, team: copy(d.team) });
    if (action === 'admin_team_save') {
      var m = d.team.filter(function (x) { return x.email === p.email; })[0];
      if (m) { m.role = p.role; m.active = p.active; if (p.name) m.name = p.name; }
      else d.team.push({ email: p.email, name: p.name, role: p.role, active: 'yes' });
      return Promise.resolve({ ok: true, team: copy(d.team) });
    }
    return Promise.resolve({ ok: true });
  }

  function call(action, payload) {
    payload = Object.assign({ token: sess && sess.token }, payload || {});
    var p = HG.preview ? preview(action, payload) : HG.api(action, payload);
    return p.catch(function (err) {
      if (err && err.code === 'auth' && action !== 'admin_login') signOut('Your admin session ended. Sign in again to keep going.');
      throw err;
    });
  }
  function problem(err, fallback) {
    if (err && err.code === 'bad_request' && /Unknown action/.test(err.message)) {
      return 'The Google Sheet’s script is an older version without the admin section. Paste in the new Code.gs and deploy a new version (see README).';
    }
    return err && (err.code === 'validation' || err.code === 'forbidden') ? err.message : fallback;
  }

  /* ---------- sign in ---------- */
  function loginAlert(html) {
    var a = $('#ad-login-alert');
    if (!html) { a.hidden = true; return; }
    a.innerHTML = html; a.hidden = false; a.focus();
  }
  function busy(btn, on, text) {
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = text; btn.disabled = true; }
    else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
  }

  function onLogin(e) {
    e.preventDefault();
    loginAlert('');
    var u = $('#ad-user'), p = $('#ad-pass');
    var uOk = u.value.trim().length > 0, pOk = p.value.length > 0;
    $('#ad-user-err').textContent = uOk ? '' : 'Enter your username.';
    $('#ad-pass-err').textContent = pOk ? '' : 'Enter your password.';
    u.toggleAttribute('aria-invalid', !uOk);
    p.toggleAttribute('aria-invalid', !pOk);
    if (!uOk) return u.focus();
    if (!pOk) return p.focus();
    var btn = e.target.querySelector('button[type="submit"]');
    busy(btn, true, 'Checking…');
    call('admin_login', { username: u.value.trim(), password: p.value }).then(function (res) {
      busy(btn, false);
      p.value = '';
      sess = { token: res.token, name: res.name };
      session(sess);
      enter(true);
    }).catch(function (err) {
      busy(btn, false);
      p.value = '';
      var code = err && err.code;
      loginAlert(code === 'auth' ? '<strong>That didn’t work.</strong>Check the username and password and try again.'
        : code === 'locked' || code === 'not_setup' ? '<strong>Can’t sign in yet.</strong>' + esc(err.message)
        : '<strong>We couldn’t sign you in.</strong>' + esc(problem(err, 'Check your connection and try again.')));
      p.focus();
    });
  }

  function signOut(msg) {
    if (sess && sess.token && !HG.preview && !msg) HG.api('admin_logout', { token: sess.token }).catch(function () {});
    sess = null; settings = null; signups = null; team = null; overview = null;
    session(null);
    $('#ad-app').hidden = true; $('#ad-who').hidden = true;
    $('#ad-login').hidden = false;
    $('#ad-settings').innerHTML = ''; $('#ad-s-rows').innerHTML = ''; $('#ad-savebar').hidden = true;
    if (msg) loginAlert('<strong>Signed out.</strong>' + esc(msg));
    else $('#ad-user').focus();
  }

  /* ---------- app shell ---------- */
  function enter(focus) {
    $('#ad-login').hidden = true;
    $('#ad-app').hidden = false;
    $('#ad-who').hidden = false;
    $('#ad-name').textContent = sess.name + ' · admin';
    $('#ad-preview').hidden = !HG.preview;
    selectTab('overview', focus);
  }

  function selectTab(name, focusPanel) {
    TABS.forEach(function (n) {
      var on = n === name;
      $('#tab-' + n).setAttribute('aria-selected', on ? 'true' : 'false');
      $('#tab-' + n).tabIndex = on ? 0 : -1;
      $('#ad-' + n).hidden = !on;
    });
    if (name === 'overview') loadOverview();
    if (name === 'content' && !settings) loadSettings();
    if (name === 'signups' && !signups) loadSignups();
    if (name === 'team' && !team) loadTeam();
    if (focusPanel) $('#ad-' + name + '-title').focus();
  }

  /* ---------- overview ---------- */
  function loadOverview() {
    if (!overview) $('#ad-ov-body').innerHTML = '<p style="margin: 0; font-size: 18px">Loading…</p>';
    return call('admin_overview').then(function (res) { overview = res; renderOverview(); }).catch(function (err) {
      if (err && err.code === 'auth') return;
      $('#ad-ov-body').innerHTML = '<div class="hg-alert" style="max-width: 760px"><strong>We couldn’t load the overview.</strong>' + esc(problem(err, 'Check your connection and press Refresh.')) + '</div>';
    });
  }

  function num(v) { var n = Number(String(v || '').replace(/[^0-9.]/g, '')); return isFinite(n) ? n : 0; }
  function stat(n, label) { return '<span><strong>' + esc(n) + '</strong>' + esc(label) + '</span>'; }
  function tallyList(obj) {
    var keys = Object.keys(obj || {}).sort(function (a, b) { return obj[b] - obj[a]; });
    return keys.length ? keys.map(function (k) { return '<li><span>' + esc(k) + '</span><strong>' + obj[k] + '</strong></li>'; }).join('') : '<li><span>No one yet</span></li>';
  }

  function renderOverview() {
    var o = overview, s = o.signups, goal = num(o.goal), raised = num(o.raised);
    var pct = goal ? Math.min(100, Math.round(raised / goal * 100)) : 0;
    var cells = '';
    for (var i = 0; i < 20; i++) cells += '<span class="' + (i < Math.round(pct / 5) ? 'is-on' : '') + '"></span>';
    var weeks = o.weeks.map(function (w) {
      var past = w.date < o.today;
      return '<tr><td class="hg-mono">' + esc(HG.fmtShort(w.date)) + (w.date === o.today ? ' (today)' : '') + '</td><td>' + w.due + (w.skipped ? '<br><span class="hg-hint">' + w.skipped + ' skipped</span>' : '') + '</td>' +
        '<td>' + (past || w.collected ? w.collected + (w.counted ? '<br><span class="hg-hint">' + w.counted + ' counted</span>' : '') : '—') + '</td><td>' + (past || w.not_out ? w.not_out : '—') + '</td><td>' + (past || w.bags ? w.bags : '—') + '</td></tr>';
    }).join('');

    $('#ad-ov-body').innerHTML =
      '<div class="ad-grid">' +
      '<div class="hg-card hg-card--white"><h2 class="hg-panel-title">Fundraising</h2>' +
        '<p class="ad-big">' + (o.raised ? esc(HG.money(o.raised)) : '<span class="hg-hint">[$ RAISED]</span>') + ' <span class="hg-hint">of ' + esc(o.goal ? HG.money(o.goal) : '[GOAL]') + '</span></p>' +
        '<div class="ad-bar" role="img" aria-label="' + pct + '% of the goal">' + cells + '</div>' +
        '<form id="ad-raised-form" class="ad-inline" novalidate><div class="hg-field"><label for="ad-raised">Update raised so far ($)</label><input class="hg-input" id="ad-raised" inputmode="decimal" value="' + esc(o.raised || '') + '" aria-describedby="ad-raised-err"><span class="hg-error" id="ad-raised-err"></span></div><button type="submit" class="hg-button hg-button--small">Save</button></form>' +
        '<p class="hg-hint" style="margin: 14px 0 0">Households shown on the page: ' + esc(o.households || '[N]') + ' · Businesses: ' + esc(o.businesses || '[N]') + '. Edit these on <button type="button" class="hg-linkbtn" data-goto="content" style="min-height: 0">Site content</button>.</p>' +
      '</div>' +
      '<div class="hg-card hg-card--white"><h2 class="hg-panel-title">Pickups</h2>' +
        '<dl class="hg-dl"><dt>Next pickup</dt><dd>' + esc(o.next_pickup ? HG.fmtLong(o.next_pickup) : 'None scheduled') + '</dd>' +
        '<dt>New sign-ups start</dt><dd>' + esc(o.first_pickup_for_new ? HG.fmtLong(o.first_pickup_for_new) : 'Sign-ups closed') + '</dd>' +
        '<dt>Stops collected</dt><dd>' + o.pickups.collected + '</dd><dt>Bags collected</dt><dd>' + o.pickups.bags + '</dd><dt>Bags not out</dt><dd>' + o.pickups.not_out + '</dd>' +
        '<dt>Team members</dt><dd>' + o.team + ' with access</dd></dl>' +
        '<p style="margin: 16px 0 0"><a href="team.html" style="font-weight: 700; display: inline-flex; align-items: center; min-height: 44px">Open the route on the pickup team page</a></p>' +
      '</div></div>' +
      '<h2 class="hg-panel-title" style="margin-top: 48px">Sign-ups</h2>' +
      '<div class="hg-stats">' + stat(s.total, 'sign-ups') + stat(s.active, 'on pickups') + stat(s.weekly, 'every Thursday') + stat(s.once, 'just once') + stat(s.stopped, 'stopped') + stat(s.newsletter, 'newsletter opt-ins') + '</div>' +
      (s.email_not_sent ? '<div class="hg-alert" style="max-width: 760px; margin: 0 0 24px"><strong>' + s.email_not_sent + ' confirmation ' + (s.email_not_sent === 1 ? 'email hasn’t' : 'emails haven’t') + ' gone out.</strong>Usually the daily Gmail limit. Those donors show as <em>registered</em> on the Sign-ups tab: send them their code by hand.</div>' : '') +
      '<div class="ad-grid">' +
        '<div class="hg-card hg-card--white"><h3 class="hg-panel-title" style="font-size: 18px">By city (on pickups)</h3><ul class="ad-tally">' + tallyList(s.by_city) + '</ul></div>' +
        '<div class="hg-card hg-card--white"><h3 class="hg-panel-title" style="font-size: 18px">By area (on pickups)</h3><ul class="ad-tally">' + tallyList(s.by_zone) + '</ul></div>' +
      '</div>' +
      '<h2 class="hg-panel-title" style="margin-top: 48px">Thursday by Thursday</h2>' +
      (weeks ? '<div class="hg-tablewrap" tabindex="0" role="region" aria-label="Thursday by Thursday"><table class="hg-table" style="min-width: 560px"><thead><tr><th scope="col">Thursday</th><th scope="col">Stops due</th><th scope="col">Collected</th><th scope="col">Not out</th><th scope="col">Bags</th></tr></thead><tbody>' + weeks + '</tbody></table></div>'
        : '<p style="margin: 0">No pickup Thursdays yet.</p>');
  }

  function saveRaised(e) {
    e.preventDefault();
    var el = $('#ad-raised'), v = el.value.trim();
    var ok = v === '' || /^\$?\s*[\d,]+(\.\d+)?$/.test(v);
    $('#ad-raised-err').textContent = ok ? '' : 'Use a number, like 1250.';
    el.toggleAttribute('aria-invalid', !ok);
    if (!ok) return el.focus();
    v = v.replace(/[$,\s]/g, '');
    var btn = e.target.querySelector('button');
    busy(btn, true, 'Saving…');
    call('admin_settings_save', { values: { raised: v } }).then(function (res) {
      busy(btn, false);
      settings = res.settings;
      renderSettings(true);
      overview.raised = v;
      renderOverview();
      HG.toast('Raised updated to ' + (v ? HG.money(v) : '[$ RAISED]') + '. The page shows it within a minute.');
      $('#ad-raised').focus();
    }).catch(function (err) {
      busy(btn, false);
      if (err && err.code !== 'auth') HG.toast(problem(err, 'That didn’t save. Try again.'));
    });
  }

  /* ---------- site content ---------- */
  function loadSettings() {
    $('#ad-settings').innerHTML = '<p style="margin: 0; font-size: 18px">Loading…</p>';
    return call('admin_settings').then(function (res) { settings = res.settings; fieldErrors = {}; renderSettings(); }).catch(function (err) {
      if (err && err.code === 'auth') return;
      $('#ad-settings').innerHTML = '<div class="hg-alert" style="max-width: 760px"><strong>We couldn’t load the settings.</strong>' + esc(problem(err, 'Check your connection and try again.')) + '</div>';
    });
  }

  function label(k) {
    if (LABELS[k]) return LABELS[k];
    var m;
    if ((m = k.match(/^stat_(\d)$/))) return 'Stat card ' + m[1] + ': number';
    if ((m = k.match(/^stat_(\d)_label$/))) return 'Stat card ' + m[1] + ': label · source';
    if ((m = k.match(/^bucket_(\d)$/))) return 'Bucket ' + m[1] + ': name';
    if ((m = k.match(/^bucket_(\d)_pct$/))) return 'Bucket ' + m[1] + ': %';
    return k.replace(/_/g, ' ');
  }

  function fieldHtml(r) {
    var id = 'set-' + r.key, err = fieldErrors[r.key] || '';
    var long = LONG.test(r.key);
    var input = long
      ? '<textarea class="hg-input" id="' + id + '" name="' + esc(r.key) + '" rows="' + (/^research/.test(r.key) || r.key === 'partners' ? 5 : 3) + '" aria-describedby="' + id + '-hint ' + id + '-err"' + (err ? ' aria-invalid="true"' : '') + '>' + esc(r.value) + '</textarea>'
      : '<input class="hg-input" id="' + id + '" name="' + esc(r.key) + '" type="text" value="' + esc(r.value) + '" aria-describedby="' + id + '-hint ' + id + '-err"' + (err ? ' aria-invalid="true"' : '') + '>';
    var state = r.value === '' ? '<span class="hg-tag hg-tag--warn">Placeholder</span>' : r.value === '-' ? '<span class="hg-tag">Hidden</span>' : '';
    return '<div class="hg-field' + (long ? ' ad-wide' : '') + '"><label for="' + id + '">' + esc(label(r.key)) + ' ' + state + '</label>' + input +
      '<span class="hg-hint" id="' + id + '-hint">' + esc(r.note || r.key) + '</span><span class="hg-error" id="' + id + '-err">' + esc(err) + '</span></div>';
  }

  // keepEdits: carry over unsaved edits in other fields (e.g. after saving "raised" from the overview).
  function renderSettings(keepEdits) {
    var edits = keepEdits && $('#set-goal') ? dirtyValues() : {};
    var byKey = {}, used = {};
    settings.forEach(function (r) { byKey[r.key] = r; });
    var html = GROUPS.map(function (g) {
      var rows = g[2].filter(function (k) { return byKey[k]; }).map(function (k) { used[k] = true; return byKey[k]; });
      if (!rows.length) return '';
      return '<fieldset class="ad-group"><legend class="hg-panel-title">' + esc(g[0]) + '</legend>' + (g[1] ? '<p class="hg-hint" style="margin: -8px 0 18px">' + esc(g[1]) + '</p>' : '') +
        '<div class="ad-fields">' + rows.map(fieldHtml).join('') + '</div></fieldset>';
    }).join('');
    var other = settings.filter(function (r) { return !used[r.key]; });
    if (other.length) html += '<fieldset class="ad-group"><legend class="hg-panel-title">Other</legend><div class="ad-fields">' + other.map(fieldHtml).join('') + '</div></fieldset>';
    $('#ad-settings').innerHTML = html;
    Object.keys(edits).forEach(function (k) { var el = document.getElementById('set-' + k); if (el && k !== 'raised') el.value = edits[k]; });
    markDirty();
  }

  function dirtyValues() {
    var out = {};
    (settings || []).forEach(function (r) {
      var el = document.getElementById('set-' + r.key);
      if (el && el.value.trim() !== r.value) out[r.key] = el.value.trim();
    });
    return out;
  }
  function markDirty() {
    var n = Object.keys(dirtyValues()).length;
    $('#ad-savebar').hidden = !n;
    $('#ad-dirty').textContent = n ? n + (n === 1 ? ' unsaved change' : ' unsaved changes') : '';
  }

  function saveSettings(e) {
    e.preventDefault();
    var values = dirtyValues();
    if (!Object.keys(values).length) return;
    var btn = e.target.querySelector('button[type="submit"]'), alert = $('#ad-settings-alert');
    alert.hidden = true;
    busy(btn, true, 'Saving…');
    call('admin_settings_save', { values: values }).then(function (res) {
      busy(btn, false);
      settings = res.settings; fieldErrors = {}; overview = null;
      renderSettings();
      HG.toast(res.saved.length ? 'Saved ' + res.saved.length + (res.saved.length === 1 ? ' change' : ' changes') + '. The site updates within a minute.' : 'Nothing changed.');
      $('#ad-content-title').focus();
    }).catch(function (err) {
      busy(btn, false);
      if (err && err.code === 'auth') return;
      var fields = err && err.data && err.data.fields;
      if (fields) {
        fieldErrors = fields;
        renderSettings(true);
        var first = document.getElementById('set-' + Object.keys(fields)[0]);
        if (first) first.focus();
        HG.toast('Some values need fixing. Nothing was saved.');
        return;
      }
      alert.innerHTML = '<strong>That didn’t save.</strong>' + esc(problem(err, 'Check your connection and try again.'));
      alert.hidden = false; alert.focus();
    });
  }

  /* ---------- sign-ups ---------- */
  function loadSignups() {
    $('#ad-s-rows').innerHTML = '<tr><td colspan="10">Loading…</td></tr>';
    return call('admin_signups').then(function (res) { signups = res.signups; fillZones(); renderSignups(); }).catch(function (err) {
      if (err && err.code === 'auth') return;
      $('#ad-s-rows').innerHTML = '<tr><td colspan="10">We couldn’t load sign-ups. ' + esc(problem(err, 'Check your connection and try again.')) + '</td></tr>';
    });
  }
  function fillZones() {
    var sel = $('#s-zone'), cur = sel.value;
    var zones = String(HG.settings.zones || '').split(/\s*[,\n]\s*/).filter(Boolean);
    (signups || []).forEach(function (s) { if (s.zone && zones.indexOf(s.zone) === -1) zones.push(s.zone); });
    sel.innerHTML = '<option value="">All areas</option>' + zones.map(function (z) { return '<option' + (z === cur ? ' selected' : '') + '>' + esc(z) + '</option>'; }).join('');
  }
  function visibleSignups() {
    var q = $('#s-q').value.trim().toLowerCase(), city = $('#s-city').value, zone = $('#s-zone').value, st = $('#s-status').value;
    return (signups || []).filter(function (s) {
      if (city && s.city !== city) return false;
      if (zone && s.zone !== zone) return false;
      if (st === 'active' && s.stopped_at) return false;
      if (st === 'stopped' && !s.stopped_at) return false;
      if (st && st !== 'active' && st !== 'stopped' && s.status !== st) return false;
      if (q && [s.code, s.name, s.address, s.email].join(' ').toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }
  function day(iso) { return iso ? HG.fmtMonthDay(String(iso).slice(0, 10)) : ''; }
  function renderSignups() {
    var rows = visibleSignups(), all = signups || [];
    var active = all.filter(function (s) { return !s.stopped_at; }).length;
    var bags = all.reduce(function (n, s) { return n + (+s.bags_total || 0); }, 0);
    $('#ad-s-stats').innerHTML = stat(all.length, 'sign-ups') + stat(active, 'on pickups') + stat(bags, 'bags collected') +
      (rows.length !== all.length ? stat(rows.length, 'shown') : '');
    $('#ad-s-rows').innerHTML = rows.length ? rows.map(function (s) {
      return '<tr' + (s.stopped_at ? ' class="is-stopped"' : '') + '><td class="hg-mono">' + esc(s.code) + '</td><td>' + esc(s.name) + '<br><span class="hg-hint">' + esc(s.email) + '</span></td>' +
        '<td>' + esc(s.address) + (s.note ? '<br><span class="hg-hint">' + esc(s.note) + '</span>' : '') + '</td><td>' + esc(s.city) + ' · ' + esc(s.zone) + '</td>' +
        '<td>' + esc(s.bags) + '<br><span class="hg-hint">' + esc(s.bag_spot) + '</span></td><td>' + esc(s.frequency) + '<br><span class="hg-hint">from ' + esc(s.first_pickup ? HG.fmtMonthDay(s.first_pickup) : '—') + '</span></td>' +
        '<td><span class="hg-hint">Pickups ' + esc(day(s.consent_pickup_emails_at) || '—') + '<br>Newsletter ' + esc(s.consent_newsletter === 'yes' ? day(s.consent_newsletter_at) || 'yes' : 'no') + '</span></td>' +
        '<td>' + esc(s.stopped_at ? 'stopped ' + day(s.stopped_at) : s.status) + '</td><td>' + esc(s.pickups ? s.bags_total + ' bags · ' + s.pickups + '×' : '—') + '</td>' +
        '<td><button type="button" class="hg-linkbtn" data-stop="' + esc(s.code) + '" data-on="' + (s.stopped_at ? '0' : '1') + '" style="white-space: nowrap">' + (s.stopped_at ? 'Resume' : 'Stop') + '<span class="hg-sr"> pickups for ' + esc(s.code) + '</span></button></td></tr>';
    }).join('') : '<tr><td colspan="10">' + (all.length ? 'No sign-ups match these filters.' : 'No sign-ups yet.') + '</td></tr>';
  }
  function toggleStop(btn) {
    var code = btn.getAttribute('data-stop'), stop = btn.getAttribute('data-on') === '1';
    if (stop && !window.confirm('Stop all future pickups for ' + code + '? No email is sent. You can resume later.')) return;
    btn.disabled = true;
    call('admin_signup_stop', { code: code, stop: stop }).then(function (res) {
      signups = res.signups; overview = null;
      renderSignups();
      HG.toast((stop ? 'Stopped pickups for ' : 'Resumed pickups for ') + code + '.');
      var again = document.querySelector('[data-stop="' + code + '"]');
      if (again) again.focus();
    }).catch(function (err) {
      btn.disabled = false;
      if (err && err.code !== 'auth') HG.toast(problem(err, 'That didn’t save. Try again.'));
    });
  }

  /* ---------- team ---------- */
  function loadTeam() {
    $('#ad-t-rows').innerHTML = '<tr><td colspan="5">Loading…</td></tr>';
    return call('admin_team').then(function (res) { team = res.team; renderTeam(); }).catch(function (err) {
      if (err && err.code === 'auth') return;
      $('#ad-t-rows').innerHTML = '<tr><td colspan="5">We couldn’t load the team. ' + esc(problem(err, 'Check your connection and try again.')) + '</td></tr>';
    });
  }
  function renderTeam() {
    $('#ad-t-rows').innerHTML = team.length ? team.map(function (m, i) {
      return '<tr' + (m.active === 'no' ? ' class="is-stopped"' : '') + ' data-member="' + esc(m.email) + '"><td>' + esc(m.name || '—') + '</td><td style="overflow-wrap: anywhere">' + esc(m.email) + '</td>' +
        '<td><label class="hg-sr" for="tr-' + i + '">Role for ' + esc(m.email) + '</label><select class="hg-input ad-cell" id="tr-' + i + '" data-field="role"><option value="driver"' + (m.role === 'driver' ? ' selected' : '') + '>Driver</option><option value="team"' + (m.role === 'team' ? ' selected' : '') + '>Team</option></select></td>' +
        '<td><label class="hg-sr" for="ta-' + i + '">Access for ' + esc(m.email) + '</label><select class="hg-input ad-cell" id="ta-' + i + '" data-field="active"><option value="yes"' + (m.active !== 'no' ? ' selected' : '') + '>Has access</option><option value="no"' + (m.active === 'no' ? ' selected' : '') + '>No access</option></select></td>' +
        '<td><button type="button" class="hg-button hg-button--ghost hg-button--small" data-save-member>Save<span class="hg-sr"> ' + esc(m.email) + '</span></button></td></tr>';
    }).join('') : '<tr><td colspan="5">No one on the team yet.</td></tr>';
  }
  function saveMember(btn) {
    var tr = btn.closest('tr'), email = tr.getAttribute('data-member');
    var m = team.filter(function (x) { return x.email === email; })[0];
    btn.disabled = true;
    call('admin_team_save', { email: email, name: m.name, role: tr.querySelector('[data-field="role"]').value, active: tr.querySelector('[data-field="active"]').value }).then(function (res) {
      team = res.team; overview = null;
      renderTeam();
      HG.toast('Saved ' + email + '.');
      var again = document.querySelector('tr[data-member="' + CSS.escape(email) + '"] [data-save-member]');
      if (again) again.focus();
    }).catch(function (err) {
      btn.disabled = false;
      if (err && err.code !== 'auth') HG.toast(problem(err, 'That didn’t save. Try again.'));
    });
  }
  function addMember(e) {
    e.preventDefault();
    var n = $('#t-name'), em = $('#t-email');
    var nOk = n.value.trim().length > 0, eOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em.value.trim());
    var exists = eOk && (team || []).some(function (x) { return x.email === em.value.trim().toLowerCase(); });
    $('#t-name-err').textContent = nOk ? '' : 'Enter their name.';
    $('#t-email-err').textContent = !eOk ? 'Enter a valid email address.' : exists ? 'They’re already on the team. Change their role in the table above.' : '';
    n.toggleAttribute('aria-invalid', !nOk);
    em.toggleAttribute('aria-invalid', !eOk || exists);
    if (!nOk) return n.focus();
    if (!eOk || exists) return em.focus();
    var btn = e.target.querySelector('button[type="submit"]');
    busy(btn, true, 'Adding…');
    call('admin_team_save', { email: em.value.trim().toLowerCase(), name: n.value.trim(), role: $('#t-role').value, active: 'yes' }).then(function (res) {
      busy(btn, false);
      team = res.team; overview = null;
      renderTeam();
      HG.toast('Added ' + n.value.trim() + '. They can sign in to the pickup team page with their email.');
      e.target.reset();
      n.focus();
    }).catch(function (err) {
      busy(btn, false);
      if (err && err.code !== 'auth') HG.toast(problem(err, 'That didn’t save. Try again.'));
    });
  }

  /* ---------- CSV ---------- */
  function csvCell(v) {
    v = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; // don't let a spreadsheet run it as a formula
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function exportSignups() {
    var cols = ['code', 'status', 'created_at', 'name', 'email', 'address', 'city', 'zone', 'bags', 'bag_spot', 'frequency', 'note', 'first_pickup',
      'skipped_dates', 'stopped_at', 'consent_pickup_emails_at', 'consent_newsletter', 'consent_newsletter_at', 'pickups', 'bags_total'];
    var name = 'signups-' + HG.nowAB().ymd + '.csv';
    var csv = '﻿' + [cols.join(',')].concat(visibleSignups().map(function (r) {
      return cols.map(function (c) { return csvCell(r[c]); }).join(',');
    })).join('\r\n');
    var url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    HG.toast('Downloaded ' + name + '. It has donor addresses: delete it after the campaign.');
  }

  /* ---------- events ---------- */
  function onClick(e) {
    var t = e.target.closest('button');
    if (!t) return;
    var id = t.id;
    if (t.hasAttribute('data-signout')) return signOut();
    if (id && id.indexOf('tab-') === 0) return selectTab(id.slice(4), true);
    if (t.hasAttribute('data-goto')) return selectTab(t.getAttribute('data-goto'), true);
    if (t.hasAttribute('data-refresh')) { overview = null; return loadOverview(); }
    if (t.hasAttribute('data-discard')) { fieldErrors = {}; renderSettings(); return $('#ad-content-title').focus(); }
    if (t.hasAttribute('data-export-signups')) return signups && exportSignups();
    if (t.hasAttribute('data-stop')) return toggleStop(t);
    if (t.hasAttribute('data-save-member')) return saveMember(t);
  }

  function onTabKey(e) {
    if (!e.target.closest('.hg-tabs') || ['ArrowRight', 'ArrowLeft', 'Home', 'End'].indexOf(e.key) === -1) return;
    var tabs = $$('.hg-tabs [role="tab"]');
    var i = tabs.indexOf(e.target);
    if (i === -1) return;
    e.preventDefault();
    var j = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
    tabs[j].focus();
    selectTab(tabs[j].id.slice(4), false);
  }

  document.addEventListener('DOMContentLoaded', function () {
    $('#ad-login-form').addEventListener('submit', onLogin);
    $('#ad-show').addEventListener('change', function () { $('#ad-pass').type = this.checked ? 'text' : 'password'; });
    $('#ad-settings-form').addEventListener('submit', saveSettings);
    $('#ad-settings-form').addEventListener('input', markDirty);
    $('#ad-team-form').addEventListener('submit', addMember);
    document.addEventListener('submit', function (e) { if (e.target.id === 'ad-raised-form') saveRaised(e); });
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onTabKey);
    ['#s-city', '#s-zone', '#s-status'].forEach(function (s) { $(s).addEventListener('change', renderSignups); });
    $('#s-q').addEventListener('input', renderSignups);
    window.addEventListener('beforeunload', function (e) {
      if (settings && Object.keys(dirtyValues()).length) { e.preventDefault(); e.returnValue = ''; }
    });

    var saved = session();
    if (saved && saved.token) { sess = saved; enter(false); }
  });
})();
