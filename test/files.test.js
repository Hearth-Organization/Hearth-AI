'use strict';
// Rules 5 and 12: a broken settings or memory file never loses anything, and never stops her.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../src/main/mind/store');
const { Settings, DEFAULTS } = require('../src/main/mind/settings');
const { Rules } = require('../src/main/mind/rules');
const { FakeBrain } = require('../src/main/mind/llm');
const { Mind } = require('../src/main/mind/engine');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ithil-files-'));
const mem = (id, at, text) => ({ id, at, kind: 'event', text });
const quiet = (t, fn) => { const e = console.error; console.error = () => {}; t.after(() => { console.error = e; }); return fn; };
const asides = (dir, f) => fs.readdirSync(dir).filter((x) => x.startsWith(f + '.unreadable-'));

test('memories with broken lines: the good ones stay, the lost ones come back from the .bak, the broken file is kept', (t) => {
  quiet(t);
  const dir = tmp(), s = new Store(dir);
  for (let i = 1; i <= 3; i++) s.memories.add(mem('m' + i, i, 'memory ' + i));
  s.memories.update('m1', { text: 'memory 1' }); s.memories.save();
  const f = path.join(dir, 'memories.jsonl'), broken = JSON.stringify(mem('m1', 1, 'memory 1')) + '\n{"id":"m2","at":2,"te\n' + JSON.stringify(mem('m3', 3, 'memory 3')) + '\n' + JSON.stringify(mem('m4', 4, 'newer than the .bak')) + '\n';
  fs.writeFileSync(f, broken);
  const again = new Store(dir);
  assert.deepEqual(again.memories.items.map((m) => m.id), ['m1', 'm2', 'm3', 'm4']);
  assert.equal(fs.readFileSync(path.join(dir, asides(dir, 'memories.jsonl')[0]), 'utf8'), broken);
  assert.match(again.problems[0].what + ' ' + again.problems[0].text, /^her memories had 1 line that couldn’t be read; 1 came back/);
  again.saveAll();
  assert.equal(new Store(dir).memories.items.length, 4);
  assert.equal(new Store(dir).problems.length, 0, 'said once, not on every start');
});

test('a write cut off by a power cut never swallows the next memory', (t) => {
  quiet(t);
  const dir = tmp(), s = new Store(dir);
  s.memories.add(mem('m1', 1, 'one'));
  fs.appendFileSync(path.join(dir, 'memories.jsonl'), '{"id":"m2","at":2,"text":"cut o');
  const b = new Store(dir);
  b.memories.add(mem('m3', 3, 'three'));
  assert.deepEqual(new Store(dir).memories.items.map((m) => m.id), ['m1', 'm3']);
  assert.equal(asides(dir, 'memories.jsonl').length, 1);
});

test('a memory file that is nothing but zeros comes back from its .bak, or from last night\'s backup', (t) => {
  quiet(t);
  const dir = tmp(), s = new Store(dir), f = path.join(dir, 'memories.jsonl');
  s.memories.add(mem('m1', 1, 'one')); s.memories.update('m1', { weight: 'high' }); s.memories.save();
  fs.writeFileSync(f, Buffer.alloc(500));
  assert.equal(new Store(dir).memories.items.length, 1);
  fs.mkdirSync(path.join(dir, 'backups', '2026-12-23'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'backups', '2026-12-23', 'memories.jsonl'), JSON.stringify(mem('old', 1, 'from the backup')) + '\n');
  fs.writeFileSync(f, Buffer.alloc(500)); fs.rmSync(f + '.bak');
  assert.equal(new Store(dir).memories.items[0].id, 'old');
});

test('what he made her forget never comes back from the .bak', (t) => {
  quiet(t);
  const dir = tmp(), s = new Store(dir), f = path.join(dir, 'memories.jsonl');
  s.memories.add(mem('m1', 1, 'keep')); s.memories.add(mem('m2', 2, 'SECRET'));
  s.memories.remove('m2'); s.memories.save();
  assert.ok(!fs.readFileSync(f + '.bak', 'utf8').includes('SECRET'));
  fs.writeFileSync(f, 'broken\n');
  assert.deepEqual(new Store(dir).memories.items.map((m) => m.id), ['m1']);
});

test('settings: the newest change survives a broken file, with or without the .bak', (t) => {
  quiet(t);
  const dir = tmp();
  new Settings(new Store(dir)).setByUser({ sleepTime: '07:30' });
  fs.writeFileSync(path.join(dir, 'settings.json'), '');
  const s = new Store(dir);
  assert.equal(new Settings(s).get().sleepTime, '07:30', 'not one change behind');
  assert.match(s.problems[0].what, /your settings/);
  fs.mkdirSync(path.join(dir, 'backups', '2026-12-23'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'backups', '2026-12-23', 'settings.json'), JSON.stringify({ sleepTime: '08:15' }));
  fs.writeFileSync(path.join(dir, 'settings.json'), '{'); fs.rmSync(path.join(dir, 'settings.json.bak'));
  assert.equal(new Settings(new Store(dir)).get().sleepTime, '08:15');
});

test('settings with a damaged part keep everything else, and numbers stay inside what works', () => {
  const dir = tmp(), s = new Store(dir);
  s.writeState('settings', { sleepTime: '07:00', senses: null, avatar: { hair: 'Black', places: 'x' } });
  const st = new Settings(s);
  assert.equal(st.get().sleepTime, '07:00');
  assert.equal(st.get().avatar.hair, 'Black');
  assert.deepEqual(st.get().senses, DEFAULTS.senses);
  assert.deepEqual(st.get().avatar.places, DEFAULTS.avatar.places);
  st.setByUser({ thinkEverySeconds: 1, growEveryDays: '', freeTimeMinutes: 0, sleepTime: '' });
  assert.equal(st.get().thinkEverySeconds, 10);
  assert.equal(st.get().growEveryDays, 3);
  assert.equal(st.get().freeTimeMinutes, 0);
  assert.equal(st.get().sleepTime, '07:00');
});

test('her state unreadable with no copy anywhere: she starts, isn\'t born again, and the broken file is kept once', (t) => {
  quiet(t);
  const dir = tmp(), a = new Store(dir);
  const m = new Mind({ store: a, brain: new FakeBrain(), settings: new Settings(a), rules: new Rules(a), body: null });
  m.save();
  fs.writeFileSync(path.join(dir, 'state.json'), 'x'); fs.rmSync(path.join(dir, 'state.json.bak'), { force: true });
  const s = new Store(dir);
  const mind = new Mind({ store: s, brain: new FakeBrain(), settings: new Settings(s), rules: new Rules(s), body: null });
  assert.equal(mind.isNew, false);
  s.readState('state', {}); s.readState('state', {});
  assert.equal(asides(dir, 'state.json').length, 1);
});

test('a state with damaged parts never stops her', () => {
  const s = new Store(tmp());
  s.writeState('state', { name: 'Ithil', drives: { curiosity: null, energy: 12 }, traits: 'x', gaps: null, talkingUntil: null, self: [] });
  const mind = new Mind({ store: s, brain: new FakeBrain(), settings: new Settings(s), rules: new Rules(s), body: null });
  assert.equal(mind.state.drives.energy, 12);
  assert.equal(typeof mind.state.drives.curiosity, 'number');
  assert.equal(typeof mind.state.traits.now.caution, 'number');
  assert.ok(Array.isArray(mind.state.gaps));
  const { snapshot } = require('../src/main/mind/view');
  assert.ok(snapshot(mind, {}).drives.length);
});

test('a disk that won\'t save: she carries on, says so, keeps it in mind, and saves it once it can', (t) => {
  quiet(t);
  const dir = tmp(), s = new Store(dir), real = fs.appendFileSync, open = fs.openSync;
  t.after(() => { fs.appendFileSync = real; fs.openSync = open; });
  const full = () => { throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }); };
  fs.appendFileSync = full; fs.openSync = full;
  assert.doesNotThrow(() => s.memories.add(mem('m1', 1, 'one')));
  assert.equal(s.writeState('settings', { a: 1 }), false);
  assert.ok(s.problems.some((p) => p.kind === 'cannot-save' && /disk is full/.test(p.text)));
  fs.appendFileSync = real; fs.openSync = open;
  s.saveAll(); s.writeState('settings', { a: 1 });
  assert.equal(s.problems.length, 0, 'the note goes away by itself');
  assert.equal(new Store(dir).memories.items.length, 1);
});

test('full lists are trimmed a batch at a time, not rewritten for every line', () => {
  const s = new Store(tmp());
  let writes = 0; const save = s.attentionLog.save.bind(s.attentionLog); s.attentionLog.save = () => { writes++; return save(); };
  for (let i = 0; i < 5600; i++) s.attentionLog.add({ at: i, cat: 'self', label: 'x' });
  assert.ok(writes <= 2, writes + ' rewrites');
  assert.ok(s.attentionLog.items.length <= 5500);
  assert.equal(s.attentionLog.items.at(-1).at, 5599);
});
