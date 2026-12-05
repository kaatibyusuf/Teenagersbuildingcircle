/* Profile photo for the student portals (student-photo.js).
 * A page sets window.PHOTO_CFG = { programme: 'madrasah' | 'academy' | 'skills', key: 'the sessionStorage key holding {id, code}' }.
 * Avatars register with StudentPhoto.attach(element); the photo is a small square JPEG kept on the server (Photos.gs) and cached in this browser. */
(function () {
  'use strict';
  var cfg = window.PHOTO_CFG || {}, avatars = [], photo = '', inp = null;
  function creds() { try { return JSON.parse(sessionStorage.getItem(cfg.key || 'hs') || 'null'); } catch (e) { return null; } }
  function api() { try { return typeof API_URL === 'string' ? API_URL : ''; } catch (e) { return ''; } }
  function ck(id) { return 'hs-photo-' + String(id).toUpperCase(); }
  function remember(id, v) { try { if (v) localStorage.setItem(ck(id), v); else localStorage.removeItem(ck(id)); } catch (e) {} }
  function recall(id) { try { return localStorage.getItem(ck(id)) || ''; } catch (e) { return ''; } }
  function call(act, extra) {
    var c = creds(); if (!c || !api()) return Promise.resolve(null);
    return fetch(api(), { method: 'POST', body: JSON.stringify(Object.assign({ action: act, programme: cfg.programme || 'madrasah', id: c.id, code: c.code }, extra || {})) }).then(function (r) { return r.json(); });
  }
  function paint() {
    avatars.forEach(function (a) {
      if (!a.isConnected) return;
      if (photo && /^data:image\/jpeg;base64,/.test(photo)) {
        if (!a.hasAttribute('data-ini')) a.setAttribute('data-ini', a.textContent);
        a.textContent = ''; a.style.backgroundImage = 'url("' + photo + '")'; a.classList.add('has-photo');
      } else if (a.classList.contains('has-photo')) {
        a.style.backgroundImage = ''; a.classList.remove('has-photo'); a.textContent = a.getAttribute('data-ini') || '';
      }
    });
  }
  function toast(msg) {
    var t = document.createElement('div'); t.setAttribute('role', 'status'); t.textContent = msg;
    t.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:#062F4D;color:#fff;padding:12px 18px;border-radius:12px;font-size:14px;z-index:9999;max-width:90vw';
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3500);
  }
  function square(file) {                       // centre-crop to a square and shrink until it fits
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var s = Math.min(im.width, im.height), sx = (im.width - s) / 2, sy = (im.height - s) / 2, out = '';
        [240, 200, 160].some(function (size) {
          var c = document.createElement('canvas'); c.width = c.height = size; var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
          g.drawImage(im, sx, sy, s, s, 0, 0, size, size);
          return [0.85, 0.7, 0.55].some(function (q) { out = c.toDataURL('image/jpeg', q); return out.length <= 40000; });
        });
        URL.revokeObjectURL(url); out.length <= 42000 ? res(out) : rej(new Error('big'));
      };
      im.onerror = function () { URL.revokeObjectURL(url); rej(new Error('bad')); };
      im.src = url;
    });
  }
  function choose() {
    if (!inp) { inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.hidden = true; document.body.appendChild(inp);
      inp.addEventListener('change', function () {
        var f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
        square(f).then(function (data) {
          var c = creds(); photo = data; paint(); if (c) remember(c.id, data);
          return call('photo_set', { photo: data }).then(function (d) { toast(d && d.ok === false ? (d.error || 'Could not save the photo.') : 'Profile photo updated.'); });
        }).catch(function () { toast('That photo could not be used. Please choose another.'); });
      }); }
    inp.click();
  }
  window.StudentPhoto = {
    attach: function (el) { if (el && avatars.indexOf(el) < 0) avatars.push(el); paint(); },
    paint: paint,
    choose: choose,
    load: function () {
      var c = creds(); if (!c) return; photo = recall(c.id); paint();
      call('photo_get').then(function (d) { if (d && d.ok) { photo = d.photo || ''; remember(c.id, photo); paint(); } }).catch(function () {});
    }
  };
})();
