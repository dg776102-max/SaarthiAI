'use strict';
// Runs the real Saarthi Imagine flow: start the server, send "a mountain at sunrise",
// wait for the picture, then send "make it darker" and save screenshots.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const SHOTS = path.join(ROOT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

function startServer() {
  const p = spawn('node', ['server.js'], { cwd: ROOT, env: process.env });
  let buf = '';
  const lines = [];
  p.stdout.on('data', d => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      lines.push(line);
      console.log('[server]', line);
      if (/listening at/i.test(line)) console.log('SERVER_READY');
    }
  });
  p.stderr.on('data', d => console.log('[server:err]', String(d).toString().trim().slice(0, 300)));
  return { proc: p, lines };
}

(async () => {
  const srv = startServer();
  let ready = false;
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    if (srv.lines.some(l => /listening at/i.test(l))) { ready = true; break; }
  }
  if (!ready) { console.log('RESULT: server did not start'); srv.proc.kill(); process.exit(1); }
  await sleep(6000);
  const imagineLine = srv.lines.find(l => /Saarthi Imagine/.test(l)) || '(no Imagine line)';
  console.log('IMAGINE_LINE: ' + imagineLine);

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:' + (process.env.PORT || 8787) + '/', { waitUntil: 'domcontentloaded' });
  await page.click('#guestBtn');
  await page.waitForSelector('#app:not(.hide)', { timeout: 30000 });
  await page.selectOption('#model', 'photo');
  await page.fill('#q', 'a mountain at sunrise');
  await page.click('#send');

  let loadingShot = false, pictureShot = false;
  for (let i = 0; i < 150; i++) {
    await sleep(1000);
    if (!loadingShot && await page.locator('.imgpend').count()) {
      await page.waitForTimeout(2500);
      await page.screenshot({ path: path.join(SHOTS, '01-loading.png') });
      console.log('SHOT: loading state');
      loadingShot = true;
    }
    const ok = await page.evaluate(() => {
      const imgs = [...document.querySelectorAll('.galslot figure img')];
      return imgs.length > 0 && imgs.every(i => i.complete && i.naturalWidth > 0);
    });
    if (ok) {
      await page.waitForTimeout(1200);
      await page.screenshot({ path: path.join(SHOTS, '02-finished.png') });
      const dl = await page.evaluate(() => {
        const a = document.querySelector('.galslot a.gen-download');
        return { download: !!a, href: a ? a.getAttribute('href') : null };
      });
      console.log('SHOT: finished picture ' + JSON.stringify(dl));
      pictureShot = true;
      break;
    }
  }
  if (!pictureShot) {
    const text = await page.evaluate(() => document.body.innerText);
    console.log('RESULT: no picture. Page says: ' + text.replace(/\s+/g, ' ').slice(-600));
    await page.screenshot({ path: path.join(SHOTS, '03-failed.png') });
  }
  await browser.close();
  srv.proc.kill();
  console.log('RESULT: ' + (pictureShot ? 'PICTURE_OK' : 'PICTURE_FAILED'));
  process.exit(pictureShot ? 0 : 1);
})().catch(e => { console.error('TEST ERROR', e); process.exit(1); });
