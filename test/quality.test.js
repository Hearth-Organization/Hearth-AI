'use strict';
// The quality red flags (CLAUDE.md, 7 to 13), each found going through the whole app on Dec 24, 2026.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../src/main/mind/store');
const { Settings } = require('../src/main/mind/settings');
const { Rules } = require('../src/main/mind/rules');
const { FakeBrain } = require('../src/main/mind/llm');
const { BrainRouter, placeOf } = require('../src/main/mind/engines');
const { Mind } = require('../src/main/mind/engine');
const { snapshot } = require('../src/main/mind/view');
const { listBackups } = require('../src/main/mind/sleep');
const { feelings, playingNow, OURS, Body } = require('../src/main/mind/body');
const { Link } = require('../src/main/link');
const { EventLog } = require('../src/main/core/eventlog');
const { notices } = require('../src/main/notices');
const { mainBounds, buddyBounds } = require('../src/main/bounds');
const { plain } = require('../src/main/plain');
const hearthOs = require('../src/main/hearth-os');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ithil-q-'));
function make(o = {}) {
  const store = o.store || new Store(tmp()), settings = new Settings(store), brain = o.brain || new FakeBrain();
  let t = o.at || new Date(2026, 11, 24, 12).getTime();
  const mind = new Mind({ store, brain, settings, rules: new Rules(store), body: o.body || null, hooks: o.hooks || {}, now: () => t });
  mind.on('error', () => {});
  return { mind, store, settings, brain, go: (ms) => { t += ms; } };
}
const feel = () => feelings({ gpu: { temp: 50, util: 10, vramUsedGB: 1, vramTotalGB: 12, fanPercent: 20 }, cpu: 5, ramUsedGB: 8, ramTotalGB: 32, diskUsedGB: 1, diskTotalGB: 100 });
const bodyOf = (gaming) => ({ state: null, firstFan: {}, async sense() { this.state = feel(); return this.state; }, gaming });

// ---------- 7: fits every screen ----------
test('her windows fit any screen at 100 to 200 %', () => {
  for (const [w, h] of [[1920, 1080], [1280, 720], [960, 540], [1280, 800], [640, 400], [3840, 2160]]) {
    const area = { x: 10, y: 30, width: w, height: h };
    for (const b of [mainBounds(area), buddyBounds(area)]) {
      assert.ok(b.x >= 10 && b.y >= 30 && b.x + b.width <= 10 + w && b.y + b.height <= 30 + h, w + ' x ' + h);
      if (b.minWidth) assert.ok(b.minWidth <= w && b.minHeight <= h);
    }
  }
});

// ---------- 8: every control does something ----------
test('every button on her screens has something behind it, and every call from them an answer', () => {
  const app = read('src/renderer/app.js'), nx = read('src/renderer/nx.js'), main = read('src/main/main.js'), pre = read('src/main/preload.js');
  const all = app + nx + read('src/renderer/index.html');
  for (const m of all.matchAll(/data-act="([a-z][\w-]*)"/g)) assert.ok(app.includes("case '" + m[1] + "'"), 'data-act ' + m[1]);
  for (const m of all.matchAll(/data-nx="([a-z][\w-]*)"/g)) assert.ok(nx.includes("case '" + m[1] + "'"), 'data-nx ' + m[1]);
  const acts = read('src/main/notices.js').matchAll(/act: '([\w-]+)'/g);
  for (const m of acts) assert.ok(app.includes("case '" + m[1] + "'"), 'notice ' + m[1]);
  for (const m of app.matchAll(/\bb\('(\w+)', '/g)) assert.ok(app.includes("case '" + m[1] + "'"), 'update ' + m[1]);
  for (const m of pre.matchAll(/call\('([^']+)'\)/g)) assert.ok(main.includes("handle('" + m[1] + "'"), 'channel ' + m[1]);
  const has = new Set([...pre.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]));
  for (const f of ['app.js', 'nx.js', 'buddy.js']) for (const m of read('src/renderer', f).matchAll(/\bH\.(\w+)\(/g)) assert.ok(has.has(m[1]), 'H.' + m[1]);
});
test('every switch in Settings changes something: free time 0 is none, time sense off means she doesn\'t know the time', async () => {
  const { mind, settings, store } = make();
  assert.match(mind.context(), /It is \w+day/);
  settings.setByUser({ senses: { time: false }, freeTimeMinutes: 0 });
  assert.ok(!/It is \w+day/.test(mind.context()));
  await mind.maybeFreeTime(mind.now(), true);
  assert.equal(store.freeTime.items.length, 0);
});
test('the voice list in Edit traits & voice is filled from her voices', () => {
  assert.match(read('src/renderer/nx.js'), /Object\.entries\(s\.ttsVoices/);
  assert.ok(!Array.isArray(require('../src/main/voice').VOICES));
});
test('she can be heard more than once: a new player each time', () => {
  const app = read('src/renderer/app.js');
  assert.match(app, /const audio = new Audio\(\)/);
  assert.ok(!app.includes('#voice-audio'));
});

// ---------- 9: the real state ----------
test('switched off while asleep or resting: she\'s awake when she starts again, and still paused if he paused her', () => {
  for (const [saved, want] of [[{ status: 'sleeping' }, 'awake'], [{ status: 'resting' }, 'awake'], [{ status: 'sleeping', pausedByHim: true }, 'paused'], [{ status: 'paused', pausedByHim: true }, 'paused']]) {
    const store = new Store(tmp());
    store.writeState('state', saved);
    assert.equal(make({ store }).mind.state.status, want, JSON.stringify(saved));
  }
});
test('pausing her while she sleeps lasts: she isn\'t awake again when the night ends', async () => {
  const { mind } = make();
  mind.wait = async () => { assert.equal(mind.state.status, 'paused'); mind.state.pausedByHim = false; };
  const json = mind.brain.json.bind(mind.brain); let paused = false;
  mind.brain.json = async (s, u, o) => { if (!paused && /TASK:SCORE/.test(s)) { paused = true; mind.pauseByUser(); } return json(s, u, o); };
  await mind.sleep();
  assert.ok(paused);
  mind.pauseByUser(); mind.wake();
  assert.equal(mind.state.status, 'paused');
});
test('which brain answers, and where, comes from the last check', async () => {
  const c = new FakeBrain(), o = new FakeBrain(); let cUp = true, oUp = true;
  c.available = async () => ({ ok: cUp, url: 'http://127.0.0.1:8000/v1', model: 'q' }); o.available = async () => ({ ok: oUp, models: [] });
  o.url = 'http://10.77.0.5:11434'; o.found = { url: o.url, device: 'chris-hearth' };
  const b = new BrainRouter({ getSettings: () => ({ brainEngine: 'colibri' }), colibri: c, ollama: o });
  assert.equal(b.status().now, undefined, 'not checked yet is not a guess');
  await b.available(); assert.deepEqual([b.status().now, b.status().place], ['colibri', 'this PC']);
  cUp = false; await b.available(); assert.deepEqual([b.status().now, b.status().place], ['ollama', 'chris-hearth']);
  oUp = false; await b.available(); assert.equal(b.status().now, null);
  assert.equal(placeOf('http://192.168.1.9:11434'), '192.168.1.9');
  await assert.rejects(b.embed(['x']), /isn’t answering/);
});
test('a part of her body she can\'t read is said, never shown as calm and healthy', () => {
  const b = feelings({ gpu: null, cpu: 3, ramUsedGB: 4, ramTotalGB: 32, fanRpm: null, diskUsedGB: null, diskTotalGB: 10 });
  for (const k of ['gpu', 'vram', 'fans', 'disk']) { const o = b.organs.find((x) => x.key === k); assert.equal(o.value, 0, k); assert.match(o.feel, /Can’t feel/); }
  assert.equal(b.gpuRead, false);
  const { mind } = make(); mind.body = { state: b };
  assert.match(snapshot(mind, {}).body.feeling, /can’t feel the GPU/);
});
test('"looks at you when you talk" is about talking, not about a picture file', async () => {
  const { mind, go } = make();
  assert.equal(snapshot(mind, {}).avatar.talking, false);
  await mind.talk('hi');
  assert.equal(snapshot(mind, {}).avatar.talking, true);
  go(11 * 60000);
  assert.equal(snapshot(mind, {}).avatar.talking, false);
});
test('her Command Center door says when it couldn\'t open, and opens on Try again', async () => {
  const net = { ...require('../src/main/hearthnet'), netStatus: async () => null };
  const a = make(), b = make();
  const one = new Link(a.mind, { port: 0, net }); one.start();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(one.view().open, true);
  const two = new Link(b.mind, { port: one.port, net }); two.start();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(two.view().open, false);
  assert.match(two.view().error, /using port \d+/);
  one.stop(); two.start();
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual([two.view().open, two.view().error], [true, '']);
  two.stop();
});

// ---------- 10: light, and out of the way while he plays ----------
test('he\'s playing: Hearth\'s own mark or gamescope says so; her own engines never do', async () => {
  const run = tmp(), proc = tmp();
  fs.mkdirSync(path.join(proc, '12')); fs.writeFileSync(path.join(proc, '12', 'comm'), 'bash\n');
  assert.equal(playingNow({ XDG_RUNTIME_DIR: run }, proc), '');
  fs.writeFileSync(path.join(run, 'hearth-playing'), 'Elden Ring\n');
  assert.equal(playingNow({ XDG_RUNTIME_DIR: run }, proc), 'Elden Ring');
  fs.rmSync(path.join(run, 'hearth-playing')); fs.writeFileSync(path.join(proc, '12', 'comm'), 'gamescope-wl\n');
  assert.equal(playingNow({ XDG_RUNTIME_DIR: run }, proc), 'a game');
  for (const p of ['/usr/bin/ollama', '/home/chris/colibri/c/coli', '/opt/Hearth AI/hearth-ai']) assert.ok(OURS.test(p), p);
  const s = make(), b = new Body(s.store, () => s.settings.get());
  b.state = { at: Date.now(), raw: { gpu: { util: 99 } } };
  b.selfBusy = true; assert.equal((await b.gaming()).gaming, false, 'her own thinking isn\'t him playing');
});
test('he starts a game while she sleeps: she waits, off the GPU, and finishes after', async () => {
  let playing = true, asked = 0;
  const { mind, brain, store } = make({ body: bodyOf(async () => ({ gaming: playing, apps: ['a game'] })) });
  const json = brain.json.bind(brain);
  brain.json = async (...a) => { asked++; assert.equal(playing, false, 'nothing is asked while he plays'); return json(...a); };
  let unloads = 0; brain.unload = async () => { unloads++; };
  mind.wait = async () => { assert.equal(mind.state.statusDetail, 'waiting while you play'); playing = false; };
  await mind.sleep();
  assert.ok(asked > 0 && unloads > 0);
  assert.equal(store.sleeps.items.length, 1);
});
test('he talks to her while playing: she answers, then leaves the GPU again', async () => {
  const { mind, brain } = make();
  let unloads = 0; brain.unload = async () => { unloads++; };
  mind.state.status = 'resting';
  await mind.talk('quick question');
  assert.equal(unloads, 1);
});
test('Rest when the GPU is busy turned off: she isn\'t left resting', async () => {
  const { mind, settings } = make({ body: bodyOf(async () => ({ gaming: true, apps: ['a game'] })) });
  await mind.tick(); assert.equal(mind.state.status, 'resting');
  settings.setByUser({ unloadWhenGaming: false });
  await mind.tick(); assert.equal(mind.state.status, 'awake');
});
test('a backup leaves out her bodies, voices and training kit (tens of gigabytes, 14 times over)', async () => {
  const { mind, store } = make();
  for (const d of ['trainer', 'brain', 'models', 'vendor']) { fs.mkdirSync(store.p(d), { recursive: true }); fs.writeFileSync(store.p(d, 'big'), 'x'); }
  await mind.backup();
  const b = store.p('backups', listBackups(store)[0]);
  for (const d of ['trainer', 'brain', 'models', 'vendor']) assert.ok(!fs.existsSync(path.join(b, d)), d);
  assert.ok(fs.existsSync(path.join(b, 'memories.jsonl')));
});
test('her log is read once, then only what\'s new, and an erase is still really gone', () => {
  const log = new EventLog();
  const p = log.pin('owner', 'k', 'SECRET'); log.ownerSays('hi');
  assert.equal(log.all().length, 2);
  log.ownerSays('again'); assert.equal(log.all().length, 3);
  const mine = log.all(); mine.length = 0; assert.equal(log.all().length, 3, 'nobody can shorten it for the others');
  log.purge(p);
  assert.ok(!JSON.stringify(log.all()).includes('SECRET'));
  assert.equal(log.all().length, 4);
});
test('everything that moves goes through one pace, which follows Reduce motion', () => {
  for (const f of ['nx.js', 'brain3d.js', 'buddy.js']) { const s = read('src/renderer', f); assert.ok(!/requestAnimationFrame/.test(s), f); assert.match(s, /NxPace\.loop/); }
  for (const f of ['index.html', 'buddy.html']) { const s = read('src/renderer', f); assert.ok(s.indexOf('pace.js') > 0 && s.indexOf('pace.js') < s.indexOf('stage.js'), f); }
  const d = tmp(); fs.mkdirSync(path.join(d, 'nimbus')); fs.writeFileSync(path.join(d, 'nimbus', 'desktop.json'), '{"reduceMotion": true}');
  assert.equal(hearthOs.reduceMotion({ XDG_DATA_HOME: d }), true);
  assert.equal(hearthOs.reduceMotion({ XDG_DATA_HOME: tmp() }), false);
});

// ---------- 11 and 12: no dead ends, nothing missing makes her fail ----------
test('no brain: every notice says it plainly and has a button; the wording names what\'s really missing', () => {
  const n = notices({ engine: { now: null, mode: 'colibri' }, hearthSettings: '/x' })[0];
  assert.match(n.text, /neither Colibri nor Ollama/);
  assert.deepEqual(n.actions.map((a) => a.act), ['brainretry', 'hearthai', 'go']);
  assert.match(notices({ engine: { now: null, mode: 'ollama' } })[0].text, /Ollama isn’t answering/);
  assert.equal(notices({ engine: { now: undefined } }).length, 0, 'not checked yet: nothing claimed');
  assert.equal(notices({ engine: { now: 'colibri' }, journal: { ok: true }, problems: [] }).length, 0);
  const all = notices({ engine: { now: 'ollama' }, modelsMissing: ['m'], chatModel: 'm', pullError: 'x', problems: [{ id: 'p', what: 'her memories', text: 'had 1 line', kind: 'recovered' }], journal: { ok: false }, backupProblem: 'The disk is full.' });
  assert.equal(all.length, 5);
  for (const x of all) assert.ok(x.actions.length, x.id);
});
test('no brain at bedtime: today is kept, her files are backed up once, and she tries again later', async () => {
  const { mind, store, brain, go } = make();
  mind.moment('Something worth keeping', 'self');
  const n = store.moments.items.length, real = brain.json.bind(brain);
  brain.json = async () => { throw new Error('fetch failed'); };
  await mind.sleep();
  assert.equal(store.moments.items.length, n);
  assert.equal(store.sleeps.items.length, 0, 'not shown as a night she slept');
  assert.match(mind.state.sleepProblem.why, /can’t be reached/);
  assert.equal(mind.state.status, 'awake');
  await mind.sleep();
  assert.equal(listBackups(store).length, 1);
  go(60000); brain.json = real;
  await mind.sleep();
  assert.equal(store.moments.items.filter((m) => m.text === 'Something worth keeping').length, 0);
  assert.equal(store.sleeps.items.length, 1);
  assert.equal(mind.state.sleepProblem, null);
});
test('a dream that fails after the day was sorted: the day isn\'t sorted twice', async () => {
  const { mind, store, brain } = make();
  mind.moment('x', 'self');
  const real = brain.json.bind(brain);
  brain.json = async (s, u, o) => { if (/TASK:DREAM/.test(s)) throw new Error('fetch failed'); return real(s, u, o); };
  await mind.sleep();
  assert.equal(store.sleeps.items.length, 1);
  assert.equal(store.moments.items.length, 0);
});
test('pressing Sleep now twice is one night', async () => {
  const { mind, store } = make();
  await Promise.all([mind.sleep(), mind.sleep()]);
  assert.equal(store.sleeps.items.length, 1);
});
test('Try again on a message she couldn\'t answer: his words once, her error gone, a real answer', async () => {
  const { mind, store, brain } = make(), real = brain.json.bind(brain);
  brain.json = async () => { throw new Error('down'); };
  const bad = await mind.talk('Are you there?');
  assert.equal(bad.error, true);
  let sent = '';
  brain.json = async (s, u, o) => { sent += u; return real(s, u, o); };
  const good = await mind.talk('', { retry: bad.id });
  assert.ok(!good.error);
  assert.equal(store.chat.items.filter((m) => m.role === 'you').length, 1);
  assert.ok(!store.chat.items.some((m) => m.error));
  assert.match(sent, /Are you there\?/);
  assert.equal(await mind.talk('', { retry: 'nothing' }), null);
});
test('what she\'s told was said is only what was said (no "You: undefined" from the gate)', async () => {
  const { mind, store, brain } = make(), real = brain.json.bind(brain);
  store.chat.add({ id: 'g', at: mind.now(), role: 'gate', limit: 'merge', effect: 'git' });
  store.chat.add({ id: 'e', at: mind.now(), role: 'ithil', text: 'I can’t reach my brain right now', error: true });
  let sent = ''; brain.json = async (s, u, o) => { if (/TASK:TALK/.test(s)) sent = u; return real(s, u, o); };
  await mind.talk('hello');
  assert.ok(!/undefined|reach my brain/.test(sent));
});
test('errors are said in plain words', () => {
  const e = (code, m) => Object.assign(new Error(m || 'fetch failed'), { cause: { code } });
  assert.equal(plain(e('ECONNREFUSED'), 'ComfyUI'), 'ComfyUI isn’t running.');
  assert.match(plain(e('ENOTFOUND'), 'GitHub'), /Is this PC online/);
  assert.match(plain(Object.assign(new Error('ENOSPC: no space'), { code: 'ENOSPC' })), /no room left/);
  assert.equal(plain(new Error('That file is not a VRM model.')), 'That file is not a VRM model.');
  assert.ok(!/undefined|null/.test(plain(null)));
});
