/* Himaayah Schools staff ID card (CR80, portrait for a lanyard, 300 dpi, 3 mm bleed).
 *
 *   StaffID.mount(el, { name, title, dept, staffId, appointed: '2026-12-01', verifyUrl, photo, signedBy })
 *
 * Issue date is the appointment date and the card expires one year after it. Pass issued / expires only to override.
 * Draws the front and back on canvases, lets the holder add a passport photo, and offers three downloads:
 *   - Front PNG and Back PNG: 638 x 1011 px (53.98 x 85.60 mm at 300 dpi), rounded corners, 300 dpi marked in the file.
 *   - Print PDF: both sides on separate pages, 59.98 x 91.6 mm with 3 mm bleed and a trim box.
 * Browsers cannot export CMYK, so the files are RGB. Ask the printer to convert to CMYK from the PDF.
 * Needs js/qrcode.js loaded first. The logo is read from logo.png in the site root, the file the site already uses.
 * Brand colours come from the site: deep #062F4D, ink #094570, sky #85CCFF, sand #E8D3A2. Flat colours only.
 */
(function (root) {
  'use strict';
  var W = 638, H = 1011, BLEED = 35;                                 // trim size in px at 300 dpi, 3 mm bleed
  var C = { deep: '#062F4D', ink: '#094570', star: '#0B3D61', sky: '#85CCFF', skyD: '#2D7DA3', gold: '#C9A961', sand: '#E8D3A2', ivory: '#F6F4EE', ivStar: '#ECE6D6', chip: '#DCE4EE', text: '#0E2A3D', mute: '#4A6275', line: '#CBD5DF', white: '#FFFFFF' };
  var SITE = { web: 'www.himaayahschools.com', phone: '+234 704 722 6487', email: 'hello@himaayahschools.com', place: 'Ado-Ekiti, Ekiti State, Nigeria', street: '[Street address]', tagline: 'Deen · Knowledge · Skill' };
  var SERIF = '"Fraunces", Georgia, serif', SANS = 'Inter, "Helvetica Neue", Arial, sans-serif';
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], logoP = null;

  function loadLogo() {
    if (!logoP) logoP = new Promise(function (res) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { res(null); }; i.src = 'logo.png'; });
    return logoP;
  }
  function fontsReady() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.all(['700 40px Fraunces', '600 20px Inter', '500 20px Inter', '700 20px Inter', 'italic 500 20px Inter'].map(function (f) { return document.fonts.load(f); })).catch(function () {});
  }
  function dates(d) {                                           // issue = appointment date, expiry = one year later
    var out = { issued: d.issued || '', expires: d.expires || '' }, m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d.appointed || ''));
    if (m) {
      var y = +m[1], mo = +m[2], da = +m[3], pad = function (n) { return ('0' + n).slice(-2); };
      if (!out.issued) out.issued = pad(da) + ' ' + MON[mo - 1] + ' ' + y;
      if (!out.expires) { var e = new Date(Date.UTC(y + 1, mo - 1, da)); if (e.getUTCMonth() !== mo - 1) e = new Date(Date.UTC(y + 1, mo - 1, 28)); out.expires = pad(e.getUTCDate()) + ' ' + MON[e.getUTCMonth()] + ' ' + e.getUTCFullYear(); }
    }
    return out;
  }
  function rr(x, X, Y, w, h, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }
  function txt(x, s, X, Y, font, color, o) {
    o = o || {}; x.font = font; x.fillStyle = color; x.textAlign = o.align || 'left'; x.textBaseline = 'alphabetic';
    if ('letterSpacing' in x) x.letterSpacing = (o.ls || 0) + 'px';
    if (o.max) { var w = x.measureText(s).width; if (w > o.max) { var m = /(\d+)px/.exec(font); x.font = font.replace(/\d+px/, Math.max(11, Math.floor(m[1] * o.max / w)) + 'px'); } }
    x.fillText(s, X, Y); if ('letterSpacing' in x) x.letterSpacing = '0px';
  }
  function wrap(x, s, font, maxW, maxLines) {
    x.font = font; var words = String(s).split(/\s+/).filter(Boolean), lines = [], cur = '';
    words.forEach(function (w) { var t = cur ? cur + ' ' + w : w; if (x.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; } });
    if (cur) lines.push(cur); return lines.slice(0, maxLines);
  }
  function cover(x, img, X, Y, w, h) { var s = Math.max(w / img.width, h / img.height), sw = w / s, sh = h / s; x.drawImage(img, (img.width - sw) / 2, (img.height - sh) * 0.15, sw, sh, X, Y, w, h); }
  function qr(x, text, X, Y, size) {
    var q = root.qrcode(0, 'M'); q.addData(text); q.make(); var n = q.getModuleCount(), s = size / n;
    x.fillStyle = C.deep; for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) x.fillRect(Math.round(X + c * s), Math.round(Y + r * s), Math.ceil(s), Math.ceil(s));
  }
  /* geometric eight-pointed star lattice, the same on both sides */
  function stars(x, color, cx, cy, radius, step) {
    x.save(); x.beginPath(); x.arc(cx, cy, radius, 0, Math.PI * 2); x.clip(); x.strokeStyle = color; x.lineWidth = 1.6;
    for (var gx = cx - radius; gx <= cx + radius; gx += step) for (var gy = cy - radius; gy <= cy + radius; gy += step) {
      var h = step * 0.36; [0, Math.PI / 4].forEach(function (a) { x.save(); x.translate(gx, gy); x.rotate(a); x.strokeRect(-h, -h, 2 * h, 2 * h); x.restore(); });
    }
    x.restore();
  }
  function logoMark(x, logo, cx, Y, size, ring) {
    var X = cx - size / 2;
    if (logo) { x.save(); rr(x, X, Y, size, size, size * 0.2); x.clip(); x.drawImage(logo, X, Y, size, size); x.restore(); rr(x, X, Y, size, size, size * 0.2); x.lineWidth = 3; x.strokeStyle = ring; x.stroke(); }
    else { rr(x, X, Y, size, size, size * 0.2); x.setLineDash([8, 6]); x.lineWidth = 3; x.strokeStyle = ring; x.stroke(); x.setLineDash([]); if (size > 70) txt(x, 'LOGO', cx, Y + size / 2 + 6, '600 16px ' + SANS, ring, { align: 'center', ls: 2 }); }
  }
  function slot(x, color, fill) { rr(x, W / 2 - 56, 26, 112, 22, 11); x.fillStyle = fill; x.fill(); x.lineWidth = 2; x.strokeStyle = color; x.stroke(); }
  function wordmark(x, cy, dark) {
    txt(x, 'HIMAAYAH', W / 2, cy, '700 44px ' + SERIF, dark ? C.deep : C.white, { align: 'center', ls: 5 });
    txt(x, 'SCHOOLS', W / 2, cy + 34, '500 19px ' + SANS, dark ? C.ink : C.sky, { align: 'center', ls: 14 });
    x.fillStyle = C.gold; x.fillRect(W / 2 - 40, cy + 54, 80, 3);
  }
  function wave(x, y0, y1, fillTop, fillColor) {                  // an S curve across the card, filled above or below
    var B = BLEED; x.beginPath(); x.moveTo(-B, y0); x.bezierCurveTo(W * 0.28, y0 + 90, W * 0.62, y1 - 90, W + B, y1);
    if (fillTop) { x.lineTo(W + B, -B); x.lineTo(-B, -B); } else { x.lineTo(W + B, H + B); x.lineTo(-B, H + B); }
    x.closePath(); x.fillStyle = fillColor; x.fill();
    x.beginPath(); x.moveTo(-B, y0); x.bezierCurveTo(W * 0.28, y0 + 90, W * 0.62, y1 - 90, W + B, y1); x.lineWidth = 5; x.strokeStyle = C.gold; x.stroke();
  }
  function icon(x, kind, cx, cy, color) {
    x.save(); x.strokeStyle = color; x.fillStyle = color; x.lineWidth = 2.4; x.lineCap = 'round'; x.lineJoin = 'round';
    if (kind === 'pin') { x.beginPath(); x.arc(cx, cy - 3, 8, Math.PI * 0.85, Math.PI * 2.15); x.lineTo(cx, cy + 13); x.closePath(); x.stroke(); x.beginPath(); x.arc(cx, cy - 3, 3, 0, 7); x.fill(); }
    else if (kind === 'mail') { x.strokeRect(cx - 11, cy - 8, 22, 16); x.beginPath(); x.moveTo(cx - 11, cy - 8); x.lineTo(cx, cy + 2); x.lineTo(cx + 11, cy - 8); x.stroke(); }
    else if (kind === 'web') { x.beginPath(); x.arc(cx, cy, 11, 0, 7); x.stroke(); x.beginPath(); x.ellipse(cx, cy, 5, 11, 0, 0, 7); x.stroke(); x.beginPath(); x.moveTo(cx - 11, cy); x.lineTo(cx + 11, cy); x.stroke(); }
    else if (kind === 'phone') { rr(x, cx - 7, cy - 11, 14, 22, 3); x.stroke(); x.beginPath(); x.moveTo(cx - 2, cy + 7); x.lineTo(cx + 2, cy + 7); x.stroke(); }
    else if (kind === 'warn') { x.beginPath(); x.arc(cx, cy, 15, 0, 7); x.stroke(); x.fillRect(cx - 1.5, cy - 8, 3, 10); x.beginPath(); x.arc(cx, cy + 8, 2, 0, 7); x.fill(); }
    x.restore();
  }
  function avatar(x, px, py, pw, ph) {
    x.fillStyle = '#C5D1E1'; x.fillRect(px, py, pw, ph); x.fillStyle = '#7F93AF';
    x.beginPath(); x.arc(px + pw / 2, py + ph * 0.40, pw * 0.17, 0, 7); x.fill();
    x.beginPath(); x.moveTo(px + pw * 0.17, py + ph + 2); x.quadraticCurveTo(px + pw * 0.19, py + ph * 0.68, px + pw / 2, py + ph * 0.66); x.quadraticCurveTo(px + pw * 0.81, py + ph * 0.68, px + pw * 0.83, py + ph + 2); x.closePath(); x.fill();
  }

  /* ---- front ---- */
  function front(x, d, logo, photo) {
    var B = BLEED; x.fillStyle = C.ivory; x.fillRect(-B, -B, W + 2 * B, H + 2 * B);
    wave(x, 500, 400, true, C.deep);
    stars(x, C.star, W, 0, 360, 92);
    slot(x, C.sky, C.deep);
    logoMark(x, logo, W / 2, 66, 92, C.sky);
    wordmark(x, 214, false);
    var ps = 288, px = (W - ps) / 2, py = 300;
    rr(x, px - 10, py - 10, ps + 20, ps + 20, 44); x.fillStyle = C.ivory; x.fill();
    x.save(); rr(x, px, py, ps, ps, 34); x.clip(); if (photo) cover(x, photo, px, py, ps, ps); else avatar(x, px, py, ps, ps); x.restore();
    var lines = wrap(x, d.name || '[Full name]', '700 46px ' + SERIF, 560, 2), ny = 654;
    if (lines.length === 2) ny = 640;
    lines.forEach(function (ln, i) { txt(x, ln, W / 2, ny + i * 52, '700 46px ' + SERIF, C.deep, { align: 'center', max: 560 }); });
    var cy = ny + (lines.length - 1) * 52 + 54;
    var t = String(d.title || '[Designation]').toUpperCase(); x.font = '600 21px ' + SANS; if ('letterSpacing' in x) x.letterSpacing = '3px';
    var tw = Math.min(560, x.measureText(t).width + 56); if ('letterSpacing' in x) x.letterSpacing = '0px';
    rr(x, (W - tw) / 2, cy - 28, tw, 44, 22); x.fillStyle = C.chip; x.fill();
    txt(x, t, W / 2, cy + 2, '600 21px ' + SANS, C.deep, { align: 'center', ls: 3, max: 520 });
    txt(x, d.dept || '[Department]', W / 2, cy + 52, '500 22px ' + SANS, C.text, { align: 'center', max: 540 });
    x.fillStyle = C.line; x.fillRect(80, cy + 80, W - 160, 2);
    txt(x, 'Staff ID', W / 2, cy + 112, '500 17px ' + SANS, C.mute, { align: 'center' });
    var id = d.staffId || '[Staff ID]'; x.font = '700 28px ' + SANS; var iw = Math.min(420, x.measureText(id).width + 70);
    rr(x, (W - iw) / 2, cy + 126, iw, 48, 14); x.fillStyle = C.chip; x.fill();
    txt(x, id, W / 2, cy + 160, '700 28px ' + SANS, C.deep, { align: 'center', ls: 2, max: iw - 30 });
    wave(x, 952, 936, false, C.deep);
    txt(x, SITE.tagline, W / 2, 988, 'italic 500 19px ' + SANS, C.white, { align: 'center', ls: 1 });
  }

  /* ---- back ---- */
  function back(x, d, logo) {
    var B = BLEED, dt = dates(d); x.fillStyle = C.ivory; x.fillRect(-B, -B, W + 2 * B, H + 2 * B);
    stars(x, C.ivStar, W, 0, 330, 92);
    slot(x, C.line, C.white);
    logoMark(x, logo, W / 2, 70, 84, C.deep);
    wordmark(x, 212, true);
    x.fillStyle = C.gold; x.fillRect(48, 308, 5, 34);
    txt(x, 'Staff Identification', 70, 336, '700 30px ' + SERIF, C.deep);
    wrap(x, 'The bearer of this card is an official staff member of Himaayah Schools, authorised to carry out duties within the school’s programmes and operations.', '500 18px ' + SANS, 530, 4)
      .forEach(function (ln, i) { txt(x, ln, 48, 378 + i * 27, '500 18px ' + SANS, C.text); });
    x.fillStyle = C.line; x.fillRect(48, 494, W - 96, 2);
    var rows = [['pin', 'Himaayah Schools', SITE.street, SITE.place], ['mail', SITE.email], ['web', SITE.web], ['phone', SITE.phone]], y = 536;
    rows.forEach(function (r, i) {
      var yy = y + i * 50 + (i > 0 ? 40 : 0); icon(x, r[0], 66, yy - 6, C.deep);
      if (r[0] === 'pin') { txt(x, r[1], 100, yy - 6, '700 18px ' + SANS, C.deep); txt(x, r[2], 100, yy + 18, '500 16px ' + SANS, C.text, { max: 290 }); txt(x, r[3], 100, yy + 40, '500 16px ' + SANS, C.text, { max: 290 }); }
      else txt(x, r[1], 100, yy - 2, '500 17px ' + SANS, C.text, { max: 260 });
    });
    var qs = 150, qx = W - 48 - qs - 14, qy = 520;
    rr(x, qx - 14, qy - 14, qs + 28, qs + 56, 16); x.fillStyle = C.white; x.fill(); x.lineWidth = 3; x.strokeStyle = C.gold; x.stroke();
    if (d.verifyUrl) qr(x, d.verifyUrl, qx, qy, qs); else { x.setLineDash([7, 5]); x.lineWidth = 2; x.strokeStyle = C.skyD; x.strokeRect(qx, qy, qs, qs); x.setLineDash([]); txt(x, 'QR', qx + qs / 2, qy + qs / 2 + 8, '600 24px ' + SANS, C.skyD, { align: 'center', ls: 4 }); }
    txt(x, 'Verify Staff', qx + qs / 2, qy + qs + 28, '700 16px ' + SANS, C.deep, { align: 'center' });
    x.fillStyle = C.line; x.fillRect(48, 744, W - 96, 2);
    txt(x, 'Date of Issue', 48, 786, '500 16px ' + SANS, C.mute); txt(x, dt.issued || '[Date of issue]', 48, 814, '700 20px ' + SANS, C.deep);
    txt(x, 'Expiry Date', 48, 856, '500 16px ' + SANS, C.mute); txt(x, dt.expires || '[Expiry date]', 48, 884, '700 20px ' + SANS, C.deep);
    x.fillStyle = C.line; x.fillRect(250, 770, 2, 120);
    x.fillStyle = C.deep; x.fillRect(284, 850, 306, 2);
    txt(x, 'Authorised Signature', 437, 876, '700 16px ' + SANS, C.deep, { align: 'center' });
    txt(x, d.signedBy || '[Name, title]', 437, 898, '500 14px ' + SANS, C.mute, { align: 'center', max: 300 });
    wave(x, 952, 936, false, C.deep);
    icon(x, 'warn', 64, 982, C.sand);
    txt(x, 'If found, please return to Himaayah Schools.', 96, 988, '500 18px ' + SANS, C.white, { max: 500 });
  }

  /* ---- canvases and files ---- */
  function draw(kind, d, logo, photo, withBleed) {
    var cv = document.createElement('canvas'), b = withBleed ? BLEED : 0; cv.width = W + 2 * b; cv.height = H + 2 * b;
    var x = cv.getContext('2d'); x.translate(b, b);
    if (!withBleed) { rr(x, 0, 0, W, H, 38); x.clip(); }
    (kind === 'front' ? front : back)(x, d, logo, photo); return cv;
  }
  function crc32(a) { var t = crc32.t || (crc32.t = (function () { var T = [], c, n, k; for (n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; } return T; })()), c = 0xFFFFFFFF; for (var i = 0; i < a.length; i++) c = t[(c ^ a[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function pngWithDpi(cv) {                                     // adds the pHYs chunk (300 dpi = 11811 px per metre)
    var bin = atob(cv.toDataURL('image/png').split(',')[1]), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    var chunk = new Uint8Array(21), dv = new DataView(chunk.buffer); dv.setUint32(0, 9); chunk.set([112, 72, 89, 115], 4); dv.setUint32(8, 11811); dv.setUint32(12, 11811); chunk[16] = 1; dv.setUint32(17, crc32(chunk.subarray(4, 17)));
    var out = new Uint8Array(u.length + 21); out.set(u.subarray(0, 33)); out.set(chunk, 33); out.set(u.subarray(33), 54); return new Blob([out], { type: 'image/png' });
  }
  function makePdf(fc, bc) {                                    // two pages, one JPEG each, with a trim box
    var pw = (W + 2 * BLEED) / 300 * 72, ph = (H + 2 * BLEED) / 300 * 72, tb = BLEED / 300 * 72, parts = [], offs = [], len = 0;
    function add(s) { var b = typeof s === 'string' ? Uint8Array.from(s, function (c) { return c.charCodeAt(0) & 255; }) : s; parts.push(b); len += b.length; }
    function jpg(cv) { var bin = atob(cv.toDataURL('image/jpeg', 0.95).split(',')[1]), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
    var im = [jpg(fc), jpg(bc)], box = '[0 0 ' + pw.toFixed(2) + ' ' + ph.toFixed(2) + ']', trim = '[' + tb.toFixed(2) + ' ' + tb.toFixed(2) + ' ' + (pw - tb).toFixed(2) + ' ' + (ph - tb).toFixed(2) + ']';
    var cs = 'q ' + pw.toFixed(2) + ' 0 0 ' + ph.toFixed(2) + ' 0 0 cm /Im Do Q';
    add('%PDF-1.4\n');
    offs[1] = len; add('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    offs[2] = len; add('2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n');
    offs[3] = len; add('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox ' + box + ' /TrimBox ' + trim + ' /Resources << /XObject << /Im 5 0 R >> >> /Contents 7 0 R >>\nendobj\n');
    offs[4] = len; add('4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox ' + box + ' /TrimBox ' + trim + ' /Resources << /XObject << /Im 6 0 R >> >> /Contents 7 0 R >>\nendobj\n');
    [0, 1].forEach(function (i) { offs[5 + i] = len; add((5 + i) + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + fc.width + ' /Height ' + fc.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im[i].length + ' >>\nstream\n'); add(im[i]); add('\nendstream\nendobj\n'); });
    offs[7] = len; add('7 0 obj\n<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream\nendobj\n');
    var xr = len; add('xref\n0 8\n0000000000 65535 f \n'); for (var i = 1; i < 8; i++) add(('0000000000' + offs[i]).slice(-10) + ' 00000 n \n');
    add('trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n' + xr + '\n%%EOF');
    return new Blob(parts, { type: 'application/pdf' });
  }
  function save(blob, name) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
  function slug(s) { return String(s || 'staff').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'staff'; }
  function render(d, photo) { return Promise.all([loadLogo(), fontsReady()]).then(function (v) { return { f: draw('front', d, v[0], photo, false), b: draw('back', d, v[0], photo, false), logo: v[0] }; }); }

  /* ---- the widget a portal drops in ---- */
  function mount(el, d) {
    d = d || {}; var photo = null;
    el.innerHTML = '<div class="sid"><div class="sid-sides"><figure><figcaption>Front</figcaption><div class="sid-f"></div></figure><figure><figcaption>Back</figcaption><div class="sid-b"></div></figure></div>' +
      '<div class="sid-act"><label class="sid-btn"><input type="file" accept="image/*" class="sid-ph" hidden>Add passport photo</label><button type="button" class="sid-btn" data-k="f">Download front (PNG)</button><button type="button" class="sid-btn" data-k="b">Download back (PNG)</button><button type="button" class="sid-btn sid-main" data-k="p">Download print PDF</button></div>' +
      '<p class="sid-note">Files are 300 dpi, CR80 portrait (53.98 × 85.6 mm). The PDF has 3 mm bleed. Printers should convert to CMYK from the PDF.</p></div>';
    var F = el.querySelector('.sid-f'), B = el.querySelector('.sid-b');
    function paint() { render(d, photo).then(function (r) { [[F, r.f], [B, r.b]].forEach(function (p) { p[0].innerHTML = ''; p[1].style.cssText = 'width:100%;height:auto;display:block'; p[0].appendChild(p[1]); }); }); }
    if (d.photo) { var im = new Image(); im.crossOrigin = 'anonymous'; im.onload = function () { photo = im; paint(); }; im.onerror = paint; im.src = d.photo; } else paint();
    el.querySelector('.sid-ph').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0]; if (!f) return; var fr = new FileReader();
      fr.onload = function () { var im = new Image(); im.onload = function () { photo = im; paint(); }; im.src = fr.result; }; fr.readAsDataURL(f);
    });
    el.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-k]'); if (!b) return; var k = b.dataset.k, n = slug(d.name) + '-himaayah-id';
      Promise.all([loadLogo(), fontsReady()]).then(function (v) {
        if (k === 'f') save(pngWithDpi(draw('front', d, v[0], photo, false)), n + '-front.png');
        else if (k === 'b') save(pngWithDpi(draw('back', d, v[0], photo, false)), n + '-back.png');
        else save(makePdf(draw('front', d, v[0], photo, true), draw('back', d, v[0], photo, true)), n + '-print.pdf');
      });
    });
  }

  root.StaffID = { mount: mount, render: render, draw: draw, dates: dates, size: { w: W, h: H, bleed: BLEED } };
})(window);
