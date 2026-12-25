'use strict';
// Her cabin: what she's doing is what's really going on (src/main/core/day.js), its settings, and its page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { Store } = require('../src/main/mind/store');
const { Settings, DEFAULTS } = require('../src/main/mind/settings');
const { Rules } = require('../src/main/mind/rules');
const { FakeBrain } = require('../src/main/mind/llm');
const { Mind } = require('../src/main/mind/engine');
const { snapshot } = require('../src/main/mind/view');
const { Day, decide, choose, plan, sky, inBed, nightOf } = require('../src/main/core/day');

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
const at = (h, m = 0, d = 24) => new Date(2026, 11, d, h, m).getTime();
const st = (o = {}) => ({ sleepTime: '06:10', ...o, cabin: { ...DEFAULTS.cabin, ...(o.cabin || {}) } });
const calm = { energy: 0.7, social: 0.5, curiosity: 0.4, stability: 0.8 };
const base = (o = {}) => ({ settings: st({ cabin: { choose: false } }), status: 'awake', detail: 'thinking', needs: calm, boredom: 20, talk: { until: 0 }, greetUntil: 0, ...o });
function make(o = {}) {
  const store = o.store || new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'ithil-d-'))), settings = new Settings(store), brain = new FakeBrain(); let t = o.at || at(12);
  const mind = new Mind({ store, brain, settings, rules: new Rules(store), body: o.body || null, now: () => t }); mind.on('error', () => {});
  return { mind, store, settings, brain, set: (x) => { t = x; } };
}

// ---------- what she's doing ----------
test('the approved plan, by the clock: breakfast, window, desk, sunset, reading, fire, journal, reading, sleep', () => {
  const p = plan(at(17, 48), st({ sleepTime: '23:00', cabin: { wakeTime: '07:00' } }));
  assert.deepEqual(p.map((x) => x.label), ['Breakfast', 'Window', 'Her desk', 'Projects', 'Sunset', 'Reading', 'By the fire', 'Journal', 'Reading', 'Sleep']);
  assert.deepEqual(p.map((x) => x.at), [at(7), at(8, 15), at(9), at(13, 30), at(17), at(17, 30), at(19), at(20, 30), at(22), at(23)]);
});
test('her sleep hours stay as the app has them now until he picks: bed at 6:10 AM', () => {
  assert.equal(DEFAULTS.sleepTime, '06:10'); assert.equal(DEFAULTS.cabin.wakeTime, '');
  const p = plan(at(17, 48), st()); assert.equal(p[p.length - 1].at, at(6, 10, 25)); assert.equal(p[0].at, at(7));
  assert.equal(plan(at(5), st())[0].at, at(7, 0, 23), 'before bedtime is still yesterday’s day');
});
test('a day shorter than the plan still has every part, in order', () => {
  const p = plan(at(18), st({ sleepTime: '20:00', cabin: { wakeTime: '10:00' } }));
  assert.equal(p.length, 10); assert.equal(p[9].at, at(20)); for (let i = 1; i < p.length; i++) assert.ok(p[i].at > p[i - 1].at);
});
test('at her desk only when she really has a job, at any hour', () => {
  for (let h = 0; h < 24; h++) for (const free of [true, false]) assert.notEqual(decide(at(h), base({ settings: st({ cabin: { choose: free } }) })).key, 'desk', h + ':00');
  const d = decide(at(3), base({ task: { title: 'Fix the guard pathing', by: 'you' } }));
  assert.equal(d.spot, 'desk'); assert.match(d.why, /Fix the guard pathing.*you gave her/);
  assert.match(decide(at(10), base()).why, /no job right now/);
  assert.match(decide(at(10), base({ task: { title: 'x', by: 'command-center', from: 'Claude' } })).why, /from Claude/);
});
test('what is really going on wins over the plan: paused, asleep, he plays, growing, talking, free time', () => {
  const all = { task: { title: 'x', by: 'you' }, talk: { until: at(23) }, free: { kind: 'story', activity: 'a story' } };
  assert.equal(decide(at(12), base({ ...all, status: 'paused' })).key, 'paused');
  assert.equal(decide(at(12), base({ ...all, status: 'sleeping', detail: 'dreaming' })).spot, 'sleep');
  assert.match(decide(at(12), base({ ...all, status: 'resting' })).title, /until you’re done/);
  assert.match(decide(at(12), base({ ...all, growing: true, status: 'resting' })).why, /training/);
  assert.equal(decide(at(12), base(all)).spot, 'talk');
  assert.equal(decide(at(12), base({ free: { kind: 'story', activity: 'a story about snow' } })).why, 'her free time: a story about snow');
});
test('she is never shown asleep while she is awake, whatever the plan says', () => {
  for (let h = 0; h < 24; h++) assert.notEqual(decide(at(h, 30), base({ settings: st({ sleepTime: '23:00', cabin: { wakeTime: '07:00', choose: false } }) })).key, 'sleep');
});
test('talking: she comes over, or answers from where she is when he turned that off; no brain is said', () => {
  const t = { until: at(12, 10) };
  assert.equal(decide(at(12), base({ talk: t, here: 'window' })).spot, 'talk');
  assert.equal(decide(at(12), base({ talk: t, left: 'read' })).title, 'She put her book down');
  const stay = decide(at(12), base({ talk: t, here: 'window', settings: st({ cabin: { comeOver: false } }) }));
  assert.equal(stay.spot, 'window'); assert.match(stay.why, /from where she is/);
  assert.match(decide(at(12), base({ talk: { ...t, error: true } })).why, /isn’t reachable/);
  const app = decide(at(12), base({ talk: { ...t, from: 'Hearth Pilot' }, here: 'fire' })); assert.equal(app.spot, 'fire'); assert.equal(app.title, 'Talking with Hearth Pilot');
});
test('Let her choose: her needs can win over the plan, and the reason given is the one that won', () => {
  const o = (n, x) => ({ settings: st(), needs: { ...calm, ...n }, boredom: 10, ...x });
  let tired = 0; for (let d = 1; d < 29; d++) { const c = choose(new Date(2026, 11, d, 18).getTime(), o({ energy: 0.1 })); if (c.key === 'fire') { tired++; assert.match(c.why, /low on energy/); } }
  assert.ok(tired > 8, 'tired evenings by the fire: ' + tired);
  const a = choose(at(18), o({})), b = choose(at(18, 40), o({})); assert.deepEqual(a, b, 'she doesn’t change her mind every minute');
  for (let d = 1; d < 29; d++) assert.equal(choose(new Date(2026, 11, d, 18).getTime(), { ...o({ energy: 0.1 }), settings: st({ cabin: { choose: false } }) }).key, 'read');
});
test('since when: kept while she stays at it, new when it changes, and through a quick restart', () => {
  const d = new Day(null); d.update(at(17, 31), base()); d.update(at(17, 48), base());
  assert.equal(d.now.key, 'read'); assert.equal(d.now.since, at(17, 31));
  const again = new Day(JSON.parse(JSON.stringify(d.save()))); again.update(at(17, 49), base()); assert.equal(again.now.since, at(17, 31));
  const later = new Day(d.save()); later.update(at(18, 30), base()); assert.equal(later.now.since, at(18, 30), 'she was off in between');
  d.update(at(19, 1), base()); assert.equal(d.now.since, at(19, 1)); assert.equal(d.now.key, 'fire');
});
test('the strip shows what she really did, says when there is no record, and marks now', () => {
  const s = st({ cabin: { choose: false } }), d = new Day(null);
  for (let m = 0; m <= 60; m += 5) d.update(at(17, 30) + m * 60000, base());
  const x = d.strip(at(18, 30), s), i = x.findIndex((q) => q.state === 'now');
  assert.equal(x[i].label, 'Reading'); assert.equal(x[0].label, 'No record'); assert.equal(x[i + 1].state, 'next');
  d.update(at(18, 31), base({ task: { title: 'x', by: 'you' } })); const y = d.strip(at(18, 31), s)[i]; assert.equal(y.label, 'Her desk'); assert.match(y.note, /plan was: Reading/);
  for (let m = 32; m < 150; m += 5) d.update(at(18, 0) + m * 60000, base({ task: { title: 'x', by: 'you' } }));
  assert.equal(d.strip(at(20, 31), s)[i + 1].label, 'Her desk', 'done: by the fire was planned, she worked');
});
test('good morning: once, in the first hours of her day, only when he opens the app', () => {
  const d = new Day(null), o = base(); d.update(at(8, 20), o);
  assert.equal(d.now.key, 'window'); assert.equal(d.heLooked(at(8, 21), o), true); d.update(at(8, 21), o);
  assert.equal(d.now.title, 'Saying good morning'); d.update(at(8, 24), o); assert.equal(d.now.key, 'window');
  assert.equal(d.heLooked(at(8, 30), o), false); assert.equal(new Day(d.save()).heLooked(at(9), o), false); assert.equal(new Day(null).heLooked(at(15), o), false);
  assert.equal(new Day(null).heLooked(at(8), { ...o, status: 'sleeping' }), false);
});
test('the light outside follows the clock, or stays as he picked it', () => {
  const k = (h, m) => { const s = sky(at(h, m), 'real'); return s.mix > 0.5 ? s.to : s.from; };
  assert.deepEqual([k(2, 10), k(8, 21), k(12, 0), k(17, 48), k(19, 25)], ['night', 'morning', 'day', 'evening', 'night']);
  const june = sky(new Date(2026, 5, 21, 21, 0).getTime(), 'real'); assert.equal(june.from, 'evening');
  for (let m = 0; m < 1440; m += 7) { const s = sky(at(0, m), 'real'); assert.ok(s.mix >= 0 && s.mix <= 1); }
  assert.deepEqual(sky(at(12), 'night'), { from: 'night', to: 'night', mix: 0 });
});

// ---------- in her running mind ----------
test('her page shows what her mind is really doing, and it is saved with her', async () => {
  const { mind, store, set } = make({ at: at(17, 40) });
  let s = snapshot(mind, {}); assert.ok(s.cabin.now.title); assert.equal(s.cabin.strip.length, 10);
  await mind.startTask({ goal: 'Tidy the notes', by: 'you' }); s = snapshot(mind, {}); assert.equal(s.cabin.now.spot, 'desk'); assert.match(s.cabin.now.why, /Tidy the notes/);
  await mind.finishTask(mind.activeTask(), true, 'ok'); s = snapshot(mind, {}); assert.notEqual(s.cabin.now.spot, 'desk');
  await mind.talk('hi'); s = snapshot(mind, {}); assert.equal(s.cabin.now.spot, 'talk');
  set(at(17, 55)); assert.notEqual(snapshot(mind, {}).cabin.now.key, 'talk');
  mind.save(); assert.ok(store.readState('state', {}).day.log.length >= 3);
});
test('a damaged day in her state file never stops her', () => {
  for (const day of ['x', 5, { log: 'no' }, { log: [null, { at: 'a' }] }, []]) { const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'ithil-d-'))); store.writeState('state', { day }); assert.ok(snapshot(make({ store }).mind, {}).cabin.now.title); }
});
test('sleep hours he picked: she sleeps once that night, stays asleep until the end, then gets up', async () => {
  const { mind, settings, store, set } = make({ at: at(12) });
  mind.state.born = at(12, 0, 1); settings.setByUser({ sleepTime: '23:00', cabin: { wakeTime: '07:00' } });
  set(at(22, 50)); await mind.tick(); assert.equal(mind.state.status, 'awake');
  set(at(23, 5)); await mind.tick(); assert.equal(store.sleeps.items.length, 1);
  for (const [h, d] of [[23, 24], [2, 25], [6, 25]]) { set(at(h, 30, d)); await mind.tick(); assert.equal(mind.state.status, 'sleeping', h + ':30'); assert.equal(snapshot(mind, {}).cabin.now.key, 'sleep'); }
  set(at(7, 1, 25)); await mind.tick(); assert.equal(mind.state.status, 'awake'); assert.equal(store.sleeps.items.length, 1);
  set(at(23, 10, 25)); await mind.tick(); assert.equal(store.sleeps.items.length, 2, 'and again the next night');
});
test('a night that starts after midnight is still that night, and he can wake her by talking', async () => {
  const s = st({ sleepTime: '23:00', cabin: { wakeTime: '07:00' } });
  assert.ok(inBed(at(0, 30), s) && !inBed(at(7), s)); assert.equal(nightOf(at(0, 30, 25), s), at(23)); assert.equal(inBed(at(6, 30), st()), false);
  const { mind, settings, store, set } = make({ at: at(0, 30, 25) }); mind.state.born = at(1, 0, 1); settings.setByUser({ sleepTime: '23:00', cabin: { wakeTime: '07:00' } });
  await mind.tick(); assert.equal(store.sleeps.items.length, 1); set(at(3, 0, 25)); await mind.tick(); assert.equal(mind.state.status, 'sleeping');
  await mind.talk('are you up?'); await mind.tick(); assert.equal(mind.state.status, 'awake'); set(at(3, 20, 25)); await mind.tick(); assert.equal(mind.state.status, 'sleeping');
  set(at(23, 5, 25)); await mind.tick(); assert.equal(store.sleeps.items.length, 2);
});
test('he starts a game while she sleeps in: she still gets out of the way', async () => {
  let g = false; const body = { state: null, firstFan: {}, async sense() { this.state = { strain: 5, gpuLoad: 5 }; return this.state; }, gaming: async () => ({ gaming: g, apps: [] }) };
  const { mind, settings, brain, set } = make({ at: at(23, 5), body }); mind.state.born = at(1, 0, 1); settings.setByUser({ sleepTime: '23:00', cabin: { wakeTime: '07:00' } });
  await mind.tick(); set(at(2, 0, 25)); await mind.tick(); assert.equal(mind.state.status, 'sleeping');
  let off = 0; brain.unload = async () => { off++; }; g = true; set(at(2, 1, 25)); await mind.tick(); assert.equal(mind.state.status, 'resting'); assert.equal(off, 1);
  g = false; set(at(2, 2, 25)); await mind.tick(); assert.equal(mind.state.status, 'sleeping');
});

// ---------- its settings ----------
test('cabin settings: saved, kept when a bad value comes in, and never lost by a group that isn’t one', () => {
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'ithil-d-'))), s = new Settings(store);
  s.setByUser({ cabin: { style: 'anime', fps: 15 } });
  s.setByUser({ cabin: { style: 'oil', fps: 500, look: null, choose: 'yes', camera: true, wakeTime: '99:99' } }); s.setByUser({ cabin: null }); s.setByUser({ cabin: 'x' });
  assert.deepEqual(new Settings(store).get().cabin, { ...DEFAULTS.cabin, style: 'anime', fps: 15 });
});

// ---------- the page ----------
test('every cabin control has something behind it, or is off and says why', () => {
  const c = read('src/renderer/cabin.js');
  for (const m of c.matchAll(/data-cab="(\w+)"/g)) assert.ok(c.includes("a === '" + m[1] + "'") || (m[1] === 'hold' && c.includes('[data-cab="hold"]')), m[1]);
  for (const m of c.matchAll(/'cabin\.(\w+)'/g)) assert.ok(m[1] in DEFAULTS.cabin, m[1]);
  for (const m of c.matchAll(/sw\('[^']+', '', false, ([^)]+)\)/g)) assert.ok(m[1].trim(), 'no reason');
  assert.match(c, /select class="cs-d" aria-label="Which camera" disabled title=/);
});
test('nothing in the app can open or look for a camera', () => {
  const files = []; (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(js|html)$/.test(f.name) && !p.includes('vendor')) files.push(p); } })(path.join(__dirname, '..', 'src'));
  for (const f of files) { const t = fs.readFileSync(f, 'utf8'); assert.ok(!/enumerateDevices|video\s*:\s*(true|\{)|\/dev\/video|v4l2|ImageCapture|facingMode/.test(t), f); for (const m of t.matchAll(/getUserMedia\(([^)]*)\)/g)) assert.match(m[1], /^\{ audio: \{ channelCount: 1 \} \}$/, f); }
});
test('the room: nothing is fetched from the network, it goes through her one pace, and lets the card go', () => {
  const r = read('src/stage/room.js'), c = read('src/renderer/cabin.js'), p = read('src/renderer/pace.js');
  for (const t of [r, c]) assert.ok(!/https?:|fetch\(/.test(t)); assert.ok(!/requestAnimationFrame|setAnimationLoop/.test(r + c));
  assert.match(r, /forceContextLoss/); assert.match(c, /NxPace\.playing\(\) && cab\(s\)\.stopWhenPlaying !== false\) \{ close\(\)/); assert.match(p, /if \(stopped \|\| !seen\(\)\) return;/);
  assert.ok(!/april/i.test(r + c));
});
test('her room’s file is whole: every part has its shape, colours and all seven lights inside it', () => {
  const b = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'src/renderer/cabin/room.bin.gz'))), n = b.readUInt32LE(0), h = JSON.parse(b.subarray(4, 4 + n).toString()), room = b.length - 4 - n;
  assert.deepEqual(h.groups, ['fire', 'lamps', 'small', 'morning', 'day', 'evening', 'night']);
  const wide = { pos: [2, 3], nor: [1, 4], uv: [2, 2], col: [1, 4] };
  for (const p of h.parts) {
    for (const [k, [bytes, per]] of Object.entries(wide)) if (p[k]) { assert.equal(p[k][1], p.count * per, p.name + ' ' + k); assert.ok(p[k][0] % 4 === 0 && p[k][0] + p[k][1] * bytes <= room); }
    assert.equal(p.lit.length, 7); for (const l of p.lit) assert.ok(l[1] === p.count * 4 && l[0] + l[1] <= room);
    const big = p.count > 65535 ? 4 : 2; let top = 0; for (let i = 0; i < p.idx[1]; i++) top = Math.max(top, big === 4 ? b.readUInt32LE(4 + n + p.idx[0] + i * 4) : b.readUInt16LE(4 + n + p.idx[0] + i * 2)); assert.ok(top < p.count, p.name);
  }
  for (const part of ['rug', 'quilt', 'quilt1', 'pillow', 'chair:cloth', 'stone', 'log0', 'floor0']) assert.ok(h.parts.some((p) => p.name === part), part);
  for (const k of ['grain', 'screen', 'rug', 'quilt', 'art0', 'art1', 'art2', ...['morning', 'day', 'evening', 'night'].flatMap((x) => ['view-' + x, 'view-' + x + '-paint'])]) assert.equal(b.subarray(4 + n + h.pics[k][0] + 8, 4 + n + h.pics[k][0] + 12).toString(), 'WEBP', k);
  for (const k of ['morning', 'day', 'evening', 'night']) for (const s of ['real', 'anime']) assert.ok(fs.statSync(path.join(__dirname, '..', 'src/renderer/cabin/still-' + k + '-' + s + '.webp')).size > 8000, 'the still picture for a PC without 3D: ' + k + ' ' + s);
});
test('cabin sounds: made here, never too loud, and the loop joins up', () => {
  const src = read('src/renderer/cabin.js'), a = src.indexOf('const rnd ='), b = src.indexOf('let snd = null;'), noise = new Function(src.slice(a, b) + 'return noise;')();
  for (const k of ['fire', 'pot', 'page']) { const d = noise(k, 24000); let top = 0, sum = 0; for (const v of d) { assert.ok(Number.isFinite(v)); top = Math.max(top, Math.abs(v)); sum += v * v; } assert.ok(top < 0.9 && Math.sqrt(sum / d.length) > 0.002, k + ' ' + top); assert.ok(Math.abs(d[0] - d[d.length - 1]) < 0.25, k); }
});
test('her cabin’s checklist: every ticked part names a real line of code, and what isn’t built is left open', () => {
  const c = read('docs/mockups/checklists/ithil-cabin.md'); let n = 0;
  for (const l of c.split('\n').filter((x) => x.startsWith('- [x]'))) for (const m of l.matchAll(/([\w./]+\.(?:js|html|py)): "((?:\\"|[^"])*)"/g)) { n++; assert.ok(read(m[1]).includes(m[2].replace(/\\"/g, '"')), m[1] + ': ' + m[2]); }
  assert.ok(n > 25); for (const open of ['Her new 3D body', 'The camera itself', 'Her cabin live on the 640']) assert.ok(c.includes('- [ ] ' + open), open);
});
