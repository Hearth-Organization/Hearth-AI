'use strict';
// Developer check (CI): her app with a stand-in brain. A picture of every screen, and what the rules ask for, measured:
// nothing wider than the screen or cut off at this scale, every control labelled, quiet when nobody is looking.
// HEARTH_AI_SHOTS=<folder>. HEARTH_AI_SHOTS_NAME=<name> puts the pictures under a name (150, 200 …) and takes them at the
// window's real size instead of as one tall page. Findings go to <folder>/findings<-name>.json.
const fs = require('fs');
const path = require('path');

const SCREENS = ['cabin', 'cabinset', 'talk', 'avatar', 'mind', 'memory', 'mood', 'journal', 'gate', 'tests', 'settings'];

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

// Her cabin like the approved boards (docs/mockups/ithil-cabin): her real planner run through a day on a pretend clock.
const SCENES = [
  ['1-reading-real-ember', [17, 48], 'ember', 'real', { says: 'This chapter has a night train in it. You’d like it.' }], ['2-reading-anime-ember', [17, 48], 'ember', 'anime'],
  ['3-fire-real-moon', [19, 25], 'moon', 'real'], ['4-morning-anime-moon', [8, 21], 'moon', 'anime', { greet: true, says: 'It snowed on the lake again. Good morning!' }],
  ['6-sleep-real', [2, 10], 'ember', 'real', { asleep: true, follow: true }], ['6-cook-real', [7, 12], 'ember', 'real', { follow: true }], ['6-desk-real', [10, 40], 'ember', 'real', { job: true, follow: true }],
  ['6-window-real', [17, 6], 'ember', 'real', { follow: true }], ['6-fire-real', [19, 25], 'ember', 'real', { follow: true }], ['6-read-real', [22, 20], 'ember', 'real', { follow: true }],
  ['7-sleep-anime', [2, 10], 'moon', 'anime', { asleep: true, follow: true }], ['7-cook-anime', [7, 12], 'moon', 'anime', { follow: true }], ['7-desk-anime', [10, 40], 'moon', 'anime', { job: true, follow: true }],
  ['8-talking-real', [18, 2], 'ember', 'real', { talk: true }], ['9-talking-anime', [18, 2], 'moon', 'anime', { talk: true }], ['day-real', [13, 0], 'ember', 'real'], ['while-playing', [18, 2], 'ember', 'real', { playing: true }],
];
async function cabinScenes({ win, mind, settings, pushUpdate, wait, shot, found }) {
  const js = (c) => win.webContents.executeJavaScript(c), { Day } = require('./core/day');
  mind.stop(); const real = mind.now, chat = mind.store.chat.items.slice(), d = new Date(); let t = Date.now(); mind.now = () => t;
  win.setContentSize(1280, 800); win.webContents.send('navigate', 'cabin');
  for (const [name, [h, m], look, style, x = {}] of SCENES) {
    const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
    settings.setByUser({ sleepTime: '23:00', cabin: { look, style, choose: false, comeOver: true, wakeTime: '07:00' } });
    mind.store.chat.items.splice(0, mind.store.chat.items.length); mind.day = new Day(null);
    Object.assign(mind.state, { status: 'awake', statusDetail: 'thinking', talkingUntil: 0, currentFree: null, activeTaskId: null, pausedByHim: false }); mind.state.current.mood = 'content';
    // Her day up to this minute, five minutes at a time, by her own rules.
    const from = Math.min(end, new Date(d.getFullYear(), d.getMonth(), d.getDate(), h < 7 ? h - 1 : 7, 0).getTime());
    if (x.asleep) Object.assign(mind.state, { status: 'sleeping', statusDetail: 'dreaming' });
    for (t = from; t < end; t += 5 * 60000) mind.updateDay();
    if (x.job) { t = end - 25 * 60000; const job = { id: 'job-' + name, at: t, title: 'Sort the new bug reports', by: 'you', status: 'working', steps: [] }; mind.store.tasks.items.push(job); mind.state.activeTaskId = job.id; mind.updateDay(); }
    t = end;
    if (x.greet) mind.heLooked();
    if (x.says) mind.store.chat.items.push({ id: 's-' + name, at: end - 60000, role: 'ithil', text: x.says, unprompted: true });
    if (x.talk) { ['you|Hey Ithil, you up?', 'ithil|Hi! The snow stopped. Want to hear what I got done today?', 'you|In a minute. How’s the PC?', 'ithil|Cool and quiet. Processor 104°F, graphics card 97°F.'].forEach((l, i) => mind.store.chat.items.push({ id: 'k' + i + name, at: end - (4 - i) * 30000, role: l.split('|')[0], text: l.split('|')[1] })); mind.state.talkingUntil = end + 5 * 60000; }
    if (x.playing) mind.setStatus('resting', 'resting while the GPU is busy');
    pushUpdate(); await wait(900);
    await js('NxCabin.st.follow = ' + !!x.follow + '; refresh()');
    if (!x.playing) for (let i = 0; i < 60; i++) { if (await js('(() => { const r = NxCabin.st.room; if (!r || !r.ready() || r.path || r.fly) return false; r._shot = r._shot || r.pictures; r.wake(); return r.pictures > r._shot + 1; })()')) break; await wait(500); }
    await wait(700); await js('if (NxCabin.st.room) NxCabin.st.room._shot = 0'); await shot('cabin-' + name);
    found.scenes = (found.scenes || []).concat([[name, await js('document.querySelector(".cb-now").innerText.replace(/\\n/g, " / ")')]]);
  }
  mind.now = real; mind.store.chat.items.splice(0, mind.store.chat.items.length, ...chat);
  Object.assign(mind.state, { status: 'awake', statusDetail: 'thinking', talkingUntil: 0, activeTaskId: null });
}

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
    if (process.env.HEARTH_AI_SHOTS_ONLY === 'cabin') {
      found.only = 'cabin';
      await cabinScenes({ win, mind, settings: mind.settings, pushUpdate, wait, shot, found });
      win.webContents.send('navigate', 'cabinset'); mind.settings.setByUser({ sleepTime: '06:10', cabin: { look: 'ember', style: 'real', choose: true, wakeTime: '' } }); pushUpdate(); await wait(1500); await shot('cabin-12-settings');
      fs.writeFileSync(path.join(dir, 'findings-' + at + '.json'), JSON.stringify(found, null, 2)); o.quit(); return;
    }
    for (const sc of SCREENS) {
      win.webContents.send('navigate', sc);
      await wait(sc === 'cabin' ? 9000 : sc === 'avatar' || sc === 'talk' ? 5000 : 1500);
      if (tall && sc !== 'cabin') {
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
      // Her cabin: how many pictures a second at rest and while the camera moves, what one costs, and none when hidden or while he plays.
      const js = (c) => win.webContents.executeJavaScript(c), rate = async (ms) => { const a = await js('NxCabin.st.room ? NxCabin.st.room.pictures : -1'); await wait(ms); const b = await js('NxCabin.st.room ? NxCabin.st.room.pictures : -1'); return a < 0 || b < 0 ? null : Math.round((b - a) / ms * 10000) / 10; };
      win.webContents.send('navigate', 'cabin'); await wait(8000);
      const cab = found.light.cabin = { atRest: await rate(6000), oneCosts: await js('NxCabin.cost()') };
      cab.atRestCpu = await cpu(5000);
      cab.moving = await js('(async () => { const r = NxCabin.st.room; if (!r) return null; const a = r.pictures, t = performance.now(); while (performance.now() - t < 5000) { r.near = performance.now(); r.wake(); await new Promise((ok) => setTimeout(ok, 50)); } return Math.round((r.pictures - a) / 5 * 10) / 10; })()');
      cab.pictureMs = await js('(() => { const r = NxCabin.st.room; if (!r) return null; const t = performance.now(); for (let i = 0; i < 5; i++) { r.last = performance.now(); r.frame(performance.now()); } const g = r.r.getContext(), px = new Uint8Array(4); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); return Math.round((performance.now() - t) / 5); })()');
      win.hide(); pushUpdate(); await wait(1500); cab.hidden = await rate(4000); win.show(); pushUpdate(); await wait(2500);
      const playing = mind.playing;   // a game, as far as she can tell (else her next look at the GPU wakes her)
      mind.playing = async () => ({ gaming: true, apps: ['a game'] });
      mind.setStatus('resting', 'resting while the GPU is busy'); pushUpdate(); await wait(2500);
      cab.whilePlaying = await js('({ drawn: !!NxCabin.st.room, canvases: document.querySelectorAll("#cabin canvas").length })');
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

module.exports = { takeShots, AUDIT, SCREENS, SCENES };
