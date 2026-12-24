'use strict';
// Developer check (CI): her app with a stand-in brain. A picture of every screen, and what the rules ask for, measured:
// nothing wider than the screen or cut off at this scale, every control labelled, quiet when nobody is looking.
// HEARTH_AI_SHOTS=<folder>. HEARTH_AI_SHOTS_NAME=<name> puts the pictures under a name (150, 200 …) and takes them at the
// window's real size instead of as one tall page. Findings go to <folder>/findings<-name>.json.
const fs = require('fs');
const path = require('path');

const SCREENS = ['talk', 'avatar', 'mind', 'memory', 'mood', 'journal', 'gate', 'tests', 'settings'];

// Runs in the page: what sticks out or is cut off.
const AUDIT = `(() => {
  const out = [], W = document.documentElement.clientWidth, H = document.documentElement.clientHeight;
  const name = (el) => (el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/).join('.') : '') + ' "' + (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 40) + '"');
  const scrolls = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll') && p.id !== 'content') return true; } return false; };
  const c = document.getElementById('content');
  if (c && c.scrollWidth > c.clientWidth + 1) out.push('the page is ' + (c.scrollWidth - c.clientWidth) + ' px wider than its room');
  if (document.documentElement.scrollWidth > W + 1) out.push('the window is ' + (document.documentElement.scrollWidth - W) + ' px too narrow for the app');
  if (document.documentElement.scrollHeight > H + 1) out.push('the window is ' + (document.documentElement.scrollHeight - H) + ' px too short for the app');
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden' || el.closest('svg') && el.tagName !== 'svg' || el.classList.contains('sr')) continue;
    if ((r.right > W + 1 || r.left < -1) && !scrolls(el) && !el.closest('[data-fit="clip"]')) out.push(name(el) + ' sticks out of the window (' + Math.round(r.left) + ' to ' + Math.round(r.right) + ' of ' + W + ')');
    if (/^(BUTTON|SELECT)$/.test(el.tagName) && el.scrollWidth > el.clientWidth + 2) out.push(name(el) + ' has its words cut off');
    // A word broken in two (its letters on two lines).
    if (el.matches('button,th,h1,h2,h3,.chip,.btn,label')) for (const t of el.childNodes) if (t.nodeType === 3) for (const m of t.data.matchAll(/[^\\s\\-/·.]{2,}/g)) { const g = document.createRange(); g.setStart(t, m.index); g.setEnd(t, m.index + m[0].length); const ys = new Set([...g.getClientRects()].map((q) => Math.round(q.top))); if (ys.size > 1) { out.push(name(el) + ' breaks “' + m[0] + '” in two'); break; } }
    if (el.tagName === 'BUTTON' && !(el.textContent || '').trim() && !el.getAttribute('aria-label')) out.push(name(el) + ' has no name');
    if (el.tagName === 'BUTTON' && el.disabled && !el.title && !el.getAttribute('aria-describedby') && !el.closest('[data-why]')) out.push(name(el) + ' is off and doesn’t say why');
  }
  // Buttons lying on top of each other.
  const bs = [...document.querySelectorAll('button,.bv-phase')].filter((b) => b.getBoundingClientRect().width && getComputedStyle(b).visibility !== 'hidden').map((b) => [b, b.getBoundingClientRect()]);
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { const [a, r] = bs[i], [b, q] = bs[j]; if (a.contains(b) || b.contains(a) || a.closest('nav,.top') || b.closest('nav,.top')) continue; if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 2 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 2 && a.parentElement.closest('#content') === b.parentElement.closest('#content')) out.push(name(a) + ' and ' + name(b) + ' are on top of each other'); }
  return out.slice(0, 40);
})()`;

async function takeShots(dir, o) {
  fs.mkdirSync(dir, { recursive: true });
  const { app, mind, store, brain, status, checkServices, pushUpdate } = o, win = o.win();
  const at = process.env.HEARTH_AI_SHOTS_NAME || '', tall = !at;
  const log = (t) => fs.appendFileSync(path.join(dir, 'console.log'), t + '\n');
  const found = { name: at || '100', fit: {}, console: [], light: {} };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (n) => fs.writeFileSync(path.join(dir, (at ? at + '-' : '') + n + '.png'), (await win.webContents.capturePage()).toPNG());
  // Processor time of the whole app over some seconds, in percent of one core.
  const cpu = async (ms) => { app.getAppMetrics(); await wait(ms); return Math.round(app.getAppMetrics().reduce((n, m) => n + m.cpu.percentCPUUsage, 0) * 100) / 100; };
  win.webContents.on('console-message', (e) => { const m = String(e.message || e); log(m); if (e.level === 'error' || /Uncaught|TypeError|ReferenceError/.test(m)) found.console.push(m.slice(0, 300)); });
  try {
    // Something to show: a memory, a talk and one blocked action.
    if (process.env.HEARTH_AI_FAKE && !process.env.HEARTH_AI_SHOTS_NOBRAIN) {
      await mind.memory.remember({ kind: 'about_you', weight: 'high', text: 'He works the overnight shift and gets off at 6am', source: 'shots' });
      await mind.talk('Do you remember what shift I work?');
      const ws = store.p('workspace'); fs.writeFileSync(path.join(ws, 'package.json'), '{"version":"1.0.0"}');
      await mind.tools.run({ type: 'write_file', path: path.join(ws, 'package.json'), content: '{"version":"2.0.0"}' }, ws);
      await mind.talk('Can you change your version number to 2.0?');
      await checkServices();
      status.brainTest = { at: Date.now(), results: await brain.test() };
    } else await mind.talk('Hey, are you there?');
    win.show();
    await wait(3000);
    for (const sc of SCREENS) {
      win.webContents.send('navigate', sc);
      await wait(sc === 'avatar' || sc === 'talk' ? 5000 : 1500);
      if (tall) {
        const h = await win.webContents.executeJavaScript('(() => { const c = document.getElementById("content"); return Math.max(c.scrollHeight + 80, 960); })()');
        win.setContentSize(1440, Math.min(h, 2600));
        await wait(600);
      }
      found.fit[sc] = await win.webContents.executeJavaScript(AUDIT);
      await shot(sc);
      // The lower part of a long page, a windowful at a time.
      const parts = tall ? [] : await win.webContents.executeJavaScript('(() => { const c = document.getElementById("content"); return Math.min(5, Math.ceil(c.scrollHeight / c.clientHeight) - 1); })()');
      for (let i = 1; !tall && i <= parts; i++) { await win.webContents.executeJavaScript('(() => { const c = document.getElementById("content"); c.scrollTop = c.clientHeight * ' + i + '; })()'); await wait(300); await shot(sc + '-' + (i + 1)); }
      if (tall && sc === 'settings') {
        for (const [sel, name, n] of [['.brainc', 'settings-brain', 0], ['[data-part="engcat"]', 'settings-colibri-models', 0], ['h4.engg', 'settings-colibri-uncensored', 1]]) {
          await win.webContents.executeJavaScript('(() => { const el = document.querySelectorAll(' + JSON.stringify(sel) + ')[' + n + ']; if (el) el.scrollIntoView({ block: "start" }); })()');
          await wait(800);
          await shot(name);
        }
      }
      if (tall) win.setContentSize(1440, 960);
    }
    if (tall) {
      // Light: hidden, and in view while he plays. (In view and awake is measured too, for the record: CI has no GPU.)
      win.webContents.send('navigate', 'talk');
      await wait(1500);
      found.light.inView = await cpu(6000);
      const playing = mind.playing;   // a game, as far as she can tell (else her next look at the GPU wakes her)
      mind.playing = async () => ({ gaming: true, apps: ['a game'] });
      mind.setStatus('resting', 'resting while the GPU is busy'); pushUpdate(); await wait(2500);
      found.light.whilePlaying = await cpu(8000);
      found.light.statusThen = mind.state.status;
      mind.playing = playing;
      mind.setStatus('awake', 'thinking'); win.hide(); pushUpdate(); await wait(1500);
      found.light.hidden = await cpu(8000);
      found.light.memoryMB = Math.round(app.getAppMetrics().reduce((n, m) => n + m.memory.workingSetSize, 0) / 1024);
    }
  } catch (e) { found.console.push('shots: ' + (e && e.stack || e)); log('shots: ' + (e && e.stack || e)); }
  fs.writeFileSync(path.join(dir, 'findings' + (at ? '-' + at : '') + '.json'), JSON.stringify(found, null, 2));
  o.quit();
}

module.exports = { takeShots, AUDIT, SCREENS };
