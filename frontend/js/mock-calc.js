/* Himaayah UTME mock: a basic calculator for the exam screen.
   Shows a "Calculator" button only while a paper is running (the page puts the class pm-run on <html>), and hides it again afterwards.
   No library, no network. The sum is worked out by a small parser of its own, never eval. */
(function () {
  if (window.__pmCalc) return; window.__pmCalc = 1;
  var css = '' +
    '.pmc-btn{position:fixed;inset-inline-end:14px;bottom:calc(86px + env(safe-area-inset-bottom,0px));z-index:2147482000;display:none;align-items:center;gap:8px;font:600 .92rem/1 inherit;font-family:inherit;background:#094570;color:#fff;border:0;border-radius:999px;padding:11px 16px;cursor:pointer;box-shadow:0 6px 18px rgba(9,69,112,.3)}' +
    'html.pm-run .pmc-btn{display:flex}' +
    '.pmc{position:fixed;inset-inline-end:14px;bottom:calc(140px + env(safe-area-inset-bottom,0px));z-index:2147482001;width:min(300px,calc(100vw - 28px));background:#fff;color:#0b2a3f;border:1.5px solid #d6e1ea;border-radius:16px;box-shadow:0 14px 40px rgba(5,20,32,.3);padding:12px;display:none;font-family:inherit}' +
    'html.pm-run .pmc.open{display:block}' +
    '.pmc-h{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;font-weight:700;font-size:.95rem}' +
    '.pmc-x{font:inherit;background:none;border:0;color:#0b2a3f;cursor:pointer;font-size:1.05rem;padding:4px 8px}' +
    '.pmc-d{background:#f3f6f9;border-radius:10px;padding:8px 12px;text-align:right;margin-bottom:10px;min-height:62px;overflow:hidden}' +
    '.pmc-e{font-size:.9rem;color:#5b6b78;min-height:1.3em;overflow-x:auto;white-space:nowrap}' +
    '.pmc-r{font-size:1.7rem;font-weight:700;overflow-x:auto;white-space:nowrap}' +
    '.pmc-g{display:grid;grid-template-columns:repeat(4,1fr);gap:7px}' +
    '.pmc-g button{font:inherit;font-size:1.1rem;font-weight:600;min-height:46px;border-radius:10px;border:1.5px solid #d6e1ea;background:#fff;color:#0b2a3f;cursor:pointer;touch-action:manipulation}' +
    '.pmc-g button:active{background:#e6f0f8}' +
    '.pmc-g .op{background:#f3f6f9}.pmc-g .eq{background:#094570;border-color:#094570;color:#fff}.pmc-g .cl{color:#b3261e}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var keys = [['C', 'cl'], ['⌫', 'op'], ['(', 'op'], [')', 'op'],
    ['7'], ['8'], ['9'], ['÷', 'op'],
    ['4'], ['5'], ['6'], ['×', 'op'],
    ['1'], ['2'], ['3'], ['−', 'op'],
    ['0'], ['.'], ['%', 'op'], ['+', 'op'],
    ['√', 'op'], ['x²', 'op'], ['ans', 'op'], ['=', 'eq']];

  var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'pmc-btn'; btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="2.5" width="16" height="19" rx="2.5"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/></svg><span>Calculator</span>';
  var box = document.createElement('div'); box.className = 'pmc'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Calculator');
  box.innerHTML = '<div class="pmc-h"><span>Calculator</span><button type="button" class="pmc-x" aria-label="Close the calculator">✕</button></div><div class="pmc-d"><div class="pmc-e" id="pmcE"></div><div class="pmc-r" id="pmcR">0</div></div><div class="pmc-g">' +
    keys.map(function (k) { return '<button type="button" class="' + (k[1] || '') + '" data-k="' + k[0] + '">' + k[0] + '</button>'; }).join('') + '</div>';
  document.body.appendChild(btn); document.body.appendChild(box);

  var expr = '', last = '0', shown = false;
  var E = box.querySelector('#pmcE'), R = box.querySelector('#pmcR');
  function render() { E.textContent = expr; R.textContent = shown ? last : (expr ? '' : last); if (!shown && expr) R.textContent = preview(); }
  function preview() { var v = calc(expr, true); return v === null ? '' : fmt(v); }
  function fmt(n) { if (!isFinite(n)) return 'Error'; var s = String(Math.round(n * 1e10) / 1e10); return s.length > 14 ? n.toPrecision(10).replace(/\.?0+$/, '') : s; }

  /* a small expression parser: + − × ÷, brackets, unary minus, percent (50% = 0.5) */
  function calc(src, quiet) {
    var s = src.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-'), i = 0;
    function ws() { while (s[i] === ' ') i++; }
    function num() {
      ws(); var m = /^\d*\.?\d+|^\d+\.?/.exec(s.slice(i)); if (!m) throw 0; i += m[0].length; var v = parseFloat(m[0]);
      while (s[i] === '%') { v /= 100; i++; } return v;
    }
    function atom() {
      ws(); if (s[i] === '(') { i++; var v = sum(); ws(); if (s[i] === ')') i++; else if (!quiet) throw 0; while (s[i] === '%') { v /= 100; i++; } return v; }
      if (s[i] === '-') { i++; return -atom(); } if (s[i] === '+') { i++; return atom(); }
      if (s[i] === '√') { i++; return Math.sqrt(atom()); }
      return num();
    }
    function prod() { var v = atom(); for (;;) { ws(); if (s[i] === '*') { i++; v *= atom(); } else if (s[i] === '/') { i++; v /= atom(); } else if (s[i] === '(' ) { v *= atom(); } else return v; } }
    function sum() { var v = prod(); for (;;) { ws(); if (s[i] === '+') { i++; v += prod(); } else if (s[i] === '-') { i++; v -= prod(); } else return v; } }
    try { var r = sum(); ws(); if (i < s.length) { if (s[i] === ')' && quiet) return r; throw 0; } return r; } catch (e) { return null; }
  }
  function press(k) {
    if (k === 'C') { expr = ''; last = '0'; shown = false; }
    else if (k === '⌫') { expr = expr.slice(0, -1); shown = false; }
    else if (k === '=') { var v = calc(expr); if (v === null || !isFinite(v)) { R.textContent = 'Error'; shown = false; return; } last = fmt(v); E.textContent = expr + ' ='; R.textContent = last; expr = last; shown = true; return; }
    else if (k === 'ans') { expr += last; shown = false; }
    else if (k === 'x²') { var w = calc(expr); if (w !== null && isFinite(w)) { E.textContent = '(' + expr + ')²'; last = fmt(w * w); expr = last; R.textContent = last; shown = true; return; } }
    else {
      if (shown && /[0-9.√(]/.test(k)) expr = '';   // typing a number after a result starts afresh; an operator carries it on
      expr += k; shown = false;
    }
    render();
  }
  box.querySelector('.pmc-g').addEventListener('click', function (e) { var b = e.target.closest('button[data-k]'); if (b) press(b.dataset.k); });
  function open(on) { box.classList.toggle('open', on); btn.setAttribute('aria-expanded', on ? 'true' : 'false'); }
  btn.addEventListener('click', function () { open(!box.classList.contains('open')); });
  box.querySelector('.pmc-x').addEventListener('click', function () { open(false); });
  box.addEventListener('keydown', function (e) {     // keys work only while the calculator itself has focus; they never reach the exam's own shortcuts (A to D, arrows)
    e.stopPropagation();
    var m = { '*': '×', '/': '÷', '-': '−' }, k = e.key;
    if (/^[0-9.+()%]$/.test(k) || m[k]) { e.preventDefault(); press(m[k] || k); }
    else if (k === 'Enter' || k === '=') { e.preventDefault(); press('='); } else if (k === 'Backspace') { e.preventDefault(); press('⌫'); } else if (k === 'Escape') { open(false); btn.focus(); }
  });
  new MutationObserver(function () { if (!document.documentElement.classList.contains('pm-run')) open(false); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  window.__pmCalcTest = { calc: calc };
})();
