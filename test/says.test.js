'use strict';
// What she says reaches Hearth's Cooler Screen: $XDG_RUNTIME_DIR/hearth/ithil-says.json as {text, at in milliseconds}.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeSays, saysFile } = require('../src/main/says');
const { Store } = require('../src/main/mind/store');
const { Settings } = require('../src/main/mind/settings');
const { Rules } = require('../src/main/mind/rules');
const { FakeBrain } = require('../src/main/mind/llm');
const { Mind } = require('../src/main/mind/engine');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ithil-says-'));

test('written whole, only for him, in the shape the Cooler Screen reads', () => {
  const run = tmp(), env = { XDG_RUNTIME_DIR: run };
  assert.equal(writeSays('  The coolant’s a calm 86°F. ', 1766577600123.4, env), true);
  const f = path.join(run, 'hearth', 'ithil-says.json');
  assert.equal(saysFile(env), f);
  assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { text: 'The coolant’s a calm 86°F.', at: 1766577600123 });
  assert.equal(fs.statSync(f).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(path.dirname(f)), ['ithil-says.json'], 'no half-written file left');
});

test('no runtime folder, one she can\'t write in, or nothing to say: nothing happens', () => {
  assert.equal(writeSays('hi', 1, {}), false);
  assert.equal(writeSays('hi', 1, { XDG_RUNTIME_DIR: 'relative' }), false);
  const run = tmp(); fs.writeFileSync(path.join(run, 'hearth'), 'a file, not a folder');
  assert.equal(writeSays('hi', 1, { XDG_RUNTIME_DIR: run }), false);
  assert.equal(writeSays('  ', 1, { XDG_RUNTIME_DIR: tmp() }), false);
});

test('her replies and the messages she starts are said; "I can’t reach my brain" isn\'t', async () => {
  const said = [], store = new Store(tmp()), brain = new FakeBrain();
  const mind = new Mind({ store, brain, settings: new Settings(store), rules: new Rules(store), body: null, hooks: { said: (t, at) => said.push([t, at]) }, now: () => 1000 });
  const r = await mind.talk('hey');
  assert.deepEqual(said, [[r.text, 1000]]);
  await mind.act({ type: 'message', text: 'You up?' }, { id: 'x' });
  assert.equal(said[1][0], 'You up?');
  brain.json = async () => { throw new Error('down'); };
  assert.equal((await mind.talk('still there?')).error, true);
  assert.equal(said.length, 2);
});
