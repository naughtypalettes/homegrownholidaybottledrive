/* Homegrown Holiday Bottle Drive: pickup team and driver views (team.html)
   Sign-in is an emailed 6-digit code (see apps-script/Code.gs, "Pickup team"). */
(function () {
  'use strict';
  var HG = window.HG, $ = HG.$, $$ = HG.$$, esc = HG.esc;
  var SESSION_KEY = 'hg-team';
  var OUTCOME = { collected: 'Collected', counted: 'Counted', bags_not_out: 'Bags not out', skipped: 'Skipped' };

  var sess = null, route = null, signups = null, pendingEmail = '';
  var editing = {};  // code -> true while a recorded stop is being changed
  var keep = {};     // codes recorded since the filter last changed stay visible in "Still to do"

  function session(set) {
    try {
      if (set === null) sessionStorage.removeItem(SESSION_KEY);
      else if (set) sessionStorage.setItem(SESSION_KEY, JSON.stringify(set));
      else return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    } catch (e) { return null; }
  }

  /* ---------- preview data (no Apps Script URL) ---------- */
  var sample = null;
  function previewStops(date) {
    if (!sample) {
      var raw = [
        ['HG-7KQ4', 'Sam Rivera', '412 Elbow Dr SW', 'Calgary', 'SW', '3–5', 'Front door', '', 'Every Thursday'],
        ['HG-M3XR', 'Priya N.', '88 Mahogany Blvd SE', 'Calgary', 'SE', '6–10', 'In front of the garage', 'Blue bin beside the garage', 'Every Thursday'],
        ['HG-TQ9P', 'Jordan Lee', '1500 7 St SW, unit 4', 'Calgary', 'Downtown/Beltline', '1–2', 'Other', 'Lobby, buzz 4', 'Just once'],
        ['HG-W8DN', 'Alex Chen', '23 Woodbine Rd SW', 'Calgary', 'SW', '10+', 'In front of the garage', '', 'Every Thursday'],
        ['HG-ZP2K', 'Morgan Diaz', '310 Edgemont Blvd NW', 'Calgary', 'NW', '3–5', 'Front door', '', 'Every Thursday'],
        ['HG-HB5S', 'Taylor Brooks', '4902 Ross St', 'Red Deer', 'Red Deer', '1–2', 'Other', 'Under the porch bench', 'Just once'],
        ['HG-EV6C', 'Casey Wong', '77 Inglewood Dr', 'Red Deer', 'Red Deer', '3–5', 'Front door', '', 'Every Thursday']
      ];
      sample = raw.map(function (r, i) {
        return { code: r[0], name: r[1], address: r[2], city: r[3], zone: r[4], bags: r[5], bag_spot: r[6], note: r[7],
          frequency: r[8], stopped: false, skipped: i === 4, outcome: '', bags_collected: '', driver: '', recorded_at: '', emailed: false };
      });
    }
    return JSON.parse(JSON.stringify(sample));
  }
  function preview(action, p) {
    var s = HG.settings, now = HG.nowAB();
    if (action === 'team_login_start') return Promise.resolve({ ok: true });
    if (action === 'team_login_verify') return Promise.resolve({ ok: true, token: 'preview', name: 'Preview User', role: 'team', email: p.email });
    if (action === 'team_route') {
      var dates = HG.pickupThursdays(s);
      var date = p.date || dates.filter(function (d) { return d >= now.ymd; })[0] || dates[0];
      return Promise.resolve({ ok: true, me: { name: sess.name, role: sess.role }, today: now.ymd, dates: dates, date: date, stops: previewStops(date) });
    }
    if (action === 'team_record') {
      var st = sample.filter(function (x) { return x.code === p.code; })[0];
      var first = !st.outcome && !st.emailed;
      if (p.outcome === 'clear') { st.outcome = ''; st.bags_collected = ''; st.driver = ''; }
      else { st.outcome = p.outcome; st.bags_collected = p.outcome === 'collected' ? String(p.bags_collected) : ''; st.driver = sess.name; st.emailed = true; }
      return Promise.resolve({ ok: true, stop: JSON.parse(JSON.stringify(st)), emailed: first && p.outcome !== 'clear', email_attempted: first && p.outcome !== 'clear' });
    }
    if (action === 'team_counted') {
      var n = 0;
      sample.forEach(function (x) { if (x.outcome === 'collected') { x.outcome = 'counted'; n++; } });
      return Promise.resolve({ ok: true, counted: n, stops: previewStops(p.date) });
    }
    if (action === 'team_signups') {
      return Promise.resolve({ ok: true, signups: previewStops().map(function (x) {
        return { code: x.code, status: x.outcome || 'confirmed', created_at: '2026-12-02T10:00:00-07:00', name: x.name, email: x.name.split(' ')[0].toLowerCase() + '@example.com',
          address: x.address, city: x.city, zone: x.zone, bags: x.bags, bag_spot: x.bag_spot, frequency: x.frequency, note: x.note,
          first_pickup: '2026-12-10', skipped_dates: '', stopped_at: '', consent_pickup_emails_at: '2026-12-02T10:00:00-07:00',
          consent_newsletter: 'no', consent_newsletter_at: '', pickups: x.outcome ? 1 : 0, bags_total: +x.bags_collected || 0 };
      }) });
    }
    return Promise.resolve({ ok: true });
  }

  function call(action, payload) {
    payload = Object.assign({ token: sess && sess.token }, payload || {});
    var p = HG.preview ? preview(action, payload) : HG.api(action, payload);
    return p.catch(function (err) {
      if (err && err.code === 'auth' && action.indexOf('team_login') !== 0) {
        signOut('Your session ended. Sign in again to keep going.');
      }
      throw err;
    });
  }

  /* ---------- sign in ---------- */
  function loginAlert(html) {
    var a = $('#tm-login-alert');
    if (!html) { a.hidden = true; return; }
    a.innerHTML = html; a.hidden = false; a.focus();
  }
  function busy(btn, on, text) {
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = text; btn.disabled = true; }
    else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
  }

  function onEmail(e) {
    e.preventDefault();
    loginAlert('');
    var el = $('#tm-email'), email = el.value.trim().toLowerCase();
    var ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
    $('#tm-email-err').textContent = ok ? '' : 'Enter your email address.';
    el.toggleAttribute('aria-invalid', !ok);
    if (!ok) return el.focus();
    var btn = e.target.querySelector('button[type="submit"]');
    busy(btn, true, 'Sending…');
    call('team_login_start', { email: email }).then(function () {
      busy(btn, false);
      pendingEmail = email;
      $('#tm-email-form').hidden = true;
      $('#tm-code-form').hidden = false;
      $('#tm-sent').innerHTML = 'If <strong>' + esc(email) + '</strong> is on the team list, a code is on its way. It works for 10 minutes.' +
        (HG.preview ? ' <em>Preview: any 6 digits work.</em>' : '');
      $('#tm-code').value = '';
      $('#tm-code').focus();
    }).catch(function () {
      busy(btn, false);
      loginAlert('<strong>We couldn’t send a code.</strong>Check your connection and try again in a minute.');
    });
  }

  function onCode(e) {
    e.preventDefault();
    loginAlert('');
    var el = $('#tm-code'), code = el.value.replace(/\D/g, '');
    var ok = code.length === 6;
    $('#tm-code-err').textContent = ok ? '' : 'Enter the 6-digit code from the email.';
    el.toggleAttribute('aria-invalid', !ok);
    if (!ok) return el.focus();
    var btn = e.target.querySelector('button[type="submit"]');
    busy(btn, true, 'Checking…');
    call('team_login_verify', { email: pendingEmail, code: code }).then(function (res) {
      busy(btn, false);
      sess = { token: res.token, name: res.name, role: res.role, email: res.email };
      session(sess);
      enter(true);
    }).catch(function (err) {
      busy(btn, false);
      loginAlert(err && err.code === 'auth'
        ? '<strong>That code didn’t work.</strong>Check it and try again. After 5 tries, ask for a new code.'
        : '<strong>We couldn’t check the code.</strong>Check your connection and try again.');
    });
  }

  function restartLogin() {
    $('#tm-code-form').hidden = true;
    $('#tm-email-form').hidden = false;
    loginAlert('');
    $('#tm-email').focus();
  }

  function signOut(msg) {
    if (sess && sess.token && !HG.preview && !msg) HG.api('team_logout', { token: sess.token }).catch(function () {});
    sess = null; route = null; signups = null; editing = {}; keep = {};
    session(null);
    $('#tm-app').hidden = true; $('#tm-who').hidden = true;
    $('#tm-login').hidden = false;
    restartLogin();
    $('#tm-stops').innerHTML = ''; $('#tm-s-rows').innerHTML = '';
    if (msg) loginAlert('<strong>Signed out.</strong>' + esc(msg));
  }

  /* ---------- app shell ---------- */
  function enter(focus) {
    $('#tm-login').hidden = true;
    $('#tm-app').hidden = false;
    $('#tm-who').hidden = false;
    $('#tm-name').textContent = sess.name + (sess.role === 'team' ? ' · team' : ' · driver');
    $('#tm-preview').hidden = !HG.preview;
    $('#tab-signups').hidden = sess.role !== 'team';
    $('[data-counted]').hidden = sess.role !== 'team';
    selectTab('route', false);
    loadRoute(null, focus);
  }

  function selectTab(name, focusPanel) {
    ['route', 'signups'].forEach(function (n) {
      var on = n === name;
      $('#tab-' + n).setAttribute('aria-selected', on ? 'true' : 'false');
      $('#tab-' + n).tabIndex = on ? 0 : -1;
      $('#tm-' + n).hidden = !on;
    });
    if (name === 'signups' && !signups) loadSignups();
    if (focusPanel) $('#tm-' + name + '-title').focus();
  }

  function fillZones(sel, extra) {
    var cur = sel.value;
    var zones = String(HG.settings.zones || '').split(/\s*[,\n]\s*/).filter(Boolean);
    (extra || []).forEach(function (z) { if (z && zones.indexOf(z) === -1) zones.push(z); });
    sel.innerHTML = '<option value="">All areas</option>' + zones.map(function (z) {
      return '<option' + (z === cur ? ' selected' : '') + '>' + esc(z) + '</option>';
    }).join('');
  }

  /* ---------- route ---------- */
  function loadRoute(date, focus) {
    $('#tm-empty').hidden = false;
    $('#tm-empty').textContent = 'Loading the route…';
    $('#tm-stops').innerHTML = '';
    return call('team_route', { date: date || '' }).then(function (res) {
      route = res;
      editing = {}; keep = {};
      $('#f-date').innerHTML = res.dates.map(function (d) {
        return '<option value="' + d + '"' + (d === res.date ? ' selected' : '') + '>' + esc(HG.fmtShort(d)) + (d === res.today ? ' (today)' : '') + '</option>';
      }).join('');
      fillZones($('#f-zone'), res.stops.map(function (s) { return s.zone; }));
      renderRoute();
      if (focus) $('#tm-route-title').focus();
    }).catch(function (err) {
      if (err && err.code === 'auth') return;
      $('#tm-empty').textContent = 'We couldn’t load the route. Check your connection and press Refresh.';
    });
  }

  function isDone(s) { return !!s.outcome; }
  function bagsWord(n) { return n + (String(n) === '1' ? ' bag' : ' bags'); }

  function visibleStops() {
    var city = $('#f-city').value, zone = $('#f-zone').value, state = $('#f-state').value;
    return route.stops.filter(function (s) {
      if (city && s.city !== city) return false;
      if (zone && s.zone !== zone) return false;
      if (state === 'todo') return keep[s.code] || (!isDone(s) && !s.skipped);
      if (state === 'done') return isDone(s);
      if (state === 'skipped') return s.skipped && !isDone(s);
      return true;
    });
  }

  function renderStats(all) {
    var active = all.filter(function (s) { return !s.skipped || isDone(s); });
    var done = active.filter(isDone).length;
    var bags = all.reduce(function (n, s) { return n + (parseInt(s.bags_collected, 10) || 0); }, 0);
    var skipped = all.filter(function (s) { return s.skipped && !isDone(s); }).length;
    $('#tm-stats').innerHTML =
      '<span><strong>' + active.length + '</strong>stops</span>' +
      '<span><strong>' + (active.length - done) + '</strong>to do</span>' +
      '<span><strong>' + done + '</strong>done</span>' +
      '<span><strong>' + bags + '</strong>bags collected</span>' +
      (skipped ? '<span><strong>' + skipped + '</strong>skipped this week</span>' : '');
  }

  function renderRoute() {
    var date = route.date;
    $('#tm-route-title').textContent = date ? 'Route for ' + HG.fmtLong(date) : 'No pickup days';
    var city = $('#f-city').value, zone = $('#f-zone').value;
    renderStats(route.stops.filter(function (s) { return (!city || s.city === city) && (!zone || s.zone === zone); }));
    var list = visibleStops();
    $('#tm-stops').innerHTML = list.map(stopHtml).join('');
    var empty = $('#tm-empty');
    empty.hidden = list.length > 0;
    empty.textContent = !route.stops.length ? 'No one is booked for this pickup day yet.'
      : $('#f-state').value === 'todo' ? 'All done for these filters. Nice work!' : 'No stops match these filters.';
  }

  function stopHtml(s) {
    var future = route.date > route.today;
    var cls = isDone(s) ? ' is-done' : s.skipped ? ' is-skipped' : '';
    var maps = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(s.address + ', ' + s.city + ', AB');
    var head =
      '<div class="hg-meta"><span style="font-family: \'Silkscreen\', monospace; font-size: 16px; color: #101e37">' + esc(s.code) + '</span><span>' + esc(s.city) + ' · ' + esc(s.zone) + '</span><span>' + esc(s.frequency) + '</span></div>' +
      '<h2>' + esc(s.address) + '</h2>' +
      '<dl class="hg-facts"><dt>Name</dt><dd>' + esc(s.name || '—') + '</dd><dt>Expect</dt><dd>' + esc(s.bags) + ' bags</dd><dt>Left at</dt><dd>' + esc(s.bag_spot) + '</dd>' +
      (s.note ? '<dt>Note</dt><dd>' + esc(s.note) + '</dd>' : '') + '</dl>' +
      '<p style="margin: 0"><a href="' + esc(maps) + '" target="_blank" rel="noopener noreferrer" style="display: inline-flex; align-items: center; min-height: 44px; font-weight: 700">Open in Maps<span class="hg-sr"> (new tab)</span></a></p>';

    var body;
    if (isDone(s) && !editing[s.code]) {
      var label = OUTCOME[s.outcome] || s.outcome;
      body = '<div class="hg-result"><span class="hg-tag ' + (s.outcome === 'bags_not_out' ? 'hg-tag--warn' : 'hg-tag--ok') + '">' + esc(label) +
        (s.bags_collected ? ' · ' + esc(bagsWord(s.bags_collected)) : '') + '</span>' +
        (s.driver ? '<span class="hg-hint" style="font-weight: 400">by ' + esc(s.driver) + (s.emailed ? ' · donor emailed' : '') + '</span>' : '') +
        (s.outcome === 'counted' ? '' : '<button type="button" class="hg-linkbtn" data-change="' + esc(s.code) + '">Change</button>') + '</div>';
    } else if (s.skipped && !isDone(s)) {
      body = '<div class="hg-result"><span class="hg-tag hg-tag--skip">Skipped this week</span><span class="hg-hint" style="font-weight: 400">No stop needed.</span></div>';
    } else if (future) {
      body = '<p class="hg-hint" style="margin: 0">You can log this stop on the day.</p>';
    } else {
      var id = 'bags-' + s.code;
      body = '<form class="hg-record" data-record="' + esc(s.code) + '" novalidate>' +
        '<div class="hg-field"><label for="' + id + '">Bags</label><input class="hg-input" id="' + id + '" name="bags" type="number" inputmode="numeric" min="1" max="200" step="1" value="' + esc(s.bags_collected || '') + '" aria-describedby="' + id + '-err"></div>' +
        '<button type="submit" class="hg-button hg-button--small">Collected</button>' +
        '<button type="button" class="hg-button hg-button--ghost hg-button--small" data-notout="' + esc(s.code) + '">Bags not out</button>' +
        '<span class="hg-error" id="' + id + '-err" style="flex-basis: 100%"></span>' +
        (editing[s.code] ? '<span style="flex-basis: 100%; display: flex; flex-wrap: wrap; gap: 4px 20px"><button type="button" class="hg-linkbtn" data-cancel="' + esc(s.code) + '">Cancel</button><button type="button" class="hg-linkbtn" data-clear="' + esc(s.code) + '">Clear this stop</button></span>' : '') +
        '</form>';
    }
    return '<li class="hg-stop' + cls + '" id="stop-' + esc(s.code) + '">' + head + body + '</li>';
  }

  function rerenderStop(code, focusSel) {
    renderRoute();
    var li = document.getElementById('stop-' + code);
    var el = li && (focusSel ? li.querySelector(focusSel) : null) || (li && li.querySelector('button, input'));
    if (el) el.focus();
  }

  function record(code, outcome, bags, btn) {
    if (btn) btn.disabled = true;
    return call('team_record', { date: route.date, code: code, outcome: outcome, bags_collected: bags }).then(function (res) {
      route.stops = route.stops.map(function (s) { return s.code === res.stop.code ? res.stop : s; });
      delete editing[code];
      keep[code] = true;
      var msg = outcome === 'clear' ? 'Cleared ' + code + '.'
        : (outcome === 'collected' ? 'Collected ' + bagsWord(bags) : 'Bags not out') + ' at ' + code + '. ' +
          (res.emailed ? (outcome === 'collected' ? 'Thank-you email sent.' : 'Rebook email sent.')
            : res.email_attempted ? 'Saved, but the email didn’t send. Let the team know.' : 'Saved.');
      HG.toast(msg);
      rerenderStop(code, outcome === 'clear' ? 'input' : '[data-change]');
    }).catch(function (err) {
      if (btn) btn.disabled = false;
      if (err && err.code === 'auth') return;
      HG.toast(err && err.code === 'validation' ? err.message : 'That didn’t save. Check your connection and try again.');
    });
  }

  function onRecordSubmit(e) {
    var f = e.target.closest && e.target.closest('form[data-record]');
    if (!f) return;
    e.preventDefault();
    var code = f.getAttribute('data-record'), input = f.elements.bags, n = parseInt(input.value, 10);
    var ok = n >= 1 && n <= 200;
    f.querySelector('.hg-error').textContent = ok ? '' : 'Enter how many bags you picked up.';
    input.toggleAttribute('aria-invalid', !ok);
    if (!ok) return input.focus();
    record(code, 'collected', n, f.querySelector('button[type="submit"]'));
  }

  /* ---------- counted ---------- */
  function askCounted() {
    var box = $('#tm-counted-ask');
    var n = route.stops.filter(function (s) { return s.outcome === 'collected'; }).length;
    box.hidden = false;
    box.innerHTML = '<div class="hg-note" style="margin: 0 0 28px; max-width: 760px"><p style="margin: 0 0 14px"><strong>Mark ' + n + ' collected ' + (n === 1 ? 'stop' : 'stops') + ' on ' + esc(HG.fmtShort(route.date)) + ' as counted?</strong> Do this after the depot run. Donors see “Counted” in My pickup. No email is sent.</p>' +
      '<div class="hg-actions"><button type="button" class="hg-button hg-button--small" data-counted-yes' + (n ? '' : ' disabled') + '>Yes, mark counted</button><button type="button" class="hg-linkbtn" data-counted-no>Cancel</button></div></div>';
    box.querySelector('[data-counted-no]').focus();
  }
  function doCounted(btn) {
    btn.disabled = true;
    call('team_counted', { date: route.date }).then(function (res) {
      route.stops = res.stops;
      $('#tm-counted-ask').hidden = true;
      renderRoute();
      HG.toast(res.counted + (res.counted === 1 ? ' stop' : ' stops') + ' marked counted.');
      $('[data-counted]').focus();
    }).catch(function (err) {
      btn.disabled = false;
      if (err && err.code !== 'auth') HG.toast(err.code === 'validation' || err.code === 'forbidden' ? err.message : 'That didn’t save. Try again.');
    });
  }

  /* ---------- all sign-ups ---------- */
  function loadSignups() {
    $('#tm-s-rows').innerHTML = '<tr><td colspan="8">Loading…</td></tr>';
    return call('team_signups').then(function (res) {
      signups = res.signups;
      fillZones($('#s-zone'), signups.map(function (s) { return s.zone; }));
      renderSignups();
    }).catch(function (err) {
      if (err && err.code === 'auth') return;
      $('#tm-s-rows').innerHTML = '<tr><td colspan="8">We couldn’t load sign-ups. ' + esc(err && err.code === 'forbidden' ? err.message : 'Check your connection and try again.') + '</td></tr>';
    });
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

  function renderSignups() {
    var rows = visibleSignups();
    var all = signups || [];
    var active = all.filter(function (s) { return !s.stopped_at; }).length;
    var bags = all.reduce(function (n, s) { return n + (+s.bags_total || 0); }, 0);
    $('#tm-s-stats').innerHTML =
      '<span><strong>' + all.length + '</strong>sign-ups</span><span><strong>' + active + '</strong>on pickups</span>' +
      '<span><strong>' + bags + '</strong>bags collected so far</span>' +
      (rows.length !== all.length ? '<span><strong>' + rows.length + '</strong>shown</span>' : '');
    $('#tm-s-rows').innerHTML = rows.length ? rows.map(function (s) {
      return '<tr' + (s.stopped_at ? ' class="is-stopped"' : '') + '><td class="hg-mono">' + esc(s.code) + '</td><td>' + esc(s.name) + '<br><span class="hg-hint">' + esc(s.email) + '</span></td>' +
        '<td>' + esc(s.address) + (s.note ? '<br><span class="hg-hint">' + esc(s.note) + '</span>' : '') + '</td><td>' + esc(s.city) + ' · ' + esc(s.zone) + '</td>' +
        '<td>' + esc(s.bags) + '<br><span class="hg-hint">' + esc(s.bag_spot) + '</span></td><td>' + esc(s.frequency) + (s.monthly_after === 'yes' ? ' + monthly' : '') + '<br><span class="hg-hint">from ' + esc(s.first_pickup ? HG.fmtMonthDay(s.first_pickup) : '—') + '</span></td>' +
        '<td>' + esc(s.stopped_at ? 'stopped' : s.status) + '</td><td>' + esc(s.pickups ? bagsWord(s.bags_total) + ' · ' + s.pickups + '×' : '—') + '</td></tr>';
    }).join('') : '<tr><td colspan="8">No sign-ups match these filters.</td></tr>';
  }

  /* ---------- CSV ---------- */
  function csvCell(v) {
    v = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; // don't let a spreadsheet run it as a formula
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function download(name, cols, rows) {
    var csv = '﻿' + [cols.join(',')].concat(rows.map(function (r) {
      return cols.map(function (c) { return csvCell(r[c]); }).join(',');
    })).join('\r\n');
    var url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    HG.toast('Downloaded ' + name + '. It has donor addresses: delete it after the campaign.');
  }
  function exportRoute() {
    var rows = visibleStops().map(function (s) { return Object.assign({ pickup_date: route.date }, s, { skipped: s.skipped ? 'yes' : '' }); });
    download('route-' + route.date + '.csv',
      ['pickup_date', 'code', 'name', 'address', 'city', 'zone', 'bags', 'bag_spot', 'note', 'frequency', 'skipped', 'outcome', 'bags_collected', 'driver'], rows);
  }
  function exportSignups() {
    download('signups-' + HG.nowAB().ymd + '.csv',
      ['code', 'status', 'created_at', 'name', 'email', 'address', 'city', 'zone', 'bags', 'bag_spot', 'frequency', 'monthly_after', 'note', 'first_pickup',
        'skipped_dates', 'stopped_at', 'consent_pickup_emails_at', 'consent_newsletter', 'consent_newsletter_at', 'pickups', 'bags_total'], visibleSignups());
  }

  /* ---------- events ---------- */
  function onClick(e) {
    var t = e.target.closest('button');
    if (!t) return;
    var code;
    if (t.hasAttribute('data-signout')) return signOut();
    if (t.hasAttribute('data-restart')) return restartLogin();
    if (t.id === 'tab-route') return selectTab('route', true);
    if (t.id === 'tab-signups') return selectTab('signups', true);
    if (t.hasAttribute('data-refresh')) return loadRoute(route && route.date);
    if (t.hasAttribute('data-export-route')) return route && exportRoute();
    if (t.hasAttribute('data-export-signups')) return signups && exportSignups();
    if (t.hasAttribute('data-counted')) return askCounted();
    if (t.hasAttribute('data-counted-no')) { $('#tm-counted-ask').hidden = true; return $('[data-counted]').focus(); }
    if (t.hasAttribute('data-counted-yes')) return doCounted(t);
    if ((code = t.getAttribute('data-change'))) { editing[code] = true; return rerenderStop(code, 'input'); }
    if ((code = t.getAttribute('data-cancel'))) { delete editing[code]; return rerenderStop(code, '[data-change]'); }
    if ((code = t.getAttribute('data-clear'))) return record(code, 'clear', '', t);
    if ((code = t.getAttribute('data-notout'))) return record(code, 'bags_not_out', '', t);
  }

  function onTabKey(e) {
    if (!e.target.closest('.hg-tabs') || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    var tabs = $$('.hg-tabs [role="tab"]').filter(function (b) { return !b.hidden; });
    var i = tabs.indexOf(e.target);
    if (i === -1 || tabs.length < 2) return;
    var next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus();
    selectTab(next.id.replace('tab-', ''), false);
  }

  document.addEventListener('DOMContentLoaded', function () {
    $('#tm-email-form').addEventListener('submit', onEmail);
    $('#tm-code-form').addEventListener('submit', onCode);
    document.addEventListener('submit', onRecordSubmit);
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onTabKey);
    $('#f-date').addEventListener('change', function () { $('#tm-counted-ask').hidden = true; loadRoute(this.value); });
    ['#f-city', '#f-zone', '#f-state'].forEach(function (s) {
      $(s).addEventListener('change', function () { keep = {}; if (route) renderRoute(); });
    });
    ['#s-city', '#s-zone', '#s-status'].forEach(function (s) { $(s).addEventListener('change', renderSignups); });
    $('#s-q').addEventListener('input', renderSignups);
    HG.onSettings = function () {
      if (route) fillZones($('#f-zone'), route.stops.map(function (s) { return s.zone; }));
      if (signups) fillZones($('#s-zone'), signups.map(function (s) { return s.zone; }));
    };

    var saved = session();
    if (saved && saved.token) { sess = saved; enter(false); }
  });
})();
