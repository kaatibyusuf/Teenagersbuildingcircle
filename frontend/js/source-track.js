/* Remembers where a visitor came from, so every enrolment can show which post or link produced it.
 *
 * A link such as  https://www.himaayahschools.com/enroll?programme=academy&utm_source=instagram&utm_medium=bio&utm_campaign=dec-launch
 * is remembered for 60 days (in this browser only). With no tags, an outside website the visitor came from is kept instead
 * (e.g. "google.com"), and otherwise nothing is kept (the enrolment then reads "Direct").
 * The enrol page sends HSSource.get() with the enrolment (Enrolments tab, Source column; Owner dashboard > Growth). */
(function () {
  'use strict';
  var KEY = 'hs-src', DAYS = 60;
  function clean(v) { return String(v || '').toLowerCase().replace(/[^a-z0-9._ \-\/]/g, '').trim().slice(0, 40); }
  function load() { try { var o = JSON.parse(localStorage.getItem(KEY) || 'null'); return o && o.s && Date.now() - o.at < DAYS * 864e5 ? o : null; } catch (e) { return null; } }
  function save(s, tagged) { try { localStorage.setItem(KEY, JSON.stringify({ s: s, tagged: !!tagged, at: Date.now() })); } catch (e) {} }
  function fromLink() {
    var p; try { p = new URLSearchParams(location.search); } catch (e) { return ''; }
    var src = clean(p.get('utm_source') || p.get('src')), med = clean(p.get('utm_medium')), cam = clean(p.get('utm_campaign'));
    return src ? [src, med, cam].filter(Boolean).join(' / ') : '';
  }
  function fromReferrer() {
    try { if (!document.referrer) return ''; var h = new URL(document.referrer).hostname.replace(/^www\./, ''); return h && h.indexOf('himaayahschools.com') < 0 ? h : ''; } catch (e) { return ''; }
  }
  var cur = load(), tag = fromLink();
  if (tag) save(tag, true);                                  // a tagged link always wins
  else if (!cur) { var r = fromReferrer(); if (r) save(r, false); }
  window.HSSource = { get: function () { var o = load(); return o ? o.s : ''; } };
})();
