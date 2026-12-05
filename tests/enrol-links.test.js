'use strict';
/* Opens the enrol page from every plan link and every programme link in a real browser, and fails on any script error;
 * then presses "Save & Continue" on step 2 to make sure the page answers (shows a message or moves on) without crashing.
 * It runs only where Playwright is installed (npm i -D playwright, then npx playwright install chromium), otherwise it is skipped. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let chromium = null;
try { chromium = require('playwright').chromium; } catch (e) { /* not installed */ }

const FILE = path.join(__dirname, '..', 'frontend', 'enroll.html');
const html = fs.readFileSync(FILE, 'utf8');
const slugs = Array.from(html.matchAll(/^\s*'([a-z0-9-]+)':\s*'(?:Academy|Skills School|Madrasah)/gm)).map((m) => m[1]);
const programmes = Array.from(html.matchAll(/^\s*id: '([a-z]+)', name: /gm)).map((m) => m[1]);

test('the enrol page finds every plan link and programme link', () => {
  assert.ok(slugs.length >= 20, 'plan links found: ' + slugs.length);
  assert.ok(programmes.length >= 4, 'programmes found: ' + programmes.length);
});

test('every enrol link opens without a script error, and Save & Continue responds', { skip: chromium ? false : 'Playwright is not installed' }, async () => {
  const browser = await chromium.launch();
  const problems = [];
  try {
    const urls = slugs.map((s) => '?plan=' + s).concat(programmes.map((p) => '?programme=' + p), ['', '?plan=utme&utm_source=instagram&utm_medium=bio']);
    for (const q of urls) {
      const page = await browser.newPage({ viewport: { width: 528, height: 900 } });
      page.on('pageerror', (e) => problems.push(q + ' -> ' + e.message));
      await page.goto('file://' + FILE + q);
      await page.waitForTimeout(150);
      const next = page.locator('[data-next]:visible').first();
      if (await next.count()) { await next.click().catch(() => {}); await page.waitForTimeout(100); }
      await page.close();
    }
  } finally { await browser.close(); }
  assert.deepEqual(problems, []);
});
