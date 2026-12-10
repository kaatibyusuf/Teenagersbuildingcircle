/* Student group chats (student-chat.js): groups for a class or for hifdh, like a WhatsApp group. The Dean makes them and chooses who is in them; students read and write.
 * Add  <script src="js/student-chat.js" defer></script>  to dashboard.html. When the student is signed in, a "Group chats" button appears at the bottom right.
 * Reads the ID and code the page keeps in sessionStorage ('hs') and calls the school server (API_URL, defined by the page). Everything from the server is shown as plain
 * text, never as HTML. The server decides who can be added, refuses links, and the Dean and Owner can read and moderate every group (backend/StudentChats.gs). */
(function () {
  function creds() { try { var v = JSON.parse(sessionStorage.getItem('hs') || 'null'); return v && v.id && v.code ? v : null; } catch (e) { return null; } }
  function apiUrl() { try { return typeof API_URL === 'string' ? API_URL : ''; } catch (e) { return ''; } }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k]; else if (k === 'class') n.className = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]); else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  var CSS =
    '.sch-fab{position:fixed;right:16px;bottom:76px;z-index:60;display:none;align-items:center;gap:8px;padding:12px 18px;border:0;border-radius:999px;background:#094570;color:#fff;font:600 15px inherit;font-family:inherit;box-shadow:0 6px 20px rgba(8,47,82,.28);cursor:pointer}' +
    '.sch-fab.on{display:inline-flex}.sch-ov{position:fixed;inset:0;z-index:100;background:rgba(8,47,82,.45);display:flex;align-items:flex-end;justify-content:center}' +
    '.sch-p{background:#fff;color:#082f52;width:100%;max-width:640px;height:92vh;display:flex;flex-direction:column;border-radius:20px 20px 0 0;font-family:inherit;font-size:15px;line-height:1.45}' +
    '.sch-h{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid #e3ecf3}.sch-h h2{margin:0;font-size:18px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.sch-b{flex:1;overflow:auto;padding:12px 16px}.sch-btn{border:0;border-radius:12px;padding:10px 16px;background:#094570;color:#fff;font:600 14.5px inherit;font-family:inherit;cursor:pointer}' +
    '.sch-btn.alt{background:#e9f2fa;color:#082f52}.sch-btn.bad{background:#fde8e8;color:#9b1c1c}.sch-btn[disabled]{opacity:.6}.sch-btn.sm{padding:6px 12px;font-size:13px}' +
    '.sch-row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 14px;border:1px solid #d6e3ee;border-radius:14px;margin:8px 0;background:#fff;cursor:pointer;width:100%;text-align:left;font:inherit;color:inherit}' +
    '.sch-row b{display:block}.sch-mut{color:#5b7084;font-size:13px}.sch-pill{font-size:11.5px;font-weight:700;border-radius:999px;padding:2px 9px;background:#e9f2fa}' +
    '.sch-err{color:#9b1c1c;font-weight:600;margin:8px 0}.sch-lock{background:#fff4e5;border:1px solid #f0c987;border-radius:14px;padding:14px;margin:12px 0}' +
    '.sch-msg{max-width:82%;margin:6px 0;padding:8px 12px;border-radius:14px;background:#eef4f9;word-wrap:break-word;white-space:pre-wrap}.sch-msg.me{margin-left:auto;background:#d9ecfb}' +
    '.sch-msg .n{font-size:12px;font-weight:700;color:#094570;display:block}.sch-msg .t{font-size:11px;color:#5b7084;display:block;margin-top:2px}.sch-msg.gone{font-style:italic;color:#5b7084;background:#f4f6f8}' +
    '.sch-in{display:flex;gap:8px;padding:10px 12px;border-top:1px solid #e3ecf3}.sch-in textarea{flex:1;border:1px solid #c6d6e4;border-radius:12px;padding:10px;font:inherit;resize:none;height:44px;box-sizing:border-box}' +
    '.sch-f label{display:block;font-weight:600;font-size:13.5px;margin:12px 0 4px}.sch-f input[type=text]{width:100%;box-sizing:border-box;border:1px solid #c6d6e4;border-radius:10px;padding:10px;font:inherit}' +
    '.sch-pick{max-height:240px;overflow:auto;border:1px solid #c6d6e4;border-radius:10px;padding:6px 10px}.sch-pick label{display:flex;gap:8px;align-items:center;font-weight:400;margin:6px 0}' +
    '.sch-mem{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-top:1px solid #e3ecf3}';
  var S = { ov: null, panel: null, view: 'list', data: null, group: null, open: null, people: null, canHifdh: true, kind: 'class', pick: [], name: '', draft: '', busy: false, err: '', timer: null, v: '' };

  function call(action, extra) {
    var c = creds(), url = apiUrl();
    if (!c) return Promise.resolve({ ok: false, error: 'Please sign in first.' });
    if (!url) return Promise.resolve({ ok: false, error: 'Group chats need the live school server.' });
    var body = { action: action, id: c.id, code: c.code };
    Object.keys(extra || {}).forEach(function (k) { body[k] = extra[k]; });
    return fetch(url, { method: 'POST', body: JSON.stringify(body) }).then(function (r) { return r.json(); }).catch(function () { return { ok: false, error: 'Could not reach the school server. Please try again.' }; });
  }
  function stop() { if (S.timer) { clearInterval(S.timer); S.timer = null; } }
  function close() { stop(); if (S.ov) { S.ov.remove(); S.ov = null; } }
  function hm(t) { var m = /T(\d{2}):(\d{2})/.exec(String(t || '')); if (!m) return ''; var h = +m[1], ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12; return h + ':' + m[2] + ' ' + ap; }
  function day(t) { return String(t || '').slice(0, 10); }

  function shell(title, back, kids) {
    var head = el('div', { 'class': 'sch-h' }, [back ? el('button', { 'class': 'sch-btn alt sm', type: 'button', text: '←', 'aria-label': 'Back', onclick: back }) : null, el('h2', { text: title }), el('button', { 'class': 'sch-btn alt sm', type: 'button', text: 'Close', onclick: close })]);
    S.panel.innerHTML = ''; S.panel.appendChild(head); kids.forEach(function (k) { S.panel.appendChild(k); });
  }
  function errNode() { return S.err ? el('div', { 'class': 'sch-err', text: S.err }) : null; }

  /* ---------- list ---------- */
  function showList() {
    stop(); S.view = 'list'; S.err = '';
    shell('Group chats', null, [el('div', { 'class': 'sch-b', text: 'Loading…' })]);
    call('sc_list').then(function (d) {
      if (!d.ok) { S.err = d.error || 'Could not load.'; return shell('Group chats', null, [el('div', { 'class': 'sch-b' }, [d.locked ? el('div', { 'class': 'sch-lock', text: S.err }) : errNode()])]); }
      S.data = d;
      var kids = [el('p', { 'class': 'sch-mut', text: 'Groups for your class and for hifdh. The Dean makes the groups and chooses who is in them. Staff can read every group, so keep it respectful and about learning.' })];
      if (!d.groups.length) kids.push(el('p', { 'class': 'sch-mut', text: 'You are not in a group yet. The Dean will add you.' }));
      d.groups.forEach(function (g) {
        kids.push(el('button', { 'class': 'sch-row', type: 'button', onclick: function () { showChat(g.GroupID); } }, [el('span', {}, [el('b', { text: g.Name }), el('span', { 'class': 'sch-mut', text: g.Members + ' people' + (g.Level ? ' · ' + g.Level : '') })]), el('span', { 'class': 'sch-pill', text: g.Kind === 'hifdh' ? 'Hifdh' : 'Class' })]));
      });
      shell('Group chats', null, [el('div', { 'class': 'sch-b' }, kids)]);
    });
  }

  /* ---------- chat ---------- */
  function showChat(gid) {
    stop(); S.view = 'chat'; S.err = ''; S.group = gid; S.v = ''; S.draft = '';
    shell('Loading…', showList, [el('div', { 'class': 'sch-b' })]);
    call('sc_open', { groupId: gid }).then(function (d) {
      if (!d.ok) { S.err = d.error || 'Could not open the group.'; return shell('Group', showList, [el('div', { 'class': 'sch-b' }, [errNode()])]); }
      S.open = d; S.v = d.v; drawChat(true);
      S.timer = setInterval(poll, 8000);
    });
  }
  function poll() {
    if (document.hidden || S.view !== 'chat' || S.busy) return;
    call('sc_poll', { groupId: S.group, v: S.v }).then(function (d) {
      if (!d.ok) { if (d.error) { S.err = d.error; stop(); } return; }
      if (d.same) return;
      var keep = document.getElementById('schText'); S.draft = keep ? keep.value : S.draft;
      S.open = d; S.v = d.v; drawChat(false);
    });
  }
  function drawChat(scroll) {
    var d = S.open, me = d.me, box = el('div', { 'class': 'sch-b', id: 'schBox' }), last = '';
    if (!d.messages.length) box.appendChild(el('p', { 'class': 'sch-mut', text: 'No messages yet. Say assalaamu alaykum.' }));
    d.messages.forEach(function (m) {
      if (day(m.Created) !== last) { last = day(m.Created); box.appendChild(el('div', { 'class': 'sch-mut', style: 'text-align:center;margin:10px 0', text: last })); }
      var mine = m.StudentID === me, kids = [];
      if (m.Removed) kids.push(el('span', { text: 'This message was removed.' }));
      else {
        if (!mine) kids.push(el('span', { 'class': 'n', text: m.Name }));
        kids.push(el('span', { text: m.Body }));
      }
      var t = el('span', { 'class': 't' }, [hm(m.Created) + ' ']);
      if (!m.Removed && mine) t.appendChild(el('a', { href: '#', text: 'Delete', onclick: function (e) { e.preventDefault(); call('sc_delmsg', { msgId: m.MsgID }).then(function (r) { if (r.ok) { S.open = r; S.v = r.v; drawChat(false); } else { S.err = r.error; drawChat(false); } }); } }));
      kids.push(t);
      box.appendChild(el('div', { 'class': 'sch-msg' + (mine ? ' me' : '') + (m.Removed ? ' gone' : '') }, kids));
    });
    var ta = el('textarea', { id: 'schText', maxlength: '600', placeholder: 'Write a message', rows: '1' }); ta.value = S.draft || '';
    var send = el('button', { 'class': 'sch-btn', type: 'button', text: 'Send', onclick: function () {
      var body = ta.value.trim(); if (!body || S.busy) return; S.busy = true; send.disabled = true;
      call('sc_send', { groupId: S.group, body: body }).then(function (r) { S.busy = false; if (r.ok) { S.err = ''; S.draft = ''; S.open = r; S.v = r.v; } else { S.err = r.error || 'Could not send.'; S.draft = body; } drawChat(true); });
    } });
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send.click(); } });
    shell(d.group.Name, showList, [box]);
    S.panel.querySelector('.sch-h').insertBefore(el('button', { 'class': 'sch-btn alt sm', type: 'button', text: 'Group info', onclick: showInfo }), S.panel.querySelector('.sch-h').lastChild);
    if (S.err) S.panel.appendChild(el('div', { 'class': 'sch-err', style: 'padding:0 16px', text: S.err }));
    S.panel.appendChild(el('div', { 'class': 'sch-in' }, [ta, send]));
    if (scroll) box.scrollTop = box.scrollHeight;
  }

  /* ---------- group info (read only: only the Dean changes groups) ---------- */
  function showInfo() {
    stop(); S.view = 'info';
    var d = S.open, g = d.group, kids = [el('p', { 'class': 'sch-mut', text: (g.Kind === 'hifdh' ? 'Hifdh group' : 'Class group') + (g.Level ? ' · ' + g.Level : '') + ' · made by ' + g.Creator }),
      el('p', { 'class': 'sch-mut', text: 'Only the Dean adds or removes people. Staff can read every group, so keep it respectful and about learning. Links cannot be sent.' }), el('h3', { text: d.members.length + ' people' })];
    d.members.forEach(function (m) { kids.push(el('div', { 'class': 'sch-mem' }, [el('span', { text: m.name + (m.id === d.me ? ' (you)' : '') })])); });
    shell('Group info', function () { showChat(S.group); }, [el('div', { 'class': 'sch-b' }, kids)]);
  }

  function openPanel() {
    if (S.ov) return;
    S.ov = el('div', { 'class': 'sch-ov', role: 'dialog', 'aria-modal': 'true', onclick: function (e) { if (e.target === S.ov) close(); } });
    S.panel = el('div', { 'class': 'sch-p' }); S.ov.appendChild(S.panel); document.body.appendChild(S.ov); showList();
  }
  function init() {
    if (!/dashboard(\.html)?$/.test(window.location.pathname) || /-dashboard/.test(window.location.pathname)) return;
    var st = el('style', { text: CSS }); document.head.appendChild(st);
    var fab = el('button', { 'class': 'sch-fab', type: 'button', text: 'Group chats', onclick: openPanel }); document.body.appendChild(fab);
    setInterval(function () { fab.classList.toggle('on', !!creds()); }, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
