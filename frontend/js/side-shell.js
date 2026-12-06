/* Student portal frame (side-shell.js): a left menu, a top bar, and one page of cards at a time.
 * The page's own render() builds every card as before; after each render this moves them into pages.
 * Everything from school data is set with textContent, never as HTML. Flat colours only. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg', de = document.documentElement;
  var MARK = 'M0.14 280.14c4.28,65.12 98.42,133.97 163.39,172.42 15.86,9.39 34.24,9.39 50.11,-0.01 52.97,-31.37 159.02,-102.63 163.43,-172.41l-376.92 0zm302.67 -162.41l74.4 105.8 0 -126.48c0,-20.52 -11.85,-38.03 -30.9,-45.66l-125.46 -50.22 81.96 116.56zm-228.42 0l82.79 -117.73 -126.49 51.28c-18.95,7.68 -30.7,25.13 -30.7,45.57l0 126.67 74.4 -105.8zm114.21 -8.75c35.22,0 63.77,28.55 63.77,63.77 0,35.22 -28.55,63.77 -63.77,63.77 -35.22,0 -63.77,-28.55 -63.77,-63.77 0,-35.22 28.55,-63.77 63.77,-63.77z';
  var IC = {
    home: 'M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6', cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', clip: 'M9 4h6l1 2h3v14H5V6h3zM9 12h6M9 16h4',
    mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4', book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19a2 2 0 0 1 2-2h13',
    card: 'M3 6h18v12H3zM3 10h18M7 15h4', users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20c0-3.5 3-6 7-6s7 2.5 7 6M17 5a3 3 0 0 1 0 6M19 14c2 .7 3 2.4 3 5',
    pen: 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3', chart: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-8', msg: 'M4 5h16v11H9l-5 4z', id: 'M3 5h18v14H3zM7 10a2 2 0 1 0 0 .01M12 9h6M12 13h5M5 16c.5-1.4 1.6-2 3-2s2.5.6 3 2',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-7 8-7s8 3 8 7', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', lib: 'M4 4h5v16H4zM11 4h5v16h-5zM18 6l3 .8-3.5 13-3-.8',
    bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21a2 2 0 0 0 4 0', pay: 'M3 7h18v12H3zM3 11h18M16 15h2', tool: 'M14 7a4 4 0 0 0-5.5 5L3 17.5 6.5 21l5.5-5.5A4 4 0 0 0 17 10l-3 3-3-3z', star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z'
  };
  function $(id) { return document.getElementById(id); }
  function el(tag, props, kids) {
    var n = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) { if (k === 'text') n.textContent = props[k]; else if (k === 'class') n.className = props[k]; else n.setAttribute(k, props[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); }); return n;
  }
  function svg(path, size) {
    var s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('width', size || 20); s.setAttribute('height', size || 20);
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    p.setAttribute('d', path); s.appendChild(p); return s;
  }
  function mark(w, fill) {
    var s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    s.setAttribute('viewBox', '0 0 377.21 459.6'); s.setAttribute('width', w); s.setAttribute('height', Math.round(w * 459.6 / 377.21)); s.setAttribute('fill', fill); s.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', MARK); s.appendChild(p); return s;
  }
  function head(c) { var h = c.querySelector('h2, .k'); return h ? h.textContent.replace(/\s+/g, ' ').trim().toLowerCase() : ''; }

  /* the pages, and which cards live on each (matched by the card's id or its heading) */
  var PAGES_ALL = [
    { id: 'home', t: 'Dashboard', i: 'home', tab: 'Home' },
    { id: 'timetable', t: 'Timetable', i: 'cal', tab: 'Timetable', cards: ['#timetable'] },
    { id: 'routine', t: 'Today\u2019s routine', i: 'clip', cards: ['#routine'] },
    { id: 'work', t: 'Assignments', i: 'pen', tab: 'Work', cards: ['#assign', '#tools'] },
    { id: 'hifdh', t: 'Hifdh & murajaah', i: 'book', cards: ['#recite', 'hifdh tracker', 'this week', 'your level'] },
    { id: 'exams', t: 'Tests & exams', i: 'chart', tab: 'Exams', cards: ['tests and exams'], extra: 'exams' },
    { id: 'materials', t: 'Materials', i: 'lib', cards: ['materials'] },
    { id: 'pay', t: 'Payments', i: 'pay', tab: 'Pay', cards: ['#pay', 'payment history'] },
    { id: 'news', t: 'Announcements', i: 'bell', cards: ['announcements'] },
    { id: 'settings', t: 'Settings', i: 'user', cards: ['#account', '#telegram'] }
  ];
  var PAGES = PAGES_ALL;
  function find(grid, key) {
    var out = null;
    [].forEach.call(grid.children, function (c) { if (out || !c.classList.contains('c')) return; if (key.charAt(0) === '#' ? c.id === key.slice(1) : head(c).indexOf(key) === 0) out = c; });
    return out;
  }
  var cur = 'home', built = null;
  function show(id, push) {
    if (!built || !built.pages[id]) id = 'home'; cur = id;
    Object.keys(built.pages).forEach(function (k) { built.pages[k].hidden = k !== id; });
    [].forEach.call(document.querySelectorAll('.sf-a, .sf-tab'), function (a) { var on = a.getAttribute('data-p') === id; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    var p = PAGES.filter(function (x) { return x.id === id; })[0]; $('sfTitle').textContent = p ? p.t : '';
    if (push !== false) { try { history.replaceState(null, '', id === 'home' ? location.pathname + location.search : '#/' + id); } catch (e) {} }
    $('sfSide').classList.remove('open'); $('sfVeil').hidden = true; window.scrollTo(0, 0);
  }
  function navLink(p, cls) {
    var a = el('a', { 'class': cls, href: '#/' + p.id, 'data-p': p.id }, [svg(IC[p.i] || IC.star, cls === 'sf-tab' ? 22 : 20), el('span', { text: cls === 'sf-tab' ? (p.tab || p.t) : p.t })]);
    a.addEventListener('click', function (e) { e.preventDefault(); show(p.id); }); return a;
  }
  function stat(title, big, sub, cls, extra) {
    return el('div', { 'class': 'sf-st' + (cls ? ' ' + cls : '') }, [el('h4', { text: title }), big, el('div', { 'class': 'sf-sub', text: sub || '' }), extra]);
  }

  window.sideFrame = function (d) {
    var app = $('app'); if (!app || !d || !d.student) return;
    var tk = d.track || {}, noHifdh = tk.hifdh === false;
    PAGES = PAGES_ALL.filter(function (p) { return !(noHifdh && (p.id === 'routine' || p.id === 'hifdh')); });   // nothing about hifdh unless the student registered for it
    document.documentElement.classList.toggle('sf-no-groups', tk.mode === 'private');                              // a one-on-one class has no class groups
    var s = d.student, grid = app.querySelector('.grid'), greet = app.querySelector('.greet'), remind = app.querySelector('.remind'), foot = app.querySelector('.foot');
    if (!grid) return;
    var first = String(s.Name || '').split(' ')[0], juz = Math.min(30, Number(s.Juz) || 0);
    var asg = d.assignments || [], todo = asg.filter(function (a) { return a.Status === 'To do' || a.Status === 'Overdue'; }).length, done = asg.length - todo;
    var res = d.results || [], avg = res.length ? Math.round(res.reduce(function (n, r) { return n + (r.OutOf ? 100 * r.Score / r.OutOf : 0); }, 0) / res.length) : null;
    var wa = greet && greet.querySelector('a.btn'), waHref = wa ? wa.getAttribute('href') : '', out = $('out');
    var nextCard = grid.querySelector('#next'), nextTxt = nextCard && nextCard.querySelector('.big') ? nextCard.querySelector('.big').textContent.trim() : '';

    /* sort the existing cards into pages */
    var taken = [], pages = {};
    PAGES.forEach(function (p) {
      var sec = el('section', { 'class': 'sf-page', 'data-page': p.id, hidden: '' }), g = el('div', { 'class': 'grid' });
      sec.appendChild(el('h1', { 'class': 'sf-h1', text: p.t }));
      if (p.id !== 'home') {
        (p.cards || []).forEach(function (k) { var c = find(grid, k); if (c) { g.appendChild(c); taken.push(c); } });
        if (p.extra === 'exams') g.insertBefore(el('article', { 'class': 'c w12' }, [el('h2', { text: 'Sit an exam' }), el('p', { 'class': 'sub', text: 'Open the exam portal to see upcoming exams, read the instructions and begin.' }), el('a', { 'class': 'sf-btn', href: 'exams', text: 'Go to exams' })]), g.firstChild);
        if (!g.children.length) g.appendChild(el('p', { 'class': 'sf-empty', text: p.id === 'timetable' ? 'Your timetable will appear here once your teacher sets it.' : 'Nothing here yet.' }));
        sec.appendChild(g);
      }
      pages[p.id] = sec;
    });

    /* dashboard: welcome, three stat cards, a banner, then the cards that do not belong to another page */
    var home = pages.home; home.textContent = '';
    home.appendChild(el('h1', { 'class': 'sf-h1', text: first ? 'Welcome, ' + first : 'Welcome' }));
    if (remind) {
      var rl = [].slice.call(remind.children);
      if (rl.length > 2) {
        rl.slice(2).forEach(function (r) { r.hidden = true; });
        var more = el('button', { type: 'button', 'class': 'sf-more', text: 'Show all ' + rl.length + ' reminders' });
        more.addEventListener('click', function () { rl.forEach(function (r) { r.hidden = false; }); more.remove(); }); remind.appendChild(more);
      }
      home.appendChild(remind);
    }
    var bar = el('div', { 'class': 'sf-bar' }, [el('i', { style: 'width:' + Math.round(juz / 30 * 100) + '%' })]);
    home.appendChild(el('div', { 'class': 'sf-stats' }, [
      noHifdh ? stat('Your level', el('div', { 'class': 'sf-big', text: String(s.Level || '\u2013') }), s.Teacher ? 'Teacher: ' + s.Teacher : '', '') :
      stat('Hifdh progress', el('div', { 'class': 'sf-big', text: Math.round(juz / 30 * 100) + '%' }), juz + ' of 30 juz memorised', '', bar),
      el('div', { 'class': 'sf-st' }, [el('h4', { text: 'Assignments' }), el('div', { 'class': 'sf-two' }, [
        el('div', {}, [el('div', { 'class': 'sf-big ok', text: String(done) }), el('div', { 'class': 'sf-sub', text: 'Handed in' })]),
        el('div', { 'class': 'sf-r' }, [el('div', { 'class': 'sf-big', text: String(todo) }), el('div', { 'class': 'sf-sub', text: 'Still to do' })])])]),
      stat('Exam average', el('div', { 'class': 'sf-big', text: avg == null ? '–' : avg + '%' }), (d.term && d.term.Label) || 'No results yet', 'dark')]));

    var slides = [{ h: 'Assalaamu alaykum, ' + (first || 'student') + '!', p: nextTxt ? 'Your next class: ' + nextTxt + '. Check your timetable often.' : 'Check your timetable often to stay on track with classes and revision.', b: 'Go to timetable', go: 'timetable' }];
    if (todo) slides.push({ h: todo + (todo === 1 ? ' assignment' : ' assignments') + ' to hand in', p: 'Finish them before the due date so your teacher can mark them.', b: 'Open assignments', go: 'work' });
    if (waHref) slides.push({ h: 'Need help?', p: 'Message the Madrasah office and we will help you.', b: 'Message the Madrasah line', href: waHref });
    var ban = el('div', { 'class': 'sf-ban' }), dots = el('div', { 'class': 'sf-dots' });
    var txt = el('div', { 'class': 'sf-bt' });
    ban.appendChild(el('div', { 'class': 'sf-fig', 'aria-hidden': 'true' }, [el('s'), el('b')])); ban.appendChild(txt);
    var idx = 0;
    function slide(n) {
      idx = n; var x = slides[n]; txt.textContent = '';
      txt.appendChild(el('h2', { text: x.h })); txt.appendChild(el('p', { text: x.p }));
      var a = el('a', { 'class': 'sf-btn', href: x.href || '#/' + x.go, text: x.b });
      if (x.href) { a.target = '_blank'; a.rel = 'noopener'; } else a.addEventListener('click', function (e) { e.preventDefault(); show(x.go); });
      txt.appendChild(a); [].forEach.call(dots.children, function (dt, k) { dt.classList.toggle('on', k === n); });
    }
    slides.forEach(function (x, k) { var b = el('button', { type: 'button', 'aria-label': 'Message ' + (k + 1) }); b.addEventListener('click', function () { slide(k); clearInterval(window.__sfT); }); dots.appendChild(b); });
    home.appendChild(ban); if (slides.length > 1) home.appendChild(dots);
    slide(0);
    clearInterval(window.__sfT);
    if (slides.length > 1 && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) window.__sfT = setInterval(function () { if (!document.hidden) slide((idx + 1) % slides.length); }, 7000);

    var hg = el('div', { 'class': 'grid' }); home.appendChild(hg);
    ['#note', '#next', 'attendance'].forEach(function (k) { var c = find(grid, k); if (c) { hg.appendChild(c); taken.push(c); } });
    [].slice.call(grid.children).forEach(function (c) { if (taken.indexOf(c) < 0) hg.appendChild(c); });   // anything not placed stays on the dashboard

    /* the frame */
    var logo = el('a', { 'class': 'sf-logo', href: './' }, [mark(30, '#094570'), el('b', { text: 'Himaayah Schools' })]);
    var navEl = el('nav', { 'class': 'sf-nav', 'aria-label': 'Student portal' }); PAGES.forEach(function (p) { navEl.appendChild(navLink(p, 'sf-a')); });
    navEl.appendChild(el('a', { 'class': 'sf-a', href: 'library' }, [svg(IC.lib, 20), el('span', { text: 'E-Library' })]));
    var help = el('div', { 'class': 'sf-help' }, [el('span', { 'class': 'sf-q', text: '?' }), el('b', { text: 'Help centre' }), el('p', { text: 'Having trouble? Message the Madrasah office.' }), waHref ? el('a', { href: waHref, target: '_blank', rel: 'noopener', text: 'WhatsApp the office' }) : null]);
    var side = el('aside', { 'class': 'sf-side', id: 'sfSide' }, [logo, navEl, help]);
    var veil = el('div', { 'class': 'sf-veil', id: 'sfVeil', hidden: '' }); veil.addEventListener('click', function () { side.classList.remove('open'); veil.hidden = true; });
    var menu = el('button', { 'class': 'sf-menu', type: 'button', 'aria-label': 'Menu' }, [svg('M4 7h16M4 12h16M4 17h16', 24)]); menu.addEventListener('click', function () { side.classList.add('open'); veil.hidden = false; });
    /* the bell: reminders, the latest announcements and the latest results, with a count of what is new since it was last opened */
    var items = [];
    [].forEach.call(remind ? remind.querySelectorAll('a') : [], function (a) { var tx = (a.firstChild ? a.firstChild.textContent : a.textContent).replace(/\s+/g, ' ').trim(); items.push({ k: 'r:' + tx, t: tx, go: function () { a.click(); } }); });
    (d.announcements || []).slice(0, 3).forEach(function (a) { items.push({ k: 'a:' + (a.Date || '') + (a.Title || ''), t: 'Announcement: ' + (a.Title || ''), go: function () { show('news'); } }); });
    (d.results || []).slice(-3).reverse().forEach(function (r) { items.push({ k: 'x:' + (r.Date || '') + (r.Subject || '') + r.Score, t: 'Result: ' + (r.Subject || r.Type || 'Test') + ' ' + r.Score + '/' + r.OutOf, go: function () { show('exams'); } }); });
    var seenKey = 'hs-bell-' + String(s.StudentID || ''), seen = [];
    try { seen = JSON.parse(localStorage.getItem(seenKey) || '[]'); } catch (e) { seen = []; }
    var fresh = items.filter(function (x) { return seen.indexOf(x.k) < 0; }).length;
    var bell = el('button', { 'class': 'sf-bell', type: 'button', 'aria-label': fresh ? fresh + ' new notifications' : 'Notifications', 'aria-haspopup': 'true' }, [svg(IC.bell, 22), fresh ? el('em', { text: String(fresh) }) : null]);
    var pop = el('div', { 'class': 'sf-pop', hidden: '', role: 'menu' });
    function fillPop() {
      pop.textContent = ''; pop.appendChild(el('h4', { text: 'Notifications' }));
      if (!items.length) pop.appendChild(el('p', { 'class': 'sf-sub', text: 'Nothing new. You are all caught up.' }));
      items.slice(0, 8).forEach(function (x) {
        var b = el('button', { type: 'button', role: 'menuitem', 'class': seen.indexOf(x.k) < 0 ? 'new' : '', text: x.t }); b.addEventListener('click', function () { pop.hidden = true; x.go(); }); pop.appendChild(b);
      });
    }
    bell.addEventListener('click', function (e) {
      e.stopPropagation(); if (!pop.hidden) { pop.hidden = true; return; }
      fillPop(); pop.hidden = false;
      seen = items.map(function (x) { return x.k; }); try { localStorage.setItem(seenKey, JSON.stringify(seen.slice(-60))); } catch (er) {}
      var em = bell.querySelector('em'); if (em) em.remove(); bell.setAttribute('aria-label', 'Notifications');
    });
    document.addEventListener('click', function (e) { if (!pop.hidden && !pop.contains(e.target)) pop.hidden = true; });
    var av = el('button', { 'class': 'sf-av', type: 'button', title: 'Change your photo', 'aria-label': 'Change your profile photo', text: String(s.Name || '?').trim().charAt(0).toUpperCase() });
    av.addEventListener('click', function () { if (window.StudentPhoto) StudentPhoto.choose(); });
    if (window.StudentPhoto) { StudentPhoto.attach(av); StudentPhoto.load(); }
    var user = el('div', { 'class': 'sf-user' }, [el('span', { 'class': 'sf-bw' }, [bell, pop]), av, el('div', {}, [el('b', { text: s.Name || '' }), el('small', { text: [s.StudentID, s.Level].filter(Boolean).join(' · ') })]), out]);
    var top = el('header', { 'class': 'sf-top' }, [menu, el('span', { 'class': 'sf-title', id: 'sfTitle' }), user]);
    var tabs = el('nav', { 'class': 'sf-tabs', 'aria-label': 'Quick links' }); PAGES.filter(function (p) { return p.tab; }).forEach(function (p) { tabs.appendChild(navLink(p, 'sf-tab')); });
    var main = el('main', { 'class': 'sf-main' }, [top, el('div', { 'class': 'sf-wrap' }, PAGES.map(function (p) { return pages[p.id]; }).concat([foot]))]);
    app.textContent = ''; app.appendChild(el('div', { 'class': 'sf-app' }, [side, veil, main, tabs]));
    built = { pages: pages };
    de.classList.add('sf-on');
    var m = /^#\/([a-z]+)/.exec(location.hash); show(m ? m[1] : cur, false);
  };
  window.addEventListener('hashchange', function () { var m = /^#\/([a-z]+)/.exec(location.hash); if (built && m) show(m[1], false); });
  document.addEventListener('click', function (e) { if (e.target && e.target.id === 'out') { de.classList.remove('sf-on'); clearInterval(window.__sfT); } });
})();
